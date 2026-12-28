import type {
  ActivityResult,
  CaptureInput,
  ConstellationRecord,
  CaptureResult,
  ContextResult,
  Event,
  GraphConstellation,
  GraphEdge,
  GraphNode,
  GraphOptions,
  GraphResult,
  LanesResult,
  Metadata,
  NowResult,
  OriginContext,
  Page,
  Project,
  ProjectContext,
  ProjectSignals,
  Relation,
  RelationInput,
  RelationPatch,
  SearchHit,
  SearchResult,
  Task,
  TaskStatus,
} from '@bordo/core';

export type {
  ActivityResult,
  CaptureInput,
  ConstellationRecord,
  CaptureResult,
  ContextResult,
  Event,
  GraphConstellation,
  GraphEdge,
  GraphNode,
  GraphOptions,
  GraphResult,
  LanesResult,
  Metadata,
  NowResult,
  OriginContext,
  Page,
  Project,
  ProjectContext,
  ProjectSignals,
  Relation,
  RelationInput,
  RelationPatch,
  SearchHit,
  SearchResult,
  Task,
  TaskStatus,
};

// Extensão `.js` explícita: o `dist` do client é carregado direto pelo Node (CLI/MCP), sem bundler.
export * from './range.js';

/** Endereço padrão da API em desenvolvimento (`pnpm dev`); o Compose publica em `:8080`. */
export const DEFAULT_BASE_URL = 'http://127.0.0.1:3300';

export interface ClientOptions {
  /**
   * URL da API (sem `/api/v1`). Use `''` junto com `allowRelativeBase` para chamar a mesma
   * origem (SPA atrás de proxy).
   */
  baseUrl: string;
  /**
   * Token Bearer. Pode ser uma função (lida a cada requisição, para tokens que mudam em
   * runtime); string vazia/retorno vazio não envia `Authorization` (útil com cookie de sessão).
   */
  token: string | (() => string);
  origin?: string | null;
  agent?: string | null;
  host?: string | null;
  fetch?: typeof globalThis.fetch;
  /** Permite `baseUrl` vazio (mesma origem). */
  allowRelativeBase?: boolean;
  /** Envia `X-Requested-With: bordo` (exigido pela API em mutações autenticadas por cookie). */
  csrf?: boolean;
}

export interface ProjectCreateInput {
  name: string;
  /** Propósito em uma frase; contexto e situação vão em `description`. */
  subtitle?: string | null;
  description?: string | null;
  status?: Project['status'];
  category?: string | null;
  tags?: string[];
  /** Na atualização mescla com o existente; valor `null` remove a chave. */
  metadata?: Metadata;
}
export type ProjectUpdateInput = Partial<ProjectCreateInput>;
export interface TaskCreateInput {
  title: string;
  description?: string | null;
  project_id?: string | null;
  status?: Task['status'];
  /** `YYYY-MM-DD`; `null` na atualização remove o prazo. */
  due_date?: string | null;
  /** Na atualização mescla com o existente; valor `null` remove a chave. */
  metadata?: Metadata;
}
export interface ListOptions {
  status?: string;
  q?: string;
  project_id?: string;
  unassigned?: boolean;
  limit?: number;
  /** Cursor da página anterior (`Page.next_cursor`). */
  cursor?: string;
  include_archived?: boolean;
}
export interface JournalOptions {
  /** Datas de observação nas notas retrospectivas; padrão = registro. */
  time_basis?: 'observed' | 'recorded';
  from?: string;
  to?: string;
  project_id?: string;
  task_id?: string;
  limit?: number;
  cursor?: string;
}
export interface SessionInfo {
  authenticated: boolean;
  client?: string;
  scope?: string;
}
export interface HermesRefineInput {
  text: string;
  project?: Record<string, unknown>;
  relatedTasks?: Record<string, unknown>[];
  recentEvents?: Record<string, unknown>[];
}
export interface HermesRefineResult {
  response: string;
  proposedActions?: Array<Record<string, unknown>>;
}

