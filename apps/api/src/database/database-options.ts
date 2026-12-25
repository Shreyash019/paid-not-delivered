import type { DataSourceOptions } from 'typeorm';
import { CourseAccess } from '../modules/access/course-access.entity.js';
import { AuditEvent } from '../modules/audit/audit-event.entity.js';
import { MismatchCase } from '../modules/cases/case.entity.js';
import { Course } from '../modules/courses/course.entity.js';
import { DemoPurchase, DemoSession } from '../modules/demo/demo.entities.js';
import { Order } from '../modules/orders/order.entity.js';
import { Payment } from '../modules/payments/payment.entity.js';
import { ReconciliationRun } from '../modules/reconciliation/run.entity.js';
import { Repair } from '../modules/repair/repair.entity.js';
import { WebhookEvent } from '../modules/webhooks/webhook-event.entity.js';
import { OrdersCoursesAccess1766700000000 } from './migrations/1766700000000-orders-courses-access.js';
import { PaymentsWebhooksAudit1766720000000 } from './migrations/1766720000000-payments-webhooks-audit.js';
import { ReconciliationCasesRepairs1766730000000 } from './migrations/1766730000000-reconciliation-cases-repairs.js';
import { Demo1766740000000 } from './migrations/1766740000000-demo.js';

/** Shared by the API, the worker, the migration command and the tests. */
export function databaseOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: [
      Course,
      Order,
      CourseAccess,
      Payment,
      WebhookEvent,
      AuditEvent,
      ReconciliationRun,
      MismatchCase,
      Repair,
      DemoSession,
      DemoPurchase,
    ],
    // Add each new migration class here, oldest first.
    migrations: [
      OrdersCoursesAccess1766700000000,
      PaymentsWebhooksAudit1766720000000,
      ReconciliationCasesRepairs1766730000000,
      Demo1766740000000,
    ],
    // The schema changes only through migrations, run by `pnpm db:migrate`.
    synchronize: false,
    migrationsRun: false,
    // PostgreSQL 18 has uuidv7() built in, so no extension is needed.
    installExtensions: false,
    extra: { connectionTimeoutMillis: 3000 },
  };
}
