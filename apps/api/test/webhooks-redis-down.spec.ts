import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import { DataSource } from 'typeorm';
import { WebhookEvent } from '../src/modules/webhooks/webhook-event.entity.js';
import {
  insertOrder,
  message,
  postRaw,
  startApi,
  testEnv,
} from './webhook-helpers.js';

describe('webhooks while Redis is down', () => {
  let postgres: StartedPostgreSqlContainer;

  beforeAll(async () => {
    postgres = await new PostgreSqlContainer('postgres:18-alpine').start();
  });

  afterAll(async () => {
    await postgres?.stop();
  });

  async function expectSavedNotQueued(api: NestExpressApplication) {
    const database = api.get(DataSource);
    const body = message(await insertOrder(database));
    const started = Date.now();
    await postRaw(api, JSON.stringify(body)).expect(200);
    expect(Date.now() - started).toBeLessThan(3000);

    const event = await database
      .getRepository(WebhookEvent)
      .findOneByOrFail({ providerEventId: body.id });
    expect(event.state).toBe('RECEIVED');
  }

  it('saves the event and answers 200 when Redis stops', async () => {
    const redis = await new RedisContainer('redis:8-alpine').start();
    const api = await startApi(
      testEnv(postgres.getConnectionUri(), redis.getConnectionUrl()),
    );
    try {
      await api.get(DataSource).runMigrations();
      await redis.stop();
      await expectSavedNotQueued(api);
    } finally {
      await api.close();
    }
  });

  it('does the same when Redis was never reachable', async () => {
    const api = await startApi(
      testEnv(postgres.getConnectionUri(), 'redis://127.0.0.1:1'),
    );
    try {
      await api.get(DataSource).runMigrations();
      await expectSavedNotQueued(api);
    } finally {
      await api.close();
    }
  });
});
