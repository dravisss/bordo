/** Consultas compostas: estado atual (`now`), contexto de projeto e contexto geral. */

import { renderContextText } from './context';
import type { Db } from './db';
import { journalPage } from './events';
import { BordoError } from './errors';
import { getProject, listProjectsPage } from './projects';
import { search } from './search';
import { getTask, listDueTasks, listTasksPage } from './tasks';
import type { ContextResult, Event, NowResult, Project, ProjectContext, Task } from './types';

export async function now(db: Db, opts: { limit?: number } = {}): Promise<NowResult> {
  const [doing, due, recent_open, loose, active_projects, recent_events] = await Promise.all([
    listTasksPage(db, { status: 'doing', limit: 10 }),
    listDueTasks(db, 20),
    listTasksPage(db, { status: 'open', limit: 10 }),
    listTasksPage(db, { unassigned: true, limit: 20 }),
    listProjectsPage(db, { status: 'active', limit: 10 }),
    journalPage(db, { limit: opts.limit ?? 20 }),
  ]);
  return {
    doing: doing.items,
    due,
    recent_open: recent_open.items,
    loose: loose.items,
    active_projects: active_projects.items,
    recent_events: recent_events.items,
  };
}

async function taskCounts(db: Db, projectId: string): Promise<ProjectContext['summary']> {
  const { rows } = await db.pool.query<{ status: string; n: number }>(
    `SELECT status, count(*)::int AS n FROM tasks
     WHERE project_id = $1 AND archived_at IS NULL GROUP BY status`,
    [projectId],
  );
  const counts = { open_tasks: 0, doing_tasks: 0, completed_tasks: 0 };
  for (const r of rows) {
    if (r.status === 'open') counts.open_tasks = r.n;
    else if (r.status === 'doing') counts.doing_tasks = r.n;
    else if (r.status === 'completed') counts.completed_tasks = r.n;
  }
  return counts;
}

export async function getProjectContext(
  db: Db,
  id: string,
  opts: { max_items?: number } = {},
): Promise<ProjectContext> {
  const project = await getProject(db, id);
  if (!project) throw new BordoError('not_found', `Project ${id} not found`);
  const max = opts.max_items ?? 20;
  const [doing, open, recent_events, summary] = await Promise.all([
    listTasksPage(db, { project_id: id, status: 'doing', limit: max }),
    listTasksPage(db, { project_id: id, status: 'open', limit: max }),
    journalPage(db, { project_id: id, limit: max }),
    taskCounts(db, id),
  ]);
  return {
    project,
    doing: doing.items,
    open: open.items,
    recent_events: recent_events.items,
    summary,
  };
}

export async function context(
  db: Db,
  query?: string | null,
  opts: { max_items?: number } = {},
): Promise<ContextResult> {
  const max = opts.max_items ?? 30;
  const trimmed = query?.trim() ?? null;

  let projects: Project[] = [];
  let tasks: Task[] = [];

  if (trimmed) {
    const s = await search(db, trimmed, { types: ['project', 'task'], limit: max });
    const ps = await Promise.all(
      s.results.filter((r) => r.type === 'project').map((r) => getProject(db, r.id)),
    );
    const ts = await Promise.all(
      s.results.filter((r) => r.type === 'task').map((r) => getTask(db, r.id)),
    );
    projects = ps.filter((p): p is Project => p !== null);
    tasks = ts.filter((t): t is Task => t !== null);
  } else {
    projects = (
      await listProjectsPage(db, { status: 'active', limit: Math.max(1, Math.ceil(max / 2)) })
    ).items;
    tasks = (await listTasksPage(db, { limit: max })).items;
  }

  const recent_events: Event[] = (await journalPage(db, { limit: max })).items;
  const text = renderContextText({ query: trimmed, projects, tasks, recent_events });
  return { query: trimmed, projects, tasks, recent_events, text };
}
