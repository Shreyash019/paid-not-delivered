import { loadEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgres://user:secret@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  PROVIDER_API_URL: 'http://localhost:4000',
  PROVIDER_API_KEY: 'key',
  PROVIDER_WEBHOOK_SECRET: 'webhook-key',
  ADMIN_API_KEY: 'admin-key',
};

describe('loadEnv', () => {
  it('reads valid settings and uses the default port', () => {
    expect(loadEnv(valid)).toEqual({
      ...valid,
      API_PORT: 3000,
      RECONCILE_EVERY_SECONDS: 300,
      RECONCILE_WAITING_SECONDS: 300,
      DEMO_ENABLED: false,
      DEMO_WAITING_SECONDS: 5,
    });
  });

  it('names the missing setting', () => {
    expect(() => loadEnv({ ...valid, DATABASE_URL: undefined })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('does not print the wrong value, because it may hold a password', () => {
    const load = () =>
      loadEnv({ ...valid, DATABASE_URL: 'mysql://user:secret@localhost/db' });
    expect(load).toThrow(/DATABASE_URL/);
    expect(load).not.toThrow(/secret/);
  });
});
