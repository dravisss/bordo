import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { achaTema, focusAtlas, impactOf, markAtlasDay, observeAtlas } from '@bordo/atlas';
import { impactoNoMapa } from '../../../packages/atlas/src/vilas/impacto';
import { mapaEmTexto, publicaMapa } from '../../../packages/atlas/src/vilas/conversa';
import { executeAtlasAction, executeAtlasTheme } from '../src/features/chat/atlasActions';
import { followLocalRequest } from '../src/features/chat/WorkPanel';
import { useBordoStore as store } from '../src/store/useBordoStore';
import * as bridge from '../src/bridge/client';
import { SEED_DATASET } from '../src/data/seedDataset';

const mapa = {
  territorios: [
    { id: 'cat:P', nome: 'Pesquisa', tema: 'neve' as const, escolhido: null, projetos: ['a', 'b'] },
    { id: 'jogos', nome: 'Jogos', tema: 'cogumelos' as const, escolhido: 'cogumelos', projetos: ['x'] },
    { id: 'cat:A', nome: 'Pesquisa aplicada', tema: 'selva' as const, escolhido: null, projetos: ['c'] },
  ],
  projeto: 'a',
  territorio: null,
};
const escolha = () =>
  (store.getState().dataset as { atlasThemes?: Record<string, string> }).atlasThemes ?? {};
let pedidos: Array<Parameters<typeof focusAtlas>[0]> = [];
let para = () => {};

beforeEach(() => {
  const data = structuredClone(SEED_DATASET);
  data.projects = ['a', 'b', 'c', 'x'].map((id) => ({
    ...data.projects[0]!,
    id,
    name: `Projeto ${id}`,
    private: id === 'x',
  }));
  data.tasks = [];
  store.setState({ dataset: data, view: 'atlas', assistantOpen: true });
  publicaMapa(mapa);
  pedidos = [];
  para = observeAtlas((s) => pedidos.push(s));
});
afterEach(() => {
  para();
  publicaMapa(null);
  markAtlasDay(null);
  vi.restoreAllMocks();
  store.setState(store.getInitialState(), true);
});
const dados = () => store.getState().dataset;

describe('focar pela conversa', () => {
  it('mostra vários projetos nas vilas e recusa quem está fora do escopo', async () => {
    const foca = (projectIds: string[], escopo: string[] = []) =>
      executeAtlasAction({ op: 'focusAtlas', args: { projectIds } }, dados(), escopo);
    await expect(foca(['a', 'x'])).rejects.toThrow('escopo');
    await expect(foca(['a', 'b'], ['a'])).rejects.toThrow('escopo');
    expect(pedidos).toEqual([]);
    expect(await foca(['a', 'b'])).toContain('2 projetos · Projeto a, Projeto b');
    expect(pedidos.at(-1)).toMatchObject({ group: ['a', 'b'], vilas: true, at: null });
  });
  it('acha o território pelo nome, sem adivinhar', async () => {
    const foca = (territory: string) =>
      executeAtlasAction({ op: 'focusAtlas', args: { territory } }, dados(), []);
    await foca('pesquisa');
    expect(pedidos.at(-1)).toMatchObject({ territory: 'cat:P' });
    await expect(foca('pesq')).rejects.toThrow('Mais de um território');
    await expect(foca('Marte')).rejects.toThrow('Não há território');
    await expect(foca('Jogos')).rejects.toThrow('escopo');
  });
  it('abre sozinho depois da resposta e guarda o recibo', async () => {
    const p = { id: 'p', op: 'focusAtlas', args: { projectIds: ['a', 'b'] }, scope: [], direct: true };
    const m = { id: 'm', role: 'assistant' as const, text: 'ok', createdAt: '', proposals: [p] };
    const room = { ...store.getState().assistantRoom, messages: [m] };
    store.setState({ assistantRoom: room });
    await followLocalRequest(room, m);
    expect(pedidos).toHaveLength(1);
    expect(store.getState().assistantRoom.messages[0]!.proposals![0]!.receipt).toContain('2 projetos');
  });
  it('o assistente só recebe territórios e projetos permitidos', () => {
    const t = mapaEmTexto(new Set(['a']), (id) => 'Projeto ' + id);
    expect(t).toContain('Pesquisa (Neve)');
    expect(t).toContain('Projeto a (a)');
    expect(t).not.toContain('Jogos');
  });
});

