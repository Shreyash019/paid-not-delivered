'use client';

import { useState } from 'react';
import {
  type DemoCase,
  type DemoOrder,
  scenarios,
  type TimelineEntry,
} from '../lib/types';
import { money, time } from '../lib/format';

type Tone = 'good' | 'bad' | 'waiting';

export function Purchase({ order }: { order: DemoOrder }) {
  const title = scenarios.find(({ id }) => id === order.scenario)?.title;
  const paymentsAreKnown = order.paymentsKnown >= order.paid.length;
  const isWrongAmount = order.paid.some(
    (payment) =>
      payment.amountMinor !== order.amountMinor ||
      payment.currency !== order.currency,
  );

  return (
    <li className="purchase">
      <div className="purchase-head">
        <h3>{title}</h3>
        <time dateTime={order.createdAt}>{time(order.createdAt)}</time>
      </div>
      <dl className="columns">
        <Column
          name="Payment"
          tone={
            order.paid.length === 0
              ? 'waiting'
              : order.paid.length > 1 || isWrongAmount || !paymentsAreKnown
                ? 'bad'
                : 'good'
          }
          value={
            order.paid.length === 0
              ? 'Not paid'
              : order.paid
                  .map((p) => money(p.amountMinor, p.currency))
                  .join(' + ')
          }
          note={
            order.paid.length === 0
              ? ''
              : paymentsAreKnown
                ? 'The shop knows'
                : 'The shop doesn’t know'
          }
        />
        <Column
          name="Order"
          tone={order.state === 'PAID' ? 'good' : 'waiting'}
          value={order.state === 'PAID' ? 'Paid' : 'Pending'}
          note={`Price ${money(order.amountMinor, order.currency)}`}
        />
        <Column
          name="Course access"
          tone={
            order.hasAccess ? 'good' : order.paid.length > 0 ? 'bad' : 'waiting'
          }
          value={order.hasAccess ? 'Open' : 'Locked'}
          note={order.hasAccess ? 'Given once' : ''}
        />
      </dl>
      {order.cases.map((found) => (
        <p key={found.id} className={`case case-${found.state.toLowerCase()}`}>
          {caseText(found)}
        </p>
      ))}
      <Timeline orderId={order.id} />
    </li>
  );
}

function Column(props: {
  name: string;
  tone: Tone;
  value: string;
  note: string;
}) {
  return (
    <div className={`column ${props.tone}`}>
      <dt>{props.name}</dt>
      <dd>
        <strong>{props.value}</strong>
        <span>{props.note}</span>
      </dd>
    </div>
  );
}

function caseText(found: DemoCase): string {
  switch (found.state) {
    case 'OPEN':
      return 'Problem found. Waiting for a repair.';
    case 'REPAIRED':
      return 'Repaired. Run the check again to verify it.';
    case 'VERIFIED':
      return 'Repaired and verified.';
    case 'IN_REVIEW':
      return 'Sent to a person. Nothing was changed automatically.';
    case 'CLOSED':
      return 'Closed by a person.';
  }
}

function Timeline({ orderId }: { orderId: string }) {
  const [entries, setEntries] = useState<TimelineEntry[] | null>(null);
  const [failed, setFailed] = useState(false);

  async function load() {
    setFailed(false);
    try {
      const response = await fetch(`/api/timeline/${orderId}`);
      if (!response.ok) throw new Error();
      const body = (await response.json()) as { timeline: TimelineEntry[] };
      setEntries(body.timeline);
    } catch {
      setFailed(true);
    }
  }

  return (
    <details
      onToggle={(event) => {
        if (event.currentTarget.open) void load();
      }}
    >
      <summary>What happened</summary>
      {failed && <p>The timeline could not be loaded.</p>}
      <ol>
        {entries?.map(({ at, what, detail }, index) => (
          <li key={index}>
            <time dateTime={at}>{time(at)}</time>
            <span>
              <code>{what}</code> {detail}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}
