import type { EntityManager } from 'typeorm';
import { CourseAccess } from '../access/course-access.entity.js';
import { Order } from '../orders/order.entity.js';
import { Payment } from '../payments/payment.entity.js';

/** Everything the rules may look at. Rules never read the database. */
export interface OrderSnapshot {
  /** Mismatches that began after this moment are too recent to count. */
  olderThan: Date;
  /** null: a payment for an order we don't know. */
  order: Order | null;
  payments: Payment[];
  /** Access bought with this order. Free or gifted access isn't included. */
  access: CourseAccess | null;
}

/**
 * Reads one order while holding its lock, so a webhook can't change half of it
 * in between. Must run in a transaction.
 */
export async function readOrder(
  manager: EntityManager,
  orderId: string,
  olderThan: Date,
): Promise<OrderSnapshot & { order: Order }> {
  const order = await manager.findOneOrFail(Order, {
    where: { id: orderId },
    lock: { mode: 'pessimistic_write' },
  });
  const payments = await manager.find(Payment, {
    where: { orderId },
    order: { id: 'ASC' },
  });
  const access = await manager.findOneBy(CourseAccess, { orderId });
  return { olderThan, order, payments, access };
}
