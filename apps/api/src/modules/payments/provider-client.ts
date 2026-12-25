import { z } from 'zod';
import type { ReportedPayment } from './save-payment.js';

const TIMEOUT_MS = 3000;
const PAGE_SIZE = 100;

const createdOrderSchema = z.object({ id: z.string().min(1) });

const paymentSchema = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1),
  amountMinor: z.number().int().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  // An unknown state fails the call: better no answer than a wrong guess.
  state: z.enum(['AUTHORIZED', 'CAPTURED']),
  capturedAt: z.iso.datetime(),
});
const orderPaymentsSchema = z.object({ payments: z.array(paymentSchema) });
const paymentPageSchema = z.object({
  payments: z.array(paymentSchema),
  nextAfter: z.string().nullable(),
});

export interface NewProviderOrder {
  reference: string;
  amountMinor: number;
  currency: string;
}

/**
 * "We don't know what happened", never "it failed" or "there is no payment":
 * the provider may have done the work before the reply was lost.
 */
export class ProviderUnavailableError extends Error {
  /** Set when the provider did answer, but with an error status. */
  status: number | undefined;
}

/** Talks to the payment provider. */
export class ProviderClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  /** Returns the provider's order id. Safe to repeat for one reference. */
  async createOrder(order: NewProviderOrder): Promise<string> {
    const body = await this.call('/v1/orders', createdOrderSchema, {
      method: 'POST',
      body: JSON.stringify(order),
    });
    return body.id;
  }

  /** Every payment updated in [from, to), or an error. Never a partial list. */
  async listPayments(from: Date, to: Date): Promise<ReportedPayment[]> {
    const found: ReportedPayment[] = [];
    let after: string | null = null;
    do {
      const query = new URLSearchParams({
        from: from.toISOString(),
        to: to.toISOString(),
        limit: String(PAGE_SIZE),
      });
      if (after !== null) query.set('after', after);
      const page: z.output<typeof paymentPageSchema> = await this.call(
        `/v1/payments?${query}`,
        paymentPageSchema,
      );
      found.push(...page.payments.map(toReported));
      after = page.nextAfter;
    } while (after !== null);
    return found;
  }

  async listOrderPayments(providerOrderId: string): Promise<ReportedPayment[]> {
    const path = `/v1/orders/${encodeURIComponent(providerOrderId)}/payments`;
    try {
      const body = await this.call(path, orderPaymentsSchema);
      return body.payments.map(toReported);
    } catch (error) {
      // A clear answer about one order: the provider doesn't know it.
      if (error instanceof ProviderUnavailableError && error.status === 404) {
        return [];
      }
      throw error;
    }
  }

  private async call<T>(
    path: string,
    schema: z.ZodType<T>,
    init: RequestInit = {},
  ): Promise<T> {
    let status: number | undefined;
    try {
      const response = await fetch(new URL(path, this.baseUrl), {
        ...init,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        status = response.status;
        throw new Error(`answered ${response.status}`);
      }
      return schema.parse(await response.json());
    } catch (error) {
      const unavailable = new ProviderUnavailableError(
        `Provider: ${String(error)}`,
        { cause: error },
      );
      unavailable.status = status;
      throw unavailable;
    }
  }
}

function toReported(payment: z.output<typeof paymentSchema>): ReportedPayment {
  const { id, orderId, amountMinor, currency, state, capturedAt } = payment;
  return {
    provider: 'fake',
    providerPaymentId: id,
    providerOrderId: orderId,
    amountMinor,
    currency,
    state,
    capturedAt: state === 'CAPTURED' ? new Date(capturedAt) : null,
  };
}
