import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Env } from '../../config/env.js';
import { ENV } from '../../config/settings.module.js';
import type { PaidAmount } from './demo.entities.js';
import type { DemoPayment } from './scenarios.js';

// The fake provider answers after it has sent the webhooks.
const TIMEOUT_MS = 15_000;

const paymentSchema = z.object({
  amountMinor: z.number(),
  currency: z.string(),
  capturedAt: z.string(),
});

/** Plays the customer, with the fake provider's test controls. */
@Injectable()
export class DemoCustomer {
  constructor(@Inject(ENV) private readonly env: Env) {}

  async pay(
    providerOrderId: string,
    payment: DemoPayment,
  ): Promise<PaidAmount> {
    const response = await fetch(
      new URL('/test/payments', this.env.PROVIDER_API_URL),
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.env.PROVIDER_API_KEY}`,
        },
        body: JSON.stringify({ orderId: providerOrderId, ...payment }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      throw new Error(`Fake provider answered ${response.status}`);
    }
    const paid = paymentSchema.parse(await response.json());
    return {
      amountMinor: paid.amountMinor,
      currency: paid.currency,
      at: paid.capturedAt,
    };
  }
}
