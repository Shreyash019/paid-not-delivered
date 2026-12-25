import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { z } from 'zod';
import type { webhookSchema } from './payload.js';
import { WebhookEvent } from './webhook-event.entity.js';
import { WebhookQueue } from './webhook-queue.js';

@Injectable()
export class WebhooksService {
  constructor(
    @InjectRepository(WebhookEvent)
    private readonly events: Repository<WebhookEvent>,
    private readonly queue: WebhookQueue,
  ) {}

  /** Saves first, then queues. The unique constraint drops repeats. */
  async receive(
    provider: string,
    message: z.output<typeof webhookSchema>,
  ): Promise<void> {
    await this.events
      .createQueryBuilder()
      .insert()
      .values({
        provider,
        providerEventId: message.id,
        eventType: message.type,
        payload: message,
      })
      .orIgnore()
      .execute();
    const event = await this.events.findOneByOrFail({
      provider,
      providerEventId: message.id,
    });
    if (event.state === 'RECEIVED') {
      // If this fails, the sweeper queues the event later.
      await this.queue.add(event.id);
    }
  }
}
