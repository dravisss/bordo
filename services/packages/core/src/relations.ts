/**
 * Relações declaradas entre projetos/tarefas e constelações nomeadas.
 * Só entra aqui o que uma pessoa ou agente afirma (`declared`) ou descarta (`rejected`);
 * relações derivadas são calculadas em `graph.ts` e nunca gravadas.
 */

import type { PoolClient } from 'pg';

import { insertEventRow } from './db';
import type { Db } from './db';
import { mergeMetadata, normalizeRelationType } from './domain';
import { BordoError } from './errors';
import type {
  ConstellationRecord,
  EntityType,
  OriginContext,
  Relation,
  RelationFilter,
  RelationInput,
  RelationPatch,
  RelationState,
} from './types';

interface RelationRow {
  id: string;
  source_type: string;
  source_id: string;
  target_type: string;
  target_id: string;
  relation_type: string;
  state: string;
  origin: string;
  metadata: Record<string, unknown> | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const iso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : v);

export function mapRelation(r: RelationRow): Relation {
  return {
    id: r.id,
    source_type: r.source_type as EntityType,
    source_id: r.source_id,
    target_type: r.target_type as EntityType,
    target_id: r.target_id,
    relation_type: r.relation_type,
    state: r.state as RelationState,
    origin: r.origin as Relation['origin'],
    metadata: r.metadata ?? {},
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
  };
}

interface Entity {
  type: EntityType;
  id: string;
  name: string;
  project_id: string | null;
  task_id: string | null;
}

async function resolveEntity(client: PoolClient, id: string): Promise<Entity | null> {
  const p = await client.query<{ name: string }>(`SELECT name FROM projects WHERE id = $1`, [id]);
  if (p.rows[0])
    return { type: 'project', id, name: p.rows[0].name, project_id: id, task_id: null };
  const t = await client.query<{ title: string; project_id: string | null }>(
    `SELECT title, project_id FROM tasks WHERE id = $1`,
    [id],
  );
  if (t.rows[0]) {
    return {
      type: 'task',
      id,
      name: t.rows[0].title,
      project_id: t.rows[0].project_id,
      task_id: id,
    };
  }
  return null;
}

async function requireEntity(client: PoolClient, id: string, role: string): Promise<Entity> {
  const e = await resolveEntity(client, id);
  if (!e) throw new BordoError('not_found', `${role} ${id} not found (project or task)`);
  return e;
}

