import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { AtlasWorkspace } from '@bordo/atlas';
import { useBordoStore } from '../../store/useBordoStore';
import { SEED_DATASET } from '../../data/seedDataset';
import { newAssistant } from './turns';
import { MemoryInquiry } from './MemoryInquiry';

const initial = useBordoStore.getState();
const originalHost = window.webkit;
const evidence = {
  projectId: 'cardus', sessionId: 'hermes:cardus-perf-01', excerpt: 'Referência local de teste',
  source: 'Hermes', revision: 'abc123',
};
const reply = { answer: 'Resposta local de teste', evidence: [evidence] };
const onOpenSession = vi.fn();

function TestRoute() {
  const s = useBordoStore();
  return s.view === 'atlas' ? (
    <AtlasWorkspace projects={s.dataset.projects} sessions={s.dataset.sessions} tasks={s.dataset.tasks}
      memoryFacts={s.dataset.memoryFacts} memoryEdges={s.dataset.memoryEdges}
      selectedProjectId={s.selectedProjectId} onOpenMemory={vi.fn()} onOpenChat={vi.fn()}
      onOpenProject={vi.fn()} onOpenSession={onOpenSession} />
  ) : <MemoryInquiry room={s.assistantRoom} />;
}

function setup(response: unknown) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const room = { ...newAssistant(), projectIds: ['cardus'], scopeMode: 'projects' as const };
  useBordoStore.setState({
    dataset: structuredClone(SEED_DATASET), assistantRoom: room,
    selectedProjectId: 'bordo', view: 'now', assistantOpen: true,
  });
  const postMessage = vi.fn((payload: unknown) => {
    const {token} = payload as {token: string};
    window.__bordoNativeResolve?.(token, response);
  });
  window.webkit = { messageHandlers: { bordo: { postMessage } } };
  render(<TestRoute />);
  fireEvent.click(screen.getByLabelText('Consultar memória local do projeto'));
  fireEvent.change(screen.getByLabelText('Pergunta sobre o projeto'), { target: { value: '  Onde paramos?  ' } });
  fireEvent.click(screen.getByLabelText('Consultar memória'));
  return postMessage;
}

afterEach(() => {
  cleanup();
  window.webkit = originalHost;
  vi.restoreAllMocks();
  useBordoStore.setState(initial, true);
  onOpenSession.mockClear();
});

describe('Memória local do Assistente e do Chat', () => {
  it('usa o escopo da sala, aguarda o Atlas e abre a sessão pelo identificador completo', async () => {
    const host = setup(reply);
    await screen.findByText(reply.answer);
    expect(host).toHaveBeenCalledWith(expect.objectContaining({
      op: 'queryMemory', action: 'memory.query', projectId: 'cardus', query: 'Onde paramos?',
    }));
    fireEvent.click(screen.getByText('Abrir no Atlas'));
    const region = await screen.findByRole('region', { name: 'Evidência da memória' });
    expect(within(region).getByText(evidence.excerpt)).toBeTruthy();
    expect(useBordoStore.getState().assistantOpen).toBe(false);
    fireEvent.click(within(region).getByText('Abrir sessão no Bordo'));
    expect(onOpenSession).toHaveBeenCalledWith(expect.objectContaining({uid: evidence.sessionId}));
  });

  it('oculta a resposta toda se uma fonte cruza o limite do projeto', async () => {
    setup({ ...reply, evidence: [evidence, { ...evidence, sessionId: 'codex:bordo-atlas-02' }] });
    await screen.findByText(/Uma das fontes/);
    expect(screen.queryByText(reply.answer)).toBeNull();
    expect(screen.queryByText('Abrir no Atlas')).toBeNull();
  });

  it('revoga a resposta quando a visibilidade muda com o painel aberto', async () => {
    setup(reply);
    await screen.findByText(reply.answer);
    const dataset = useBordoStore.getState().dataset;
    act(() => useBordoStore.setState({dataset: {...dataset, projects: dataset.projects.map(p => ({...p, private: true}))}}));
    expect(screen.queryByText(reply.answer)).toBeNull();
    expect(screen.queryByText(evidence.excerpt)).toBeNull();
  });

  it('recusa uma resposta sem evidência', async () => {
    setup({...reply, evidence: []});
    await screen.findByText(/Sem fonte/);
    expect(screen.queryByText(reply.answer)).toBeNull();
  });
});

