/**
 * Tipos canônicos do Bordo (doc 09 §3).
 * Os campos seguem snake_case exatamente como no contrato — coincidem com as
 * colunas do PostgreSQL, então não há mapeamento de nomes entre camadas.
 */

export const PROJECT_STATUSES = ['active', 'paused', 'completed'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const TASK_STATUSES = ['open', 'doing', 'completed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const CAPTURE_KINDS = ['auto', 'task', 'log', 'project'] as const;
export type CaptureKind = (typeof CAPTURE_KINDS)[number];

export const CAPTURE_RESOLUTIONS = [
  'explicit_project',
  'project_matched',
  'ambiguous_project',
  'auto_fallback',
  'no_project',
  'log_only',
  'project_created',
] as const;
export type CaptureResolution = (typeof CAPTURE_RESOLUTIONS)[number];

export const EVENT_TYPES = [
  'capture.received',
  'project.created',
  'project.updated',
  'project.completed',
  'task.created',
  'task.updated',
  'task.moved',
  'task.completed',
  'task.reopened',
  'log.created',
  'classification.updated',
  'project.archived',
  'project.unarchived',
  'project.deleted',
  'task.archived',
  'task.unarchived',
  'task.deleted',
  'relation.created',
  'relation.updated',
  'relation.deleted',
  'constellation.updated',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const SEARCH_TYPES = ['project', 'task', 'event'] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export interface Project {
  id: string;
  name: string;
  /** Propósito em uma frase (verbo + resultado, sem estado); `description` guarda contexto e situação. */
  subtitle: string | null;
  description: string | null;
  status: ProjectStatus;
  category: string | null;
  tags: string[];
  /** Informações livres (chave → valor), ex.: `client`, `repo`. */
  metadata: Metadata;
  /** Preenchido quando arquivado (some das listagens por padrão). */
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Informações livres de uma entidade; convenções de chaves em `skills/bordo/SKILL.md`. */
export type Metadata = Record<string, unknown>;

export interface Task {
  id: string;
  project_id: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  /** Prazo como data de calendário (`YYYY-MM-DD`, sem fuso). */
  due_date: string | null;
  /** Quando foi concluída; `null` enquanto pendente (reabrir limpa). */
  completed_at: string | null;
  /** Informações livres (chave → valor), ex.: `priority`, `url`, `waiting_on`. */
  metadata: Metadata;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Event {
  id: string;
  project_id: string | null;
  task_id: string | null;
  type: string;
  text: string;
  origin: string | null;
  agent: string | null;
  host: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

/** Identidade de origem (X-Bordo-Origin / X-Bordo-Agent / X-Bordo-Host). */
export interface OriginContext {
  origin?: string | null;
  agent?: string | null;
  host?: string | null;
}

/** Candidato a projeto durante resolução, com score 0..1. */
export interface Candidate {
  id: string;
  name: string;
  score: number;
}

export interface CaptureInput {
  text: string;
  kind?: CaptureKind;
  project_id?: string | null;
  project_hint?: string | null;
  description?: string | null;
}

export interface CaptureResult {
  status: 'captured' | 'captured_loose';
  resolution: CaptureResolution;
  task: Task | null;
  project: Project | null;
  candidates: Candidate[];
  events: Event[];
}

export interface SearchHit {
  type: SearchType;
  id: string;
  title: string;
  snippet: string;
  score: number;
}

export interface SearchResult {
  query: string;
  results: SearchHit[];
}

export interface NowResult {
  doing: Task[];
  /** Tarefas pendentes com prazo, da data mais antiga para a mais nova. */
  due: Task[];
  recent_open: Task[];
  loose: Task[];
  active_projects: Project[];
  recent_events: Event[];
}

export interface ProjectContext {
  project: Project;
  doing: Task[];
  open: Task[];
  recent_events: Event[];
  summary: {
    open_tasks: number;
    doing_tasks: number;
    completed_tasks: number;
  };
}

export interface ContextResult {
  query: string | null;
  projects: Project[];
  tasks: Task[];
  recent_events: Event[];
  text: string;
}

/** Página de uma listagem por cursor; `next_cursor` é `null` na última página. */
export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

export interface ProjectInput {
  name: string;
  subtitle?: string | null;
  description?: string | null;
  status?: ProjectStatus;
  category?: string | null;
  tags?: string[];
  /** Na criação define; na atualização **mescla** (valor `null` remove a chave). */
  metadata?: Metadata;
}
export type ProjectPatch = Partial<ProjectInput>;

export interface ProjectFilter {
  status?: ProjectStatus;
  q?: string;
  category?: string | null;
  tag?: string;
  limit?: number;
  /** Cursor devolvido por uma página anterior (`Page.next_cursor`). */
  cursor?: string | null;
  /** Inclui projetos arquivados (padrão: ocultos). */
  include_archived?: boolean;
}

export interface TaskInput {
  title: string;
  description?: string | null;
  project_id?: string | null;
  status?: TaskStatus;
  /** `YYYY-MM-DD`; `null` na atualização remove o prazo. */
  due_date?: string | null;
  /** Na criação define; na atualização **mescla** (valor `null` remove a chave). */
  metadata?: Metadata;
}
export type TaskPatch = Partial<TaskInput>;

export interface TaskFilter {
  status?: TaskStatus;
  project_id?: string | null;
  unassigned?: boolean;
  q?: string;
  limit?: number;
  cursor?: string | null;
  include_archived?: boolean;
}

export interface EventInput {
  text: string;
  type?: string;
  project_id?: string | null;
  task_id?: string | null;
  metadata?: Record<string, unknown>;
}

export interface JournalOptions {
  /** Datas de observação nas notas retrospectivas; padrão = registro. */
  time_basis?: 'observed' | 'recorded';
  from?: Date | string;
  to?: Date | string;
  project_id?: string | null;
  task_id?: string | null;
  limit?: number;
  cursor?: string | null;
}

// ---------------------------------------------------------------------------
// Atlas (relações, constelações e projeção em grafo). O banco continua sendo a fonte de verdade:
// o grafo é calculado a cada leitura; só relações declaradas/rejeitadas e posições são gravadas.
// ---------------------------------------------------------------------------

export const RELATION_STATES = ['declared', 'rejected'] as const;
export type RelationState = (typeof RELATION_STATES)[number];

export type EntityType = 'project' | 'task';

export interface Relation {
  id: string;
  source_type: EntityType;
  source_id: string;
  target_type: EntityType;
  target_id: string;
  /** Aberto: `originated_from`, `blocks`, `uses`, `inspired_by`... (minúsculas e `_`). */
  relation_type: string;
  state: RelationState;
  origin: 'user' | 'agent' | 'import';
  /** Convenção: `evidence` (string[]) explica por que a relação existe. */
  metadata: Metadata;
  created_at: string;
  updated_at: string;
}

export interface RelationInput {
  source_id: string;
  target_id: string;
  relation_type: string;
  state?: RelationState;
  metadata?: Metadata;
}
export interface RelationPatch {
  state?: RelationState;
  /** Mescla com o existente (valor `null` remove a chave). */
  metadata?: Metadata;
}
export interface RelationFilter {
  /** Relações em que a entidade é origem ou destino. */
  entity_id?: string;
  relation_type?: string;
  state?: RelationState;
}

export interface ConstellationRecord {
  tag: string;
  name: string;
  state: 'declared' | 'rejected';
  created_at: string;
  updated_at: string;
}

export interface ProjectSignals {
  open: number;
  doing: number;
  done: number;
  /** Tarefas pendentes com prazo vencido. */
  late: number;
  /** Dias desde o último evento do projeto. */
  quiet_days: number;
  last_activity: string | null;
  /** Prazo mais próximo entre as tarefas pendentes (`YYYY-MM-DD`). */
  next_due: string | null;
}

/** Ilha principal de um projeto no mapa: a constelação declarada mais específica, senão a categoria. */
export interface GraphGroup {
  /** Tag (constelação), `cat:<categoria>` ou `~outros`. */
  key: string;
  kind: 'constellation' | 'category' | 'other';
  name: string;
  /** Projetos cuja ilha principal é esta (pertencimento a outras constelações aparece em `GraphNode.constellations`). */
  members: string[];
  /** Os até 3 projetos ativos com movimento mais recente (resumo da ilha). */
  top: string[];
  stats: {
    projects: number;
    active: number;
    paused: number;
    doing: number;
    late: number;
    quiet_days: number;
  };
}

export interface GraphNode {
  id: string;
  /** Chave da ilha principal (`GraphGroup.key`); tarefas herdam a do projeto. */
  group: string | null;
  type: EntityType;
  title: string;
  /** Propósito do projeto em uma frase (nulo em tarefas). */
  subtitle: string | null;
  status: string;
  project_id: string | null;
  due_date: string | null;
  /** Tarefa pendente com prazo vencido. */
  late: boolean;
  tags: string[];
  category: string | null;
  /** Tags (constelações) a que o projeto pertence, entre as exibidas em `constellations`. */
  constellations: string[];
  x: number;
  y: number;
  created_at: string;
  updated_at: string;
  signals: ProjectSignals | null;
  /** Primeira observação datada recuperada; created_at continua sendo o cadastro. */
  first_observed_at?: string | null;
}

export interface GraphEdge {
  /** Id da relação, ou `derived:<a>:<b>` para relações derivadas (nunca gravadas). */
  id: string;
  source: string;
  target: string;
  type: string;
  /** `declared`: afirmada por alguém. `derived`: sinal calculado dos dados, não é fato. */
  origin: 'declared' | 'derived';
  weight: number;
  /** Por que o Bordo acredita nesta relação. */
  evidence: string[];
  /** Só em derivadas: `shares_tags`, `same_client`, `co_activity`. */
  kinds: string[];
  relation_id: string | null;
  created_at: string | null;
}

export interface GraphConstellation {
  tag: string;
  name: string;
  /** `declared`: nomeada por alguém. `suggested`: tag com 3+ projetos, ainda sem declaração. */
  state: 'declared' | 'suggested';
  members: string[];
  stats: { projects: number; doing: number; late: number; quiet_days: number };
}

export interface GraphResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
  constellations: GraphConstellation[];
  /** Ilhas do mapa (partição dos projetos); as constelações podem se sobrepor, as ilhas não. */
  groups: GraphGroup[];
  meta: {
    generated_at: string;
    today: string;
    task_scope: 'none' | 'open' | 'all';
    counts: { projects: number; tasks: number; edges: number; constellations: number };
    /** Posições novas gravadas nesta leitura (estabilização do layout). */
    positions_created: number;
    /** Instante reconstruído (`null` = agora). */
    at: string | null;
    /** Há valores estimados porque eventos antigos não guardam de→para. */
    approximate: boolean;
  };
}

export interface GraphOptions {
  /** Quais tarefas entram como nós (padrão: `open` = pendentes e em andamento). */
  tasks?: 'none' | 'open' | 'all';
  /** Restringe ao entorno de uma entidade. */
  root?: string;
  /** Profundidade do entorno de `root` (padrão 2). */
  depth?: number;
  /** Data de referência `YYYY-MM-DD` para prazos (padrão: hoje). Útil em testes. */
  today?: string;
  /** Reconstrói o estado em um instante passado (ISO ou `YYYY-MM-DD`); ausente ou futuro = agora. */
  at?: string;
}

export interface ActivityBucket {
  /** Início da semana (ISO). */
  start: string;
  count: number;
  /** Eventos da entidade pedida em `entity_id` (0 se não houve pedido). */
  mine: number;
}
export interface ActivityResult {
  /** Da primeira observação ou registro disponível até agora. */
  domain: { start: string; end: string };
  bucket: 'week';
  coverage: { observed_from: string | null; registered_from: string | null; partial: boolean };
  buckets: ActivityBucket[];
}
export interface ActivityOptions {
  entity_id?: string;
  from?: string;
  to?: string;
}

export interface Lane {
  project_id: string;
  /** Marcas no tempo: `e` = registro, `done` = conclusão. */
  marks: Array<{
    t: string;
    k: 'e' | 'done' | 'observed';
    recorded_at: string;
    text: string;
    source: string | null;
  }>;
}
export interface LanesResult {
  from: string;
  to: string;
  lanes: Lane[];
}
