import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { type ProcessWebhookJob, WEBHOOK_QUEUE } from '../../queue/queue.js';
import { WebhookProcessor } from './webhook-processor.js';

/** Takes `process-webhook` jobs from the queue. Runs in the worker process. */
@Processor(WEBHOOK_QUEUE, { concurrency: 5 })
export class WebhookConsumer extends WorkerHost {
  private readonly logger = new Logger(WebhookConsumer.name);

  constructor(private readonly processor: WebhookProcessor) {
    super();
  }

  async process(job: Job<ProcessWebhookJob>): Promise<void> {
    // attemptsMade counts the attempts before this one.
    const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    await this.processor.process(job.data.eventId, isLastAttempt);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<ProcessWebhookJob> | undefined, error: Error): void {
    this.logger.error(`Event ${job?.data.eventId}: ${error.message}`);
  }

  @OnWorkerEvent('error')
  onError(error: Error): void {
    this.logger.error(`Worker: ${error.message}`);
  }
}
