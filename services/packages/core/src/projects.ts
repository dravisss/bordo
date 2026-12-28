/** Projetos: CRUD, arquivamento, remoção e listagem paginada. */

import type { PoolClient } from 'pg';

import {
  Query,
  SetBuilder,
  escapeLike,
  findProject,
  insertEventRow,
  insertEvents,
  runPage,
} from './db';
import type { Db } from './db';
import {
  canTransitionProject,
  isProjectStatus,
  mergeMetadata,
  normalizeMetadata,
  normalizeSubtitle,
  normalizeTags,
} from './domain';
import { BordoError } from './errors';
import { mapProject } from './rows';
import type { ProjectRow } from './rows';
import type {
  EventType,
  Metadata,
  OriginContext,
  Page,
  Project,
  ProjectFilter,
  ProjectInput,
  ProjectPatch,
} from './types';

export async function createProject(
  db: Db,
  input: ProjectInput,
  ctx: OriginContext = {},
): Promise<Project> {
  const name = input.name.trim();
  if (!name) throw new BordoError('validation_error', 'Project name is required');
  const status = input.status ?? 'active';
  if (!isProjectStatus(status))
    throw new BordoError('validation_error', `Invalid project status: ${status}`);
  const tags = normalizeTags(input.tags ?? []);
  const metadata = normalizeMetadata(input.metadata);

  return db.withTx(async (client) => {
    const project = await insertProjectRow(client, {
      name,
      subtitle: normalizeSubtitle(input.subtitle) ?? null,
      description: input.description ?? null,
      status,
      category: input.category ?? null,
      tags,
      metadata,
    });
    await insertEventRow(client, {
      project_id: project.id,
      task_id: null,
      type: 'project.created',
      text: project.name,
      metadata: {},
      ctx,
    });
    return project;
  });
}

export async function insertProjectRow(
  client: PoolClient,
  input: {
    name: string;
    subtitle?: string | null;
    description: string | null;
    status: string;
    category: string | null;
    tags: string[];
    metadata?: Metadata;
  },
): Promise<Project> {
  const { rows } = await client.query<ProjectRow>(
    `INSERT INTO projects (name, subtitle, description, status, category, tags, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [
      input.name,
      input.subtitle ?? null,
      input.description,
      input.status,
      input.category,
      input.tags,
      input.metadata ?? {},
    ],
  );
  return mapProject(rows[0]!);
}

export async function updateProject(
  db: Db,
  id: string,
  patch: ProjectPatch,
  ctx: OriginContext = {},
): Promise<Project> {
  return db.withTx(async (client) => {
    const existing = await findProject(client, id);
    if (!existing) throw new BordoError('not_found', `Project ${id} not found`);

    const set = new SetBuilder();
    const events: Array<{ type: EventType; metadata: Record<string, unknown> }> = [];

    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (!name) throw new BordoError('validation_error', 'Project name cannot be empty');
      set.set('name', name);
    }
    if (patch.subtitle !== undefined) set.set('subtitle', normalizeSubtitle(patch.subtitle));
    if (patch.description !== undefined) set.set('description', patch.description);
    if (patch.status !== undefined) {
      if (!isProjectStatus(patch.status))
        throw new BordoError('validation_error', `Invalid project status: ${patch.status}`);
      if (!canTransitionProject(existing.status, patch.status)) {
        throw new BordoError(
          'invalid_state',
          `Invalid project transition ${existing.status} -> ${patch.status}`,
        );
      }
      set.set('status', patch.status);
    }
    if (patch.category !== undefined) set.set('category', patch.category);
    const tags = patch.tags !== undefined ? normalizeTags(patch.tags) : undefined;
    if (tags !== undefined) set.set('tags', tags);
    if (patch.metadata !== undefined) {
      set.set('metadata', mergeMetadata(existing.metadata, patch.metadata));
    }

    const statusChanged = patch.status !== undefined && patch.status !== existing.status;
    const nameOrDescChanged =
      patch.name !== undefined ||
      patch.subtitle !== undefined ||
      patch.description !== undefined ||
      patch.metadata !== undefined;
    const classificationChanged = patch.category !== undefined || tags !== undefined;

    if (classificationChanged) {
      events.push({
        type: 'classification.updated',
        metadata: {
          category: patch.category !== undefined ? patch.category : existing.category,
          tags: tags ?? existing.tags,
          // estado anterior: permite ao Atlas reconstruir tags/categoria em datas passadas (`?at=`)
          previous: { category: existing.category, tags: existing.tags },
        },
      });
    }
    const changes: Record<string, unknown> = statusChanged
      ? { status: { from: existing.status, to: patch.status } }
      : {};
    if (statusChanged && patch.status === 'completed') {
      events.push({ type: 'project.completed', metadata: { from: existing.status, ...changes } });
    } else if (statusChanged || nameOrDescChanged) {
      events.push({ type: 'project.updated', metadata: changes });
    }

    set.setRaw('updated_at = now()');
    const built = set.build('projects', id);
    const { rows } = await client.query<ProjectRow>(built.sql, built.params);
    const project = mapProject(rows[0]!);
    await insertEvents(
      client,
      { project_id: project.id, task_id: null, text: project.name, ctx },
      events,
    );
    return project;
  });
}

/** Arquiva/desarquiva (idempotente: sem mudança de estado não gera evento). */
export async function setProjectArchived(
  db: Db,
  id: string,
  archived: boolean,
  ctx: OriginContext = {},
): Promise<Project> {
  return db.withTx(async (client) => {
    const existing = await findProject(client, id);
    if (!existing) throw new BordoError('not_found', `Project ${id} not found`);
    if ((existing.archived_at !== null) === archived) return existing;
    const { rows } = await client.query<ProjectRow>(
      `UPDATE projects SET archived_at = ${archived ? 'now()' : 'NULL'}, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id],
    );
    const project = mapProject(rows[0]!);
    await insertEventRow(client, {
      project_id: project.id,
      task_id: null,
      type: archived ? 'project.archived' : 'project.unarchived',
      text: project.name,
      metadata: {},
      ctx,
    });
    return project;
  });
}

