import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** What an order looked like around a repair. */
export interface RepairData {
  orderState: string;
  access: string | null;
}

@Entity('repairs')
export class Repair {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'case_id' })
  caseId: string;

  /** Unique, so one case can be repaired only once. */
  @Column('text', { name: 'repair_key' })
  repairKey: string;

  @Column('jsonb', { name: 'before_data' })
  beforeData: RepairData;

  @Column('jsonb', { name: 'after_data' })
  afterData: RepairData;

  /** NOT_NEEDED: something else, like a late webhook, fixed it first. */
  @Column('text')
  result: 'APPLIED' | 'NOT_NEEDED';

  @Column('text', { name: 'performed_by' })
  performedBy: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
