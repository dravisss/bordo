/**
 * Schemas JSON das rotas — fonte única para validação (Ajv), serialização e OpenAPI.
 * Os enums vêm das constantes do core e as propriedades das entidades são tipadas com
 * `Record<keyof Entidade, ...>`: se um campo for adicionado/removido em `@bordo/core`,
 * a compilação falha aqui em vez de a documentação divergir em silêncio.
 */

import {
  CAPTURE_KINDS,
  CAPTURE_RESOLUTIONS,
  PROJECT_STATUSES,
  SEARCH_TYPES,
  TASK_STATUSES,
} from '@bordo/core';
import type {
  ActivityResult,
  Candidate,
  ConstellationRecord,
  ContextResult,
  Event,
  GraphConstellation,
  GraphEdge,
  GraphGroup,
  GraphNode,
  GraphResult,
  Lane,
  LanesResult,
  NowResult,
  Project,
  ProjectContext,
  ProjectSignals,
  Relation,
  SearchHit,
  SearchResult,
  Task,
} from '@bordo/core';

export type Schema = Record<string, unknown>;

const str: Schema = { type: 'string' };
const nullableStr: Schema = { type: ['string', 'null'] };
const uuid: Schema = { type: 'string', format: 'uuid' };
const nullableUuid: Schema = { type: ['string', 'null'], format: 'uuid' };
const int: Schema = { type: 'integer' };
const metadata: Schema = { type: 'object', additionalProperties: true };

function object<T>(properties: Record<keyof T & string, Schema>, name: string): Schema {
  return {
    $id: name,
    type: 'object',
    required: Object.keys(properties),
    properties,
  };
}
const arrayOf = (items: Schema): Schema => ({ type: 'array', items });

export const projectSchema = object<Project>(
  {
    id: uuid,
    name: str,
    subtitle: nullableStr,
    description: nullableStr,
    status: { type: 'string', enum: [...PROJECT_STATUSES] },
    category: nullableStr,
    tags: arrayOf(str),
    metadata,
    archived_at: nullableStr,
    created_at: str,
    updated_at: str,
  },
  'Project',
);

export const taskSchema = object<Task>(
  {
    id: uuid,
    project_id: nullableUuid,
    title: str,
    description: nullableStr,
    status: { type: 'string', enum: [...TASK_STATUSES] },
    due_date: nullableStr,
    completed_at: nullableStr,
    metadata,
    archived_at: nullableStr,
    created_at: str,
    updated_at: str,
  },
  'Task',
);

export const eventSchema = object<Event>(
  {
    id: uuid,
    project_id: nullableUuid,
    task_id: nullableUuid,
    type: str,
    text: str,
    origin: nullableStr,
    agent: nullableStr,
    host: nullableStr,
    metadata: { type: 'object', additionalProperties: true },
    created_at: str,
  },
  'Event',
);

const candidateSchema = object<Candidate>(
  { id: uuid, name: str, score: { type: 'number' } },
  'Candidate',
);

const searchHitSchema = object<SearchHit>(
  {
    type: { type: 'string', enum: [...SEARCH_TYPES] },
    id: uuid,
    title: str,
    snippet: str,
    score: { type: 'number' },
  },
  'SearchHit',
);

/** Referência a um schema nomeado (Fastify resolve via `addSchema`, OpenAPI via `$ref`). */
export const ref = (schema: Schema): Schema => ({ $ref: `${String(schema.$id)}#` });

export const namedSchemas: Schema[] = [
  projectSchema,
  taskSchema,
  eventSchema,
  candidateSchema,
  searchHitSchema,
];

export const captureResultSchema: Schema = {
  type: 'object',
  required: ['status', 'resolution', 'task', 'project', 'candidates'],
  properties: {
    status: { type: 'string', enum: ['captured', 'captured_loose'] },
    resolution: { type: 'string', enum: [...CAPTURE_RESOLUTIONS] },
    task: { anyOf: [ref(taskSchema), { type: 'null' }] },
    project: { anyOf: [ref(projectSchema), { type: 'null' }] },
    candidates: arrayOf(ref(candidateSchema)),
  },
};

export const searchResultSchema: Schema = object<SearchResult>(
  { query: str, results: arrayOf(ref(searchHitSchema)) },
  'SearchResult',
);

export const nowSchema: Schema = object<NowResult>(
  {
    doing: arrayOf(ref(taskSchema)),
    due: arrayOf(ref(taskSchema)),
    recent_open: arrayOf(ref(taskSchema)),
    loose: arrayOf(ref(taskSchema)),
    active_projects: arrayOf(ref(projectSchema)),
    recent_events: arrayOf(ref(eventSchema)),
  },
  'Now',
);

