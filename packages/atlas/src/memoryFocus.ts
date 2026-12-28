import type { Project, SessionRecord } from '@bordo/domain';

export interface MemoryFocus {
  projectId: string;
  /** SessionRecord.uid, including the harness. A native ID alone is ambiguous. */
  sessionId: string;
  excerpt: string;
  source: string;
  revision: string;
}

export function readMemoryFocus(value: unknown): MemoryFocus | undefined {
  if (!value || typeof value !== 'object') return;
  const { projectId, sessionId, excerpt, source, revision } = value as Record<string, unknown>;
  if (
    typeof projectId !== 'string' || !projectId.trim() ||
    typeof sessionId !== 'string' || !sessionId.trim() ||
    typeof excerpt !== 'string' || !excerpt.trim() ||
    typeof source !== 'string' || !source.trim() ||
    !(typeof revision === 'string' && revision.trim() ||
      typeof revision === 'number' && Number.isFinite(revision))
  ) return;
  return { projectId, sessionId, excerpt: excerpt.trim(), source: source.trim(), revision: String(revision) };
}

// Recheck the current snapshot on render, including after a permissions change.
export function resolveMemorySession(
  focus: MemoryFocus,
  projects: Project[],
  sessions: SessionRecord[],
): SessionRecord | undefined {
  const owners = projects.filter((p) => p.id === focus.projectId);
  if (owners.length !== 1 || owners[0]?.private) return;
  const matches = sessions.filter((s) => s.uid === focus.sessionId);
  if (matches.length === 1 && matches[0]?.projectId === focus.projectId) return matches[0];
}
