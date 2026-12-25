import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Env } from '../../config/env.js';
import { ENV } from '../../config/settings.module.js';
import { ReconciliationRun } from '../reconciliation/run.entity.js';
import { WebhookQueue } from '../webhooks/webhook-queue.js';

/** One comparison may fail or be slow. Three in a row is a problem. */
const MISSED_RUNS = 3;

interface OrderNumbers {
  /** Cases that wait for a repair or a person, by type. */
  openCases: Record<string, number>;
  oldestPaidWithoutAccessSeconds: number | null;
  paymentToAccessLast24Hours: {
    count: number;
    medianSeconds: number | null;
    slowestSeconds: number | null;
  };
}

@Injectable()
export class MonitoringService {
  private readonly logger = new Logger(MonitoringService.name);
  private readonly startedAt = new Date();

  constructor(
    private readonly database: DataSource,
    private readonly webhookQueue: WebhookQueue,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async comparison(now = new Date()) {
    const lastSuccess = await this.database
      .getRepository(ReconciliationRun)
      .findOne({
        where: { kind: 'SCHEDULED', state: 'COMPLETED' },
        order: { finishedAt: 'DESC' },
      });
    const lastSuccessAt = lastSuccess?.finishedAt ?? null;
    // After a start, comparisons get the full time again. Otherwise every
    // longer stop would end with a false alarm.
    const since = Math.max(
      lastSuccessAt?.getTime() ?? 0,
      this.startedAt.getTime(),
    );
    const limitMs = MISSED_RUNS * this.env.RECONCILE_EVERY_SECONDS * 1000;
    return {
      lastSuccessAt: lastSuccessAt?.toISOString() ?? null,
      isLate: now.getTime() - since > limitMs,
    };
  }

  /** Demo orders are broken on purpose, so they are counted separately. */
  async numbers() {
    const [comparison, real, demo, webhooks, queueSize] = await Promise.all([
      this.comparison(),
      this.orderNumbers(false),
      this.orderNumbers(true),
      this.webhookNumbers(),
      this.queueSize(),
    ]);
    return {
      comparison,
      orders: { real, demo },
      webhooks: { ...webhooks, queueSize },
    };
  }

  private async orderNumbers(isDemo: boolean): Promise<OrderNumbers> {
    const [cases, [waiting], [speed]] = await Promise.all([
      this.database.query<{ code: string; count: number }[]>(
        `SELECT mismatch_code AS code, count(*)::int AS count FROM cases
         WHERE state IN ('OPEN', 'IN_REVIEW')
           AND (demo_session_id IS NOT NULL) = $1
         GROUP BY mismatch_code ORDER BY mismatch_code`,
        [isDemo],
      ),
      // Not the ones a person has already decided about.
      this.database.query<{ seconds: number | null }[]>(
        `SELECT extract(epoch FROM now() - min(p.captured_at))::float8
           AS seconds
         FROM payments p JOIN orders o ON o.id = p.order_id
         WHERE p.state = 'CAPTURED' AND o.state <> 'REFUNDED'
           AND (o.demo_session_id IS NOT NULL) = $1
           AND NOT EXISTS (
             SELECT 1 FROM course_access a WHERE a.order_id = o.id)
           AND NOT EXISTS (
             SELECT 1 FROM cases c
             WHERE c.order_id = o.id AND c.state = 'CLOSED')`,
        [isDemo],
      ),
      // The provider's clock can be a little ahead, so never below zero.
      this.database.query<
        { count: number; median: number | null; slowest: number | null }[]
      >(
        `SELECT count(*)::int AS count,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) AS median,
           max(seconds) AS slowest
         FROM (
           SELECT greatest(0, extract(
             epoch FROM a.granted_at - min(p.captured_at)))::float8 AS seconds
           FROM course_access a
           JOIN orders o ON o.id = a.order_id
           JOIN payments p ON p.order_id = o.id AND p.state = 'CAPTURED'
           WHERE a.granted_at > now() - interval '24 hours'
             AND (o.demo_session_id IS NOT NULL) = $1
           GROUP BY a.id
         ) AS times`,
        [isDemo],
      ),
    ]);
    return {
      openCases: Object.fromEntries(
        cases.map(({ code, count }) => [code, count]),
      ),
      oldestPaidWithoutAccessSeconds: waiting?.seconds ?? null,
      paymentToAccessLast24Hours: {
        count: speed?.count ?? 0,
        medianSeconds: speed?.median ?? null,
        slowestSeconds: speed?.slowest ?? null,
      },
    };
  }

  private async webhookNumbers() {
    const [row] = await this.database.query<
      { waiting: number; failed: number }[]
    >(
      `SELECT count(*) FILTER (WHERE state = 'RECEIVED')::int AS waiting,
         count(*) FILTER (WHERE state = 'FAILED'
           AND received_at > now() - interval '24 hours')::int AS failed
       FROM webhook_events WHERE state IN ('RECEIVED', 'FAILED')`,
    );
    return {
      waiting: row?.waiting ?? 0,
      failedLast24Hours: row?.failed ?? 0,
    };
  }

  /** null means unknown: Redis didn't answer. */
  private async queueSize(): Promise<number | null> {
    try {
      return await this.webhookQueue.size();
    } catch (error) {
      this.logger.warn(`Can't read the queue size: ${String(error)}`);
      return null;
    }
  }
}
