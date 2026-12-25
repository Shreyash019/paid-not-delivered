import { type DynamicModule, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Env } from './config/env.js';
import { SettingsModule } from './config/settings.module.js';
import { databaseOptions } from './database/database-options.js';
import { DemoWorkerModule } from './modules/demo/demo-worker.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { ReconciliationWorkerModule } from './modules/reconciliation/reconciliation-worker.module.js';
import { WebhookWorkerModule } from './modules/webhooks/webhook-worker.module.js';
import { RedisModule } from './redis/redis.module.js';

/** The background job process, started by worker.ts. */
@Module({})
export class WorkerModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: WorkerModule,
      imports: [
        SettingsModule.forRoot(env),
        TypeOrmModule.forRoot(databaseOptions(env.DATABASE_URL)),
        RedisModule.forRoot(env.REDIS_URL),
        BullModule.forRoot({ connection: { url: env.REDIS_URL } }),
        PaymentsModule.forRoot(env.PROVIDER_API_URL, env.PROVIDER_API_KEY),
        WebhookWorkerModule,
        ReconciliationWorkerModule,
        DemoWorkerModule,
      ],
    };
  }
}
