import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ReconciliationCasesRepairs1766730000000 implements MigrationInterface {
  name = 'ReconciliationCasesRepairs1766730000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE reconciliation_runs (
        id              uuid PRIMARY KEY DEFAULT uuidv7(),
        kind            text NOT NULL,
        window_start    timestamptz NOT NULL,
        window_end      timestamptz NOT NULL,
        state           text NOT NULL DEFAULT 'QUEUED',
        records_checked integer NOT NULL DEFAULT 0,
        cases_opened    integer NOT NULL DEFAULT 0,
        error           text,
        demo_session_id uuid,
        created_at      timestamptz NOT NULL DEFAULT now(),
        started_at      timestamptz,
        finished_at     timestamptz,
        CONSTRAINT reconciliation_runs_kind_valid
          CHECK (kind IN ('SCHEDULED', 'MANUAL')),
        CONSTRAINT reconciliation_runs_state_valid
          CHECK (state IN ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED')),
        CONSTRAINT reconciliation_runs_window_valid
          CHECK (window_start < window_end)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX reconciliation_runs_state
        ON reconciliation_runs (state, window_end)
    `);

    await queryRunner.query(`
      CREATE TABLE cases (
        id              uuid PRIMARY KEY DEFAULT uuidv7(),
        mismatch_code   text NOT NULL,
        subject_key     text NOT NULL,
        order_id        uuid REFERENCES orders (id),
        payment_id      uuid REFERENCES payments (id),
        state           text NOT NULL,
        evidence        jsonb NOT NULL,
        review_reason   text,
        demo_session_id uuid,
        first_seen_at   timestamptz NOT NULL DEFAULT now(),
        last_seen_at    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cases_code_valid CHECK (mismatch_code IN (
          'PAID_NO_ACCESS', 'PAID_ORDER_PENDING', 'AMOUNT_MISMATCH',
          'DUPLICATE_PAYMENT', 'UNKNOWN_ORDER', 'ACCESS_NO_PAYMENT')),
        CONSTRAINT cases_state_valid CHECK (state IN (
          'OPEN', 'REPAIRED', 'VERIFIED', 'IN_REVIEW', 'CLOSED')),
        CONSTRAINT cases_review_has_reason
          CHECK (state <> 'IN_REVIEW' OR review_reason IS NOT NULL)
      )
    `);
    // One unfinished case per problem, even if two comparisons run together.
    await queryRunner.query(`
      CREATE UNIQUE INDEX cases_one_unfinished
        ON cases (mismatch_code, subject_key)
        WHERE state IN ('OPEN', 'IN_REVIEW', 'REPAIRED')
    `);
    await queryRunner.query('CREATE INDEX cases_state ON cases (state)');
    await queryRunner.query('CREATE INDEX cases_order ON cases (order_id)');

    await queryRunner.query(`
      CREATE TABLE repairs (
        id           uuid PRIMARY KEY DEFAULT uuidv7(),
        case_id      uuid NOT NULL REFERENCES cases (id),
        repair_key   text NOT NULL,
        before_data  jsonb NOT NULL,
        after_data   jsonb NOT NULL,
        result       text NOT NULL,
        performed_by text NOT NULL,
        created_at   timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT repairs_key_unique UNIQUE (repair_key),
        CONSTRAINT repairs_result_valid
          CHECK (result IN ('APPLIED', 'NOT_NEEDED'))
      )
    `);

    // For the order timeline.
    await queryRunner.query(`
      CREATE INDEX webhook_events_provider_order
        ON webhook_events ((payload -> 'data' ->> 'orderId'))
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX webhook_events_provider_order');
    await queryRunner.query('DROP TABLE repairs');
    await queryRunner.query('DROP TABLE cases');
    await queryRunner.query('DROP TABLE reconciliation_runs');
  }
}
