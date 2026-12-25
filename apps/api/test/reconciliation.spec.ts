import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { CourseAccess } from '../src/modules/access/course-access.entity.js';
import { MismatchCase } from '../src/modules/cases/case.entity.js';
import { Order } from '../src/modules/orders/order.entity.js';
import { Payment } from '../src/modules/payments/payment.entity.js';
import { ReconciliationRun } from '../src/modules/reconciliation/run.entity.js';
import { Repair } from '../src/modules/repair/repair.entity.js';
import { startSystem, type System } from './system.js';
import { courseId, insertOrder, waitFor } from './webhook-helpers.js';

describe('comparison, cases and repair', () => {
  let system: System;

  beforeAll(async () => {
    system = await startSystem();
  });

  afterAll(async () => {
    await system?.stop();
  });

  afterEach(() => {
    system.env.RECONCILE_WAITING_SECONDS = 0;
  });

  const newOrder = () => system.createOrder(randomUUID(), courseId);
  const lose = { webhook: 'lose' };

  async function caseOf(order: Order, code: string): Promise<MismatchCase> {
    const cases = await system.database
      .getRepository(MismatchCase)
      .findBy({ orderId: order.id });
    const found = cases.find(({ mismatchCode }) => mismatchCode === code);
    if (!found) throw new Error(`No ${code} case`);
    return found;
  }

  /** Opens a repairable case but stops before the repair. */
  async function openCase(order: Order): Promise<MismatchCase> {
    await system.pay(order, lose);
    const repair = jest
      .spyOn(system.repairs, 'repair')
      .mockRejectedValue(new Error('not now'));
    try {
      await system.compare();
    } finally {
      repair.mockRestore();
    }
    const found = await caseOf(order, 'PAID_ORDER_PENDING');
    expect(found.state).toBe('OPEN');
    return found;
  }

  it('finds a lost webhook, repairs it, and verifies it in the next run', async () => {
    const order = await newOrder();
    await system.pay(order, lose);
    expect(await system.orderState(order.id)).toEqual({
      order: 'PENDING',
      access: 0,
      cases: [],
    });

    expect((await system.compare()).state).toBe('COMPLETED');
    expect(await system.orderState(order.id)).toEqual({
      order: 'PAID',
      access: 1,
      cases: ['PAID_ORDER_PENDING REPAIRED'],
    });
    const { id } = await caseOf(order, 'PAID_ORDER_PENDING');
    const repair = await system.database
      .getRepository(Repair)
      .findOneByOrFail({ caseId: id });
    expect(repair).toMatchObject({
      beforeData: { orderState: 'PENDING', access: null },
      afterData: { orderState: 'PAID', access: 'ACTIVE' },
      result: 'APPLIED',
    });

    await system.compare();
    expect((await system.orderState(order.id)).cases).toEqual([
      'PAID_ORDER_PENDING VERIFIED',
    ]);

    const timeline = await request(system.server)
      .get(`/v1/orders/${order.id}/timeline`)
      .expect(200);
    const steps = (timeline.body as { timeline: { what: string }[] }).timeline;
    expect(steps.map(({ what }) => what).sort()).toEqual([
      'case.opened',
      'case.repaired',
      'case.verified',
      'order.created',
      'order.fulfilled',
      'payment.captured',
    ]);
  });

  it('repairs a paid order that has no access', async () => {
    const order = await newOrder();
    await system.pay(order, lose);
    await system.database
      .getRepository(Order)
      .update(order.id, { state: 'PAID' });
    await system.compare();
    expect(await system.orderState(order.id)).toEqual({
      order: 'PAID',
      access: 1,
      cases: ['PAID_NO_ACCESS REPAIRED'],
    });
  });

  it('sends unclear cases to a person and changes nothing', async () => {
    const [wrongAmount, wrongCurrency, twice, cancelled] = await Promise.all([
      newOrder(),
      newOrder(),
      newOrder(),
      newOrder(),
    ]);
    await system.pay(wrongAmount, { ...lose, amountMinor: 1 });
    await system.pay(wrongCurrency, { ...lose, currency: 'USD' });
    await system.pay(twice, lose);
    await system.pay(twice, lose);
    await system.pay(cancelled, lose);
    await system.database
      .getRepository(Order)
      .update(cancelled.id, { state: 'CANCELLED' });
    const unknown = await system.pay(null, lose);

    await system.compare();
    const second = await system.compare();
    expect(second.casesOpened).toBe(0); // still one case per problem

    const mismatch = {
      order: 'PENDING',
      access: 0,
      cases: ['AMOUNT_MISMATCH IN_REVIEW'],
    };
    expect(await system.orderState(wrongAmount.id)).toEqual(mismatch);
    expect(await system.orderState(wrongCurrency.id)).toEqual(mismatch);
    expect(await system.orderState(twice.id)).toEqual({
      order: 'PENDING',
      access: 0,
      cases: ['DUPLICATE_PAYMENT IN_REVIEW'],
    });
    expect(await system.orderState(cancelled.id)).toEqual({
      order: 'CANCELLED',
      access: 0,
      cases: ['PAID_NO_ACCESS IN_REVIEW'],
    });
    const payment = await system.database
      .getRepository(Payment)
      .findOneByOrFail({ providerPaymentId: unknown.id });
    expect(
      await system.database
        .getRepository(MismatchCase)
        .findBy({ paymentId: payment.id }),
    ).toMatchObject([{ mismatchCode: 'UNKNOWN_ORDER', state: 'IN_REVIEW' }]);
  });

  it('reports one case when a customer pays two orders for one course', async () => {
    const customerId = randomUUID();
    const first = await system.createOrder(customerId, courseId);
    const second = await system.createOrder(customerId, courseId);
    await system.pay(second); // the later order is paid first
    await system.pay(first);
    await system.compare();
    await system.compare();

    // Each order gave its access once. A person decides about the money.
    expect(await system.orderState(second.id)).toEqual({
      order: 'PAID',
      access: 1,
      cases: [],
    });
    expect(await system.orderState(first.id)).toMatchObject({
      order: 'PAID',
      access: 1,
    });
    expect((await system.orderState(first.id)).cases).toContain(
      'DUPLICATE_PAYMENT IN_REVIEW',
    );
  });

  it('reports purchased access without a payment, but not a gift', async () => {
    const access = system.database.getRepository(CourseAccess);
    const known = await newOrder();
    // The provider has never heard of this one and answers 404.
    const unknown = await insertOrder(system.database, { state: 'PAID' });
    for (const { customerId, id } of [known, unknown]) {
      await access.insert({
        customerId,
        courseId,
        orderId: id,
        source: 'PURCHASE',
      });
    }
    await access.insert({
      customerId: randomUUID(),
      courseId,
      orderId: null,
      source: 'GIFT',
    });

    const run = await system.compare();
    expect(run).toMatchObject({ state: 'COMPLETED', casesOpened: 2 });
    for (const { id } of [known, unknown]) {
      expect((await system.orderState(id)).cases).toEqual([
        'ACCESS_NO_PAYMENT IN_REVIEW',
      ]);
    }
    await access.delete({ orderId: known.id });
    await access.delete({ orderId: unknown.id });
  });

  it('opens no case while the provider is down, and catches up later', async () => {
    const order = await newOrder();
    await system.pay(order, lose);
    const cases = system.database.getRepository(MismatchCase);
    const before = await cases.count();

    await system.setOutage('error');
    try {
      const failed = await system.compare();
      expect(failed.state).toBe('FAILED');
      expect(failed.error).toMatch(/503/);
      expect(await cases.count()).toBe(before);
    } finally {
      await system.setOutage('none');
    }

    await system.compare();
    expect(await system.orderState(order.id)).toMatchObject({
      order: 'PAID',
      access: 1,
    });
  });

  it('leaves a recent payment alone', async () => {
    const order = await newOrder();
    await system.pay(order, lose);
    system.env.RECONCILE_WAITING_SECONDS = 600;
    await system.compare();
    expect(await system.orderState(order.id)).toEqual({
      order: 'PENDING',
      access: 0,
      cases: [],
    });
  });

  it('shows a dry run without changing anything, then repairs', async () => {
    const order = await newOrder();
    const { id } = await openCase(order);

    const dry = await system.admin
      .post(`/v1/cases/${id}/repair?dryRun=true`)
      .expect(200);
    expect(dry.body).toEqual({
      dryRun: true,
      status: 'REPAIRED',
      reason: null,
      before: { orderState: 'PENDING', access: null },
      after: { orderState: 'PAID', access: 'ACTIVE' },
    });
    expect(await system.orderState(order.id)).toEqual({
      order: 'PENDING',
      access: 0,
      cases: ['PAID_ORDER_PENDING OPEN'],
    });

    await system.admin.post(`/v1/cases/${id}/repair`).expect(200);
    expect(await system.orderState(order.id)).toMatchObject({
      order: 'PAID',
      access: 1,
    });
    const shown = await system.admin.get(`/v1/cases/${id}`).expect(200);
    expect(shown.body).toMatchObject({
      state: 'REPAIRED',
      timeline: [
        { action: 'case.opened' },
        { action: 'case.repaired', actor: 'admin' },
      ],
    });
  });

  it('checks again before a repair: a second payment stops it', async () => {
    const order = await newOrder();
    const { id } = await openCase(order);
    await system.pay(order, lose); // after the case was opened

    const response = await system.admin
      .post(`/v1/cases/${id}/repair`)
      .expect(200);
    expect(response.body).toMatchObject({
      status: 'NEEDS_REVIEW',
      reason: 'DUPLICATE_PAYMENT',
    });
    expect(await system.orderState(order.id)).toEqual({
      order: 'PENDING',
      access: 0,
      cases: ['PAID_ORDER_PENDING IN_REVIEW'],
    });
  });

  it('keeps a case open when the provider is down during a repair', async () => {
    const order = await newOrder();
    const { id } = await openCase(order);
    await system.setOutage('error');
    try {
      await system.admin.post(`/v1/cases/${id}/repair`).expect(503);
    } finally {
      await system.setOutage('none');
    }
    expect((await system.orderState(order.id)).cases).toEqual([
      'PAID_ORDER_PENDING OPEN',
    ]);
    // The next run tries every open case again.
    await system.compare();
    expect((await system.orderState(order.id)).order).toBe('PAID');
  });

  it('sends a repair that did not hold to a person', async () => {
    const order = await newOrder();
    await system.pay(order, lose);
    await system.compare();
    await system.database
      .getRepository(CourseAccess)
      .delete({ orderId: order.id });

    await system.compare();
    const { cases } = await system.orderState(order.id);
    expect(cases).toContain('PAID_ORDER_PENDING IN_REVIEW');
  });

  it('closes a case with a reason, and reopens only for something new', async () => {
    const order = await newOrder();
    await system.pay(order, lose);
    await system.pay(order, lose);
    await system.compare();
    const { id } = await caseOf(order, 'DUPLICATE_PAYMENT');

    await system.admin.post(`/v1/cases/${id}/close`, {}).expect(400);
    await system.admin
      .post(`/v1/cases/${id}/close`, { reason: 'Refunded one by hand' })
      .expect(200);
    await system.admin
      .post(`/v1/cases/${id}/close`, { reason: 'Again' })
      .expect(409);

    await system.compare();
    expect((await system.orderState(order.id)).cases).toEqual([
      'DUPLICATE_PAYMENT CLOSED',
    ]);

    await system.pay(order, lose); // a third payment
    await system.compare();
    expect((await system.orderState(order.id)).cases).toEqual([
      'DUPLICATE_PAYMENT CLOSED',
      'DUPLICATE_PAYMENT IN_REVIEW',
    ]);
  });

  it('refuses to repair a case that needs a person', async () => {
    const order = await newOrder();
    await system.pay(order, { ...lose, amountMinor: 1 });
    await system.compare();
    const { id } = await caseOf(order, 'AMOUNT_MISMATCH');
    await system.admin.post(`/v1/cases/${id}/repair`).expect(409);
  });

  it('runs a comparison that an admin asks for', async () => {
    const order = await newOrder();
    await system.pay(order, lose);
    const to = new Date(Date.now() + 5000).toISOString();
    const started = await system.admin
      .post('/v1/reconciliation/runs', { to })
      .expect(202);
    const { id } = started.body as { id: string };
    await waitFor(() =>
      system.database
        .getRepository(ReconciliationRun)
        .existsBy({ id, state: 'COMPLETED' }),
    );
    await system.admin.get(`/v1/reconciliation/runs/${id}`).expect(200);
    expect((await system.orderState(order.id)).order).toBe('PAID');
    await system.admin
      .post('/v1/reconciliation/runs', { from: to, to })
      .expect(400);
  });

  it('allows only admins', async () => {
    const { server } = system;
    const id = randomUUID();
    await request(server).get('/v1/cases').expect(401);
    await request(server).post(`/v1/cases/${id}/repair`).expect(401);
    await request(server).post(`/v1/cases/${id}/close`).expect(401);
    await request(server).post('/v1/reconciliation/runs').expect(401);
    await system.admin.get('/v1/cases?state=IN_REVIEW').expect(200);
  });
});
