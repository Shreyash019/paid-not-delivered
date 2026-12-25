import { type EntityManager, In } from 'typeorm';
import { AuditEvent } from '../audit/audit-event.entity.js';
import type { Mismatch } from '../rules/rules.js';
import type { OrderSnapshot } from '../rules/snapshot.js';
import { MismatchCase } from './case.entity.js';
import { changeCaseState } from './change-case.js';

/**
 * Opens a case for a mismatch, or updates the unfinished one. Returns true if
 * it opened a new case.
 */
export async function recordMismatch(
  manager: EntityManager,
  mismatch: Mismatch,
  snapshot: OrderSnapshot,
  actor: string,
): Promise<boolean> {
  const { code, subjectKey, orderId, paymentId, reviewReason } = mismatch;
  const evidence = toEvidence(snapshot);
  const key = { mismatchCode: code, subjectKey };

  const unfinished = await manager.findOne(MismatchCase, {
    where: { ...key, state: In(['OPEN', 'IN_REVIEW', 'REPAIRED']) },
    lock: { mode: 'pessimistic_write' },
  });
  if (unfinished) {
    await manager.update(
      MismatchCase,
      { id: unfinished.id },
      { evidence, lastSeenAt: new Date() },
    );
    if (unfinished.state === 'REPAIRED') {
      const reason = 'The problem came back after the repair';
      await changeCaseState(manager, unfinished, 'IN_REVIEW', actor, reason);
    }
    return false;
  }

  // A person already looked at exactly this and closed it. Reopen only if
  // something changed since. PostgreSQL compares jsonb by content.
  const seen = await manager
    .createQueryBuilder()
    .update(MismatchCase)
    .set({ lastSeenAt: new Date() })
    .where(key)
    .andWhere(`state = 'CLOSED' AND evidence = :evidence::jsonb`, {
      evidence: JSON.stringify(evidence),
    })
    .execute();
  if (seen.affected) {
    return false;
  }

  const inserted = await manager
    .createQueryBuilder()
    .insert()
    .into(MismatchCase)
    .values({
      ...key,
      orderId,
      paymentId,
      state: reviewReason === null ? 'OPEN' : 'IN_REVIEW',
      evidence,
      reviewReason,
      demoSessionId: snapshot.order?.demoSessionId ?? null,
    })
    .orIgnore() // the unique index decides if two comparisons race
    .returning('id')
    .execute();
  const [row] = inserted.raw as { id: string }[];
  if (!row) {
    return false;
  }
  await manager.insert(AuditEvent, {
    entityType: 'case',
    entityId: row.id,
    action: 'case.opened',
    actor,
    reason: reviewReason ?? `${code}: safe to try an automatic repair`,
  });
  return true;
}

/** Only facts that matter to a person. No "now", or nothing would compare. */
function toEvidence(snapshot: OrderSnapshot): object {
  const { order, payments, otherCoursePayments, access } = snapshot;
  return {
    order: order && {
      id: order.id,
      state: order.state,
      amountMinor: order.amountMinor,
      currency: order.currency,
    },
    payments: payments.map((payment) => ({
      id: payment.id,
      providerPaymentId: payment.providerPaymentId,
      state: payment.state,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      capturedAt: payment.capturedAt?.toISOString() ?? null,
    })),
    access: access && { id: access.id, state: access.state },
    // Left out when empty, so cases closed before this existed stay closed.
    ...(otherCoursePayments.length > 0 && {
      otherCoursePayments: otherCoursePayments.map((payment) => ({
        id: payment.id,
        orderId: payment.orderId,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
      })),
    }),
  };
}
