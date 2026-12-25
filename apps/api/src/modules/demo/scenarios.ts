export const scenarios = [
  'normal',
  'lost_webhook',
  'repeated_webhook',
  'wrong_order',
  'wrong_amount',
  'paid_twice',
] as const;
export type Scenario = (typeof scenarios)[number];

export interface DemoPayment {
  webhook?: 'lose' | 'repeat' | 'wrong_order';
  amountMinor?: number;
}

/** The payments each button makes. */
export const paymentsFor: Record<Scenario, DemoPayment[]> = {
  normal: [{}],
  lost_webhook: [{ webhook: 'lose' }],
  repeated_webhook: [{ webhook: 'repeat' }],
  wrong_order: [{ webhook: 'wrong_order' }],
  wrong_amount: [{ amountMinor: 100 }],
  paid_twice: [{}, {}],
};
