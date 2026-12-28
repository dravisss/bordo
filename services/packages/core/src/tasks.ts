/** Tarefas: CRUD, conclusão, arquivamento, remoção e listagem paginada. */

import type { PoolClient } from 'pg';

import {
  Query,
  SetBuilder,
  escapeLike,
  findProject,
  findTask,
  insertEventRow,
  insertEvents,
  runPage,
} from './db';
import type { Db } from './db';
import {
  canTransitionTask,
  isTaskStatus,
  mergeMetadata,
  normalizeMetadata,
  parseDueDate,
} from './domain';
import { BordoError } from './errors';
import { mapTask } from './rows';
import type { TaskRow } from './rows';
import type {
  EventType,
  Metadata,
  OriginContext,
  Page,
  Task,
  TaskFilter,
  TaskInput,
  TaskPatch,
} from './types';

export async function insertTaskRow(
  client: PoolClient,
  input: {
    title: string;
    description: string | null;
    project_id: string | null;
    status: string;
    due_date?: string | null;
    metadata?: Metadata;
  },
): Promise<Task> {
  const { rows } = await client.query<TaskRow>(
    `INSERT INTO tasks (title, description, project_id, status, due_date, metadata, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $4 = 'completed' THEN now() END) RETURNING *`,
    [
      input.title,
      input.description,
      input.project_id,
      input.status,
      input.due_date ?? null,
      input.metadata ?? {},
    ],
  );
  return mapTask(rows[0]!);
}

async function assertProjectExists(client: PoolClient, id: string): Promise<void> {
  if (!(await findProject(client, id)))
    throw new BordoError('not_found', `Project ${id} not found`);
}

export async function createTask(db: Db, input: TaskInput, ctx: OriginContext = {}): Promise<Task> {
  const title = input.title.trim();
  if (!title) throw new BordoError('validation_error', 'Task title is required');
  const status = input.status ?? 'open';
  if (!isTaskStatus(status))
    throw new BordoError('validation_error', `Invalid task status: ${status}`);

  const due_date = parseDueDate(input.due_date) ?? null;
  const metadata = normalizeMetadata(input.metadata);

  return db.withTx(async (client) => {
    if (input.project_id != null) await assertProjectExists(client, input.project_id);
    const task = await insertTaskRow(client, {
      title,
      description: input.description ?? null,
      project_id: input.project_id ?? null,
      status,
      due_date,
      metadata,
    });
    await insertEventRow(client, {
      project_id: task.project_id,
      task_id: task.id,
      type: 'task.created',
      text: task.title,
      metadata: {},
      ctx,
    });
    return task;
  });
}

export async function updateTask(
  db: Db,
  id: string,
  patch: TaskPatch,
  ctx: OriginContext = {},
): Promise<Task> {
  return db.withTx(async (client) => {
    const existing = await findTask(client, id);
    if (!existing) throw new BordoError('not_found', `Task ${id} not found`);

    const set = new SetBuilder();
    const events: Array<{ type: EventType; metadata: Record<string, unknown> }> = [];

    if (patch.title !== undefined) {
      const title = patch.title.trim();
      if (!title) throw new BordoError('validation_error', 'Task title cannot be empty');
      set.set('title', title);
    }
    if (patch.description !== undefined) set.set('description', patch.description);
    if (patch.project_id !== undefined) {
      if (patch.project_id !== null) await assertProjectExists(client, patch.project_id);
      if (patch.project_id !== existing.project_id) {
        set.set('project_id', patch.project_id);
        events.push({
          type: 'task.moved',
          metadata: { from_project_id: existing.project_id, to_project_id: patch.project_id },
        });
      }
    }
    if (patch.status !== undefined) {
      if (!isTaskStatus(patch.status))
        throw new BordoError('validation_error', `Invalid task status: ${patch.status}`);
      if (!canTransitionTask(existing.status, patch.status)) {
        throw new BordoError(
          'invalid_state',
          `Invalid task transition ${existing.status} -> ${patch.status}`,
        );
      }
      set.set('status', patch.status);
    }
    const dueDate = parseDueDate(patch.due_date);
    if (dueDate !== undefined) set.set('due_date', dueDate);
    if (patch.metadata !== undefined) {
      set.set('metadata', mergeMetadata(existing.metadata, patch.metadata));
    }

    const statusChanged = patch.status !== undefined && patch.status !== existing.status;
    if (statusChanged) {
      set.setRaw(patch.status === 'completed' ? 'completed_at = now()' : 'completed_at = NULL');
    }
    const nameOrDescChanged =
      patch.title !== undefined ||
      patch.description !== undefined ||
      dueDate !== undefined ||
      patch.metadata !== undefined;

    // Mudanças de estado e prazo ficam em `metadata` para o Atlas reconstruir o passado (`?at=`).
    const changes: Record<string, unknown> = {};
    if (statusChanged) changes.status = { from: existing.status, to: patch.status };
    if (dueDate !== undefined && dueDate !== existing.due_date) {
      changes.due_date = { from: existing.due_date, to: dueDate };
    }
    if (statusChanged && patch.status === 'completed') {
      events.push({ type: 'task.completed', metadata: { from: existing.status, ...changes } });
    } else if (statusChanged && existing.status === 'completed') {
      events.push({ type: 'task.reopened', metadata: changes });
    } else if (statusChanged || nameOrDescChanged) {
      events.push({ type: 'task.updated', metadata: changes });
    }

    set.setRaw('updated_at = now()');
    const built = set.build('tasks', id);
    const { rows } = await client.query<TaskRow>(built.sql, built.params);
    const task = mapTask(rows[0]!);
    await insertEvents(
      client,
      { project_id: task.project_id, task_id: task.id, text: task.title, ctx },
      events,
    );
    return task;
  });
}

