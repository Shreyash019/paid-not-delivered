import { type DynamicModule, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Redis } from 'ioredis';
import type { Env } from './config/env.js';
import { SettingsModule } from './config/settings.module.js';
import { databaseOptions } from './database/database-options.js';
import { HealthController } from './health/health.controller.js';
import { CasesModule } from './modules/cases/cases.module.js';
import { DemoModule } from './modules/demo/demo.module.js';
import { MonitoringModule } from './modules/monitoring/monitoring.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { ReconciliationModule } from './modules/reconciliation/reconciliation.module.js';
import { WebhooksModule } from './modules/webhooks/webhooks.module.js';
import { RedisModule } from './redis/redis.module.js';

/** The HTTP process, started by main.ts. */
@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    const redis = RedisModule.forRoot(env.REDIS_URL);
    const webhooks = WebhooksModule.forRoot(env.PROVIDER_WEBHOOK_SECRET);
    return {
      module: AppModule,
      imports: [
        SettingsModule.forRoot(env),
        TypeOrmModule.forRoot(databaseOptions(env.DATABASE_URL)),
        redis,
        // The queue shares this connection: it fails fast while Redis is down,
        // and it always closes on shutdown.
        BullModule.forRootAsync({
          imports: [redis],
          inject: [Redis],
          useFactory: (connection: Redis) => ({ connection }),
        }),
        PaymentsModule.forRoot(env.PROVIDER_API_URL, env.PROVIDER_API_KEY),
        OrdersModule,
        webhooks,
        ReconciliationModule,
        CasesModule,
        DemoModule.forRoot(redis),
        MonitoringModule.forRoot(webhooks),
      ],
      controllers: [HealthController],
    };
  }
}
