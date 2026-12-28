/** Leitura do Atlas: carrega do banco, projeta com `graph.ts` e grava só posições novas. */

import type { Db } from './db';
import { OBSERVED_EVENTS_SQL } from './chronology';
import { BordoError } from './errors';
import { buildGraph } from './graph';
import type { ActivityEvent, Point } from './graph';
import { reconstruct } from './history';
import type { HistEvent } from './history';
import { listConstellationRecords, listRelations } from './relations';
import { mapProject, mapTask } from './rows';
import type { ProjectRow, TaskRow } from './rows';
import type {
  ActivityOptions,
  ActivityResult,
  GraphOptions,
  GraphResult,
  LanesResult,
  Lane,
} from './types';

/** Janela de eventos usada para co-atividade (o resto do histórico não é lido aqui). */
const CO_ACTIVITY_DAYS = 180;
const HISTORY_TYPES = [
  'project.completed',
  'project.updated',
  'project.archived',
  'project.unarchived',
  'classification.updated',
  'task.completed',
  'task.reopened',
  'task.updated',
  'task.moved',
  'task.archived',
  'task.unarchived',
];
const DAY_MS = 86_400_000;

function localDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** `at` válido e no passado; futuro ou ausente = agora (`null`). Data sem hora vale o fim do dia. */
export function parseAt(raw: string | undefined): Date | null {
  if (!raw) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const d = new Date(dateOnly ? `${raw}T23:59:59.999-03:00` : raw);
  if (Number.isNaN(d.getTime())) throw new BordoError('validation_error', `Invalid "at": ${raw}`);
  return d.getTime() >= Date.now() ? null : d;
}

export async function getGraph(db: Db, options: GraphOptions = {}): Promise<GraphResult> {
  const at = parseAt(options.at);
  const now = at ?? new Date();
  const cutoff = new Date(now.getTime() - CO_ACTIVITY_DAYS * DAY_MS);

  const [projects, tasks, last, recent, relations, constellations, pos, hist, observed] =
    await Promise.all([
      db.pool.query<ProjectRow>(
        at ? `SELECT * FROM projects` : `SELECT * FROM projects WHERE archived_at IS NULL`,
      ),
      db.pool.query<TaskRow>(
        at ? `SELECT * FROM tasks` : `SELECT * FROM tasks WHERE archived_at IS NULL`,
      ),
      db.pool.query<{ project_id: string; last: Date | string }>(
        `SELECT project_id, max(event_time) AS last FROM ${OBSERVED_EVENTS_SQL}
       WHERE project_id IS NOT NULL AND event_time <= $1 GROUP BY project_id`,
        [now],
      ),
      db.pool.query<{ project_id: string; agent: string; t: Date | string }>(
        `SELECT project_id, agent, event_time AS t FROM ${OBSERVED_EVENTS_SQL}
       WHERE project_id IS NOT NULL AND agent IS NOT NULL
         AND event_time > $1 AND event_time <= $2
       ORDER BY event_time`,
        [cutoff, now],
      ),
      listRelations(db),
      listConstellationRecords(db),
      db.pool.query<{ project_id: string; x: number; y: number }>(
        `SELECT project_id, x, y FROM atlas_positions`,
      ),
      at
        ? db.pool.query<{
            project_id: string | null;
            task_id: string | null;
            type: string;
            metadata: Record<string, unknown> | null;
            t: Date | string;
          }>(
            `SELECT project_id, task_id, type, metadata, created_at AS t FROM events
           WHERE type = ANY($1) ORDER BY created_at`,
            [HISTORY_TYPES],
          )
        : Promise.resolve(null),
      db.pool.query<{ project_id: string; first: Date | string }>(
        `SELECT project_id, min(event_time) AS first FROM ${OBSERVED_EVENTS_SQL}
       WHERE project_id IS NOT NULL AND type = 'historical.note' GROUP BY project_id`,
      ),
    ]);
  const firstObserved = new Map(
    observed.rows.map((r) => [r.project_id, new Date(r.first).toISOString()]),
  );

  let projectList = projects.rows.map(mapProject);
  let taskList = tasks.rows.map(mapTask);
  let approximate = false;
  if (at && hist) {
    const events: HistEvent[] = hist.rows.map((r) => ({
      project_id: r.project_id,
      task_id: r.task_id,
      type: r.type,
      metadata: r.metadata ?? {},
      t: new Date(r.t).getTime(),
    }));
    const r = reconstruct({ projects: projectList, tasks: taskList, events, at, firstObserved });
    projectList = r.projects;
    taskList = r.tasks;
    approximate = r.approximate;
  }

  const lastActivity = new Map(
    last.rows.map((r) => [r.project_id, r.last instanceof Date ? r.last.toISOString() : r.last]),
  );
  const recentEvents: ActivityEvent[] = recent.rows.map((r) => ({
    project_id: r.project_id,
    agent: r.agent,
    t: new Date(r.t).getTime(),
  }));
  const positions = new Map<string, Point>(pos.rows.map((r) => [r.project_id, { x: r.x, y: r.y }]));
  const asOf = now.getTime();

  const built = buildGraph({
    projects: projectList,
    tasks: taskList,
    // relações são fatos datados: as criadas depois de `at` ainda não existiam. Constelações
    // declaradas são rótulos sobre a estrutura (tags), então valem também para o passado.
    relations: relations.filter((r) => new Date(r.created_at).getTime() <= asOf),
    constellations,
    last_activity: lastActivity,
    recent_events: recentEvents,
    positions,
    now,
    today: at ? localDay(at) : (options.today ?? localDay(now)),
    options,
    history: at ? { at, approximate } : undefined,
  });

  // Estabilização: a primeira posição de cada projeto é gravada e nunca mais recalculada.
  // Em leitura histórica nada é gravado (olhar o passado não pode alterar o mapa).
  if (!at && built.new_positions.length > 0) {
    await db.withTx(async (client) => {
      for (const p of built.new_positions) {
        await client.query(
          `INSERT INTO atlas_positions (project_id, x, y) VALUES ($1, $2, $3)
           ON CONFLICT (project_id) DO NOTHING`,
          [p.id, p.x, p.y],
        );
      }
    });
  }

  const { new_positions: _ignored, ...result } = built;
  void _ignored;
  return {
    ...result,
    nodes: result.nodes.map((n) => ({ ...n, first_observed_at: firstObserved.get(n.id) ?? null })),
  };
}