describe('trocar tema pela conversa', () => {
  it('troca, guarda a volta e desfaz', async () => {
    const undo = vi.fn();
    expect(
      await executeAtlasTheme({ territory: 'Pesquisa', theme: 'pirata' }, dados(), [], false, undo),
    ).toBe('Pesquisa · tema Ilha pirata');
    expect(escolha()).toEqual({ 'cat:P': 'pirata' });
    const volta = undo.mock.calls[0]![0];
    await executeAtlasTheme(volta, dados(), [], true);
    expect(escolha()).toEqual({});
  });
  it('não desfaz por cima de uma troca mais nova', async () => {
    const undo = vi.fn();
    await executeAtlasTheme({ projectId: 'a', theme: 'pirata' }, dados(), [], false, undo);
    store.setState({ dataset: { ...dados(), atlasThemes: { 'cat:P': 'savana' } } as never });
    await expect(executeAtlasTheme(undo.mock.calls[0]![0], dados(), [], true)).rejects.toThrow('mudou');
    expect(escolha()).toEqual({ 'cat:P': 'savana' });
  });
  it('recusa tema inexistente, território fora do escopo e campos estranhos', async () => {
    const troca = (args: Record<string, unknown>, escopo: string[] = []) =>
      executeAtlasTheme(args, dados(), escopo, false);
    await expect(troca({ territory: 'Pesquisa', theme: 'roxo' })).rejects.toThrow('não existe');
    await expect(troca({ territory: 'Jogos', theme: 'neve' })).rejects.toThrow('escopo');
    await expect(troca({ territory: 'Pesquisa', theme: 'dunas' }, ['c'])).rejects.toThrow('escopo');
    await expect(troca({ territory: 'Pesquisa', theme: 'dunas', expected: 'x' })).rejects.toThrow(
      'inesperados',
    );
    expect(escolha()).toEqual({});
  });
  it('se o Mac não grava, nada muda', async () => {
    vi.spyOn(bridge, 'isNativeHost').mockReturnValue(true);
    vi.spyOn(bridge, 'invokeNative').mockResolvedValue({ ok: false });
    await expect(
      executeAtlasTheme({ territory: 'Pesquisa', theme: 'dunas' }, dados(), [], false),
    ).rejects.toThrow('não confirmou');
    expect(escolha()).toEqual({});
  });
  it('aceita nome com ou sem acento e a volta ao automático', () => {
    expect(achaTema('Vulcao')).toBe('vulcao');
    expect(achaTema('Campos de Chá')).toBe('cha');
    expect(achaTema('automático')).toBeNull();
  });
});

describe('impacto nas vilas', () => {
  const e = (source: string, target: string, type = 'blocks', origin = 'declared') => ({
    source,
    target,
    type,
    origin,
  });
  const de: Record<string, string> = { a: 'a', b: 'b', c: 'c', d: 'd', a1: 'a', a2: 'a', b1: 'b', c1: 'c' };
  const tudo = new Set(Object.keys(de));
  it('sobe as cadeias entre tarefas para os projetos delas, sem repetir', () => {
    const r = impactOf(
      'a',
      ['a1', 'a2'],
      [e('a1', 'a2'), e('a2', 'b1'), e('b1', 'c1'), e('a', 'd', 'derived', 'derived')],
      tudo,
    );
    expect(r.paths.map((p) => p.ids)).toEqual([['a1', 'a2', 'b1', 'c1']]);
    expect(impactoNoMapa('a', r, (id) => de[id])).toEqual({
      centro: 'a',
      bloqueios: [
        { a: 'a', b: 'b' },
        { a: 'b', b: 'c' },
      ],
      bloqueados: ['b', 'c'],
      sinais: ['d'],
    });
  });
  it('sinal não vira bloqueio', () => {
    const r = impactOf('a', [], [e('a', 'b', 'blocks', 'derived')], tudo);
    expect(impactoNoMapa('a', r, (id) => de[id])).toMatchObject({
      bloqueios: [],
      bloqueados: [],
      sinais: ['b'],
    });
  });
});