export const projectContextSchema: Schema = object<ProjectContext>(
  {
    project: ref(projectSchema),
    doing: arrayOf(ref(taskSchema)),
    open: arrayOf(ref(taskSchema)),
    recent_events: arrayOf(ref(eventSchema)),
    summary: {
      type: 'object',
      required: ['open_tasks', 'doing_tasks', 'completed_tasks'],
      properties: { open_tasks: int, doing_tasks: int, completed_tasks: int },
    },
  },
  'ProjectContext',
);

export const contextSchema: Schema = object<ContextResult>(
  {
    query: nullableStr,
    projects: arrayOf(ref(projectSchema)),
    tasks: arrayOf(ref(taskSchema)),
    recent_events: arrayOf(ref(eventSchema)),
    text: str,
  },
  'Context',
);

const num: Schema = { type: 'number' };

/** Objeto sem `$id` (aninhado em um schema nomeado). */
function inline<T>(properties: Record<keyof T & string, Schema>): Schema {
  return { type: 'object', required: Object.keys(properties), properties };
}

const signalsSchema = inline<ProjectSignals>({
  open: int,
  doing: int,
  done: int,
  late: int,
  quiet_days: int,
  last_activity: nullableStr,
  next_due: nullableStr,
});

const graphNodeSchema = inline<GraphNode>({
  id: uuid,
  group: nullableStr,
  type: { type: 'string', enum: ['project', 'task'] },
  title: str,
  subtitle: nullableStr,
  status: str,
  project_id: nullableUuid,
  due_date: nullableStr,
  late: { type: 'boolean' },
  tags: arrayOf(str),
  category: nullableStr,
  constellations: arrayOf(str),
  x: num,
  y: num,
  created_at: str,
  updated_at: str,
  signals: { anyOf: [signalsSchema, { type: 'null' }] },
  first_observed_at: nullableStr,
});

const graphEdgeSchema = inline<GraphEdge>({
  id: str,
  source: uuid,
  target: uuid,
  type: str,
  origin: { type: 'string', enum: ['declared', 'derived'] },
  weight: num,
  evidence: arrayOf(str),
  kinds: arrayOf(str),
  relation_id: nullableUuid,
  created_at: nullableStr,
});

const graphConstellationSchema = inline<GraphConstellation>({
  tag: str,
  name: str,
  state: { type: 'string', enum: ['declared', 'suggested'] },
  members: arrayOf(uuid),
  stats: inline<GraphConstellation['stats']>({
    projects: int,
    doing: int,
    late: int,
    quiet_days: int,
  }),
});

const graphGroupSchema = inline<GraphGroup>({
  key: str,
  kind: { type: 'string', enum: ['constellation', 'category', 'other'] },
  name: str,
  members: arrayOf(uuid),
  top: arrayOf(uuid),
  stats: inline<GraphGroup['stats']>({
    projects: int,
    active: int,
    paused: int,
    doing: int,
    late: int,
    quiet_days: int,
  }),
});

export const graphSchema: Schema = object<GraphResult>(
  {
    nodes: arrayOf(graphNodeSchema),
    edges: arrayOf(graphEdgeSchema),
    constellations: arrayOf(graphConstellationSchema),
    groups: arrayOf(graphGroupSchema),
    meta: inline<GraphResult['meta']>({
      generated_at: str,
      today: str,
      task_scope: { type: 'string', enum: ['none', 'open', 'all'] },
      counts: inline<GraphResult['meta']['counts']>({
        projects: int,
        tasks: int,
        edges: int,
        constellations: int,
      }),
      positions_created: int,
      at: nullableStr,
      approximate: { type: 'boolean' },
    }),
  },
  'Graph',
);

export const relationSchema = object<Relation>(
  {
    id: uuid,
    source_type: { type: 'string', enum: ['project', 'task'] },
    source_id: uuid,
    target_type: { type: 'string', enum: ['project', 'task'] },
    target_id: uuid,
    relation_type: str,
    state: { type: 'string', enum: ['declared', 'rejected'] },
    origin: { type: 'string', enum: ['user', 'agent', 'import'] },
    metadata,
    created_at: str,
    updated_at: str,
  },
  'Relation',
);

export const constellationSchema = object<ConstellationRecord>(
  {
    tag: str,
    name: str,
    state: { type: 'string', enum: ['declared', 'rejected'] },
    created_at: str,
    updated_at: str,
  },
  'Constellation',
);

export const activitySchema: Schema = object<ActivityResult>(
  {
    domain: inline<ActivityResult['domain']>({ start: str, end: str }),
    bucket: { type: 'string', enum: ['week'] },
    coverage: inline<ActivityResult['coverage']>({
      observed_from: nullableStr,
      registered_from: nullableStr,
      partial: { type: 'boolean' },
    }),
    buckets: arrayOf(
      inline<ActivityResult['buckets'][number]>({ start: str, count: int, mine: int }),
    ),
  },
  'Activity',
);

