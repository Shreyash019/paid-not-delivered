import type { IncomingMessage } from 'node:http';
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Env } from '../../config/env.js';
import { ENV } from '../../config/settings.module.js';
import type { DemoSession } from './demo.entities.js';
import { DemoSessions } from './demo-sessions.js';

type DemoRequest = IncomingMessage & { demoSession?: DemoSession };

/** The demo doesn't exist unless DEMO_ENABLED=true. */
@Injectable()
export class DemoEnabledGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(): boolean {
    if (!this.env.DEMO_ENABLED) {
      throw new NotFoundException();
    }
    return true;
  }
}

/** Finds the visitor's session from `Authorization: Bearer <token>`. */
@Injectable()
export class DemoSessionGuard implements CanActivate {
  constructor(private readonly sessions: DemoSessions) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<DemoRequest>();
    const token = /^Bearer (.+)$/.exec(
      request.headers.authorization ?? '',
    )?.[1];
    const session = token ? await this.sessions.find(token) : null;
    if (!session) {
      throw new UnauthorizedException('No active demo session');
    }
    request.demoSession = session;
    return true;
  }
}

export const CurrentSession = createParamDecorator(
  (_: unknown, context: ExecutionContext): DemoSession => {
    const { demoSession } = context.switchToHttp().getRequest<DemoRequest>();
    if (!demoSession) {
      throw new Error('CurrentSession needs DemoSessionGuard');
    }
    return demoSession;
  },
);
