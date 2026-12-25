import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { And, DataSource, LessThan, MoreThan, MoreThanOrEqual } from 'typeorm';
import { WebhookSender } from '../webhooks/webhook-sender.js';
import {
  type EventType,
  ProviderOrder,
  ProviderPayment,
  WebhookEvent,
} from './entities.js';
import type { CreateOrder, ListPayments, Pay } from './schemas.js';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly database: DataSource,
    private readonly webhooks: WebhookSender,
  ) {}

  /** The same reference always gives the same order, even in parallel. */
  async createOrder(input: CreateOrder): Promise<ProviderOrder> {
    const orders = this.database.getRepository(ProviderOrder);
    await orders
      .createQueryBuilder()
      .insert()
      .values(input)
      .orIgnore()
      .execute();
    const order = await orders.findOneByOrFail({ reference: input.reference });
    if (
      order.amountMinor !== input.amountMinor ||
      order.currency !== input.currency
    ) {
      throw new ConflictException('Reference was used with another amount');
    }
    return order;
  }

  async listForOrder(orderId: string): Promise<ProviderPayment[]> {
    await this.getOrder(orderId);
    return this.database.getRepository(ProviderPayment).find({
      where: { order: { id: orderId } },
      relations: { order: true },
      order: { id: 'ASC' },
    });
  }

  /** Payments updated in [from, to). Ask again with `after` for the next page. */
  async list({ from, to, after, limit }: ListPayments): Promise<{
    payments: ProviderPayment[];
    nextAfter: string | null;
  }> {
    // One extra row tells us whether there is another page.
    const rows = await this.database.getRepository(ProviderPayment).find({
      where: {
        updatedAt: And(MoreThanOrEqual(from), LessThan(to)),
        ...(after === undefined ? {} : { id: MoreThan(after) }),
      },
      relations: { order: true },
      order: { id: 'ASC' },
      take: limit + 1,
    });
    const payments = rows.slice(0, limit);
    const last = payments.at(-1);
    return {
      payments,
      nextAfter: rows.length > limit && last ? last.id : null,
    };
  }

  async pay(input: Pay): Promise<ProviderPayment> {
    const order =
      input.orderId === undefined
        ? await this.createOrder({
            reference: `unknown-${randomUUID()}`,
            amountMinor: input.amountMinor ?? 500000,
            currency: input.currency ?? 'INR',
          })
        : await this.getOrder(input.orderId);

    // Save the payment first. Whatever happens to the webhook, the money has
    // moved and the list endpoints must show it.
    const { payment, authorized, captured } = await this.database.transaction(
      async (manager) => {
        const payment = await manager.save(
          manager.create(ProviderPayment, {
            order,
            amountMinor: input.amountMinor ?? order.amountMinor,
            currency: input.currency ?? order.currency,
            state: 'CAPTURED',
            capturedAt: new Date(),
          }),
        );
        const authorized = newEvent('payment.authorized', payment);
        const captured = newEvent('payment.captured', payment);
        await manager.insert(WebhookEvent, [authorized, captured]);
        return { payment, authorized, captured };
      },
    );

    await this.webhooks.send(input.webhook, input.delayMs, {
      authorized,
      captured,
    });
    return payment;
  }

  private async getOrder(id: string): Promise<ProviderOrder> {
    const order = await this.database
      .getRepository(ProviderOrder)
      .findOneBy({ id });
    if (!order) {
      throw new NotFoundException('Provider order not found');
    }
    return order;
  }
}

export function toPaymentResponse(payment: ProviderPayment) {
  return {
    id: payment.id,
    orderId: payment.order.id,
    reference: payment.order.reference,
    amountMinor: payment.amountMinor,
    currency: payment.currency,
    state: payment.state,
    capturedAt: payment.capturedAt.toISOString(),
  };
}

function newEvent(
  type: EventType,
  payment: ProviderPayment,
): Pick<WebhookEvent, 'id' | 'paymentId' | 'type' | 'body'> {
  const id = randomUUID();
  const state = type === 'payment.captured' ? 'CAPTURED' : 'AUTHORIZED';
  const body = JSON.stringify({
    id,
    type,
    data: { ...toPaymentResponse(payment), state },
  });
  return { id, paymentId: payment.id, type, body };
}
