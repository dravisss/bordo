/**
 * Fachada de persistência sobre PostgreSQL. A lógica vive em módulos por agregado
 * (`projects`, `tasks`, `events`, `capture`, `search`, `queries`); este arquivo só define o
 * contrato `BordoCore` e delega. Toda mutação gera evento(s) na MESMA transação (doc 09 §4).
 */

import { Pool } from 'pg';
import type { Pool as PoolType } from 'pg';

import { getActivity, getGraph, getLanes, resetPositions } from './atlas';
import { capture } from './capture';
import { createDb } from './db';
import type { Db } from './db';
import { BordoError } from './errors';
import { journalPage, logEvent } from './events';
import type { PgConfig } from './migrate';
import {
  createProject,
  deleteProject,
  getProject,
  listProjectsPage,
  setProjectArchived,
  updateProject,
} from './projects';
import { context, getProjectContext, now } from './queries';
import {
  createRelation,
  deleteConstellation,
  deleteRelation,
  getRelation,
  listConstellationRecords,
  listRelations,
  setConstellation,
  updateRelation,
} from './relations';
import { search } from './search';
import {
  completeTask,
  createTask,
  deleteTask,
  getTask,
  listTasksPage,
  setTaskArchived,
  updateTask,
} from './tasks';
import type {
  ActivityOptions,
  ActivityResult,
  CaptureInput,
  CaptureResult,
  ConstellationRecord,
  ContextResult,
  Event,
  EventInput,
  GraphOptions,
  GraphResult,
  JournalOptions,
  LanesResult,
  NowResult,
  OriginContext,
  Page,
  Project,
  ProjectContext,
  ProjectFilter,
  ProjectInput,
  ProjectPatch,
  Relation,
  RelationFilter,
  RelationInput,
  RelationPatch,
  SearchResult,
  SearchType,
  Task,
  TaskFilter,
  TaskInput,
  TaskPatch,
} from './types';

export { BordoError };

export interface BordoCore {
  // projects
  createProject(input: ProjectInput, ctx?: OriginContext): Promise<Project>;
  updateProject(id: string, patch: ProjectPatch, ctx?: OriginContext): Promise<Project>;
  getProject(id: string): Promise<Project | null>;
  listProjects(filter?: ProjectFilter): Promise<Project[]>;
  listProjectsPage(filter?: ProjectFilter): Promise<Page<Project>>;
  getProjectContext(id: string, opts?: { max_items?: number }): Promise<ProjectContext>;
  archiveProject(id: string, ctx?: OriginContext): Promise<Project>;
  unarchiveProject(id: string, ctx?: OriginContext): Promise<Project>;
  /** Remove o projeto; suas tarefas ficam soltas e o histórico permanece. */
  deleteProject(id: string, ctx?: OriginContext): Promise<Project>;

  // tasks
  createTask(input: TaskInput, ctx?: OriginContext): Promise<Task>;
  updateTask(id: string, patch: TaskPatch, ctx?: OriginContext): Promise<Task>;
  getTask(id: string): Promise<Task | null>;
  listTasks(filter?: TaskFilter): Promise<Task[]>;
  listTasksPage(filter?: TaskFilter): Promise<Page<Task>>;
  completeTask(id: string, ctx?: OriginContext): Promise<Task>;
  archiveTask(id: string, ctx?: OriginContext): Promise<Task>;
  unarchiveTask(id: string, ctx?: OriginContext): Promise<Task>;
  deleteTask(id: string, ctx?: OriginContext): Promise<Task>;

  // events
  logEvent(input: EventInput, ctx?: OriginContext): Promise<Event>;

  // capture
  capture(input: CaptureInput, ctx?: OriginContext): Promise<CaptureResult>;

  // queries
  search(
    query: string,
    opts?: { types?: SearchType[]; limit?: number; include_archived?: boolean },
  ): Promise<SearchResult>;
  now(opts?: { limit?: number }): Promise<NowResult>;
  journal(opts?: JournalOptions): Promise<Event[]>;
  journalPage(opts?: JournalOptions): Promise<Page<Event>>;
  context(query?: string | null, opts?: { max_items?: number }): Promise<ContextResult>;

  // atlas
  /** Projeção do trabalho em nós, arestas e constelações (nunca é fonte de verdade). */
  graph(opts?: GraphOptions): Promise<GraphResult>;
  /** Esquece as posições do mapa (a próxima leitura as recalcula). */
  resetPositions(): Promise<{ deleted: number }>;
  /** Eventos por semana (timeline) e eixo de tempo. */
  activity(opts?: ActivityOptions): Promise<ActivityResult>;
  /** Marcas no tempo por projeto (visão Linhas). */
  lanes(opts?: { from?: string; to?: string }): Promise<LanesResult>;
  createRelation(input: RelationInput, ctx?: OriginContext): Promise<Relation>;
  getRelation(id: string): Promise<Relation | null>;
  updateRelation(id: string, patch: RelationPatch, ctx?: OriginContext): Promise<Relation>;
  deleteRelation(id: string, ctx?: OriginContext): Promise<Relation>;
  listRelations(filter?: RelationFilter): Promise<Relation[]>;
  /** Declara (nomeia) ou rejeita a constelação formada por uma tag. */
  setConstellation(
    input: { tag: string; name?: string; state?: 'declared' | 'rejected' },
    ctx?: OriginContext,
  ): Promise<ConstellationRecord>;
  listConstellations(): Promise<ConstellationRecord[]>;
  /** Remove a declaração de uma constelação (a tag volta a ser só sugestão). */
  deleteConstellation(tag: string, ctx?: OriginContext): Promise<ConstellationRecord | null>;

