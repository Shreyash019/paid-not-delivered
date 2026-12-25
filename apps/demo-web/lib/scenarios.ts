import type { Scenario } from './types.ts';

interface ScenarioText {
  id: Scenario;
  title: string;
  hint: string;
  /** What the visitor did, for the card. */
  did: string;
  /** Extra explanation, shown only when the purchase really ended well. */
  lesson?: string;
}

export const groups: {
  title: string;
  tone: 'good' | 'waiting' | 'review';
  scenarios: ScenarioText[];
}[] = [
  {
    title: 'Works by itself',
    tone: 'good',
    scenarios: [
      {
        id: 'normal',
        title: 'Normal purchase',
        hint: 'Pay the full price once',
        did: 'You paid the full price once.',
      },
      {
        id: 'repeated_webhook',
        title: 'Repeated messages',
        hint: 'The shop gets each message five times',
        did: 'You paid once, and each message was sent five times.',
        lesson:
          'Each message counts only once, so the repeats changed nothing.',
      },
      {
        id: 'wrong_order',
        title: 'Messages out of order',
        hint: '“Money taken” arrives before “money reserved”',
        did: 'You paid once, and “money taken” arrived before “money reserved”.',
        lesson:
          'Only “money taken” opens a course. The late “money reserved” changed nothing.',
      },
    ],
  },
  {
    title: 'Repaired by the check',
    tone: 'waiting',
    scenarios: [
      {
        id: 'lost_webhook',
        title: 'Lost message',
        hint: 'You pay, but the shop never hears about it',
        did: 'You paid the full price, and the message to the shop got lost.',
      },
    ],
  },
  {
    title: 'Needs a person',
    tone: 'review',
    scenarios: [
      {
        id: 'wrong_amount',
        title: 'Wrong amount',
        hint: 'Pay ₹1 instead of the full price',
        did: 'You paid ₹1 instead of the full price.',
      },
      {
        id: 'paid_twice',
        title: 'Pay twice',
        hint: 'Two full payments for one order',
        did: 'You paid the full price twice for one order.',
      },
    ],
  },
];

export function textOf(scenario: Scenario): ScenarioText | undefined {
  return groups
    .flatMap(({ scenarios }) => scenarios)
    .find(({ id }) => id === scenario);
}
