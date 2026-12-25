import { setTimeout as sleep } from 'node:timers/promises';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { Repository } from 'typeorm';
import type { z } from 'zod';
import {
  type ProcessWebhookJob,
  WEBHOOK_QUEUE,
  webhookJobOptions,
} from '../../queue/queue.js';
import type { webhookSchema } from './payload.js';
import { WebhookEvent } from './webhook-event.entity.js';

const ENQUEUE_TIMEOUT_MS = 1000;

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    @InjectRepository(WebhookEvent)
    private readonly events: Repository<WebhookEvent>,
    @InjectQueue(WEBHOOK_QUEUE)
    private readonly queue: Queue<ProcessWebhookJob>,
  ) {
    this.queue.on('error', (error) =>
      this.logger.error(`Queue: ${error.message}`),
    );
  }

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
      await this.enqueue(event.id);
    }
  }

  /**
   * Never fails the request. The event is safe in PostgreSQL, so an event that
   * didn't reach the queue stays RECEIVED until the sweeper finds it.
   */
  private async enqueue(eventId: string): Promise<void> {
    const timeout = new AbortController();
    try {
      await Promise.race([
        this.queue.add(
          'process-webhook',
          { eventId },
          webhookJobOptions(eventId),
        ),
        // Before the first connection, BullMQ waits for Redis without limit.
        sleep(ENQUEUE_TIMEOUT_MS, undefined, { signal: timeout.signal }).then(
          () => {
            throw new Error('Redis did not answer in time');
          },
        ),
      ]);
    } catch (error) {
      this.logger.warn(`Event ${eventId} was not queued: ${String(error)}`);
    } finally {
      timeout.abort();
    }
  }
}
