import { z } from 'zod';

const TIMEOUT_MS = 3000;

const createdOrderSchema = z.object({ id: z.string().min(1) });

export interface NewProviderOrder {
  reference: string;
  amountMinor: number;
  currency: string;
}

/**
 * Talks to the payment provider. An error means "we don't know what happened",
 * never "it failed": the provider may have done the work before the reply was
 * lost.
 */
export class ProviderClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  /** Returns the provider's order id. Safe to repeat for one reference. */
  async createOrder(order: NewProviderOrder): Promise<string> {
    const response = await fetch(new URL('/v1/orders', this.baseUrl), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(order),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Provider answered ${response.status}`);
    }
    return createdOrderSchema.parse(await response.json()).id;
  }
}
