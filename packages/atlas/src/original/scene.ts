/**
 * Cena do mapa: transforma o grafo + visão + seleção em primitivas de desenho (contornos, arestas,
 * nós, rótulos). Pura e determinística; o componente só desenha o que sai daqui.
 *
 * Regras de leitura: constelação é só contorno (sem preenchimento); arestas aparecem em camadas
 * (universo: só declaradas; seleção: as do objeto; foco: as internas); rótulos nunca colidem;
 * dormência é texto (âmbar), nunca opacidade; tarefas só aparecem ao aprofundar.
 */

import type { GraphEdge, GraphNode, GraphResult } from './types';

import { fitView, hullPath, overlaps as overlapsBox, placeLabels, toScreen } from './geometry';
import type { Box, LabelItem, View } from './geometry';
import {
  NEW_DAYS,
  STALLED_DAYS,
  daysSince,
  degrees,
  hasFilters,
  matches,
  focusMembers,
  neighborIds,
  rank,
} from './model';
import type { Filters, GraphIndex } from './model';
import type { Lens } from './state';

export const COLORS = {
  ink: 'var(--bordo-ink, #26312d)',
  soft: 'var(--bordo-ink-soft, #53615a)',
  quiet: 'var(--bordo-ink-quiet, #68746e)',
  terra: 'var(--bordo-terracotta, #be6f50)',
  danger: 'var(--bordo-danger, #a6412e)',
  warn: 'var(--bordo-warn, #9a6a12)',
  line: 'var(--bordo-line-input, #cfd9d1)',
};

export interface SceneArgs {
  graph: GraphResult;
  idx: GraphIndex;
  view: View;
  width: number;
  height: number;
  lens: Lens;
  entity: string | null;
  edge: string | null;
  focus: string | null;
  filters: Filters;
  /** Ids que casam com a busca local (`null` = sem busca). */
  hits: Set<string> | null;
  now: Date;
  /** Nós que existem hoje mas ainda não existiam na data vista (desenhados como fantasmas). */
  ghosts?: GraphNode[];
  textWidth: (text: string, font: string) => number;
}

