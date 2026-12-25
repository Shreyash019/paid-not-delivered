import type { EntityManager } from 'typeorm';
import { CourseAccess } from '../access/course-access.entity.js';
import { AuditEvent } from '../audit/audit-event.entity.js';
import { Order } from '../orders/order.entity.js';
import { canChangeOrderState } from '../orders/order-state.js';
import { Payment } from '../payments/payment.entity.js';

export type RefusalReason =
  | 'PAYMENT_NOT_CAPTURED'
  | 'UNKNOWN_ORDER'
  | 'AMOUNT_MISMATCH'
  | 'DUPLICATE_PAYMENT'
  | 'ORDER_CLOSED';

export type FulfilResult =
  | { status: 'FULFILLED' }
  | { status: 'ALREADY_FULFILLED' }
  | { status: 'REFUSED'; reason: RefusalReason };

/**
 * The only way to give paid access. Webhooks and repairs both call this.
 *
 * It must run inside the caller's transaction, so the paid order, the access
 * and the audit record are saved together or not at all. If anything about the
 * money is unclear, it changes nothing and says why.
 */
export async function fulfil(
  manager: EntityManager,
  paymentId: string,
  actor: string,
): Promise<FulfilResult> {
  if (!manager.queryRunner?.isTransactionActive) {
    throw new Error('fulfil must run inside a transaction');
  }

  const { orderId } = await manager.findOneByOrFail(Payment, { id: paymentId });
  if (orderId === null) {
    return refused('UNKNOWN_ORDER');
  }

  // Lock the order first, then read everything else. Two calls for one order
  // now take turns, and the second sees what the first one did.
  const order = await manager.findOneOrFail(Order, {
    where: { id: orderId },
    lock: { mode: 'pessimistic_write' },
  });
  const payment = await manager.findOneByOrFail(Payment, { id: paymentId });

  if (payment.state !== 'CAPTURED') {
    return refused('PAYMENT_NOT_CAPTURED');
  }
  if (
    payment.amountMinor !== order.amountMinor ||
    payment.currency !== order.currency
  ) {
    return refused('AMOUNT_MISMATCH');
  }
  const captured = await manager.countBy(Payment, {
    orderId,
    state: 'CAPTURED',
  });
  if (captured !== 1) {
    return refused('DUPLICATE_PAYMENT');
  }
  if (order.state !== 'PAID' && !canChangeOrderState(order.state, 'PAID')) {
    return refused('ORDER_CLOSED');
  }

  // Access a person has revoked also counts: never give it back by itself.
  const hasAccess = await manager.existsBy(CourseAccess, { orderId });
  if (order.state === 'PAID' && hasAccess) {
    return { status: 'ALREADY_FULFILLED' };
  }

  if (order.state !== 'PAID') {
    await manager.update(Order, { id: orderId }, { state: 'PAID' });
  }
  if (!hasAccess) {
    await manager.insert(CourseAccess, {
      customerId: order.customerId,
      courseId: order.courseId,
      orderId,
      source: 'PURCHASE',
    });
  }
  await manager.insert(AuditEvent, {
    entityType: 'order',
    entityId: orderId,
    action: 'order.fulfilled',
    actor,
    reason: `Payment ${payment.id} was captured and matches the order`,
  });
  return { status: 'FULFILLED' };
}

function refused(reason: RefusalReason): FulfilResult {
  return { status: 'REFUSED', reason };
}
