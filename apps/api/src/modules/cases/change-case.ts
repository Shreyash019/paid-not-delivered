import type { EntityManager } from 'typeorm';
import { AuditEvent } from '../audit/audit-event.entity.js';
import { MismatchCase } from './case.entity.js';
import { canChangeCaseState, type CaseState } from './case-state.js';

/**
 * The only way to change a case's state. It writes the audit record too, so
 * call it in the transaction that holds the lock on the case.
 */
export async function changeCaseState(
  manager: EntityManager,
  found: MismatchCase,
  to: CaseState,
  actor: string,
  reason: string,
): Promise<void> {
  if (!canChangeCaseState(found.state, to)) {
    throw new Error(`A case can't change from ${found.state} to ${to}`);
  }
  await manager.update(
    MismatchCase,
    { id: found.id },
    { state: to, ...(to === 'IN_REVIEW' ? { reviewReason: reason } : {}) },
  );
  await manager.insert(AuditEvent, {
    entityType: 'case',
    entityId: found.id,
    action: `case.${to.toLowerCase()}`,
    actor,
    reason,
  });
}
