import { defineConfig } from 'prisma/config';
import { loadEnvironment, postgresUrl } from './src/config/environment.js';

const env = loadEnvironment();
const testing = env.NODE_ENV === 'test';
const key = testing ? 'TEST_DATABASE_URL' : 'MIGRATION_DATABASE_URL';

const url = env[key] ? new URL(postgresUrl(env[key], key, testing)) : undefined;
url?.searchParams.set('schema', 'hospitalflow_meta');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: url ? { url: url.href } : undefined,
});
