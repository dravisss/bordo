/**
 * Aplica as migrations de `db/migrations` contra o Postgres do Compose.
 * Uso: pnpm db:migrate  (ou: tsx db/migrate.ts)
 * Configuração via env (ver .env.example): BORDO_PG_HOST/PORT/USER/PASSWORD/DB.
 */

import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { migrateDatabase } from '../packages/core/src/migrate';

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

const applied = await migrateDatabase(
  {
    host: process.env.BORDO_PG_HOST ?? 'localhost',
    port: Number(process.env.BORDO_PG_PORT ?? '5433'),
    user: process.env.BORDO_PG_USER ?? 'bordo',
    password: process.env.BORDO_PG_PASSWORD ?? 'bordo',
    database: process.env.BORDO_PG_DB ?? 'bordo',
  },
  migrationsDir,
);

if (applied.length > 0) {
  console.log(`[bordo] migrations aplicadas: ${applied.join(', ')}`);
} else {
  console.log('[bordo] nada a aplicar (banco já está em dia).');
}
