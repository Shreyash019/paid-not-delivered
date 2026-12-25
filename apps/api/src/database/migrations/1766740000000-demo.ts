import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Demo1766740000000 implements MigrationInterface {
  name = 'Demo1766740000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE demo_sessions (
        id             uuid PRIMARY KEY DEFAULT uuidv7(),
        token_hash     text NOT NULL,
        purchase_count integer NOT NULL DEFAULT 0,
        created_at     timestamptz NOT NULL DEFAULT now(),
        expires_at     timestamptz NOT NULL,
        CONSTRAINT demo_sessions_token_unique UNIQUE (token_hash)
      )
    `);
    // What the visitor did. The page shows it next to what our system knows,
    // because after a lost webhook the two differ.
    await queryRunner.query(`
      CREATE TABLE demo_purchases (
        order_id uuid PRIMARY KEY REFERENCES orders (id),
        scenario text NOT NULL,
        paid     jsonb NOT NULL DEFAULT '[]'
      )
    `);
    for (const table of ['orders', 'reconciliation_runs', 'cases']) {
      await queryRunner.query(`
        ALTER TABLE ${table} ADD CONSTRAINT ${table}_demo_session_fkey
          FOREIGN KEY (demo_session_id) REFERENCES demo_sessions (id)
      `);
      await queryRunner.query(`
        CREATE INDEX ${table}_demo_session ON ${table} (demo_session_id)
          WHERE demo_session_id IS NOT NULL
      `);
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['orders', 'reconciliation_runs', 'cases']) {
      await queryRunner.query(`DROP INDEX ${table}_demo_session`);
      await queryRunner.query(
        `ALTER TABLE ${table} DROP CONSTRAINT ${table}_demo_session_fkey`,
      );
    }
    await queryRunner.query('DROP TABLE demo_purchases');
    await queryRunner.query('DROP TABLE demo_sessions');
  }
}