/** Eventos por semana (histograma da timeline) + eixo de tempo. `mine` destaca uma entidade. */
export async function getActivity(db: Db, opts: ActivityOptions = {}): Promise<ActivityResult> {
  const end = new Date();
  const dom = await db.pool.query<{
    first: Date | string | null;
    registered: Date | string | null;
    observed: Date | string | null;
  }>(
    `SELECT least(
       (SELECT min(event_time) FROM ${OBSERVED_EVENTS_SQL}),
       (SELECT min(created_at) FROM projects)
     ) AS first,
       (SELECT min(created_at) FROM projects) AS registered,
       (SELECT min(event_time) FROM ${OBSERVED_EVENTS_SQL} WHERE type = 'historical.note') AS observed`,
  );
  const first = dom.rows[0]?.first
    ? new Date(dom.rows[0].first)
    : new Date(end.getTime() - 30 * DAY_MS);
  const from = opts.from ? new Date(opts.from) : first;
  const to = opts.to ? new Date(opts.to) : end;
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new BordoError('validation_error', 'Invalid from/to');
  }
  const { rows } = await db.pool.query<{ start: Date | string; count: number; mine: number }>(
    `SELECT date_trunc('week', event_time AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo' AS start, count(*)::int AS count,
            count(*) FILTER (WHERE project_id = $3::uuid OR task_id = $3::uuid)::int AS mine
     FROM ${OBSERVED_EVENTS_SQL} WHERE event_time >= $1 AND event_time <= $2
     GROUP BY 1 ORDER BY 1`,
    [from, to, opts.entity_id ?? null],
  );
  const byWeek = new Map(rows.map((r) => [new Date(r.start).toISOString(), r]));
  // preenche semanas vazias para a timeline ser contínua
  const buckets: ActivityResult['buckets'] = [];
  const startWeek = rows[0] ? new Date(rows[0].start) : from;
  const cursor = new Date(Math.min(startWeek.getTime(), from.getTime()));
  const wk = await db.pool.query<{ s: Date | string }>(
    `SELECT date_trunc('week', $1::timestamptz AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo' AS s`,
    [cursor],
  );
  let c = new Date(wk.rows[0]!.s);
  while (c.getTime() <= to.getTime() && buckets.length < 600) {
    const hit = byWeek.get(c.toISOString());
    buckets.push({ start: c.toISOString(), count: hit?.count ?? 0, mine: hit?.mine ?? 0 });
    c = new Date(c.getTime() + 7 * DAY_MS);
  }
  return {
    domain: { start: first.toISOString(), end: end.toISOString() },
    coverage: {
      observed_from: dom.rows[0]?.observed ? new Date(dom.rows[0].observed).toISOString() : null,
      registered_from: dom.rows[0]?.registered
        ? new Date(dom.rows[0].registered).toISOString()
        : null,
      partial: true,
    },
    bucket: 'week',
    buckets,
  };
}

const MAX_MARKS = 400;

/** Marcas no tempo por projeto (visão Linhas). */
export async function getLanes(
  db: Db,
  opts: { from?: string; to?: string } = {},
): Promise<LanesResult> {
  const to = opts.to ? new Date(opts.to) : new Date();
  const from = opts.from ? new Date(opts.from) : new Date(to.getTime() - 400 * DAY_MS);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new BordoError('validation_error', 'Invalid from/to');
  }
  const { rows } = await db.pool.query<{
    project_id: string;
    type: string;
    t: Date | string;
    created_at: Date | string;
    text: string;
    metadata: Record<string, unknown>;
  }>(
    `SELECT project_id, type, event_time AS t, created_at, text, metadata FROM ${OBSERVED_EVENTS_SQL}
     WHERE project_id IS NOT NULL AND event_time >= $1 AND event_time <= $2
       AND type NOT IN ('project.created', 'task.created', 'capture.received')
     ORDER BY project_id, event_time`,
    [from, to],
  );
  const by = new Map<string, Lane>();
  for (const r of rows) {
    const lane = by.get(r.project_id) ?? { project_id: r.project_id, marks: [] };
    lane.marks.push({
      t: new Date(r.t).toISOString(),
      k:
        r.type === 'historical.note'
          ? 'observed'
          : r.type === 'task.completed' || r.type === 'project.completed'
            ? 'done'
            : 'e',
      recorded_at: new Date(r.created_at).toISOString(),
      text: r.text,
      source: typeof r.metadata.source === 'string' ? r.metadata.source : null,
    });
    by.set(r.project_id, lane);
  }
  const lanes = [...by.values()].map((l) => ({ ...l, marks: l.marks.slice(-MAX_MARKS) }));
  return { from: from.toISOString(), to: to.toISOString(), lanes };
}

/** Esquece todas as posições do mapa; a próxima leitura as recalcula (ilhas novas, sem sobreposição). */
export async function resetPositions(db: Db): Promise<{ deleted: number }> {
  const { rowCount } = await db.pool.query(`DELETE FROM atlas_positions`);
  return { deleted: rowCount ?? 0 };
}
