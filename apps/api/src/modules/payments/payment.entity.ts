import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { minorUnits } from '../../database/minor-units.js';

export type PaymentState = 'AUTHORIZED' | 'CAPTURED';

/** Our copy of what the provider says. It may disagree with the order. */
@Entity('payments')
export class Payment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('text')
  provider: string;

  @Column('text', { name: 'provider_payment_id' })
  providerPaymentId: string;

  @Column('text', { name: 'provider_order_id' })
  providerOrderId: string;

  /** Empty when no order of ours matches. */
  @Column('uuid', { name: 'order_id', nullable: true })
  orderId: string | null;

  @Column('bigint', { name: 'amount_minor', transformer: minorUnits })
  amountMinor: number;

  @Column('char', { length: 3 })
  currency: string;

  @Column('text')
  state: PaymentState;

  @Column('timestamptz', { name: 'captured_at', nullable: true })
  capturedAt: Date | null;

  /** When the provider's API last confirmed this. Webhooks don't set it. */
  @Column('timestamptz', { name: 'last_checked_at', nullable: true })
  lastCheckedAt: Date | null;
}
