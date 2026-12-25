import { type EntityManager, IsNull } from 'typeorm';
import { Order } from '../orders/order.entity.js';
import { Payment, type PaymentState } from './payment.entity.js';

export interface ReportedPayment {
  provider: string;
  providerPaymentId: string;
  providerOrderId: string;
  amountMinor: number;
  currency: string;
  state: PaymentState;
  capturedAt: Date | null;
}

/**
 * Saves what the provider reported, once per payment. Must run in a
 * transaction: it locks the order, so everything about one order happens one
 * at a time.
 */
export async function savePayment(
  manager: EntityManager,
  reported: ReportedPayment,
): Promise<Payment> {
  const order = await manager.findOne(Order, {
    where: { providerOrderId: reported.providerOrderId },
    lock: { mode: 'pessimistic_write' },
  });

  await manager
    .createQueryBuilder()
    .insert()
    .into(Payment)
    .values({ ...reported, orderId: order?.id ?? null })
    .orIgnore()
    .execute();

  const key = {
    provider: reported.provider,
    providerPaymentId: reported.providerPaymentId,
  };
  if (order) {
    // The payment may have been saved before we knew the provider's order id.
    await manager.update(
      Payment,
      { ...key, orderId: IsNull() },
      { orderId: order.id },
    );
  }
  if (reported.state === 'CAPTURED') {
    // Only forwards. A late "authorized" message never undoes a capture.
    await manager.update(
      Payment,
      { ...key, state: 'AUTHORIZED' },
      {
        state: 'CAPTURED',
        capturedAt: reported.capturedAt,
        amountMinor: reported.amountMinor,
        currency: reported.currency,
      },
    );
  }
  return manager.findOneByOrFail(Payment, key);
}

/**
 * Saves a payment that came from the provider's API, not from a webhook. The
 * API has the last word on the amount.
 */
export async function saveCheckedPayment(
  manager: EntityManager,
  reported: ReportedPayment,
): Promise<Payment> {
  const payment = await savePayment(manager, reported);
  payment.amountMinor = reported.amountMinor;
  payment.currency = reported.currency;
  payment.lastCheckedAt = new Date();
  return manager.save(payment);
}
