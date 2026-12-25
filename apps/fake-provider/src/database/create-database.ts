import { Client, escapeIdentifier } from 'pg';
import { loadEnv } from '../env.js';

/**
 * Creates the provider's own database if it is missing. It shares a server
 * with our API, but the API never reads it: a real provider's data would be
 * out of reach too.
 */
const url = new URL(loadEnv().FAKE_PROVIDER_DATABASE_URL);
const name = decodeURIComponent(url.pathname.slice(1));
url.pathname = '/postgres';

const client = new Client({ connectionString: url.toString() });
await client.connect();
try {
  const found = await client.query(
    'SELECT 1 FROM pg_database WHERE datname = $1',
    [name],
  );
  if (found.rowCount === 0) {
    await client.query(`CREATE DATABASE ${escapeIdentifier(name)}`);
    console.log(`Created database ${name}`);
  }
} finally {
  await client.end();
}
