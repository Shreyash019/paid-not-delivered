import { BullModule } from '@nestjs/bullmq';
import { type DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WEBHOOK_QUEUE } from '../../queue/queue.js';
import { WebhookEvent } from './webhook-event.entity.js';
import { WebhookQueue } from './webhook-queue.js';
import { WEBHOOK_SECRET, WebhooksController } from './webhooks.controller.js';
import { WebhooksService } from './webhooks.service.js';

/** The receiving half, used by the HTTP process. */
@Module({})
export class WebhooksModule {
  static forRoot(secret: string): DynamicModule {
    return {
      module: WebhooksModule,
      imports: [
        TypeOrmModule.forFeature([WebhookEvent]),
        BullModule.registerQueue({ name: WEBHOOK_QUEUE }),
      ],
      controllers: [WebhooksController],
      providers: [
        { provide: WEBHOOK_SECRET, useValue: secret },
        WebhookQueue,
        WebhooksService,
      ],
      exports: [WebhookQueue],
    };
  }
}
