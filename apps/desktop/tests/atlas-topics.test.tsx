import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, cleanup, screen, fireEvent, within } from '@testing-library/react';
import { AtlasWorkspace } from '@bordo/atlas';
import { SEED_DATASET } from '../src/data/seedDataset';

const projects = SEED_DATASET.projects.map((p) => ({ ...p, private: false }));
const sessions = SEED_DATASET.sessions;
const source = sessions.find((s) => s.projectId === 'cardus')!;
const target = sessions.find((s) => s.projectId === 'bordo')!;
const link = {
  source: source.projectId,
  target: target.projectId,
  sourceSession: source.uid,
  targetSession: target.uid,
  topics: ['Tema de teste'],
  at: target.updatedAt,
};
const query = vi.fn(async () => ({ links: [link], coverage: 'Os temas são inferências.' }));
const session = vi.fn();
function view(props: Partial<React.ComponentProps<typeof AtlasWorkspace>> = {}) {
  return (
    <AtlasWorkspace
      projects={projects}
      sessions={sessions}
      tasks={[]}
      memoryEdges={[]}
      memoryFacts={[]}
      selectedProjectId={source.projectId}
      onOpenProject={vi.fn()}
      onOpenChat={vi.fn()}
      onOpenMemory={vi.fn()}
      onOpenSession={session}
      onNeighbors={query}
      {...props}
    />
  );
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
function setup() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const page = render(view());
  fireEvent.click(screen.getByRole('button', { name: 'Ficha' }));
  fireEvent.click(screen.getByRole('button', { name: 'Consultar conexões' }));
  return page;
}
describe('Conexões opcionais no mapa', () => {
  it('desenha só como sinal, abre as duas origens e remove a camada', async () => {
    const page = setup();
    const topic = await screen.findByText('Tema de teste');
    expect(query).toHaveBeenCalledWith('cardus', undefined);
    expect(page.container.querySelector('g[data-e^="memory-topic:"] path.inf')).toBeTruthy();
    fireEvent.click(topic);
    const detail = within(screen.getByRole('region', { name: 'Conexões temáticas' }));
    for (const s of [source, target]) {
      fireEvent.click(detail.getByText(s.title));
      expect(session).toHaveBeenLastCalledWith(s);
    }
    fireEvent.click(detail.getByLabelText('Fechar conexões'));
    expect(page.container.querySelector('g[data-e^="memory-topic:"]')).toBeNull();
  });
  it('esconde a conexão assim que o destino se torna privado', async () => {
    const page = setup();
    await screen.findByText('Tema de teste');
    page.rerender(
      view({ projects: projects.map((p) => ({ ...p, private: p.id === target.projectId })) }),
    );
    expect(screen.queryByText('Tema de teste')).toBeNull();
    expect(page.container.querySelector('g[data-e^="memory-topic:"]')).toBeNull();
  });
  it('descarta o recorte ao mudar a visualização', async () => {
    const page = setup();
    await screen.findByText('Tema de teste');
    fireEvent.click(screen.getByRole('button', { name: 'Lista' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mapa' }));
    expect(screen.queryByText('Tema de teste')).toBeNull();
    expect(page.container.querySelector('g[data-e^="memory-topic:"]')).toBeNull();
  });
});