export async function completeTask(db: Db, id: string, ctx: OriginContext = {}): Promise<Task> {
  return db.withTx(async (client) => {
    const existing = await findTask(client, id);
    if (!existing) throw new BordoError('not_found', `Task ${id} not found`);
    if (existing.status === 'completed') return existing; // idempotente

    if (!canTransitionTask(existing.status, 'completed')) {
      throw new BordoError('invalid_state', `Cannot complete task in status ${existing.status}`);
    }

    const { rows } = await client.query<TaskRow>(
      `UPDATE tasks SET status = 'completed', completed_at = now(), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id],
    );
    const task = mapTask(rows[0]!);
    await insertEventRow(client, {
      project_id: task.project_id,
      task_id: task.id,
      type: 'task.completed',
      text: task.title,
      metadata: { from: existing.status, status: { from: existing.status, to: 'completed' } },
      ctx,
    });
    return task;
  });
}

/** Arquiva/desarquiva (idempotente: sem mudança de estado não gera evento). */
export async function setTaskArchived(
  db: Db,
  id: string,
  archived: boolean,
  ctx: OriginContext = {},
): Promise<Task> {
  return db.withTx(async (client) => {
    const existing = await findTask(client, id);
    if (!existing) throw new BordoError('not_found', `Task ${id} not found`);
    if ((existing.archived_at !== null) === archived) return existing;
    const { rows } = await client.query<TaskRow>(
      `UPDATE tasks SET archived_at = ${archived ? 'now()' : 'NULL'}, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id],
    );
    const task = mapTask(rows[0]!);
    await insertEventRow(client, {
      project_id: task.project_id,
      task_id: task.id,
      type: archived ? 'task.archived' : 'task.unarchived',
      text: task.title,
      metadata: {},
      ctx,
    });
    return task;
  });
}

/** Remove a tarefa; o histórico permanece (FK `ON DELETE SET NULL`) e o id fica em `metadata`. */
export async function deleteTask(db: Db, id: string, ctx: OriginContext = {}): Promise<Task> {
  return db.withTx(async (client) => {
    const existing = await findTask(client, id);
    if (!existing) throw new BordoError('not_found', `Task ${id} not found`);
    await insertEventRow(client, {
      project_id: existing.project_id,
      task_id: null,
      type: 'task.deleted',
      text: existing.title,
      metadata: { task_id: id, status: existing.status },
      ctx,
    });
    await client.query(`DELETE FROM relations WHERE source_id = $1 OR target_id = $1`, [id]);
    await client.query(`DELETE FROM tasks WHERE id = $1`, [id]);
    return existing;
  });
}

export async function getTask(db: Db, id: string): Promise<Task | null> {
  const { rows } = await db.pool.query<TaskRow>(`SELECT * FROM tasks WHERE id = $1`, [id]);
  return rows[0] ? mapTask(rows[0]) : null;
}

/** Tarefas pendentes com prazo (arquivadas fora), da data mais antiga para a mais nova. */
export async function listDueTasks(db: Db, limit = 20): Promise<Task[]> {
  const { rows } = await db.pool.query<TaskRow>(
    `SELECT * FROM tasks
     WHERE due_date IS NOT NULL AND status <> 'completed' AND archived_at IS NULL
     ORDER BY due_date ASC, updated_at DESC LIMIT $1`,
    [limit],
  );
  return rows.map(mapTask);
}

export async function listTasksPage(db: Db, filter: TaskFilter = {}): Promise<Page<Task>> {
  const q = new Query();
  if (!filter.include_archived) q.where('archived_at IS NULL');
  if (filter.status) q.where(`status = ${q.p(filter.status)}`);
  if (filter.q) {
    const like = q.p(`%${escapeLike(filter.q)}%`);
    q.where(`(title ILIKE ${like} OR coalesce(description, '') ILIKE ${like})`);
  }
  if (filter.unassigned) {
    q.where('project_id IS NULL');
  } else if (filter.project_id !== undefined) {
    if (filter.project_id === null) q.where('project_id IS NULL');
    else q.where(`project_id = ${q.p(filter.project_id)}`);
  }
  return runPage<TaskRow & { _ts: string }, Task>(
    db.pool,
    'tasks',
    'updated_at',
    q,
    { limit: filter.limit ?? 50, cursor: filter.cursor },
    mapTask,
  );
}
