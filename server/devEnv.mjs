// The environment `npm run dev` starts with. `.env.local` is usually a `vercel env pull`, which
// carries the deployed database and the markers that make the server think it is deployed. Local
// development must not read or write real users' data by accident, so for such a file those are
// left out and the local file store is used. Variables set in the shell always win.

const DEPLOYMENT_KEY_PATTERN = /^(DATABASE_URL|POSTGRES_|PG[A-Z]|VERCEL)/;

export function buildDevEnv(shellEnv, fileEnv) {
  const env = { ...fileEnv, ...shellEnv };
  const isVercelPull = Boolean(fileEnv.VERCEL || fileEnv.VERCEL_ENV);

  if (!isVercelPull || shellEnv.ATOMFOLIO_DEV_USE_REMOTE_DB === 'true') {
    return { env, remoteDatabaseSkipped: false };
  }

  Object.keys(fileEnv)
    .filter((key) => DEPLOYMENT_KEY_PATTERN.test(key) && !(key in shellEnv))
    .forEach((key) => delete env[key]);

  if (!shellEnv.ATOMFOLIO_STORE_DRIVER && !shellEnv.DATABASE_URL && !shellEnv.POSTGRES_URL) {
    env.ATOMFOLIO_STORE_DRIVER = 'file';
  }

  return { env, remoteDatabaseSkipped: Boolean(fileEnv.DATABASE_URL || fileEnv.POSTGRES_URL) };
}
