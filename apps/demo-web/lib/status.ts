const KEEP_MS = 10_000;

/**
 * Asks our API whether everything works: the database, Redis (the demo needs
 * it) and the comparisons. Anything unexpected counts as "no".
 */
export async function isWorking(apiUrl: string): Promise<boolean> {
  try {
    const [health, comparison] = await Promise.all(
      ['/health', '/health/comparison'].map((path) =>
        fetch(apiUrl + path, {
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
        }),
      ),
    );
    if (!health?.ok || !comparison?.ok) return false;
    return ((await health.json()) as { redis?: string }).redis === 'up';
  } catch {
    return false;
  }
}

/** Reuses an answer for 10 seconds, because anyone can call /status. */
export function remember(
  ask: () => Promise<boolean>,
  now: () => number = Date.now,
): () => Promise<boolean> {
  let last: { answer: Promise<boolean>; at: number } | undefined;
  return () => {
    if (!last || now() - last.at >= KEEP_MS) {
      last = { answer: ask(), at: now() };
    }
    return last.answer;
  };
}
