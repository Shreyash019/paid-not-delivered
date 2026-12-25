import { money } from './format.ts';
import type { DemoCase, DemoOrder } from './types.ts';

/**
 * good: finished. review: a person decides. problem: paid, but no course.
 * waiting: nothing is known yet.
 */
export type Tone = 'good' | 'review' | 'problem' | 'waiting';

export interface Step {
  name: string;
  value: string;
  tone: Tone;
}

export interface Outcome {
  tone: Tone;
  /** Short status for the label on the card. */
  label: string;
  title: string;
  why: string;
  next: string;
  steps: Step[];
}

/**
 * Explains one purchase. It reads only what really happened, never which button
 * was clicked, so the page can't claim something that isn't true.
 */
export function explain(order: DemoOrder, waitingSeconds: number): Outcome {
  return { ...summary(order, waitingSeconds), steps: steps(order) };
}

function summary(
  order: DemoOrder,
  waitingSeconds: number,
): Omit<Outcome, 'steps'> {
  const price = money(order.amountMinor, order.currency);
  const paid = paidText(order);
  const review = caseIn(order, 'IN_REVIEW');
  const repaired = caseIn(order, 'REPAIRED');
  const verified = caseIn(order, 'VERIFIED');

  if (order.paid.length === 0 && !order.hasAccess) {
    return {
      tone: 'waiting',
      label: 'Waiting',
      title: 'No payment confirmed yet',
      why: 'The payment is still on its way, or the fake provider didn’t answer.',
      next: 'If this doesn’t change, run the check to find out.',
    };
  }

  if (order.paid.length > 1) {
    const total = order.paid.reduce((sum, p) => sum + p.amountMinor, 0);
    const extra = money(total - order.amountMinor, order.currency);
    return {
      tone: 'review',
      label: review ? 'Needs a person' : 'Run the check',
      title: order.hasAccess
        ? `Course open, but ${extra} too much was paid`
        : 'Course locked: more than one payment',
      why: order.hasAccess
        ? 'One payment matched the price, so it opened the course. The other one gave nothing extra: a course opens only once per order.'
        : 'With more than one payment, it isn’t clear which one is right, so nothing opens by itself.',
      next: review
        ? `A person decides what happens with the extra ${extra}. This demo makes no refunds.`
        : `Run the check, so that a person hears about the extra ${extra}.`,
    };
  }

  if (hasWrongAmount(order)) {
    return {
      tone: 'review',
      label: review ? 'Needs a person' : 'Run the check',
      title: 'Course locked: the amount is wrong',
      why: `${paid} was paid, but the course costs ${price}. Only the exact price opens a course, and payments are never added together.`,
      next: review
        ? `A person decides what happens with the ${paid}. This demo makes no refunds.`
        : 'Run the check, so that a person hears about it.',
    };
  }

  if (review) {
    return {
      tone: 'review',
      label: 'Needs a person',
      title: order.hasAccess ? 'Course open, but unclear' : 'Course locked',
      why: `${review.reviewReason ?? 'Something about this purchase is unclear'}.`,
      next: 'A person decides what to do.',
    };
  }

  if (order.hasAccess) {
    if (repaired ?? verified) {
      return {
        tone: 'good',
        label: 'Repaired',
        title: 'Course open, repaired by the check',
        why: `The shop missed the message about this payment. The check asked the provider, found one payment of exactly ${price}, and opened the course.`,
        next: repaired
          ? 'Run the check once more to confirm the repair.'
          : 'A later check confirmed the repair. Nothing left to do.',
      };
    }
    return {
      tone: 'good',
      label: 'Done',
      title: 'Course open',
      why: `The shop got one payment of exactly ${price}, so the course opened.`,
      next: 'Nothing left to do.',
    };
  }

  if (!isKnown(order)) {
    return {
      tone: 'problem',
      label: 'Not delivered',
      title: 'Paid, but the course is locked',
      why: `The provider has the ${paid}, but the shop hasn’t heard about it.`,
      next: `Wait ${waitingSeconds} seconds, in case the message is only late. Then run the check.`,
    };
  }

  return {
    tone: 'problem',
    label: 'Not delivered',
    title: 'Paid, but the course isn’t open yet',
    why: 'The shop knows about the payment, but hasn’t opened the course.',
    next: 'This usually takes a moment. If it doesn’t change, run the check.',
  };
}

/** The way from the payment to the course, to show where it stopped. */
function steps(order: DemoOrder): Step[] {
  const isPaid = order.paid.length > 0;
  const missing: Tone = isPaid ? 'problem' : 'waiting';
  const wasRepaired =
    caseIn(order, 'REPAIRED') !== undefined ||
    caseIn(order, 'VERIFIED') !== undefined;
  return [
    {
      name: 'Customer paid',
      value: isPaid ? paidText(order) : 'Not yet',
      tone: !isPaid
        ? 'waiting'
        : order.paid.length > 1 || hasWrongAmount(order)
          ? 'review'
          : 'good',
    },
    {
      name: 'Shop knows',
      value: !isPaid
        ? 'Not yet'
        : !isKnown(order)
          ? 'No message'
          : wasRepaired
            ? 'Found by the check'
            : 'Yes',
      tone: isPaid && isKnown(order) ? 'good' : missing,
    },
    {
      name: 'Order',
      value: order.state === 'PAID' ? 'Paid' : 'Not paid',
      tone: order.state === 'PAID' ? 'good' : missing,
    },
    {
      name: 'Course',
      value: order.hasAccess ? 'Open' : 'Locked',
      tone: order.hasAccess ? 'good' : missing,
    },
  ];
}

function paidText(order: DemoOrder): string {
  return order.paid.map((p) => money(p.amountMinor, p.currency)).join(' + ');
}

function hasWrongAmount(order: DemoOrder): boolean {
  return order.paid.some(
    (payment) =>
      payment.amountMinor !== order.amountMinor ||
      payment.currency !== order.currency,
  );
}

function isKnown(order: DemoOrder): boolean {
  return order.paymentsKnown >= order.paid.length;
}

function caseIn(
  order: DemoOrder,
  state: DemoCase['state'],
): DemoCase | undefined {
  return order.cases.find((found) => found.state === state);
}
