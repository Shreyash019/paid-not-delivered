import { InjectQueue } from '@nestjs/bullmq';
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { Repository } from 'typeorm';
import { addJob, RECONCILIATION_QUEUE } from '../../queue/queue.js';
import { ReconciliationRun } from './run.entity.js';

/** Queues a run that a person asked for: an admin or a demo visitor. */
@Injectable()
export class RunStarter {
  private readonly logger = new Logger(RunStarter.name);

  constructor(
    @InjectRepository(ReconciliationRun)
    private readonly runs: Repository<ReconciliationRun>,
    @InjectQueue(RECONCILIATION_QUEUE) private readonly queue: Queue,
  ) {
    this.queue.on('error', (error) =>
      this.logger.error(`Queue: ${error.message}`),
    );
  }

  async start(
    input: Pick<ReconciliationRun, 'windowStart' | 'windowEnd'> & {
      demoSessionId?: string;
    },
  ): Promise<ReconciliationRun> {
    const run = await this.runs.save(
      this.runs.create({ kind: 'MANUAL', ...input }),
    );
    try {
      await addJob(
        this.queue,
        'reconcile-window',
        { runId: run.id },
        { jobId: run.id, removeOnComplete: true, removeOnFail: true },
      );
    } catch (error) {
      // The person can press the button again, so don't leave it half-started.
      await this.runs.update(
        { id: run.id, state: 'QUEUED' },
        { state: 'FAILED', error: String(error), finishedAt: new Date() },
      );
      throw new ServiceUnavailableException('The job queue is unavailable');
    }
    return run;
  }
}
