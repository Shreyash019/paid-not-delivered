import { type DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { databaseOptions } from './database/database-options.js';
import { ENV, type Env } from './env.js';
import { Outage } from './outage/outage.js';
import { PaymentsService } from './payments/payments.service.js';
import { ProviderController } from './provider.controller.js';
import { TestControlsController } from './test-controls.controller.js';
import { WebhookSender } from './webhooks/webhook-sender.js';

@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        TypeOrmModule.forRoot(databaseOptions(env.FAKE_PROVIDER_DATABASE_URL)),
      ],
      controllers: [ProviderController, TestControlsController],
      providers: [
        { provide: ENV, useValue: env },
        Outage,
        PaymentsService,
        WebhookSender,
      ],
    };
  }
}
