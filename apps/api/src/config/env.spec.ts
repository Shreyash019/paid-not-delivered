import { loadEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgres://user:secret@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
};

describe('loadEnv', () => {
  it('reads valid settings and uses the default port', () => {
    expect(loadEnv(valid)).toEqual({ ...valid, API_PORT: 3000 });
  });

  it('names the missing setting', () => {
    expect(() => loadEnv({ REDIS_URL: valid.REDIS_URL })).toThrow(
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
