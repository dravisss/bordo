/**
 * Montagem determinística de contexto em texto legível (sem LLM).
 * Funções puras: recebem dados e devolvem texto, testáveis sem banco.
 */

import type { Event, NowResult, Project, Task } from './types';

export function renderContextText(input: {
  query?: string | null;
  projects: Project[];
  tasks: Task[];
  recent_events: Event[];
}): string {
  const lines: string[] = [];
  if (input.query && input.query.trim() !== '') {
    lines.push(`Contexto para: "${input.query}"`);
  }
  if (input.projects.length > 0) {
    lines.push('Projetos:');
    for (const p of input.projects) {
      lines.push(`- ${p.name}${p.status !== 'active' ? ` (${p.status})` : ''}`);
    }
  }
  if (input.tasks.length > 0) {
    lines.push('Tarefas:');
    for (const t of input.tasks) {
      lines.push(`- [${t.status}] ${t.title}${t.due_date ? ` (até ${t.due_date})` : ''}`);
    }
  }
  if (input.recent_events.length > 0) {
    lines.push('Eventos recentes:');
    for (const e of input.recent_events) {
      lines.push(`- ${e.type}: ${e.text}`);
    }
  }
  return lines.join('\n');
}

export function renderNowText(now: NowResult): string {
  const lines: string[] = [];
  if (now.doing.length > 0) {
    lines.push('Fazendo agora:');
    for (const t of now.doing) lines.push(`- ${t.title}`);
  }
  const due = now.due ?? [];
  if (due.length > 0) {
    lines.push('Com prazo:');
    for (const t of due) lines.push(`- ${t.title} (até ${t.due_date})`);
  }
  if (now.recent_open.length > 0) {
    lines.push('Abertas recentes:');
    for (const t of now.recent_open) lines.push(`- ${t.title}`);
  }
  if (now.loose.length > 0) {
    lines.push('Soltas (sem projeto):');
    for (const t of now.loose) lines.push(`- ${t.title}`);
  }
  if (now.active_projects.length > 0) {
    lines.push('Projetos ativos:');
    for (const p of now.active_projects) lines.push(`- ${p.name}`);
  }
  if (now.recent_events.length > 0) {
    lines.push('Eventos recentes:');
    for (const e of now.recent_events) lines.push(`- ${e.type}: ${e.text}`);
  }
  return lines.join('\n');
}

export function renderJournalText(events: Event[]): string {
  return events
    .map((e) => {
      const by = e.agent ? `${e.agent}${e.host ? `@${e.host}` : ''}` : null;
      return `${e.created_at} [${e.type}] ${e.text}${by ? ` (${by})` : ''}`;
    })
    .join('\n');
}
