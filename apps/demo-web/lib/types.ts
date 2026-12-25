/** The answer of GET /v1/demo/state in apps/api. */
export interface DemoState {
  waitingSeconds: number;
  purchasesLeft: number;
  lastCheck: {
    id: string;
    state: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
    casesOpened: number;
    finishedAt: string | null;
  } | null;
  orders: DemoOrder[];
}

export interface DemoOrder {
  id: string;
  scenario: Scenario;
  createdAt: string;
  state: 'PENDING' | 'PAID' | 'CANCELLED' | 'REFUNDED';
  amountMinor: number;
  currency: string;
  paid: { amountMinor: number; currency: string; at: string }[];
  paymentsKnown: number;
  hasAccess: boolean;
  cases: DemoCase[];
}

export interface DemoCase {
  id: string;
  code: string;
  state: 'OPEN' | 'IN_REVIEW' | 'REPAIRED' | 'VERIFIED' | 'CLOSED';
  reviewReason: string | null;
}

export interface TimelineEntry {
  at: string;
  what: string;
  detail: string;
}

export const scenarios = [
  {
    id: 'normal',
    title: 'Normal purchase',
    hint: 'Everything works',
  },
  {
    id: 'lost_webhook',
    title: 'Lose the webhook',
    hint: 'We never hear about the payment',
  },
  {
    id: 'repeated_webhook',
    title: 'Send it five times',
    hint: 'The same message, repeated',
  },
  {
    id: 'wrong_order',
    title: 'Wrong message order',
    hint: '“Captured” arrives before “authorized”',
  },
  {
    id: 'wrong_amount',
    title: 'Pay the wrong amount',
    hint: 'Pays ₹1 instead of the full price',
  },
  {
    id: 'paid_twice',
    title: 'Pay twice',
    hint: 'Two payments for one order',
  },
] as const;

export type Scenario = (typeof scenarios)[number]['id'];
