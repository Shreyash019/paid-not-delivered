import { z } from 'zod';

/** The message the fake provider sends. */
export const webhookSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.enum(['payment.authorized', 'payment.captured']),
  data: z.object({
    id: z.string().min(1).max(200),
    orderId: z.string().min(1).max(200),
    amountMinor: z.number().int().positive(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    capturedAt: z.iso.datetime(),
  }),
});
