'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { type DemoState, type Scenario, scenarios } from '../lib/types';
import { Purchase } from './purchase';
import { ReviewList } from './review-list';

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

  return (
    <>
      <section aria-labelledby="buy">
        <h2 id="buy">1. Make a purchase</h2>
        <div className="scenarios">
          {scenarios.map(({ id, title, hint }) => (
            <button
              key={id}
              type="button"
              className="scenario"
              disabled={!state || busy !== null || state.purchasesLeft === 0}
              aria-busy={busy === id}
              onClick={() => void act(id, '/api/purchases', { scenario: id })}
            >
              <strong>{busy === id ? 'Paying…' : title}</strong>
              <span>{hint}</span>
            </button>
          ))}
        </div>
        {state && state.purchasesLeft <= 5 && (
          <p className="note">
            {state.purchasesLeft} of 20 purchases left in this session.
          </p>
        )}
      </section>

      <section aria-labelledby="check">
        <h2 id="check">2. Run the check</h2>
        <div className="check">
          <button
            type="button"
            className="primary"
            disabled={!hasOrders || checking || busy !== null}
            onClick={() => void act('check', '/api/checks')}
          >
            {checking ? 'Checking…' : 'Run check'}
          </button>
          <p className="note" role="status">
            {checkNote(state, checking)}
          </p>
        </div>
      </section>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <section aria-labelledby="purchases">
        <h2 id="purchases">Your purchases</h2>
        {!hasOrders && (state || !error) && (
          <p className="empty">
            {state ? 'Nothing yet. Pick a purchase above.' : 'Loading…'}
          </p>
        )}
        <ul className="purchases">
          {state?.orders.map((order) => (
            <Purchase key={order.id} order={order} />
          ))}
        </ul>
      </section>

      <ReviewList orders={state?.orders ?? []} />
    </>
  );
}

function checkNote(state: DemoState | null, checking: boolean): string {
  if (!state) return '';
  if (checking) return 'Comparing payments, orders and access…';
  const wait = `Payments younger than ${state.waitingSeconds} seconds are skipped, because their message may still arrive. A real shop would wait minutes.`;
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
