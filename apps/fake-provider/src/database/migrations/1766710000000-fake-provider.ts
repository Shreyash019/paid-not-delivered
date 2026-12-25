import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FakeProvider1766710000000 implements MigrationInterface {
  name = 'FakeProvider1766710000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // The unique reference makes "create order" safe to retry.
    await queryRunner.query(`
      CREATE TABLE provider_orders (
        id           uuid PRIMARY KEY DEFAULT uuidv7(),
        reference    text NOT NULL,
        amount_minor bigint NOT NULL,
        currency     char(3) NOT NULL,
        created_at   timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT provider_orders_reference_unique UNIQUE (reference),
        CONSTRAINT provider_orders_amount_positive CHECK (amount_minor > 0)
      )
    `);

    // No unique order_id: paying twice for one order must be possible here.
    await queryRunner.query(`
      CREATE TABLE provider_payments (
        id           uuid PRIMARY KEY DEFAULT uuidv7(),
        order_id     uuid NOT NULL REFERENCES provider_orders (id),
        amount_minor bigint NOT NULL,
        currency     char(3) NOT NULL,
        state        text NOT NULL,
        captured_at  timestamptz NOT NULL,
        updated_at   timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT provider_payments_amount_positive CHECK (amount_minor > 0),
        CONSTRAINT provider_payments_state_valid CHECK (state = 'CAPTURED')
      )
    `);
    await queryRunner.query(`
      CREATE INDEX provider_payments_order ON provider_payments (order_id)
    `);
    await queryRunner.query(`
      CREATE INDEX provider_payments_updated ON provider_payments (updated_at)
    `);

    // The body is text, not jsonb: jsonb would change the signed bytes.
    await queryRunner.query(`
      CREATE TABLE webhook_events (
        id         uuid PRIMARY KEY,
        payment_id uuid NOT NULL REFERENCES provider_payments (id),
        type       text NOT NULL,
        body       text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT webhook_events_type_valid
          CHECK (type IN ('payment.authorized', 'payment.captured'))
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE webhook_events');
    await queryRunner.query('DROP TABLE provider_payments');
    await queryRunner.query('DROP TABLE provider_orders');
  }
}
