import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { MismatchCode } from '../rules/rules.js';
import type { CaseState } from './case-state.js';

/** One problem with one order or payment. Table `cases`. */
@Entity('cases')
export class MismatchCase {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('text', { name: 'mismatch_code' })
  mismatchCode: MismatchCode;

  @Column('text', { name: 'subject_key' })
  subjectKey: string;

  @Column('uuid', { name: 'order_id', nullable: true })
  orderId: string | null;

  @Column('uuid', { name: 'payment_id', nullable: true })
  paymentId: string | null;

  @Column('text')
  state: CaseState;

  /** What we saw when the problem was last found. */
  @Column('jsonb')
  evidence: object;

  @Column('text', { name: 'review_reason', nullable: true })
  reviewReason: string | null;

  @Column('uuid', { name: 'demo_session_id', nullable: true })
  demoSessionId: string | null;

  @Column('timestamptz', { name: 'first_seen_at', default: () => 'now()' })
  firstSeenAt: Date;

  @Column('timestamptz', { name: 'last_seen_at', default: () => 'now()' })
  lastSeenAt: Date;
}
