import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENV, type Env } from '../env.js';
import type { WebhookEvent } from '../payments/entities.js';
import type { WebhookMode } from '../payments/schemas.js';
import { sign, SIGNATURE_HEADER } from './signature.js';

const TIMEOUT_MS = 5000;
const REPEAT_COUNT = 5;

type Message = Pick<WebhookEvent, 'id' | 'type' | 'body'>;

/**
 * Sends webhooks, badly if asked to. It never retries, unlike most real
 * providers, so a message that fails is lost.
 */
@Injectable()
export class WebhookSender implements OnApplicationShutdown {
  private readonly logger = new Logger(WebhookSender.name);
  private readonly delayed = new Set<NodeJS.Timeout>();

  constructor(@Inject(ENV) private readonly env: Env) {}

  async send(
    mode: WebhookMode,
    delayMs: number,
    { authorized, captured }: { authorized: Message; captured: Message },
  ): Promise<void> {
    switch (mode) {
      case 'normal':
        await this.deliver(authorized);
        await this.deliver(captured);
        return;
      case 'lose':
        this.logger.warn(`Losing webhooks ${authorized.id}, ${captured.id}`);
        return;
      case 'delay':
        this.deliverLater(delayMs, [authorized, captured]);
        return;
      case 'repeat':
        await this.deliver(authorized);
        // Together, because that is the hard case for the receiver.
        await Promise.all(
          Array.from({ length: REPEAT_COUNT }, () => this.deliver(captured)),
        );
        return;
      case 'wrong_order':
        await this.deliver(captured);
        await this.deliver(authorized);
        return;
    }
  }

  onApplicationShutdown(): void {
    this.delayed.forEach((timer) => clearTimeout(timer));
  }

  private deliverLater(delayMs: number, messages: Message[]): void {
    const timer = setTimeout(() => {
      this.delayed.delete(timer);
      void (async () => {
        for (const message of messages) {
          await this.deliver(message);
        }
      })();
    }, delayMs);
    this.delayed.add(timer);
  }

  /** Never throws: the payment is real even if nobody hears about it. */
  private async deliver({ id, type, body }: Message): Promise<void> {
    try {
      const response = await fetch(this.env.PROVIDER_WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SIGNATURE_HEADER]: sign(body, this.env.PROVIDER_WEBHOOK_SECRET),
        },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await response.body?.cancel();
      this.logger.log(`${type} ${id}: receiver answered ${response.status}`);
    } catch (error) {
      this.logger.warn(`${type} ${id}: not delivered: ${String(error)}`);
    }
  }
}
