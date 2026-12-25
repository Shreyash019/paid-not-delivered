import type { MigrationInterface, QueryRunner } from 'typeorm';

export class OrdersCoursesAccess1766700000000 implements MigrationInterface {
  name = 'OrdersCoursesAccess1766700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE courses (
        id          uuid PRIMARY KEY DEFAULT uuidv7(),
        title       text NOT NULL,
        price_minor bigint NOT NULL,
        currency    char(3) NOT NULL,
        CONSTRAINT courses_price_positive CHECK (price_minor > 0),
        CONSTRAINT courses_currency_format CHECK (currency ~ '^[A-Z]{3}$')
      )
    `);

    // demo_session_id gets its foreign key in the demo step.
    await queryRunner.query(`
      CREATE TABLE orders (
        id                uuid PRIMARY KEY DEFAULT uuidv7(),
        customer_id       uuid NOT NULL,
        course_id         uuid NOT NULL REFERENCES courses (id),
        amount_minor      bigint NOT NULL,
        currency          char(3) NOT NULL,
        state             text NOT NULL DEFAULT 'PENDING',
        provider_order_id text,
        demo_session_id   uuid,
        created_at        timestamptz NOT NULL DEFAULT now(),
        updated_at        timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT orders_provider_order_id_unique UNIQUE (provider_order_id),
        CONSTRAINT orders_amount_positive CHECK (amount_minor > 0),
        CONSTRAINT orders_currency_format CHECK (currency ~ '^[A-Z]{3}$'),
        CONSTRAINT orders_state_valid
          CHECK (state IN ('PENDING', 'PAID', 'CANCELLED', 'REFUNDED'))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE course_access (
        id          uuid PRIMARY KEY DEFAULT uuidv7(),
        customer_id uuid NOT NULL,
        course_id   uuid NOT NULL REFERENCES courses (id),
        order_id    uuid REFERENCES orders (id),
        source      text NOT NULL,
        state       text NOT NULL DEFAULT 'ACTIVE',
        granted_at  timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT course_access_source_valid
          CHECK (source IN ('PURCHASE', 'FREE', 'GIFT', 'ADMIN')),
        CONSTRAINT course_access_state_valid
          CHECK (state IN ('ACTIVE', 'REVOKED')),
        CONSTRAINT course_access_order_only_for_purchase
          CHECK ((source = 'PURCHASE') = (order_id IS NOT NULL))
      )
    `);

    // One order can never give purchased access twice, whatever the code does.
    await queryRunner.query(`
      CREATE UNIQUE INDEX course_access_one_purchase_per_order
        ON course_access (order_id) WHERE source = 'PURCHASE'
    `);
    await queryRunner.query(`
      CREATE INDEX course_access_customer_course
        ON course_access (customer_id, course_id)
    `);

    // A fixed id, so the documentation and the demo can refer to it.
    await queryRunner.query(`
      INSERT INTO courses (id, title, price_minor, currency)
      VALUES ('01900000-0000-7000-8000-000000000001',
              'Sample course: SQL basics', 500000, 'INR')
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE course_access');
    await queryRunner.query('DROP TABLE orders');
    await queryRunner.query('DROP TABLE courses');
  }
}
