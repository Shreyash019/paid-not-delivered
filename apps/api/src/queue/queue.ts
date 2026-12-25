import { setTimeout as sleep } from 'node:timers/promises';
import type { JobsOptions, Queue } from 'bullmq';

export const WEBHOOK_QUEUE = 'webhooks';
export const RECONCILIATION_QUEUE = 'reconciliation';

const ADD_TIMEOUT_MS = 1000;

/** Jobs carry only an id. PostgreSQL holds the truth. */
export interface ProcessWebhookJob {
  eventId: string;
}
export interface ReconcileWindowJob {
  runId: string;
}

export function webhookJobOptions(eventId: string): JobsOptions {
  return {
    // The same event waits in the queue only once.
    jobId: eventId,
    attempts: 5,
    backoff: { type: 'exponential', delay: 1000 },
    // A finished job left in Redis would block a new job with the same id.
    removeOnComplete: true,
    removeOnFail: true,
  };
}

/** Throws if Redis doesn't answer. BullMQ itself can wait without limit. */
export async function addJob<T extends object>(
  queue: Queue,
  name: string,
  data: T,
  options: JobsOptions,
): Promise<void> {
  const timeout = new AbortController();
  try {
    await Promise.race([
      queue.add(name, data, options),
      sleep(ADD_TIMEOUT_MS, undefined, { signal: timeout.signal }).then(() => {
        throw new Error('Redis did not answer in time');
      }),
    ]);
  } finally {
    timeout.abort();
  }
}