  /** Verifica a conectividade com o banco (readiness). */
  ping(): Promise<void>;
}

export function createCore(pool: PoolType): BordoCore {
  return new BordoStore(createDb(pool));
}

/**
 * Cria um pool a partir de `config` e devolve o core + `close` para encerrar.
 * Conveniência para scripts/API que não querem manipular `pg` diretamente.
 */
export async function connectCore(
  config: PgConfig,
): Promise<{ core: BordoCore; close: () => Promise<void> }> {
  const pool = new Pool(config);
  return {
    core: createCore(pool),
    close: async () => {
      await pool.end();
    },
  };
}

class BordoStore implements BordoCore {
  constructor(private readonly db: Db) {}

  createProject = (input: ProjectInput, ctx?: OriginContext) => createProject(this.db, input, ctx);
  updateProject = (id: string, patch: ProjectPatch, ctx?: OriginContext) =>
    updateProject(this.db, id, patch, ctx);
  getProject = (id: string) => getProject(this.db, id);
  listProjectsPage = (filter?: ProjectFilter) => listProjectsPage(this.db, filter);
  listProjects = async (filter?: ProjectFilter) => (await listProjectsPage(this.db, filter)).items;
  getProjectContext = (id: string, opts?: { max_items?: number }) =>
    getProjectContext(this.db, id, opts);
  archiveProject = (id: string, ctx?: OriginContext) => setProjectArchived(this.db, id, true, ctx);
  unarchiveProject = (id: string, ctx?: OriginContext) =>
    setProjectArchived(this.db, id, false, ctx);
  deleteProject = (id: string, ctx?: OriginContext) => deleteProject(this.db, id, ctx);

  createTask = (input: TaskInput, ctx?: OriginContext) => createTask(this.db, input, ctx);
  updateTask = (id: string, patch: TaskPatch, ctx?: OriginContext) =>
    updateTask(this.db, id, patch, ctx);
  getTask = (id: string) => getTask(this.db, id);
  listTasksPage = (filter?: TaskFilter) => listTasksPage(this.db, filter);
  listTasks = async (filter?: TaskFilter) => (await listTasksPage(this.db, filter)).items;
  completeTask = (id: string, ctx?: OriginContext) => completeTask(this.db, id, ctx);
  archiveTask = (id: string, ctx?: OriginContext) => setTaskArchived(this.db, id, true, ctx);
  unarchiveTask = (id: string, ctx?: OriginContext) => setTaskArchived(this.db, id, false, ctx);
  deleteTask = (id: string, ctx?: OriginContext) => deleteTask(this.db, id, ctx);

  logEvent = (input: EventInput, ctx?: OriginContext) => logEvent(this.db, input, ctx);
  capture = (input: CaptureInput, ctx?: OriginContext) => capture(this.db, input, ctx);

  search = (
    query: string,
    opts?: { types?: SearchType[]; limit?: number; include_archived?: boolean },
  ) => search(this.db, query, opts);
  now = (opts?: { limit?: number }) => now(this.db, opts);
  journalPage = (opts?: JournalOptions) => journalPage(this.db, opts);
  journal = async (opts?: JournalOptions) => (await journalPage(this.db, opts)).items;
  context = (query?: string | null, opts?: { max_items?: number }) => context(this.db, query, opts);

  graph = (opts?: GraphOptions) => getGraph(this.db, opts);
  resetPositions = () => resetPositions(this.db);
  activity = (opts?: ActivityOptions) => getActivity(this.db, opts);
  lanes = (opts?: { from?: string; to?: string }) => getLanes(this.db, opts);
  deleteConstellation = (tag: string, ctx?: OriginContext) =>
    deleteConstellation(this.db, tag, ctx);
  createRelation = (input: RelationInput, ctx?: OriginContext) =>
    createRelation(this.db, input, ctx);
  getRelation = (id: string) => getRelation(this.db, id);
  updateRelation = (id: string, patch: RelationPatch, ctx?: OriginContext) =>
    updateRelation(this.db, id, patch, ctx);
  deleteRelation = (id: string, ctx?: OriginContext) => deleteRelation(this.db, id, ctx);
  listRelations = (filter?: RelationFilter) => listRelations(this.db, filter);
  setConstellation = (
    input: { tag: string; name?: string; state?: 'declared' | 'rejected' },
    ctx?: OriginContext,
  ) => setConstellation(this.db, input, ctx);
  listConstellations = () => listConstellationRecords(this.db);

  ping = async () => {
    await this.db.pool.query('SELECT 1');
  };
}
