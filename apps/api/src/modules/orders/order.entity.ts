import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { minorUnits } from '../../database/minor-units.js';
import type { OrderState } from './order-state.js';

@Entity('orders')
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'customer_id' })
  customerId: string;

  @Column('uuid', { name: 'course_id' })
  courseId: string;

  /** The course price when the order was made. Later price changes don't apply. */
  @Column('bigint', { name: 'amount_minor', transformer: minorUnits })
  amountMinor: number;

  @Column('char', { length: 3 })
  currency: string;

  @Column('text', { default: 'PENDING' })
  state: OrderState;

  /** Empty until the payment provider has accepted the order. */
  @Column('text', { name: 'provider_order_id', nullable: true })
  providerOrderId: string | null;

  @Column('uuid', { name: 'demo_session_id', nullable: true })
  demoSessionId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
