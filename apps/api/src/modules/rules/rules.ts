import type { Order } from '../orders/order.entity.js';
import type { Payment } from '../payments/payment.entity.js';
import type { OrderSnapshot } from './snapshot.js';

export type MismatchCode =
  | 'PAID_NO_ACCESS'
  | 'PAID_ORDER_PENDING'
  | 'AMOUNT_MISMATCH'
  | 'DUPLICATE_PAYMENT'
  | 'UNKNOWN_ORDER'
  | 'ACCESS_NO_PAYMENT';

export interface Mismatch {
  code: MismatchCode;
  /** What the problem is about. With the code, it identifies the case. */
  subjectKey: string;
  orderId: string | null;
  paymentId: string | null;
  /** Set when a person must decide. null: automatic repair may try. */
  reviewReason: string | null;
}

export interface MismatchRule {
  code: MismatchCode;
  check(snapshot: OrderSnapshot): Mismatch | null;
}

const captured = (snapshot: OrderSnapshot): Payment[] =>
  snapshot.payments.filter(({ state }) => state === 'CAPTURED');

const isOld = (date: Date | null, snapshot: OrderSnapshot): boolean =>
  date !== null && date <= snapshot.olderThan;

const matches = (payment: Payment, order: Order): boolean =>
  payment.amountMinor === order.amountMinor &&
  payment.currency === order.currency;

/** Compares ids when the times are equal, so exactly one is the later one. */
function isBefore(a: Payment, b: Payment): boolean {
  const difference =
    (a.capturedAt?.getTime() ?? 0) - (b.capturedAt?.getTime() ?? 0);
  return difference === 0 ? a.id < b.id : difference < 0;
}

/** The clean case: one captured payment, old enough, that matches exactly. */
function onlyGoodPayment(snapshot: OrderSnapshot): Payment | null {
  const [payment, ...others] = captured(snapshot);
  return payment &&
    others.length === 0 &&
    snapshot.order &&
    matches(payment, snapshot.order) &&
    isOld(payment.capturedAt, snapshot)
    ? payment
    : null;
}

function orderMismatch(
  code: MismatchCode,
  order: Order,
  payment: Payment | null,
  reviewReason: string | null,
): Mismatch {
  return {
    code,
    subjectKey: `order:${order.id}`,
    orderId: order.id,
    paymentId: payment?.id ?? null,
    reviewReason,
  };
}

/** The usual result of a lost webhook. Access is missing too. */
const paidOrderPending: MismatchRule = {
  code: 'PAID_ORDER_PENDING',
  check(snapshot) {
    const payment = onlyGoodPayment(snapshot);
    return payment && snapshot.order?.state === 'PENDING'
      ? orderMismatch(this.code, snapshot.order, payment, null)
      : null;
  },
};

const paidNoAccess: MismatchRule = {
  code: 'PAID_NO_ACCESS',
  check(snapshot) {
    const payment = onlyGoodPayment(snapshot);
    if (!payment || !snapshot.order || snapshot.access) {
      return null;
    }
    switch (snapshot.order.state) {
      case 'PAID':
        return orderMismatch(this.code, snapshot.order, payment, null);
      case 'CANCELLED':
        return orderMismatch(
          this.code,
          snapshot.order,
          payment,
          'The order was cancelled, but the customer paid for it',
        );
      default:
        return null; // PENDING has its own code. REFUNDED needs no access.
    }
  },
};

const amountMismatch: MismatchRule = {
  code: 'AMOUNT_MISMATCH',
  check(snapshot) {
    const { order } = snapshot;
    if (!order) return null;
    const wrong = captured(snapshot).find(
      (payment) =>
        !matches(payment, order) && isOld(payment.capturedAt, snapshot),
    );
    return wrong
      ? orderMismatch(
          this.code,
          order,
          wrong,
          'The paid amount or currency differs from the order',
        )
      : null;
  },
};

const duplicatePayment: MismatchRule = {
  code: 'DUPLICATE_PAYMENT',
  check(snapshot) {
    const { order } = snapshot;
    // Two payments never turn back into one, so the first old one is enough.
    const payments = captured(snapshot);
    if (!order || !payments.some((p) => isOld(p.capturedAt, snapshot))) {
      return null;
    }
    if (payments.length > 1) {
      return orderMismatch(
        this.code,
        order,
        payments.at(-1) ?? null,
        `The customer paid ${payments.length} times for one order`,
      );
    }
    // Two orders for one course. Only the later payment gets a case, so one
    // problem doesn't show up twice.
    const later = payments.find((payment) =>
      snapshot.otherCoursePayments.some((other) => isBefore(other, payment)),
    );
    return later
      ? orderMismatch(
          this.code,
          order,
          later,
          'The customer already paid for this course with another order',
        )
      : null;
  },
};

const unknownOrder: MismatchRule = {
  code: 'UNKNOWN_ORDER',
  check(snapshot) {
    const [payment] = captured(snapshot);
    return !snapshot.order && payment && isOld(payment.capturedAt, snapshot)
      ? {
          code: this.code,
          subjectKey: `payment:${payment.id}`,
          orderId: null,
          paymentId: payment.id,
          reviewReason: 'No order of ours matches this payment',
        }
      : null;
  },
};

const accessNoPayment: MismatchRule = {
  code: 'ACCESS_NO_PAYMENT',
  check(snapshot) {
    const { order, access } = snapshot;
    return order &&
      access?.source === 'PURCHASE' &&
      access.state === 'ACTIVE' &&
      isOld(access.grantedAt, snapshot) &&
      captured(snapshot).length === 0
      ? orderMismatch(
          this.code,
          order,
          null,
          'The customer has purchased access, but we found no payment',
        )
      : null;
  },
};

export const rules: readonly MismatchRule[] = [
  paidOrderPending,
  paidNoAccess,
  amountMismatch,
  duplicatePayment,
  unknownOrder,
  accessNoPayment,
];

export function findMismatches(snapshot: OrderSnapshot): Mismatch[] {
  return rules
    .map((rule) => rule.check(snapshot))
    .filter((mismatch) => mismatch !== null);
}
