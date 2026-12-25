import type { CourseAccess } from '../access/course-access.entity.js';
import type { Order } from '../orders/order.entity.js';
import type { Payment } from '../payments/payment.entity.js';
import { findMismatches } from './rules.js';

const olderThan = new Date('2026-01-01T12:00:00Z');
const old = new Date('2026-01-01T11:00:00Z');
const recent = new Date('2026-01-01T12:00:01Z');

const order = (changes: Partial<Order> = {}) =>
  ({
    id: 'o1',
    state: 'PENDING',
    amountMinor: 500,
    currency: 'INR',
    ...changes,
  }) as Order;
const payment = (changes: Partial<Payment> = {}) =>
  ({
    id: 'p1',
    state: 'CAPTURED',
    amountMinor: 500,
    currency: 'INR',
    capturedAt: old,
    ...changes,
  }) as Payment;
const access = (changes: Partial<CourseAccess> = {}) =>
  ({
    id: 'a1',
    source: 'PURCHASE',
    state: 'ACTIVE',
    grantedAt: old,
    ...changes,
  }) as CourseAccess;

const paid = order({ state: 'PAID' });
const cancelled = order({ state: 'CANCELLED' });

/** "CODE" is safe to repair, "CODE!" needs a person. */
function check(
  theOrder: Order | null,
  payments: Payment[],
  theAccess: CourseAccess | null = null,
  otherCoursePayments: Payment[] = [],
): string[] {
  return findMismatches({
    olderThan,
    order: theOrder,
    payments,
    otherCoursePayments,
    access: theAccess,
  }).map(({ code, reviewReason }) => (reviewReason ? `${code}!` : code));
}

describe('rules find', () => {
  it.each<[string, string[], string[]]>([
    [
      'a paid order that is still pending',
      check(order(), [payment()]),
      ['PAID_ORDER_PENDING'],
    ],
    [
      'a paid order without access',
      check(paid, [payment()]),
      ['PAID_NO_ACCESS'],
    ],
    [
      'a cancelled order that was paid, for a person',
      check(cancelled, [payment()]),
      ['PAID_NO_ACCESS!'],
    ],
    [
      'a wrong amount',
      check(order(), [payment({ amountMinor: 499 })]),
      ['AMOUNT_MISMATCH!'],
    ],
    [
      'a wrong currency',
      check(order(), [payment({ currency: 'USD' })]),
      ['AMOUNT_MISMATCH!'],
    ],
    [
      'two payments, even after access was given',
      check(paid, [payment(), payment({ id: 'p2' })], access()),
      ['DUPLICATE_PAYMENT!'],
    ],
    [
      'two payments for a pending order, and offers no repair',
      check(order(), [payment(), payment({ id: 'p2', capturedAt: recent })]),
      ['DUPLICATE_PAYMENT!'],
    ],
    [
      'a second order for a course that was already paid for',
      check(paid, [payment()], access(), [payment({ id: 'p0' })]),
      ['DUPLICATE_PAYMENT!'],
    ],
    [
      'a payment for an unknown order',
      check(null, [payment()]),
      ['UNKNOWN_ORDER!'],
    ],
    [
      'purchased access without a payment',
      check(paid, [], access()),
      ['ACCESS_NO_PAYMENT!'],
    ],
  ])('%s', (_, found, expected) => {
    expect(found).toEqual(expected);
  });
});

describe('rules ignore', () => {
  it.each<[string, string[]]>([
    ['a healthy order', check(paid, [payment()], access())],
    ['an unpaid order', check(order(), [])],
    [
      'the first of two orders for one course, because the second has the case',
      check(paid, [payment()], access(), [
        payment({ id: 'p0', capturedAt: recent }),
      ]),
    ],
    [
      'an unpaid order for a course that was already paid for',
      check(order(), [], null, [payment({ id: 'p0' })]),
    ],
    ['an unpaid cancelled order', check(cancelled, [])],
    [
      'a payment that is only authorized',
      check(order(), [payment({ state: 'AUTHORIZED', capturedAt: null })]),
    ],
    ['a recent payment', check(order(), [payment({ capturedAt: recent })])],
    [
      'a recent wrong amount',
      check(order(), [payment({ amountMinor: 1, capturedAt: recent })]),
    ],
    [
      'a recent payment for an unknown order',
      check(null, [payment({ capturedAt: recent })]),
    ],
    ['recent access', check(paid, [], access({ grantedAt: recent }))],
    [
      'access that a person revoked',
      check(paid, [payment()], access({ state: 'REVOKED' })),
    ],
    ['a refunded order', check(order({ state: 'REFUNDED' }), [payment()])],
    ['free access', check(order(), [], access({ source: 'FREE' }))],
  ])('%s', (_, found) => {
    expect(found).toEqual([]);
  });
});
