import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { DataSource, LessThan, MoreThan } from 'typeorm';
import type { Env } from '../../config/env.js';
import { ENV } from '../../config/settings.module.js';
import { withComparisonLock } from '../reconciliation/comparison-lock.js';
import { DemoSession } from './demo.entities.js';

const HOUR_MS = 60 * 60 * 1000;
/** Few at a time, so comparisons don't wait long for their turn. */
const BATCH_SIZE = 20;
const PROVIDER_TIMEOUT_MS = 5000;
const FIRST_ID = '00000000-0000-0000-0000-000000000000';

/**
 * Deletes demo sessions an hour after they expired, with everything that
 * belongs to them, in our database and at the fake provider.
 */
@Injectable()
export class DemoCleanup implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DemoCleanup.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopping = false;

  constructor(
    private readonly database: DataSource,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    // Also at the start, or a worker that restarts often would never clean.
    this.tick();
    this.timer = setInterval(() => this.tick(), HOUR_MS);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    await this.running;
  }

  /** Returns how many sessions it deleted. Safe to repeat and to interrupt. */
  async clean(): Promise<number> {
    let deleted = 0;
    let after: string | null = FIRST_ID;
    while (after !== null && !this.stopping) {
      const from: string = after;
      // A comparison must not run meanwhile. It could fetch a payment, lose
      // its order to us, and then report an unknown order.
      after = await withComparisonLock(
        this.database,
        { wait: true },
        async () => {
          const sessions = await this.database.getRepository(DemoSession).find({
            where: {
              id: MoreThan(from),
              expiresAt: LessThan(new Date(Date.now() - HOUR_MS)),
            },
            order: { id: 'ASC' },
            take: BATCH_SIZE,
          });
          for (const { id } of sessions) {
            await this.deleteSession(id);
            deleted++;
          }
          return sessions.length === BATCH_SIZE
            ? (sessions.at(-1)?.id ?? null)
            : null;
        },
      );
    }
    return deleted;
  }

  private tick(): void {
    this.running ??= this.clean()
      .then((deleted) => {
        if (deleted > 0) this.logger.log(`Deleted ${deleted} demo sessions`);
      })
      // The next hour tries again, from the first session that is left.
      .catch((error: unknown) =>
        this.logger.error(`Cleanup stopped: ${String(error)}`),
      )
      .finally(() => {
        this.running = undefined;
      });
  }

  /**
   * The provider's copy goes first. If that fails, ours stays. The other way
   * round, a comparison would find payments for orders we no longer know.
   */
  private async deleteSession(sessionId: string): Promise<void> {
    const orders = await this.database.query<{ id: string }[]>(
      'SELECT id FROM orders WHERE demo_session_id = $1',
      [sessionId],
    );
    if (orders.length > 0) {
      await this.deleteAtProvider(orders.map(({ id }) => id));
    }

    await this.database.transaction(async (manager) => {
      // Every statement starts from this session, so it can't reach an order
      // that isn't part of the demo.
      const mine = 'SELECT id FROM orders WHERE demo_session_id = $1';
      const myCases = 'SELECT id FROM cases WHERE demo_session_id = $1';
      for (const sql of [
        `${mine} ORDER BY id FOR UPDATE`,
        `DELETE FROM repairs WHERE case_id IN (${myCases})`,
        `DELETE FROM audit_events WHERE entity_id IN (${mine})
           OR entity_id IN (${myCases})`,
        `DELETE FROM cases WHERE demo_session_id = $1`,
        `DELETE FROM webhook_events WHERE payload -> 'data' ->> 'orderId' IN (
           SELECT provider_order_id FROM orders WHERE demo_session_id = $1)`,
        `DELETE FROM course_access WHERE order_id IN (${mine})`,
        `DELETE FROM payments WHERE order_id IN (${mine})`,
        `DELETE FROM demo_purchases WHERE order_id IN (${mine})`,
        `DELETE FROM reconciliation_runs WHERE demo_session_id = $1`,
        `DELETE FROM orders WHERE demo_session_id = $1`,
        `DELETE FROM demo_sessions WHERE id = $1`,
      ]) {
        await manager.query(sql, [sessionId]);
      }
    });
  }

  /** By our own order ids, so it also finds an order whose reply was lost. */
  private async deleteAtProvider(references: string[]): Promise<void> {
    const response = await fetch(
      new URL('/test/orders', this.env.PROVIDER_API_URL),
      {
        method: 'DELETE',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.env.PROVIDER_API_KEY}`,
        },
        body: JSON.stringify({ references }),
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      throw new Error(`Fake provider answered ${response.status}`);
    }
  }
}
