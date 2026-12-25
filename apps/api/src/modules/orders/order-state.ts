export type OrderState = 'PENDING' | 'PAID' | 'CANCELLED' | 'REFUNDED';

/**
 * The only list of allowed order state changes. Nothing leads to REFUNDED in
 * version 1, and nothing ever goes back to PENDING.
 */
const allowedChanges: Record<OrderState, readonly OrderState[]> = {
  PENDING: ['PAID', 'CANCELLED'],
  PAID: [],
  CANCELLED: [],
  REFUNDED: [],
};

export function canChangeOrderState(from: OrderState, to: OrderState): boolean {
  return allowedChanges[from].includes(to);
}
