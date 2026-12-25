import { randomInt } from 'node:crypto';
import request from 'supertest';
import { DemoSession } from '../src/modules/demo/demo.entities.js';
import { ReconciliationRun } from '../src/modules/reconciliation/run.entity.js';
import { Repair } from '../src/modules/repair/repair.entity.js';
import { startSystem, type System } from './system.js';
import { waitFor } from './webhook-helpers.js';

interface DemoOrder {
  id: string;
  scenario: string;
  state: string;
  paid: object[];
  paymentsKnown: number;
  hasAccess: boolean;
  cases: { code: string; state: string }[];
}
interface State {
  purchasesLeft: number;
  lastCheck: { id: string; state: string; casesOpened: number } | null;
  orders: DemoOrder[];
}

const randomIp = () =>
  `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;

describe('demo', () => {
  let system: System;

  beforeAll(async () => {
    system = await startSystem();
  });

  afterAll(async () => {
    await system?.stop();
  });

  afterEach(() => {
    system.env.DEMO_ENABLED = true;
  });

  async function newVisitor(ip = randomIp()) {
    const started = await request(system.server)
      .post('/v1/demo/sessions')
      .set('x-demo-client-ip', ip)
      .expect(201);
    const { token } = started.body as { token: string };
    const auth = { authorization: `Bearer ${token}` };
    const visitor = {
      buy: (scenario: string) =>
        request(system.server)
          .post('/v1/demo/purchases')
          .set(auth)
          .send({ scenario }),
      get: (path: string) =>
        request(system.server).get(`/v1/demo/${path}`).set(auth),
      async state(): Promise<State> {
        return (await visitor.get('state').expect(200)).body as State;
      },
      async check(): Promise<State> {
        const response = await request(system.server)
          .post('/v1/demo/checks')
          .set(auth)
          .expect(202);
        const { runId } = response.body as { runId: string };
        await waitFor(() =>
          system.database
            .getRepository(ReconciliationRun)
            .existsBy({ id: runId, state: 'COMPLETED' }),
        );
        return visitor.state();
      },
    };
    return visitor;
  }

  const summary = ({ orders }: State) =>
    Object.fromEntries(
      orders.map((order) => [
        order.scenario,
        [
          `paid ${order.paid.length}, known ${order.paymentsKnown}`,
          order.state,
          order.hasAccess ? 'access' : 'locked',
          ...order.cases.map(({ code, state }) => `${code} ${state}`),
        ].join(', '),
      ]),
    );

  it('ends each of the six buttons in the right state', async () => {
    const visitor = await newVisitor();
    for (const scenario of [
      'normal',
      'lost_webhook',
      'repeated_webhook',
      'wrong_order',
      'wrong_amount',
      'paid_twice',
    ]) {
      await visitor.buy(scenario).expect(201);
    }
    const healthy = 'paid 1, known 1, PAID, access';
    await waitFor(async () => {
      const { orders } = await visitor.state();
      return orders.every(
        ({ scenario, paid, paymentsKnown }) =>
          scenario === 'lost_webhook' || paymentsKnown === paid.length,
      );
    });
    // Before the check, the lost webhook is visible: paid, but not known.
    expect(summary(await visitor.state())).toMatchObject({
      normal: healthy,
      lost_webhook: 'paid 1, known 0, PENDING, locked',
      wrong_amount: 'paid 1, known 1, PENDING, locked',
    });

    // A scheduled run must not repair it before the visitor presses the button.
    await system.compare();
    expect(summary(await visitor.state())).toMatchObject({
      lost_webhook: 'paid 1, known 0, PENDING, locked',
    });

    const expected = {
      normal: healthy,
      lost_webhook: `${healthy}, PAID_ORDER_PENDING REPAIRED`,
      repeated_webhook: healthy,
      wrong_order: healthy,
      wrong_amount:
        'paid 1, known 1, PENDING, locked, AMOUNT_MISMATCH IN_REVIEW',
      paid_twice: expect.stringMatching(
        /^paid 2, known 2, .*DUPLICATE_PAYMENT IN_REVIEW$/,
      ) as string,
    };
    expect(summary(await visitor.check())).toEqual(expected);
    expect(summary(await visitor.check())).toEqual({
      ...expected,
      lost_webhook: `${healthy}, PAID_ORDER_PENDING VERIFIED`,
    });
  });

  it("keeps visitors away from each other's orders", async () => {
    const [one, two] = await Promise.all([newVisitor(), newVisitor()]);
    const bought = await one.buy('lost_webhook').expect(201);
    const { orderId } = bought.body as { orderId: string };

    expect((await two.state()).orders).toEqual([]);
    await two.get(`orders/${orderId}/timeline`).expect(404);
    await one.get(`orders/${orderId}/timeline`).expect(200);

    // Visitor two's check must not repair visitor one's order.
    await two.check();
    expect((await one.state()).orders[0]?.state).toBe('PENDING');
  });

  it('gives each visitor their own result when both check together', async () => {
    const visitors = await Promise.all([newVisitor(), newVisitor()]);
    await Promise.all(visitors.map((v) => v.buy('lost_webhook').expect(201)));
    const states = await Promise.all(visitors.map((v) => v.check()));
    for (const { orders, lastCheck } of states) {
      expect(lastCheck?.casesOpened).toBe(1);
      expect(orders).toHaveLength(1);
      expect(orders[0]).toMatchObject({ state: 'PAID', hasAccess: true });
    }
  });

  it('stops at 20 purchases, even when clicked together', async () => {
    const visitor = await newVisitor();
    await system.database.query(
      'UPDATE demo_sessions SET purchase_count = 18 WHERE purchase_count = 0',
    );
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => visitor.buy('normal')),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([
      201, 201, 429, 429, 429,
    ]);
    expect((await visitor.state()).purchasesLeft).toBe(0);
  });

  it('refuses unknown and expired sessions', async () => {
    const { server, database } = system;
    await request(server).get('/v1/demo/state').expect(401);
    await request(server)
      .get('/v1/demo/state')
      .set('authorization', 'Bearer made-up')
      .expect(401);

    const visitor = await newVisitor();
    await visitor.state();
    await database
      .getRepository(DemoSession)
      .createQueryBuilder()
      .update()
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .execute();
    await visitor.get('state').expect(401);
    await visitor.buy('normal').expect(401);
  });

  it('does not exist when it is turned off', async () => {
    system.env.DEMO_ENABLED = false;
    await request(system.server).post('/v1/demo/sessions').expect(404);
    await request(system.server).get('/v1/demo/state').expect(404);
  });

  it('never repairs a demo order twice', async () => {
    const visitor = await newVisitor();
    await visitor.buy('lost_webhook').expect(201);
    await Promise.all([visitor.check(), visitor.check(), visitor.check()]);
    const [order] = (await visitor.state()).orders;
    expect(order?.cases).toHaveLength(1);
    const repairs = await system.database
      .getRepository(Repair)
      .createQueryBuilder('repair')
      .innerJoin('cases', 'c', 'c.id = repair.case_id')
      .where('c.order_id = :id', { id: order?.id })
      .getCount();
    expect(repairs).toBe(1);
  });
});
