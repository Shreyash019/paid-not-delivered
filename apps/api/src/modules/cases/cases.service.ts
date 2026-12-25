import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditEvent } from '../audit/audit-event.entity.js';
import { MismatchCase } from './case.entity.js';
import { canChangeCaseState, type CaseState } from './case-state.js';
import { changeCaseState } from './change-case.js';

const LIST_LIMIT = 100;

@Injectable()
export class CasesService {
  constructor(private readonly database: DataSource) {}

  /** The newest cases first. */
  list(state?: CaseState): Promise<MismatchCase[]> {
    return this.database.getRepository(MismatchCase).find({
      where: state === undefined ? {} : { state },
      order: { id: 'DESC' },
      take: LIST_LIMIT,
    });
  }

  async get(id: string) {
    const found = await this.database
      .getRepository(MismatchCase)
      .findOneBy({ id });
    if (!found) {
      throw new NotFoundException('Case not found');
    }
    const audits = await this.database.getRepository(AuditEvent).find({
      where: { entityType: 'case', entityId: id },
      order: { id: 'ASC' },
    });
    const timeline = audits.map(({ action, actor, reason, createdAt }) => ({
      at: createdAt.toISOString(),
      action,
      actor,
      reason,
    }));
    return { found, timeline };
  }

  async close(id: string, actor: string, reason: string): Promise<void> {
    await this.database.transaction(async (manager) => {
      const found = await manager.findOne(MismatchCase, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!found) {
        throw new NotFoundException('Case not found');
      }
      if (!canChangeCaseState(found.state, 'CLOSED')) {
        throw new ConflictException(`The case is ${found.state}`);
      }
      await changeCaseState(manager, found, 'CLOSED', actor, reason);
    });
  }
}
