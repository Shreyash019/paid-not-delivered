import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('reconciliation_runs')
export class ReconciliationRun {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('text')
  kind: 'SCHEDULED' | 'MANUAL';

  @Column('timestamptz', { name: 'window_start' })
  windowStart: Date;

  @Column('timestamptz', { name: 'window_end' })
  windowEnd: Date;

  @Column('text', { default: 'QUEUED' })
  state: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';

  @Column('integer', { name: 'records_checked', default: 0 })
  recordsChecked: number;

  @Column('integer', { name: 'cases_opened', default: 0 })
  casesOpened: number;

  @Column('text', { nullable: true })
  error: string | null;

  @Column('uuid', { name: 'demo_session_id', nullable: true })
  demoSessionId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column('timestamptz', { name: 'started_at', nullable: true })
  startedAt: Date | null;

  @Column('timestamptz', { name: 'finished_at', nullable: true })
  finishedAt: Date | null;
}
