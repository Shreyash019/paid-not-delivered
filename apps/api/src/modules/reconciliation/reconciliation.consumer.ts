import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import {
  type ReconcileWindowJob,
  RECONCILIATION_QUEUE,
} from '../../queue/queue.js';
import { ReconciliationService } from './reconciliation.service.js';

/** Takes `reconcile-window` jobs. Runs in the worker process. */
@Processor(RECONCILIATION_QUEUE)
export class ReconciliationConsumer extends WorkerHost {
  private readonly logger = new Logger(ReconciliationConsumer.name);

  constructor(private readonly reconciliation: ReconciliationService) {
    super();
  }

  async process(job: Job<ReconcileWindowJob>): Promise<void> {
    await this.reconciliation.runQueued(job.data.runId);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<ReconcileWindowJob> | undefined, error: Error): void {
    this.logger.error(`Run ${job?.data.runId}: ${error.message}`);
  }

  @OnWorkerEvent('error')
  onError(error: Error): void {
    this.logger.error(`Worker: ${error.message}`);
  }
}
