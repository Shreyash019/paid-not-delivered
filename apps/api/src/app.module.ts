import { type DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Env } from './config/env.js';
import { databaseOptions } from './database/database-options.js';
import { HealthController } from './health/health.controller.js';
import { RedisModule } from './redis/redis.module.js';

/** The HTTP process, started by main.ts. */
@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        TypeOrmModule.forRoot(databaseOptions(env.DATABASE_URL)),
        RedisModule.forRoot(env.REDIS_URL),
      ],
      controllers: [HealthController],
    };
  }
}
