import { setTimeout as sleep } from 'node:timers/promises';

/** Throws when `work` takes too long. It stops waiting, not the work itself. */
export async function withTimeLimit<T>(
  work: Promise<T>,
  milliseconds: number,
): Promise<T> {
  const timer = new AbortController();
  try {
    return await Promise.race([
      work,
      sleep(milliseconds, undefined, { signal: timer.signal }).then(() => {
        throw new Error(`No answer within ${milliseconds} ms`);
      }),
    ]);
  } finally {
    timer.abort();
  }
}
