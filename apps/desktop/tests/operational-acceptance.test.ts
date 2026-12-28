import { it, vi, expect, afterEach } from 'vitest';
import { SEED_DATASET } from '../src/data/seedDataset';
import { useBordoStore as store } from '../src/store/useBordoStore';
import * as bridge from '../src/bridge/client';
import { preference } from '../src/features/chat/preferences';
import { newAssistant } from '../src/features/chat/turns';
const initial = store.getInitialState(),
  get = store.getState;
afterEach(() => {
  vi.restoreAllMocks();
  store.setState(initial, true);
});
it('fixa a seleção do turno e não transfere a preferência ao mudar de projeto', async () => {
  const data = structuredClone(SEED_DATASET),
    [p, q] = data.projects;
  if (!p || !q) throw Error('São necessários dois projetos.');
  data.memoryFacts.push({
    ...data.memoryFacts[0]!,
    id: 'rule-' + p.id,
    projectId: p.id,
    detail: 'MARCADOR-LOCAL',
  });
  store.setState({
    dataset: data,
    assistantRoom: { ...newAssistant(), projectIds: [p.id], scopeMode: 'projects' },
    assistantContext: 'TRECHO-APROVADO',
    selectedProjectId: p.id,
  });
  const turns = vi
    .spyOn(bridge, 'runAgentTurn')
    .mockResolvedValue({ text: 'resposta', originSessionId: 'sid' });
  const pending = get().sendAssistantMessage('Explique isso');
  get().navigate('project', { projectId: q.id });
  await pending;
  expect(turns.mock.calls[0]![0].project?.id).toBe(p.id);
  expect(turns.mock.calls[0]![0].prompt).toContain('TRECHO-APROVADO');
  expect(turns.mock.calls[0]![0].prompt).toContain('MARCADOR-LOCAL');
  get().updateRoomConfig('assistant', { projectIds: [q.id] });
  await get().sendAssistantMessage('E este?');
  expect(turns.mock.calls[1]![0].session).toBeUndefined();
  expect(turns.mock.calls[1]![0].prompt).not.toMatch(/MARCADOR-LOCAL|TRECHO-APROVADO/);
});
it('separa disponibilidade de login e quantidade observada sem mudar permissões', async () => {
  const data = structuredClone(SEED_DATASET);
  data.sessions = data.sessions.filter((s) => s.tool !== 'Claude');
  store.setState({ dataset: data });
  vi.spyOn(bridge, 'loadRealDataset').mockResolvedValue(data);
  vi.spyOn(bridge, 'checkClientHealth').mockResolvedValue({ claudeLoggedIn: 'yes' });
  const answer = await preference('diagnose', { agent: 'Claude' });
  expect(answer).toContain('0 sessões');
  expect(answer).toContain('Login da CLI: yes');
  await expect(preference('diagnose', { agent: 'desconhecido' })).rejects.toThrow();
});
it.each([
  'normal',
  'outra tela',
  'desktop',
  'sem referência',
  'mudou de projeto',
  'escrita',
  'privado',
  'dois destinos',
  'chat',
])('navegação por ferramenta · %s', async (scenario) => {
  const data = structuredClone(SEED_DATASET),
    [a, b] = data.projects;
  if (!a || !b) throw Error('Dois projetos necessários');
  const uid = 'claude:exata';
  data.sessions = [
    {
      ...data.sessions[0]!,
      id: 'exata',
      uid,
      tool: 'Claude',
      projectId: scenario === 'mudou de projeto' ? b.id : a.id,
    },
  ];
  if (scenario === 'privado') a.private = true;
  const room = newAssistant(),
    chat = scenario === 'chat';
  if (chat) room.id = 'test-chat';
  store.setState({
    dataset: data,
    assistantRoom: chat ? newAssistant() : room,
    assistantOpen: !chat,
    rooms: chat ? [room] : [],
    activeRoomId: room.id,
    selectedProjectId: b.id,
    view: chat ? 'chat' : 'project',
    activeSessionUid: null,
    sessionSearch: 'anterior',
    sessionScroll: 85,
  });
  const proposal = {
    direct: true,
    op: scenario === 'escrita' ? 'pin' : 'openSession',
    scope: [],
    id: 'op',
    args:
      scenario === 'escrita'
        ? { projectId: a.id, value: true }
        : { sessionUid: uid, ...(scenario === 'desktop' ? { desktop: true } : {}) },
  };
  const summary = vi.spyOn(bridge, 'summarizeSessionOnDemand').mockResolvedValue(null);
  const launch = vi
    .spyOn(bridge, 'openOriginThread')
    .mockResolvedValue({ confirmed: false, message: 'Não solicitado', at: 0 });
  vi.spyOn(bridge, 'runAgentTurn').mockResolvedValue({
    text: 'Resultado',
    proposals: scenario === 'dois destinos' ? [proposal, proposal] : [proposal],
    references:
      scenario === 'sem referência' ? [] : [{ kind: 'sessions', id: uid, projectId: a.id, label: 'Exata' }],
  });
  const pending = get().sendChatMessage(room.id, 'Abra a conversa que originou essa decisão.');
  if (scenario === 'outra tela') get().navigate('atlas');
  await pending;
  expect(summary).not.toHaveBeenCalled();
  expect(launch).not.toHaveBeenCalled();
  if (scenario === 'normal' || chat) {
    expect(get().activeSessionUid).toBe(uid);
    expect(get().selectedProjectId).toBe(a.id);
    expect((chat ? get().rooms[0] : get().assistantRoom)?.messages.at(-1)?.proposals?.[0]?.receipt).toContain(
      'Exata',
    );
    get().goBack();
    expect(get().sessionSearch).toBe('anterior');
    expect(get().sessionScroll).toBe(85);
    expect(get().view).toBe(chat ? 'chat' : 'project');
  } else {
    expect(get().activeSessionUid).toBeNull();
    expect(get().view).toBe(scenario === 'outra tela' ? 'atlas' : 'project');
  }
  expect(get().selectedProjectId).toBe(b.id);
});

