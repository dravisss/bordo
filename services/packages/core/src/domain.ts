/**
 * Regras de domínio puras (sem I/O): normalização, similaridade, transições de
 * estado e resolução de projeto. Testáveis sem banco.
 */

import { BordoError } from './errors';
import type { Candidate, Metadata, ProjectStatus, TaskStatus } from './types';

/** Remove acentos, minúsculas, trim e colapsa espaços internos. */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Normaliza tags: trim, minúsculas, remove vazias e deduplica
 * (case-insensitive), preservando a ordem da primeira ocorrência.
 */
export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.trim().toLowerCase();
    if (t === '' || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

/** Limite rígido do subtítulo; o alvo editorial é ~90 caracteres (skills/bordo/SKILL.md). */
export const SUBTITLE_MAX_LENGTH = 200;

/**
 * Subtítulo do projeto: uma linha. `undefined` = não informado; vazio vira `null`; quebras e espaços
 * repetidos colapsam; acima de {@link SUBTITLE_MAX_LENGTH} é erro de validação.
 */
export function normalizeSubtitle(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const text = (value ?? '').trim().replace(/\s+/g, ' ');
  if (text === '') return null;
  if (text.length > SUBTITLE_MAX_LENGTH) {
    throw new BordoError(
      'validation_error',
      `Project subtitle exceeds ${SUBTITLE_MAX_LENGTH} characters`,
    );
  }
  return text;
}

/**
 * Similaridade trigramática (Dice) no estilo pg_trgm: 0..1, 1 = idêntico.
 * Usa a mesma convenção de padding (dois espaços antes, um depois) para ficar
 * numericamente próximo da `similarity()` do PostgreSQL.
 */
export function trigramSimilarity(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (na === nb) return 1;
  if (na === '' || nb === '') return 0;

  const ta = new Set(trigrams(na));
  const tb = new Set(trigrams(nb));
  if (ta.size === 0 || tb.size === 0) return 0;

  let common = 0;
  for (const t of ta) if (tb.has(t)) common += 1;

  return (2 * common) / (ta.size + tb.size);
}

function trigrams(s: string): string[] {
  const padded = `  ${s} `;
  const out: string[] = [];
  for (let i = 0; i + 3 <= padded.length; i += 1) out.push(padded.slice(i, i + 3));
  return out;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const MENTION_MIN_LENGTH = 3;

/**
 * Score de correspondência entre um termo de busca e o nome de um projeto:
 * - 1.0  → igualdade normalizada (match exato);
 * - 0.9  → substring normalizada em qualquer direção (menção/prefixo);
 * - 0..1 → similaridade trigramática.
 */
export function scoreProjectMatch(term: string, name: string): number {
  const t = normalizeText(term);
  const n = normalizeText(name);
  if (t === '' || n === '') return 0;
  if (t === n) return 1;
  if (
    (n.length >= MENTION_MIN_LENGTH && t.includes(n)) ||
    (t.length >= MENTION_MIN_LENGTH && n.includes(t))
  ) {
    return 0.9;
  }
  return round2(trigramSimilarity(t, n));
}

const MIN_CANDIDATE_SCORE = 0.3;
const SINGLE_MATCH_THRESHOLD = 0.5;
const DOMINANT_MIN_SCORE = 0.6;
const DOMINANCE_MARGIN = 0.15;

export interface ProjectRef {
  id: string;
  name: string;
}

/** Classifica projetos contra um termo (hint) e retorna candidatos ordenados por score. */
export function scoreProjectHint(term: string, projects: readonly ProjectRef[]): Candidate[] {
  const out: Candidate[] = [];
  for (const p of projects) {
    const score = scoreProjectMatch(term, p.name);
    if (score >= MIN_CANDIDATE_SCORE) out.push({ id: p.id, name: p.name, score });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Detecta nomes de projeto mencionados explicitamente no texto. */
export function scoreProjectMentions(text: string, projects: readonly ProjectRef[]): Candidate[] {
  const t = normalizeText(text);
  const out: Candidate[] = [];
  for (const p of projects) {
    const n = normalizeText(p.name);
    if (n.length >= MENTION_MIN_LENGTH && t.includes(n)) {
      out.push({ id: p.id, name: p.name, score: 0.9 });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

export type Decision =
  | { outcome: 'matched'; candidate: Candidate }
  | { outcome: 'ambiguous'; candidates: Candidate[] }
  | { outcome: 'none' };

/**
 * Decide entre candidatos já ordenados por score:
 * - vazio → none;
 * - único (score >= 0.5) → matched;
 * - topo claramente dominante (exato ou margem >= 0.15) → matched;
 * - caso contrário → ambiguous (não adivinhar).
 */
export function decideCandidates(candidates: readonly Candidate[]): Decision {
  const valid = candidates
    .filter((c) => c.score >= MIN_CANDIDATE_SCORE)
    .sort((a, b) => b.score - a.score);
  if (valid.length === 0) return { outcome: 'none' };

  const top = valid[0]!;
  if (valid.length === 1) {
    return top.score >= SINGLE_MATCH_THRESHOLD
      ? { outcome: 'matched', candidate: top }
      : { outcome: 'none' };
  }

  const second = valid[1]!;
  const exactDominant = top.score === 1 && second.score < 1;
  const clearDominant =
    top.score >= DOMINANT_MIN_SCORE && top.score - second.score >= DOMINANCE_MARGIN;

  if (exactDominant || clearDominant) return { outcome: 'matched', candidate: top };
  return { outcome: 'ambiguous', candidates: valid };
}

export interface ResolveProjectInput {
  explicitProjectId?: string | null;
  hint?: string | null;
  text: string;
  projects: readonly ProjectRef[];
}

export type ResolutionDecision =
  | { resolution: 'explicit_project'; project_id: string; candidates: [] }
  | { resolution: 'project_matched'; project_id: string; score: number; candidates: [] }
  | { resolution: 'ambiguous_project'; candidates: Candidate[] }
  | { resolution: 'no_project'; candidates: [] };

/**
 * Resolve o projeto de uma captura (doc 09 §5), nesta ordem:
 * 1. project_id explícito (válido);
 * 2. project_hint (match exato normalizado → substring → trigram);
 * 3. nomes de projeto mencionados no texto;
 * 4. candidato único dominante → usar; múltiplos plausíveis → não adivinhar.
 */
export function resolveProject(input: ResolveProjectInput): ResolutionDecision {
  const explicit = input.explicitProjectId?.trim();
  if (explicit) return { resolution: 'explicit_project', project_id: explicit, candidates: [] };

  const hint = input.hint?.trim();
  if (hint) {
    return toResolutionDecision(decideCandidates(scoreProjectHint(hint, input.projects)));
  }

  return toResolutionDecision(decideCandidates(scoreProjectMentions(input.text, input.projects)));
}

function toResolutionDecision(d: Decision): ResolutionDecision {
  if (d.outcome === 'matched') {
    return {
      resolution: 'project_matched',
      project_id: d.candidate.id,
      score: d.candidate.score,
      candidates: [],
    };
  }
  if (d.outcome === 'ambiguous')
    return { resolution: 'ambiguous_project', candidates: d.candidates };
  return { resolution: 'no_project', candidates: [] };
}

const PROJECT_TRANSITIONS: Record<ProjectStatus, readonly ProjectStatus[]> = {
  active: ['paused', 'completed'],
  paused: ['active', 'completed'],
  completed: ['active'],
};

const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  open: ['doing', 'completed'],
  doing: ['open', 'completed'],
  completed: ['open'],
};

export function isProjectStatus(value: string): value is ProjectStatus {
  return (PROJECT_TRANSITIONS as Record<string, unknown>)[value] !== undefined;
}

export function isTaskStatus(value: string): value is TaskStatus {
  return (TASK_TRANSITIONS as Record<string, unknown>)[value] !== undefined;
}

export function canTransitionProject(from: ProjectStatus, to: ProjectStatus): boolean {
  return from === to || PROJECT_TRANSITIONS[from].includes(to);
}

export function canTransitionTask(from: TaskStatus, to: TaskStatus): boolean {
  return from === to || TASK_TRANSITIONS[from].includes(to);
}

const DUE_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Valida `YYYY-MM-DD` (data real de calendário); `null`/`undefined` passam como estão. */
export function parseDueDate(value: string | null | undefined): string | null | undefined {
  if (value === null || value === undefined) return value;
  const match = DUE_DATE_PATTERN.exec(value.trim());
  const [year, month, day] = match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [];
  const date = year ? new Date(Date.UTC(year, month! - 1, day!)) : null;
  if (
    !date ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month! - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new BordoError('validation_error', `Invalid due_date: ${value} (use YYYY-MM-DD)`);
  }
  return value.trim();
}

const METADATA_MAX_BYTES = 16 * 1024;

function assertMetadata(value: unknown): asserts value is Metadata {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new BordoError('validation_error', 'metadata must be an object');
  }
  for (const key of Object.keys(value)) {
    if (key.trim() === '')
      throw new BordoError('validation_error', 'metadata keys cannot be empty');
  }
}

/** Metadados de uma nova entidade: objeto simples, sem chaves vazias, valores `null` descartados. */
export function normalizeMetadata(input: unknown): Metadata {
  if (input === undefined || input === null) return {};
  return mergeMetadata({}, input);
}

/**
 * Mescla rasa de metadados: chaves do `patch` sobrescrevem as existentes e valor `null`
 * remove a chave. Limita o tamanho total para o campo não virar depósito de dados.
 */
export function mergeMetadata(existing: Metadata, patch: unknown): Metadata {
  assertMetadata(patch);
  const merged: Metadata = { ...existing };
  for (const [rawKey, value] of Object.entries(patch)) {
    const key = rawKey.trim();
    if (value === null) delete merged[key];
    else merged[key] = value;
  }
  if (JSON.stringify(merged).length > METADATA_MAX_BYTES) {
    throw new BordoError('validation_error', 'metadata is too large (max 16 KB)');
  }
  return merged;
}

/** Tipo de relação: aberto, mas previsível (minúsculas e `_`; espaços e hífens viram `_`). */
export function normalizeRelationType(raw: string): string {
  const t = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (!/^[a-z][a-z_]{1,39}$/.test(t)) {
    throw new BordoError(
      'validation_error',
      'Relation type must be 2-40 characters: lowercase letters and underscores',
    );
  }
  return t;
}
