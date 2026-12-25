import { createHmac } from 'node:crypto';
import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import type { Env } from '../../config/env.js';
import { ENV } from '../../config/settings.module.js';
import { networkOf } from './network.js';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/**
 * Counts one more and returns the count. The key disappears when its window
 * ends. It is one script, so requests that arrive together can't slip past, and
 * a crash can't leave a counter without an end.
 */
const COUNT = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  return count
`;

/** Keeps one visitor, or many, from overloading the demo. */
@Injectable()
export class DemoLimits {
  private readonly logger = new Logger(DemoLimits.name);

  constructor(
    private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async startSession(ip: string | undefined): Promise<void> {
    // Only a keyed hash of the address is stored, for at most an hour.
    const visitor = createHmac('sha256', this.env.ADMIN_API_KEY)
      .update(`demo-visitor:${networkOf(ip)}`)
      .digest('hex');
    // The visitor's own limit first, so one blocked visitor who keeps trying
    // doesn't use up the total for everybody.
    await this.count(`sessions:${visitor}`, 10, HOUR);
    await this.count('sessions:all', 200, HOUR);
  }

  purchase(sessionId: string): Promise<void> {
    return this.count(`purchases:${sessionId}`, 10, MINUTE);
  }

  check(sessionId: string): Promise<void> {
    return this.count(`checks:${sessionId}`, 6, MINUTE);
  }

  read(sessionId: string): Promise<void> {
    return this.count(`reads:${sessionId}`, 90, MINUTE);
  }

  private async count(
    name: string,
    limit: number,
    seconds: number,
  ): Promise<void> {
    let count: number;
    try {
      count = Number(
        await this.redis.eval(COUNT, 1, `demo-limit:${name}`, seconds),
      );
    } catch (error) {
      // Without counting we can't protect the demo, so it closes for a while.
      this.logger.warn(`Can't count demo requests: ${String(error)}`);
      throw new ServiceUnavailableException(
        'The demo is not available right now',
      );
    }
    if (count > limit) {
      throw new HttpException(
        seconds === HOUR
          ? 'Too many demo sessions were started. Try again in an hour.'
          : 'That was a bit fast. Try again in a minute.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
