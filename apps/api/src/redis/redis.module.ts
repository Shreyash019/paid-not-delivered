import {
  type DynamicModule,
  Inject,
  Logger,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Redis } from 'ioredis';

@Module({})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(Redis) private readonly redis: Redis) {}

  static forRoot(url: string): DynamicModule {
    return {
      module: RedisModule,
      providers: [{ provide: Redis, useFactory: () => createRedis(url) }],
      exports: [Redis],
    };
  }

  onApplicationShutdown(): void {
    this.redis.disconnect();
  }
}

function createRedis(url: string): Redis {
  const logger = new Logger('Redis');
  // Without the offline queue, a command fails at once while Redis is down
  // instead of waiting for it to come back.
  const redis = new Redis(url, {
    enableOfflineQueue: false,
    commandTimeout: 2000,
  });
  redis.on('ready', () => logger.log('Connected'));
  // An 'error' event with no listener would crash the process.
  redis.on('error', (error: Error) => logger.error(error.message));
  return redis;
}
