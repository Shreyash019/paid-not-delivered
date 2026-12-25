import { type DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Env } from './config/env.js';
import { databaseOptions } from './database/database-options.js';
import { RedisModule } from './redis/redis.module.js';

/** The background job process, started by worker.ts. It has no jobs yet. */
@Module({})
export class WorkerModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: WorkerModule,
      imports: [
        TypeOrmModule.forRoot(databaseOptions(env.DATABASE_URL)),
        RedisModule.forRoot(env.REDIS_URL),
      ],
    };
  }
}
