import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RECONCILIATION_QUEUE } from '../../queue/queue.js';
import { ReconciliationRun } from './run.entity.js';
import { RunsController } from './runs.controller.js';

/** Lets an admin start and read runs. Used by the HTTP process. */
@Module({
  imports: [
    TypeOrmModule.forFeature([ReconciliationRun]),
    BullModule.registerQueue({ name: RECONCILIATION_QUEUE }),
  ],
  controllers: [RunsController],
})
export class ReconciliationModule {}
