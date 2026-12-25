import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { Env } from '../../config/env.js';
import { ENV } from '../../config/settings.module.js';
import { ReconciliationService } from './reconciliation.service.js';

/** A plain timer, like the webhook sweeper: it must survive losing Redis. */
@Injectable()
export class ReconciliationScheduler
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ReconciliationScheduler.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly reconciliation: ReconciliationService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      this.running ??= this.tick().finally(() => {
        this.running = undefined;
      });
    }, this.env.RECONCILE_EVERY_SECONDS * 1000);
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  private async tick(): Promise<void> {
    try {
      const run = await this.reconciliation.runScheduled();
      if (run?.casesOpened) {
        this.logger.log(`Run ${run.id} opened ${run.casesOpened} cases`);
      }
    } catch (error) {
      this.logger.error(`Comparison failed: ${String(error)}`);
    }
  }
}
