import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { WEBHOOK_QUEUE } from '../../queue/queue.js';
import { WebhookProcessor } from './webhook-processor.js';
import { WebhookQueue } from './webhook-queue.js';
import { WebhookSweeper } from './webhook-sweeper.js';
import { WebhookConsumer } from './webhook.consumer.js';

/** The processing half, used by the worker process. */
@Module({
  imports: [BullModule.registerQueue({ name: WEBHOOK_QUEUE })],
  providers: [WebhookProcessor, WebhookConsumer, WebhookQueue, WebhookSweeper],
})
export class WebhookWorkerModule {}
