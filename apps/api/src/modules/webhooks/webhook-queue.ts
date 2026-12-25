import { setTimeout as sleep } from 'node:timers/promises';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import {
  type ProcessWebhookJob,
  WEBHOOK_QUEUE,
  webhookJobOptions,
} from '../../queue/queue.js';

const ENQUEUE_TIMEOUT_MS = 1000;

/** The one place that adds webhook jobs, for the API and the sweeper. */
@Injectable()
export class WebhookQueue {
  private readonly logger = new Logger(WebhookQueue.name);

  constructor(
    @InjectQueue(WEBHOOK_QUEUE)
    private readonly queue: Queue<ProcessWebhookJob>,
  ) {
    this.queue.on('error', (error) =>
      this.logger.error(`Queue: ${error.message}`),
    );
  }

  /**
   * Returns false instead of throwing. The event is safe in PostgreSQL, so an
   * event that isn't queued now stays RECEIVED until the sweeper finds it.
   */
  async add(eventId: string): Promise<boolean> {
    const timeout = new AbortController();
    try {
      await Promise.race([
        this.queue.add(
          'process-webhook',
          { eventId },
          webhookJobOptions(eventId),
        ),
        // While Redis is down, BullMQ can wait for it without limit.
        sleep(ENQUEUE_TIMEOUT_MS, undefined, { signal: timeout.signal }).then(
          () => {
            throw new Error('Redis did not answer in time');
          },
        ),
      ]);
      return true;
    } catch (error) {
      this.logger.warn(`Event ${eventId} was not queued: ${String(error)}`);
      return false;
    } finally {
      timeout.abort();
    }
  }
}
