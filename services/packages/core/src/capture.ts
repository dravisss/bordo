/** Captura rápida: resolve o projeto e registra tarefa/log/projeto + eventos na mesma transação. */

import type { PoolClient } from 'pg';

import { findProject, insertEventRow } from './db';
import type { Db } from './db';
import { resolveProject } from './domain';
import type { ProjectRef } from './domain';
import { BordoError } from './errors';
import { insertProjectRow } from './projects';
import { insertTaskRow } from './tasks';
import { CAPTURE_KINDS } from './types';
import type {
  CaptureInput,
  CaptureKind,
  CaptureResolution,
  CaptureResult,
  Event,
  EventType,
  OriginContext,
} from './types';

function isCaptureKind(value: string): value is CaptureKind {
  return (CAPTURE_KINDS as readonly string[]).includes(value);
}

/** Projetos elegíveis para resolução em captura (exclui concluídos e arquivados). */
async function projectPool(client: PoolClient): Promise<ProjectRef[]> {
  const { rows } = await client.query<{ id: string; name: string }>(
    `SELECT id, name FROM projects
     WHERE status <> 'completed' AND archived_at IS NULL
     ORDER BY updated_at DESC`,
  );
  return rows;
}

export async function capture(
  db: Db,
  input: CaptureInput,
  ctx: OriginContext = {},
): Promise<CaptureResult> {
  const text = input.text.trim();
  if (!text) throw new BordoError('validation_error', 'Capture text is required');
  const kind = input.kind ?? 'auto';
  if (!isCaptureKind(kind))
    throw new BordoError('validation_error', `Invalid capture kind: ${kind}`);

  return db.withTx(async (client) => {
    const projects = await projectPool(client);
    if (input.project_id != null && !(await findProject(client, input.project_id))) {
      throw new BordoError('project_not_found', `Project ${input.project_id} not found`);
    }

    const decision = resolveProject({
      explicitProjectId: input.project_id ?? null,
      hint: input.project_hint,
      text,
      projects,
    });
    const ambiguous = decision.resolution === 'ambiguous_project';
    const projectId =
      decision.resolution === 'explicit_project' || decision.resolution === 'project_matched'
        ? decision.project_id
        : null;
    const candidates = ambiguous ? decision.candidates : [];
    const status: CaptureResult['status'] = ambiguous ? 'captured_loose' : 'captured';

    const events: Event[] = [];
    const push = async (
      type: EventType,
      project_id: string | null,
      task_id: string | null,
      eventText: string,
      metadata: Record<string, unknown> = {},
    ): Promise<Event> => {
      const ev = await insertEventRow(client, {
        project_id,
        task_id,
        type,
        text: eventText,
        metadata,
        ctx,
      });
      events.push(ev);
      return ev;
    };
    const received = (
      project_id: string | null,
      task_id: string | null,
      resolution: CaptureResolution,
    ) =>
      push('capture.received', project_id, task_id, text, {
        kind,
        resolution,
        project_hint: input.project_hint ?? null,
        explicit_project_id: input.project_id ?? null,
      });

    if (kind === 'project') {
      const project = await insertProjectRow(client, {
        name: text,
        subtitle: null,
        description: input.description ?? null,
        status: 'active',
        category: null,
        tags: [],
      });
      await received(project.id, null, 'project_created');
      await push('project.created', project.id, null, project.name);
      return {
        status: 'captured',
        resolution: 'project_created',
        task: null,
        project,
        candidates,
        events,
      };
    }

    if (kind === 'log') {
      // O log é gravado antes do `capture.received` (a ordem dos ids/eventos é contrato).
      const log = await insertEventRow(client, {
        project_id: projectId,
        task_id: null,
        type: 'log.created',
        text,
        metadata: {},
        ctx,
      });
      const resolution: CaptureResolution =
        decision.resolution === 'no_project' ? 'log_only' : decision.resolution;
      await received(projectId, null, resolution);
      events.push(log);
      return { status, resolution, task: null, project: null, candidates, events };
    }

    // 'task' e 'auto' criam uma tarefa aberta; só o rótulo de resolução muda (auto = fallback).
    const task = await insertTaskRow(client, {
      title: text,
      description: input.description ?? null,
      project_id: projectId,
      status: 'open',
    });
    const resolution: CaptureResolution = kind === 'auto' ? 'auto_fallback' : decision.resolution;
    await received(task.project_id, task.id, resolution);
    await push('task.created', task.project_id, task.id, task.title);
    return { status, resolution, task, project: null, candidates, events };
  });
}
