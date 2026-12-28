import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GraphNode, GraphResult } from './types';

import { spatialNeighbor, zoomAt } from './geometry';
import type { Direction, View } from './geometry';
import { focusMembers, indexGraph, matches, taskState } from './model';
import type { Filters } from './model';
import { COLORS, buildScene, fitScene } from './scene';
import type { Lens } from './state';
import { textWidth } from './useTextWidth';

interface Props {
  graph: GraphResult;
  revealNeighbors?: boolean;
  lens: Lens;
  entity: string | null;
  edge: string | null;
  focus: string | null;
  filters: Filters;
  hits: Set<string> | null;
  ghosts?: GraphNode[];
  onEntity: (id: string | null) => void;
  onEdge: (id: string) => void;
  onFocus: (tag: string | null) => void;
}

const reduceMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
const PROJECT_STATE: Record<string, string> = {
  active: 'ativo',
  paused: 'pausado',
  completed: 'concluído',
};

/** Mapa SVG do Atlas: pan, zoom, seleção por clique ou setas, e o breadcrumb de orientação. */
export function AtlasMap({
  graph,
  revealNeighbors = false,
  lens,
  entity,
  edge,
  focus,
  filters,
  hits,
  ghosts,
  onEntity,
  onEdge,
  onFocus,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 520 });
  const [view, setViewState] = useState<View>({ k: 1, x: 0, y: 0 });
  const [touched, setTouched] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const tooltipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const raf = useRef(0);
  const idx = useMemo(() => indexGraph(graph), [graph]);
  const now = useMemo(() => new Date(graph.meta.generated_at), [graph]);
  const hideTooltip = (delay = 0) => {
    if (tooltipTimer.current) clearTimeout(tooltipTimer.current);
    tooltipTimer.current = null;
    if (delay) tooltipTimer.current = setTimeout(() => setHovered(null), delay);
    else setHovered(null);
  };
  const showTooltip = (id: string) => {
    if (tooltipTimer.current) clearTimeout(tooltipTimer.current);
    tooltipTimer.current = null;
    setHovered(id);
  };
  useEffect(
    () => () => {
      if (tooltipTimer.current) clearTimeout(tooltipTimer.current);
    },
    [],
  );

  const setView = useCallback((next: View, animate = true) => {
    cancelAnimationFrame(raf.current);
    if (!animate || reduceMotion()) {
      setViewState(next);
      return;
    }
    const from = viewRef.current;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 260);
      const e = 1 - Math.pow(1 - p, 3);
      setViewState({
        k: from.k + (next.k - from.k) * e,
        x: from.x + (next.x - from.x) * e,
        y: from.y + (next.y - from.y) * e,
      });
      if (p < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }, []);

  // tamanho real do palco
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // enquadramento: ao abrir, ao mudar de foco e (sem interação do usuário) ao redimensionar/recarregar
  const fit = useCallback(
    (animate: boolean) => setView(fitScene(graph, focus, size.w, size.h, entity), animate),
    [graph, focus, entity, size.w, size.h, setView],
  );
  const firstFit = useRef(true);
  useEffect(() => {
    if (firstFit.current) {
      firstFit.current = false;
      fit(false);
      return;
    }
    if (!touched) fit(false);
  }, [size.w, size.h]);
  const lastFocus = useRef(focus);
  useEffect(() => {
    if (lastFocus.current !== focus) {
      lastFocus.current = focus;
      fit(true);
    }
  }, [focus]);

  // A seleção aprofunda; ao voltar, recupera o enquadramento da ilha ou do universo.
  const lastEntity = useRef(entity);
  useEffect(() => {
    if (lastEntity.current === entity) return;
    lastEntity.current = entity;
    fit(true);
  }, [entity]);

  // A temporary overlay frames the neighborhood without taking over the user's camera.
  const beforeNeighbors = useRef<{ view: View; touched: boolean; entity: string | null; focus: string | null } | undefined>(undefined);
  useEffect(() => {
    if (revealNeighbors) {
      if (!beforeNeighbors.current) {
        beforeNeighbors.current = { view: viewRef.current, touched, entity, focus };
        fit(true);
      }
      return;
    }
    const saved = beforeNeighbors.current;
    beforeNeighbors.current = undefined;
    if (saved && saved.entity === entity && saved.focus === focus) {
      setTouched(saved.touched);
      setView(saved.view, false);
    }
  }, [revealNeighbors, entity, focus, fit, touched, setView]);

  const scene = useMemo(
    () =>
      buildScene({
        graph,
        idx,
        view,
        width: size.w,
        height: size.h,
        lens,
        entity,
        edge,
        focus,
        filters,
        hits,
        now,
        ghosts,
        textWidth,
      }),
    [graph, idx, view, size.w, size.h, lens, entity, edge, focus, filters, hits, now, ghosts],
  );
  const tooltipNode = hovered ? idx.nodes.get(hovered) : undefined;
  const tooltipPoint = scene.nodes.find((n) => n.id === hovered);
  const tooltipWidth = Math.min(280, size.w - 24);

  // roda: zoom no cursor (listener não passivo para poder impedir a rolagem da página)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setTouched(true);
      setHovered(null);
      setViewState((v) =>
        zoomAt(v, e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top),
      );
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  // arrastar = pan; clique sem arrastar = seleção
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(
    null,
  );
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    // controles sobrepostos (zoom, legenda, breadcrumb) recebem o próprio clique
    if ((e.target as Element).closest('.a-ov')) return;
    drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.hypot(dx, dy) > 4) {
      d.moved = true;
      setTouched(true);
    }
    if (d.moved) setViewState((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
    if (d.moved) hideTooltip();
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const g = (document.elementFromPoint(e.clientX, e.clientY) as Element | null)?.closest(
      '[data-n],[data-e],[data-c]',
    ) as HTMLElement | null;
    if (g?.dataset.n) onEntity(g.dataset.n);
    else if (g?.dataset.e) onEdge(g.dataset.e);
    else if (g?.dataset.c) onFocus(g.dataset.c);
    else onEntity(null);
    box.current?.focus({ preventScroll: true });
  };
  const onDouble = (e: React.MouseEvent) => {
    if ((e.target as Element).closest('.a-ov')) return;
    const g = (e.target as Element).closest('[data-n]') as HTMLElement | null;
    if (g?.dataset.n) {
      const n = idx.nodes.get(g.dataset.n);
      const p = n?.type === 'project' ? n : n?.project_id ? idx.nodes.get(n.project_id) : undefined;
      const tag = p?.constellations[0];
      if (tag) onFocus(tag);
    } else {
      setTouched(false);
      fit(true);
    }
  };

  const zoom = (f: number) => {
    hideTooltip();
    setTouched(true);
    setView(zoomAt(viewRef.current, f, size.w / 2, size.h / 2), false);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const dirs: Record<string, Direction> = {
      ArrowRight: 'right',
      ArrowLeft: 'left',
      ArrowUp: 'up',
      ArrowDown: 'down',
    };
    const dir = dirs[e.key];
    if (dir) {
      e.preventDefault();
      const members = focusMembers(graph, focus);
      const vis = scene.nodes
        .filter(
          (n) =>
            matches(idx.nodes.get(n.id)!, idx, filters, now) &&
            (!members || members.has(n.id) || members.has(idx.nodes.get(n.id)?.project_id ?? '')),
        )
        .map((n) => idx.nodes.get(n.id)!)
        .filter(Boolean);
      const cur = entity ? idx.nodes.get(entity) : undefined;
      if (!cur) {
        const first = vis
          .filter((n) => n.type === 'project')
          .sort((a, b) => (b.signals?.open ?? 0) - (a.signals?.open ?? 0))[0];
        if (first) onEntity(first.id);
        return;
      }
      const next = spatialNeighbor(cur, vis, dir);
      if (next) onEntity(next.id);
    } else if (e.key === 'Enter' && entity) {
      const n = idx.nodes.get(entity);
      const p = n?.type === 'project' ? n : n?.project_id ? idx.nodes.get(n.project_id) : undefined;
      if (p?.constellations[0]) onFocus(p.constellations[0]);
    } else if (e.key === 'Escape' && hovered) {
      e.stopPropagation();
      hideTooltip();
    } else if (e.key === '+' || e.key === '=') zoom(1.3);
    else if (e.key === '-') zoom(1 / 1.3);
    else if (e.key === '0') {
      setTouched(false);
      fit(true);
    }
  };

  return (
    <div
      className="atlas-canvas"
      ref={box}
      tabIndex={0}
      role="region"
      aria-label="Mapa do trabalho. Setas navegam entre objetos, Enter aprofunda, Esc volta, mais e menos aproximam, zero ajusta."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        drag.current = null;
        hideTooltip();
      }}
      onPointerLeave={() => hideTooltip(150)}
      onDoubleClick={onDouble}
      onKeyDown={onKeyDown}
    >
      <svg width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true">
        <defs>
          <marker
            id="atlas-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M1 1L9 5L1 9" fill="none" stroke={COLORS.quiet} strokeWidth="1.6" />
          </marker>
        </defs>
        {scene.ghosts.map((g) => (
          <circle key={`g-${g.id}`} className="a-ghost" cx={g.x} cy={g.y} r="4" />
        ))}
        {scene.hulls.map((h) => (
          <path
            key={h.tag}
            className={`a-hull${h.suggested ? ' sug' : ''}${h.kind === 'category' || h.kind === 'other' ? ' cat' : ''}${h.active ? ' on' : ''}${h.dim ? ' dim' : ''}`}
            d={h.d}
          />
        ))}
        {scene.tethers.map((t) => (
          <line key={`tt-${t.id}`} className="a-tether" x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} />
        ))}
        {scene.edges.map((e) => (
          <g key={e.id} data-e={e.membership ? undefined : e.id}>
            <path
              className={`a-edge${e.declared ? '' : ' inf'}`}
              d={e.d}
              stroke={e.color}
              strokeWidth={e.width}
              opacity={e.opacity}
              markerEnd={e.arrow && !e.id.startsWith('memory-topic:') ? 'url(#atlas-arrow)' : undefined}
            />
            {!e.membership && <path className="a-ehit" d={e.hitD} />}
          </g>
        ))}
        {scene.nodes.map((n) => (
          <g
            key={n.id}
            className="a-node"
            data-n={n.id}
            opacity={n.opacity}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'touch' && !drag.current?.moved) showTooltip(n.id);
            }}
            onPointerLeave={() => hideTooltip(150)}
          >
            <circle cx={n.x} cy={n.y} r={Math.max(18, n.r)} fill="transparent" />
            {n.bridge && !n.selected && (
              <circle
                cx={n.x}
                cy={n.y}
                r={n.r + 4.5}
                fill="none"
                stroke={COLORS.quiet}
                strokeWidth="1"
                strokeDasharray="2 2"
              />
            )}
            {n.selected && (
              <circle
                cx={n.x}
                cy={n.y}
                r={n.r + 8}
                fill="none"
                stroke={COLORS.ink}
                strokeWidth="1.4"
              />
            )}
            {n.type === 'project' ? (
              n.status === 'completed' ? (
                <>
                  <circle
                    cx={n.x}
                    cy={n.y}
                    r={n.r}
                    fill="var(--card)"
                    stroke={COLORS.soft}
                    strokeWidth="1.6"
                  />
                  <path
                    d={`M${n.x - n.r * 0.4},${n.y}L${n.x - n.r * 0.1},${n.y + n.r * 0.35}L${n.x + n.r * 0.45},${n.y - n.r * 0.35}`}
                    fill="none"
                    stroke={COLORS.soft}
                    strokeWidth="1.4"
                  />
                </>
              ) : (
                <circle
                  cx={n.x}
                  cy={n.y}
                  r={n.r}
                  fill={n.status === 'paused' ? '#9aa59f' : COLORS.ink}
                />
              )
            ) : (
              <>
                <circle
                  cx={n.x}
                  cy={n.y}
                  r={n.r}
                  fill="var(--card)"
                  stroke={n.late ? COLORS.danger : COLORS.ink}
                  strokeWidth={n.late ? 2 : 1.5}
                />
                {n.doing && <circle cx={n.x} cy={n.y} r={n.r * 0.45} fill={COLORS.terra} />}
                {n.status === 'completed' && (
                  <path
                    d={`M${n.x - n.r - 3},${n.y + n.r * 0.6}L${n.x + n.r + 3},${n.y - n.r * 0.6}`}
                    stroke={COLORS.terra}
                    strokeWidth="1.6"
                  />
                )}
              </>
            )}
            {n.type === 'project' && n.late && (
              <circle
                cx={n.x}
                cy={n.y}
                r={n.r + 3.5}
                fill="none"
                stroke={COLORS.danger}
                strokeWidth="2"
              />
            )}
            {n.type === 'project' && n.doing && (
              <circle
                cx={n.x + n.r * 0.85}
                cy={n.y - n.r * 0.85}
                r="3.4"
                fill={COLORS.terra}
                stroke="var(--card)"
                strokeWidth="1.5"
              />
            )}
          </g>
        ))}
        {scene.hulls.map((h) => (
          <g key={`l-${h.tag}`} className="a-cl" data-c={h.tag} opacity={h.dim ? 0.35 : 1}>
            <text
              className={`n${h.suggested && h.kind === 'constellation' ? ' s' : ''}${h.kind === 'category' || h.kind === 'other' ? ' c' : ''}`}
              x={h.labelX}
              y={h.labelY + 14}
              textAnchor="middle"
            >
              {h.title}
            </text>
            {(h.sub || h.warn) && (
              <text className="m" x={h.labelX} y={h.labelY + 30} textAnchor="middle">
                {h.sub}
                {h.warn && <tspan fill={COLORS.warn}>{h.warn}</tspan>}
              </text>
            )}
            {h.top && (
              <text className="m t" x={h.labelX} y={h.labelY + 46} textAnchor="middle">
                {h.top}
              </text>
            )}
          </g>
        ))}
        {scene.labels.map((l) => (
          <text
            key={`t-${l.id}`}
            data-n={l.id}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'touch' && !drag.current?.moved) showTooltip(l.id);
            }}
            onPointerLeave={() => hideTooltip(150)}
            className={`a-nl${l.project ? ' p' : ''}`}
            x={l.x}
            y={l.y}
            opacity={l.opacity}
          >
            {l.text}
            {l.suffix && <tspan className="sx" fill={l.suffixColor}>{` · ${l.suffix}`}</tspan>}
          </text>
        ))}
        {scene.edgeLabels.map((l) => (
          <text key={`e-${l.id}`} className="a-elabel" x={l.x} y={l.y} textAnchor="middle">
            {l.text}
          </text>
        ))}
      </svg>

      {tooltipNode && tooltipPoint && (
        <div
          className="a-ov a-node-tooltip"
          id="atlas-node-tooltip"
          role="tooltip"
          style={{
            width: tooltipWidth,
            left: Math.max(12, Math.min(size.w - tooltipWidth - 12, tooltipPoint.x + 18)),
            ...(tooltipPoint.y > size.h / 2
              ? { bottom: Math.max(12, size.h - tooltipPoint.y + 18) }
              : { top: Math.max(12, tooltipPoint.y + 18) }),
          }}
          onPointerEnter={() => showTooltip(tooltipNode.id)}
          onPointerLeave={() => hideTooltip(150)}
        >
          <strong>{tooltipNode.title}</strong>
          <span>
            {tooltipNode.type === 'project'
              ? `Projeto · ${PROJECT_STATE[tooltipNode.status] ?? tooltipNode.status}${tooltipNode.category ? ` · ${tooltipNode.category}` : ''}`
              : `Tarefa · ${taskState(tooltipNode, graph)}`}
          </span>
          {tooltipNode.type === 'task' && tooltipNode.project_id && (
            <span>{idx.nodes.get(tooltipNode.project_id)?.title}</span>
          )}
        </div>
      )}

      <div className="a-ov a-crumbs">
        <button
          onClick={() => {
            onEntity(null);
            onFocus(null);
          }}
        >
          Universo
        </button>
        {focus && (
          <span>
            {' '}
            /{' '}
            {focus === '_loose'
              ? 'Soltas'
              : (idx.constellations.get(focus)?.name ??
                graph.groups.find((g) => g.key === focus)?.name ??
                focus)}
          </span>
        )}
        {entity && <span> / {idx.nodes.get(entity)?.title}</span>}
      </div>
      <div className="a-ov a-islands">
        <label className="sr-only" htmlFor="atlas-island">
          Focar uma ilha
        </label>
        <select
          id="atlas-island"
          value={focus ?? ''}
          onChange={(e) => {
            onEntity(null);
            onFocus(e.target.value || null);
          }}
        >
          <option value="">Focar uma ilha…</option>
          {graph.groups.map((g) => (
            <option key={g.key} value={g.key}>
              {g.name} ({g.members.length})
            </option>
          ))}
          {graph.constellations
            .filter((c) => !graph.groups.some((g) => g.key === c.tag))
            .map((c) => (
              <option key={c.tag} value={c.tag}>
                {c.name} ({c.members.length})
              </option>
            ))}
          {idx.tasks.some((t) => !t.project_id) && <option value="_loose">Soltas</option>}
        </select>
      </div>
      <div className="a-ov a-zoom" role="group" aria-label="Zoom">
        <button onClick={() => zoom(1 / 1.3)} aria-label="Afastar">
          −
        </button>
        <button
          onClick={() => {
            setTouched(false);
            fit(true);
          }}
          aria-label="Ajustar ao conteúdo"
          title="Ajustar (0)"
        >
          ⌂
        </button>
        <button onClick={() => zoom(1.3)} aria-label="Aproximar">
          +
        </button>
      </div>
      <details className="a-ov a-legend">
        <summary>Como ler o mapa</summary>
        <div>
          <svg width="26" height="8">
            <line x1="0" y1="4" x2="26" y2="4" stroke={COLORS.quiet} strokeWidth="1.5" />
          </svg>
          <span>relação declarada por você</span>
          <svg width="26" height="8">
            <line
              x1="0"
              y1="4"
              x2="26"
              y2="4"
              stroke={COLORS.quiet}
              strokeWidth="1.5"
              strokeDasharray="4 5"
            />
          </svg>
          <span>derivada dos dados (sinal, não fato)</span>
          <svg width="12" height="12">
            <circle cx="6" cy="6" r="5" fill={COLORS.ink} />
          </svg>
          <span>projeto · tamanho = conexões e tarefas</span>
          <svg width="12" height="12">
            <circle cx="6" cy="6" r="4" fill="var(--card)" stroke={COLORS.ink} strokeWidth="1.5" />
          </svg>
          <span>tarefa</span>
          <svg width="12" height="12">
            <circle cx="6" cy="6" r="3" fill={COLORS.terra} />
          </svg>
          <span>tem tarefa em andamento</span>
          <svg width="14" height="14">
            <circle cx="7" cy="7" r="5.5" fill="none" stroke={COLORS.danger} strokeWidth="2" />
          </svg>
          <span>tem tarefa atrasada</span>
          <span className="full">
            Contorno = ilha (constelação declarada; senão categoria, em cinza). Tracejado =
            sugerida. Anel pontilhado = ponte entre constelações; o fio liga às outras ilhas ao
            selecionar.
          </span>
        </div>
      </details>
      <span className="sr-only" aria-live="polite">
        {entity ? `Selecionado: ${idx.nodes.get(entity)?.title}. ` : ''}
        {scene.nodes.filter((n) => n.opacity === 1).length} objetos em destaque. A lista contém o
        índice completo.
      </span>
    </div>
  );
}
