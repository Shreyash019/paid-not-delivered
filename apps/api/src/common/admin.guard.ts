import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Env } from '../config/env.js';
import { ENV } from '../config/settings.module.js';

/** Allows only `Authorization: Bearer <ADMIN_API_KEY>`. */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<IncomingMessage>();
    const sent = request.headers.authorization ?? '';
    // Hashing gives both sides one length, which timingSafeEqual needs.
    if (
      !timingSafeEqual(hash(sent), hash(`Bearer ${this.env.ADMIN_API_KEY}`))
    ) {
      throw new UnauthorizedException();
    }
    return true;
  }
}

function hash(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}
