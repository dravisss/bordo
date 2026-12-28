import React from 'react';
import { Compass, X } from 'lucide-react';
import type { Project, SessionRecord } from '@bordo/domain';
import { Button } from '@bordo/ui';
import type { GraphEdge, GraphResult } from './original/types';

export type NeighborRequest = (projectId: string, validAt?: string) => Promise<unknown>;

interface Neighbor {
  source: string;
  target: string;
  sourceSession: string;
  targetSession: string;
  topics: string[];
  at: string;
}
interface Connection {
  edge: GraphEdge;
  project: Project;
  from: SessionRecord;
  to: SessionRecord;
  topics: string[];
}

function unique<T>(items: T[], key: (item: T) => string) {
  const index = new Map<string, T | undefined>();
  for (const item of items) {
    const id = key(item);
    index.set(id, index.has(id) ? undefined : item);
  }
  return index;
}

// Resolve every endpoint against the latest authorized snapshot, not the response alone.
export function resolveConnections(
  graph: GraphResult,
  projects: Project[],
  sessions: SessionRecord[],
  sourceId: string,
  links: unknown[],
  validAt?: string,
) {
  const projectById = unique(projects, (p) => p.id);
  const sessionByUid = unique(sessions, (s) => s.uid);
  const visible = new Set(graph.nodes.filter((n) => n.type === 'project').map((n) => n.id));
  const cutoff = validAt ? Date.parse(validAt) : Date.now();
  const allowed = (id: string) => {
    const project = projectById.get(id);
    return project && project.private === false && project.status !== 'archived' && visible.has(id)
      ? project
      : undefined;
  };
  const live = (uid: string, projectId: string) => {
    const s = sessionByUid.get(uid);
    return s && !s.archived && s.projectId === projectId && Date.parse(s.updatedAt) <= cutoff
      ? s
      : undefined;
  };
  const rows: Connection[] = [];
  if (!allowed(sourceId) || !sessions.some((s) => live(s.uid, sourceId)))
    return { eligible: false, rows };
  const included = new Set<string>();
  for (const raw of links) {
    if (rows.length >= 12) break;
    if (!raw || typeof raw !== 'object') continue;
    const link = raw as Neighbor;
    if (
      link.source !== sourceId ||
      link.target === sourceId ||
      included.has(link.target) ||
      typeof link.at !== 'string' ||
      !(Date.parse(link.at) <= cutoff) ||
      !Array.isArray(link.topics)
    )
      continue;
    const project = allowed(link.target);
    const from = live(link.sourceSession, sourceId);
    const to = live(link.targetSession, link.target);
    if (!project || !from || !to) continue;
    const topics = [
      ...new Set(link.topics.filter((t) => typeof t === 'string' && t.trim() && t.length <= 100)),
    ].slice(0, 5);
    if (!topics.length) continue;
    const edge: GraphEdge = {
      id: 'memory-topic:' + encodeURIComponent(sourceId) + ':' + encodeURIComponent(project.id),
      source: sourceId,
      target: project.id,
      type: 'tema_em_comum',
      origin: 'derived',
      weight: 1,
      evidence: topics,
      kinds: ['shared_topics'],
      relation_id: null,
      created_at: link.at,
    };
    rows.push({ edge, project, from, to, topics });
    included.add(link.target);
  }
  return { eligible: true, rows };
}

type Snapshot = {
  scope: string;
  pending?: boolean;
  error?: boolean;
  links?: unknown[];
  coverage?: string;
};

