/** Helper de testes de integração: cria/derruba um banco descartável e aplica as migrations. */

import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';

import { createCore } from './store';
import type { BordoCore } from './store';
import { migrate } from './migrate';

const PG = {
  host: process.env.BORDO_PG_HOST ?? 'localhost',
  port: Number(process.env.BORDO_PG_PORT ?? '5433'),
  user: process.env.BORDO_PG_USER ?? 'bordo',
  password: process.env.BORDO_PG_PASSWORD ?? 'bordo',
  database: process.env.BORDO_PG_DB ?? 'bordo',
};

const MIGRATIONS_DIR = fileURLToPath(new URL('../../../db/migrations/', import.meta.url));

export interface TestDb {
  pool: Pool;
  core: BordoCore;
  teardown(): Promise<void>;
}

export async function setupTestDb(): Promise<TestDb> {
  const dbName = `bordo_test_${process.pid}_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = new Pool(PG);
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const pool = new Pool({ ...PG, database: dbName });
  await migrate(pool, MIGRATIONS_DIR);
  return {
    pool,
    core: createCore(pool),
    async teardown() {
      await pool.end();
      const a = new Pool(PG);
      await a.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await a.end();
    },
  };
}
