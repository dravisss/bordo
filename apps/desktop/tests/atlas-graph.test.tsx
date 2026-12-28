import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Universe } from '@bordo/atlas';
import type { MemoryFact, Project, SessionRecord, TaskItem } from '@bordo/domain';

const projects: Project[] = [
  {
    id: 'p-orgmap',
    name: 'OrgMap',
    root: '/tmp/orgmap',
    source: 'mac',
    status: 'active',
    category: 'Produto',
    tags: ['design-system', 'ui'],
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-27T10:00:00Z',
    lastActivityAt: '2026-12-27T10:00:00Z',
    activity14d: [1, 2, 3, 2, 1, 0, 2, 1, 2, 3, 2, 1, 2, 3],
  },
  {
    id: 'p-cardus',
    name: 'Cardus',
    root: '/tmp/cardus',
    source: 'mac',
    status: 'active',
    category: 'Apps',
    tags: ['design-system', 'performance'],
    createdAt: '2026-12-02T10:00:00Z',
    updatedAt: '2026-12-28T10:00:00Z',
    lastActivityAt: '2026-12-28T10:00:00Z',
    activity14d: [0, 1, 1, 2, 2, 1, 0, 1, 2, 2, 1, 2, 3, 2],
  },
];

const memoryFacts: MemoryFact[] = [
  {
    id: 'f-1',
    entityId: 'p-orgmap',
    projectId: 'p-orgmap',
    kind: 'decision',
    title: 'Revisão do layout de propostas do OrgMap',
    detail: 'Substituímos a grade fixa por um fluxo editorial com foco.',
    source: 'Hermes',
    provenance: 'graphiti',
    validFrom: '2026-12-27T12:00:00Z',
    recordedAt: '2026-12-27T12:00:00Z',
  },
  {
    id: 'f-2',
    entityId: 'p-cardus',
    projectId: 'p-cardus',
    kind: 'fact',
    title: 'Auditoria de performance no Cardus',
    detail: 'Medições de memória concluídas.',
    source: 'Codex',
    provenance: 'graphiti',
    validFrom: '2026-12-28T09:00:00Z',
    recordedAt: '2026-12-28T09:00:00Z',
  },
];

const sessions: SessionRecord[] = [
  {
    uid: 's-1',
    id: 's-1',
    tool: 'Codex',
    projectId: 'p-orgmap',
    projectName: 'OrgMap',
    title: 'Ajuste de propostas',
    originKind: 'desktop',
    updatedAt: '2026-12-27T10:00:00Z',
    messageCount: 8,
    preview: 'Ajustando propostas no OrgMap',
  },
];

const tasks: TaskItem[] = [
  {
    id: 't-1',
    projectId: 'p-orgmap',
    title: 'Publicar nova tela de propostas',
    status: 'open',
    decisionId: 'f-1',
    tags: [],
    createdAt: '2026-12-27T13:00:00Z',
    updatedAt: '2026-12-27T13:00:00Z',
  },
];

describe('Atlas › Grafo unificado (Universe)', () => {
  it('navega entre Explorar (Nível 0 ↔ Nível 1), Conceitos, Decisões e busca conversacional', () => {
    const onOpenProject = vi.fn();
    render(
      <Universe
        projects={projects}
        sessions={sessions}
        memory={[]}
        relations={[]}
        memoryFacts={memoryFacts}
        tasks={tasks}
        load={async () => null}
        open={onOpenProject}
      />,
    );

    // Level 0 renders projects overview
    expect(screen.getByText('Explorar')).toBeTruthy();
    expect(screen.getByText('Conceitos')).toBeTruthy();
    expect(screen.getByText('Decisões')).toBeTruthy();
    expect(screen.getByText('Cone 3D')).toBeTruthy();

    // Enter Level 1 via inspector CTA
    fireEvent.click(screen.getByText('Explorar no grafo →'));
    expect(screen.getByText('Todos os projetos')).toBeTruthy();

    // Switch to Conceitos
    fireEvent.click(screen.getByText('Conceitos'));
    expect(screen.getByText(/temas transversais/i)).toBeTruthy();

    // Switch to Decisões (Causal Anatomy)
    fireEvent.click(screen.getByText('Decisões'));
    expect(screen.getByText(/T0 · DECISÃO \/ FATO CENTRAL/i)).toBeTruthy();

    // Global conversational search illuminates evidence subgraph
    const input = screen.getByPlaceholderText(/Pergunte ao Graphiti/i);
    fireEvent.change(input, { target: { value: 'OrgMap' } });
    expect(screen.getByText(/evidências em/i)).toBeTruthy();
  });
});
