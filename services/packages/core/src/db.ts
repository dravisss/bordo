/** Acesso ao PostgreSQL: transações, construtores de SQL e helpers compartilhados. */

import { types } from 'pg';
import { OBSERVED_EVENTS_SQL } from './chronology';
import type { Pool, PoolClient } from 'pg';

import { BordoError } from './errors';
import { decodeCursor, encodeCursor } from './keyset';
import { mapEvent, mapProject, mapTask } from './rows';
import type { EventRow, ProjectRow, TaskRow } from './rows';
import type { Event, EventType, OriginContext, Page, Project, Task } from './types';

// `date` (OID 1082) chega como 'YYYY-MM-DD', sem virar Date no fuso do processo.
types.setTypeParser(1082, (value) => value);

export interface Db {
  readonly pool: Pool;
  withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T>;
}

export function createDb(pool: Pool): Db {
  return {
    pool,
    async withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

/** Acumula parâmetros posicionais: `q.p(valor)` devolve o `$n` correspondente. */
export class Query {
  readonly params: unknown[] = [];
  private readonly conditions: string[] = [];

  p(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }

  where(condition: string): void {
    this.conditions.push(condition);
  }

  whereSql(): string {
    return this.conditions.length > 0 ? `WHERE ${this.conditions.join(' AND ')}` : '';
  }
}

/** `UPDATE ... SET` dinâmico (parâmetros sempre posicionais; colunas vêm só do código). */
export class SetBuilder {
  private readonly sets: string[] = [];
  private readonly params: unknown[] = [];

  get isEmpty(): boolean {
    return this.sets.length === 0;
  }

  set(column: string, value: unknown): void {
    this.params.push(value);
    this.sets.push(`${column} = $${this.params.length}`);
  }

  setRaw(clause: string): void {
    this.sets.push(clause);
  }

  build(table: 'projects' | 'tasks', id: string): { sql: string; params: unknown[] } {
    return {
      sql: `UPDATE ${table} SET ${this.sets.join(', ')} WHERE id = $${this.params.length + 1} RETURNING *`,
      params: [...this.params, id],
    };
  }
}

/** Escapa `%`, `_` e `\` para uso literal em `ILIKE` (o escape padrão do Postgres é `\`). */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function findProject(client: PoolClient, id: string): Promise<Project | null> {
  const { rows } = await client.query<ProjectRow>(`SELECT * FROM projects WHERE id = $1`, [id]);
  return rows[0] ? mapProject(rows[0]) : null;
}

export async function findTask(client: PoolClient, id: string): Promise<Task | null> {
  const { rows } = await client.query<TaskRow>(`SELECT * FROM tasks WHERE id = $1`, [id]);
  return rows[0] ? mapTask(rows[0]) : null;
}

export async function requireProject(client: PoolClient, id: string, code = 'not_found') {
  const project = await findProject(client, id);
  if (!project) throw new BordoError(code, `Project ${id} not found`);
  return project;
}

export interface EventInsert {
  project_id: string | null;
  task_id: string | null;
  type: EventType;
  text: string;
  metadata: Record<string, unknown>;
  ctx: OriginContext;
}

export async function insertEventRow(client: PoolClient, input: EventInsert): Promise<Event> {
  const { rows } = await client.query<EventRow>(
    `INSERT INTO events (project_id, task_id, type, text, origin, agent, host, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [
      input.project_id,
      input.task_id,
      input.type,
      input.text,
      input.ctx.origin ?? null,
      input.ctx.agent ?? null,
      input.ctx.host ?? null,
      input.metadata,
    ],
  );
  return mapEvent(rows[0]!);
}

/** Grava, em ordem, vários eventos que compartilham entidade/texto/origem. */
export async function insertEvents(
  client: PoolClient,
  base: Omit<EventInsert, 'type' | 'metadata'>,
  events: ReadonlyArray<{ type: EventType; metadata: Record<string, unknown> }>,
): Promise<Event[]> {
  const out: Event[] = [];
  for (const ev of events) out.push(await insertEventRow(client, { ...base, ...ev }));
  return out;
}

/**
 * Executa uma listagem paginada por cursor, ordenada por `(tsCol DESC, id DESC)`.
 * Busca `limit + 1` linhas para saber se há próxima página.
 */
export async function runPage<R extends { id: string; _ts: string }, T>(
  pool: Pool,
  table: 'projects' | 'tasks' | 'events',
  tsCol: 'updated_at' | 'created_at' | 'event_time',
  q: Query,
  opts: { limit: number; cursor?: string | null },
  map: (row: R) => T,
): Promise<Page<T>> {
  if (opts.cursor) {
    const c = decodeCursor(opts.cursor);
    q.where(`(${tsCol}, id) < (${q.p(c.ts)}::timestamptz, ${q.p(c.id)}::uuid)`);
  }
  const limitParam = q.p(opts.limit + 1);
  const { rows } = await pool.query<R>(
    `SELECT *, ${tsCol}::text AS _ts FROM ${tsCol === 'event_time' ? OBSERVED_EVENTS_SQL : table} ${q.whereSql()}
     ORDER BY ${tsCol} DESC, id DESC LIMIT ${limitParam}`,
    q.params,
  );
  const hasMore = rows.length > opts.limit;
  const slice = hasMore ? rows.slice(0, opts.limit) : rows;
  const last = slice[slice.length - 1];
  return {
    items: slice.map(map),
    next_cursor: hasMore && last ? encodeCursor(last._ts, last.id) : null,
  };
}
