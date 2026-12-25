import { DataSource } from 'typeorm';
import { loadEnv } from '../env.js';
import { databaseOptions } from './database-options.js';

/** Used only by the TypeORM command line (see `db:migrate`). */
export default new DataSource(
  databaseOptions(loadEnv().FAKE_PROVIDER_DATABASE_URL),
);
