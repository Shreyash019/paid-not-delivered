import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { databaseOptions } from '../src/database/database-options.js';
import { CourseAccess } from '../src/modules/access/course-access.entity.js';
import { Course } from '../src/modules/courses/course.entity.js';
import { Order } from '../src/modules/orders/order.entity.js';
import { OrdersModule } from '../src/modules/orders/orders.module.js';
import { PaymentsModule } from '../src/modules/payments/payments.module.js';
import { type ProviderStub, startProviderStub } from './provider-stub.js';

const courseId = '01900000-0000-7000-8000-000000000001';

interface OrderBody {
  id: string;
  providerOrderId: string | null;
}

describe('orders, courses and access', () => {
  let postgres: StartedPostgreSqlContainer;
  let app: INestApplication<Server>;
  let database: DataSource;
  let provider: ProviderStub;

  beforeAll(async () => {
    provider = await startProviderStub();
    postgres = await new PostgreSqlContainer('postgres:18-alpine').start();
    const testing = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot(databaseOptions(postgres.getConnectionUri())),
        PaymentsModule.forRoot(provider.url, 'test-key'),
        OrdersModule,
      ],
    }).compile();
    app = testing.createNestApplication();
    await app.init();
    database = app.get(DataSource);
    await database.runMigrations();
  });

  afterAll(async () => {
    await app?.close();
    await postgres?.stop();
    provider?.close();
  });

  beforeEach(() => {
    provider.mode = 'ok';
  });

  const postOrder = (body: object) =>
    request(app.getHttpServer()).post('/v1/orders').send(body);

  async function createOrder(customerId: string): Promise<string> {
    const response = await postOrder({ customerId, courseId }).expect(201);
    return (response.body as OrderBody).id;
  }

  it('creates a pending order at the course price and reads it back', async () => {
    const customerId = randomUUID();
    const id = await createOrder(customerId);

    const response = await request(app.getHttpServer())
      .get(`/v1/orders/${id}`)
      .expect(200);
    expect(response.body).toMatchObject({
      id,
      customerId,
      courseId,
      amountMinor: 500000,
      currency: 'INR',
      state: 'PENDING',
      providerOrderId: provider.orders.get(id),
      access: null,
    });
  });

  it('keeps the old price on an order when the course price changes', async () => {
    const courses = database.getRepository(Course);
    const course = await courses.save(
      courses.create({ title: 'Temporary', priceMinor: 100, currency: 'INR' }),
    );
    const created = await postOrder({
      customerId: randomUUID(),
      courseId: course.id,
    }).expect(201);
    await courses.update(course.id, { priceMinor: 999 });

    const order = await database
      .getRepository(Order)
      .findOneByOrFail({ id: (created.body as OrderBody).id });
    expect(order.amountMinor).toBe(100);
  });

  it('refuses an amount sent by the browser and saves nothing', async () => {
    const customerId = randomUUID();
    await postOrder({ customerId, courseId, amountMinor: 1 }).expect(400);
    expect(await database.getRepository(Order).countBy({ customerId })).toBe(0);
  });

  it('answers 404 for an unknown course or order, and 400 for a bad id', async () => {
    const server = app.getHttpServer();
    await postOrder({
      customerId: randomUUID(),
      courseId: randomUUID(),
    }).expect(404);
    await request(server).get(`/v1/orders/${randomUUID()}`).expect(404);
    await request(server).get('/v1/orders/not-a-uuid').expect(400);
  });

  it('answers 409 when the customer already has access', async () => {
    const customerId = randomUUID();
    await database
      .getRepository(CourseAccess)
      .insert({ customerId, courseId, orderId: null, source: 'GIFT' });
    await postOrder({ customerId, courseId }).expect(409);
  });

  it('keeps one purchased access per order when 10 inserts run together', async () => {
    const customerId = randomUUID();
    const orderId = await createOrder(customerId);
    const access = database.getRepository(CourseAccess);

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        access.insert({ customerId, courseId, orderId, source: 'PURCHASE' }),
      ),
    );

    const failures = results.filter((result) => result.status === 'rejected');
    expect(failures).toHaveLength(9);
    for (const failure of failures) {
      expect(String(failure.reason)).toMatch(
        /course_access_one_purchase_per_order/,
      );
    }
    expect(await access.countBy({ orderId })).toBe(1);
  });

  it('refuses purchased access without an order, and a gift with one', async () => {
    const customerId = randomUUID();
    const orderId = await createOrder(customerId);
    const access = database.getRepository(CourseAccess);
    const rule = /course_access_order_only_for_purchase/;

    await expect(
      access.insert({
        customerId,
        courseId,
        orderId: null,
        source: 'PURCHASE',
      }),
    ).rejects.toThrow(rule);
    await expect(
      access.insert({ customerId, courseId, orderId, source: 'GIFT' }),
    ).rejects.toThrow(rule);
  });

  it('refuses an order state that is not in the plan', async () => {
    const orderId = await createOrder(randomUUID());
    await expect(
      database.query(`UPDATE orders SET state = 'SHIPPED' WHERE id = $1`, [
        orderId,
      ]),
    ).rejects.toThrow(/orders_state_valid/);
  });

  it('keeps the order PENDING on a provider timeout, and a retry finishes it', async () => {
    const retry = (id: string) =>
      request(app.getHttpServer()).post(`/v1/orders/${id}/retry-provider`);

    provider.mode = 'timeout';
    const created = await postOrder({
      customerId: randomUUID(),
      courseId,
    }).expect(201);
    const { id } = created.body as OrderBody;
    expect(created.body).toMatchObject({
      state: 'PENDING',
      providerOrderId: null,
    });
    // The provider did create it. Only the reply was lost.
    const providerOrderId = provider.orders.get(id);
    expect(providerOrderId).toBeDefined();

    provider.mode = 'error';
    await retry(id).expect(503);

    provider.mode = 'ok';
    const results = await Promise.all([retry(id), retry(id), retry(id)]);
    for (const result of results) {
      expect(result.status).toBe(200);
      expect(result.body).toMatchObject({ state: 'PENDING', providerOrderId });
    }

    // Once the id is known, the provider isn't called again.
    const calls = provider.calls;
    await retry(id).expect(200);
    expect(provider.calls).toBe(calls);
  });
});
