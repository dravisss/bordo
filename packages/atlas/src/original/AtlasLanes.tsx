import { useEffect, useMemo, useRef, useState } from 'react';
import type { GraphResult, LanesResult } from './types';
import { STALLED_DAYS, hasFilters, indexGraph, knownSince, matches, projectStatus } from './model';
import type { Filters } from './model';
import { COLORS } from './scene';
import { dayString, monthTicks, parseDay, shortDay } from './time';

interface Props {
  graph: GraphResult;
  domain: { start: string; end: string } | null;
  at: string | null;
  entity: string | null;
  filters: Filters;
  hits: Set<string> | null;
  lanesData?: LanesResult | null;
  onEntity: (id: string) => void;
}

const ROW = 34;
const HEAD = 30;

/** Cada projeto é uma linha no tempo: barra de vida, registros, conclusões e prazos vencidos. */
export function AtlasLanes({ graph, domain, at, entity, filters, hits, lanesData, onEntity }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const idx = useMemo(() => indexGraph(graph), [graph]);
  const now = useMemo(() => new Date(graph.meta.generated_at), [graph]);
  const lanes = { data: lanesData ?? null, error: '' };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(320, el.getBoundingClientRect().width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (!domain) return <p className="a-empty">Carregando o eixo de tempo…</p>;
  const start = new Date(domain.start).getTime();
  const end = new Date(domain.end).getTime();
  const labelW = Math.min(240, width * 0.3);
  const plotW = width - labelW - 24;
  const chars = Math.max(8, Math.floor((labelW-20)/7.2));
  const x = (t: number): number => labelW + ((t - start) / (end - start)) * plotW;
  const cursor = parseDay(at)?.getTime() ?? end;
  const filt = hasFilters(filters);

  // agrupa pela primeira constelação declarada; o resto vai para "Sem constelação"
  const declared = graph.constellations.filter((c) => c.state === 'declared');
  const used = new Set<string>();
  const groups: Array<{ title: string; ids: string[] }> = [];
  for (const c of declared) {
    const ids = c.members.filter((id) => !used.has(id) && idx.nodes.get(id)?.type === 'project');
    ids.forEach((id) => used.add(id));
    if (ids.length) groups.push({ title: c.name, ids });
  }
  const rest = idx.projects.filter((p) => !used.has(p.id)).map((p) => p.id);
  if (rest.length)
    groups.push({ title: declared.length ? 'Sem constelação' : 'Projetos', ids: rest });

  const marksBy = new Map((lanes.data?.lanes ?? []).map((l) => [l.project_id, l.marks]));
  const lateTasks = idx.tasks.filter((t) => t.late && t.due_date && t.project_id);
  const rows: Array<{ head: string } | { id: string }> = [];
  for (const g of groups) {
    rows.push({ head: g.title });
    g.ids
      .sort((a, b) => (knownSince(idx.nodes.get(a)!) < knownSince(idx.nodes.get(b)!) ? -1 : 1))
      .forEach((id) => rows.push({ id }));
  }
  const height = HEAD + rows.length * ROW + 12;

  return (
    <div className="atlas-lanes" ref={box}>
      <p className="a-coverage">
        Cada linha começa no primeiro registro disponível. Marcas escuras indicam observações,
        claras indicam registros e laranja indica decisões. Aponte uma marca para ler os detalhes.
      </p>
      <svg width={width} height={height} role="img" aria-label="Linhas do tempo por projeto">
        {monthTicks(new Date(start), new Date(end), 9).map((t) => {
          const px = labelW + t.pos * plotW;
          return (
            <g key={`${t.label}${t.pos}`}>
              <line x1={px} x2={px} y1={HEAD - 4} y2={height} stroke="#e2e7e2" />
              <text x={px} y={HEAD - 10} className="a-lane-tick" textAnchor="middle">
                {t.label}
              </text>
            </g>
          );
        })}
        {rows.map((r, i) => {
          const y = HEAD + i * ROW;
          if ('head' in r) {
            return (
              <text key={`h${i}`} x={10} y={y + 22} className="a-lane-head">
                {r.head.toUpperCase()}
              </text>
            );
          }
          const n = idx.nodes.get(r.id)!;
          const dim = (filt && !matches(n, idx, filters, now)) || Boolean(hits && !hits.has(n.id));
          const created = new Date(knownSince(n)).getTime();
          const st = projectStatus(n);
          const marks = marksBy.get(n.id) ?? [];
          const visibleEnd = Math.max(created, Math.min(cursor, end));
          const stalled = n.status === 'active' && (n.signals?.quiet_days ?? 0) > STALLED_DAYS;
          return (
            <g
              key={n.id}
              className={`a-lane${entity === n.id ? ' sel' : ''}`}
              opacity={dim ? 0.25 : 1}
              tabIndex={0}
              role="button"
              aria-label={`${n.title}, ${st.label}`}
              onClick={() => onEntity(n.id)}
              onKeyDown={(e) => e.key === 'Enter' && onEntity(n.id)}
            >
              <rect className="bg" x={0} y={y - 2} width={width} height={ROW - 2} />
              <text x={10} y={y + 17} className="a-lane-name">
                <title>{n.title}</title>
                {n.title.length > chars ? `${n.title.slice(0, chars-1)}…` : n.title}
              </text>
              {created <= end && (
                <>
                  <rect
                    x={x(created)}
                    y={y + 8}
                    width={Math.max(2, x(visibleEnd) - x(created))}
                    height={8}
                    rx={2}
                    fill={n.status === 'paused' ? '#f1e4c0' : '#e3e8e3'}
                  />
                  {x(end) - x(visibleEnd) > 2 && (
                    <rect
                      x={x(visibleEnd)}
                      y={y + 8}
                      width={x(end) - x(visibleEnd)}
                      height={8}
                      rx={2}
                      fill="#f2f5ef"
                    />
                  )}
                </>
              )}
              {marks.map((m, k) => {
                const t = new Date(m.t).getTime();
                return (
                  <rect
                    key={k}
                    x={x(t) - 0.9}
                    y={y + 4}
                    width={1.8}
                    height={16}
                    fill={
                      m.k === 'done' ? COLORS.terra : m.k === 'observed' ? COLORS.ink : COLORS.soft
                    }
                    opacity={t > cursor ? 0.25 : 1}
                  >
                    <title>{`${m.k === 'observed' ? 'Observação' : 'Registro'} ${shortDay(dayString(new Date(m.t)))}: ${m.text} · Registrado no Bordo ${shortDay(dayString(new Date(m.recorded_at)))}${m.source ? `. Fonte: ${m.source}` : ''}`}</title>
                  </rect>
                );
              })}
              {lateTasks
                .filter((t) => t.project_id === n.id)
                .map((t) => {
                  const px = x(parseDay(t.due_date)!.getTime());
                  return (
                    <path key={t.id} d={`M${px - 4},${y + 1}l8,0l-4,7z`} fill={COLORS.danger} />
                  );
                })}
              {stalled && !at && (
                <text
                  x={Math.min(x(end) - 8, width - 12)}
                  y={y + 30}
                  textAnchor="end"
                  className="a-lane-warn"
                >
                  parado há {n.signals!.quiet_days} d
                </text>
              )}
            </g>
          );
        })}
        <line
          x1={x(end)}
          x2={x(end)}
          y1={HEAD - 6}
          y2={height}
          stroke={COLORS.terra}
          strokeDasharray="3 3"
        />
        {at && (
          <line
            x1={x(cursor)}
            x2={x(cursor)}
            y1={HEAD - 6}
            y2={height}
            stroke="#315c4c"
            strokeWidth="2"
            opacity="0.7"
          />
        )}
      </svg>
      {lanes.error && (
        <p className="a-banner">Não foi possível carregar os registros: {lanes.error}</p>
      )}
    </div>
  );
}
