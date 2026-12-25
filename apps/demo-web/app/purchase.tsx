'use client';

import { useEffect, useState } from 'react';
import { time } from '../lib/format';
import { explain, type Step, type Tone } from '../lib/outcome';
import { textOf } from '../lib/scenarios';
import { describeEntry } from '../lib/timeline';
import type { DemoOrder, TimelineEntry } from '../lib/types';

const marks: Record<Tone, string> = {
  good: '✓',
  review: '!',
  problem: '✕',
  waiting: '…',
};

export function Purchase(props: {
  order: DemoOrder;
  waitingSeconds: number;
  isNewest: boolean;
}) {
  const { order, waitingSeconds, isNewest } = props;
  const { tone, label, title, why, next, steps } = explain(
    order,
    waitingSeconds,
  );
  const scenario = textOf(order.scenario);

  return (
    <li>
      <details className={`purchase ${tone}`} open={isNewest}>
        <summary>
          <h3>{scenario?.title}</h3>
          <time dateTime={order.createdAt}>{time(order.createdAt)}</time>
          <span className="label">{label}</span>
        </summary>
        {order.paid.length > 0 && <p className="did">{scenario?.did}</p>}
        <ol className="path" aria-label="From the payment to the course">
          {steps.map((step) => (
            <PathStep key={step.name} step={step} />
          ))}
        </ol>
        <div className="outcome">
          <h4>{title}</h4>
          <p>
            {why}
            {tone === 'good' && scenario?.lesson && ` ${scenario.lesson}`}
          </p>
          <p>
            <strong>Next:</strong> {next}
          </p>
        </div>
        <Timeline order={order} />
      </details>
    </li>
  );
}

function PathStep({ step }: { step: Step }) {
  return (
    <li className={step.tone}>
      <span className="mark" aria-hidden="true">
        {marks[step.tone]}
      </span>
      <span className="step-name">{step.name}</span>
      <strong>{step.value}</strong>
    </li>
  );
}

function Timeline({ order }: { order: DemoOrder }) {
  const [isOpen, setIsOpen] = useState(false);
  const [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [failed, setFailed] = useState(false);
  // Load again when something about the order has changed.
  const { id, state, paymentsKnown, hasAccess, cases } = order;
  const version = JSON.stringify([state, paymentsKnown, hasAccess, cases]);

  useEffect(() => {
    if (!isOpen) return;
    let isCurrent = true;
    fetchTimeline(id)
      .then((loaded) => {
        if (!isCurrent) return;
        setEntries(loaded);
        setFailed(false);
      })
      .catch(() => {
        if (isCurrent) setFailed(true);
      });
    return () => {
      isCurrent = false;
    };
  }, [id, isOpen, version]);

  return (
    <details
      className="timeline"
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary>Every step, with times</summary>
      {failed && <p>The steps could not be loaded.</p>}
      <ol>
        {entries.map((entry, index) => (
          <li key={index}>
            <time dateTime={entry.at}>{time(entry.at)}</time>
            <span>
              {describeEntry(entry, entries.slice(0, index))}{' '}
              <code>{entry.what}</code>
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}

async function fetchTimeline(orderId: string): Promise<TimelineEntry[]> {
  const response = await fetch(`/api/timeline/${orderId}`);
  if (!response.ok) throw new Error('The timeline could not be loaded');
  const body = (await response.json()) as { timeline: TimelineEntry[] };
  return body.timeline;
}
