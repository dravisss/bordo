/**
 * Bootstrap da API: carrega config, abre pool, aplica migrations, monta a app e
 * escuta. Porta via `PORT` (default 3300). Migrations rodam automaticamente na
 * subida (idempotente), então os fluxos ficam executáveis só via HTTP.
 */

import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';

import { createCore, migrate } from '@bordo/core';
import { createHermesAdapter } from '@bordo/hermes';

import { buildApp } from './app';
import { API_VERSION, DEFAULT_TOKEN, loadConfig, SERVICE_NAME } from './config';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../../db/migrations/', import.meta.url));

async function main(): Promise<void> {
  const config = loadConfig();

  const pool = new Pool(config.pg);
  const applied = await migrate(pool, MIGRATIONS_DIR);
  const core = createCore(pool);

  const app = buildApp({
    core,
    token: config.token,
    tokens: config.tokens,
    trustProxy: config.trustProxy,
    version: API_VERSION,
    corsOrigins: config.corsOrigins,
    logger: { level: config.logLevel },
    hermes: createHermesAdapter(),
  });

  if (config.token === DEFAULT_TOKEN) {
    app.log.warn(
      `[${SERVICE_NAME}] usando BORDO_TOKEN padrão ("${DEFAULT_TOKEN}") — defina um segredo forte em produção.`,
    );
  }
  if (applied.length > 0) {
    app.log.info(`[${SERVICE_NAME}] migrations aplicadas: ${applied.join(', ')}`);
  }

  const shutdown = (signal: string): void => {
    app.log.info(`[${SERVICE_NAME}] ${signal} recebido — encerrando...`);
    void app
      .close()
      .then(() => pool.end())
      .then(() => process.exit(0));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((err) => {
  console.error(`[${SERVICE_NAME}] falha ao iniciar:`, err);
  process.exit(1);
});
