import type { Env } from '../../config/env.js';

/** Mismatches that began after this moment may still fix themselves. */
export function waitingSince(env: Env, demoSessionId: string | null): Date {
  const seconds =
    demoSessionId === null
      ? env.RECONCILE_WAITING_SECONDS
      : env.DEMO_WAITING_SECONDS;
  return new Date(Date.now() - seconds * 1000);
}
