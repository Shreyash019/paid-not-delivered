import type { DataSourceOptions } from 'typeorm';
import { CourseAccess } from '../modules/access/course-access.entity.js';
import { Course } from '../modules/courses/course.entity.js';
import { Order } from '../modules/orders/order.entity.js';
import { OrdersCoursesAccess1766700000000 } from './migrations/1766700000000-orders-courses-access.js';

/** Shared by the API, the worker, the migration command and the tests. */
export function databaseOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: [Course, Order, CourseAccess],
    // Add each new migration class here, oldest first.
    migrations: [OrdersCoursesAccess1766700000000],
    // The schema changes only through migrations, run by `pnpm db:migrate`.
    synchronize: false,
    migrationsRun: false,
    // PostgreSQL 18 has uuidv7() built in, so no extension is needed.
    installExtensions: false,
    extra: { connectionTimeoutMillis: 3000 },
  };
}
