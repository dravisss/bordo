import { MemoryHealthPanel } from './MemoryHealthPanel';
import { ConversationHistory, Changes } from './ConversationHistory';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Activity,
  Maximize,
  Minus,
  Plus,
  RefreshCw,
  ArrowLeft,
  ArrowUpRight,
  LoaderCircle,
} from 'lucide-react';
import type { Project, SessionRecord, MemoryEdge } from '@bordo/domain';
import type { Relation } from './original/types';
import { Button } from '@bordo/ui';
import { verbs } from './AtlasEditor';
import {
  network,
  position,
  kinds,
  key,
  type Kind,
  type Snapshot,
} from './universeModel';
import './universe.css';

const colors = {
  semantic: '#bc8146',
  declared: '#c9617c',
  session: '#429e8b',
  tag: '#8585cb',
  derived: '#629ccf',
};
const initial = { x: 0, y: 0, k: 1 };
const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
type Props = {
  recoveredFocus?: {projectId:string; sessionId:string; source:string};
  projects: Project[];
  sessions: SessionRecord[];
  memory: MemoryEdge[];
  relations: Relation[];
  load: () => Promise<unknown>;
  open: (id: string) => void;
  readRecovered?: (s: SessionRecord) => Promise<{role: string; text: string}[] | null>;
  session?: (s: SessionRecord) => void;
};
export function Universe({
  projects,
  sessions,
  memory,
  relations,
  load,
  open,
  session: openSession, readRecovered, recoveredFocus,
}: Props) {
  const [snap, setSnap] = useState<Snapshot>(),
    [error, fail] = useState(false),
    [version, reload] = useState(0);
  const [healthOpen, toggleHealth] = useState(false);
  const healthTrigger = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState(false);
  const [reading, read] = useState<SessionRecord>();
  const [history, show] = useState<{role:string; text:string}[] | null>();
  const reader = useRef(readRecovered);
  reader.current = readRecovered;
  useEffect(() => {
    const readRecovered = reader.current;
    show(undefined);
    if (!reading || !readRecovered) return;
    let alive = true;
    readRecovered(reading).then(x => { if(alive) show(x) }).catch(() => { if(alive) show(null) });
    return () => { alive = false };
  }, [reading]);

  const session = openSession && ((s:SessionRecord) => {
    if(snap?.recovered?.some(x=>x.uid===s.uid)) read(s);
    else openSession(s);
  });
  const [kind, filter] = useState(''),
    [q, search] = useState(''),
    [sel, select] = useState(recoveredFocus?.projectId ?? ''),
    [hover, highlight] = useState(''),
    [other, inspect] = useState('');
  const [cam, move] = useState(initial);
  const canvas = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | undefined>(
    undefined,
  );
  const list = useRef<HTMLDivElement>(null);
  const request = useRef(load);
  request.current = load;
  const revision = useMemo(
    () =>
      JSON.stringify([
        projects.map((p) => [p.id, p.private, p.status]),
        sessions.map((s) => [s.uid, s.updatedAt, s.archived, s.projectId]),
      ]),
    [projects, sessions],
  );
  useEffect(() => {
    let live = true;
    let nextRead = Infinity;
    // Wait for the current query to finish. A hidden Atlas should not poll Graphiti.
    const refreshVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() >= nextRead) {
        nextRead = Infinity;
        reload(v => v + 1);
      }
    };
    const timer = window.setInterval(refreshVisible, 30_000);
    document.addEventListener('visibilitychange', refreshVisible);
    setLoading(true);
    fail(false);
    request
      .current()
      .then((x) => {
        if (!live) return;
        const d = x as Snapshot;
        if (
          d?.engine !== 'Graphiti / Relate' ||
          !Array.isArray(d.mentions) ||
          !Array.isArray(d.projects)
        )
          throw Error();
        setSnap(d);
        if (!d.health) toggleHealth(false);
      })
      .catch(() => {
        if (live) {
          setSnap(undefined);
          fail(true);
        }
      })
      .finally(() => {
        if (!live) return;
        nextRead = Date.now() + 150_000;
        setLoading(false);
      });
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
      live = false;
    };
  }, [version, revision]);
  const [mode, setMode] = useState<'projects' | 'threads'>('projects');
  const [scope, setScope] = useState('');
  const [relation, setRelation] = useState('');
  useEffect(() => { read(undefined) }, [sel, other, mode]);
  const initialFocus = useRef(recoveredFocus);
  useEffect(() => {
    const target = initialFocus.current;
    if (!snap || !target) return;
    initialFocus.current = undefined;
    const source = snap.recovered?.find(s=>s.uid===target.sessionId && s.projectId===target.projectId && s.tool===target.source);
    if (source && sel===target.projectId) read(source);
  }, [snap, sel]);
  useEffect(() => {
    // A refresh of an unrelated session must not close the current source.
    if (reading && !snap?.recovered?.some(s => s.uid === reading.uid &&
        s.projectId === reading.projectId && s.updatedAt === reading.updatedAt &&
        projects.some(p => p.id === s.projectId && p.private === false && p.status === 'active'))) {
      read(undefined);
    }
  }, [snap, reading, projects]);
  const threadMode = mode === 'threads';
  const all = useMemo(
    () =>
      snap
        ? network(snap, projects, sessions, relations, memory)
        : {
            nodes: [],
            pairs: [],
            threads: new Map<string, SessionRecord>(),
            threadPairs: [],
          },
    [snap, projects, sessions, relations, memory],
  );
  const projectNames = useMemo(
    () => new Map(all.nodes.map((p) => [p.id, p.name])),
    [all],
  );
  const scopes = useMemo(
    () =>
      [...new Set([...all.threads.values()].map((t) => t.projectId))].sort(
        (a, b) => projectNames.get(a)!.localeCompare(projectNames.get(b)!),
      ),
    [all, projectNames],
  );
  const graph = useMemo(() => {
    if (!threadMode) return all;
    const pairs = all.threadPairs.filter((e) => {
      const { from, to } = e.proofs[0];
      return (
        (!scope || from === scope || to === scope) &&
        (!relation || (relation === 'recovered'
          ? snap?.recovered?.some(s=>s.uid===e.a||s.uid===e.b)
          : relation === 'reviewed' ? e.proofs[0].reviewed : relation === 'context' ? /^(Continuidade|Dependência|Revisão|Reuso|Projeto|Duplicação|Contradição) · /.test(e.proofs[0].label)
          : relation === 'within' ? from === to : from !== to))
      );
    });
    const nodes = [...new Set(pairs.flatMap((e) => [e.a, e.b]))].map((id) => {
      const s = all.threads.get(id)!;
      const edge = pairs.find((e) => e.a === id || e.b === id)!;
      const excerpt = edge.proofs[0].evidence?.[edge.a === id ? 0 : 1]?.text;
      const anonymous =
        /^(Codex|Hermes|Claude|Antigravity) · [a-f0-9-]+$/i.test(s.title);
      const name = anonymous && excerpt ? excerpt : s.title || s.tool;
      return { id, name: name.length > 94 ? name.slice(0, 91) + '…' : name };
    });
    return { nodes, pairs };
  }, [all, threadMode, scope, relation, snap]);
  const names = useMemo(
    () => new Map(graph.nodes.map((p) => [p.id, p.name])),
    [graph],
  );
  const edges = useMemo(
    () =>
      kind
        ? graph.pairs.filter((e) => e.proofs.some((p) => p.kind === kind))
        : graph.pairs,
    [graph, kind],
  );
  const topology = JSON.stringify([
    Array.from(names.keys()).sort(),
    graph.pairs.map((e) => key(e.a, e.b)).sort(),
  ]);
  const { pts, byId } = useMemo(
    () => position([...names.keys()], graph.pairs),
    [topology],
  );
  const degree = new Map<string, number>();
  for (const e of edges)
    for (const id of [e.a, e.b]) degree.set(id, (degree.get(id) || 0) + 1);
  const selected = names.has(sel) ? sel : '';
  const focus = hover || selected;
  const near = new Set<string>(),
    adj = new Map<string, (typeof edges)[number]>();
  for (const e of edges) {
    if (e.a === focus || e.b === focus) near.add(e.a === focus ? e.b : e.a);
    if (e.a === selected || e.b === selected)
      adj.set(e.a === selected ? e.b : e.a, e);
  }
  const match = (id: string) => {
    if (!q.trim()) return true;
    const s = threadMode ? all.threads.get(id) : undefined;
    return normalize(
      [
        names.get(id),
        s?.tool,
        s?.projectName,
        adj
          .get(id)
          ?.proofs.map((p) => p.label)
          .join(' '),
      ].join(' '),
    ).includes(normalize(q.trim()));
  };
  const rows = pts
    .filter((p) => (!selected || adj.has(p.id)) && match(p.id))
    .sort(
      (a, b) =>
        ((selected ? adj.get(b.id)?.proofs.length : degree.get(b.id)) || 0) -
          ((selected ? adj.get(a.id)?.proofs.length : degree.get(a.id)) || 0) ||
        names.get(a.id)!.localeCompare(names.get(b.id)!),
    );
  const choose = (id: string) => {
    toggleHealth(false);
    read(undefined);
    select(id);
    inspect('');
    search('');
    highlight('');
    list.current?.scrollTo(0, 0);
    const p = byId.get(id);
    if (p && cam.k > 1) move({ x: -p.x * cam.k, y: -p.y * cam.k, k: cam.k });
  };
  const switchView = (next: 'projects' | 'threads', pid = '') => {
    choose('');
    move(initial);
    setScope(pid);
    setRelation('');
    setMode(next);
    filter(next === 'threads' ? 'semantic' : '');
  };
  const zoom = (factor: number, x = 0, y = 0) =>
    move((c) => {
      const k = Math.min(7, Math.max(0.6, c.k * factor));
      return { k, x: x + ((c.x - x) * k) / c.k, y: y + ((c.y - y) * k) / c.k };
    });
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
        el.getScreenCTM()!.inverse(),
      );
      zoom(
        Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.004),
        p.x,
        p.y,
      );
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [!!snap]);
  if (!snap)
    return (
      <div
        className="flex flex-1 items-center justify-center gap-3 text-sm"
        role="status"
      >
        {error ? (
          <>
            <span>
              Graphiti local indisponível. O mapa original continua disponível.
            </span>
            <Button onClick={() => reload((v) => v + 1)}>
              Tentar novamente
            </Button>
          </>
        ) : (
          <>
            <LoaderCircle className="animate-spin" size={16} />
            Consultando conexões no Graphiti…
          </>
        )}
      </div>
    );
  const recovered = !threadMode && selected ? (snap.recovered ?? []).filter(s=>s.projectId===selected) : [];
  const coverage =
    !threadMode && selected ? snap.coverage?.[selected] : undefined;
  const stories = threadMode && selected
    ? snap.coverage?.[all.threads.get(selected)?.projectId ?? ""]?.stories?.filter(s=>s.uid===selected)
    : coverage?.stories;
  const labelBoxes: number[][] = [];
  const labels = [...pts].sort(
    (a, b) =>
      Number(b.id === focus) - Number(a.id === focus) ||
      Number(near.has(b.id)) - Number(near.has(a.id)) ||
      (degree.get(b.id) || 0) - (degree.get(a.id) || 0),
  );
  const font = 14 / Math.pow(cam.k, 0.8);
  const counts = (k: string) =>
    graph.pairs.filter((e) => e.proofs.some((p) => p.kind === k)).length;
  return (
    <div className="universe" data-global-atlas="">
      <div className="ug-toolbar">
        <div className="ug-modes">
          <button
            aria-pressed={!threadMode}
            onClick={() => switchView('projects')}
          >
            Projetos
          </button>
          <button
            aria-pressed={threadMode}
            disabled={!all.threadPairs.length}
            onClick={() => switchView('threads')}
          >
            Threads
          </button>
        </div>
        <strong>
          {names.size} {threadMode ? 'threads' : 'projetos'}
        </strong>
        <span>{edges.length} conexões</span>
        {threadMode ? (
          <>
            <select
              aria-label="Projeto das threads"
              value={scope}
              onChange={(e) => {
                choose('');
                move(initial);
                setScope(e.target.value);
              }}
            >
              <option value="">Todos os projetos</option>
              {scopes.map((id) => (
                <option key={id} value={id}>
                  {projectNames.get(id)}
                </option>
              ))}
            </select>
            <select
              aria-label="Tipo de conexão entre threads"
              value={relation}
              onChange={(e) => {
                choose('');
                move(initial);
                setRelation(e.target.value);
              }}
            >
              <option value="">Todos os vínculos</option>
              <option value="within">Mesmo projeto</option>
              <option value="cross">Entre projetos</option>
              <option value="reviewed">Revisadas com evidências</option>
              <option value="context">Análise do DeepSeek</option>
              <option value="recovered">Conversas recuperadas</option>
            </select>
          </>
        ) : (
          <select
            aria-label="Origem das conexões"
            value={kind}
            onChange={(e) => {
              filter(e.target.value);
              inspect('');
              search('');
            }}
          >
            <option value="">Todas as origens</option>
            {Object.entries(kinds).map(([k, v]) => (
              <option key={k} value={k}>
                {v} · {counts(k)}
              </option>
            ))}
          </select>
        )}
        <button
          title="Atualizar conexões"
          aria-label="Atualizar conexões"
          disabled={loading}
          onClick={() => reload((v) => v + 1)}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''}/>
        </button>
        {snap.health && (
          <button
            ref={healthTrigger}
            className="ug-health-trigger"
            aria-expanded={healthOpen}
            aria-label="Saúde da memória"
            aria-controls={healthOpen ? 'ug-health' : undefined}
            title="Ver cobertura, fila e histórico de consumo"
            onClick={() => toggleHealth(v => !v)}
          >
            <Activity size={14} />
            Memória
            {snap.health.errors > 0 && <strong>{snap.health.errors} falhas</strong>}
          </button>
        )}
      </div>
      <div className="ug-stage">
        <svg
          ref={canvas}
          viewBox="-460 -365 920 730"
          aria-label="Grafo global de projetos"
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY, moved: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || !e.buttons) return;
            const dx = e.clientX - d.x,
              dy = e.clientY - d.y;
            if (!d.moved && Math.hypot(dx, dy) < 4) return;
            d.moved = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            const scale = e.currentTarget.getScreenCTM()!.a;
            move((c) => ({ ...c, x: c.x + dx / scale, y: c.y + dy / scale }));
            d.x = e.clientX;
            d.y = e.clientY;
          }}
          onPointerCancel={() => (drag.current = undefined)}
          onClick={(e) => {
            if (!drag.current?.moved && e.target === e.currentTarget)
              choose('');
          }}
        >
          <g
            transform={
              'translate(' + cam.x + ' ' + cam.y + ') scale(' + cam.k + ')'
            }
          >
            {edges.map((e) => {
              const a = byId.get(e.a)!,
                b = byId.get(e.b)!,
                active = focus === e.a || focus === e.b;
              const k = e.proofs.find((p) => !kind || p.kind === kind)!.kind;
              return (
                <line
                  key={key(e.a, e.b)}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={colors[k]}
                  opacity={focus ? (active ? 0.92 : 0.028) : kind ? 0.55 : 0.33}
                  strokeWidth={active ? 2 : 1.1}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
            {pts.map((p) => {
              const id = p.id,
                d = degree.get(id) || 0;
              return (
                <circle
                  key={id}
                  data-project={id}
                  cx={p.x}
                  cy={p.y}
                  r={
                    (id === focus
                      ? 10
                      : d
                        ? 4 + Math.min(5, Math.sqrt(d))
                        : 3.6) / Math.pow(cam.k, 0.42)
                  }
                  fill={
                    id === focus
                      ? '#e49556'
                      : near.has(id)
                        ? 'var(--ink)'
                        : d
                          ? '#49a38c'
                          : 'var(--ink-quiet)'
                  }
                  stroke="var(--card)"
                  strokeWidth={1.4 / cam.k}
                  opacity={
                    (focus && id !== focus && !near.has(id)) ||
                    (q && !match(id)) ||
                    (kind && !d)
                      ? 0.25
                      : 1
                  }
                  onPointerEnter={() => {
                    highlight(id);
                  }}
                  onPointerLeave={() => highlight('')}
                  onPointerUp={() => {
                    if (!drag.current?.moved) choose(id);
                  }}
                >
                  <title>
                    {names.get(id)} · {d} conexões
                  </title>
                </circle>
              );
            })}
            {labels.map((p) => {
              if (
                p.id !== focus &&
                ((focus && !near.has(p.id)) ||
                  (!focus && !q && cam.k < 1.5 && !degree.has(p.id)) ||
                  !match(p.id))
              )
                return null;
              const name = names.get(p.id)!,
                text = name.length > 24 ? name.slice(0, 23) + '…' : name;
              const w = text.length * font * 0.56,
                x = Math.max(-448 + w / 2, Math.min(448 - w / 2, p.x)),
                y = p.y - font * 1.18;
              if (
                Math.abs(x * cam.k + cam.x) > 463 ||
                Math.abs(y * cam.k + cam.y) > 360 ||
                labelBoxes.some(
                  ([a, b, c]) =>
                    Math.abs(a - x) < (c + w) / 2 + font &&
                    Math.abs(b - y) < font * 1.65,
                ) ||
                (p.id !== focus &&
                  pts.some(
                    (o) =>
                      o !== p &&
                      Math.abs(o.x - x) < w / 2 + 6 / cam.k &&
                      Math.abs(o.y - (y - font * 0.35)) < font * 0.9,
                  )) ||
                (!focus && !q && labelBoxes.length >= 11 * cam.k)
              )
                return null;
              labelBoxes.push([x, y, w]);
              return (
                <text
                  key={p.id}
                  x={x}
                  y={y}
                  fontSize={font}
                  strokeWidth={font * 0.36}
                  textAnchor="middle"
                >
                  {text}
                </text>
              );
            })}
          </g>
        </svg>
        <div className="ug-controls">
          <button aria-label="Diminuir grafo" onClick={() => zoom(0.8)}>
            <Minus size={15} />
          </button>
          <button aria-label="Enquadrar grafo" onClick={() => move(initial)}>
            <Maximize size={14} />
          </button>
          <button aria-label="Ampliar grafo" onClick={() => zoom(1.25)}>
            <Plus size={15} />
          </button>
        </div>
        {threadMode && !edges.length && (
          <div className="ug-empty">
            Nenhuma ligação neste recorte. Experimente outro projeto ou tipo de
            vínculo.
          </div>
        )}
        <div className="ug-caption">
          {hover
            ? names.get(hover) +
              ' · ' +
              (degree.get(hover) || 0) +
              (degree.get(hover) === 1 ? ' conexão' : ' conexões')
            : threadMode
              ? 'Apenas threads com afinidades sugeridas'
              : names.size - degree.size + ' sem conexão nesta vista'}
        </div>
      </div>
      <div className="ug-index" inert={healthOpen || undefined} style={healthOpen ? {visibility:'hidden'} : undefined}>
        {reading ? <>
          <button className="ug-back" onClick={()=>read(undefined)}><ArrowLeft size={14}/> Voltar às fontes</button>
          <div className="ug-name">{reading.title}</div>
          <p>{reading.tool} · Vínculo sugerido · Histórico local recente</p>
          <div className="ug-rows">
            {history === undefined ? <LoaderCircle size={16}/> : history?.length ? history.map((m,i)=>
              <div key={i} className="ug-evidence"><small>{m.role==='user'?'Você':reading.tool}</small>
                <blockquote style={{whiteSpace:'pre-wrap'}}>{m.text}</blockquote></div>) : <p>Histórico indisponível. Atualize o grafo.</p>}
          </div>
        </> : <>
        {selected ? (
          <>
            <button
              className="ug-back"
              onClick={() => {
                choose('');
                move(initial);
              }}
            >
              <ArrowLeft size={14} />
              {threadMode ? 'Todas as threads' : 'Todos os projetos'}
            </button>
            <button
              className="ug-name"
              onClick={() =>
                threadMode
                  ? session?.(all.threads.get(selected)!)
                  : open(selected)
              }
              title={threadMode ? 'Abrir conversa' : 'Abrir projeto'}
            >
              {names.get(selected)} <ArrowUpRight size={15} />
            </button>
          </>
        ) : (
          <div className="ug-name">
            {threadMode ? 'Explorar threads' : 'Explorar projetos'}
          </div>
        )}
        {coverage && (
          <div className="ug-coverage">
            <small>
              Leitura de {new Date(coverage.at).toLocaleDateString('pt-BR')} ·{' '}
              {coverage.sessions
                ? coverage.sessions + ' fontes locais, incluindo prévias e sugestões'
                : 'Sem sessão direta · confira os vínculos sugeridos'}
            </small>
            {coverage.terms.length > 0 && (
              <div>{coverage.terms.join(' · ')}</div>
            )}
          </div>
        )}
        {selected && !threadMode && scopes.includes(selected) && (
          <button
            className="ug-drill"
            onClick={() => switchView('threads', selected)}
          >
            Ver threads conectadas ↗
          </button>
        )}
        {threadMode && selected && (
          <small>
            {all.threads.get(selected)?.projectName} ·{' '}
            {all.threads.get(selected)?.tool}
          </small>
        )}
        <p>
          {selected
            ? adj.size
              ? adj.size +
                (adj.size === 1 ? ' conexão' : ' conexões') +
                ' · selecione para ver as fontes.'
              : 'Nenhuma conexão neste recorte.'
            : threadMode
              ? 'Selecione uma conversa. Abra um vínculo para comparar os dois trechos.'
              : 'Escolha um projeto para ver suas conexões. O anel externo reúne os projetos sem vínculos.'}
        </p>
        <input
          type="search"
          aria-label="Buscar no grafo"
          placeholder={
            selected
              ? 'Filtrar conexões…'
              : threadMode
                ? 'Projeto, título ou agente…'
                : 'Buscar projeto…'
          }
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <div className="ug-rows" ref={list}>
          {coverage?.changes?.length && stories && !q ? <Changes key={'changes-'+selected} changes={coverage.changes} stories={stories}
            open={id=>{const s=[...sessions,...(snap.recovered??[])].find(x=>x.uid===id);if(s)session?.(s)}}/> : null}
          {stories && stories.length>0 && !q && <ConversationHistory key={selected}
            stories={stories} sessions={[...sessions,...(snap.recovered??[])]} open={session} focused={threadMode}/>}
          {recovered.length > 0 && !q && <details className="ug-recovered">
            <summary>Conversas recuperadas · {recovered.length}</summary>
            <p>O conteúdo sugere este projeto. A atribuição original foi mantida.</p>
            {recovered.map(s=><button className="ug-row" key={s.uid} data-recovered={s.uid} onClick={()=>session?.(s)}>
              <span><small>{s.tool} · {new Date(s.updatedAt).toLocaleDateString('pt-BR')}</small>
              <span className="ug-title">{s.title}</span></span><ArrowUpRight size={14}/></button>)}
          </details>}
          {rows.length === 0 && (
            <p>{q ? 'Nenhum resultado.' : 'Sem conexões nesta seleção.'}</p>
          )}
          {rows.map(({ id }) => {
            const pair = adj.get(id),
              proofs = pair?.proofs.filter((p) => !kind || p.kind === kind);
            return (
              <div key={id}>
                <button
                  className="ug-row"
                  data-target={id}
                  onClick={() =>
                    pair ? inspect(id === other ? '' : id) : choose(id)
                  }
                  aria-expanded={pair ? id === other : undefined}
                  onMouseEnter={() => highlight(pair ? selected : id)}
                  onMouseLeave={() => highlight('')}
                >
                  <span>
                    {threadMode && (
                      <small className="ug-origin">
                        {all.threads.get(id)?.projectName} ·{' '}
                        {all.threads.get(id)?.tool}
                      </small>
                    )}
                    <span className="ug-title">{names.get(id)}</span>
                  </span>
                  <span>{proofs?.length ?? degree.get(id) ?? 0}</span>
                </button>
                {pair && id === other && (
                  <div className="ug-proof">
                    {proofs?.map((p, i) => (
                      <div key={i}>
                        <small
                          style={{
                            borderLeft: '3px solid ' + colors[p.kind],
                            paddingLeft: 6,
                          }}
                        >
                          {p.reviewed ? 'DeepSeek · hipótese revisada' : p.kind === 'semantic' ? (/^(Continuidade|Dependência|Revisão|Reuso|Projeto|Duplicação|Contradição) · /.test(p.label) ? 'DeepSeek · hipótese' : 'Análise local · hipótese') : kinds[p.kind]}
                        </small>
                        <div>
                          {p.kind === 'declared' || p.kind === 'derived'
                            ? names.get(p.from) +
                              ' ' +
                              (verbs[p.label] || p.label) +
                              ' ' +
                              names.get(p.to)
                            : p.label}
                        </div>
                        {p.note && <p>{p.note}</p>}
                        {p.evidence?.map((ev, j) => {
                          const source = (p.sources ?? p.sessions)?.[j],
                            pid = j === 0 ? p.from : p.to;
                          return (
                            <div className="ug-evidence" key={j}>
                              <small>
                                {j === 0 ? 'A' : 'B'} · {projectNames.get(pid)}{' '}
                                · {source?.tool ?? 'Ficha'}{source && snap.recovered?.some(x=>x.uid===source.uid) && ' · Vínculo sugerido'}
                                {source && ' · ' + new Date(source.updatedAt).toLocaleDateString('pt-BR') + (ev.role === 'user' ? ' · Pedido' : ev.role === 'assistant' ? ' · Resposta' : ' · Prévia')}
                              </small>
                              <blockquote>{ev.text}</blockquote>
                              {source ? (
                                <button
                                  data-source={source.uid}
                                  disabled={!session}
                                  onClick={() => session?.(source)}
                                >
                                  Abrir conversa ↗
                                </button>
                              ) : (
                                <button onClick={() => open(pid)}>
                                  Abrir ficha ↗
                                </button>
                              )}
                            </div>
                          );
                        })}
                        {!p.evidence &&
                          p.sessions?.map((s) => (
                            <button
                              key={s.uid}
                              data-source={s.uid}
                              disabled={!session}
                              onClick={() => session?.(s)}
                            >
                              {names.get(s.projectId)} · {s.tool} ↗<br />
                              {s.title}
                            </button>
                          ))}
                      </div>
                    ))}
                    <Button size="sm" onClick={() => choose(id)}>
                      {threadMode
                        ? 'Explorar esta thread'
                        : 'Explorar este projeto'}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        </>}
      </div>
      {healthOpen && snap.health && (
        <MemoryHealthPanel
          health={snap.health}
          names={projectNames}
          close={() => {
            toggleHealth(false);
            healthTrigger.current?.focus();
          }}
          choose={pid => {
            switchView('projects');
            select(pid);
          }}
        />
      )}
      <div className="ug-legend">
        {!threadMode &&
          Object.entries(kinds).map(([k, v]) => (
            <button
              key={k}
              aria-pressed={kind === k}
              onClick={() => {
                filter(kind === k ? '' : k);
                inspect('');
              }}
            >
              <i style={{ background: colors[k as Kind] }} />
              {v}
            </button>
          ))}
        <span>
          {snap.semantic === null
            ? 'Leitura semântica indisponível.'
            : threadMode
              ? 'Hipóteses de continuidade e reuso. Confira o contexto nas conversas.'
              : 'Afinidades são sugestões. Confira as duas fontes.'}
        </span>
      </div>
    </div>
  );
}