export interface SceneNode {
  id: string;
  /** Participa de 2+ constelações declaradas (liga ilhas). */
  bridge: boolean;
  type: 'project' | 'task';
  x: number;
  y: number;
  r: number;
  status: string;
  opacity: number;
  selected: boolean;
  late: boolean;
  doing: boolean;
}
export interface SceneHull {
  tag: string;
  kind: 'constellation' | 'category' | 'other' | 'loose';
  /** Resumo dos projetos mais vivos da ilha (uma linha). */
  top: string;
  /** Altura da caixa do título (com ou sem a linha de resumo). */
  boxH: number;
  d: string;
  suggested: boolean;
  active: boolean;
  dim: boolean;
  title: string;
  sub: string;
  warn: string;
  labelX: number;
  labelY: number;
}
export interface SceneEdge {
  id: string;
  d: string;
  hitD: string;
  declared: boolean;
  width: number;
  opacity: number;
  color: string;
  arrow: boolean;
  membership?: boolean;
}
export interface SceneLabel {
  id: string;
  x: number;
  y: number;
  text: string;
  suffix: string;
  suffixColor: string;
  project: boolean;
  opacity: number;
}
export interface SceneTether {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export interface Scene {
  tethers: SceneTether[];
  ghosts: Array<{ id: string; x: number; y: number }>;
  hulls: SceneHull[];
  edges: SceneEdge[];
  nodes: SceneNode[];
  labels: SceneLabel[];
  edgeLabels: Array<{ id: string; x: number; y: number; text: string }>;
  /** Ids desenhados (para navegação por teclado e contagem). */
  shown: string[];
  total: number;
}

const zoomScale = (k: number): number => Math.max(0.8, Math.min(1.5, k));
const ARROWS = new Set(['blocks', 'originated_from', 'inspired_by', 'uses']);

export function worldPoints(
  g: GraphResult,
  ids?: Iterable<string>,
): Array<{ x: number; y: number }> {
  const want = ids ? new Set(ids) : null;
  return g.nodes.filter((n) => !want || want.has(n.id)).map((n) => ({ x: n.x, y: n.y }));
}

/** Pontos para enquadrar: foco = membros da constelação; senão todos os projetos e tarefas soltas. */
export function fitTarget(g: GraphResult, focus: string | null): Array<{ x: number; y: number }> {
  if (focus === '_loose')
    return g.nodes
      .filter((n) => n.type === 'task' && !n.project_id)
      .map((n) => ({ x: n.x, y: n.y }));
  if (focus) {
    const c = g.constellations.find((x) => x.tag === focus);
    if (c) return worldPoints(g, c.members);
    const grp = g.groups.find((x) => x.key === focus);
    if (grp) return worldPoints(g, grp.members);
  }
  return g.nodes
    .filter((n) => n.type === 'project' || !n.project_id)
    .map((n) => ({ x: n.x, y: n.y }));
}

export function fitScene(
  g: GraphResult,
  focus: string | null,
  width: number,
  height: number,
  entity: string | null = null,
): View {
  if (entity) {
    const selected = g.nodes.find((n) => n.id === entity);
    const parent = selected?.type === 'project' ? entity : selected?.project_id;
    return fitView(worldPoints(g, neighborIds(g, parent || entity)), width, height, 120);
  }
  return fitView(fitTarget(g, focus), width, height, focus ? 90 : 55);
}

export function buildScene(a: SceneArgs): Scene {
  const { graph, idx, view, width, height, lens, entity, focus, filters, hits, now } = a;
  const k = view.k;
  const deg = degrees(graph);
  const filt = hasFilters(filters);
  const near = entity ? neighborIds(graph, entity) : a.edge ? edgeEnds(graph, a.edge) : null;

  // ---- quais nós entram (divulgação progressiva) ----
  const focusTag = focus && focus !== '_loose' ? focus : null;
  const members = focusMembers(graph, focus);
  // foco numa constelação: todos os que pertencem a ela (inclusive pontes); numa ilha de categoria: seus projetos
  const inFocus = (n: GraphNode): boolean =>
    !members || members.has(n.project_id ?? n.id) || members.has(n.id);
  const taskShown = (t: GraphNode): boolean => {
    if (hits?.has(t.id)) return true;
    if (entity && (near?.has(t.id) ?? false)) return true;
    if (!t.project_id) return !focus || focus === '_loose';
    if (lens === 'work') return (!focus || inFocus(t)) && t.status === 'doing';
    return false; // tarefas surgem no contexto do projeto, sem enxame ao aproximar a ilha
  };
  let candidates = graph.nodes.filter((n) => (n.type === 'project' ? true : taskShown(n)));
  const cap = Math.max(90, Math.round(90 * k * k * (focus ? 3 : 1)));
  if (candidates.length > cap) {
    const keep = new Set(
      [...candidates]
        .sort((x, y) => rank(y, idx, deg) - rank(x, idx, deg) || (x.id < y.id ? -1 : 1))
        .slice(0, cap)
        .map((n) => n.id),
    );
    if (near) near.forEach((id) => keep.add(id));
    if (hits) hits.forEach((id) => keep.add(id));
    if (focusTag) candidates.filter(inFocus).forEach((n) => keep.add(n.id));
    candidates = candidates.filter((n) => keep.has(n.id));
  }
  const shownSet = new Set(candidates.map((n) => n.id));
  const total = graph.nodes.filter((n) => n.type === 'project' || taskShown(n)).length;

  const px = (n: GraphNode) => toScreen(view, n);
  const radius = (n: GraphNode): number =>
    (n.type === 'task'
      ? 4.6
      : (n.status === 'paused' ? 0.72 : 1) *
        Math.min(
          16,
          6 +
            Math.sqrt((deg.get(n.id) ?? 0) + (n.signals ? n.signals.open + n.signals.doing : 0)) *
              2.4,
        )) * zoomScale(k);

  const blocked: Box[] = [
    { x: 0, y: 0, w: width, h: 36 }, // orientação
    { x: width - 110, y: 36, w: 110, h: 28 }, // reorganizar
    { x: 8, y: height - 92, w: Math.min(320, width - 24), h: 34 }, // seletor de ilha
    { x: width - 135, y: height - 54, w: 135, h: 54 }, // zoom
    { x: 0, y: height - 40, w: 160, h: 40 }, // legenda
  ];
  const nodes: SceneNode[] = candidates.map((n) => {
    const p = px(n);
    const r = radius(n);
    const dim =
      Boolean(near && !near.has(n.id)) ||
      Boolean(hits && !hits.has(n.id)) ||
      Boolean(focus && !inFocus(n) && !near?.has(n.id) && !hits?.has(n.id)) ||
      (filt && !matches(n, idx, filters, now));
    if (!dim) blocked.push({ x: p.x - r - 2, y: p.y - r - 2, w: r * 2 + 4, h: r * 2 + 4 });
    return {
      id: n.id,
      bridge:
        n.type === 'project' &&
        n.constellations.filter((t) => idx.constellations.get(t)?.state === 'declared').length > 1,
      type: n.type,
      x: p.x,
      y: p.y,
      r,
      status: n.status,
      opacity: dim ? 0.16 : 1,
      selected: entity === n.id,
      late: n.type === 'project' ? (n.signals?.late ?? 0) > 0 : n.late,
      doing: n.type === 'project' ? (n.signals?.doing ?? 0) > 0 : n.status === 'doing',
    };
  });
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  // ---- contornos das constelações (só linha) e seus títulos ----
  const hulls: SceneHull[] = [];
  const titleBoxes: Box[] = [];
  const addHull = (
    tag: string,
    kind: SceneHull['kind'],
    memberIds: string[],
    title: string,
    sub: string,
    warn: string,
    suggested: boolean,
    topLine = '',
  ): void => {
    const pts = memberIds.map((id) => nodeById.get(id)).filter((n): n is SceneNode => !!n);
    if (!pts.length) return;
    const pad = 26 + Math.min(k, 2) * 10;
    const ys = pts.map((p) => p.y);
    const xs = pts.map((p) => p.x);
    const top = Math.min(...ys) - pad;
    const bot = Math.max(...ys) + pad;
    const x0 = Math.min(...xs) - pad;
    const x1 = Math.max(...xs) + pad;
    const cx = (x0 + x1) / 2;
    const midY = (top + bot) / 2;
    const abbreviate = (t: string): string => (t.length > 24 ? `${t.slice(0, 23)}…` : t);
    // do mais informativo ao mais compacto: título + contagem + resumo → só título e contagem → título curto
    const variants = [
      { title, top: topLine },
      { title, top: '' },
      { title: abbreviate(title), top: '' },
    ].filter((v, i, all) => i === 0 || v.top !== all[i - 1]!.top || v.title !== all[i - 1]!.title);

    interface Placed {
      v: { title: string; top: string };
      boxH: number;
      half: number;
      at: [number, number];
    }
    const fits = (b: Box): boolean =>
      b.x >= 2 &&
      b.x + b.w <= width - 2 &&
      b.y >= 2 &&
      b.y + b.h <= height - 2 &&
      !blocked.some((q) => overlapsBox(q, b));
    let chosen: Placed | null = null;
    for (const v of entity || a.edge ? [] : variants) {
      const boxH = v.top ? 50 : 34;
      const w1 = a.textWidth(v.title, '500 15px Georgia');
      const w2 = Math.max(
        a.textWidth(sub + warn, '12px Inter'),
        v.top ? a.textWidth(v.top, '12px Inter') : 0,
      );
      const half = Math.max(w1, w2) / 2 + 8;
      // prefere o lado de fora (longe do centro do mapa); depois o oposto, os cantos e os flancos
      const above: Array<[number, number]> = [
        [cx, top - boxH],
        [x0 + half, top - boxH],
        [x1 - half, top - boxH],
        [cx, top - boxH - 24],
      ];
      const below: Array<[number, number]> = [
        [cx, bot + 2],
        [x0 + half, bot + 2],
        [x1 - half, bot + 2],
        [cx, bot + 26],
      ];
      const flanks: Array<[number, number]> = [
        [x0 - half - 6, midY - boxH / 2],
        [x1 + half + 6, midY - boxH / 2],
      ];
      const tries =
        midY < height / 2 ? [...above, ...below, ...flanks] : [...below, ...above, ...flanks];
      for (const offset of [24, 48, 72, 96]) {
        tries.push(
          [cx, Math.max(4, top - boxH - offset)],
          [cx, Math.min(height - boxH - 4, bot + offset)],
        );
        tries.push(
          [Math.max(half + 4, x0 - half - 6), midY - boxH / 2 + offset],
          [Math.min(width - half - 4, x1 + half + 6), midY - boxH / 2 - offset],
        );
      }
      const hit = tries.find((t) => fits({ x: t[0] - half, y: t[1], w: half * 2, h: boxH }));
      if (hit) {
        chosen = { v, boxH, half, at: hit };
        break;
      }
    }
    if (!chosen) {
      hulls.push({
        tag,
        kind,
        top: '',
        boxH: 0,
        d: hullPath(pts, pad),
        suggested,
        active: focus === tag || lens === 'theme',
        dim: Boolean((focus && focus !== tag) || (near && !pts.some((p) => near.has(p.id)))),
        title: '',
        sub: '',
        warn: '',
        labelX: 0,
        labelY: 0,
      });
      return; // o contorno fica; o seletor fornece o nome quando não cabe no desenho
    }
    const pick = chosen;
    const { half, boxH } = pick;
    const lx = Math.max(half, Math.min(width - half, pick.at[0]));
    const ly = Math.max(2, pick.at[1]);
    titleBoxes.push({ x: lx - half, y: ly, w: half * 2, h: boxH });
    blocked.push({ x: lx - half, y: ly, w: half * 2, h: boxH });
    hulls.push({
      tag,
      kind,
      top: pick.v.top,
      boxH,
      d: hullPath(pts, pad),
      suggested,
      active: focus === tag || lens === 'theme',
      dim: Boolean((focus && focus !== tag) || (near && !pts.some((p) => near.has(p.id)))),
      title: pick.v.title,
      sub,
      warn,
      labelX: lx,
      labelY: ly,
    });
  };
  const focusedConstellation =
    focusTag && idx.constellations.has(focusTag) ? idx.constellations.get(focusTag) : undefined;
  if (lens === 'theme' && !focusTag) {
    // Temas: todas as constelações, sobrepostas, para explorar os cruzamentos
    for (const c of graph.constellations) {
      const mem = c.members.filter((id) => shownSet.has(id));
      const sub = `${c.stats.projects} projetos${c.stats.doing ? ` · ${c.stats.doing} em andamento` : ''}`;
      addHull(
        c.tag,
        'constellation',
        mem,
        c.name + (c.state === 'suggested' ? ' · sugerida' : ''),
        sub,
        '',
        c.state === 'suggested',
      );
    }
  } else if (focusedConstellation) {
    // foco numa constelação: o contorno envolve todos os membros, inclusive as pontes
    const c = focusedConstellation;
    const sub = `${c.stats.projects} projetos${c.stats.doing ? ` · ${c.stats.doing} em andamento` : ''}`;
    const stalled = c.state === 'declared' && c.stats.quiet_days > STALLED_DAYS;
    addHull(
      c.tag,
      'constellation',
      c.members.filter((id) => shownSet.has(id)),
      c.name,
      sub,
      stalled ? ` · parada há ${c.stats.quiet_days} d` : '',
      c.state === 'suggested',
    );
  } else {
    // Ecossistema: uma ilha por projeto (partição), sem contornos sobrepostos
    for (const g of graph.groups.filter((g) => !focus || g.key === focus)) {
      const mem = g.members.filter((id) => shownSet.has(id));
      const c = g.kind === 'constellation' ? idx.constellations.get(g.key) : undefined;
      const st = g.stats;
      const bits = [
        `${st.projects} projetos`,
        st.active !== st.projects ? `${st.active} ativos` : '',
        st.doing ? `${st.doing} em andamento` : '',
        st.late ? `${st.late} atrasada${st.late > 1 ? 's' : ''}` : '',
      ].filter(Boolean);
      const stalled = g.kind === 'constellation' && st.active > 0 && st.quiet_days > STALLED_DAYS;
      addHull(
        g.key,
        g.kind,
        mem,
        g.name + (c?.state === 'suggested' ? ' · sugerida' : ''),
        focus ? bits.join(' · ') : `${st.projects} projetos`,
        stalled ? ` · parada há ${st.quiet_days} d` : '',
        c?.state === 'suggested' || g.kind !== 'constellation',
        '',
      );
    }
  }
  const loose = candidates.filter((n) => n.type === 'task' && !n.project_id).map((n) => n.id);
  if (loose.length) addHull('_loose', 'loose', loose, `Soltas · ${loose.length}`, '', '', true);

  // ---- arestas em camadas ----
  const edges: SceneEdge[] = [];
  const edgeLabelCandidates: Array<{ e: GraphEdge; x: number; y: number; force: boolean }> = [];
  for (const e of graph.edges) {
    const s = nodeById.get(e.source);
    const t = nodeById.get(e.target);
    if (!s || !t) continue;
    const isSel = a.edge === e.id;
    const touch = entity !== null && (e.source === entity || e.target === entity);
    const sn = idx.nodes.get(e.source)!;
    const tn = idx.nodes.get(e.target)!;
    const bothProjects = sn.type === 'project' && tn.type === 'project';
    let show = isSel || touch;
    if (!show) {
      if (focusTag) show = bothProjects && inFocus(sn) && inFocus(tn);
      else if (lens === 'eco') show = e.origin === 'declared' && bothProjects;
      else if (lens === 'work') show = !bothProjects || e.type === 'blocks';
      else if (lens === 'theme') show = bothProjects;
      else show = ARROWS.has(e.type) && e.origin === 'declared' && bothProjects;
    }
    if (!show) continue;
    const mx = (s.x + t.x) / 2;
    const my = (s.y + t.y) / 2;
    const cx = mx - (t.y - s.y) * 0.08;
    const cy = my + (t.x - s.x) * 0.08;
    let opacity = 0.5;
    if (near) opacity = isSel || touch ? 0.95 : 0.06;
    if (hits) opacity = 0.08;
    const arrow = lens === 'hist' || lens === 'work' || ARROWS.has(e.type);
    let ex = t.x;
    let ey = t.y;
    if (arrow) {
      const dx = t.x - cx;
      const dy = t.y - cy;
      const dl = Math.hypot(dx, dy) || 1;
      ex = t.x - (dx / dl) * (t.r + 3);
      ey = t.y - (dy / dl) * (t.r + 3);
    }
    edges.push({
      id: e.id,
      d: `M${s.x},${s.y}Q${cx},${cy} ${ex},${ey}`,
      hitD: `M${s.x},${s.y}Q${cx},${cy} ${t.x},${t.y}`,
      declared: e.origin === 'declared',
      width: (0.8 + Math.min(e.weight, 3) * 0.45) * (isSel ? 1.5 : 1),
      opacity,
      color: isSel ? COLORS.ink : e.type === 'blocks' ? COLORS.terra : COLORS.quiet,
      arrow,
    });
    if (isSel || touch || (focusTag && k > 1.4)) {
      edgeLabelCandidates.push({
        e,
        x: 0.25 * s.x + 0.5 * cx + 0.25 * t.x,
        y: 0.25 * s.y + 0.5 * cy + 0.25 * t.y,
        force: isSel,
      });
    }
  }

  for (const n of nodes.filter((n) => n.type === 'task')) {
    const t = idx.nodes.get(n.id)!;
    const p = t.project_id ? nodeById.get(t.project_id) : undefined;
    if (p)
      edges.push({
        id: `member:${n.id}`,
        d: `M${p.x},${p.y}L${n.x},${n.y}`,
        hitD: '',
        declared: true,
        width: 1,
        opacity: n.opacity * 0.6,
        color: COLORS.line,
        arrow: false,
        membership: true,
      });
  }

  // ---- rótulos de nós ----
  // "novo" só informa quando é exceção: se a maioria dos projetos é recente (base recém-importada), some.
  const winDays = filters.windowDays ?? NEW_DAYS;
  const recentShare =
    idx.projects.filter((p) => daysSince(p.created_at, now) <= winDays).length /
    Math.max(1, idx.projects.length);
  const newIsNews = recentShare <= 0.4;
  const labelInfo = new Map<
    string,
    { text: string; suffix: string; color: string; project: boolean }
  >();
  const items: LabelItem[] = [];
  const smallUniverse = idx.projects.length <= 12;
  const overview = !entity && !focus && !hits && !filt;
  const budget = width < 500 ? 3 : 8;
  const overviewIds = new Set<string>();
  const groupsLabeled = new Set<string>();
  for (const p of [...idx.projects].sort((x, y) => rank(y, idx, deg) - rank(x, idx, deg))) {
    if (overviewIds.size >= budget) break;
    const group = p.group ?? p.id;
    if (groupsLabeled.has(group)) continue;
    groupsLabeled.add(group);
    overviewIds.add(p.id);
  }
  for (const sn of nodes) {
    const n = idx.nodes.get(sn.id)!;
    const isP = n.type === 'project';
    let priority = rank(n, idx, deg);
    if (entity === n.id) priority += 1e6;
    if (near?.has(n.id)) priority += 1e4;
    if (hits?.has(n.id)) priority += 1e5;
    const matched = filt && matches(n, idx, filters, now);
    if (matched) priority += 500;
    if (lens === 'work' && !isP) priority += 60;
    const explicit = entity === n.id || Boolean(near?.has(n.id)) || Boolean(hits?.has(n.id));
    if (focus && !inFocus(n) && !explicit) continue;
    if (near && !near.has(n.id) && !hits?.has(n.id)) continue;
    if (hits && !hits.has(n.id) && !near?.has(n.id)) continue;
    const forced = entity === n.id;
    const allowed =
      explicit ||
      matched ||
      (overview && overviewIds.has(n.id)) ||
      (isP && (Boolean(focus) || smallUniverse || k > 1.35)) ||
      (!isP && (lens === 'work' || !n.project_id));
    if (!allowed || (overview && isP && !overviewIds.has(n.id))) continue;
    let suffix = '';
    let color = COLORS.quiet;
    if (isP) {
      const quiet = n.signals?.quiet_days ?? 0;
      if (newIsNews && daysSince(n.created_at, now) <= (filters.windowDays ?? NEW_DAYS)) {
        suffix = 'novo';
        color = COLORS.terra;
      } else if (n.status === 'completed') suffix = 'concluído';
      else if (n.status === 'paused') {
        suffix = 'pausado';
        color = COLORS.warn;
      } else if (quiet > STALLED_DAYS) {
        suffix = `parado ${quiet} d`;
        color = COLORS.warn;
      }
    } else if (n.late && n.due_date) {
      suffix = 'atrasada';
      color = COLORS.danger;
    }
    const font = isP ? '500 14px Georgia' : '12px Inter';
    const limit = Math.min(isP ? 220 : 260, width - 48);
    let title = n.title;
    while (title.length > 8 && a.textWidth(title, font) > limit)
      title = title.slice(0, -2).replace(/…$/, '') + '…';
    const w = a.textWidth(title, font) + (suffix ? a.textWidth(` · ${suffix}`, '11px Inter') : 0);
    labelInfo.set(n.id, { text: title, suffix, color, project: isP });
    items.push({ id: n.id, x: sn.x, y: sn.y, r: sn.r, w, h: isP ? 17 : 15, priority, forced });
  }
  const placed = placeLabels(items, blocked, width, height);
  const labels: SceneLabel[] = placed.map((p) => {
    const info = labelInfo.get(p.id)!;
    const dim =
      Boolean(near && !near.has(p.id)) ||
      (filt && !matches(idx.nodes.get(p.id)!, idx, filters, now));
    return {
      id: p.id,
      x: p.x,
      y: p.y + (info.project ? 13 : 11),
      text: info.text,
      suffix: info.suffix,
      suffixColor: info.color,
      project: info.project,
      opacity: dim ? 0.2 : 1,
    };
  });
  const labelBoxes: Box[] = placed.map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h }));

  // ---- rótulos de aresta (depois dos nós, com colisão) ----
  const edgeLabels: Scene['edgeLabels'] = [];
  const taken = [...blocked, ...labelBoxes];
  for (const c of edgeLabelCandidates.sort((x, y) => Number(y.force) - Number(x.force))) {
    const text = (c.e.origin === 'declared' ? '' : 'derivada · ') + labelOf(c.e);
    const w = a.textWidth(text, 'italic 12px Inter');
    // tenta o ponto médio e, se colidir, posições deslocadas acima/abaixo da curva
    let spot: { dy: number; box: Box } | null = null;
    for (const dy of [0, -16, 16, -32, 32]) {
      const box = { x: c.x - w / 2, y: c.y - 8 + dy, w, h: 15 };
      if (
        box.x >= 2 &&
        box.x + box.w <= width - 2 &&
        box.y >= 2 &&
        box.y + box.h <= height - 2 &&
        !taken.some((q) => overlapsBox(q, box))
      ) {
        spot = { dy, box };
        break;
      }
    }
    if (!spot) continue;
    taken.push(spot.box);
    edgeLabels.push({ id: c.e.id, x: c.x, y: c.y + 4 + spot.dy, text });
  }

  const ghosts = (a.ghosts ?? [])
    .filter((g) => g.type === 'project')
    .map((g) => ({ id: g.id, ...toScreen(view, g) }));
  // pontes: ao selecionar um projeto, fio pontilhado até as outras ilhas em que ele também está
  const tethers: SceneTether[] = [];
  const sel = entity ? idx.nodes.get(entity) : undefined;
  const selNode = entity ? nodeById.get(entity) : undefined;
  if (sel && selNode && sel.type === 'project') {
    for (const tag of sel.constellations) {
      if (tag === sel.group || idx.constellations.get(tag)?.state !== 'declared') continue;
      const mem = (
        graph.groups.find((g) => g.key === tag)?.members ??
        idx.constellations.get(tag)?.members ??
        []
      )
        .map((id) => nodeById.get(id))
        .filter((n): n is SceneNode => !!n && n.id !== entity);
      if (!mem.length) continue;
      tethers.push({
        id: tag,
        x1: selNode.x,
        y1: selNode.y,
        x2: mem.reduce((t, n) => t + n.x, 0) / mem.length,
        y2: mem.reduce((t, n) => t + n.y, 0) / mem.length,
      });
    }
  }
  return {
    tethers,
    ghosts,
    hulls,
    edges,
    nodes,
    labels,
    edgeLabels,
    shown: nodes.map((n) => n.id),
    total,
  };
}

const EDGE_LABELS: Record<string, string> = {
  related_to: 'relacionado',
  originated_from: 'surgiu de',
  inspired_by: 'inspirado por',
  uses: 'usa',
  blocks: 'trava',
  depends_on: 'depende de',
  contains: 'contém',
  evolved_from: 'evoluiu de',
  shares_theme: 'compartilha tema',
  references: 'referencia',
  implements: 'implementa',
  generated: 'gerou',
};
export const labelOf = (e: GraphEdge): string => EDGE_LABELS[e.type] ?? e.type.replace(/_/g, ' ');

function edgeEnds(g: GraphResult, id: string): Set<string> | null {
  const e = g.edges.find((x) => x.id === id);
  return e ? new Set([e.source, e.target]) : null;
}
