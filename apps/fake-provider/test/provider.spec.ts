import { createHmac, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { ProviderOrder } from '../src/payments/entities.js';

const apiKey = 'test-key';
const secret = 'test-secret';

interface Received {
  id: string;
  type: string;
  body: string;
  signature: unknown;
}
interface Payment {
  id: string;
  orderId: string;
  reference: string;
  amountMinor: number;
  currency: string;
}
interface Page {
  payments: Payment[];
  nextAfter: string | null;
}

describe('fake provider', () => {
  let postgres: StartedPostgreSqlContainer;
  let app: INestApplication<Server>;
  let database: DataSource;
  let receiver: Server;
  let received: Received[] = [];

  beforeAll(async () => {
    receiver = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const { id, type } = JSON.parse(body) as Received;
        const signature = req.headers['x-provider-signature'];
        received.push({ id, type, body, signature });
        res.end();
      });
    });
    await new Promise<void>((done) => receiver.listen(0, '127.0.0.1', done));
    const { port } = receiver.address() as AddressInfo;

    postgres = await new PostgreSqlContainer('postgres:18-alpine').start();
    const testing = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({
          FAKE_PROVIDER_DATABASE_URL: postgres.getConnectionUri(),
          FAKE_PROVIDER_PORT: 4000,
          PROVIDER_API_KEY: apiKey,
          PROVIDER_WEBHOOK_SECRET: secret,
          PROVIDER_WEBHOOK_URL: `http://127.0.0.1:${port}/hook`,
        }),
      ],
    }).compile();
    app = testing.createNestApplication();
    await app.listen(0, '127.0.0.1');
    database = app.get(DataSource);
    await database.runMigrations();
  });

  beforeEach(() => {
    received = [];
  });

  afterAll(async () => {
    await app?.close();
    receiver?.close();
    await postgres?.stop();
  });

  const auth = { authorization: `Bearer ${apiKey}` };
  const post = (path: string, body: object) =>
    request(app.getHttpServer()).post(path).set(auth).send(body);
  const get = (path: string) =>
    request(app.getHttpServer()).get(path).set(auth);
  const setOutage = (mode: string) =>
    request(app.getHttpServer())
      .put('/test/outage')
      .set(auth)
      .send({ mode })
      .expect(200);

  async function newOrder(): Promise<string> {
    const response = await post('/v1/orders', {
      reference: randomUUID(),
      amountMinor: 500000,
      currency: 'INR',
    }).expect(201);
    return (response.body as { id: string }).id;
  }

  async function pay(body: object): Promise<Payment> {
    const response = await post('/test/payments', body).expect(201);
    return response.body as Payment;
  }

  async function paymentsOf(orderId: string): Promise<Payment[]> {
    const response = await get(`/v1/orders/${orderId}/payments`).expect(200);
    return (response.body as Page).payments;
  }

  it('saves a payment and sends signed webhooks', async () => {
    const orderId = await newOrder();
    const payment = await pay({ orderId });

    expect(await paymentsOf(orderId)).toEqual([payment]);
    expect(payment).toMatchObject({ amountMinor: 500000, currency: 'INR' });
    expect(received.map(({ type }) => type)).toEqual([
      'payment.authorized',
      'payment.captured',
    ]);
    for (const { body, signature } of received) {
      const expected = createHmac('sha256', secret).update(body).digest('hex');
      expect(signature).toBe(expected);
    }
  });

  it('loses the webhook but keeps the payment', async () => {
    const orderId = await newOrder();
    await pay({ orderId, webhook: 'lose' });
    expect(received).toEqual([]);
    expect(await paymentsOf(orderId)).toHaveLength(1);
  });

  it('repeats the same event five times, byte for byte', async () => {
    await pay({ orderId: await newOrder(), webhook: 'repeat' });
    const captured = received.filter(({ type }) => type.endsWith('captured'));
    expect(captured).toHaveLength(5);
    expect(new Set(captured.map(({ id }) => id)).size).toBe(1);
    expect(new Set(captured.map(({ body }) => body)).size).toBe(1);
  });

  it('sends webhooks in the wrong order', async () => {
    await pay({ orderId: await newOrder(), webhook: 'wrong_order' });
    expect(received.map(({ type }) => type)).toEqual([
      'payment.captured',
      'payment.authorized',
    ]);
  });

  it('delays the webhook', async () => {
    await pay({ orderId: await newOrder(), webhook: 'delay', delayMs: 500 });
    expect(received).toEqual([]);
    for (let i = 0; i < 100 && received.length < 2; i++) {
      await sleep(50);
    }
    expect(received).toHaveLength(2);
  });

  it('allows a wrong amount, a second payment and an unknown order', async () => {
    const orderId = await newOrder();
    await pay({ orderId, amountMinor: 1, webhook: 'lose' });
    await pay({ orderId, currency: 'USD', webhook: 'lose' });
    expect(await paymentsOf(orderId)).toMatchObject([
      { amountMinor: 1, currency: 'INR' },
      { amountMinor: 500000, currency: 'USD' },
    ]);

    const unknown = await pay({ unknownOrder: true, webhook: 'lose' });
    expect(unknown.reference).toMatch(/^unknown-/);
  });

  it('refuses a payment with both or neither kind of order', async () => {
    await post('/test/payments', {}).expect(400);
    await post('/test/payments', {
      orderId: randomUUID(),
      unknownOrder: true,
    }).expect(400);
  });

  it('creates one order when a reference is sent 10 times together', async () => {
    const reference = randomUUID();
    const body = { reference, amountMinor: 100, currency: 'INR' };
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => post('/v1/orders', body).expect(201)),
    );
    const ids = responses.map((response) => (response.body as Payment).id);
    expect(new Set(ids).size).toBe(1);
    expect(
      await database.getRepository(ProviderOrder).countBy({ reference }),
    ).toBe(1);

    await post('/v1/orders', { ...body, amountMinor: 200 }).expect(409);
  });

  it('lists every payment in a time window, page by page', async () => {
    const from = new Date().toISOString();
    const orderId = await newOrder();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      ids.push((await pay({ orderId, webhook: 'lose' })).id);
    }
    const to = new Date(Date.now() + 1000).toISOString();

    const found: string[] = [];
    let after: string | null = null;
    do {
      const query = new URLSearchParams({ from, to, limit: '2' });
      if (after) query.set('after', after);
      const response = await get(`/v1/payments?${query}`).expect(200);
      const page = response.body as Page;
      found.push(...page.payments.map(({ id }) => id));
      after = page.nextAfter;
    } while (after);
    expect(found).toEqual(ids);

    const earlier = new URLSearchParams({
      from: '2020-01-01T00:00:00Z',
      to: '2020-01-02T00:00:00Z',
    });
    const response = await get(`/v1/payments?${earlier}`).expect(200);
    expect(response.body).toEqual({ payments: [], nextAfter: null });
  });

  it('deletes only the named orders, with their payments, and can repeat it', async () => {
    const gone = randomUUID();
    const body = { reference: gone, amountMinor: 100, currency: 'INR' };
    const created = await post('/v1/orders', body).expect(201);
    const { id } = created.body as { id: string };
    await pay({ orderId: id, webhook: 'lose' });
    const kept = await newOrder();
    await pay({ orderId: kept, webhook: 'lose' });

    for (const deleted of [1, 0]) {
      const response = await request(app.getHttpServer())
        .delete('/test/orders')
        .set(auth)
        .send({ references: [gone, 'never-existed'] })
        .expect(200);
      expect(response.body).toEqual({ deleted });
    }
    await get(`/v1/orders/${id}/payments`).expect(404);
    expect(await paymentsOf(kept)).toHaveLength(1);
  });

  it('refuses calls without the API key', async () => {
    const server = app.getHttpServer();
    await request(server).get('/v1/payments').expect(401);
    await request(server).post('/test/payments').send({}).expect(401);
  });

  it('answers 503 during an outage', async () => {
    await setOutage('error');
    try {
      await get(`/v1/orders/${randomUUID()}/payments`).expect(503);
    } finally {
      await setOutage('none');
    }
  });

  it('does the work but never answers in timeout mode', async () => {
    const reference = randomUUID();
    const { port } = app.getHttpServer().address() as AddressInfo;
    await setOutage('timeout');
    try {
      await expect(
        fetch(`http://127.0.0.1:${port}/v1/orders`, {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json' },
          body: JSON.stringify({ reference, amountMinor: 1, currency: 'INR' }),
          signal: AbortSignal.timeout(700),
        }),
      ).rejects.toThrow(/timeout/);
    } finally {
      await setOutage('none');
    }
    expect(
      await database.getRepository(ProviderOrder).countBy({ reference }),
    ).toBe(1);
  });
});
