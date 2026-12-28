import type { SessionRecord as Session } from '@bordo/domain';
import { fold } from './LibraryTools';
export function periodOf(at: string, now: number) {
  if (!at) return 'Sem data informada';
  const days = (now - Date.parse(at)) / 86400000;
  return days < 1
    ? 'Últimas 24 horas'
    : days < 7
      ? 'Últimos 7 dias'
      : days < 30
        ? 'Últimos 30 dias'
        : 'Anteriores';
}

export function sessionMatches(
  s: Session,
  filter: { tool?: string; project?: string; period?: string; origin?: string; allowed?: string[] },
  term: string,
  now: number,
) {
  return (
    (!filter.allowed || filter.allowed.includes(s.uid)) &&
    (!filter.tool || s.tool === filter.tool) &&
    (!filter.project || s.projectId === filter.project) &&
    (!filter.period ||
      (['Anteriores', 'Sem data informada'].includes(filter.period)
        ? periodOf(s.updatedAt, now) === filter.period
        : now - Date.parse(s.updatedAt) <
          (filter.period === 'Últimas 24 horas' ? 1 : filter.period === 'Últimos 7 dias' ? 7 : 30) *
            86400000)) &&
    (!filter.origin ||
      s.originKind === filter.origin ||
      (filter.origin === 'archive' && s.archived) ||
      (filter.origin === 'external' && s.external) ||
      (filter.origin === 'child' && s.child) ||
      (filter.origin === 'linked' && !!s.refs?.length)) &&
    (!term ||
      fold(
        [s.title, s.projectName, s.routine, s.suggestedProject, s.originName, s.preview, s.tool, s.id, s.cwd, s.model, ...(s.refs ?? [])].join(' '),
      ).includes(term))
  );
}
