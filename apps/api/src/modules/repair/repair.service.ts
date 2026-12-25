import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { Env } from '../../config/env.js';
import { ENV } from '../../config/settings.module.js';
import { MismatchCase } from '../cases/case.entity.js';
import { changeCaseState } from '../cases/change-case.js';
import { fulfil, type RefusalReason } from '../fulfilment/fulfil.js';
import { Order } from '../orders/order.entity.js';
import { waitingSince } from '../rules/waiting-period.js';
import { ProviderClient } from '../payments/provider-client.js';
import {
  type ReportedPayment,
  saveCheckedPayment,
} from '../payments/save-payment.js';
import { type OrderSnapshot, readOrder } from '../rules/snapshot.js';
import { Repair, type RepairData } from './repair.entity.js';

export interface RepairOutcome {
  status: 'REPAIRED' | 'NEEDS_REVIEW' | 'TOO_RECENT';
  reason: RefusalReason | null;
  before: RepairData;
  after: RepairData;
}

const REPAIRABLE = ['PAID_NO_ACCESS', 'PAID_ORDER_PENDING'];

/** Undoes the transaction of a dry run and carries its result out. */
class DryRunRollback extends Error {
  constructor(readonly outcome: RepairOutcome) {
    super('Dry run');
  }
}

@Injectable()
export class RepairService {
  constructor(
    private readonly database: DataSource,
    private readonly provider: ProviderClient,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Repairs one case if every check in section 5 of the plan passes. Safe to
   * repeat. A dry run does exactly the same work and then rolls it back, so it
   * can't promise something the real repair wouldn't do.
   */
  async repair(
    caseId: string,
    actor: string,
    dryRun = false,
  ): Promise<RepairOutcome> {
    const found = await this.database
      .getRepository(MismatchCase)
      .findOneBy({ id: caseId });
    if (!found) {
      throw new NotFoundException('Case not found');
    }
    const { orderId, mismatchCode, demoSessionId } = found;
    if (orderId === null || !REPAIRABLE.includes(mismatchCode)) {
      throw new ConflictException(`${mismatchCode} can't be repaired here`);
    }

    // Ask the provider now, before the transaction: no network call may run
    // while we hold locks. If it fails, this throws and nothing changes.
    const { providerOrderId } = await this.database
      .getRepository(Order)
      .findOneByOrFail({ id: orderId });
    const reported =
      providerOrderId === null
        ? []
        : await this.provider.listOrderPayments(providerOrderId);

    try {
      return await this.database.transaction(async (manager) => {
        const outcome = await this.repairInTransaction(
          manager,
          caseId,
          orderId,
          reported,
          waitingSince(this.env, demoSessionId),
          actor,
        );
        if (dryRun) {
          throw new DryRunRollback(outcome);
        }
        return outcome;
      });
    } catch (error) {
      if (error instanceof DryRunRollback) {
        return error.outcome;
      }
      throw error;
    }
  }

  private async repairInTransaction(
    manager: EntityManager,
    caseId: string,
    orderId: string,
    reported: ReportedPayment[],
    olderThan: Date,
    actor: string,
  ): Promise<RepairOutcome> {
    // Always the order first, then the case. The comparison does the same, so
    // the two can't block each other.
    const before = toData(await readOrder(manager, orderId, olderThan));
    const found = await manager.findOneOrFail(MismatchCase, {
      where: { id: caseId },
      lock: { mode: 'pessimistic_write' },
    });

    if (found.state === 'REPAIRED' || found.state === 'VERIFIED') {
      const done = await manager.findOneByOrFail(Repair, { caseId });
      return {
        status: 'REPAIRED',
        reason: null,
        before: done.beforeData,
        after: done.afterData,
      };
    }
    if (found.state === 'CLOSED') {
      throw new ConflictException('This case is closed');
    }

    const refuse = async (reason: RefusalReason): Promise<RepairOutcome> => {
      if (found.state === 'OPEN') {
        await changeCaseState(manager, found, 'IN_REVIEW', actor, reason);
      }
      return { status: 'NEEDS_REVIEW', reason, before, after: before };
    };

    const payments = [];
    for (const payment of reported) {
      payments.push(await saveCheckedPayment(manager, payment));
    }
    // The provider must know exactly one captured payment. `fulfil` then
    // counts our own records, so an extra payment on either side stops it.
    const [payment, ...others] = payments.filter(
      ({ state }) => state === 'CAPTURED',
    );
    if (!payment) {
      return refuse('PAYMENT_NOT_CAPTURED');
    }
    if (others.length > 0) {
      return refuse('DUPLICATE_PAYMENT');
    }
    if (payment.capturedAt === null || payment.capturedAt > olderThan) {
      return { status: 'TOO_RECENT', reason: null, before, after: before };
    }

    // The same function the webhooks use. It checks the rest.
    const result = await fulfil(manager, payment.id, actor);
    if (result.status === 'REFUSED') {
      return refuse(result.reason);
    }

    const after = toData(await readOrder(manager, orderId, olderThan));
    const applied = result.status === 'FULFILLED';
    await manager.insert(Repair, {
      caseId,
      repairKey: `case:${caseId}`,
      beforeData: before,
      afterData: after,
      result: applied ? 'APPLIED' : 'NOT_NEEDED',
      performedBy: actor,
    });
    await changeCaseState(
      manager,
      found,
      'REPAIRED',
      actor,
      applied ? 'Order marked paid and access given' : 'Already fixed',
    );
    return { status: 'REPAIRED', reason: null, before, after };
  }
}

function toData({ order, access }: OrderSnapshot & { order: Order }) {
  return { orderState: order.state, access: access?.state ?? null };
}
