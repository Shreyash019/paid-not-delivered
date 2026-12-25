import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { addJob, WEBHOOK_QUEUE, webhookJobOptions } from '../../queue/queue.js';

/** The one place that adds webhook jobs, for the API and the sweeper. */
@Injectable()
export class WebhookQueue {
  private readonly logger = new Logger(WebhookQueue.name);

  constructor(@InjectQueue(WEBHOOK_QUEUE) private readonly queue: Queue) {
    this.queue.on('error', (error) =>
      this.logger.error(`Queue: ${error.message}`),
    );
  }

  /**
   * Returns false instead of throwing. The event is safe in PostgreSQL, so an
   * event that isn't queued now stays RECEIVED until the sweeper finds it.
   */
  async add(eventId: string): Promise<boolean> {
    try {
      await addJob(
        this.queue,
        'process-webhook',
        { eventId },
        webhookJobOptions(eventId),
      );
      return true;
    } catch (error) {
      this.logger.warn(`Event ${eventId} was not queued: ${String(error)}`);
      return false;
    }
  }
}
