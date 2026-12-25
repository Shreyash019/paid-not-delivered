import { Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { fulfil } from '../fulfilment/fulfil.js';
import { savePayment } from '../payments/save-payment.js';
import { webhookSchema } from './payload.js';
import { WebhookEvent } from './webhook-event.entity.js';

@Injectable()
export class WebhookProcessor {
  private readonly logger = new Logger(WebhookProcessor.name);

  constructor(private readonly database: DataSource) {}

  /** Safe to run many times for one event: only the first run has an effect. */
  async process(eventId: string, isLastAttempt: boolean): Promise<void> {
    try {
      await this.database.transaction((manager) =>
        this.processInTransaction(manager, eventId),
      );
    } catch (error) {
      // Everything above was rolled back, so record the attempt separately.
      await this.recordFailure(eventId, isLastAttempt);
      throw error;
    }
  }

  private async processInTransaction(
    manager: EntityManager,
    eventId: string,
  ): Promise<void> {
    const event = await manager.findOneOrFail(WebhookEvent, {
      where: { id: eventId },
      lock: { mode: 'pessimistic_write' },
    });
    if (event.state === 'PROCESSED') {
      return;
    }

    const { type, data } = webhookSchema.parse(event.payload);
    const captured = type === 'payment.captured';
    const payment = await savePayment(manager, {
      provider: event.provider,
      providerPaymentId: data.id,
      providerOrderId: data.orderId,
      amountMinor: data.amountMinor,
      currency: data.currency,
      state: captured ? 'CAPTURED' : 'AUTHORIZED',
      capturedAt: captured ? new Date(data.capturedAt) : null,
    });

    if (captured) {
      const result = await fulfil(manager, payment.id, `webhook:${event.id}`);
      // A refusal is a finished event, not an error: retrying can't fix a
      // wrong amount. The comparison job opens a case for it.
      if (result.status === 'REFUSED') {
        this.logger.warn(`Payment ${payment.id} refused: ${result.reason}`);
      }
    }

    await manager.update(
      WebhookEvent,
      { id: event.id },
      {
        state: 'PROCESSED',
        processedAt: new Date(),
        attemptCount: event.attemptCount + 1,
      },
    );
  }

  private async recordFailure(
    eventId: string,
    isLastAttempt: boolean,
  ): Promise<void> {
    await this.database
      .createQueryBuilder()
      .update(WebhookEvent)
      .set({
        attemptCount: () => 'attempt_count + 1',
        ...(isLastAttempt ? { state: 'FAILED' } : {}),
      })
      .where({ id: eventId, state: 'RECEIVED' })
      .execute();
  }
}
