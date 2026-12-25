import { z } from 'zod';

const amountMinor = z.number().int().positive();
const currency = z.string().regex(/^[A-Z]{3}$/);

export const createOrderSchema = z.strictObject({
  reference: z.string().min(1).max(200),
  amountMinor,
  currency,
});
export type CreateOrder = z.infer<typeof createOrderSchema>;

export const listPaymentsSchema = z.strictObject({
  from: z.iso.datetime().transform((value) => new Date(value)),
  to: z.iso.datetime().transform((value) => new Date(value)),
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(100),
});
export type ListPayments = z.output<typeof listPaymentsSchema>;

export const deleteOrdersSchema = z.strictObject({
  references: z.array(z.string().min(1).max(200)).min(1).max(100),
});
export type DeleteOrders = z.infer<typeof deleteOrdersSchema>;

/** What happens to the webhooks of one payment. */
export const webhookModes = [
  'normal',
  'lose',
  'delay',
  'repeat',
  'wrong_order',
] as const;
export type WebhookMode = (typeof webhookModes)[number];

export const paySchema = z
  .strictObject({
    /** The provider order to pay. */
    orderId: z.uuid().optional(),
    /** Or: make a payment whose order the shop has never heard of. */
    unknownOrder: z.literal(true).optional(),
    /** Set these to pay something different from the order. */
    amountMinor: amountMinor.optional(),
    currency: currency.optional(),
    webhook: z.enum(webhookModes).default('normal'),
    delayMs: z.number().int().min(0).max(600_000).default(10_000),
  })
  .refine((body) => (body.orderId === undefined) !== !body.unknownOrder, {
    message: 'Send either orderId or unknownOrder',
  });
export type Pay = z.output<typeof paySchema>;