it('aplica movimentos em lote e restaura sem apagar o histórico em uma repetição', async () => {
  const before = structuredClone(get().sidebarConfig);
  const data = { ...structuredClone(SEED_DATASET), sidebarConfig: before };
  vi.spyOn(bridge, 'loadRealDataset').mockImplementation(async () => structuredClone(data));
  const native = vi.spyOn(bridge, 'invokeNative').mockImplementation(async (op, body) => {
    expect(op).toBe('saveState');
    Object.assign(data, structuredClone(body?.patch));
    data.sidebarConfig = Object.fromEntries(
      Object.entries(data.sidebarConfig).reverse(),
    ) as bridge.SidebarConfig;
    return { ok: true };
  });
  await preference('sidebar', {
    changes: [
      { groupId: 'agents', direction: 'up' },
      { groupId: 'agents', itemId: 'skills', direction: 'up' },
      { groupId: 'archive', collapsed: true },
      { panel: 'right', open: true },
    ],
  });
  expect(get().sidebarConfig.groupOrder[1]).toBe('agents');
  expect(get().sidebarConfig.itemOrder.agents?.[0]).toBe('skills');
  expect(get().sidebarConfig.collapsed.archive).toBe(true);
  expect(get().rightOpen).toBe(true);
  await preference('sidebar', { groupId: 'archive', collapsed: true });
  expect(native).toHaveBeenCalledTimes(1);
  await preference('sidebarRestore', {});
  expect(get().sidebarConfig).toEqual(before);
  await expect(
    preference('sidebar', {
      changes: [
        { panel: 'right', open: true },
        { groupId: 'bad', collapsed: true },
      ],
    }),
  ).rejects.toThrow();
  expect(native).toHaveBeenCalledTimes(2);
});
it('preserva o modelo se inválido, em conflito ou sem confirmação', async () => {
  const before = get().preferences;
  const data = { ...structuredClone(SEED_DATASET), models: {} };
  vi.spyOn(bridge, 'loadRealDataset').mockResolvedValue(data);
  const native = vi
    .spyOn(bridge, 'invokeNative')
    .mockResolvedValueOnce({ conflict: true })
    .mockResolvedValue({ ok: true });
  await expect(preference('model', { agent: 'Claude', model: 'inexistente' })).rejects.toThrow();
  expect(native).not.toHaveBeenCalled();
  const a = { agent: 'Claude', model: 'haiku' };
  await expect(preference('model', a)).rejects.toThrow(/outra janela/);
  await expect(preference('model', a)).rejects.toThrow(/sem confirmação/);
  expect(get().preferences).toBe(before);
});
it('separa filtros, fontes físicas e índice sem expor a busca', async () => {
  const data = structuredClone(SEED_DATASET);
  data.sessions = [{ ...data.sessions[0]!, tool: 'Claude' }];
  store.setState({ dataset: data, sessionSearch: 'MARCADOR-PRIVADO' });
  vi.spyOn(bridge, 'loadRealDataset').mockResolvedValue(data);
  vi.spyOn(bridge, 'checkClientHealth').mockResolvedValue({ claudeLoggedIn: 'yes' });
  vi.spyOn(bridge, 'invokeNative').mockResolvedValue({
    result: { sources: 1, records: 7, checkedAt: data.generatedAt },
  });
  const msg = await preference('diagnose', { agent: 'Claude' });
  expect(msg).toContain('7 registros');
  expect(msg).toContain('0 após filtros');
  expect(msg).toContain('filtros ocultam');
  expect(msg).not.toContain('MARCADOR');
});
