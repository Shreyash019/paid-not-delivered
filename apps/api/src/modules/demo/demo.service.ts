import { randomUUID } from 'node:crypto';
import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import type { Env } from '../../config/env.js';
import { ENV } from '../../config/settings.module.js';
import { CourseAccess } from '../access/course-access.entity.js';
import { MismatchCase } from '../cases/case.entity.js';
import { Course } from '../courses/course.entity.js';
import { Order } from '../orders/order.entity.js';
import type { TimelineEntry } from '../orders/order-timeline.js';
import { OrdersService } from '../orders/orders.service.js';
import { Payment } from '../payments/payment.entity.js';
import { ReconciliationRun } from '../reconciliation/run.entity.js';
import { RunStarter } from '../reconciliation/run-starter.js';
import { DemoCustomer } from './demo-customer.js';
import {
  DemoPurchase,
  type DemoSession,
  type PaidAmount,
} from './demo.entities.js';
import { DemoSessions, MAX_PURCHASES } from './demo-sessions.js';
import { paymentsFor, type Scenario } from './scenarios.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What a demo visitor can do. Everything below the buttons is the real code:
 * webhooks, rules, repair and fulfilment know nothing about scenarios.
 */
@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);

  constructor(
    private readonly database: DataSource,
    private readonly sessions: DemoSessions,
    private readonly orders: OrdersService,
    private readonly customer: DemoCustomer,
    private readonly runs: RunStarter,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async purchase(session: DemoSession, scenario: Scenario): Promise<string> {
    if (!(await this.sessions.takePurchase(session.id))) {
      throw new HttpException(
        `This demo session has used its ${MAX_PURCHASES} purchases`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const [course] = await this.database
      .getRepository(Course)
      .find({ order: { id: 'ASC' }, take: 1 });
    if (!course) {
      throw new NotFoundException('There is no course to buy');
    }
    // A new made-up customer each time, so nobody "already has access".
    const { order } = await this.orders.create(
      randomUUID(),
      course.id,
      session.id,
    );
    const purchases = this.database.getRepository(DemoPurchase);
    await purchases.insert({ orderId: order.id, scenario });
    if (order.providerOrderId === null) {
      throw new ServiceUnavailableException('The fake provider is unavailable');
    }

    const paid: PaidAmount[] = [];
    try {
      for (const payment of paymentsFor[scenario]) {
        paid.push(await this.customer.pay(order.providerOrderId, payment));
      }
    } catch (error) {
      this.logger.warn(`Demo payment for ${order.id}: ${String(error)}`);
      throw new ServiceUnavailableException('The fake provider is unavailable');
    } finally {
      await purchases.update({ orderId: order.id }, { paid });
    }
    return order.id;
  }

  /** Compares only this visitor's orders. */
  async startCheck(session: DemoSession): Promise<string> {
    const now = new Date();
    const run = await this.runs.start({
      windowStart: new Date(now.getTime() - DAY_MS),
      windowEnd: now,
      demoSessionId: session.id,
    });
    return run.id;
  }

  async state(session: DemoSession) {
    const mine = { demoSessionId: session.id };
    const [orders, cases, lastRun] = await Promise.all([
      this.database
        .getRepository(Order)
        .find({ where: mine, order: { id: 'DESC' } }),
      this.database
        .getRepository(MismatchCase)
        .find({ where: mine, order: { id: 'ASC' } }),
      this.database
        .getRepository(ReconciliationRun)
        .findOne({ where: mine, order: { id: 'DESC' } }),
    ]);
    const orderId = In(orders.map(({ id }) => id));
    const [purchases, payments, access] = await Promise.all([
      this.database.getRepository(DemoPurchase).findBy({ orderId }),
      this.database
        .getRepository(Payment)
        .findBy({ orderId, state: 'CAPTURED' }),
      this.database.getRepository(CourseAccess).findBy({ orderId }),
    ]);

    return {
      waitingSeconds: this.env.DEMO_WAITING_SECONDS,
      purchasesLeft: MAX_PURCHASES - session.purchaseCount,
      lastCheck: lastRun && {
        id: lastRun.id,
        state: lastRun.state,
        casesOpened: lastRun.casesOpened,
        finishedAt: lastRun.finishedAt?.toISOString() ?? null,
      },
      orders: orders.map((order) => {
        const purchase = purchases.find((p) => p.orderId === order.id);
        const given = access.find((a) => a.orderId === order.id);
        return {
          id: order.id,
          scenario: purchase?.scenario ?? 'normal',
          createdAt: order.createdAt.toISOString(),
          state: order.state,
          amountMinor: order.amountMinor,
          currency: order.currency,
          paid: purchase?.paid ?? [],
          paymentsKnown: payments.filter((p) => p.orderId === order.id).length,
          hasAccess: given?.state === 'ACTIVE',
          cases: cases
            .filter((found) => found.orderId === order.id)
            .map((found) => ({
              id: found.id,
              code: found.mismatchCode,
              state: found.state,
              reviewReason: found.reviewReason,
            })),
        };
      }),
    };
  }

  async timeline(
    session: DemoSession,
    orderId: string,
  ): Promise<TimelineEntry[]> {
    const isMine = await this.database
      .getRepository(Order)
      .existsBy({ id: orderId, demoSessionId: session.id });
    if (!isMine) {
      throw new NotFoundException('Order not found');
    }
    return this.orders.timeline(orderId);
  }
}
