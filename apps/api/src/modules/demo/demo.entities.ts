import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Scenario } from './scenarios.js';

@Entity('demo_sessions')
export class DemoSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Only the hash, so reading the table doesn't give working tokens. */
  @Column('text', { name: 'token_hash' })
  tokenHash: string;

  @Column('integer', { name: 'purchase_count', default: 0 })
  purchaseCount: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column('timestamptz', { name: 'expires_at' })
  expiresAt: Date;
}

export interface PaidAmount {
  amountMinor: number;
  currency: string;
  at: string;
}

@Entity('demo_purchases')
export class DemoPurchase {
  @PrimaryColumn('uuid', { name: 'order_id' })
  orderId: string;

  @Column('text')
  scenario: Scenario;

  /** What the customer really paid, whether or not our system knows it. */
  @Column('jsonb', { default: [] })
  paid: PaidAmount[];
}
