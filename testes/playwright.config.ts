import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { CHAVES, PARTE, PORTA } from './apoio.ts';

// REDIS=1 usa o banco de teste de web/.env.redis-teste, com um prefixo novo a cada execução.
const redis: Record<string, string> = {
  UPSTASH_REDIS_REST_URL: '', UPSTASH_REDIS_REST_TOKEN: '', KV_REST_API_URL: '', KV_REST_API_TOKEN: '',
};
if (process.env.REDIS) {
  const arquivo = '../web/.env.redis-teste';
  if (!existsSync(arquivo)) throw new Error('Falta web/.env.redis-teste');
  for (const [, nome, valor] of readFileSync(arquivo, 'utf8').matchAll(/^(UPSTASH_\w+)=["']?([^"'\s]+)/gm)) redis[nome] = valor;
  if (!redis.UPSTASH_REDIS_REST_URL || !redis.UPSTASH_REDIS_REST_TOKEN) throw new Error('Preencha web/.env.redis-teste');
  redis.REDIS_PREFIXO = `teste-${PARTE}-${Date.now()}:`;
}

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
    // Sem o IP do .env.local: ele muda com a rede e deixaria os links do teste sem resposta.
    env: { ...CHAVES, IP_REDE_LOCAL: '', PASTA_BUILD: `.next-teste-${PARTE}`, ...redis },
    timeout: 60_000,
  },
});