/**
 * Remove o projeto. As tarefas viram "soltas" (FK `ON DELETE SET NULL`) e o histórico de
 * eventos é preservado; o evento `project.deleted` guarda o id/nome removidos.
 */
export async function deleteProject(db: Db, id: string, ctx: OriginContext = {}): Promise<Project> {
  return db.withTx(async (client) => {
    const existing = await findProject(client, id);
    if (!existing) throw new BordoError('not_found', `Project ${id} not found`);
    const { rows } = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM tasks WHERE project_id = $1`,
      [id],
    );
    await insertEventRow(client, {
      project_id: null,
      task_id: null,
      type: 'project.deleted',
      text: existing.name,
      metadata: { project_id: id, tasks_detached: rows[0]?.n ?? 0 },
      ctx,
    });
    await client.query(`DELETE FROM relations WHERE source_id = $1 OR target_id = $1`, [id]);
    await client.query(`DELETE FROM projects WHERE id = $1`, [id]);
    return existing;
  });
}

export async function getProject(db: Db, id: string): Promise<Project | null> {
  const { rows } = await db.pool.query<ProjectRow>(`SELECT * FROM projects WHERE id = $1`, [id]);
  return rows[0] ? mapProject(rows[0]) : null;
}

export async function listProjectsPage(db: Db, filter: ProjectFilter = {}): Promise<Page<Project>> {
  const q = new Query();
  if (!filter.include_archived) q.where('archived_at IS NULL');
  if (filter.status) q.where(`status = ${q.p(filter.status)}`);
  if (filter.q) {
    const like = q.p(`%${escapeLike(filter.q)}%`);
    q.where(`(name ILIKE ${like} OR coalesce(description, '') ILIKE ${like})`);
  }
  if (filter.category != null) q.where(`category = ${q.p(filter.category)}`);
  if (filter.tag != null) {
    const tag = normalizeTags([filter.tag])[0] ?? filter.tag.trim().toLowerCase();
    q.where(`${q.p(tag)} = ANY(tags)`);
  }
  return runPage<ProjectRow & { _ts: string }, Project>(
    db.pool,
    'projects',
    'updated_at',
    q,
    { limit: filter.limit ?? 50, cursor: filter.cursor },
    mapProject,
  );
}
