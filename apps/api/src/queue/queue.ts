import type { JobsOptions } from 'bullmq';

export const WEBHOOK_QUEUE = 'webhooks';

/** Jobs carry only an id. PostgreSQL holds the truth. */
export interface ProcessWebhookJob {
  eventId: string;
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
