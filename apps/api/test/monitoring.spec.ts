import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { MonitoringService } from '../src/modules/monitoring/monitoring.service.js';
import { ReconciliationRun } from '../src/modules/reconciliation/run.entity.js';
import { WebhookEvent } from '../src/modules/webhooks/webhook-event.entity.js';
import { startSystem, type System } from './system.js';
import { courseId, waitFor } from './webhook-helpers.js';

const EVERY_MS = 3600 * 1000; // RECONCILE_EVERY_SECONDS in tests

interface Numbers {
  comparison: { lastSuccessAt: string | null; isLate: boolean };
  orders: Record<
    'real' | 'demo',
    {
      openCases: Record<string, number>;
      oldestPaidWithoutAccessSeconds: number | null;
      paymentToAccessLast24Hours: {
        count: number;
        medianSeconds: number | null;
        slowestSeconds: number | null;
      };
    }
  >;
  webhooks: {
    waiting: number;
    failedLast24Hours: number;
    queueSize: number | null;
  };
}

describe('monitoring', () => {
  let system: System;

  beforeAll(async () => {
    system = await startSystem();
  });

  afterAll(async () => {
    await system?.stop();
  });

  const read = async () =>
    (await system.admin.get('/v1/monitoring').expect(200)).body as Numbers;

  const isLateAfter = async (ms: number) => {
    const monitoring = system.api.get(MonitoringService, { strict: false });
    return (await monitoring.comparison(new Date(Date.now() + ms))).isLate;
  };

  /** As if the API had started long ago. */
  const startedLongAgo = () =>
    Object.assign(system.api.get(MonitoringService, { strict: false }), {
      startedAt: new Date(0),
    });

  const comparison = () => request(system.server).get('/health/comparison');

  it('starts with empty numbers and no alarm', async () => {
    const nothing = {
      openCases: {},
      oldestPaidWithoutAccessSeconds: null,
      paymentToAccessLast24Hours: {
        count: 0,
        medianSeconds: null,
        slowestSeconds: null,
      },
    };
    expect(await read()).toEqual({
      comparison: { lastSuccessAt: null, isLate: false },
      orders: { real: nothing, demo: nothing },
      webhooks: { waiting: 0, failedLast24Hours: 0, queueSize: 0 },
    });
    await comparison().expect(200, { comparison: 'on time' });
    // A new installation gets the time of three runs, not more.
    expect(await isLateAfter(2.9 * EVERY_MS)).toBe(false);
    expect(await isLateAfter(3.1 * EVERY_MS)).toBe(true);
  });

  it('needs the admin key for the numbers', async () => {
    await request(system.server).get('/v1/monitoring').expect(401);
  });

  it('counts real and demo orders separately', async () => {
    const good = await system.createOrder(randomUUID(), courseId);
    await system.pay(good);
    const wrong = await system.createOrder(randomUUID(), courseId);
    await system.pay(wrong, { amountMinor: 100 });
    await waitFor(
      async () => (await system.orderState(good.id)).order === 'PAID',
    );
    await system.compare();

    const started = await request(system.server)
      .post('/v1/demo/sessions')
      .expect(201);
    const { token } = started.body as { token: string };
    await request(system.server)
      .post('/v1/demo/purchases')
      .set('authorization', `Bearer ${token}`)
      .send({ scenario: 'wrong_amount' })
      .expect(201);
    await waitFor(
      async () =>
        (await read()).orders.demo.oldestPaidWithoutAccessSeconds !== null,
    );
    // Make the times known exactly.
    await system.database.query(
      `UPDATE course_access SET granted_at = (
         SELECT captured_at + interval '4 seconds' FROM payments
         WHERE payments.order_id = course_access.order_id)`,
    );
    await system.database.query(
      `UPDATE payments SET captured_at = now() - interval '2 hours'
       WHERE order_id = $1`,
      [wrong.id],
    );

    const { orders, comparison } = await read();
    expect(comparison).toEqual({
      lastSuccessAt: expect.any(String) as string,
      isLate: false,
    });
    expect(orders.real.openCases).toEqual({ AMOUNT_MISMATCH: 1 });
    expect(orders.real.oldestPaidWithoutAccessSeconds).toBeGreaterThan(7199);
    expect(orders.real.oldestPaidWithoutAccessSeconds).toBeLessThan(7260);
    expect(orders.real.paymentToAccessLast24Hours).toEqual({
      count: 1,
      medianSeconds: 4,
      slowestSeconds: 4,
    });
    expect(orders.demo.openCases).toEqual({}); // no demo check yet
    expect(orders.demo.oldestPaidWithoutAccessSeconds).toBeLessThan(60);

    // Once a person has decided, it isn't waiting any more.
    const list = await system.admin.get('/v1/cases').expect(200);
    const [found] = (list.body as { cases: { id: string }[] }).cases;
    await system.admin
      .post(`/v1/cases/${found?.id}/close`, { reason: 'Refunded by hand' })
      .expect(200);
    const after = (await read()).orders.real;
    expect(after.openCases).toEqual({});
    expect(after.oldestPaidWithoutAccessSeconds).toBeNull();
  });

  it('counts waiting and recently failed webhooks', async () => {
    const events = system.database.getRepository(WebhookEvent);
    const [event] = await events.find({ take: 1 });
    const copy = (state: string, age: string) =>
      system.database.query(
        `INSERT INTO webhook_events
           (provider, provider_event_id, event_type, payload, state, received_at)
         SELECT provider, $1, event_type, payload, $2, now() - $3::interval
         FROM webhook_events WHERE id = $4`,
        [randomUUID(), state, age, event?.id],
      );
    await copy('FAILED', '1 hour');
    await copy('FAILED', '2 days');
    await copy('RECEIVED', '1 second');
    expect((await read()).webhooks).toEqual({
      waiting: 1,
      failedLast24Hours: 1,
      queueSize: 0,
    });
    await system.database.query(
      `DELETE FROM webhook_events WHERE state <> 'PROCESSED'`,
    );
  });

  it('raises the alarm when comparisons stop or fail, until one succeeds', async () => {
    startedLongAgo();
    await system.compare();
    await comparison().expect(200);

    await system.database
      .getRepository(ReconciliationRun)
      .createQueryBuilder()
      .update()
      .set({ finishedAt: new Date(Date.now() - 3.1 * EVERY_MS) })
      .execute();
    await comparison().expect(503, { comparison: 'late' });

    // A run that fails is not a success.
    await system.setOutage('error');
    expect((await system.compare()).state).toBe('FAILED');
    await comparison().expect(503, { comparison: 'late' });

    // Neither is a demo check: it looks at only one visitor.
    await system.setOutage('none');
    await system.database.query(
      `INSERT INTO reconciliation_runs
         (kind, state, window_start, window_end, finished_at)
       VALUES ('MANUAL', 'COMPLETED', now() - interval '1 hour', now(), now())`,
    );
    await comparison().expect(503, { comparison: 'late' });

    await system.compare();
    await comparison().expect(200);
  });

  it('answers in time while the database hangs', async () => {
    const signal = (name: string) =>
      system.postgres.exec(['sh', '-c', `kill -${name} -1`]);
    await signal('STOP');
    try {
      const start = Date.now();
      const [health, compared] = await Promise.all([
        request(system.server).get('/health'),
        comparison(),
      ]);
      expect(Date.now() - start).toBeLessThan(3500);
      expect(health.status).toBe(503);
      expect(health.body).toMatchObject({ database: 'down', redis: 'up' });
      expect(compared.status).toBe(503);
      expect(compared.body).toEqual({ comparison: 'unknown' });
    } finally {
      await signal('CONT');
    }
    await request(system.server).get('/health').expect(200);
  });

  it('still shows the other numbers while Redis is down', async () => {
    // Last, because Redis doesn't come back.
    await system.redis.stop();
    const { webhooks, orders } = await read();
    expect(webhooks.queueSize).toBeNull();
    expect(orders.real.paymentToAccessLast24Hours.count).toBe(1);
    await comparison().expect(200);
  });
});
