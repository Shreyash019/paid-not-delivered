import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, In, IsNull, Not } from 'typeorm';
import type { Env } from '../../config/env.js';
import { ENV } from '../../config/settings.module.js';
import { MismatchCase } from '../cases/case.entity.js';
import { changeCaseState } from '../cases/change-case.js';
import { recordMismatch } from '../cases/record-mismatch.js';
import { Order } from '../orders/order.entity.js';
import { Payment } from '../payments/payment.entity.js';
import { ProviderClient } from '../payments/provider-client.js';
import {
  type ReportedPayment,
  saveCheckedPayment,
} from '../payments/save-payment.js';
import { RepairService } from '../repair/repair.service.js';
import { findMismatches } from '../rules/rules.js';
import { readOrder } from '../rules/snapshot.js';
import { waitingSince } from '../rules/waiting-period.js';
import { ReconciliationRun } from './run.entity.js';
import { nextWindowStart, WIDE_WINDOW_MS } from './window.js';

/** Any fixed number: it names the "only one comparison at a time" lock. */
const LOCK_KEY = 7_306_001;

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    private readonly database: DataSource,
    private readonly provider: ProviderClient,
    private readonly repairs: RepairService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Called by the timer. Returns null if another worker is comparing now. */
  async runScheduled(now = new Date()): Promise<ReconciliationRun | null> {
    return this.withLock(false, async () => {
      await this.failAbandonedRuns();
      const runs = this.database.getRepository(ReconciliationRun);
      const lastRun = await runs.findOne({
        where: { kind: 'SCHEDULED', state: 'COMPLETED' },
        order: { windowEnd: 'DESC' },
      });
      const lastWide = await runs
        .createQueryBuilder('run')
        .where(`run.kind = 'SCHEDULED' AND run.state = 'COMPLETED'`)
        .andWhere(
          'run.window_end - run.window_start >= make_interval(secs => :wide)',
          { wide: WIDE_WINDOW_MS / 1000 },
        )
        .orderBy('run.window_end', 'DESC')
        .getOne();
      const run = await runs.save(
        runs.create({
          kind: 'SCHEDULED',
          windowStart: nextWindowStart(
            now,
            lastRun?.windowEnd ?? null,
            lastWide?.windowEnd ?? null,
            this.env.RECONCILE_WAITING_SECONDS,
          ),
          windowEnd: now,
        }),
      );
      return this.compare(run);
    });
  }

  /** Called by the queue for a run that an admin asked for. */
  async runQueued(runId: string): Promise<void> {
    await this.withLock(true, async () => {
      await this.failAbandonedRuns();
      const run = await this.database
        .getRepository(ReconciliationRun)
        .findOneByOrFail({ id: runId });
      // The queue may deliver a job twice.
      if (run.state === 'QUEUED') {
        await this.compare(run);
      }
    });
  }

  /**
   * An advisory lock on its own connection. It isn't a transaction, so it may
   * be held during network calls, and PostgreSQL frees it if we crash.
   */
  private async withLock<T>(
    wait: boolean,
    work: () => Promise<T>,
  ): Promise<T | null> {
    const connection = this.database.createQueryRunner();
    try {
      if (wait) {
        await connection.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
      } else {
        const [row] = (await connection.query(
          'SELECT pg_try_advisory_lock($1) AS locked',
          [LOCK_KEY],
        )) as { locked: boolean }[];
        if (!row?.locked) {
          return null;
        }
      }
      try {
        return await work();
      } finally {
        await connection.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
      }
    } finally {
      await connection.release();
    }
  }

  /** We hold the lock, so a run that still says RUNNING was cut off. */
  private async failAbandonedRuns(): Promise<void> {
    await this.database.query(`
      UPDATE reconciliation_runs
      SET state = 'FAILED', finished_at = now(), error = 'Abandoned'
      WHERE state = 'RUNNING'
         OR (state = 'QUEUED' AND created_at < now() - interval '10 minutes')
    `);
  }

  private async compare(run: ReconciliationRun): Promise<ReconciliationRun> {
    const runs = this.database.getRepository(ReconciliationRun);
    const actor = `run:${run.id}`;
    run.state = 'RUNNING';
    run.startedAt = new Date();
    await runs.save(run);
    try {
      const { demoSessionId } = run;
      const olderThan = waitingSince(this.env, demoSessionId);

      // All provider calls come first. If any of them fails, we stop here,
      // before opening a single case: no answer doesn't mean no payment.
      const unpaid = await this.accessWithoutPayment(olderThan, demoSessionId);
      const reported =
        demoSessionId === null
          ? await this.realPayments(run)
          : await this.demoPayments(demoSessionId);
      for (const { providerOrderId } of unpaid) {
        if (providerOrderId !== null) {
          reported.push(
            ...(await this.provider.listOrderPayments(providerOrderId)),
          );
        }
      }

      const orderIds = new Set(unpaid.map(({ orderId }) => orderId));
      const unknownPayments: string[] = [];
      for (const payment of reported) {
        const { id, orderId } = await this.database.transaction((manager) =>
          saveCheckedPayment(manager, payment),
        );
        if (orderId === null) unknownPayments.push(id);
        else orderIds.add(orderId);
      }
      run.recordsChecked = reported.length + unpaid.length;

      // Check earlier repairs before this run makes new ones.
      await this.verifyRepairs(actor, olderThan, demoSessionId);
      for (const orderId of orderIds) {
        run.casesOpened += await this.checkOrder(orderId, olderThan, actor);
      }
      for (const paymentId of unknownPayments) {
        run.casesOpened += await this.checkUnknown(paymentId, olderThan, actor);
      }
      await this.repairOpenCases(actor, demoSessionId);
      run.state = 'COMPLETED';
    } catch (error) {
      run.state = 'FAILED';
      run.error = String(error);
      this.logger.error(`Run ${run.id} failed: ${run.error}`);
    }
    run.finishedAt = new Date();
    return runs.save(run);
  }

  /**
   * Everything in the window except demo orders. Visitors check those
   * themselves, and the timer must not repair them first.
   */
  private async realPayments(
    run: ReconciliationRun,
  ): Promise<ReportedPayment[]> {
    const payments = await this.provider.listPayments(
      run.windowStart,
      run.windowEnd,
    );
    const demoOrders = await this.database.getRepository(Order).find({
      select: { providerOrderId: true },
      where: {
        providerOrderId: In([
          ...new Set(payments.map(({ providerOrderId }) => providerOrderId)),
        ]),
        demoSessionId: Not(IsNull()),
      },
    });
    const isDemo = new Set(demoOrders.map((order) => order.providerOrderId));
    return payments.filter((payment) => !isDemo.has(payment.providerOrderId));
  }

  /** The payments of one visitor's orders. */
  private async demoPayments(
    demoSessionId: string,
  ): Promise<ReportedPayment[]> {
    const orders = await this.database
      .getRepository(Order)
      .findBy({ demoSessionId, providerOrderId: Not(IsNull()) });
    const payments: ReportedPayment[] = [];
    for (const { providerOrderId } of orders) {
      payments.push(
        ...(await this.provider.listOrderPayments(providerOrderId ?? '')),
      );
    }
    return payments;
  }

  /** Purchased access for which we have no captured payment. */
  private accessWithoutPayment(
    olderThan: Date,
    demoSessionId: string | null,
  ): Promise<{ orderId: string; providerOrderId: string | null }[]> {
    return this.database.query(
      `SELECT o.id AS "orderId", o.provider_order_id AS "providerOrderId"
       FROM course_access a
       JOIN orders o ON o.id = a.order_id
       WHERE a.source = 'PURCHASE' AND a.state = 'ACTIVE' AND a.granted_at <= $1
         AND o.demo_session_id IS NOT DISTINCT FROM $2::uuid
         AND NOT EXISTS (
           SELECT 1 FROM payments p
           WHERE p.order_id = o.id AND p.state = 'CAPTURED')`,
      [olderThan, demoSessionId],
    );
  }

  private checkOrder(
    orderId: string,
    olderThan: Date,
    actor: string,
  ): Promise<number> {
    return this.database.transaction(async (manager) => {
      const snapshot = await readOrder(manager, orderId, olderThan);
      let opened = 0;
      for (const mismatch of findMismatches(snapshot)) {
        if (await recordMismatch(manager, mismatch, snapshot, actor)) opened++;
      }
      return opened;
    });
  }

  private checkUnknown(
    paymentId: string,
    olderThan: Date,
    actor: string,
  ): Promise<number> {
    return this.database.transaction(async (manager) => {
      const payment = await manager.findOneByOrFail(Payment, { id: paymentId });
      const snapshot = {
        olderThan,
        order: null,
        payments: [payment],
        otherCoursePayments: [],
        access: null,
      };
      let opened = 0;
      for (const mismatch of findMismatches(snapshot)) {
        if (await recordMismatch(manager, mismatch, snapshot, actor)) opened++;
      }
      return opened;
    });
  }

  /** A repair counts only when a later run sees that the problem is gone. */
  private async verifyRepairs(
    actor: string,
    olderThan: Date,
    demoSessionId: string | null,
  ): Promise<void> {
    const repaired = await this.database.getRepository(MismatchCase).findBy({
      state: 'REPAIRED',
      orderId: Not(IsNull()),
      demoSessionId: demoSessionId ?? IsNull(),
    });
    for (const { id, orderId } of repaired) {
      await this.database.transaction(async (manager) => {
        const snapshot = await readOrder(manager, orderId ?? '', olderThan);
        const found = await manager.findOneOrFail(MismatchCase, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (found.state !== 'REPAIRED') return;
        const isGone = snapshot.order.state === 'PAID' && snapshot.access;
        await changeCaseState(
          manager,
          found,
          isGone ? 'VERIFIED' : 'IN_REVIEW',
          actor,
          isGone
            ? 'The order is paid and has access'
            : 'The problem came back after the repair',
        );
      });
    }
  }

  /**
   * Every OPEN case, not only this run's, so one that failed last time is
   * tried again. One failure doesn't stop the others.
   */
  private async repairOpenCases(
    actor: string,
    demoSessionId: string | null,
  ): Promise<void> {
    const open = await this.database.getRepository(MismatchCase).find({
      where: { state: 'OPEN', demoSessionId: demoSessionId ?? IsNull() },
      order: { firstSeenAt: 'ASC' },
    });
    for (const { id } of open) {
      try {
        await this.repairs.repair(id, actor);
      } catch (error) {
        this.logger.warn(`Case ${id} stays open: ${String(error)}`);
      }
    }
  }
}