const isUuid = (v: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

function originOf(ctx: OriginContext): Relation['origin'] {
  return ctx.agent ? 'agent' : 'user';
}

/**
 * Cria a relação ou, se `(origem, destino, tipo)` já existe, atualiza estado/metadata
 * (idempotente: sem mudança real não gera evento).
 */
export async function createRelation(
  db: Db,
  input: RelationInput,
  ctx: OriginContext = {},
): Promise<Relation> {
  const type = normalizeRelationType(input.relation_type);
  const state = input.state ?? 'declared';
  if (state !== 'declared' && state !== 'rejected') {
    throw new BordoError('validation_error', `Invalid relation state: ${String(state)}`);
  }
  if (input.source_id === input.target_id) {
    throw new BordoError('validation_error', 'A relation needs two different entities');
  }
  if (!isUuid(input.source_id) || !isUuid(input.target_id)) {
    throw new BordoError('validation_error', 'source_id and target_id must be UUIDs');
  }

  return db.withTx(async (client) => {
    const src = await requireEntity(client, input.source_id, 'Source');
    const tgt = await requireEntity(client, input.target_id, 'Target');
    const existing = await client.query<RelationRow>(
      `SELECT * FROM relations WHERE source_id = $1 AND target_id = $2 AND relation_type = $3`,
      [src.id, tgt.id, type],
    );
    const text = `${src.name} ${type} ${tgt.name}`;
    const base = { project_id: src.project_id, task_id: src.task_id, text, ctx };

    if (existing.rows[0]) {
      const cur = mapRelation(existing.rows[0]);
      const metadata =
        input.metadata !== undefined ? mergeMetadata(cur.metadata, input.metadata) : cur.metadata;
      if (cur.state === state && JSON.stringify(metadata) === JSON.stringify(cur.metadata)) {
        return cur;
      }
      const { rows } = await client.query<RelationRow>(
        `UPDATE relations SET state = $2, metadata = $3, updated_at = now() WHERE id = $1 RETURNING *`,
        [cur.id, state, metadata],
      );
      await insertEventRow(client, {
        ...base,
        type: 'relation.updated',
        metadata: {
          relation_id: cur.id,
          relation_type: type,
          state: { from: cur.state, to: state },
        },
      });
      return mapRelation(rows[0]!);
    }

    const { rows } = await client.query<RelationRow>(
      `INSERT INTO relations (source_type, source_id, target_type, target_id, relation_type, state, origin, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [src.type, src.id, tgt.type, tgt.id, type, state, originOf(ctx), input.metadata ?? {}],
    );
    const rel = mapRelation(rows[0]!);
    await insertEventRow(client, {
      ...base,
      type: 'relation.created',
      metadata: {
        relation_id: rel.id,
        source_id: src.id,
        target_id: tgt.id,
        relation_type: type,
        state,
      },
    });
    return rel;
  });
}

export async function getRelation(db: Db, id: string): Promise<Relation | null> {
  if (!isUuid(id)) return null;
  const { rows } = await db.pool.query<RelationRow>(`SELECT * FROM relations WHERE id = $1`, [id]);
  return rows[0] ? mapRelation(rows[0]) : null;
}

export async function updateRelation(
  db: Db,
  id: string,
  patch: RelationPatch,
  ctx: OriginContext = {},
): Promise<Relation> {
  if (patch.state !== undefined && patch.state !== 'declared' && patch.state !== 'rejected') {
    throw new BordoError('validation_error', `Invalid relation state: ${String(patch.state)}`);
  }
  return db.withTx(async (client) => {
    const found = isUuid(id)
      ? await client.query<RelationRow>(`SELECT * FROM relations WHERE id = $1`, [id])
      : { rows: [] as RelationRow[] };
    if (!found.rows[0]) throw new BordoError('not_found', `Relation ${id} not found`);
    const cur = mapRelation(found.rows[0]);
    const state = patch.state ?? cur.state;
    const metadata =
      patch.metadata !== undefined ? mergeMetadata(cur.metadata, patch.metadata) : cur.metadata;
    if (state === cur.state && JSON.stringify(metadata) === JSON.stringify(cur.metadata))
      return cur;
    const src = await resolveEntity(client, cur.source_id);
    const { rows } = await client.query<RelationRow>(
      `UPDATE relations SET state = $2, metadata = $3, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, state, metadata],
    );
    await insertEventRow(client, {
      project_id: src?.project_id ?? null,
      task_id: src?.task_id ?? null,
      type: 'relation.updated',
      text: `${src?.name ?? cur.source_id} ${cur.relation_type}`,
      metadata: {
        relation_id: id,
        relation_type: cur.relation_type,
        state: { from: cur.state, to: state },
      },
      ctx,
    });
    return mapRelation(rows[0]!);
  });
}

export async function deleteRelation(
  db: Db,
  id: string,
  ctx: OriginContext = {},
): Promise<Relation> {
  return db.withTx(async (client) => {
    const found = isUuid(id)
      ? await client.query<RelationRow>(`SELECT * FROM relations WHERE id = $1`, [id])
      : { rows: [] as RelationRow[] };
    if (!found.rows[0]) throw new BordoError('not_found', `Relation ${id} not found`);
    const cur = mapRelation(found.rows[0]);
    const src = await resolveEntity(client, cur.source_id);
    await insertEventRow(client, {
      project_id: src?.project_id ?? null,
      task_id: src?.task_id ?? null,
      type: 'relation.deleted',
      text: `${src?.name ?? cur.source_id} ${cur.relation_type}`,
      metadata: {
        relation_id: id,
        source_id: cur.source_id,
        target_id: cur.target_id,
        relation_type: cur.relation_type,
        state: cur.state,
      },
      ctx,
    });
    await client.query(`DELETE FROM relations WHERE id = $1`, [id]);
    return cur;
  });
}

