import type { BordoDataset } from '@bordo/domain';
import {
  achaTema,
  achaTerritorio,
  esperaMapa,
  focusAtlas,
  impactOf,
  impactReport,
  mapaNaTela,
  atlasDay,
  nomeDoTema,
  type ImpactEdge,
} from '@bordo/atlas';
import { invokeNative } from '../../bridge/client';
import { saveAtlasChoice, useBordoStore, type RealDataset } from '../../store/useBordoStore';
export { isAtlasHistorical } from '@bordo/atlas';

type Snapshot = {
  nodes: { id: string; title: string }[];
  edges: ImpactEdge[];
  meta: { at?: string; approximate?: boolean };
};

type Args = Record<string, unknown>;
const only = (args: Args, keys: string[]) => {
  if (Object.keys(args).some((k) => !keys.includes(k)))
    throw Error('Proposta com campos inesperados. Peça uma nova consulta.');
};
const visible = (data: BordoDataset, scope: string[]) =>
  data.projects.filter((p) => !p.private && (!scope.length || scope.includes(p.id)));

/** Vários projetos de uma vez, ou um território: só as vilas mostram. */
async function focusMany(args: Args, data: BordoDataset, scope: string[]) {
  const projects = visible(data, scope);
  const open = (extra: { group?: string[]; territory?: string }) => {
    focusAtlas({ id: '', at: null, allowed: [], impact: false, vilas: true, ...extra });
    const store = useBordoStore.getState();
    store.navigate('atlas');
    store.setAssistantOpen(false);
  };
  if (args.territory !== undefined) {
    only(args, ['territory']);
    const initial = useBordoStore.getState();
    // sem o mapa aberto não há como conferir o nome: abre as vilas antes
    const g = achaTerritorio(mapaNaTela() ?? (open({}), await esperaMapa()), args.territory);
    if (!g.projetos.some((id) => projects.some((p) => p.id === id)))
      throw Error('Esse território não tem projetos neste escopo.');
    if (
      useBordoStore.getState().view !== 'atlas' ||
      useBordoStore.getState().activeRoomId !== initial.activeRoomId
    )
      throw Error('A seleção mudou. Abra novamente o Atlas quando quiser retomar.');
    open({ territory: g.id });
    return `Vilas · ${g.nome} · ${g.projetos.length} ${g.projetos.length === 1 ? 'projeto' : 'projetos'}`;
  }
  only(args, ['projectIds']);
  const ids = Array.isArray(args.projectIds) ? [...new Set(args.projectIds)] : [];
  const chosen = ids.map((id) => projects.find((p) => p.id === id));
  if (ids.length < 2 || ids.length > 12 || chosen.some((p) => !p))
    throw Error('Escolha de 2 a 12 projetos deste escopo.');
  open({ group: ids as string[] });
  return `Vilas · ${ids.length} projetos · ${chosen.map((p) => p!.name).join(', ')}`;
}

/** Troca o tema de um território. Só roda depois da confirmação da pessoa; devolve o que falta para desfazer. */
export async function executeAtlasTheme(
  args: Args,
  data: BordoDataset,
  scope: string[],
  undoing: boolean,
  onUndo?: (args: Args) => void,
) {
  only(args, undoing ? ['territory', 'theme', 'expected'] : ['territory', 'projectId', 'theme']);
  const theme = achaTema(args.theme);
  const projects = visible(data, scope);
  const show = (territory?: string) =>
    focusAtlas({ id: '', at: null, allowed: [], impact: false, vilas: true, territory });
  let map = mapaNaTela();
  if (!map) {
    show();
    useBordoStore.getState().navigate('atlas');
    map = await esperaMapa();
  }
  const g =
    args.projectId !== undefined
      ? map.territorios.find((t) => t.projetos.includes(args.projectId as string))
      : achaTerritorio(map, args.territory);
  if (!g) throw Error('Esse projeto não está em um território com tema.');
  if (!g.projetos.some((id) => projects.some((p) => p.id === id)))
    throw Error('Esse território não tem projetos neste escopo.');
  const saved = () => (useBordoStore.getState().dataset as RealDataset).atlasThemes?.[g.id] ?? null;
  const before = saved();
  if (undoing && before !== achaTema(args.expected))
    throw Error('O tema mudou depois desta ação. Troque pelo mapa ou peça de novo.');
  if (before === theme) {
    show(g.id);
    return `${g.nome} já está com o tema ${nomeDoTema(theme)}.`;
  }
  await saveAtlasChoice('atlasThemes', g.id, theme);
  if (saved() !== theme) throw Error('O Bordo não confirmou o tema.');
  onUndo?.({ territory: g.id, theme: before ?? 'automatico', expected: theme ?? 'automatico' });
  show(g.id);
  return `${g.nome} · tema ${nomeDoTema(theme)}`;
}

