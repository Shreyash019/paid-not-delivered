import type { DataSourceOptions } from 'typeorm';

/** Shared by the API, the worker, the migration command and the tests. */
export function databaseOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: [],
    // Add each new migration class here, oldest first.
    migrations: [],
    // The schema changes only through migrations, run by `pnpm db:migrate`.
    synchronize: false,
    migrationsRun: false,
    extra: { connectionTimeoutMillis: 3000 },
  };
}
