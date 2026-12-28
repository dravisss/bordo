import type { BordoDataset } from '@bordo/domain';
import { focusAtlas, impactPaths, impactReport, atlasDay, type ImpactEdge } from '@bordo/atlas';
import { invokeNative } from '../../bridge/client';
import { useBordoStore } from '../../store/useBordoStore';
export { isAtlasHistorical } from '@bordo/atlas';

type Snapshot = {
  nodes: { id: string; title: string }[];
  edges: ImpactEdge[];
  meta: { at?: string; approximate?: boolean };
};

export async function executeAtlasAction(
  { op, args }: { op: string; args: Record<string, unknown> },
  data: BordoDataset,
  scope: string[],
) {
  const initial = useBordoStore.getState();
  const projects = data.projects.filter((p) => !p.private && (!scope.length || scope.includes(p.id)));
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
    const impact = impactPaths(id as string, edges, new Set(names.keys()));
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
    store.busyRooms.some(id=>!initial.busyRooms.includes(id)) ||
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
