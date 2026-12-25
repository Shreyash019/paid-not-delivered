import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { Env } from '../src/config/env.js';
import { CourseAccess } from '../src/modules/access/course-access.entity.js';
import { MismatchCase } from '../src/modules/cases/case.entity.js';
import { Order } from '../src/modules/orders/order.entity.js';
import { ReconciliationService } from '../src/modules/reconciliation/reconciliation.service.js';
import type { ReconciliationRun } from '../src/modules/reconciliation/run.entity.js';
import { RepairService } from '../src/modules/repair/repair.service.js';
import { WorkerModule } from '../src/worker.module.js';
import {
  adminKey,
  secret,
  startApi,
  testEnv,
  waitFor,
} from './webhook-helpers.js';

const providerKey = 'provider-key';
const providerDir = resolve(process.cwd(), '../fake-provider');
const run = promisify(execFile);

/**
 * The whole system: real PostgreSQL and Redis, our API and worker, and the
 * real fake provider in its own process (built by `pretest`).
 */
export async function startSystem() {
  const [postgres, redis, providerPort] = await Promise.all([
    new PostgreSqlContainer('postgres:18-alpine').start(),
    new RedisContainer('redis:8-alpine').start(),
    freePort(),
  ]);
  const providerUrl = `http://127.0.0.1:${providerPort}`;
  const env: Env = {
    ...testEnv(postgres.getConnectionUri(), redis.getConnectionUrl()),
    PROVIDER_API_URL: providerUrl,
    PROVIDER_API_KEY: providerKey,
  };

  const api: NestExpressApplication = await startApi(env);
  await api.listen(0, '127.0.0.1');
  const server = api.getHttpServer();
  const apiPort = (server.address() as AddressInfo).port;
  const database = api.get(DataSource);
  await database.runMigrations();

  const provider = await startProvider({
    FAKE_PROVIDER_DATABASE_URL: postgres
      .getConnectionUri()
      .replace(/\/[^/]*$/, '/fake_provider'),
    FAKE_PROVIDER_PORT: String(providerPort),
    PROVIDER_API_KEY: providerKey,
    PROVIDER_WEBHOOK_SECRET: secret,
    PROVIDER_WEBHOOK_URL: `http://127.0.0.1:${apiPort}/v1/webhooks/fake`,
  });

  const testing = await Test.createTestingModule({
    imports: [WorkerModule.forRoot(env)],
  }).compile();
  const worker: INestApplicationContext = await testing.init();

  async function callProvider(method: string, path: string, body: object) {
    const response = await fetch(providerUrl + path, {
      method,
      headers: {
        authorization: `Bearer ${providerKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`Provider answered ${response.status}`);
    }
    return (await response.json()) as { id: string };
  }

  return {
    env,
    api,
    worker,
    database,
    postgres,
    redis,
    reconciliation: worker.get(ReconciliationService, { strict: false }),
    repairs: worker.get(RepairService, { strict: false }),

    async createOrder(customerId: string, courseId: string): Promise<Order> {
      const response = await request(server)
        .post('/v1/orders')
        .send({ customerId, courseId })
        .expect(201);
      const { id } = response.body as { id: string };
      return database.getRepository(Order).findOneByOrFail({ id });
    },

    pay: (order: Order | null, options: object = {}) =>
      callProvider('POST', '/test/payments', {
        ...(order
          ? { orderId: order.providerOrderId }
          : { unknownOrder: true }),
        ...options,
      }),

    setOutage: (mode: 'none' | 'error') =>
      callProvider('PUT', '/test/outage', { mode }),

    /** A scheduled comparison. Ends a little later than now, because the
     *  provider's database runs in a container with its own clock. */
    async compare(): Promise<ReconciliationRun> {
      const worker = this.reconciliation;
      const result = await worker.runScheduled(new Date(Date.now() + 5000));
      if (!result) throw new Error('Another comparison was running');
      return result;
    },

    async orderState(id: string) {
      const [order, access, cases] = await Promise.all([
        database.getRepository(Order).findOneByOrFail({ id }),
        database.getRepository(CourseAccess).countBy({ orderId: id }),
        database.getRepository(MismatchCase).findBy({ orderId: id }),
      ]);
      return {
        order: order.state,
        access,
        cases: cases.map((c) => `${c.mismatchCode} ${c.state}`).sort(),
      };
    },

    admin: {
      get: (path: string) =>
        request(server).get(path).set('authorization', `Bearer ${adminKey}`),
      post: (path: string, body?: object) =>
        request(server)
          .post(path)
          .set('authorization', `Bearer ${adminKey}`)
          .send(body),
    },
    server,

    async stop(): Promise<void> {
      await worker.close();
      await api.close();
      provider.kill();
      await once(provider, 'exit');
      await Promise.all([postgres.stop(), redis.stop()]);
    },
  };
}

export type System = Awaited<ReturnType<typeof startSystem>>;

async function startProvider(
  settings: Record<string, string>,
): Promise<ChildProcess> {
  const options = {
    cwd: providerDir,
    env: { PATH: process.env.PATH, ...settings },
  };
  await run('node', ['dist/database/create-database.js'], options);
  await run(
    'node',
    [
      'node_modules/typeorm/cli.js',
      'migration:run',
      '-d',
      'dist/database/data-source.js',
    ],
    options,
  );
  const provider = spawn('node', ['dist/main.js'], {
    ...options,
    stdio: 'ignore',
  });
  await waitFor(() =>
    fetch(`http://127.0.0.1:${settings.FAKE_PROVIDER_PORT}/`).then(
      () => true,
      () => false,
    ),
  );
  return provider;
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}