export async function executeAtlasAction(
  { op, args }: { op: string; args: Record<string, unknown> },
  data: BordoDataset,
  scope: string[],
) {
  if (op === 'focusAtlas' && (args.projectIds !== undefined || args.territory !== undefined))
    return focusMany(args, data, scope);
  const initial = useBordoStore.getState();
  const projects = visible(data, scope);
  const projectIds = new Set(projects.map((p) => p.id));
  const tasks = data.tasks.filter((t) => t.projectId && projectIds.has(t.projectId));
  const identity = new Map<string, string>(),
    titles = new Map<string, string>();
  for (const p of projects) {
    titles.set(p.id, p.name);
    if (p.apiId) identity.set(p.apiId, p.id);
  }
  for (const t of tasks) {
    titles.set(t.id, t.title);
    if (t.id.startsWith('api-task-')) identity.set(t.id.slice(9), t.id);
  }
  const local = (id: string) => identity.get(id) ?? id;
  const id = args.taskId ?? args.projectId;
  if (
    (op !== 'focusAtlas' && op !== 'atlasImpact') ||
    typeof id !== 'string' ||
    !titles.has(id) ||
    (args.taskId && args.projectId && tasks.find((t) => t.id === id)?.projectId !== args.projectId)
  )
    throw Error('Escolha uma tarefa ou um projeto neste escopo.');
  const at = atlasDay(args.at);
  const compare = args.compareAt === undefined ? undefined : atlasDay(args.compareAt);
  async function read(day: string | null) {
    const res = await invokeNative<{ ok: boolean; result: Snapshot }>(
      'bordoApi',
      { action: 'graph', input: { tasks: 'open', ...(day ? { at: day } : {}) } },
      25000,
    );
    const graph = res?.ok && (!day || res.result?.meta?.at) ? res.result : undefined;
    const names = new Map<string, string>();
    const edges: ImpactEdge[] = [];
    if (graph) {
      for (const node of graph.nodes) {
        const key = local(node.id);
        if (titles.has(key)) names.set(key, node.title);
      }
      for (const edge of graph.edges)
        edges.push({ ...edge, source: local(edge.source), target: local(edge.target) });
    } else {
      const before = (instant: string) => !day || Date.parse(instant) <= Date.parse(day + 'T23:59:59.999');
      for (const row of [
        ...projects.filter((p) => p.status !== 'archived'),
        ...tasks.filter((t) => t.status !== 'completed'),
      ])
        if (before(row.createdAt)) names.set(row.id, titles.get(row.id)!);
      for (const e of data.memoryEdges)
        if (before(e.createdAt))
          edges.push({
            source: local(e.source),
            target: local(e.target),
            origin: e.origin,
            type: e.type === 'relates_to' ? e.label : e.type,
            evidence: e.evidence,
          });
    }
    const status = graph
      ? graph.meta.approximate
        ? 'Reconstrução aproximada da API'
        : 'Registros da API'
      : 'Estimativa do índice local';
    const header = (day ?? 'Hoje') + ' · ' + status;
    if (!names.has(id as string)) return header + ' · Item ausente neste recorte.';
    if (op === 'focusAtlas' && compare === undefined) return header + ' · ' + names.get(id as string);
    const inside = tasks.filter((t) => t.projectId === id && names.has(t.id)).map((t) => t.id);
    const impact = impactOf(id as string, inside, edges, new Set(names.keys()));
    return header + '\n' + impactReport(impact, (key) => names.get(key) ?? key);
  }
  const primary = await read(at);
  const second = compare !== undefined ? await read(compare) : undefined;
  const store = useBordoStore.getState();
  if (
    store.history !== initial.history ||
    store.view !== initial.view ||
    store.selectedProjectId !== initial.selectedProjectId ||
    store.activeRoomId !== initial.activeRoomId ||
    store.assistantOpen !== initial.assistantOpen ||
    store.activeSessionUid !== initial.activeSessionUid ||
    store.assistantContext !== initial.assistantContext ||
    store.busyRooms.some((id) => !initial.busyRooms.includes(id)) ||
    store.assistantRoom.projectIds !== initial.assistantRoom.projectIds ||
    store.focusedTaskId !== initial.focusedTaskId
  )
    throw Error('A seleção mudou. Abra novamente o Atlas quando quiser retomar.');
  const liveIds = new Set(
    store.dataset.projects.filter((p) => !p.private && projectIds.has(p.id)).map((p) => p.id),
  );
  if (
    liveIds.size !== projectIds.size ||
    tasks.some((t) => !store.dataset.tasks.some((x) => x.id === t.id && x.projectId === t.projectId))
  )
    throw Error('Os projetos ou tarefas mudaram. Consulte o Atlas novamente.');
  if (
    !store.dataset.projects.some(
      (p) => p.id === (tasks.find((t) => t.id === id)?.projectId ?? id) && !p.private,
    )
  )
    throw Error('O escopo mudou. Selecione novamente.');
  const text = [primary, second].filter(Boolean).join('\n\n');
  focusAtlas({
    id,
    at,
    comparison: second ? { id, at, text } : undefined,
    allowed: [...titles.keys()],
    impact: op === 'atlasImpact' || compare !== undefined,
  });
  store.navigate('atlas');
  store.setAssistantOpen(false);
  return text;
}
