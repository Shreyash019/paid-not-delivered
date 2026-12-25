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

export type Scenario =
  | 'normal'
  | 'lost_webhook'
  | 'repeated_webhook'
  | 'wrong_order'
  | 'wrong_amount'
  | 'paid_twice';
