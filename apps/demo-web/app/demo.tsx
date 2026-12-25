'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { countOutcomes, stepNames, type Tone } from '../lib/outcome';
import { groups } from '../lib/scenarios';
import type { DemoState, Scenario } from '../lib/types';
import { Purchase } from './purchase';

const REFRESH_MS = 2000;

export function Demo() {
  const [state, setState] = useState<DemoState | null>(null);
  // Kept apart, so the next refresh doesn't hide why a button failed.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Scenario | 'check' | null>(null);
  const loading = useRef(false);

  const refresh = useCallback(async () => {
    if (loading.current) return; // one at a time
    loading.current = true;
    try {
      setState(await request<DemoState>('/api/state'));
      setLoadError(null);
    } catch (cause) {
      setLoadError(messageOf(cause));
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  async function act(name: Scenario | 'check', path: string, body?: object) {
    setBusy(name);
    setActionError(null);
    try {
      await request(path, {
        method: 'POST',
        body: body && JSON.stringify(body),
      });
      await refresh();
    } catch (cause) {
      setActionError(messageOf(cause));
    } finally {
      setBusy(null);
    }
  }

  const checking =
    busy === 'check' ||
    state?.lastCheck?.state === 'QUEUED' ||
    state?.lastCheck?.state === 'RUNNING';
  const error = actionError ?? loadError;
  const hasOrders = (state?.orders.length ?? 0) > 0;

  const orders = state?.orders ?? [];
  const counts = countOutcomes(orders);

  return (
    <main>
      <section className="simulate" aria-labelledby="simulate">
        <h2 id="simulate">Simulate a purchase</h2>
        {groups.map((group) => (
          <div key={group.title} className="group">
            <h3 className={group.tone}>{group.title}</h3>
            <div className="scenarios">
              {group.scenarios.map(({ id, title, hint }) => (
                <button
                  key={id}
                  type="button"
                  disabled={
                    !state || busy !== null || state.purchasesLeft === 0
                  }
                  aria-busy={busy === id}
                  onClick={() =>
                    void act(id, '/api/purchases', { scenario: id })
                  }
                >
                  <strong>{busy === id ? 'Paying…' : title}</strong>
                  <span>{hint}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
        {state && state.purchasesLeft <= 5 && (
          <p className="left">
            {state.purchasesLeft} of 20 purchases left in this session.
          </p>
        )}
        <div className="rule">
          <h3>When does a course open?</h3>
          <p>
            Only for one payment of exactly the right price. A wrong or extra
            payment goes to support for a refund.
          </p>
          <p>A refund is never automatic, because it can’t be undone.</p>
        </div>
        <p className="left">
          This demo uses a fake payment provider and no real money, so nobody
          makes these refunds.
        </p>
      </section>

      <section className="results" aria-labelledby="purchases">
        <div className="toolbar">
          <div>
            <h2 id="purchases">Purchases</h2>
            <p role="status">{checkNote(state, checking)}</p>
          </div>
          <dl className="counts">
            <Count name="Course open" value={counts.open} tone="good" />
            <Count name="Need a check" value={counts.check} tone="problem" />
            <Count name="Need support" value={counts.support} tone="review" />
          </dl>
          <button
            type="button"
            className="primary"
            disabled={!hasOrders || checking || busy !== null}
            onClick={() => void act('check', '/api/checks')}
          >
            {checking ? 'Checking…' : 'Run check'}
          </button>
        </div>

        {hasOrders ? (
          <div className="table">
            <div className="columns" aria-hidden="true">
              <span>Purchase</span>
              {stepNames.map((name) => (
                <span key={name}>{name}</span>
              ))}
              <span>Status</span>
            </div>
            <ul>
              {orders.map((order) => (
                <Purchase
                  key={order.id}
                  order={order}
                  waitingSeconds={state?.waitingSeconds ?? 0}
                />
              ))}
            </ul>
          </div>
        ) : (
          (state || !error) && (
            <div className="empty">
              {state ? <Introduction /> : <p>Loading…</p>}
            </div>
          )
        )}
      </section>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}

function Count(props: { name: string; value: number; tone: Tone }) {
  return (
    <div className={props.value > 0 ? props.tone : ''}>
      <dt>{props.name}</dt>
      <dd>{props.value}</dd>
    </div>
  );
}

function Introduction() {
  return (
    <>
      <h3>No purchases yet</h3>
      <ol>
        <li>
          <strong>Simulate a purchase.</strong> Start with “Lost message”: you
          pay, but the shop never hears about it.
        </li>
        <li>
          <strong>Run the check.</strong> It compares what the payment provider,
          the order and the course access say.
        </li>
        <li>
          <strong>Read the result.</strong> Clear cases are repaired. Wrong or
          extra payments go to support for a refund.
        </li>
      </ol>
    </>
  );
}

function checkNote(state: DemoState | null, checking: boolean): string {
  if (!state) return '';
  if (state.orders.length === 0) return 'What you simulate appears here.';
  if (checking) return 'Comparing payments, orders and access…';
  const wait = `Payments from the last ${state.waitingSeconds} seconds are skipped: their message may still arrive.`;
  switch (state.lastCheck?.state) {
    case 'FAILED':
      return 'The last check failed, so it changed nothing. Try again.';
    case 'COMPLETED': {
      const count = state.lastCheck.casesOpened;
      const found =
        count === 0
          ? 'No new problems found.'
          : `Found ${count} new ${count === 1 ? 'problem' : 'problems'}.`;
      return `${found} ${wait}`;
    }
    default:
      return wait;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const body = (await response.json().catch(() => ({}))) as T & {
    message?: string;
  };
  if (!response.ok) {
    throw new Error(body.message ?? 'Something went wrong. Try again.');
  }
  return body;
}

function messageOf(cause: unknown): string {
  // fetch throws a TypeError when it can't reach the server at all.
  return cause instanceof Error && !(cause instanceof TypeError)
    ? cause.message
    : 'The demo can’t be reached. Trying again…';
}
