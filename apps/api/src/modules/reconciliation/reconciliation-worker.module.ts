import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { RECONCILIATION_QUEUE } from '../../queue/queue.js';
import { RepairService } from '../repair/repair.service.js';
import { ReconciliationConsumer } from './reconciliation.consumer.js';
import { ReconciliationScheduler } from './reconciliation.scheduler.js';
import { ReconciliationService } from './reconciliation.service.js';

/** Does the comparisons and repairs. Used by the worker process. */
@Module({
  imports: [BullModule.registerQueue({ name: RECONCILIATION_QUEUE })],
  providers: [
    RepairService,
    ReconciliationService,
    ReconciliationConsumer,
    ReconciliationScheduler,
  ],
})
export class ReconciliationWorkerModule {}
