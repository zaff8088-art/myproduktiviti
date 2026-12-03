import { defineConfig } from 'vitest/config';
export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: 'hono/jsx' } },
  test: { env: { APP_ENV: 'test', DEV_LOGIN: 'true', EMAIL_ADAPTER: 'setempat', AI_ADAPTER: 'ujian', REPORTING_YEAR_MAX: '2024' }, testTimeout: 60000, hookTimeout: 120000, fileParallelism: false },
});
