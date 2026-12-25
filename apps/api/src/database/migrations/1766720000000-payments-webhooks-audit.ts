import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PaymentsWebhooksAudit1766720000000 implements MigrationInterface {
  name = 'PaymentsWebhooksAudit1766720000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // Amounts are what the provider reports, even when they are wrong.
    // order_id is empty when we don't know the order.
    await queryRunner.query(`
      CREATE TABLE payments (
        id                  uuid PRIMARY KEY DEFAULT uuidv7(),
        provider            text NOT NULL,
        provider_payment_id text NOT NULL,
        provider_order_id   text NOT NULL,
        order_id            uuid REFERENCES orders (id),
        amount_minor        bigint NOT NULL,
        currency            char(3) NOT NULL,
        state               text NOT NULL,
        captured_at         timestamptz,
        last_checked_at     timestamptz,
        CONSTRAINT payments_provider_payment_unique
          UNIQUE (provider, provider_payment_id),
        CONSTRAINT payments_amount_positive CHECK (amount_minor > 0),
        CONSTRAINT payments_state_valid
          CHECK (state IN ('AUTHORIZED', 'CAPTURED')),
        CONSTRAINT payments_captured_has_time
          CHECK ((state = 'CAPTURED') = (captured_at IS NOT NULL))
      )
    `);
    await queryRunner.query(
      'CREATE INDEX payments_order ON payments (order_id)',
    );

    await queryRunner.query(`
      CREATE TABLE webhook_events (
        id                uuid PRIMARY KEY DEFAULT uuidv7(),
        provider          text NOT NULL,
        provider_event_id text NOT NULL,
        event_type        text NOT NULL,
        payload           jsonb NOT NULL,
        state             text NOT NULL DEFAULT 'RECEIVED',
        attempt_count     integer NOT NULL DEFAULT 0,
        received_at       timestamptz NOT NULL DEFAULT now(),
        processed_at      timestamptz,
        CONSTRAINT webhook_events_provider_event_unique
          UNIQUE (provider, provider_event_id),
        CONSTRAINT webhook_events_state_valid
          CHECK (state IN ('RECEIVED', 'PROCESSED', 'FAILED'))
      )
    `);
    // For the sweeper: only the few events that still need work.
    await queryRunner.query(`
      CREATE INDEX webhook_events_waiting
        ON webhook_events (received_at) WHERE state = 'RECEIVED'
    `);

    await queryRunner.query(`
      CREATE TABLE audit_events (
        id          uuid PRIMARY KEY DEFAULT uuidv7(),
        entity_type text NOT NULL,
        entity_id   uuid NOT NULL,
        action      text NOT NULL,
        actor       text NOT NULL,
        reason      text NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX audit_events_entity ON audit_events (entity_type, entity_id)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE audit_events');
    await queryRunner.query('DROP TABLE webhook_events');
    await queryRunner.query('DROP TABLE payments');
  }
}
