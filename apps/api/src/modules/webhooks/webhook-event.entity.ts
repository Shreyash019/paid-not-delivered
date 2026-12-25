import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type WebhookState = 'RECEIVED' | 'PROCESSED' | 'FAILED';

@Entity('webhook_events')
export class WebhookEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('text')
  provider: string;

  @Column('text', { name: 'provider_event_id' })
  providerEventId: string;

  @Column('text', { name: 'event_type' })
  eventType: string;

  @Column('jsonb')
  payload: object;

  @Column('text', { default: 'RECEIVED' })
  state: WebhookState;

  @Column('integer', { name: 'attempt_count', default: 0 })
  attemptCount: number;

  @Column('timestamptz', { name: 'received_at', default: () => 'now()' })
  receivedAt: Date;

  @Column('timestamptz', { name: 'processed_at', nullable: true })
  processedAt: Date | null;
}
