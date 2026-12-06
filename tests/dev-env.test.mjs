import assert from 'node:assert/strict';
import test from 'node:test';

import { buildDevEnv } from '../server/devEnv.mjs';

const vercelPull = {
  VERCEL: '1',
  VERCEL_ENV: 'production',
  DATABASE_URL: 'postgres://deployed',
  POSTGRES_URL: 'postgres://deployed',
  PGHOST: 'deployed',
  DART_API_KEY: 'key',
};

test('a pulled deployment environment never points local development at its database', () => {
  const { env, remoteDatabaseSkipped } = buildDevEnv({ PATH: '/bin' }, vercelPull);

  assert.equal(remoteDatabaseSkipped, true);
  assert.deepEqual(env, { PATH: '/bin', DART_API_KEY: 'key', ATOMFOLIO_STORE_DRIVER: 'file' });
});

test('the deployed database can still be chosen on purpose', () => {
  const { env } = buildDevEnv({ ATOMFOLIO_DEV_USE_REMOTE_DB: 'true' }, vercelPull);

  assert.equal(env.DATABASE_URL, 'postgres://deployed');
});

test('a hand-written .env.local and shell variables are used as they are', () => {
  assert.equal(buildDevEnv({}, { DATABASE_URL: 'postgres://mine' }).env.DATABASE_URL, 'postgres://mine');

  const { env } = buildDevEnv({ DATABASE_URL: 'postgres://shell' }, vercelPull);
  assert.equal(env.DATABASE_URL, 'postgres://shell');
  assert.equal(env.ATOMFOLIO_STORE_DRIVER, undefined);
});
