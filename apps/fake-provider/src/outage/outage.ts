import { once } from 'node:events';
import type { ServerResponse } from 'node:http';
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  ServiceUnavailableException,
} from '@nestjs/common';
import { mergeMap, type Observable } from 'rxjs';
import { z } from 'zod';

export const outageSchema = z.strictObject({
  mode: z.enum(['none', 'error', 'timeout']),
});
export type OutageMode = z.infer<typeof outageSchema>['mode'];

/** Breaks the whole provider API. Kept in memory, so a restart clears it. */
@Injectable()
export class Outage {
  mode: OutageMode = 'none';
}

@Injectable()
export class OutageInterceptor implements NestInterceptor {
  constructor(private readonly outage: Outage) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler<unknown>,
  ): Observable<unknown> {
    if (this.outage.mode === 'error') {
      throw new ServiceUnavailableException('Provider outage');
    }
    if (this.outage.mode === 'timeout') {
      // The hard case: do the work, then never answer. The caller can't tell
      // whether it happened. Ends when the caller hangs up.
      const response = context.switchToHttp().getResponse<ServerResponse>();
      return next.handle().pipe(
        mergeMap(async (result) => {
          if (!response.destroyed) {
            await once(response, 'close');
          }
          return result;
        }),
      );
    }
    return next.handle();
  }
}
