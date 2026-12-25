import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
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
import { AppModule } from '../src/app.module.js';
import { loadEnv } from '../src/config/env.js';

describe('project setup', () => {
  let postgres: StartedPostgreSqlContainer;
  let redis: StartedRedisContainer;
  let app: INestApplication<Server>;

  beforeEach(async () => {
    [postgres, redis] = await Promise.all([
      new PostgreSqlContainer('postgres:18-alpine').start(),
      new RedisContainer('redis:8-alpine').start(),
    ]);
    const env = loadEnv({
      DATABASE_URL: postgres.getConnectionUri(),
      REDIS_URL: redis.getConnectionUrl(),
      PROVIDER_API_URL: 'http://127.0.0.1:1', // not called in these tests
      PROVIDER_API_KEY: 'unused',
      PROVIDER_WEBHOOK_SECRET: 'unused',
      ADMIN_API_KEY: 'unused',
    });
    const testing = await Test.createTestingModule({
      imports: [AppModule.forRoot(env)],
    }).compile();
    app = testing.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
    await Promise.all([postgres?.stop(), redis?.stop()]);
  });

  it('runs migrations on an empty database and reports healthy', async () => {
    const database = app.get(DataSource);
    await database.runMigrations();
    expect(await database.showMigrations()).toBe(false); // none are pending

    await request(app.getHttpServer())
      .get('/health')
      .expect(200, { database: 'up', redis: 'up' });
  });

  it('returns 503 when PostgreSQL is down', async () => {
    await postgres.stop();

    const response = await request(app.getHttpServer()).get('/health');
    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({ database: 'down', redis: 'up' });
  });

  it('stays available when only Redis is down', async () => {
    await redis.stop();

    await request(app.getHttpServer())
      .get('/health')
      .expect(200, { database: 'up', redis: 'down' });
  });
});
