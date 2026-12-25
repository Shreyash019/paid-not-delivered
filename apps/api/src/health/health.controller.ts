import {
  Controller,
  Get,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import { DataSource } from 'typeorm';

type Status = 'up' | 'down';

@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    private readonly database: DataSource,
    private readonly redis: Redis,
  ) {}

  /**
   * Only PostgreSQL decides between 200 and 503. With Redis down the API can
   * still save webhooks, and the sweeper queues them later.
   */
  @Get()
  async check(): Promise<{ database: Status; redis: Status }> {
    const [database, redis] = await Promise.all([
      this.statusOf('database', () => this.database.query('SELECT 1')),
      this.statusOf('redis', () => this.redis.ping()),
    ]);
    const body = { database, redis };
    if (database === 'down') {
      throw new ServiceUnavailableException(body);
    }
    return body;
  }

  private async statusOf(
    name: string,
    ping: () => Promise<unknown>,
  ): Promise<Status> {
    try {
      await ping();
      return 'up';
    } catch (error) {
      this.logger.warn(`${name} check failed: ${String(error)}`);
      return 'down';
    }
  }
}
