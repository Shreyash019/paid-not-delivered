import { type DataSource, In } from 'typeorm';
import { AuditEvent } from '../audit/audit-event.entity.js';
import { MismatchCase } from '../cases/case.entity.js';
import { Payment } from '../payments/payment.entity.js';
import type { Order } from './order.entity.js';

export interface TimelineEntry {
  at: string;
  what: string;
  detail: string;
}

/** Everything that happened to one order, oldest first. */
export async function readTimeline(
  database: DataSource,
  order: Order,
): Promise<TimelineEntry[]> {
  const [payments, webhooks, cases] = await Promise.all([
    database.getRepository(Payment).findBy({ orderId: order.id }),
    database.query<{ event_type: string; state: string; received_at: Date }[]>(
      `SELECT event_type, state, received_at FROM webhook_events
       WHERE payload -> 'data' ->> 'orderId' = $1`,
      [order.providerOrderId],
    ),
    database.getRepository(MismatchCase).findBy({ orderId: order.id }),
  ]);
  const audits = await database.getRepository(AuditEvent).findBy({
    entityId: In([order.id, ...cases.map(({ id }) => id)]),
  });

  const entries: [Date, string, string][] = [
    [order.createdAt, 'order.created', 'Order created'],
    ...payments.flatMap(({ id, capturedAt }): [Date, string, string][] =>
      capturedAt
        ? [[capturedAt, 'payment.captured', `Provider captured payment ${id}`]]
        : [],
    ),
    ...webhooks.map((event): [Date, string, string] => [
      event.received_at,
      'webhook.received',
      `${event.event_type}, now ${event.state}`,
    ]),
    ...audits.map((audit): [Date, string, string] => [
      audit.createdAt,
      audit.action,
      audit.reason,
    ]),
  ];
  return entries
    .sort(([a], [b]) => a.getTime() - b.getTime())
    .map(([at, what, detail]) => ({ at: at.toISOString(), what, detail }));
}
