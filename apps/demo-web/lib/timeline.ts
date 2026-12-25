import type { TimelineEntry } from './types.ts';

/** Says one timeline entry in plain words. `earlier` came before it. */
export function describeEntry(
  { what, detail }: TimelineEntry,
  earlier: TimelineEntry[],
): string {
  switch (what) {
    case 'order.created':
      return 'The order was created';
    case 'payment.captured':
      return 'The provider took the money';
    case 'webhook.received':
      return describeMessage(detail, earlier);
    case 'order.fulfilled':
      return 'The order was marked paid and the course opened, in one step';
    case 'case.opened':
      return detail.includes('safe to try')
        ? 'The check found a problem that it can repair'
        : `The check sent this to a person: ${detail}`;
    case 'case.repaired':
      return 'The problem was repaired';
    case 'case.verified':
      return 'A later check confirmed the repair';
    case 'case.in_review':
      return `Sent to a person: ${detail}`;
    case 'case.closed':
      return `Closed by a person: ${detail}`;
    default:
      return detail;
  }
}

function describeMessage(detail: string, earlier: TimelineEntry[]): string {
  if (detail.startsWith('payment.captured')) {
    return 'The shop got the message “money taken”';
  }
  if (detail.startsWith('payment.authorized')) {
    // Each payment sends both messages. This one is late if a "money taken" came
    // first. With two payments, the first pair must not count for the second.
    const isLate =
      countMessages(earlier, 'payment.captured') >
      countMessages(earlier, 'payment.authorized');
    return isLate
      ? 'The shop got the message “money reserved”. It came late, so it changed nothing'
      : 'The shop got the message “money reserved”. This alone never opens a course';
  }
  return 'The shop got a message';
}

function countMessages(entries: TimelineEntry[], type: string): number {
  return entries.filter(
    ({ what, detail }) =>
      what === 'webhook.received' && detail.startsWith(type),
  ).length;
}
