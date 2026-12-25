import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { minorUnits } from '../database/minor-units.js';

@Entity('provider_orders')
export class ProviderOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The shop's own order id. */
  @Column('text')
  reference: string;

  @Column('bigint', { name: 'amount_minor', transformer: minorUnits })
  amountMinor: number;

  @Column('char', { length: 3 })
  currency: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

@Entity('provider_payments')
export class ProviderPayment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ProviderOrder, { nullable: false })
  @JoinColumn({ name: 'order_id' })
  order: ProviderOrder;

  @Column('bigint', { name: 'amount_minor', transformer: minorUnits })
  amountMinor: number;

  @Column('char', { length: 3 })
  currency: string;

  @Column('text')
  state: 'CAPTURED';

  @Column('timestamptz', { name: 'captured_at' })
  capturedAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

export type EventType = 'payment.authorized' | 'payment.captured';

@Entity('webhook_events')
export class WebhookEvent {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid', { name: 'payment_id' })
  paymentId: string;

  @Column('text')
  type: EventType;

  /** The exact text that is signed and sent. */
  @Column('text')
  body: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
