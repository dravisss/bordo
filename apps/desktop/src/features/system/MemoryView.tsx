import { isWorkConversation } from '@bordo/domain';
import { useGraphHealth } from './useGraphHealth';
import React, { useMemo, useState } from 'react';
import { MemoryFactCard } from '@/components/memory/memory-fact-card';
import { MemoryLayerOverview } from '@/components/memory/memory-layer-overview';
import { MemoryTimeline, type MemoryEventKind } from '@/components/memory/memory-timeline';
import { MemoryProvenanceDrawer, type ProvenanceEvent } from '@/components/memory/memory-provenance-drawer';
import { MemoryConflictResolver } from '@/components/memory/memory-conflict-resolver';
import { Badge, Button, EmptyState, Frame, PillFilter } from '@bordo/ui';
import type { MemoryFact } from '@bordo/domain';
import { openQuickLook } from '../../bridge/client';
import { useBordoStore } from '../../store/useBordoStore';
import { HermesPanel } from './HermesPanel';

const kinds: Record<string, string> = {
  session: 'Sessão',
  commit: 'Commit',
  decision: 'Decisão',
  task: 'Tarefa',
  event: 'Evento',
  artifact: 'Entrega',
  edge: 'Relação',
  note: 'Nota',
  revision: 'Versão anterior',
  contradiction: 'Contradição',
  fact: 'Fato',
};
type Entry = {
  key: string;
  date: string;
  kind: string;
  project: string;
  title: string;
  source: string;
  detail?: string;
  action?: () => void;
};
const field = 'min-w-0 bg-card border border-line-input rounded-[5px] px-2.5 py-1.5 text-[13px]';
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
export function MemoryView() {
  const { dataset, selectedProjectId, registerDecision, navigate } = useBordoStore();
  const graph = useGraphHealth();
  const [projectId, choose] = useState(selectedProjectId ?? '');
  const [query, search] = useState('');
  const [kind, filter] = useState('');
  const [until, cut] = useState('');
  const [title, type] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'timeline' | 'graph'>('list');
  const [inspectedFact, setInspectedFact] = useState<MemoryFact | null>(null);
  const [resolvedConflicts, setResolvedConflicts] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('bordo:memory-resolved-conflicts') ?? '{}');
    } catch {
      return {};
    }
  });
  const [limit, more] = useState(32);
  const [links, setLinks] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('bordo:memory-links') ?? '{}');
    } catch {
      return {};
    }
  });
  const projects = useMemo(() => new Map(dataset.projects.map((p) => [p.id, p])), [dataset.projects]);
  const p = projects.get(projectId);
  const linked = links[projectId] ?? '';
  const lookup = (id: string) => projects.get(id)?.name ?? (id === 'global' ? 'Geral' : id);
  const date = until ? new Date(until + 'T23:59:59.999').getTime() : Infinity;
  const searchTerm = query.trim().toLowerCase();
  const entries = useMemo(() => {
    const out: Entry[] = dataset.memoryFacts.map((f) => ({
      key: 'fact:' + f.id,
      date: f.validFrom,
      project: f.projectId,
      title: f.title,
      kind: f.kind,
      source: f.source + ' · registrado em ' + fmt(f.recordedAt),
      detail: f.detail,
    }));
    for (const s of dataset.sessions.filter(isWorkConversation))
      out.push({
        key: 'session:' + s.uid,
        date: s.updatedAt,
        kind: 'session',
        project: s.projectId,
        title: s.title,
        source: s.tool,
        detail: s.preview,
        action: () => {
          useBordoStore.setState({ activeSessionUid: s.uid });
          navigate('sessions', { projectId: s.projectId });
        },
      });
    for (const t of dataset.tasks)
      out.push({
        key: 'task:' + t.id,
        date: t.updatedAt,
        project: t.projectId ?? 'global',
        kind: t.projectId ? 'task' : 'note',
        title: t.title,
        source: t.source ?? 'Bordo',
        detail:
          t.status === 'completed' ? 'Concluída' : t.status === 'doing' ? 'Em andamento' : 'Aberta',
        action: () =>
          t.projectId ? navigate('project', { projectId: t.projectId }) : navigate('notes'),
      });
    for (const d of dataset.deliverables)
      out.push({
        key: 'file:' + d.id,
        date: d.updatedAt,
        project: d.projectId,
        kind: 'artifact',
        title: d.title,
        source: d.kind,
        detail: d.path,
        action: () => openQuickLook(d.path),
      });
    dataset.memoryEdges.forEach((e, i) =>
      out.push({
        key: 'edge:' + i,
        date: e.createdAt,
        project: e.source,
        kind: 'edge',
        title: lookup(e.source) + ' → ' + lookup(e.target),
        source: e.origin === 'declared' ? 'Vínculo registrado' : 'Afinidade calculada',
        detail: e.label,
        action: () => navigate('atlas', { projectId: e.source }),
      }),
    );
    return out.sort((a, b) => b.date.localeCompare(a.date));
  }, [dataset, projects, navigate]);
  const includes = (id: string) => !p || id === p.id || id === linked;
  const filtered = entries.filter(
    (item) =>
      (includes(item.project) ||
        (item.kind === 'edge' &&
          includes(dataset.memoryEdges[Number(item.key.slice(5))]?.target ?? 'none'))) &&
      (!kind || item.kind === kind) &&
      (!until || Date.parse(item.date) <= date) &&
      (!searchTerm ||
        [item.title, item.source, item.detail, lookup(item.project)]
          .join(' ')
          .toLowerCase()
          .includes(searchTerm)),
  );
  const edges = dataset.memoryEdges.filter(
    (e) =>
      (includes(e.source) || includes(e.target)) &&
      (!until || Date.parse(e.createdAt) <= date) &&
      [lookup(e.source), lookup(e.target), e.label].join(' ').toLowerCase().includes(searchTerm),
  );
  const anchor = p ? (edges.some((e) => e.source === p.id || e.target === p.id) ? p.id : linked) : '';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between gap-2 items-center">
        <h1 className="font-editorial text-[30px] text-ink m-0">Memória temporal</h1>
        <div className="flex items-center gap-2">
          <Badge tone="neutral">{graph.label}</Badge>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigate('atlas', { projectId: projectId || null })}
          >
            Explorar grafo no Atlas ↗
          </Button>
        </div>
      </div>
      <MemoryLayerOverview
        layers={[
          {
            layer: 'session',
            factCount: dataset.sessions.filter(isWorkConversation).length,
            retention: 'local',
            note: 'conversas indexadas',
          },
          {
            layer: 'user',
            factCount: dataset.memoryFacts.length,
            retention: 'permanente',
            note: 'decisões e regras',
          },
          {
            layer: 'organization',
            factCount: dataset.memoryEdges.length,
            retention: 'grafo',
            note: 'relações entre projetos',
          },
        ]}
        onSelect={(layer) => {
          if (layer === 'session') {
            setViewMode('list');
            filter('session');
          } else if (layer === 'user') {
            setViewMode('timeline');
            filter('decision');
          } else if (layer === 'organization') {
            setViewMode('graph');
          }
        }}
      />
      <div className="flex flex-wrap gap-2 items-center">
        <select
          className={field + ' max-w-[280px]'}
          aria-label="Projeto da memória"
          value={projectId}
          onChange={(e) => {
            choose(e.target.value);
            more(32);
          }}
        >
          <option value="">Todos os projetos</option>
          {dataset.projects.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name} · {x.source === 'api' ? 'API' : 'Mac'}
            </option>
          ))}
        </select>
        <input
          type="search"
          className={field + ' flex-1'}
          value={query}
          aria-label="Buscar evidências"
          placeholder="Buscar evidências…"
          onChange={(e) => {
            search(e.target.value);
            more(32);
          }}
        />
        <label className="text-[12px]">
          Até <input type="date" className={field} value={until} onChange={(e) => cut(e.target.value)} />
        </label>
        {viewMode !== 'graph' && (
          <select
            aria-label="Tipo de evidência"
            className={field}
            value={kind}
            onChange={(e) => {
              filter(e.target.value);
              more(32);
            }}
          >
            <option value="">Todas as origens</option>
            {Object.entries(kinds).map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        )}
      </div>
      {p && (
        <div className="space-y-2">
          <form
            className="flex gap-2 flex-wrap items-center"
            onSubmit={(e) => {
              e.preventDefault();
              if (!title.trim()) return;
              registerDecision({
                projectId: p.id,
                title: title.trim(),
                detail: 'Decisão registrada na memória do projeto.',
                source: 'Registro manual',
              });
              type('');
              filter('decision');
              setViewMode('list');
              search('');
              cut('');
            }}
          >
            <input
              value={title}
              onChange={(e) => type(e.target.value)}
              className={field + ' flex-1'}
              placeholder={'Registrar decisão em ' + p.name + '…'}
              aria-label="Decisão"
            />
            <Button size="sm" type="submit" variant="primary" disabled={!title.trim()}>
              Registrar decisão
            </Button>
            <Button size="sm" onClick={() => navigate('atlas', { projectId: p.id })}>
              Abrir Atlas
            </Button>
            <Button
              size="sm"
              onClick={() => navigate('project', { projectId: p.id, tab: 'environment' })}
            >
              Ambiente
            </Button>
          </form>
          {p.root.startsWith('/') && (
            <details className="text-[13px]">
              <summary className="text-moss cursor-pointer">
                Análise do Hermes e vínculo com o acervo {linked ? '· ' + lookup(linked) : ''}
              </summary>
              <div className="py-3 space-y-3">
                <label>
                  Incluir no histórico local de {p.name}{' '}
                  <select
                    value={linked}
                    className={field + ' max-w-[320px]'}
                    onChange={(e) => {
                      const next = { ...links, [p.id]: e.target.value };
                      try {
                        localStorage.setItem('bordo:memory-links', JSON.stringify(next));
                        setLinks(next);
                      } catch {
                        useBordoStore.getState().notify('Vínculo não salvo.');
                      }
                    }}
                  >
                    <option value="">Sem vínculo adicional</option>
                    {dataset.projects
                      .filter((x) => x.source === 'api' && x.id !== p.id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                </label>
                <HermesPanel project={p} />
              </div>
            </details>
          )}
        </div>
      )}
      {(() => {
        const conflicts = dataset.memoryFacts.filter(
          (f) => f.contradictsId && !resolvedConflicts[f.id] && includes(f.projectId),
        );
        if (!conflicts.length) return null;
        return (
          <div className="space-y-2">
            {conflicts.slice(0, 2).map((incoming) => {
              const existing = dataset.memoryFacts.find((f) => f.id === incoming.contradictsId);
              if (!existing) return null;
              return (
                <MemoryConflictResolver
                  key={incoming.id}
                  existing={{
                    fact: existing.title,
                    confidence: 0.9,
                    source: existing.source,
                    timestamp: fmt(existing.validFrom),
                  }}
                  incoming={{
                    fact: incoming.title,
                    confidence: 0.85,
                    source: incoming.source,
                    timestamp: fmt(incoming.validFrom),
                  }}
                  onResolve={(resolution) => {
                    setResolvedConflicts((prev) => {
                      const next = { ...prev, [incoming.id]: true };
                      try {
                        localStorage.setItem('bordo:memory-resolved-conflicts', JSON.stringify(next));
                      } catch {}
                      return next;
                    });
                    void registerDecision({
                      projectId: incoming.projectId,
                      title:
                        resolution === 'delete-old'
                          ? `Mantida nova direção: ${incoming.title}`
                          : resolution === 'merge'
                            ? `Conciliado: ${existing.title} + ${incoming.title}`
                            : `Ambas mantidas em contexto: ${incoming.title}`,
                      detail: `Resolução de conflito (${resolution}) entre "${existing.title}" e "${incoming.title}".`,
                      source: 'Resolução de conflito · Memória',
                    });
                  }}
                />
              );
            })}
          </div>
        );
      })()}
      <div className="flex gap-2 items-center">
        <PillFilter active={viewMode === 'list'} onClick={() => setViewMode('list')}>
          Linha do tempo
        </PillFilter>
        <PillFilter active={viewMode === 'timeline'} onClick={() => setViewMode('timeline')}>
          Cronologia
        </PillFilter>
        <PillFilter active={viewMode === 'graph'} onClick={() => setViewMode('graph')}>
          Relações
        </PillFilter>
      </div>
      {viewMode === 'graph' ? (
        <Frame
          title="Conexões entre projetos"
          count={edges.length}
          subtitle="Escolha um projeto para seguir suas conexões. O Atlas mostra a distribuição espacial."
        >
          {edges.map((e, i) => (
            <div
              key={i}
              className="flex flex-wrap items-center justify-between text-[13px] gap-2 border-b border-line-soft py-2"
            >
              <button
                className="cursor-pointer text-moss hover:underline text-left flex-1 min-w-0 break-words"
                onClick={() => choose(e.source)}
              >
                {lookup(e.source)}
              </button>
              <div
                className="text-center flex-1 text-[12px] text-ink-quiet"
                title={JSON.stringify(e.evidence)}
              >
                <div>{e.label}</div>
                <svg
                  viewBox="0 0 150 14"
                  width="100%"
                  height="14"
                  aria-label={e.origin === 'declared' ? 'Vínculo registrado' : 'Afinidade calculada'}
                >
                  <path
                    d="M7 7 H143"
                    stroke="#628577"
                    strokeDasharray={e.origin === 'declared' ? undefined : '4 4'}
                  />
                  <circle cx="7" cy="7" r="4" fill="#315c4c" />
                  <circle cx="143" cy="7" r="4" fill="#be6f50" />
                </svg>
                <span>
                  {e.origin === 'declared' ? 'Registrada' : 'Calculada'} · {fmt(e.createdAt)}
                </span>
              </div>
              <button
                className="cursor-pointer text-moss hover:underline text-right flex-1 min-w-0 break-words"
                onClick={() => choose(e.target)}
              >
                {lookup(e.target)}
              </button>
            </div>
          ))}
          {!edges.length && (
            <EmptyState
              title="Sem vínculos neste recorte"
              description="Experimente outro projeto ou amplie a data."
            />
          )}
          <Button
            size="sm"
            className="mt-3"
            onClick={() => navigate('atlas', { projectId: anchor || null })}
          >
            Explorar o mapa completo
          </Button>
        </Frame>
      ) : viewMode === 'timeline' ? (
        <Frame
          title="Cronologia de memória"
          count={filtered.length}
          subtitle="Evolução temporal de decisões, sessões, entregas e vínculos observados."
        >
          {filtered.length ? (
            <MemoryTimeline
              events={filtered.slice(0, limit).map((item) => {
                const evKind: MemoryEventKind =
                  item.kind === 'contradiction' || item.kind === 'revision'
                    ? 'corrected'
                    : item.kind === 'session' || item.kind === 'edge'
                      ? 'reinforced'
                      : 'created';
                return {
                  id: item.key,
                  kind: evKind,
                  summary: `${item.title}${item.detail && item.detail !== item.title ? ` — ${item.detail.slice(0, 140)}` : ''}`,
                  timestamp: item.date,
                  actor: `${lookup(item.project)} · ${item.source}`,
                };
              })}
            />
          ) : (
            <EmptyState
              title="Sem registros neste recorte"
              description="Ajuste o período ou a busca."
            />
          )}
        </Frame>
      ) : (
        <Frame
          title="Evidências"
          count={filtered.length}
          subtitle="Sessões usam a última atividade. O índice registra apenas os períodos observados."
        >
          {filtered.slice(0, limit).map((item) => {
            const fact =
              item.kind === 'decision'
                ? dataset.memoryFacts.find((f) => 'fact:' + f.id === item.key)
                : undefined;
            if (fact) {
              return (
                <div key={item.key} className="py-2 border-b border-line-soft last:border-0 space-y-1.5">
                  <MemoryFactCard
                    fact={{
                      id: fact.id,
                      fact: `${fact.title}${fact.detail && fact.detail !== fact.title ? ` — ${fact.detail}` : ''}`,
                      scope: 'user-scoped',
                      state: fact.contradictsId ? 'conflicted' : 'active',
                      owner: lookup(fact.projectId),
                      confidence: 1,
                      source: fact.source,
                      createdAt: fact.validFrom,
                      reversible: false,
                    }}
                  />
                  <div className="flex justify-end">
                    <Button size="sm" variant="ghost" onClick={() => setInspectedFact(fact)}>
                      Ver proveniência
                    </Button>
                  </div>
                </div>
              );
            }
            return (
              <div
                key={item.key}
                className="py-3 flex gap-3 items-start border-b border-line-soft last:border-0"
              >
                <div className="w-28 shrink-0 text-[12px] text-ink-quiet space-y-1">
                  <div>{fmt(item.date)}</div>
                  <Badge tone={item.kind === 'decision' ? 'terracotta' : 'neutral'}>
                    {kinds[item.kind] ?? item.kind}
                  </Badge>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] break-words font-medium">{item.title}</div>
                  <div className="text-[12px] text-ink-quiet">
                    {lookup(item.project)} · {item.source}
                  </div>
                  {item.detail && item.detail !== item.title && (
                    <details className="text-[12px] mt-1">
                      <summary className="cursor-pointer text-moss">Detalhes</summary>
                      <p className="whitespace-pre-wrap break-words">{item.detail}</p>
                    </details>
                  )}
                </div>
                {(item.action || projects.has(item.project)) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={item.action ?? (() => navigate('project', { projectId: item.project }))}
                  >
                    Abrir ↗
                  </Button>
                )}
              </div>
            );
          })}
          {!filtered.length && (
            <EmptyState title="Sem registros neste recorte" description="Ajuste o período ou a busca." />
          )}
          {filtered.length > limit && (
            <Button size="sm" className="mt-3" onClick={() => more(limit + 64)}>
              Mostrar mais
            </Button>
          )}
        </Frame>
      )}
      {inspectedFact && (
        <MemoryProvenanceDrawer
          open={Boolean(inspectedFact)}
          onClose={() => setInspectedFact(null)}
          fact={inspectedFact.title}
          events={(() => {
            const evs: ProvenanceEvent[] = [
              {
                id: `prov-${inspectedFact.id}`,
                kind: inspectedFact.kind === 'decision' ? 'approval' : 'message',
                title: inspectedFact.source,
                excerpt: inspectedFact.detail ?? inspectedFact.title,
                timestamp: fmt(inspectedFact.recordedAt),
                actor: `${inspectedFact.provenance} · ${lookup(inspectedFact.projectId)}`,
              },
            ];
            const relatedSessions = dataset.sessions
              .filter((s) => s.projectId === inspectedFact.projectId && isWorkConversation(s))
              .slice(0, 2);
            for (const s of relatedSessions) {
              evs.push({
                id: `sess-${s.uid}`,
                kind: 'message',
                title: `${s.tool} · ${s.title}`,
                excerpt: s.preview || 'Sessão registrada no mesmo projeto.',
                timestamp: fmt(s.updatedAt),
                actor: s.tool,
              });
            }
            return evs;
          })()}
        />
      )}
    </div>
  );
}
