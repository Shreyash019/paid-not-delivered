import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DemoCleanup } from '../src/modules/demo/demo-cleanup.js';
import { DemoSession } from '../src/modules/demo/demo.entities.js';
import { withComparisonLock } from '../src/modules/reconciliation/comparison-lock.js';
import { startSystem, type System } from './system.js';
import { courseId, waitFor } from './webhook-helpers.js';

const TABLES = [
  'demo_sessions',
  'demo_purchases',
  'orders',
  'payments',
  'course_access',
  'webhook_events',
  'cases',
  'repairs',
  'audit_events',
];

describe('demo limits and cleanup', () => {
  let system: System;

  beforeAll(async () => {
    system = await startSystem();
  });

  afterAll(async () => {
    await system?.stop();
  });

  beforeEach(async () => {
    await system.redis.executeCliCmd('FLUSHALL');
  });

  const start = (ip: string) =>
    request(system.server)
      .post('/v1/demo/sessions')
      .set('x-demo-client-ip', ip);

  async function newVisitor(ip = '198.51.100.1') {
    const started = await start(ip).expect(201);
    const auth = { authorization: `Bearer ${(started.body as Session).token}` };
    const api = () => request(system.server);
    return {
      read: () => api().get('/v1/demo/state').set(auth),
      check: () => api().post('/v1/demo/checks').set(auth),
      buy: (scenario: string) =>
        api().post('/v1/demo/purchases').set(auth).send({ scenario }),
    };
  }

  interface Session {
    token: string;
  }

  /** Sends them together and counts each status. */
  async function countStatuses(
    amount: number,
    send: (index: number) => request.Test,
  ): Promise<Record<number, number>> {
    const responses = await Promise.all(
      Array.from({ length: amount }, (_, index) => send(index)),
    );
    const counts: Record<number, number> = {};
    for (const { status } of responses) {
      counts[status] = (counts[status] ?? 0) + 1;
    }
    return counts;
  }

  const countRows = async () => {
    const counts: Record<string, number> = {};
    for (const table of TABLES) {
      const [row] = await system.database.query<{ count: string }[]>(
        `SELECT count(*) FROM ${table}`,
      );
      counts[table] = Number(row?.count);
    }
    return counts;
  };

  const expireAll = () =>
    system.database
      .getRepository(DemoSession)
      .createQueryBuilder()
      .update()
      .set({ expiresAt: new Date(Date.now() - 2 * 60 * 60 * 1000) })
      .execute();

  const cleanup = () => system.worker.get(DemoCleanup, { strict: false });

  it('allows 10 sessions per address, even when they start together', async () => {
    expect(await countStatuses(15, () => start('203.0.113.1'))).toEqual({
      201: 10,
      429: 5,
    });
    await start('203.0.113.2').expect(201); // somebody else
    // One IPv6 home counts once, whatever address it picks.
    expect(
      await countStatuses(12, (index) => start(`2001:db8:1:2::${index + 1}`)),
    ).toEqual({ 201: 10, 429: 2 });
  });

  it('allows 200 sessions in total', async () => {
    await system.redis.executeCliCmd('SET', [
      'demo-limit:sessions:all',
      '198',
      'EX',
      '60',
    ]);
    expect(
      await countStatuses(5, (index) => start(`192.0.2.${index + 1}`)),
    ).toEqual({ 201: 2, 429: 3 });
  });

  it('limits purchases, checks and reads per session', async () => {
    const [visitor, other] = [await newVisitor(), await newVisitor()];
    expect(await countStatuses(12, () => visitor.buy('normal'))).toEqual({
      201: 10,
      429: 2,
    });
    expect(await countStatuses(8, () => visitor.check())).toEqual({
      202: 6,
      429: 2,
    });
    expect(await countStatuses(95, () => visitor.read())).toEqual({
      200: 90,
      429: 5,
    });
    await other.read().expect(200);
  });

  it('forgets a counter when its time is over', async () => {
    const visitor = await newVisitor();
    await visitor.check().expect(202);
    const keys = await system.redis.executeCliCmd('KEYS', ['demo-limit:*']);
    for (const key of keys.trim().split(/\s+/)) {
      const ttl = await system.redis.executeCliCmd('TTL', [key]);
      expect(Number(ttl)).toBeGreaterThan(0);
      expect(Number(ttl)).toBeLessThanOrEqual(3600);
    }
    expect(keys).not.toContain('198.51.100.1');
  });

  it('deletes an old session everywhere, and nothing else', async () => {
    // A real customer, with a repaired order.
    const real = await system.createOrder(randomUUID(), courseId);
    await system.pay(real, { webhook: 'lose' });
    await system.compare();
    await expireAll();
    await cleanup().clean(); // what earlier tests left
    const before = await countRows();
    expect(before).toMatchObject({ orders: 1, repairs: 1, demo_sessions: 0 });

    const visitor = await newVisitor();
    for (const scenario of ['normal', 'lost_webhook', 'wrong_amount']) {
      await visitor.buy(scenario).expect(201);
    }
    await visitor.check().expect(202);
    await waitFor(async () => {
      const { cases, webhook_events } = await countRows();
      const waiting = await system.database.query<unknown[]>(
        `SELECT 1 FROM webhook_events WHERE state = 'RECEIVED'
         UNION ALL SELECT 1 FROM cases WHERE state = 'OPEN'
         UNION ALL SELECT 1 FROM reconciliation_runs
           WHERE state IN ('QUEUED', 'RUNNING')`,
      );
      return cases === 3 && webhook_events === 4 && waiting.length === 0;
    });

    expect(await cleanup().clean()).toBe(0); // not expired yet
    await expireAll();
    expect(await cleanup().clean()).toBe(1);
    expect(await countRows()).toEqual(before);
    expect(await cleanup().clean()).toBe(0);

    // The provider forgot them too, so nothing looks like an unknown order.
    const run = await system.compare();
    expect(run).toMatchObject({
      state: 'COMPLETED',
      recordsChecked: 1,
      casesOpened: 0,
    });
  });

  it('deletes nothing while the provider is down', async () => {
    const visitor = await newVisitor();
    await visitor.buy('lost_webhook').expect(201);
    await expireAll();
    const before = await countRows();

    const offline = new DemoCleanup(system.database, {
      ...system.env,
      PROVIDER_API_URL: 'http://127.0.0.1:1',
    });
    await expect(offline.clean()).rejects.toThrow();
    expect(await countRows()).toEqual(before);

    expect(await cleanup().clean()).toBe(1);
  });

  it('waits for a running comparison before it deletes', async () => {
    const visitor = await newVisitor();
    await visitor.buy('lost_webhook').expect(201);
    await expireAll();
    const before = await countRows();

    let cleaning: Promise<number> | undefined;
    await withComparisonLock(system.database, { wait: true }, async () => {
      cleaning = cleanup().clean();
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(await countRows()).toEqual(before);
    });
    expect(await cleaning).toBe(1);
  });

  it('never causes a false case when comparisons run at the same time', async () => {
    for (let round = 0; round < 5; round++) {
      const visitors = await Promise.all(
        [1, 2, 3].map((n) => newVisitor(`198.51.100.${round * 3 + n}`)),
      );
      await Promise.all(visitors.map((v) => v.buy('lost_webhook').expect(201)));
      await expireAll();
      const now = () => new Date(Date.now() + 5000);
      await Promise.all([
        system.reconciliation.runScheduled(now()),
        cleanup().clean(),
        cleanup().clean(),
        system.reconciliation.runScheduled(now()),
      ]);
    }
    await system.compare();
    const unknown = await system.database.query<unknown[]>(
      `SELECT 1 FROM cases WHERE mismatch_code = 'UNKNOWN_ORDER'`,
    );
    expect(unknown).toEqual([]);
    expect((await countRows()).demo_sessions).toBe(0);
  });

  it('closes the demo while Redis is down, but not the webhooks', async () => {
    // Last, because Redis doesn't come back.
    const visitor = await newVisitor();
    await system.redis.stop();
    await start('203.0.113.9').expect(503);
    await visitor.read().expect(503);
    await request(system.server)
      .get('/health')
      .expect(200, { database: 'up', redis: 'down' });
    const order = await system.createOrder(randomUUID(), courseId);
    await system.pay(order);
    const [row] = await system.database.query<{ count: string }[]>(
      `SELECT count(*) FROM webhook_events
       WHERE payload -> 'data' ->> 'orderId' = $1`,
      [order.providerOrderId],
    );
    expect(Number(row?.count)).toBe(2);
  });
});