export function useTopicLayer(
  scope: string,
  projectId: string | undefined,
  validAt: string | undefined,
  graph: GraphResult,
  projects: Project[],
  sessions: SessionRecord[],
  request?: NeighborRequest,
  onOpenSession?: (session: SessionRecord) => void,
) {
  const [snapshot, setSnapshot] = React.useState<Snapshot>();
  const [openId, setOpenId] = React.useState<string>();
  const seq = React.useRef(0);
  const active = snapshot?.scope === scope ? snapshot : undefined;
  const { eligible, rows } = React.useMemo(
    () =>
      request && projectId
        ? resolveConnections(graph, projects, sessions, projectId, active?.links ?? [], validAt)
        : { eligible: false, rows: [] },
    [graph, projects, sessions, projectId, validAt, active?.links, request],
  );
  const close = React.useCallback(() => {
    seq.current++;
    setSnapshot(undefined);
    setOpenId(undefined);
  }, []);
  React.useLayoutEffect(() => {
    close();
    return () => {
      seq.current++;
    };
  }, [scope, eligible, close]);

  const inspect = async () => {
    if (!request || !projectId || !eligible) return;
    const ticket = ++seq.current;
    setSnapshot({ scope, pending: true });
    try {
      const result = (await request(projectId, validAt)) as {
        links?: unknown[];
        coverage?: string;
        error?: unknown;
      } | null;
      if (ticket !== seq.current) return;
      if (!result || result.error || !Array.isArray(result.links)) throw Error();
      setSnapshot({
        scope,
        links: result.links,
        coverage: typeof result.coverage === 'string' ? result.coverage : undefined,
      });
    } catch {
      if (ticket === seq.current) setSnapshot({ scope, error: true });
    }
  };

  const projected = React.useMemo(
    () => (rows.length ? { ...graph, edges: [...graph.edges, ...rows.map((row) => row.edge)] } : graph),
    [graph, rows],
  );
  const highlight = rows.find((row) => row.edge.id === openId)?.edge.id;
  const detailRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    if (highlight) detailRef.current?.scrollIntoView({ block: 'nearest' });
  }, [highlight]);
  const select = (id: string) => {
    if (!rows.some((row) => row.edge.id === id)) return false;
    setOpenId((current) => (current === id ? undefined : id));
    return true;
  };
  const panel = eligible && (
    <section
      aria-label="Conexões temáticas"
      className="mb-3 space-y-2 border-b border-line pb-3 text-xs"
    >
      {!active ? (
        <Button
          size="sm"
          onClick={inspect}
          title="Comparar temas de sessões em outros projetos neste Mac"
        >
          <Compass size={14} /> Consultar conexões
        </Button>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <strong>Temas em comum</strong>
            <Button size="sm" variant="ghost" aria-label="Fechar conexões" onClick={close}>
              <X size={14} />
            </Button>
          </div>
          <div role="status" className="leading-relaxed text-ink-quiet">
            {active.pending
              ? 'Comparando sessões no Mac…'
              : active.error
                ? 'A consulta local não respondeu.'
                : !rows.length
                  ? 'Nenhuma conexão com fontes disponíveis neste recorte.'
                  : 'Selecione uma linha tracejada ou um projeto para conferir as duas sessões.'}
          </div>
          {active.error && (
            <Button size="sm" onClick={inspect}>
              Tentar de novo
            </Button>
          )}
          {rows.length > 0 && active.coverage && <p className="text-ink-quiet">{active.coverage}</p>}
          {rows.map(({ edge, project, topics, from, to }) => (
            <div
              key={edge.id}
              ref={highlight === edge.id ? detailRef : undefined}
              className="rounded-md border border-line-soft"
            >
              <button
                type="button"
                aria-expanded={highlight === edge.id}
                onClick={() => select(edge.id)}
                className="w-full cursor-pointer space-y-1 rounded-md p-2 text-left hover:bg-paper-hover aria-expanded:bg-moss-wash"
              >
                <strong className="block text-ink">{project.name}</strong>
                <span className="block text-ink-soft">{topics.join(' · ')}</span>
              </button>
              {highlight === edge.id && (
                <div className="divide-y divide-line-soft px-2">
                  {[from, to].map((session) => (
                    <button
                      key={session.uid}
                      type="button"
                      disabled={!onOpenSession}
                      className="w-full cursor-pointer py-2 text-left hover:underline"
                      onClick={() => onOpenSession?.(session)}
                    >
                      <span className="block text-ink-quiet">
                        {session.projectName} · {session.tool} · {session.updatedAt.slice(0, 10)}
                      </span>
                      <span className="block line-clamp-2 text-moss">
                        {session.title || 'Abrir sessão'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </>
      )}
    </section>
  );
  return { projected, panel, highlight, select, active: rows.length > 0 };
}
