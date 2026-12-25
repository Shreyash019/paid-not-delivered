import { money } from './format.ts';
import type { DemoCase, DemoOrder } from './types.ts';

/**
 * good: finished. review: support has to act. problem: paid, but no course.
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
  /** How it ends for the student, when support has to act. */
  result?: string;
  steps: Step[];
}

/** The way from the payment to the course. */
export const stepNames = ['Customer paid', 'Shop knows', 'Order', 'Course'];

/** The totals above the list. A purchase can count twice: open and paid twice. */
export function countOutcomes(orders: DemoOrder[]) {
  const labels = orders.map((order) => explain(order, 0).label);
  const count = (...wanted: string[]) =>
    labels.filter((label) => wanted.includes(label)).length;
  return {
    open: orders.filter(({ hasAccess }) => hasAccess).length,
    check: count('Run the check', 'Not delivered'),
    support: count('Refund needed', 'Needs support'),
  };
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
  const closed = caseIn(order, 'CLOSED');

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
      label: reviewLabel(order),
      title: order.hasAccess
        ? `Course open, but ${extra} too much was paid`
        : 'Course locked: more than one payment',
      why: order.hasAccess
        ? 'One payment matched the price, so it opened the course. The other one gave nothing extra: a course opens only once per order.'
        : 'With more than one payment, it isn’t clear which one is right, so nothing opens by itself.',
      next: closed
        ? 'Support has closed this case. Nothing left to do.'
        : review
          ? order.hasAccess
            ? `Support refunds the extra ${extra} at the payment provider and closes the case.`
            : 'Support decides which payment counts, refunds the rest and closes the case.'
          : `Run the check. It tells support to refund the extra ${extra}.`,
      ...(order.hasAccess && {
        result: `The student keeps the course and has paid ${price} once.`,
      }),
    };
  }

  if (hasWrongAmount(order)) {
    return {
      tone: 'review',
      label: reviewLabel(order),
      title: 'Course locked: the amount is wrong',
      why: `${paid} was paid, but the course costs ${price}. Only the exact price opens a course, and payments are never added together.`,
      next: closed
        ? 'Support has closed this case. Nothing left to do.'
        : review
          ? `Support refunds the ${paid} at the payment provider and closes the case.`
          : `Run the check. It tells support to refund the ${paid}.`,
      result: `The student gets the ${paid} back and can buy again for ${price}.`,
    };
  }

  if (review) {
    return {
      tone: 'review',
      label: 'Needs support',
      title: order.hasAccess ? 'Course open, but unclear' : 'Course locked',
      why: `${review.reviewReason ?? 'Something about this purchase is unclear'}.`,
      next: 'Support looks at it, fixes it by hand and closes the case.',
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

/** A wrong or extra payment. Only a person may send money back. */
function reviewLabel(order: DemoOrder): string {
  if (caseIn(order, 'IN_REVIEW')) return 'Refund needed';
  return caseIn(order, 'CLOSED') ? 'Closed' : 'Run the check';
}

/** How far this purchase came, to show where it stopped. */
function steps(order: DemoOrder): Step[] {
  const isPaid = order.paid.length > 0;
  const missing: Tone = isPaid ? 'problem' : 'waiting';
  const wasRepaired =
    caseIn(order, 'REPAIRED') !== undefined ||
    caseIn(order, 'VERIFIED') !== undefined;
  const all: Omit<Step, 'name'>[] = [
    {
      value: isPaid ? paidText(order) : 'Not yet',
      tone: !isPaid
        ? 'waiting'
        : order.paid.length > 1 || hasWrongAmount(order)
          ? 'review'
          : 'good',
    },
    {
      value: !isPaid
        ? 'Not yet'
        : !isKnown(order)
          ? order.paymentsKnown > 0
            ? `${order.paymentsKnown} of ${order.paid.length} payments`
            : 'No message'
          : wasRepaired
            ? 'By the check'
            : 'Yes',
      tone: isPaid && isKnown(order) ? 'good' : missing,
    },
    {
      value: order.state === 'PAID' ? 'Paid' : 'Not paid',
      tone: order.state === 'PAID' ? 'good' : missing,
    },
    {
      value: order.hasAccess ? 'Open' : 'Locked',
      tone: order.hasAccess ? 'good' : missing,
    },
  ];
  return all.map((step, index) => ({ name: stepNames[index] ?? '', ...step }));
}

function paidText(order: DemoOrder): string {
  const amounts = order.paid.map((p) => money(p.amountMinor, p.currency));
  const isSame = amounts.every((amount) => amount === amounts[0]);
  return amounts.length > 1 && isSame
    ? `${amounts.length} × ${amounts[0]}`
    : amounts.join(' + ');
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