describe('Memória compartilhada', () => {
  const record = { ...evidence, kind: 'session', title: 'Sessão recuperada', recovered: true,
    sessionId: 'linked:exemplo', at: '2026-12-12T20:00:00Z' };
  function shared(ids: string[], records = [record]) {
    const data = structuredClone(SEED_DATASET);
    data.sessions = [];
    data.projects = data.projects.map(p => ({...p, private: false}));
    const room = { ...newAssistant(), projectIds: ids, scopeMode: 'projects' as const };
    useBordoStore.setState({dataset: data, assistantRoom: room, selectedProjectId: 'cardus', view: 'now'});
    const postMessage = vi.fn((raw: unknown) => {
      const payload = raw as {token: string; operation?: string};
      window.__bordoNativeResolve?.(payload.token, {
        answer: payload.operation==='get_thread_summary' ? 'Resumo da sessão' : 'Panorama local',
        records, evidence: ['structural-id'],
      });
    });
    window.webkit = {messageHandlers:{bordo:{postMessage}}};
    render(<TestRoute/>);
    fireEvent.click(screen.getByLabelText('Consultar memória local do projeto'));
    return postMessage;
  }

  it('recupera uma ficha sem sessão direta, navega pelo resumo e retorna à fonte', async () => {
    const host = shared(['cardus']);
    fireEvent.click(screen.getByText('Retomar'));
    await screen.findByText('Panorama local');
    expect(host).toHaveBeenCalledWith(expect.objectContaining({action:'knowledge.v1',operation:'get_handoff',projects:['cardus']}));
    fireEvent.click(screen.getByText('Ver resumo'));
    await screen.findByText('Resumo da sessão');
    expect(host).toHaveBeenCalledWith(expect.objectContaining({operation:'get_thread_summary',session_id:'linked:exemplo'}));
    fireEvent.click(screen.getByText('Voltar aos resultados'));
    expect(screen.getByText('Panorama local')).toBeTruthy();
    expect(screen.getByText('Abrir no Atlas')).toBeTruthy();
  });

  it('compara somente os projetos escolhidos e limpa o resultado na troca', async () => {
    const host = shared(['cardus','bordo']);
    const compare = screen.getByLabelText('Comparar com outro projeto');
    fireEvent.change(compare,{target:{value:'bordo'}});
    fireEvent.click(screen.getByText('Conexões'));
    await screen.findByText('Panorama local');
    expect(host).toHaveBeenCalledWith(expect.objectContaining({operation:'get_connections',projects:['cardus','bordo']}));
    fireEvent.change(compare,{target:{value:''}});
    expect(screen.queryByText('Panorama local')).toBeNull();
    fireEvent.change(screen.getByLabelText('Pergunta sobre o projeto'),{target:{value:'performance'}});
    fireEvent.click(screen.getByText('Busca semântica'));
    await screen.findByText('Panorama local');
    expect(host).toHaveBeenCalledWith(expect.objectContaining({operation:'semantic_search',projects:['cardus'],query:'performance'}));
  });

  it('bloqueia uma ligação cujo outro extremo não pertence à consulta', async () => {
    const cross = {...record,targetProjectId:'bordo'};
    shared(['cardus'],[cross]);
    fireEvent.click(screen.getByText('Panorama'));
    await screen.findByText(/Uma das fontes saiu/);
    expect(screen.queryByText('Panorama local')).toBeNull();
    expect(screen.queryByText(record.excerpt)).toBeNull();
  });
});
