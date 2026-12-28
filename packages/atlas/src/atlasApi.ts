import { observeRelations } from './impact';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Project, TaskItem } from '@bordo/domain';
import type { ConstellationRecord, GraphResult, Relation } from './original/types';

export type AtlasRequest = (
  action: string,
  input: Record<string, unknown>,
  id?: string,
) => Promise<unknown>;
export type Entity = { id: string; local: string; title: string; kind: 'project' | 'task'; tags: string[] };
export function apiEntities(projects: (Project & { apiId?: string })[], tasks: TaskItem[]): Entity[] {
  const names = new Map(projects.map((p) => [p.id, p.name]));
  const entities: Entity[] = [];
  for (const p of projects)
    if (p.apiId && p.status !== 'archived') {
      entities.push({ id: p.apiId, local: p.id, title: p.name, kind: 'project', tags: p.tags });
    }
  for (const t of tasks)
    if (t.id.startsWith('api-task-')) {
      entities.push({
        id: t.id.slice(9),
        local: t.id,
        title: t.title + ' · ' + (names.get(t.projectId ?? '') ?? 'Solta'),
        kind: 'task',
        tags: [],
      });
    }
  return entities.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
}

/** Histórico da API usa UUIDs. Mantenha as identidades locais até nas referências internas da cena. */
export function localGraph(g: GraphResult, local: Map<string, string>): GraphResult {
  const id = (key: string) => local.get(key) ?? key;
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, id: id(n.id), project_id: n.project_id ? id(n.project_id) : null })),
    edges: g.edges.map((e) => ({ ...e, source: id(e.source), target: id(e.target) })),
    groups: g.groups.map((group) => ({ ...group, members: group.members.map(id), top: group.top.map(id) })),
    constellations: g.constellations.map((c) => ({ ...c, members: c.members.map(id) })),
  };
}

export function useAtlasApi(
  request: AtlasRequest | undefined,
  projects: Project[],
  tasks: TaskItem[],
  day: string | null,
  playing: boolean,
) {
  const entities = useMemo(() => apiEntities(projects, tasks), [projects, tasks]);
  const local = useMemo(() => new Map(entities.map((e) => [e.id, e.local])), [entities]);
  const ref = useRef(request);
  ref.current = request;
  const enabled = !!request;
  const [revision, reload] = useState(0);
  useEffect(()=>observeRelations(()=>reload(i=>i+1)),[]);
  const [records, setRecords] = useState<{
    relations: Relation[];
    constellations: ConstellationRecord[];
  }>();
  const [status, setStatus] = useState<'loading' | 'offline' | 'ready'>(request ? 'loading' : 'offline');
  const [snapshot, setSnapshot] = useState<{ day: string; graph?: GraphResult }>();
  useEffect(() => {
    const call = ref.current;
    if (!call) {
      setStatus('offline');
      return;
    }
    let ignore = false;
    setStatus('loading');
    // Defer one tick to coalesce StrictMode re-mounts.
    const timer = window.setTimeout(async () => {
      try {
        const relations = await call('listRelations', {});
        if (ignore) return;
        const constellations = await call('listConstellations', {});
        if (ignore) return;
        if (!Array.isArray(relations) || !Array.isArray(constellations)) throw Error();
        setRecords({ relations, constellations });
        setStatus('ready');
      } catch {
        if (!ignore) setStatus('offline');
      }
    }, 0);
    return () => {
      ignore = true;
      window.clearTimeout(timer);
    };
  }, [enabled, revision]);

  useEffect(() => {
    const call = ref.current;
    setSnapshot(undefined);
    if (!day || !call || playing) return;
    let ignore = false;
    const timer = window.setTimeout(async () => {
      try {
        const g = (await call('graph', { at: day, tasks: 'open' })) as GraphResult;
        if (!g?.meta?.at || !Array.isArray(g.nodes) || !Array.isArray(g.groups)) throw Error();
        if (!ignore) setSnapshot({ day, graph: g });
      } catch {
        if (!ignore) setSnapshot({ day });
      }
    }, 220);
    return () => {
      ignore = true;
      window.clearTimeout(timer);
    };
  }, [day, playing, enabled, revision]);

  const historical = useMemo(
    () =>
      snapshot && snapshot.day === day && snapshot.graph && !playing
        ? localGraph(snapshot.graph, local)
        : undefined,
    [snapshot, day, local, playing],
  );
  const relations = useMemo(
    () =>
      records?.relations.map((r) => ({
        ...r,
        source_id: local.get(r.source_id) ?? r.source_id,
        target_id: local.get(r.target_id) ?? r.target_id,
      })),
    [records, local],
  );
  return {
    entities,
    records,
    status,
    relations,
    historical,
    loadingDay: enabled && !playing && snapshot?.day !== day,
    retry: () => reload((i) => i + 1),
  };
}
