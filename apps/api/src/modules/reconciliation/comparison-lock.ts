import type { DataSource } from 'typeorm';

/** Any fixed number: it names the "only one comparison at a time" lock. */
const LOCK_KEY = 7_306_001;

/**
 * Runs `work` while no comparison is running anywhere. With `wait: false` it
 * returns null instead of waiting for its turn.
 *
 * It is an advisory lock on its own connection. It isn't a transaction, so it
 * may be held during network calls, and PostgreSQL frees it if we crash.
 */
export async function withComparisonLock<T>(
  database: DataSource,
  { wait }: { wait: boolean },
  work: () => Promise<T>,
): Promise<T | null> {
  const connection = database.createQueryRunner();
  try {
    if (wait) {
      await connection.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    } else {
      const [row] = (await connection.query(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [LOCK_KEY],
      )) as { locked: boolean }[];
      if (!row?.locked) {
        return null;
      }
    }
    try {
      return await work();
    } finally {
      await connection.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
    }
  } finally {
    await connection.release();
  }
}
