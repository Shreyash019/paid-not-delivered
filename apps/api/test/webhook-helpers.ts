import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureBodyParsers } from '../src/body-parsers.js';
import type { Env } from '../src/config/env.js';
import { Order } from '../src/modules/orders/order.entity.js';

export const courseId = '01900000-0000-7000-8000-000000000001';
export const secret = 'test-secret';
export const adminKey = 'test-admin-key';

export function testEnv(databaseUrl: string, redisUrl: string): Env {
  return {
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    PROVIDER_API_URL: 'http://127.0.0.1:1', // not called in these tests
    PROVIDER_API_KEY: 'unused',
    PROVIDER_WEBHOOK_SECRET: secret,
    ADMIN_API_KEY: adminKey,
    RECONCILE_EVERY_SECONDS: 3600, // tests start runs themselves
    RECONCILE_WAITING_SECONDS: 0,
    DEMO_ENABLED: true,
    DEMO_WAITING_SECONDS: 0,
    API_PORT: 3000,
  };
}

/** The same setup as main.ts. */
export async function startApi(env: Env): Promise<NestExpressApplication> {
  const testing = await Test.createTestingModule({
    imports: [AppModule.forRoot(env)],
  }).compile();
  const app = testing.createNestApplication<NestExpressApplication>({
    bodyParser: false,
  });
  configureBodyParsers(app);
  await app.init();
  return app;
}

export function insertOrder(
  database: DataSource,
  overrides: Partial<Order> = {},
): Promise<Order> {
  const orders = database.getRepository(Order);
  return orders.save(
    orders.create({
      customerId: randomUUID(),
      courseId,
      amountMinor: 500000,
      currency: 'INR',
      state: 'PENDING',
      providerOrderId: randomUUID(),
      ...overrides,
    }),
  );
}

export interface Message {
  id: string;
  type: string;
  data: {
    id: string;
    orderId: string;
    amountMinor: number;
    currency: string;
    capturedAt: string;
  };
}

export function message(
  order: Pick<Order, 'providerOrderId'>,
  data: Partial<Message['data']> = {},
  type = 'payment.captured',
): Message {
  return {
    id: randomUUID(),
    type,
    data: {
      id: randomUUID(),
      orderId: order.providerOrderId ?? 'missing',
      amountMinor: 500000,
      currency: 'INR',
      capturedAt: new Date().toISOString(),
      ...data,
    },
  };
}

export function sign(body: string, key = secret): string {
  return createHmac('sha256', key).update(body).digest('hex');
}

export function postRaw(
  app: NestExpressApplication,
  body: string,
  signature = sign(body),
) {
  return request(app.getHttpServer())
    .post('/v1/webhooks/fake')
    .set('content-type', 'application/json')
    .set('x-provider-signature', signature)
    .send(body);
}

export async function waitFor(check: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + 15_000;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('Timed out while waiting');
    await sleep(50);
  }
}
