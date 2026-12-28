/** Linhas do PostgreSQL e mapeamento para os tipos canônicos (doc 09 §3). */

import type { Event, Metadata, Project, SearchHit, SearchType, Task } from './types';

export type Dateish = string | Date;

export interface ProjectRow {
  id: string;
  name: string;
  subtitle?: string | null;
  description: string | null;
  status: string;
  category: string | null;
  tags: string[];
  metadata?: Metadata | null;
  archived_at?: Dateish | null;
  created_at: Dateish;
  updated_at: Dateish;
}

export interface TaskRow {
  id: string;
  project_id: string | null;
  title: string;
  description: string | null;
  status: string;
  due_date?: Dateish | null;
  completed_at?: Dateish | null;
  metadata?: Metadata | null;
  archived_at?: Dateish | null;
  created_at: Dateish;
  updated_at: Dateish;
}

export interface EventRow {
  id: string;
  project_id: string | null;
  task_id: string | null;
  type: string;
  text: string;
  origin: string | null;
  agent: string | null;
  host: string | null;
  metadata: Record<string, unknown> | null;
  created_at: Dateish;
}

export interface SearchRow {
  type: string;
  id: string;
  title: string;
  snippet: string;
  score: number;
  sort_ts: Dateish;
}

function toIso(value: Dateish): string {
  return value instanceof Date ? value.toISOString() : value;
}

/** `date` do Postgres → `YYYY-MM-DD` (o parser do `pg` já entrega string; Date é só salvaguarda). */
function toDay(value: Dateish | null | undefined): string | null {
  if (value == null) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

function toIsoOrNull(value: Dateish | null | undefined): string | null {
  return value == null ? null : toIso(value);
}

export function mapProject(r: ProjectRow): Project {
  return {
    id: r.id,
    name: r.name,
    subtitle: r.subtitle ?? null,
    description: r.description ?? null,
    status: r.status as Project['status'],
    category: r.category ?? null,
    tags: r.tags ?? [],
    metadata: r.metadata ?? {},
    archived_at: toIsoOrNull(r.archived_at),
    created_at: toIso(r.created_at),
    updated_at: toIso(r.updated_at),
  };
}

export function mapTask(r: TaskRow): Task {
  return {
    id: r.id,
    project_id: r.project_id ?? null,
    title: r.title,
    description: r.description ?? null,
    status: r.status as Task['status'],
    due_date: toDay(r.due_date),
    completed_at: toIsoOrNull(r.completed_at),
    metadata: r.metadata ?? {},
    archived_at: toIsoOrNull(r.archived_at),
    created_at: toIso(r.created_at),
    updated_at: toIso(r.updated_at),
  };
}

export function mapEvent(r: EventRow): Event {
  return {
    id: r.id,
    project_id: r.project_id ?? null,
    task_id: r.task_id ?? null,
    type: r.type,
    text: r.text,
    origin: r.origin ?? null,
    agent: r.agent ?? null,
    host: r.host ?? null,
    metadata: r.metadata ?? {},
    created_at: toIso(r.created_at),
  };
}

export function mapSearch(r: SearchRow): SearchHit {
  return {
    type: r.type as SearchType,
    id: r.id,
    title: r.title,
    snippet: r.snippet,
    score: typeof r.score === 'number' ? r.score : Number(r.score),
  };
}
