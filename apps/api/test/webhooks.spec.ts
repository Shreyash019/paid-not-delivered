import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import {
  RedisContainer,
  type StartedRedisContainer,
} from '@testcontainers/redis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { CourseAccess } from '../src/modules/access/course-access.entity.js';
import { AuditEvent } from '../src/modules/audit/audit-event.entity.js';
import { fulfil } from '../src/modules/fulfilment/fulfil.js';
import { Order } from '../src/modules/orders/order.entity.js';
import { Payment } from '../src/modules/payments/payment.entity.js';
import { WebhookEvent } from '../src/modules/webhooks/webhook-event.entity.js';
import { WebhookProcessor } from '../src/modules/webhooks/webhook-processor.js';
import { WorkerModule } from '../src/worker.module.js';
import {
  insertOrder,
  type Message,
  message,
  postRaw,
  sign,
  startApi,
  testEnv,
  waitFor,
} from './webhook-helpers.js';

describe('webhooks and fulfilment', () => {
  let postgres: StartedPostgreSqlContainer;
  let redis: StartedRedisContainer;
  let api: NestExpressApplication;
  let worker: INestApplicationContext;
  let database: DataSource;

  beforeAll(async () => {
    [postgres, redis] = await Promise.all([
      new PostgreSqlContainer('postgres:18-alpine').start(),
      new RedisContainer('redis:8-alpine').start(),
    ]);
    const env = testEnv(postgres.getConnectionUri(), redis.getConnectionUrl());
    api = await startApi(env);
    database = api.get(DataSource);
    await database.runMigrations();
    const testing = await Test.createTestingModule({
      imports: [WorkerModule.forRoot(env)],
    }).compile();
    worker = await testing.init();
  });

  afterAll(async () => {
    await worker?.close();
    await api?.close();
    await Promise.all([postgres?.stop(), redis?.stop()]);
  });

  const send = (body: Message) => postRaw(api, JSON.stringify(body));

  const waitUntilProcessed = (...messages: Message[]) =>
    waitFor(async () => {
      const events = database.getRepository(WebhookEvent);
      const states = await Promise.all(
        messages.map(({ id }) =>
          events.countBy({ providerEventId: id, state: 'PROCESSED' }),
        ),
      );
      return states.every((count) => count === 1);
    });

  async function stateOf(orderId: string) {
    const [order, payments, access, audits] = await Promise.all([
      database.getRepository(Order).findOneByOrFail({ id: orderId }),
      database.getRepository(Payment).findBy({ orderId }),
      database.getRepository(CourseAccess).countBy({ orderId }),
      database.getRepository(AuditEvent).countBy({ entityId: orderId }),
    ]);
    return { order: order.state, payments: payments.length, access, audits };
  }

  /** Saves an event without queueing it, so the test decides when it runs. */
  async function saveEvent(body: Message): Promise<string> {
    const events = database.getRepository(WebhookEvent);
    const event = await events.save(
      events.create({
        provider: 'fake',
        providerEventId: body.id,
        eventType: body.type,
        payload: body,
      }),
    );
    return event.id;
  }

  it('turns a signed webhook into a paid order with access', async () => {
    const order = await insertOrder(database);
    const body = message(order);
    await send(body).expect(200);
    await waitUntilProcessed(body);

    expect(await stateOf(order.id)).toEqual({
      order: 'PAID',
      payments: 1,
      access: 1,
      audits: 1,
    });
    const response = await request(api.getHttpServer())
      .get(`/v1/orders/${order.id}`)
      .expect(200);
    expect(response.body).toMatchObject({
      state: 'PAID',
      payments: [{ amountMinor: 500000, currency: 'INR', state: 'CAPTURED' }],
      access: { state: 'ACTIVE' },
    });
  });

  it('answers 401 to a bad signature and saves nothing', async () => {
    const order = await insertOrder(database);
    const body = message(order);
    const text = JSON.stringify(body);
    await postRaw(api, text, sign(text, 'wrong-secret')).expect(401);
    await postRaw(api, text, 'nonsense').expect(401);
    // Signed, then changed on the way.
    const changed = text.replace('500000', '1');
    await postRaw(api, changed, sign(text)).expect(401);

    const events = database.getRepository(WebhookEvent);
    expect(await events.countBy({ providerEventId: body.id })).toBe(0);
  });

  it('checks the signature before it parses the body', async () => {
    const broken = '{"not json';
    // A parser that ran first would answer 400 here.
    await postRaw(api, broken, sign(broken, 'wrong-secret')).expect(401);
    await postRaw(api, broken).expect(400);
  });

  it('checks the exact bytes, not a re-written version of the JSON', async () => {
    const body = message(await insertOrder(database));
    await postRaw(api, JSON.stringify(body, null, 4)).expect(200);
    await waitUntilProcessed(body);
  });

  it('saves a webhook sent five times together only once', async () => {
    const order = await insertOrder(database);
    const body = message(order);
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => send(body)),
    );
    expect(responses.map(({ status }) => status)).toEqual(Array(5).fill(200));
    await waitUntilProcessed(body);

    const events = database.getRepository(WebhookEvent);
    expect(await events.countBy({ providerEventId: body.id })).toBe(1);
    expect(await stateOf(order.id)).toEqual({
      order: 'PAID',
      payments: 1,
      access: 1,
      audits: 1,
    });
  });

  it('gives access once when 10 workers process one event together', async () => {
    const order = await insertOrder(database);
    const eventId = await saveEvent(message(order));
    const processor = worker.get(WebhookProcessor, { strict: false });
    await Promise.all(
      Array.from({ length: 10 }, () => processor.process(eventId, false)),
    );
    expect(await stateOf(order.id)).toEqual({
      order: 'PAID',
      payments: 1,
      access: 1,
      audits: 1,
    });
  });

  it('gives access once when two payments for one order arrive together', async () => {
    const order = await insertOrder(database);
    const eventIds = await Promise.all(
      [message(order), message(order)].map(saveEvent),
    );
    const processor = worker.get(WebhookProcessor, { strict: false });
    await Promise.all(eventIds.map((id) => processor.process(id, false)));

    // The first one pays the order. The second is saved for a person to see.
    expect(await stateOf(order.id)).toEqual({
      order: 'PAID',
      payments: 2,
      access: 1,
      audits: 1,
    });
  });

  it('handles "authorized" arriving after "captured"', async () => {
    const order = await insertOrder(database);
    const captured = message(order);
    const authorized = message(order, captured.data, 'payment.authorized');
    await send(captured).expect(200);
    await waitUntilProcessed(captured);
    await send(authorized).expect(200);
    await waitUntilProcessed(authorized);

    expect(await stateOf(order.id)).toMatchObject({ order: 'PAID', access: 1 });
    const [payment] = await database
      .getRepository(Payment)
      .findBy({ orderId: order.id });
    expect(payment?.state).toBe('CAPTURED');
  });

  it('does not give access for an authorized payment', async () => {
    const order = await insertOrder(database);
    const authorized = message(order, {}, 'payment.authorized');
    await send(authorized).expect(200);
    await waitUntilProcessed(authorized);
    expect(await stateOf(order.id)).toMatchObject({
      order: 'PENDING',
      access: 0,
    });

    const captured = message(order, authorized.data);
    await send(captured).expect(200);
    await waitUntilProcessed(captured);
    expect(await stateOf(order.id)).toMatchObject({
      order: 'PAID',
      payments: 1,
      access: 1,
    });
  });

  it.each([
    ['a wrong amount', { amountMinor: 499999 }, {}],
    ['a wrong currency', { currency: 'USD' }, {}],
    ['a cancelled order', {}, { state: 'CANCELLED' as const }],
    ['a refunded order', {}, { state: 'REFUNDED' as const }],
  ])('saves the payment but gives no access for %s', async (_, data, order) => {
    const saved = await insertOrder(database, order);
    const body = message(saved, data);
    await send(body).expect(200);
    await waitUntilProcessed(body);
    expect(await stateOf(saved.id)).toEqual({
      order: saved.state,
      payments: 1,
      access: 0,
      audits: 0,
    });
  });

  it('saves a payment for an unknown order', async () => {
    const body = message({ providerOrderId: 'nobody-knows-this' });
    await send(body).expect(200);
    await waitUntilProcessed(body);
    const payment = await database
      .getRepository(Payment)
      .findOneByOrFail({ providerPaymentId: body.data.id });
    expect(payment.orderId).toBeNull();
  });

  it('leaves nothing half-done after a crash, and a retry finishes it', async () => {
    const order = await insertOrder(database);
    const eventId = await saveEvent(message(order));
    const processor = worker.get(WebhookProcessor, { strict: false });
    const events = database.getRepository(WebhookEvent);

    // Break the last write, after the order and the access were changed.
    await database.query(`
      CREATE FUNCTION break_audit() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'simulated crash'; END $$`);
    await database.query(`
      CREATE TRIGGER break_audit BEFORE INSERT ON audit_events
      FOR EACH ROW EXECUTE FUNCTION break_audit()`);
    try {
      await expect(processor.process(eventId, false)).rejects.toThrow(
        /simulated crash/,
      );
      expect(await stateOf(order.id)).toEqual({
        order: 'PENDING',
        payments: 0,
        access: 0,
        audits: 0,
      });
      expect(await events.findOneBy({ id: eventId })).toMatchObject({
        state: 'RECEIVED',
        attemptCount: 1,
      });

      await expect(processor.process(eventId, true)).rejects.toThrow();
      expect(await events.findOneBy({ id: eventId })).toMatchObject({
        state: 'FAILED',
        attemptCount: 2,
      });
    } finally {
      await database.query('DROP FUNCTION break_audit() CASCADE');
    }

    await processor.process(eventId, false);
    expect(await stateOf(order.id)).toMatchObject({ order: 'PAID', access: 1 });
  });

  it('refuses to fulfil outside a transaction', async () => {
    await expect(
      fulfil(database.manager, 'any-payment', 'test'),
    ).rejects.toThrow(/transaction/);
  });
});
