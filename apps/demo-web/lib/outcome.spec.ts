import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explain } from './outcome.ts';
import { describeEntry } from './timeline.ts';
import type { DemoCase, DemoOrder } from './types.ts';

const paid = (amountMinor = 500_000) => ({
  amountMinor,
  currency: 'INR',
  at: '2026-01-01T00:00:00.000Z',
});

const order = (changes: Partial<DemoOrder> = {}): DemoOrder => ({
  id: 'order',
  scenario: 'normal',
  createdAt: '2026-01-01T00:00:00.000Z',
  state: 'PAID',
  amountMinor: 500_000,
  currency: 'INR',
  paid: [paid()],
  paymentsKnown: 1,
  hasAccess: true,
  cases: [],
  ...changes,
});

const found = (state: DemoCase['state']): DemoCase => ({
  id: 'case',
  code: 'CODE',
  state,
  reviewReason: state === 'IN_REVIEW' ? 'Reason' : null,
});

const read = (changes: Partial<DemoOrder>) => {
  const { tone, label, title, next } = explain(order(changes), 5);
  return { tone, label, text: `${title}. ${next}` };
};
const locked = { state: 'PENDING', hasAccess: false } as const;

void test('a normal purchase is finished', () => {
  const { tone, label, steps } = explain(order(), 5);
  assert.deepEqual([tone, label], ['good', 'Done']);
  assert.deepEqual(
    steps.map(({ value }) => value),
    ['₹5,000', 'Yes', 'Paid', 'Open'],
  );
});

void test('a lost message is a problem until the check repairs it', () => {
  const before = read({ ...locked, paymentsKnown: 0 });
  assert.equal(before.tone, 'problem');
  assert.match(before.text, /locked.*run the check/);

  const repaired = read({ cases: [found('REPAIRED')] });
  assert.deepEqual([repaired.tone, repaired.label], ['good', 'Repaired']);
  assert.match(repaired.text, /once more/);
  assert.match(read({ cases: [found('VERIFIED')] }).text, /Nothing left/);
});

void test('a second payment never reads as "nothing happened"', () => {
  const twice = { paid: [paid(), paid()], paymentsKnown: 2 };
  assert.match(read(twice).text, /Course open, but ₹5,000 too much.*Run the/);
  const reviewed = read({ ...twice, cases: [found('IN_REVIEW')] });
  assert.equal(reviewed.label, 'Needs a person');
  assert.match(reviewed.text, /A person decides.*no refunds/);
  // Possible when both messages were lost: the check won't choose one.
  assert.match(read({ ...twice, ...locked }).text, /Course locked/);
});

void test('a wrong amount stays locked, before and after the check', () => {
  const wrong = { ...locked, paid: [paid(100)] };
  assert.match(read(wrong).text, /Course locked.*Run the check/);
  assert.match(
    read({ ...wrong, cases: [found('IN_REVIEW')] }).text,
    /A person decides what happens with the ₹1\./,
  );
});

void test('no payment is never called failed: we don’t know yet', () => {
  const { tone, text } = read({ ...locked, paid: [], paymentsKnown: 0 });
  assert.equal(tone, 'waiting');
  assert.doesNotMatch(text, /fail/i);
});

void test('only a late "money reserved" message is called late', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const message = (type: string) => ({
    at,
    what: 'webhook.received',
    detail: `${type}, now PROCESSED`,
  });
  const reserved = message('payment.authorized');
  assert.doesNotMatch(describeEntry(reserved, []), /late/);
  assert.match(
    describeEntry(reserved, [message('payment.captured')]),
    /late, so it changed nothing/,
  );
  // Pay twice: the second payment's messages are in the right order.
  assert.doesNotMatch(
    describeEntry(reserved, [reserved, message('payment.captured')]),
    /late/,
  );
});
