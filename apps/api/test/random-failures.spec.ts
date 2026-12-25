import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { In } from 'typeorm';
import { CourseAccess } from '../src/modules/access/course-access.entity.js';
import { MismatchCase } from '../src/modules/cases/case.entity.js';
import { Order } from '../src/modules/orders/order.entity.js';
import { Repair } from '../src/modules/repair/repair.entity.js';
import { WebhookEvent } from '../src/modules/webhooks/webhook-event.entity.js';
import { WebhookProcessor } from '../src/modules/webhooks/webhook-processor.js';
import { WebhookSweeper } from '../src/modules/webhooks/webhook-sweeper.js';
import { startSystem, type System } from './system.js';
import { courseId, message, waitFor } from './webhook-helpers.js';

/**
 * Step 8: many things go wrong together. To repeat a failed run, use the seed
 * it printed: TEST_SEED=123 pnpm test
 */
const seed = Number(process.env.TEST_SEED ?? Date.now() % 1_000_000);

describe(`concurrency and random failures (TEST_SEED=${seed})`, () => {
  let system: System;

  beforeAll(async () => {
    system = await startSystem();
  });

  afterAll(async () => {
    await system?.stop();
  });

  /** Saves a captured webhook without queueing it. */
  async function saveWebhook(order: Order, paymentId: string): Promise<string> {
    const body = message(order, { id: paymentId });
    const events = system.database.getRepository(WebhookEvent);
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

  const countAccess = (order: Order) =>
    system.database.getRepository(CourseAccess).countBy({ orderId: order.id });

  it('gives access once when a webhook and a comparison race, 20 times', async () => {
    const processor = system.worker.get(WebhookProcessor, { strict: false });
    const orders = await Promise.all(
      Array.from({ length: 20 }, () =>
        system.createOrder(randomUUID(), courseId),
      ),
    );
    const events = await Promise.all(
      orders.map(async (order) => {
        const payment = await system.pay(order, { webhook: 'lose' });
        return saveWebhook(order, payment.id);
      }),
    );

    const [run] = await Promise.all([
      system.compare(),
      ...events.map((id) => processor.process(id, false)),
    ]);
    expect(run.state).toBe('COMPLETED');
    for (const order of orders) {
      expect(await countAccess(order)).toBe(1);
      expect((await system.orderState(order.id)).order).toBe('PAID');
    }
  });

  it('applies one repair when 20 repairs and a webhook run together', async () => {
    const order = await system.createOrder(randomUUID(), courseId);
    const payment = await system.pay(order, { webhook: 'lose' });
    const cases = system.database.getRepository(MismatchCase);
    const { id } = await cases.save(
      cases.create({
        mismatchCode: 'PAID_ORDER_PENDING',
        subjectKey: `order:${order.id}`,
        orderId: order.id,
        state: 'OPEN',
        evidence: {},
      }),
    );
    const eventId = await saveWebhook(order, payment.id);
    const processor = system.worker.get(WebhookProcessor, { strict: false });

    const [, ...outcomes] = await Promise.all([
      processor.process(eventId, false),
      ...Array.from({ length: 20 }, () => system.repairs.repair(id, 'test')),
    ]);
    expect(outcomes.map((outcome) => outcome?.status)).toEqual(
      Array(20).fill('REPAIRED'),
    );
    expect(await countAccess(order)).toBe(1);
    const repairs = system.database.getRepository(Repair);
    expect(await repairs.countBy({ caseId: id })).toBe(1);

    // And again later: the same answer, and nothing changes.
    await system.repairs.repair(id, 'test');
    expect(await repairs.countBy({ caseId: id })).toBe(1);
  });

  it('runs one comparison at a time', async () => {
    const order = await system.createOrder(randomUUID(), courseId);
    await system.pay(order, { webhook: 'lose', amountMinor: 1 });
    const to = new Date(Date.now() + 5000);
    const runs = await Promise.all(
      Array.from({ length: 5 }, () => system.reconciliation.runScheduled(to)),
    );
    expect(runs.some((run) => run?.state === 'COMPLETED')).toBe(true);
    expect((await system.orderState(order.id)).cases).toEqual([
      'AMOUNT_MISMATCH IN_REVIEW',
    ]);
  });

  it('ends with access for every valid payment, whatever fails', async () => {
    const random = seededRandom(seed);
    const pick = <T>(items: readonly T[]): T =>
      items[Math.floor(random() * items.length)] as T;
    const webhook = () => ({
      webhook: pick([
        'normal',
        'lose',
        'lose',
        'repeat',
        'wrong_order',
        'delay',
      ]),
      delayMs: Math.floor(random() * 1500),
    });
    const kinds = [
      ...Array<'valid'>(6).fill('valid'),
      'wrong_amount',
      'wrong_currency',
      'twice',
      'unknown',
    ] as const;

    // Decide everything first, so a seed always gives the same plan.
    const plan = Array.from({ length: 80 }, () => ({
      kind: pick(kinds),
      first: webhook(),
      second: webhook(),
    }));
    const orders: { kind: string; order: Order }[] = [];
    let unknown = 0;
    const casesBefore = await system.database
      .getRepository(MismatchCase)
      .countBy({ mismatchCode: 'UNKNOWN_ORDER' });

    for (let start = 0; start < plan.length; start += 10) {
      const batch = plan.slice(start, start + 10);
      const chaos: Promise<unknown>[] = [];
      if (start === 20) chaos.push(system.redis.executeCliCmd('FLUSHALL'));
      if (start === 30 || start === 60) chaos.push(system.compare());

      await Promise.all([
        ...chaos,
        ...batch.map(async ({ kind, first, second }) => {
          if (kind === 'unknown') {
            unknown++;
            await system.pay(null, first);
            return;
          }
          const order = await system.createOrder(randomUUID(), courseId);
          orders.push({ kind, order });
          switch (kind) {
            case 'wrong_amount':
              return system.pay(order, { ...first, amountMinor: 499_999 });
            case 'wrong_currency':
              return system.pay(order, { ...first, currency: 'USD' });
            case 'twice':
              return Promise.all([
                system.pay(order, first),
                system.pay(order, second),
              ]);
            case 'valid':
              return system.pay(order, first);
          }
        }),
      ]);

      if (start === 40) {
        await system.setOutage('error');
        const count = () => system.database.getRepository(MismatchCase).count();
        const before = await count();
        expect((await system.compare()).state).toBe('FAILED');
        expect(await count()).toBe(before);
        await system.setOutage('none');
      }
    }

    // Let delayed webhooks arrive, and let the sweeper find the lost jobs.
    await sleep(2000);
    await system.database.query(
      `UPDATE webhook_events SET received_at = now() - interval '2 minutes'
       WHERE state = 'RECEIVED'`,
    );
    await system.worker.get(WebhookSweeper, { strict: false }).sweep();
    await waitFor(async () => {
      const events = system.database.getRepository(WebhookEvent);
      return (await events.countBy({ state: 'RECEIVED' })) === 0;
    });
    expect((await system.compare()).state).toBe('COMPLETED');
    expect((await system.compare()).state).toBe('COMPLETED');

    const problems: string[] = [];
    for (const { kind, order } of orders) {
      const state = await system.orderState(order.id);
      const text = `${kind}: ${JSON.stringify(state)}`;
      const unfinished = state.cases.filter((c) => !c.endsWith('VERIFIED'));
      const isRight =
        kind === 'valid'
          ? state.order === 'PAID' && state.access === 1 && !unfinished.length
          : kind === 'twice'
            ? state.access <= 1 &&
              unfinished.includes('DUPLICATE_PAYMENT IN_REVIEW')
            : state.order === 'PENDING' &&
              state.access === 0 &&
              unfinished.join() === 'AMOUNT_MISMATCH IN_REVIEW';
      if (!isRight) problems.push(text);
    }
    expect(problems).toEqual([]);
    expect(
      await system.database
        .getRepository(MismatchCase)
        .countBy({ mismatchCode: 'UNKNOWN_ORDER' }),
    ).toBe(casesBefore + unknown);

    // Wrong amounts were never repaired automatically.
    const wrong = orders.filter(({ kind }) => kind.startsWith('wrong'));
    const wrongCases = await system.database
      .getRepository(MismatchCase)
      .findBy({ orderId: In(wrong.map(({ order }) => order.id)) });
    expect(
      await system.database
        .getRepository(Repair)
        .countBy({ caseId: In(wrongCases.map(({ id }) => id)) }),
    ).toBe(0);
  });
});

/** A small known generator (mulberry32): the same seed, the same numbers. */
function seededRandom(start: number): () => number {
  let state = start;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
