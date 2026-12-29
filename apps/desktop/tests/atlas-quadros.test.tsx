import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { DeliverableItem, MemoryFact, Project, SessionRecord } from '@bordo/domain';
import {
  VillageDeliverables,
  VillageMemory,
  VillageSessions,
  ago,
  byMonth,
  folderRows,
  plain,
  projectChats,
} from '../src/features/vertical/VillageBoards';
import { useBordoStore } from '../src/store/useBordoStore';

const project = { id: 'p1', name: 'P', root: '' } as Project;
const chat = (uid: string, extra: Partial<SessionRecord> = {}) =>
  ({
    uid,
    id: uid,
    tool: 'Codex',
    projectId: 'p1',
    title: `Conversa ${uid}`,
    updatedAt: '2026-01-01T12:00:00Z',
    preview: '',
    originKind: 'cli',
    ...extra,
  }) as SessionRecord;
const fact = (id: string, extra: Partial<MemoryFact> = {}) =>
  ({
    id,
    projectId: 'p1',
    kind: 'commit',
    title: `Fato ${id}`,
    source: 'Git',
    provenance: 'local-sqlite',
    validFrom: '2026-01-10T12:00:00Z',
    ...extra,
  }) as MemoryFact;

describe('quadros da vila', () => {
  const before = useBordoStore.getState();
  beforeEach(() => useBordoStore.setState(before, true));
  afterEach(cleanup);

  it('diz a data como quem conversa', () => {
    const now = new Date(2026, 5, 20, 9).getTime();
    const at = (d: number) => new Date(2026, 5, 20 - d, 23).toISOString();
    expect([ago(at(0), now), ago(at(1), now), ago(at(5), now), ago('', now)]).toEqual([
      'hoje',
      'ontem',
      'há 5 dias',
      'sem data',
    ]);
    expect(ago(new Date(2026, 0, 5).toISOString(), now)).toBe('5 jan');
  });

  it('tira a marcação da prévia e corta em palavra inteira', () => {
    expect(plain('## Título\n| Fonte | Total |\n|---|---:|\n| **Pi** | `8` |')).toBe(
      'Título · Fonte · Total · Pi · 8',
    );
    expect(plain('uma frase comprida demais', 14)).toBe('uma frase…');
  });

  it('põe primeiro a conversa que espera e deixa execuções de fora', () => {
    const l = projectChats(
      [
        chat('nova', { updatedAt: '2026-01-03T12:00:00Z' }),
        chat('espera'),
        chat('filha', { child: true }),
        chat('alheia', { projectId: 'outro' }),
      ],
      'p1',
      ['espera'],
    );
    expect(l.map((s) => s.uid)).toEqual(['espera', 'nova']);
  });

  it('lista pastas antes e esconde o que é gerado ou oculto', () => {
    const f = (name: string, isDirectory = false) => ({ name, path: '/' + name, isDirectory, size: 1 });
    const rows = [f('b.md'), f('.git', true), f('node_modules', true), f('src', true), f('a.md')];
    expect(folderRows(rows, false).map((r) => r.name)).toEqual(['src', 'a.md', 'b.md']);
    expect(folderRows(rows, true)).toHaveLength(5);
  });

  it('agrupa a memória por mês, do mais novo ao mais antigo', () => {
    const g = byMonth([fact('a'), fact('b', { validFrom: '2026-03-02T12:00:00Z' })]);
    expect(g.map(([m, l]) => [m, l.length])).toEqual([
      ['Março de 2026', 1],
      ['Janeiro de 2026', 1],
    ]);
  });

  it('abre e retoma a conversa escolhida', () => {
    const onChat = vi.fn();
    const resumeSession = vi.fn(async () => {});
    useBordoStore.setState({
      resumeSession,
      dataset: { ...before.dataset, sessions: [chat('a'), chat('b', { updatedAt: '2025-12-01T12:00:00Z' })] },
    });
    render(<VillageSessions project={project} waiting={[]} days={[]} onChat={onChat} />);
    fireEvent.doubleClick(screen.getByTitle('Conversa b'));
    expect(onChat).toHaveBeenCalledWith('b');
    fireEvent.click(screen.getByText('Responder'));
    expect(resumeSession).toHaveBeenCalledWith(expect.objectContaining({ uid: 'a' }));
  });

  it('aprova e favorita a entrega certa', () => {
    const toggleDeliverableApproved = vi.fn();
    const toggleDeliverableFavorite = vi.fn();
    const d = { id: 'd1', projectId: 'p1', title: 'Capa', path: '/capa.png', kind: 'image', updatedAt: '' };
    useBordoStore.setState({
      toggleDeliverableApproved,
      toggleDeliverableFavorite,
      dataset: { ...before.dataset, deliverables: [d as DeliverableItem] },
    });
    render(<VillageDeliverables project={project} />);
    fireEvent.click(screen.getByLabelText('Aprovar Capa'));
    fireEvent.click(screen.getByLabelText('Favoritar Capa'));
    expect(toggleDeliverableApproved).toHaveBeenCalledWith('d1');
    expect(toggleDeliverableFavorite).toHaveBeenCalledWith('d1');
  });

  it('registra a decisão com o texto escrito', () => {
    const registerDecision = vi.fn();
    useBordoStore.setState({ registerDecision, dataset: { ...before.dataset, memoryFacts: [] } });
    render(<VillageMemory project={project} />);
    fireEvent.change(screen.getByLabelText('Decisão'), { target: { value: ' Usar papel claro ' } });
    fireEvent.click(screen.getByText('Registrar'));
    expect(registerDecision).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p1', title: 'Usar papel claro' }),
    );
  });
});
