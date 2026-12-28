import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, cleanup, screen, fireEvent, waitFor, renderHook } from '@testing-library/react';
import { AtlasEditor } from '../../../packages/atlas/src/AtlasEditor';
import { useAtlasApi, type AtlasRequest } from '../../../packages/atlas/src/atlasApi';
import { SEED_DATASET } from '../src/data/seedDataset';
const projects = [
  {
    ...SEED_DATASET.projects[0]!,
    id: 'mac-local',
    apiId: 'uuid-a',
    name: 'Bromo',
    tags: ['alpha'],
    status: 'active' as const,
  },
  {
    ...SEED_DATASET.projects[1]!,
    id: 'api-b',
    apiId: 'uuid-b',
    name: 'Outra',
    tags: ['alpha'],
    status: 'active' as const,
  },
];
const tasks = [
  {
    id: 'api-task-uuid-c',
    projectId: 'mac-local',
    title: 'Ler minuta',
    status: 'open' as const,
    tags: [],
    createdAt: '',
    updatedAt: '',
  },
];
function Editor({ request, mode = 'relations' }: { request: AtlasRequest; mode?: 'relations' | 'tags' }) {
  const api = useAtlasApi(request, projects, tasks, null, false);
  return (
    <AtlasEditor
      api={api}
      request={request}
      entity="mac-local"
      edge={null}
      focus={null}
      mode={mode}
      onDone={() => {}}
    />
  );
}
afterEach(cleanup);
describe('Paridade de autoria no Atlas', () => {
  it('salva uma relação projeto → tarefa, recarrega o tipo e a origem local e permite desfazer', async () => {
    let rows: unknown[] = [];
    const request = vi.fn(async (action: string, input: Record<string, unknown>, id?: string) => {
      if (action === 'listRelations') return rows;
      if (action === 'listConstellations') return [];
      if (action === 'createRelation') {
        rows = [{ id: 'rel', ...input }];
        return rows[0];
      }
      if (action === 'deleteRelation' && id === 'rel') {
        rows = [];
        return {};
      }
      throw Error();
    });
    render(<Editor request={request} />);
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    fireEvent.change(screen.getByLabelText('Destino'), { target: { value: 'minuta' } });
    fireEvent.click(screen.getByRole('button', { name: /Ler minuta/ }));
    fireEvent.change(screen.getByLabelText('Tipo da relação'), { target: { value: 'blocks' } });
    fireEvent.change(screen.getByLabelText('Justificativa'), { target: { value: 'Aguardar entrega' } });
    fireEvent.click(screen.getByRole('button', { name: 'Declarar relação' }));
    await screen.findByText('Salvar justificativa');
    expect(request).toHaveBeenCalledWith('createRelation', {
      source_id: 'uuid-a',
      target_id: 'uuid-c',
      relation_type: 'blocks',
      state: 'declared',
      metadata: { evidence: ['Aguardar entrega'] },
    });
    const hook = renderHook(() => useAtlasApi(request, projects, tasks, null, false));
    await waitFor(() =>
      expect(hook.result.current.relations?.[0]).toMatchObject({
        source_id: 'mac-local',
        target_id: 'api-task-uuid-c',
        relation_type: 'blocks',
      }),
    );
    fireEvent.click(screen.getByText('Desfazer'));
    await screen.findByText('Alteração desfeita.');
    expect(rows).toEqual([]);
  });
  it('nomeia tag compartilhada e não declara sinais automaticamente', async () => {
    const request = vi.fn(async (_action: string, _input: Record<string, unknown>) => []);
    render(<Editor request={request} mode="tags" />);
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(request.mock.calls.map(([name]) => name)).toEqual(['listRelations', 'listConstellations']);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'alpha' } });
    fireEvent.change(screen.getByLabelText('Nome no mapa'), { target: { value: 'Caminhos' } });
    fireEvent.click(screen.getByText('Nomear constelação'));
    await screen.findByText('Alteração salva no Bordo.');
    await waitFor(() => expect(screen.queryByText('Atualizando vínculos…')).toBeNull());
    expect(request).toHaveBeenCalledWith('setConstellation', {
      tag: 'alpha',
      name: 'Caminhos',
      state: 'declared',
    });
  });
  it('rejeita, reativa e exige confirmação antes de remover um vínculo existente', async () => {
    let rows = [
      {
        id: 'rel',
        source_id: 'uuid-a',
        target_id: 'uuid-b',
        relation_type: 'uses',
        state: 'declared',
        metadata: { evidence: ['Revisão'] },
      },
    ];
    const request = vi.fn(async (action: string, input: Record<string, unknown>, id?: string) => {
      if (action === 'listRelations') return rows;
      if (action === 'listConstellations') return [];
      if (action === 'updateRelation' && id === 'rel') {
        rows = rows.map((row) => ({ ...row, ...input }));
        return rows[0];
      }
      if (action === 'deleteRelation' && id === 'rel') {
        rows = [];
        return {};
      }
      throw Error();
    });
    const choose = async () =>
      fireEvent.click(await screen.findByRole('button', { name: /Bromo usa Outra/ }));
    render(<Editor request={request} />);
    await choose();
    expect((screen.getByLabelText('Justificativa') as HTMLTextAreaElement).value).toBe('Revisão');
    fireEvent.click(screen.getByRole('button', { name: 'Rejeitar' }));
    await screen.findByText('Rejeitado');
    expect(rows[0]?.state).toBe('rejected');
    fireEvent.click(screen.getByRole('button', { name: 'Declarar relação' }));
    await screen.findByText('Salvar justificativa');
    expect(rows[0]?.state).toBe('declared');
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    expect(rows.length).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
    await screen.findByText('Registro removido.');
    expect(rows).toEqual([]);
  });
  it('deixa os controles desativados se a API não responde', async () => {
    render(
      <Editor
        request={async () => {
          throw Error();
        }}
      />,
    );
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Destino').closest('fieldset')?.disabled).toBe(true);
  });
  it('aplica os IDs locais em toda a cena da data, inclusive nas ilhas', async () => {
    const request = vi.fn(async (action: string) =>
      action === 'graph'
        ? {
            meta: { at: '2026-06-20' },
            nodes: [{ id: 'uuid-c', project_id: 'uuid-a' }],
            edges: [{ source: 'uuid-a', target: 'uuid-c' }],
            groups: [{ top: ['uuid-a'], members: ['uuid-a'] }],
            constellations: [{ members: ['uuid-a'] }],
          }
        : [],
    );
    const { result } = renderHook(() => useAtlasApi(request, projects, tasks, '2026-06-20', false));
    await waitFor(() =>
      expect(result.current.historical).toMatchObject({
        nodes: [{ id: 'api-task-uuid-c', project_id: 'mac-local' }],
        edges: [{ source: 'mac-local', target: 'api-task-uuid-c' }],
        groups: [{ top: ['mac-local'], members: ['mac-local'] }],
        constellations: [{ members: ['mac-local'] }],
      }),
    );
  });
});
