import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { WebhookEvent } from './webhook-event.entity.js';
import { WebhookQueue } from './webhook-queue.js';

const SWEEP_EVERY_MS = 30_000;
/** Younger events are probably still on their normal way to the queue. */
const MIN_AGE_SECONDS = 60;
const BATCH_SIZE = 100;

/**
 * Finds saved webhooks that never reached the queue, or whose job Redis lost.
 *
 * It uses a plain timer, not a repeating queue job: that would live in Redis
 * and disappear together with the jobs it should recover.
 */
@Injectable()
export class WebhookSweeper implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(WebhookSweeper.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly database: DataSource,
    private readonly queue: WebhookQueue,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      // Skip this turn if the last sweep is still busy.
      this.running ??= this.sweepSafely().finally(() => {
        this.running = undefined;
      });
    }, SWEEP_EVERY_MS);
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  /**
   * Returns how many events it handed to the queue. Safe to run in several
   * workers at once: the queue keeps one job per event, and processing an
   * event twice changes nothing.
   */
  async sweep(): Promise<number> {
    const events = await this.database
      .getRepository(WebhookEvent)
      .createQueryBuilder('event')
      .select('event.id')
      .where(`event.state = 'RECEIVED'`)
      // The database clock, because it also set received_at.
      .andWhere('event.received_at < now() - make_interval(secs => :age)', {
        age: MIN_AGE_SECONDS,
      })
      .orderBy('event.received_at', 'ASC')
      .limit(BATCH_SIZE)
      .getMany();

    let queued = 0;
    for (const event of events) {
      if (!(await this.queue.add(event.id))) {
        break; // Redis is down. The next sweep tries again.
      }
      queued++;
    }
    if (events.length > 0) {
      this.logger.log(`Queued ${queued} of ${events.length} waiting events`);
    }
    return queued;
  }

  /** A failed sweep must not stop the worker or the next sweep. */
  private async sweepSafely(): Promise<void> {
    try {
      await this.sweep();
    } catch (error) {
      this.logger.error(`Sweep failed: ${String(error)}`);
    }
  }
}