export class BordoClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'BordoClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class BordoClient {
  private readonly baseUrl: string;
  private readonly options: ClientOptions;
  private readonly requestFetch: typeof globalThis.fetch;

  constructor(options: ClientOptions) {
    this.options = options;
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    // `globalThis.fetch` solto perderia o `this` ao ser chamado como método ("Illegal invocation" no browser).
    this.requestFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    if (!this.baseUrl && !options.allowRelativeBase) {
      throw new BordoClientError(0, 'config_error', 'BORDO_URL is required');
    }
    if (typeof options.token === 'string' && !options.token) {
      throw new BordoClientError(0, 'config_error', 'BORDO_TOKEN is required');
    }
  }

  private token(): string {
    const { token } = this.options;
    return typeof token === 'function' ? token() : token;
  }

  private async raw<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<{ data: T; headers: Headers }> {
    const token = this.token();
    let response: Response;
    try {
      response = await this.requestFetch(`${this.baseUrl}/api/v1${path}`, {
        ...init,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          Accept: 'application/json',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(this.options.csrf ? { 'X-Requested-With': 'bordo' } : {}),
          ...(this.options.origin ? { 'X-Bordo-Origin': this.options.origin } : {}),
          ...(this.options.agent ? { 'X-Bordo-Agent': this.options.agent } : {}),
          ...(this.options.host ? { 'X-Bordo-Host': this.options.host } : {}),
          ...init.headers,
        },
      });
    } catch (error) {
      throw new BordoClientError(
        0,
        'network_error',
        error instanceof Error ? error.message : String(error),
      );
    }
    const text = await response.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!response.ok) {
      const envelope = data as {
        error?: { code?: string; message?: string; details?: unknown };
      } | null;
      throw new BordoClientError(
        response.status,
        envelope?.error?.code ?? 'http_error',
        envelope?.error?.message ?? `HTTP ${response.status}`,
        envelope?.error?.details,
      );
    }
    return { data: data as T, headers: response.headers };
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    return (await this.raw<T>(path, init)).data;
  }

  /** Listagem paginada: o corpo é um array e o próximo cursor vem em `X-Next-Cursor`. */
  private async page<T>(path: string): Promise<Page<T>> {
    const { data, headers } = await this.raw<T[]>(path);
    return { items: data, next_cursor: headers.get('x-next-cursor') };
  }

  private json(method: string, body?: unknown): RequestInit {
    return { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  }

  capture(input: CaptureInput): Promise<CaptureResult> {
    return this.request('/capture', this.json('POST', input));
  }
  search(
    query: string,
    options: { types?: string[]; limit?: number; include_archived?: boolean } = {},
  ): Promise<SearchResult> {
    return this.request(
      `/search?${new URLSearchParams({
        q: query,
        ...(options.types ? { types: options.types.join(',') } : {}),
        ...(options.limit ? { limit: String(options.limit) } : {}),
        ...(options.include_archived ? { include_archived: 'true' } : {}),
      })}`,
    );
  }
  now(): Promise<NowResult> {
    return this.request('/now');
  }
  /** Atlas: nós, arestas (declaradas x derivadas) e constelações. */
  graph(options: Pick<GraphOptions, 'tasks' | 'root' | 'depth' | 'at'> = {}): Promise<GraphResult> {
    const query = params(options);
    return this.request(`/graph${query ? `?${query}` : ''}`);
  }
  /** Atlas: esquece as posições do mapa; a próxima leitura as recalcula. */
  resetGraphPositions(): Promise<{ deleted: number }> {
    return this.request('/graph/positions', { method: 'DELETE' });
  }
  /** Atlas: eventos por semana e eixo de tempo (`entity_id` destaca uma entidade). */
  graphActivity(
    options: { entity_id?: string; from?: string; to?: string } = {},
  ): Promise<ActivityResult> {
    return this.request(`/graph/activity?${params(options)}`);
  }
  /** Atlas: marcas no tempo por projeto (visão Linhas). */
  graphLanes(options: { from?: string; to?: string } = {}): Promise<LanesResult> {
    return this.request(`/graph/lanes?${params(options)}`);
  }
  listRelations(
    options: { entity_id?: string; relation_type?: string; state?: 'declared' | 'rejected' } = {},
  ): Promise<Relation[]> {
    return this.request(`/relations?${params(options)}`);
  }
  /** Declara (ou rejeita) uma relação; idempotente. */
  createRelation(input: RelationInput): Promise<Relation> {
    return this.request('/relations', this.json('POST', input));
  }
  updateRelation(id: string, patch: RelationPatch): Promise<Relation> {
    return this.request(`/relations/${id}`, this.json('PATCH', patch));
  }
  deleteRelation(id: string): Promise<Relation> {
    return this.request(`/relations/${id}`, { method: 'DELETE' });
  }
  listConstellations(): Promise<ConstellationRecord[]> {
    return this.request('/constellations');
  }
  /** Declara (nomeia) ou rejeita a constelação de uma tag; idempotente. */
  setConstellation(input: {
    tag: string;
    name?: string;
    state?: 'declared' | 'rejected';
  }): Promise<ConstellationRecord> {
    return this.request('/constellations', this.json('POST', input));
  }
  deleteConstellation(tag: string): Promise<ConstellationRecord | null> {
    return this.request(`/constellations/${encodeURIComponent(tag)}`, { method: 'DELETE' });
  }
  context(
    queryOrOptions: string | { query?: string; max_items?: number } = {},
  ): Promise<ContextResult> {
    const options = typeof queryOrOptions === 'string' ? { query: queryOrOptions } : queryOrOptions;
    const query = new URLSearchParams();
    if (options.query) query.set('q', options.query);
    if (options.max_items !== undefined) query.set('max_items', String(options.max_items));
    const suffix = query.toString();
    return this.request(`/context${suffix ? `?${suffix}` : ''}`);
  }

  // ---- projetos ----
  listProjects(options: ListOptions = {}): Promise<Project[]> {
    return this.request(`/projects?${params(options)}`);
  }
  listProjectsPage(options: ListOptions = {}): Promise<Page<Project>> {
    return this.page(`/projects?${params(options)}`);
  }
  getProject(id: string): Promise<Project> {
    return this.request(`/projects/${encodeURIComponent(id)}`);
  }
  getProjectContext(id: string, options: { max_items?: number } = {}): Promise<ProjectContext> {
    return this.request(`/projects/${encodeURIComponent(id)}/context?${params(options)}`);
  }
  createProject(input: ProjectCreateInput): Promise<Project> {
    return this.request('/projects', this.json('POST', input));
  }
  updateProject(id: string, input: ProjectUpdateInput): Promise<Project> {
    return this.request(`/projects/${encodeURIComponent(id)}`, this.json('PATCH', input));
  }
  archiveProject(id: string): Promise<Project> {
    return this.request(`/projects/${encodeURIComponent(id)}/archive`, { method: 'POST' });
  }
  unarchiveProject(id: string): Promise<Project> {
    return this.request(`/projects/${encodeURIComponent(id)}/unarchive`, { method: 'POST' });
  }
  deleteProject(id: string): Promise<Project> {
    return this.request(`/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ---- tarefas ----
  listTasks(options: ListOptions = {}): Promise<Task[]> {
    return this.request(`/tasks?${params(options)}`);
  }
  listTasksPage(options: ListOptions = {}): Promise<Page<Task>> {
    return this.page(`/tasks?${params(options)}`);
  }
  getTask(id: string): Promise<Task> {
    return this.request(`/tasks/${encodeURIComponent(id)}`);
  }
  createTask(input: TaskCreateInput): Promise<Task> {
    return this.request('/tasks', this.json('POST', input));
  }
  updateTask(id: string, input: Partial<TaskCreateInput>): Promise<Task> {
    return this.request(`/tasks/${encodeURIComponent(id)}`, this.json('PATCH', input));
  }
  completeTask(id: string): Promise<Task> {
    return this.request(`/tasks/${encodeURIComponent(id)}/complete`, { method: 'POST' });
  }
  archiveTask(id: string): Promise<Task> {
    return this.request(`/tasks/${encodeURIComponent(id)}/archive`, { method: 'POST' });
  }
  unarchiveTask(id: string): Promise<Task> {
    return this.request(`/tasks/${encodeURIComponent(id)}/unarchive`, { method: 'POST' });
  }
  deleteTask(id: string): Promise<Task> {
    return this.request(`/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ---- diário ----
  logEvent(input: {
    text: string;
    type?: string;
    project_id?: string | null;
    task_id?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<Event> {
    return this.request('/events', this.json('POST', input));
  }
  journal(options: JournalOptions = {}): Promise<Event[]> {
    return this.request(`/journal?${params(options)}`);
  }
  journalPage(options: JournalOptions = {}): Promise<Page<Event>> {
    return this.page(`/journal?${params(options)}`);
  }

  // ---- sessão (cookie HttpOnly) e Hermes ----
  /** Troca um token válido por um cookie de sessão HttpOnly (a SPA não guarda o token). */
  login(token: string): Promise<SessionInfo> {
    return this.request('/session', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }
  logout(): Promise<SessionInfo> {
    return this.request('/session', { method: 'DELETE' });
  }
  session(): Promise<SessionInfo> {
    return this.request('/session');
  }
  hermesRefine(input: HermesRefineInput): Promise<HermesRefineResult> {
    return this.request('/hermes/refine', this.json('POST', input));
  }
}

function params(input: object): string {
  const values: [string, string][] = Object.entries(input as Record<string, unknown>)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([key, value]) => [key, String(value)]);
  return new URLSearchParams(values).toString();
}

export function createClientFromEnv(
  env: Record<string, string | undefined> = process.env,
): BordoClient {
  return new BordoClient({
    baseUrl: env.BORDO_URL ?? DEFAULT_BASE_URL,
    token: env.BORDO_TOKEN ?? '',
    agent: env.BORDO_AGENT,
    host: env.BORDO_HOST,
    origin: 'cli',
  });
}
