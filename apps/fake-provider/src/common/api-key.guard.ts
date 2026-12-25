import type { IncomingMessage } from 'node:http';
import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ENV, type Env } from '../env.js';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<IncomingMessage>();
    if (
      request.headers.authorization !== `Bearer ${this.env.PROVIDER_API_KEY}`
    ) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