export async function listRelations(db: Db, filter: RelationFilter = {}): Promise<Relation[]> {
  const params: unknown[] = [];
  const where: string[] = [];
  if (filter.entity_id) {
    params.push(filter.entity_id);
    where.push(`(source_id = $${params.length} OR target_id = $${params.length})`);
  }
  if (filter.relation_type) {
    params.push(normalizeRelationType(filter.relation_type));
    where.push(`relation_type = $${params.length}`);
  }
  if (filter.state) {
    params.push(filter.state);
    where.push(`state = $${params.length}`);
  }
  const { rows } = await db.pool.query<RelationRow>(
    `SELECT * FROM relations ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY created_at DESC, id DESC`,
    params,
  );
  return rows.map(mapRelation);
}

// ---- constelações nomeadas ----

interface ConstellationRow {
  tag: string;
  name: string;
  state: string;
  created_at: Date | string;
  updated_at: Date | string;
}

const mapConstellation = (r: ConstellationRow): ConstellationRecord => ({
  tag: r.tag,
  name: r.name,
  state: r.state as ConstellationRecord['state'],
  created_at: iso(r.created_at),
  updated_at: iso(r.updated_at),
});

export async function listConstellationRecords(db: Db): Promise<ConstellationRecord[]> {
  const { rows } = await db.pool.query<ConstellationRow>(
    `SELECT * FROM constellations ORDER BY tag`,
  );
  return rows.map(mapConstellation);
}

/** Declara (nomeia) ou rejeita uma constelação. A tag é a chave; `name` padrão é a própria tag. */
export async function setConstellation(
  db: Db,
  input: { tag: string; name?: string; state?: 'declared' | 'rejected' },
  ctx: OriginContext = {},
): Promise<ConstellationRecord> {
  const tag = input.tag.trim().toLowerCase();
  if (!tag) throw new BordoError('validation_error', 'Constellation tag is required');
  const state = input.state ?? 'declared';
  if (state !== 'declared' && state !== 'rejected') {
    throw new BordoError('validation_error', `Invalid constellation state: ${String(state)}`);
  }
  const name = (input.name ?? '').trim().replace(/\s+/g, ' ');
  return db.withTx(async (client) => {
    const cur = await client.query<ConstellationRow>(
      `SELECT * FROM constellations WHERE tag = $1`,
      [tag],
    );
    const nextName = name || cur.rows[0]?.name || tag;
    if (cur.rows[0] && cur.rows[0].state === state && cur.rows[0].name === nextName) {
      return mapConstellation(cur.rows[0]);
    }
    const { rows } = await client.query<ConstellationRow>(
      `INSERT INTO constellations (tag, name, state) VALUES ($1, $2, $3)
       ON CONFLICT (tag) DO UPDATE SET name = EXCLUDED.name, state = EXCLUDED.state, updated_at = now()
       RETURNING *`,
      [tag, nextName, state],
    );
    await insertEventRow(client, {
      project_id: null,
      task_id: null,
      type: 'constellation.updated',
      text: nextName,
      metadata: { tag, state, previous_state: cur.rows[0]?.state ?? null },
      ctx,
    });
    return mapConstellation(rows[0]!);
  });
}

/** Remove o registro de uma constelação (a tag volta a ser só sugestão). Idempotente. */
export async function deleteConstellation(
  db: Db,
  tag: string,
  ctx: OriginContext = {},
): Promise<ConstellationRecord | null> {
  const key = tag.trim().toLowerCase();
  return db.withTx(async (client) => {
    const { rows } = await client.query<ConstellationRow>(
      `DELETE FROM constellations WHERE tag = $1 RETURNING *`,
      [key],
    );
    if (!rows[0]) return null;
    await insertEventRow(client, {
      project_id: null,
      task_id: null,
      type: 'constellation.updated',
      text: rows[0].name,
      metadata: { tag: key, state: null, previous_state: rows[0].state },
      ctx,
    });
    return mapConstellation(rows[0]);
  });
}
