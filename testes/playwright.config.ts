import { defineConfig } from '@playwright/test';
import { CHAVES, PARTE, PORTA } from './apoio.ts';

export default defineConfig({
  testDir: '.',
  testMatch: 'e2e/*.spec.ts',
  outputDir: `test-results/${PARTE}`,
  fullyParallel: true, // permite dividir por teste com --shard
  workers: 1, // o que está no ar é único por servidor
  timeout: 60_000,
  reporter: 'list',
  webServer: {
    command: `npx next dev -p ${PORTA}`,
    cwd: '../web',
    url: `http://localhost:${PORTA}/entrar`,
    env: { ...CHAVES, PASTA_BUILD: `.next-teste-${PARTE}`, UPSTASH_REDIS_REST_URL: '', UPSTASH_REDIS_REST_TOKEN: '', KV_REST_API_URL: '', KV_REST_API_TOKEN: '' },
    timeout: 60_000,
  },
});
