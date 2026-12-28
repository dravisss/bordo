/**
 * Migrator SQL leve (sem dependência externa): lê arquivos .sql de um
 * diretório, aplica em ordem e registra versões em `schema_migrations`.
 */

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { Pool } from 'pg';
import type { Pool as PoolType } from 'pg';

/** Configuração mínima de conexão (espelha as variáveis BORDO_PG_*). */
export interface PgConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

/**
 * Aplica as migrations pendentes do diretório `migrationsDir` (arquivos .sql
 * ordenados lexicograficamente) e retorna a lista de arquivos aplicados agora.
 * Cada migration roda numa transação própria.
 */
export async function migrate(pool: PoolType, migrationsDir: string): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    const appliedRes = await client.query<{ version: string }>(
      'SELECT version FROM schema_migrations',
    );
    const applied = new Set(appliedRes.rows.map((r) => r.version));

    const appliedNow: string[] = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await readFile(path.join(migrationsDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        appliedNow.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} falhou: ${(err as Error).message}`);
      }
    }

    return appliedNow;
  } finally {
    client.release();
  }
}

/**
 * Atalho: cria um pool a partir de `config`, aplica as migrations e encerra o
 * pool. Evita que scripts externos (ex.: db/migrate.ts) precisem importar `pg`.
 */
export async function migrateDatabase(config: PgConfig, migrationsDir: string): Promise<string[]> {
  const pool = new Pool(config);
  try {
    return await migrate(pool, migrationsDir);
  } finally {
    await pool.end();
  }
}