const laneSchema = inline<Lane>({
  project_id: uuid,
  marks: arrayOf(
    inline<Lane['marks'][number]>({
      t: str,
      k: { type: 'string', enum: ['e', 'done', 'observed'] },
      recorded_at: str,
      text: str,
      source: nullableStr,
    }),
  ),
});
export const lanesSchema: Schema = object<LanesResult>(
  { from: str, to: str, lanes: arrayOf(laneSchema) },
  'Lanes',
);

export const relationCreateBody: Schema = {
  type: 'object',
  required: ['source_id', 'target_id', 'relation_type'],
  properties: {
    source_id: uuid,
    target_id: uuid,
    relation_type: str,
    state: { type: 'string', enum: ['declared', 'rejected'] },
    metadata,
  },
};
export const relationPatchBody: Schema = {
  type: 'object',
  properties: { state: { type: 'string', enum: ['declared', 'rejected'] }, metadata },
};
export const relationsQuery: Schema = {
  type: 'object',
  properties: {
    entity_id: str,
    relation_type: str,
    state: { type: 'string', enum: ['declared', 'rejected'] },
  },
};
export const constellationBody: Schema = {
  type: 'object',
  required: ['tag'],
  properties: { tag: str, name: str, state: { type: 'string', enum: ['declared', 'rejected'] } },
};

export const namedResultSchemas: Schema[] = [
  graphSchema,
  relationSchema,
  constellationSchema,
  activitySchema,
  lanesSchema,
  searchResultSchema,
  nowSchema,
  projectContextSchema,
  contextSchema,
];

// ---- corpos de requisição ----

export const captureBody: Schema = {
  type: 'object',
  required: ['text'],
  properties: {
    text: str,
    kind: { type: 'string', enum: [...CAPTURE_KINDS] },
    project_id: nullableStr,
    project_hint: nullableStr,
    description: nullableStr,
  },
};

const projectFields: Record<string, Schema> = {
  name: str,
  subtitle: nullableStr,
  description: nullableStr,
  status: { type: 'string', enum: [...PROJECT_STATUSES] },
  category: nullableStr,
  tags: arrayOf(str),
  metadata: { ...metadata, description: 'Mescla com o existente; valor `null` remove a chave.' },
};
export const projectCreateBody: Schema = {
  type: 'object',
  required: ['name'],
  properties: projectFields,
};
export const projectPatchBody: Schema = { type: 'object', properties: projectFields };

const taskFields: Record<string, Schema> = {
  title: str,
  description: nullableStr,
  project_id: nullableStr,
  status: { type: 'string', enum: [...TASK_STATUSES] },
  due_date: { ...nullableStr, description: 'Prazo `YYYY-MM-DD`; `null` remove.' },
  metadata: { ...metadata, description: 'Mescla com o existente; valor `null` remove a chave.' },
};
export const taskCreateBody: Schema = {
  type: 'object',
  required: ['title'],
  properties: taskFields,
};
export const taskPatchBody: Schema = { type: 'object', properties: taskFields };

export const eventBody: Schema = {
  type: 'object',
  required: ['text'],
  properties: {
    text: str,
    type: str,
    project_id: nullableStr,
    task_id: nullableStr,
    metadata: { type: 'object' },
  },
};

// ---- querystrings (documentação; a validação tolerante continua em `http.ts`) ----

const q = (description: string, extra: Schema = {}): Schema => ({
  type: 'string',
  description,
  ...extra,
});
const paging = {
  limit: q('Máximo de itens (padrão e teto variam por rota).'),
  cursor: q('Cursor da página anterior (header `X-Next-Cursor`).'),
};

export const projectsQuery: Schema = {
  type: 'object',
  properties: {
    status: q('Filtra por status.', { enum: [...PROJECT_STATUSES] }),
    q: q('Texto contido em nome/descrição.'),
    category: q('Categoria exata.'),
    tag: q('Tag (normalizada em minúsculas).'),
    include_archived: q('`true` inclui arquivados.'),
    ...paging,
  },
};

export const tasksQuery: Schema = {
  type: 'object',
  properties: {
    status: q('Filtra por status.', { enum: [...TASK_STATUSES] }),
    project_id: q('Tarefas de um projeto.'),
    unassigned: q('`true` lista só tarefas soltas.'),
    q: q('Texto contido em título/descrição.'),
    include_archived: q('`true` inclui arquivadas.'),
    ...paging,
  },
};

export const journalQuery: Schema = {
  type: 'object',
  properties: {
    time_basis: { type: 'string', enum: ['recorded', 'observed'] },
    from: q('ISO 8601 (inclusive).'),
    to: q('ISO 8601 (inclusive).'),
    project_id: q('Eventos de um projeto.'),
    task_id: q('Eventos de uma tarefa.'),
    ...paging,
  },
};

export const searchQuery: Schema = {
  type: 'object',
  properties: {
    q: q('Consulta.'),
    types: q('Lista separada por vírgula: project,task,event.'),
    limit: paging.limit,
    include_archived: q('`true` inclui arquivados.'),
  },
};

export const idParams: Schema = {
  type: 'object',
  properties: { id: uuid },
};
