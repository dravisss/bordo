import React from 'react';
import { expect, it, vi, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor, renderHook, fireEvent } from '@testing-library/react';
import { relationsChanged, observeAtlas, markAtlasDay, isAtlasHistorical, impactPaths } from '@bordo/atlas';
import { useAtlasApi } from '../../../packages/atlas/src/atlasApi';
import { executeAtlasAction } from '../src/features/chat/atlasActions';
import { TaskRelations } from '../src/features/vertical/TaskDetail';
import { useBordoStore as store } from '../src/store/useBordoStore';
import * as bridge from '../src/bridge/client';
import { SEED_DATASET } from '../src/data/seedDataset';

function fixture() {
  const data = structuredClone(SEED_DATASET);
  data.projects = [
    { ...data.projects[0]!, id: 'p', apiId: 'root', name: 'Manual', private: false },
    { ...data.projects[1]!, id: 'x', apiId: 'private', private: true, name: 'Sentinela' },
  ];
  data.tasks = ['a', 'b', 'c', 'hidden'].map((id, i) => ({
    ...data.tasks[0]!,
    id: 'api-task-' + id,
    title: id,
    projectId: i === 3 ? 'x' : 'p',
    status: 'open',
  }));
  store.setState({ dataset: data, view: 'chat', assistantOpen: true });
  return data;
}
afterEach(() => {
  cleanup();
  markAtlasDay(null);
  vi.restoreAllMocks();
  store.setState(store.getInitialState(), true);
});
it('atualiza mapa montado e ficha ao trocar o vínculo e remover, preservando os nós', async () => {
  const d = fixture();
  let kind = 'blocks';
  const rows = () =>
    kind
      ? [
          {
            id: 'r',
            state: 'declared',
            source_id: 'a',
            target_id: 'root',
            relation_type: kind,
            metadata: { evidence: ['Verificar original'] },
          },
          {
            id: 's',
            state: 'declared',
            source_id: 'hidden',
            target_id: 'a',
            relation_type: 'blocks',
            metadata: { evidence: ['Sentinela'] },
          },
        ]
      : [];
  vi.spyOn(bridge, 'invokeNative').mockImplementation(async () => ({ ok: true, result: rows() }));
  const { result } = renderHook(() =>
    useAtlasApi(async (action) => (action === 'listRelations' ? rows() : []), d.projects, d.tasks, null, false),
  );
  const close = vi.fn();
  render(<TaskRelations id="a" dismiss={close} />);
  await screen.findByText('bloqueia');
  await waitFor(() => expect(result.current.relations?.[0]?.target_id).toBe('p'));
  expect(screen.queryByText(/Sentinela/)).toBeNull();
  kind = 'uses';
  act(() => relationsChanged());
  await screen.findByText('usa');
  await waitFor(() => expect(result.current.relations?.[0]?.relation_type).toBe('uses'));
  expect(screen.getByText('Verificar original')).toBeTruthy();
  kind = '';
  act(() => relationsChanged());
  await screen.findByText(/Nenhum vínculo/);
  await waitFor(() => expect(result.current.relations).toEqual([]));
  expect(result.current.entities.some((e) => e.id === 'a')).toBe(true);
  expect(result.current.entities.some((e) => e.id === 'root')).toBe(true);
  const listener = vi.fn(),
    stop = observeAtlas(listener);
  try {
    fireEvent.click(screen.getByText('Ver impacto no Atlas'));
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ id: 'api-task-a', impact: true }));
    expect(store.getState().view).toBe('atlas');
    expect(close).toHaveBeenCalledOnce();
  } finally {
    stop();
  }
});
it('compara a data aproximada com hoje, sem misturar sinais, projetos privados ou ciclos', async () => {
  const data = fixture();
  const edges = [
    ['a', 'b', 'blocks'],
    ['c', 'b', 'depends_on'],
    ['c', 'a', 'blocks'],
    ['a', 'hidden', 'blocks'],
    ['a', 'root', 'blocks'],
  ].map(([source, target, type]) => ({
    source,
    target,
    type,
    origin: target === 'root' ? 'derived' : 'declared',
  }));
  vi.spyOn(bridge, 'invokeNative').mockImplementation(async (_op, payload) => {
    const day = (payload?.input as { at?: string }).at;
    return {
      ok: true,
      result: {
        nodes: ['a', 'b', 'c', 'root', 'hidden'].map((id) => ({ id, title: id })),
        edges: day ? [] : edges,
        meta: { at: day, approximate: !!day },
      },
    };
  });
  const listener = vi.fn(),
    stop = observeAtlas(listener);
  try {
    const text = await executeAtlasAction(
      { op: 'atlasImpact', args: { taskId: 'api-task-a', at: '2024-05-01', compareAt: 'today' } },
      data,
      [],
    );
    expect(text).toContain('Reconstrução aproximada');
    expect(text).toContain('Nenhum bloqueio declarado');
    expect(text).toContain('a → b → c → a · ciclo interrompido');
    expect(text).toContain('Sinais sem bloqueio comprovado · root');
    expect(text).not.toContain('hidden');
    expect(isAtlasHistorical()).toBe(true);
    expect(listener.mock.calls[0]![0].comparison.text).toBe(text);
    await executeAtlasAction({ op: 'focusAtlas', args: { taskId: 'api-task-a', at: 'today' } }, data, []);
    expect(isAtlasHistorical()).toBe(false);
  } finally {
    stop();
  }
});
it('uma mudança de projeto durante a leitura não permite tomar a tela', async () => {
  const data = fixture();
  vi.spyOn(bridge, 'invokeNative').mockImplementation(async () => {
    store.getState().navigate('now');
    return null;
  });
  await expect(executeAtlasAction({ op: 'atlasImpact', args: { projectId: 'p' } }, data, [])).rejects.toThrow(
    /seleção mudou/,
  );
  expect(store.getState().view).toBe('now');
});
it('limita a profundidade sem anunciar o fim da cadeia', () => {
  const ids = Array.from({ length: 12 }, (_, i) => String(i));
  const result = impactPaths(
    '0',
    ids.slice(1).map((target, i) => ({ source: String(i), target, type: 'blocks', origin: 'declared' })),
    new Set(ids),
  );
  expect(result.paths[0]?.truncated).toBe(true);
});
it.each(['normal', 'trocou de tela', 'sem referência', 'privado', 'duas ações'])(
  'segue apenas uma navegação explícita e autorizada · %s',
  async (scenario) => {
    fixture();
    const s = store.getState();
    const id = s.createRoom();
    const target = scenario === 'privado' ? 'api-task-hidden' : 'api-task-a';
    const proposal = { op: 'atlasImpact', direct: true, args: { taskId: target }, scope: [], id: 'impact' };
    vi.spyOn(bridge, 'runAgentTurn').mockResolvedValue({
      text: 'Mapa solicitado',
      proposals: scenario === 'duas ações' ? [proposal, proposal] : [proposal],
      references:
        scenario === 'sem referência'
          ? []
          : [{ id: target, projectId: scenario === 'privado' ? 'x' : 'p', label: 'Tarefa', kind: 'tasks' }],
    });
    const api = vi.spyOn(bridge, 'invokeNative').mockResolvedValue(null);
    const listener = vi.fn(),
      stop = observeAtlas(listener);
    try {
      const pending = store.getState().sendChatMessage(id, 'Mostre o impacto da tarefa no mapa.');
      if (scenario === 'trocou de tela') store.getState().navigate('now');
      await pending;
      if (scenario === 'normal') {
        expect(listener).toHaveBeenCalledOnce();
        expect(store.getState().view).toBe('atlas');
        expect(
          store
            .getState()
            .rooms.find((r) => r.id === id)
            ?.messages.at(-1)?.proposals?.[0]?.receipt,
        ).toContain('Estimativa');
      } else {
        expect(listener).not.toHaveBeenCalled();
        expect(api.mock.calls.filter(([, body]) => body?.action === 'graph')).toHaveLength(0);
      }
    } finally {
      stop();
    }
  },
);
