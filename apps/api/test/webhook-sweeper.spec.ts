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
import { DataSource } from 'typeorm';
import { CourseAccess } from '../src/modules/access/course-access.entity.js';
import { Order } from '../src/modules/orders/order.entity.js';
import {
  WebhookEvent,
  type WebhookState,
} from '../src/modules/webhooks/webhook-event.entity.js';
import { WebhookQueue } from '../src/modules/webhooks/webhook-queue.js';
import { WebhookSweeper } from '../src/modules/webhooks/webhook-sweeper.js';
import { WorkerModule } from '../src/worker.module.js';
import {
  insertOrder,
  type Message,
  message,
  postRaw,
  startApi,
  testEnv,
  waitFor,
} from './webhook-helpers.js';

describe('webhook sweeper', () => {
  let postgres: StartedPostgreSqlContainer;
  let redis: StartedRedisContainer;
  let api: NestExpressApplication;
  let database: DataSource;
  let workers: INestApplicationContext[] = [];

  beforeAll(async () => {
    [postgres, redis] = await Promise.all([
      new PostgreSqlContainer('postgres:18-alpine').start(),
      new RedisContainer('redis:8-alpine').start(),
    ]);
    api = await startApi(
      testEnv(postgres.getConnectionUri(), redis.getConnectionUrl()),
    );
    database = api.get(DataSource);
    await database.runMigrations();
  });

  beforeEach(async () => {
    await database.query('TRUNCATE webhook_events');
  });

  afterEach(async () => {
    await Promise.all(workers.map((worker) => worker.close()));
    workers = [];
  });

  afterAll(async () => {
    await api?.close();
    await Promise.all([postgres?.stop(), redis?.stop()]);
  });

  async function startWorker(): Promise<WebhookSweeper> {
    const testing = await Test.createTestingModule({
      imports: [
        WorkerModule.forRoot(
          testEnv(postgres.getConnectionUri(), redis.getConnectionUrl()),
        ),
      ],
    }).compile();
    const worker = await testing.init();
    workers.push(worker);
    return worker.get(WebhookSweeper, { strict: false });
  }

  /** An event that was saved but never queued. */
  async function saveEvent(
    body: Message,
    ageSeconds: number,
    state: WebhookState = 'RECEIVED',
  ): Promise<string> {
    const events = database.getRepository(WebhookEvent);
    const event = await events.save(
      events.create({
        provider: 'fake',
        providerEventId: body.id,
        eventType: body.type,
        payload: body,
        state,
        receivedAt: new Date(Date.now() - ageSeconds * 1000),
      }),
    );
    return event.id;
  }

  const waitUntilPaid = (order: Order) =>
    waitFor(() =>
      database.getRepository(Order).existsBy({ id: order.id, state: 'PAID' }),
    );

  it('recovers an event that never reached the queue', async () => {
    const order = await insertOrder(database);
    await saveEvent(message(order), 120);

    const sweeper = await startWorker();
    expect(await sweeper.sweep()).toBe(1);
    await waitUntilPaid(order);
    expect(
      await database.getRepository(CourseAccess).countBy({ orderId: order.id }),
    ).toBe(1);
    // Nothing is left to do.
    expect(await sweeper.sweep()).toBe(0);
  });

  it('recovers an event whose job Redis lost', async () => {
    const order = await insertOrder(database);
    const body = message(order);
    await postRaw(api, JSON.stringify(body)).expect(200); // no worker yet
    await redis.executeCliCmd('FLUSHALL');
    await database.query(
      `UPDATE webhook_events SET received_at = now() - interval '2 minutes'`,
    );

    const sweeper = await startWorker();
    expect(await sweeper.sweep()).toBe(1);
    await waitUntilPaid(order);
  });

  it('leaves new, processed and failed events alone', async () => {
    const order = await insertOrder(database);
    await saveEvent(message(order), 5);
    await saveEvent(message(order), 120, 'PROCESSED');
    await saveEvent(message(order), 120, 'FAILED');

    const sweeper = await startWorker();
    expect(await sweeper.sweep()).toBe(0);
  });

  it('gives access once when two workers sweep together', async () => {
    const orders = await Promise.all(
      Array.from({ length: 10 }, () => insertOrder(database)),
    );
    await Promise.all(orders.map((order) => saveEvent(message(order), 120)));

    const sweepers = await Promise.all([startWorker(), startWorker()]);
    await Promise.all(
      sweepers.flatMap((sweeper) => [sweeper.sweep(), sweeper.sweep()]),
    );
    await Promise.all(orders.map(waitUntilPaid));

    const access = database.getRepository(CourseAccess);
    for (const { id } of orders) {
      expect(await access.countBy({ orderId: id })).toBe(1);
    }
  });

  it('stops quietly while Redis is down and keeps the events', async () => {
    const order = await insertOrder(database);
    await saveEvent(message(order), 120);
    await saveEvent(message(order), 120);

    const offline = await startApi(
      testEnv(postgres.getConnectionUri(), 'redis://127.0.0.1:1'),
    );
    try {
      const queue = offline.get(WebhookQueue, { strict: false });
      const sweeper = new WebhookSweeper(database, queue);
      expect(await sweeper.sweep()).toBe(0);
    } finally {
      await offline.close();
    }
    expect(
      await database.getRepository(WebhookEvent).countBy({ state: 'RECEIVED' }),
    ).toBe(2);
  });
});
