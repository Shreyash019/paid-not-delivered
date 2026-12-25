'use client';

import { useEffect, useState } from 'react';
import { time } from '../lib/format';
import { explain } from '../lib/outcome';
import { textOf } from '../lib/scenarios';
import { describeEntry } from '../lib/timeline';
import type { DemoOrder, TimelineEntry } from '../lib/types';
import { ToneIcon } from './icons';

export function Purchase(props: { order: DemoOrder; waitingSeconds: number }) {
  const { order, waitingSeconds } = props;
  const { tone, label, title, why, next, result, steps } = explain(
    order,
    waitingSeconds,
  );
  const scenario = textOf(order.scenario);

  return (
    <li className="purchase">
      <div className="name">
        <h3>{scenario?.title}</h3>
        <time dateTime={order.createdAt}>{time(order.createdAt)}</time>
      </div>
      <dl className="steps">
        {steps.map((step) => (
          <div key={step.name}>
            <dt>{step.name}</dt>
            <dd className={step.tone}>
              <ToneIcon tone={step.tone} />
              {step.value}
            </dd>
          </div>
        ))}
      </dl>
      <p className={`status ${tone}`}>{label}</p>
      <p className="why">
        <strong>{title}.</strong> {why}
        {tone === 'good' && scenario?.lesson && ` ${scenario.lesson}`}
      </p>
      <div className="next">
        <p>
          <span>Next</span> {next}
        </p>
        {result && (
          <p>
            <span>Then</span> {result}
          </p>
        )}
      </div>
      <Timeline order={order} />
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
      <summary>Show every step</summary>
      {failed && <p>The steps could not be loaded.</p>}
      <ol>
        {entries.map((entry, index) => (
          <li key={index}>
            <time dateTime={entry.at}>{time(entry.at)}</time>
            <span>{describeEntry(entry, entries.slice(0, index))}</span>
            <code>{entry.what}</code>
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
