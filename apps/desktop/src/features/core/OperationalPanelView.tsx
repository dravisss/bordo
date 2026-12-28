import { isWorkConversation } from '@bordo/domain';
import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Compass,
  ExternalLink,
  MessageSquare,
  Pin,
  Sparkles,
  Check,
  X,
} from 'lucide-react';
import type { HarnessId, SessionRecord } from '@bordo/domain';
import { Button, cx } from '@bordo/ui';
import { MiniChart } from '@/components/surfaces/mini-chart';
import { StatusDot } from '@/components/agent/status-dot';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useBordoStore } from '../../store/useBordoStore';
import { desktopRestriction, openOriginThread } from '../../bridge/client';
import { HermesPanel } from '../system/HermesPanel';
import { SessionHistogram30d } from './VisualWidgets';

const HARNESSES: HarnessId[] = ['Hermes', 'Codex', 'Claude', 'Antigravity'];

const HARNESS_STYLE: Record<
  HarnessId | 'Graphiti',
  { dot: string; text: string; bg: string; border: string; bar: string }
> = {
  Hermes: {
    dot: 'bg-[#558f79]',
    text: 'text-[#558f79] dark:text-[#6fb096]',
    bg: 'bg-[#558f79]/12',
    border: 'border-[#558f79]/40',
    bar: '#558f79',
  },
  Codex: {
    dot: 'bg-[#c56744]',
    text: 'text-[#b55d3d] dark:text-[#d68262]',
    bg: 'bg-[#c56744]/12',
    border: 'border-[#c56744]/40',
    bar: '#c56744',
  },
  Claude: {
    dot: 'bg-[#c78b2a]',
    text: 'text-[#a87018] dark:text-[#e2a84b]',
    bg: 'bg-[#c78b2a]/12',
    border: 'border-[#c78b2a]/40',
    bar: '#c78b2a',
  },
  Antigravity: {
    dot: 'bg-[#4f84a8]',
    text: 'text-[#3b6d8c] dark:text-[#6aa2c7]',
    bg: 'bg-[#4f84a8]/12',
    border: 'border-[#4f84a8]/40',
    bar: '#4f84a8',
  },
  Graphiti: {
    dot: 'bg-[#8f74cf]',
    text: 'text-[#7b5ec0] dark:text-[#a890e0]',
    bg: 'bg-[#8f74cf]/12',
    border: 'border-[#8f74cf]/40',
    bar: '#8f74cf',
  },
};

type WindowKey = '24h' | '7d' | 'all';
type LensKey = 'matrix' | 'situation' | 'lanes';

function relTime(iso?: string): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  const diff = Math.max(0, Date.now() - ts);
  const m = Math.floor(diff / 60000);
  if (m < 2) return 'agora';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function smartSessionLabel(s?: Pick<SessionRecord, 'title' | 'preview'>): string {
  if (!s) return 'Sem atividade recente';
  const t = (s.title || '').trim();
  const prev = (s.preview || '').replace(/\s+/g, ' ').trim();
  const isTechId =
    /^(Codex|Hermes|Claude|Antigravity)\s*[·:-]\s*[0-9a-f-]{5,}$/i.test(t) ||
    /^[0-9a-f-]{8,}$/i.test(t) ||
    t.length < 4;
  return isTechId && prev ? prev : t || prev || 'Sessão registrada';
}

function trendIndicator(values?: number[]): { symbol: string; cls: string; title: string } {
  const arr = values && values.length >= 10 ? values : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const prev = arr.slice(-10, -5).reduce((a, b) => a + b, 0);
  const curr = arr.slice(-5).reduce((a, b) => a + b, 0);
  if (curr > prev * 1.15 && curr >= 2)
    return { symbol: '↗', cls: 'text-moss font-bold', title: 'Acelerando nos últimos 5 dias' };
  if (prev > curr * 1.35 && prev >= 2)
    return { symbol: '↘', cls: 'text-[#c78b2a] font-bold', title: 'Desacelerando nos últimos 5 dias' };
  return { symbol: '→', cls: 'text-ink-quiet', title: 'Ritmo estável' };
}

function QuickCaptureBar() {
  const [text, setText] = useState('');
  const captureNote = useBordoStore((s) => s.captureNote);
  return (
    <form
      className="flex items-center gap-2 bg-card border border-line-input rounded-[8px] px-3.5 py-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        captureNote(text, null);
        setText('');
      }}
    >
      <input
        className="flex-1 min-w-0 bg-transparent border-0 text-[13.5px] text-foreground placeholder:text-muted outline-none"
        aria-label="Captura rápida"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Registrar uma nota ou tarefa solta…"
      />
      <Button size="sm" type="submit" disabled={!text.trim()} variant="primary">
        Registrar
      </Button>
    </form>
  );
}

export function OperationalPanelView() {
  const {
    dataset,
    rooms,
    busyRoomId,
    navigate,
    selectRoom,
    createRoom,
    toggleProjectPin,
  } = useBordoStore();

  const [win, setWin] = useState<WindowKey>('24h');
  const [harnessFilter, setHarnessFilter] = useState<HarnessId | 'all'>('all');
  const [lens, setLens] = useState<LensKey>('matrix');
  const [laneGroup, setLaneGroup] = useState<'harness' | 'project'>('harness');
  const [search, setSearch] = useState('');
  const [onlyOverlap, setOnlyOverlap] = useState(false);
  const [showAllRows, setShowAllRows] = useState(false);
  const [feedKind, setFeedKind] = useState<'all' | 'session' | 'decision'>('all');
  const [histDate, setHistDate] = useState<string | null>(null);
  const [expandedProjectId, setExpandedProjectId] = useState<string | null>(null);
  const [hermesOpen, setHermesOpen] = useState(false);
  const [inspected, setInspected] = useState<{ projectId: string; harness?: HarnessId } | null>(
    null,
  );
  const [reviewedOverlaps, setReviewedOverlaps] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('bordo:panel-reviewed-overlaps') || '{}');
    } catch {
      return {};
    }
  });

  const inWindow = React.useCallback(
    (iso?: string) => {
      if (!iso || win === 'all') return true;
      const ts = Date.parse(iso);
      if (Number.isNaN(ts)) return false;
      const age = Date.now() - ts;
      return win === '24h' ? age <= 86400000 * 2 : age <= 86400000 * 7;
    },
    [win],
  );

  const projectRows = useMemo(() => {
    const sessByProj = new Map<string, SessionRecord[]>();
    for (const s of dataset.sessions.filter(isWorkConversation)) {
      if (s.archived) continue;
      const arr = sessByProj.get(s.projectId) ?? [];
      arr.push(s);
      sessByProj.set(s.projectId, arr);
    }
    const tasksByProj = new Map<string, { open: number; doing: number; completed: number }>();
    for (const t of dataset.tasks) {
      if (!t.projectId) continue;
      const cur = tasksByProj.get(t.projectId) ?? { open: 0, doing: 0, completed: 0 };
      if (t.status === 'completed') cur.completed += 1;
      else if (t.status === 'doing') cur.doing += 1;
      else cur.open += 1;
      tasksByProj.set(t.projectId, cur);
    }
    const factsByProj = new Map<string, { count: number; latest?: string }>();
    for (const f of dataset.memoryFacts) {
      const cur = factsByProj.get(f.projectId) ?? { count: 0 };
      cur.count += 1;
      if (!cur.latest) cur.latest = f.title;
      factsByProj.set(f.projectId, cur);
    }
    const procsByProj = new Map<string, typeof dataset.environment.processes>();
    for (const pr of dataset.environment.processes) {
      if (pr.state !== 'active' || !pr.projectId) continue;
      const arr = procsByProj.get(pr.projectId) ?? [];
      arr.push(pr);
      procsByProj.set(pr.projectId, arr);
    }
    const wtByProj = new Map<string, number>();
    for (const w of dataset.environment.worktrees) {
      if (!w.projectId) continue;
      wtByProj.set(w.projectId, (wtByProj.get(w.projectId) ?? 0) + 1);
    }

    return dataset.projects
      .filter((p) => p.status !== 'archived' && (!p.portfolioHidden || procsByProj.has(p.id) || wtByProj.has(p.id)))
      .map((p) => {
        const ps = (sessByProj.get(p.id) ?? []).sort((a, b) =>
          (b.updatedAt || '').localeCompare(a.updatedAt || ''),
        );
        const byTool: Record<HarnessId, SessionRecord[]> = {
          Hermes: [],
          Codex: [],
          Claude: [],
          Antigravity: [],
        };
        for (const s of ps) {
          if (HARNESSES.includes(s.tool as HarnessId)) {
            byTool[s.tool as HarnessId].push(s);
          }
        }
        const tCounts = tasksByProj.get(p.id) ?? { open: 0, doing: 0, completed: 0 };
        const fMeta = factsByProj.get(p.id) ?? { count: 0 };
        const pProcs = procsByProj.get(p.id) ?? [];
        const rssMiB = Math.round(pProcs.reduce((sum, x) => sum + (x.rssMiB || 0), 0) * 10) / 10;
        const semanticLine = p.nextStep?.trim()
          ? `Próximo passo: ${p.nextStep.trim()}`
          : fMeta.latest?.trim()
            ? fMeta.latest.trim()
            : ps[0]
              ? smartSessionLabel(ps[0])
              : p.category || 'Ativo';
        const activeHarnesses = HARNESSES.filter((h) =>
          byTool[h].some((s) => inWindow(s.updatedAt)),
        );
        return {
          project: p,
          sessions: ps,
          byTool,
          tasks: tCounts,
          factCount: fMeta.count,
          latestFact: fMeta.latest,
          processes: pProcs,
          rssMiB,
          worktrees: wtByProj.get(p.id) ?? 0,
          semanticLine,
          activeHarnesses,
        };
      })
      .sort((a, b) => {
        if (b.activeHarnesses.length !== a.activeHarnesses.length)
          return b.activeHarnesses.length - a.activeHarnesses.length;
        return (b.project.lastActivityAt || '').localeCompare(a.project.lastActivityAt || '');
      });
  }, [dataset, inWindow]);

  const projNames = useMemo(
    () => new Map(dataset.projects.map((p) => [p.id, p.name])),
    [dataset.projects],
  );

  const feed = useMemo(() => {
    const items: Array<{
      id: string;
      kind: 'session' | 'decision';
      tool: HarnessId | 'Graphiti';
      projectId: string;
      projectName: string;
      title: string;
      at: string;
    }> = [];
    for (const s of dataset.sessions.filter(isWorkConversation)) {
      if (s.archived || !s.updatedAt) continue;
      if (!HARNESSES.includes(s.tool as HarnessId)) continue;
      items.push({
        id: s.uid,
        kind: 'session',
        tool: s.tool as HarnessId,
        projectId: s.projectId,
        projectName: projNames.get(s.projectId) ?? s.projectId,
        title: smartSessionLabel(s),
        at: s.updatedAt,
      });
    }
    for (const f of dataset.memoryFacts) {
      if (f.kind !== 'decision' || !f.validFrom) continue;
      items.push({
        id: f.id,
        kind: 'decision',
        tool: 'Graphiti',
        projectId: f.projectId,
        projectName: projNames.get(f.projectId) ?? f.projectId,
        title: f.title,
        at: f.validFrom,
      });
    }
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
  }, [dataset.sessions, dataset.memoryFacts, projNames]);

  const overlaps = useMemo(
    () => projectRows.filter((r) => !reviewedOverlaps[r.project.id] && r.activeHarnesses.length >= 2),
    [projectRows, reviewedOverlaps],
  );

  const unreadReplies = useMemo(() => {
    return rooms
      .flatMap((room) => {
        const m = room.messages.at(-1);
        if (room.id === busyRoomId || m?.role !== 'assistant' || m.streaming) return [];
        return [{ room, m }];
      })
      .sort((a, b) => b.m.createdAt.localeCompare(a.m.createdAt))
      .slice(0, 3);
  }, [rooms, busyRoomId]);

  const activeProcesses = useMemo(
    () => dataset.environment.processes.filter((p) => p.state === 'active'),
    [dataset.environment.processes],
  );
  const totalRss = useMemo(
    () => Math.round(activeProcesses.reduce((sum, p) => sum + (p.rssMiB || 0), 0) * 10) / 10,
    [activeProcesses],
  );
  const topRamProject = useMemo(
    () => [...projectRows].sort((a, b) => b.rssMiB - a.rssMiB)[0],
    [projectRows],
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projectRows.filter((r) => {
      if (
        q &&
        !`${r.project.name} ${r.project.category ?? ''} ${r.project.branch ?? ''} ${r.semanticLine}`
          .toLowerCase()
          .includes(q)
      )
        return false;
      if (onlyOverlap && r.activeHarnesses.length < 2) return false;
      return true;
    });
  }, [projectRows, search, onlyOverlap]);

  const visibleHarnesses = harnessFilter === 'all' ? HARNESSES : [harnessFilter];
  const visibleRows = showAllRows ? filteredRows.slice(0, 24) : filteredRows.slice(0, 8);

  const harnessShare = useMemo(() => {
    const counts: Record<HarnessId, number> = { Hermes: 0, Codex: 0, Claude: 0, Antigravity: 0 };
    let total = 0;
    for (const h of HARNESSES) {
      const c = projectRows.reduce((sum, r) => {
        const list = r.byTool[h].filter((s) => inWindow(s.updatedAt));
        return sum + (win === 'all' ? r.byTool[h].length : list.length);
      }, 0);
      counts[h] = c;
      total += c;
    }
    return { counts, total: Math.max(1, total) };
  }, [projectRows, inWindow, win]);

  const activeHarnessesCount = HARNESSES.filter((h) =>
    projectRows.some((r) => r.byTool[h].some((s) => inWindow(s.updatedAt))),
  ).length;
  const activeProjectsCount = projectRows.filter((r) => r.activeHarnesses.length > 0).length;

  const markOverlapReviewed = (projectId: string) => {
    const next = { ...reviewedOverlaps, [projectId]: true };
    setReviewedOverlaps(next);
    try {
      localStorage.setItem('bordo:panel-reviewed-overlaps', JSON.stringify(next));
    } catch {}
  };

  const openChatFor = (projectId: string, harness?: HarnessId) => {
    const participants: HarnessId[] = harness ? [harness] : ['Hermes'];
    const roomId = createRoom({ projectId, participants });
    selectRoom(roomId);
    setInspected(null);
    navigate('chat');
  };

  const inspectedRow = inspected
    ? projectRows.find((r) => r.project.id === inspected.projectId) ?? null
    : null;

  const todayStr = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  // Collision-free lane packing
  const spanMs = win === '24h' ? 86400000 * 2 : win === '7d' ? 86400000 * 7 : 86400000 * 21;
  const ticks =
    win === '24h'
      ? ['-48h', '-36h', '-24h', '-12h', '-6h', 'Agora']
      : win === '7d'
        ? ['-7d', '-5d', '-4d', '-3d', '-1d', 'Agora']
        : ['-21d', '-14d', '-10d', '-7d', '-3d', 'Agora'];

  const packSubrows = (evs: typeof feed) => {
    const now = Date.now();
    const vis = evs
      .map((ev) => {
        const age = Math.max(0, now - Date.parse(ev.at));
        if (age > spanMs) return null;
        return { ev, pos: Math.max(8, Math.min(92, 98 - (age / spanMs) * 90)) };
      })
      .filter((x): x is { ev: (typeof feed)[number]; pos: number } => Boolean(x))
      .slice(0, 14);
    const subrows: Array<typeof vis> = [];
    for (const item of vis) {
      let placed = false;
      for (const r of subrows) {
        if (r.every((o) => Math.abs(o.pos - item.pos) >= 18)) {
          r.push(item);
          placed = true;
          break;
        }
      }
      if (!placed && subrows.length < 3) subrows.push([item]);
    }
    return subrows.length ? subrows : [[]];
  };

  const filteredFeed = feed
    .filter((f) => harnessFilter === 'all' || f.tool === harnessFilter || f.tool === 'Graphiti')
    .filter((f) => feedKind === 'all' || f.kind === feedKind)
    .filter((f) => !histDate || f.at.startsWith(histDate))
    .slice(0, 12);

  return (
    <div className="space-y-4">
      {/* Cabeçalho editorial */}
      <header className="flex flex-wrap items-end justify-between gap-3 pb-3 border-b border-line-soft">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-terracotta">
            bordo. · {todayStr}
          </div>
          <h1 className="font-editorial text-[32px] leading-tight text-ink m-0">
            Painel operacional
          </h1>
          <p className="text-[13px] text-ink-soft mt-1 mb-0">
            {activeHarnessesCount} harnesses ativos em {activeProjectsCount} projetos
            {overlaps.length
              ? ` · ${overlaps.length} sobreposições para conferir`
              : ' · nenhuma sobreposição pendente'}
            {activeProcesses.length
              ? ` · ${activeProcesses.length} processos ativos (${totalRss} MiB)`
              : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Período"
            className="inline-flex rounded-[8px] border border-line bg-paper-sunk p-0.5 gap-0.5"
          >
            {(
              [
                ['24h', 'Hoje'],
                ['7d', '7 dias'],
                ['all', 'Tudo'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setWin(k)}
                className={cx(
                  'px-2.5 py-1 text-[12px] rounded-[6px] cursor-pointer transition-colors',
                  win === k
                    ? 'bg-card text-foreground font-semibold shadow-xs'
                    : 'text-ink-soft hover:text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <Button size="sm" variant="secondary" onClick={() => setHermesOpen(true)}>
            <Sparkles className="w-3.5 h-3.5 text-moss" /> Hermes
          </Button>
          <Button size="sm" variant="ghost" onClick={() => navigate('settings')}>
            Preferências
          </Button>
        </div>
      </header>

      <QuickCaptureBar />

      {/* Faixa Viva da Frota (filtro único de harnesses + sobreposições) */}
      <section
        aria-label="Frota de agentes"
        className="grid grid-cols-2 lg:grid-cols-5 gap-2.5"
      >
        {HARNESSES.map((h) => {
          const st = HARNESS_STYLE[h];
          const recent = feed.filter((f) => f.tool === h && inWindow(f.at));
          const latest = recent[0];
          const isRunning = Boolean(
            busyRoomId && rooms.find((r) => r.id === busyRoomId)?.participants.includes(h),
          );
          const isLive =
            isRunning || Boolean(latest && Date.now() - Date.parse(latest.at) < 3600000 * 3);
          const selected = harnessFilter === h;
          return (
            <button
              key={h}
              type="button"
              onClick={() => setHarnessFilter((cur) => (cur === h ? 'all' : h))}
              className={cx(
                'text-left rounded-[10px] border p-2.5 transition-all cursor-pointer flex flex-col gap-1',
                selected
                  ? `${st.bg} ${st.border} ring-1 ring-current`
                  : 'bg-card border-line hover:bg-paper-hover',
              )}
            >
              <div className="flex items-center justify-between gap-2 text-[12.5px] font-semibold text-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <StatusDot status={isRunning ? 'running' : isLive ? 'success' : 'pending'} />
                  <span>{h}</span>
                </span>
                <span className={cx('font-mono text-[11.5px] tabular-nums', st.text)}>
                  {recent.length}
                </span>
              </div>
              <div className="text-[11px] text-ink-quiet truncate">
                {latest
                  ? `${latest.projectName} · ${relTime(latest.at)}`
                  : 'Sem atividade no período'}
              </div>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setOnlyOverlap((v) => !v)}
          className={cx(
            'text-left rounded-[10px] border p-2.5 transition-all cursor-pointer flex flex-col gap-1',
            onlyOverlap
              ? 'bg-[#c78b2a]/14 border-[#c78b2a]/50 ring-1 ring-[#c78b2a]/40'
              : 'bg-card border-line hover:bg-paper-hover',
          )}
        >
          <div className="flex items-center justify-between gap-2 text-[12.5px] font-semibold">
            <span className={overlaps.length ? 'text-[#c78b2a]' : 'text-foreground'}>
              {overlaps.length ? `⚡ ${overlaps.length} sobreposições` : 'Sem sobreposições'}
            </span>
            {dataset.environment.diskFreeGiB != null && (
              <span className="font-mono text-[10.5px] text-ink-quiet tabular-nums">
                {dataset.environment.diskFreeGiB} GiB
              </span>
            )}
          </div>
          <div className="text-[11px] text-ink-quiet truncate">
            {topRamProject && topRamProject.rssMiB > 0
              ? `Maior uso: ${topRamProject.project.name} (${topRamProject.rssMiB} MiB)`
              : `${activeProcesses.length} processos · ${dataset.environment.worktrees.length} worktrees`}
          </div>
        </button>
      </section>

      {/* Barra de distribuição de atividade */}
      <section
        aria-label="Distribuição entre harnesses"
        className="rounded-[10px] border border-line bg-card px-3.5 py-2.5 space-y-1.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-bold uppercase tracking-[0.1em] text-ink-quiet text-[10.5px]">
            Distribuição de atividade
          </span>
          <div className="flex flex-wrap items-center gap-3">
            {HARNESSES.map((h) => {
              const pct = Math.round((harnessShare.counts[h] / harnessShare.total) * 100);
              return (
                <button
                  key={h}
                  type="button"
                  onClick={() => setHarnessFilter((cur) => (cur === h ? 'all' : h))}
                  className="inline-flex items-center gap-1.5 cursor-pointer text-foreground hover:opacity-80"
                >
                  <span className={cx('w-2 h-2 rounded-full', HARNESS_STYLE[h].dot)} />
                  <span className="font-medium">{h}</span>
                  <span className="font-mono text-ink-quiet tabular-nums">{pct}%</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="h-[7px] rounded-full bg-paper-sunk overflow-hidden flex gap-0.5">
          {HARNESSES.map((h) => {
            const pct = (harnessShare.counts[h] / harnessShare.total) * 100;
            if (pct <= 0) return null;
            return (
              <div
                key={h}
                style={{ width: `${pct.toFixed(1)}%`, backgroundColor: HARNESS_STYLE[h].bar }}
                className="h-full rounded-full"
                title={`${h}: ${Math.round(pct)}%`}
              />
            );
          })}
        </div>
      </section>

      {/* Barra de lentes + pílulas de filtro ativo */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Modo de visualização"
          className="inline-flex rounded-[8px] border border-line bg-paper-sunk p-0.5 gap-0.5"
        >
          {(
            [
              ['matrix', 'Matriz'],
              ['situation', 'Situação'],
              ['lanes', 'Linha do tempo'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setLens(k)}
              className={cx(
                'px-3 py-1 text-[12px] rounded-[6px] cursor-pointer transition-colors',
                lens === k
                  ? 'bg-card text-foreground font-semibold shadow-xs'
                  : 'text-ink-soft hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {harnessFilter !== 'all' && (
            <Button size="sm" onClick={() => setHarnessFilter('all')}>
              Harness: {harnessFilter} <X className="w-3 h-3" />
            </Button>
          )}
          {onlyOverlap && (
            <Button size="sm" onClick={() => setOnlyOverlap(false)}>
              Apenas sobreposições <X className="w-3 h-3" />
            </Button>
          )}
        </div>
      </div>

      {/* Corpo principal (2/3 + 1/3) com altura fixa igual e scroll interno nas duas colunas */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,2.1fr)_minmax(300px,1fr)] gap-4 items-stretch xl:h-[540px]">
        <div className="min-w-0 h-full min-h-0 flex flex-col">
          {lens === 'matrix' && (
            <section className="rounded-[11px] border border-line bg-card p-4 h-full min-h-0 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-2 border-b border-line-soft shrink-0">
                <h2 className="font-editorial text-[18px] text-ink m-0">Projetos × Harnesses</h2>
                <div className="flex items-center gap-2">
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar projeto ou assunto…"
                    className="bg-paper border border-line rounded-[7px] px-2.5 py-1 text-[12px] text-foreground placeholder:text-muted outline-none focus:border-moss min-w-[190px]"
                  />
                  {filteredRows.length > 8 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowAllRows((v) => !v)}
                    >
                      {showAllRows ? 'Mostrar menos' : `Ver todos (${filteredRows.length})`}
                    </Button>
                  )}
                </div>
              </div>

              {visibleRows.length === 0 ? (
                <p className="text-[13px] text-ink-quiet py-6 text-center">
                  Nenhum projeto corresponde aos filtros atuais.
                </p>
              ) : (
                <div className="overflow-y-auto flex-1 min-h-0 pr-1">
                <table className="w-full border-collapse table-fixed">
                  <thead>
                    <tr className="text-left text-[10.5px] uppercase tracking-[0.1em] text-ink-quiet border-b border-line">
                      <th className="py-2 pr-2 w-[31%] font-semibold">Projeto</th>
                      {visibleHarnesses.map((h) => (
                        <th
                          key={h}
                          className="py-2 px-1.5 font-semibold"
                          style={{ width: `${Math.floor(54 / visibleHarnesses.length)}%` }}
                        >
                          {h}
                        </th>
                      ))}
                      <th className="py-2 pl-2 w-[15%] font-semibold">Ritmo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((r) => {
                      const expanded = expandedProjectId === r.project.id;
                      const trend = trendIndicator(r.project.activity14d);
                      const totalT = r.tasks.open + r.tasks.doing + r.tasks.completed;
                      const donePct = totalT ? Math.round((r.tasks.completed / totalT) * 100) : 0;
                      const doingPct = totalT ? Math.round((r.tasks.doing / totalT) * 100) : 0;
                      return (
                        <React.Fragment key={r.project.id}>
                          <tr className="border-b border-line-soft last:border-0">
                            <td className="py-2 pr-2 align-middle overflow-hidden">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`Expandir ${r.project.name}`}
                                  onClick={() =>
                                    setExpandedProjectId((cur) =>
                                      cur === r.project.id ? null : r.project.id,
                                    )
                                  }
                                  className="p-0.5 rounded hover:bg-paper-hover text-ink-quiet hover:text-foreground cursor-pointer shrink-0"
                                >
                                  {expanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedProjectId((cur) =>
                                      cur === r.project.id ? null : r.project.id,
                                    )
                                  }
                                  className="font-semibold text-[13px] text-foreground truncate hover:text-moss cursor-pointer text-left"
                                >
                                  {r.project.name}
                                </button>
                                <span className={cx('text-[11px] shrink-0', trend.cls)} title={trend.title}>
                                  {trend.symbol}
                                </span>
                                {r.activeHarnesses.length >= 2 && (
                                  <span
                                    title={`${r.activeHarnesses.length} harnesses no mesmo período`}
                                    className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#c78b2a]/15 text-[#c78b2a] shrink-0"
                                  >
                                    ⚡{r.activeHarnesses.length}
                                  </span>
                                )}
                              </div>
                              <div
                                className="text-[11px] text-ink-soft truncate pl-5 mt-0.5"
                                title={r.semanticLine}
                              >
                                {r.semanticLine}
                              </div>
                              <div className="text-[10px] font-mono text-ink-quiet pl-5 mt-0.5 flex gap-2 truncate">
                                {r.factCount > 0 && <span>{r.factCount} fatos</span>}
                                {r.rssMiB > 0 && <span>{r.rssMiB} MiB</span>}
                                {r.worktrees > 0 && <span>{r.worktrees} worktrees</span>}
                              </div>
                            </td>

                            {visibleHarnesses.map((h) => {
                              const list = r.byTool[h].filter((s) => inWindow(s.updatedAt));
                              const totalH = r.byTool[h].length;
                              if (!list.length) {
                                return (
                                  <td key={h} className="py-1.5 px-1 align-middle">
                                    <button
                                      type="button"
                                      title={totalH ? `${totalH} sessões anteriores` : 'Sem sessões'}
                                      onClick={() =>
                                        setInspected({ projectId: r.project.id, harness: h })
                                      }
                                      className="w-full min-h-[38px] rounded-[7px] text-center font-mono text-[10.5px] text-ink-quiet/50 hover:text-ink-soft hover:bg-paper-sunk cursor-pointer transition-colors"
                                    >
                                      {totalH || '·'}
                                    </button>
                                  </td>
                                );
                              }
                              const latest = list[0]!;
                              const label = smartSessionLabel(latest);
                              const st = HARNESS_STYLE[h];
                              const intensity =
                                list.length >= 6
                                  ? 'bg-opacity-25'
                                  : list.length >= 3
                                    ? 'bg-opacity-18'
                                    : 'bg-opacity-12';
                              return (
                                <td key={h} className="py-1.5 px-1 align-middle">
                                  <button
                                    type="button"
                                    title={label}
                                    onClick={() =>
                                      setInspected({ projectId: r.project.id, harness: h })
                                    }
                                    className={cx(
                                      'w-full text-left rounded-[8px] border px-2 py-1.5 min-h-[46px] flex flex-col justify-center gap-0.5 cursor-pointer transition-all hover:-translate-y-[1px]',
                                      st.bg,
                                      st.border,
                                      intensity,
                                    )}
                                  >
                                    <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-foreground">
                                      <span className="inline-flex items-center gap-1">
                                        <span className={cx('w-1.5 h-1.5 rounded-full', st.dot)} />
                                        <span className="font-mono tabular-nums">
                                          {list.length}×
                                        </span>
                                      </span>
                                      <span className="font-mono text-[9.5px] text-ink-quiet tabular-nums">
                                        {relTime(latest.updatedAt)}
                                      </span>
                                    </div>
                                    <div className="text-[10.5px] text-ink-soft truncate">
                                      {label}
                                    </div>
                                  </button>
                                </td>
                              );
                            })}

                            <td className="py-1.5 pl-2 align-middle">
                              <div className="flex flex-col gap-1">
                                <MiniChart
                                  values={r.project.activity14d ?? [0, 0, 0, 0]}
                                  variant="area"
                                  tone="success"
                                  width={76}
                                  height={18}
                                  ariaLabel={`Ritmo de ${r.project.name}`}
                                />
                                <div className="h-[5px] rounded-full bg-paper-sunk overflow-hidden flex">
                                  <div
                                    style={{ width: `${donePct}%` }}
                                    className="bg-moss h-full"
                                  />
                                  <div
                                    style={{ width: `${doingPct}%` }}
                                    className="bg-terracotta h-full"
                                  />
                                </div>
                                <div className="font-mono text-[10px] text-ink-quiet truncate">
                                  {totalT
                                    ? `${r.tasks.doing} ativas · ${r.tasks.open} abertas`
                                    : `${r.sessions.length} sessões`}
                                </div>
                              </div>
                            </td>
                          </tr>

                          {expanded && (
                            <tr className="bg-paper-sunk/70 border-b border-line">
                              <td colSpan={visibleHarnesses.length + 2} className="p-3">
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                                  <div className="rounded-[8px] border border-line-soft bg-card p-2.5 space-y-1.5">
                                    <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-ink-quiet">
                                      Últimas ações por harness
                                    </div>
                                    {HARNESSES.filter((h) => r.byTool[h].length > 0).map((h) => {
                                      const top = r.byTool[h][0]!;
                                      return (
                                        <div key={h} className="flex items-start gap-1.5 text-[11.5px]">
                                          <span
                                            className={cx(
                                              'w-1.5 h-1.5 rounded-full mt-1.5 shrink-0',
                                              HARNESS_STYLE[h].dot,
                                            )}
                                          />
                                          <div className="min-w-0">
                                            <span className="font-semibold">{h}</span>{' '}
                                            <span className="font-mono text-[10px] text-ink-quiet">
                                              {relTime(top.updatedAt)}
                                            </span>
                                            <div className="text-[11px] text-ink-soft truncate">
                                              {smartSessionLabel(top)}
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                    {HARNESSES.every((h) => r.byTool[h].length === 0) && (
                                      <span className="text-[11.5px] text-ink-quiet">
                                        Sem sessões registradas.
                                      </span>
                                    )}
                                  </div>

                                  <div className="rounded-[8px] border border-line-soft bg-card p-2.5 flex flex-col gap-1.5">
                                    <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-ink-quiet">
                                      Memória e tarefas
                                    </div>
                                    <div className="text-[12px] text-foreground">
                                      {r.latestFact ?? (
                                        <span className="text-ink-quiet">
                                          Sem decisões recentes registradas.
                                        </span>
                                      )}
                                    </div>
                                    <div className="font-mono text-[10.5px] text-ink-quiet mt-auto">
                                      {r.tasks.doing} em andamento · {r.tasks.open} abertas ·{' '}
                                      {r.tasks.completed} concluídas
                                    </div>
                                  </div>

                                  <div className="rounded-[8px] border border-line-soft bg-card p-2.5 flex flex-col gap-1.5">
                                    <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-ink-quiet">
                                      Próximo passo e ambiente
                                    </div>
                                    <div className="text-[11.5px] text-foreground">
                                      {r.project.nextStep?.trim() || (
                                        <span className="text-ink-quiet">
                                          Nenhum próximo passo definido.
                                        </span>
                                      )}
                                    </div>
                                    <div className="font-mono text-[10.5px] text-ink-quiet">
                                      {r.project.branch ? `⎇ ${r.project.branch} · ` : ''}
                                      {r.worktrees} worktrees ·{' '}
                                      {r.rssMiB ? `${r.rssMiB} MiB` : 'sem processos'}
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 mt-auto pt-1">
                                      <Button
                                        size="sm"
                                        variant="primary"
                                        onClick={() => openChatFor(r.project.id)}
                                      >
                                        Chat
                                      </Button>
                                      <Button
                                        size="sm"
                                        onClick={() =>
                                          navigate('project', { projectId: r.project.id })
                                        }
                                      >
                                        Projeto
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() =>
                                          navigate('atlas', { projectId: r.project.id })
                                        }
                                      >
                                        Atlas
                                      </Button>
                                    </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              )}
            </section>
          )}

          {lens === 'situation' && (
            <section className="rounded-[11px] border border-line bg-paper-sunk/60 p-4 h-full min-h-0 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-line-soft shrink-0">
                <h2 className="font-editorial text-[18px] text-ink m-0">Situação dos projetos</h2>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar projeto ou assunto…"
                  className="bg-card border border-line rounded-[7px] px-2.5 py-1 text-[12px] text-foreground placeholder:text-muted outline-none focus:border-moss min-w-[190px]"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 overflow-y-auto flex-1 min-h-0 pr-1">
                {visibleRows.map((r) => {
                  const trend = trendIndicator(r.project.activity14d);
                  const totalT = r.tasks.open + r.tasks.doing + r.tasks.completed;
                  const donePct = totalT ? Math.round((r.tasks.completed / totalT) * 100) : 0;
                  const doingPct = totalT ? Math.round((r.tasks.doing / totalT) * 100) : 0;
                  return (
                    <article
                      key={r.project.id}
                      onClick={() => setInspected({ projectId: r.project.id })}
                      className="rounded-[10px] border border-line bg-card p-3.5 flex flex-col gap-2.5 cursor-pointer hover:border-moss transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-editorial text-[18px] text-ink truncate">
                              {r.project.name}
                            </span>
                            <span className={cx('text-[11px]', trend.cls)} title={trend.title}>
                              {trend.symbol}
                            </span>
                            {r.activeHarnesses.length >= 2 && (
                              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#c78b2a]/15 text-[#c78b2a]">
                                ⚡ {r.activeHarnesses.length}
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10.5px] text-ink-quiet">
                            {r.project.category || 'Projeto'} · {relTime(r.project.lastActivityAt)}
                            {r.project.branch ? ` · ⎇ ${r.project.branch}` : ''}
                          </div>
                        </div>
                        <MiniChart
                          values={r.project.activity14d ?? [0, 0, 0, 0]}
                          variant="area"
                          tone="success"
                          width={80}
                          height={20}
                          ariaLabel={`Ritmo de ${r.project.name}`}
                        />
                      </div>

                      <div className="rounded-r-[7px] border-l-2 border-moss bg-paper-sunk/70 px-2.5 py-1.5 text-[12px] text-ink-soft line-clamp-2">
                        {r.semanticLine}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {HARNESSES.filter((h) => r.byTool[h].length > 0).map((h) => {
                          const recent = r.byTool[h].filter((s) => inWindow(s.updatedAt)).length;
                          const st = HARNESS_STYLE[h];
                          return (
                            <span
                              key={h}
                              className={cx(
                                'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border',
                                recent
                                  ? `${st.bg} ${st.border} ${st.text} font-medium`
                                  : 'border-line text-ink-quiet',
                              )}
                            >
                              <span
                                className={cx(
                                  'w-1.5 h-1.5 rounded-full',
                                  st.dot,
                                  !recent && 'opacity-40',
                                )}
                              />
                              {h} {recent ? `${recent}×` : r.byTool[h].length}
                            </span>
                          );
                        })}
                      </div>

                      <div>
                        <div className="h-[5px] rounded-full bg-paper-sunk overflow-hidden flex">
                          <div style={{ width: `${donePct}%` }} className="bg-moss h-full" />
                          <div style={{ width: `${doingPct}%` }} className="bg-terracotta h-full" />
                        </div>
                        <div className="font-mono text-[10px] text-ink-quiet flex justify-between mt-1">
                          <span>
                            {totalT
                              ? `${r.tasks.doing} em andamento · ${r.tasks.open} abertas · ${r.tasks.completed} concluídas`
                              : `${r.sessions.length} sessões · ${r.factCount} fatos`}
                          </span>
                          <span>
                            {r.rssMiB ? `${r.rssMiB} MiB` : `${r.worktrees} worktrees`}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {lens === 'lanes' && (
            <section className="rounded-[11px] border border-line bg-card p-4 h-full min-h-0 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-line-soft shrink-0">
                <h2 className="font-editorial text-[18px] text-ink m-0">Linha do tempo</h2>
                <div className="inline-flex rounded-[8px] border border-line bg-paper-sunk p-0.5 gap-0.5">
                  <button
                    type="button"
                    onClick={() => setLaneGroup('harness')}
                    className={cx(
                      'px-2.5 py-1 text-[12px] rounded-[6px] cursor-pointer',
                      laneGroup === 'harness'
                        ? 'bg-card text-foreground font-semibold'
                        : 'text-ink-soft',
                    )}
                  >
                    Por harness
                  </button>
                  <button
                    type="button"
                    onClick={() => setLaneGroup('project')}
                    className={cx(
                      'px-2.5 py-1 text-[12px] rounded-[6px] cursor-pointer',
                      laneGroup === 'project'
                        ? 'bg-card text-foreground font-semibold'
                        : 'text-ink-soft',
                    )}
                  >
                    Por projeto
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-[145px_1fr] gap-3 mb-1 shrink-0">
                <span className="font-mono text-[10px] uppercase text-ink-quiet">Raia</span>
                <div className="flex justify-between font-mono text-[10px] text-ink-quiet">
                  {ticks.map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </div>
              </div>

              <div className="overflow-y-auto flex-1 min-h-0 pr-1">
              {(laneGroup === 'harness'
                ? visibleHarnesses.map((h) => ({
                    key: h,
                    label: h,
                    dot: HARNESS_STYLE[h].dot,
                    events: feed.filter((x) => x.tool === h),
                  }))
                : visibleRows.slice(0, 8).map((r) => ({
                    key: r.project.id,
                    label: r.project.name,
                    dot: undefined,
                    events: feed.filter(
                      (x) =>
                        x.projectId === r.project.id &&
                        (harnessFilter === 'all' || x.tool === harnessFilter),
                    ),
                  }))
              ).map((g) => {
                const subrows = packSubrows(g.events);
                return (
                  <div
                    key={g.key}
                    className="grid grid-cols-[145px_1fr] gap-3 items-center py-2.5 border-b border-line-soft last:border-0"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-[12.5px] text-foreground truncate">
                        {g.dot && <span className={cx('w-2 h-2 rounded-full shrink-0', g.dot)} />}
                        <span className="truncate">{g.label}</span>
                      </div>
                      <div className="font-mono text-[10px] text-ink-quiet">
                        {g.events.length} eventos
                      </div>
                    </div>
                    <div className="relative rounded-[8px] border border-line-soft bg-paper-sunk/70 px-1 py-1.5 min-h-[36px] flex flex-col gap-1 overflow-hidden">
                      <div className="absolute right-[2%] top-0 bottom-0 w-[1.5px] bg-terracotta/60 pointer-events-none" />
                      {subrows.map((row, ri) => (
                        <div key={ri} className="relative h-[22px]">
                          {row.map(({ ev, pos }) => {
                            const st = HARNESS_STYLE[ev.tool];
                            return (
                              <button
                                key={ev.id}
                                type="button"
                                style={{ left: `${pos.toFixed(1)}%` }}
                                title={`${ev.projectName} · ${ev.title} (${relTime(ev.at)})`}
                                onClick={() =>
                                  setInspected({
                                    projectId: ev.projectId,
                                    harness: ev.tool === 'Graphiti' ? undefined : ev.tool,
                                  })
                                }
                                className={cx(
                                  'absolute top-0 h-[22px] -translate-x-1/2 rounded-full border px-2 text-[10.5px] text-foreground inline-flex items-center gap-1 max-w-[30%] truncate cursor-pointer hover:brightness-110',
                                  st.bg,
                                  st.border,
                                )}
                              >
                                <span>{ev.kind === 'decision' ? '◆' : '●'}</span>
                                <span className="truncate">
                                  {laneGroup === 'harness' ? ev.projectName : ev.tool}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
              </div>
            </section>
          )}
        </div>

        {/* Coluna direita: Pede atenção + Atividade recente (scroll interno) + HermesPanel */}
        <aside className="flex flex-col gap-3 min-w-0 h-full min-h-0">
          {(overlaps.length > 0 || unreadReplies.length > 0) && (
            <section className="rounded-[11px] border border-[#c78b2a]/35 bg-card p-3.5 space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#c78b2a]">
                  Pede atenção
                </span>
                <button
                  type="button"
                  onClick={() => navigate('attention')}
                  className="text-[11px] text-ink-quiet hover:text-foreground inline-flex items-center gap-0.5 cursor-pointer"
                >
                  Fila completa <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>
              {overlaps.slice(0, 3).map((r) => (
                <div
                  key={r.project.id}
                  className="flex items-center justify-between gap-2 py-1.5 border-b border-line-soft last:border-0 text-[12px]"
                >
                  <button
                    type="button"
                    onClick={() => setInspected({ projectId: r.project.id })}
                    className="text-left min-w-0 flex-1 cursor-pointer hover:text-moss"
                  >
                    <div className="font-semibold text-foreground truncate">{r.project.name}</div>
                    <div className="text-[11px] text-ink-quiet truncate">
                      {r.activeHarnesses.join(' + ')} atuaram no mesmo período
                    </div>
                  </button>
                  <button
                    type="button"
                    title="Marcar sobreposição como revisada"
                    onClick={() => markOverlapReviewed(r.project.id)}
                    className="p-1 rounded hover:bg-paper-hover text-ink-quiet hover:text-foreground cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {unreadReplies.map(({ room, m }) => (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => {
                    selectRoom(room.id);
                    navigate('chat');
                  }}
                  className="w-full text-left py-1.5 border-b border-line-soft last:border-0 text-[12px] hover:text-moss cursor-pointer"
                >
                  <div className="font-semibold text-foreground truncate">{room.title}</div>
                  <div className="text-[11px] text-ink-quiet truncate">
                    {m.error ? `Falha: ${m.error}` : `Resposta de ${m.agent ?? 'Agente'}`} ·{' '}
                    {relTime(m.createdAt)}
                  </div>
                </button>
              ))}
            </section>
          )}

          <section className="rounded-[11px] border border-line bg-card p-3.5 flex-1 min-h-0 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2 border-b border-line-soft shrink-0">
              <h2 className="font-editorial text-[17px] text-ink m-0">Atividade recente</h2>
              <div className="inline-flex rounded-[7px] border border-line bg-paper-sunk p-0.5 gap-0.5">
                {(
                  [
                    ['all', 'Tudo'],
                    ['session', 'Sessões'],
                    ['decision', 'Decisões'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFeedKind(k)}
                    className={cx(
                      'px-2 py-0.5 text-[11px] rounded-[5px] cursor-pointer',
                      feedKind === k
                        ? 'bg-card text-foreground font-semibold'
                        : 'text-ink-soft hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="divide-y divide-line-soft overflow-y-auto flex-1 min-h-0 pr-1">
              {filteredFeed.length === 0 ? (
                <p className="text-[12px] text-ink-quiet py-3">Sem atividade neste recorte.</p>
              ) : (
                filteredFeed.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() =>
                      setInspected({
                        projectId: ev.projectId,
                        harness: ev.tool === 'Graphiti' ? undefined : ev.tool,
                      })
                    }
                    className="w-full text-left flex gap-2.5 py-2 hover:bg-paper-hover -mx-1.5 px-1.5 rounded-[6px] cursor-pointer transition-colors"
                  >
                    <span
                      className={cx(
                        'w-2 h-2 rounded-full mt-1.5 shrink-0',
                        HARNESS_STYLE[ev.tool].dot,
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold text-[12px] text-foreground truncate">
                          {ev.projectName}
                        </span>
                        <span className="font-mono text-[10px] text-ink-quiet shrink-0 tabular-nums">
                          {relTime(ev.at)}
                        </span>
                      </div>
                      <div className="text-[11.5px] text-ink-soft truncate">{ev.title}</div>
                      <div className="text-[10.5px] text-ink-quiet">
                        {ev.tool} · {ev.kind === 'decision' ? 'Decisão' : 'Sessão'}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Histograma 30d × Harnesses sempre visível abaixo do painel principal */}
      <SessionHistogram30d
        sessions={dataset.sessions.filter(isWorkConversation)}
        selectedDate={histDate}
        onSelectDate={setHistDate}
      />

      {/* Drawer lateral oficial do Hermes */}
      <Sheet open={hermesOpen} onOpenChange={setHermesOpen}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-[500px] overflow-y-auto flex flex-col gap-4"
        >
          <SheetHeader>
            <SheetDescription className="text-[11px] uppercase tracking-[0.12em] text-terracotta font-semibold">
              Inteligência contínua · Hermes
            </SheetDescription>
            <SheetTitle className="font-editorial text-[24px] text-ink">
              Recomendações e rotina
            </SheetTitle>
          </SheetHeader>
          <HermesPanel />
        </SheetContent>
      </Sheet>

      {/* Drawer lateral oficial (shadcn Sheet) */}
      <Sheet open={Boolean(inspectedRow)} onOpenChange={(open) => !open && setInspected(null)}>
        <SheetContent side="right" className="w-full sm:max-w-[460px] overflow-y-auto flex flex-col gap-4">
          {inspectedRow && (
            <>
              <SheetHeader>
                <SheetDescription className="text-[11px] uppercase tracking-[0.12em] text-terracotta font-semibold">
                  {inspected?.harness
                    ? `Sessões · ${inspected.harness}`
                    : inspectedRow.project.category || 'Projeto'}
                </SheetDescription>
                <SheetTitle className="font-editorial text-[24px] text-ink">
                  {inspectedRow.project.name}
                </SheetTitle>
              </SheetHeader>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex flex-wrap gap-1.5 text-[11px] font-mono text-ink-soft">
                  {inspectedRow.project.branch && (
                    <span className="px-2 py-0.5 rounded-full border border-line bg-paper-sunk">
                      ⎇ {inspectedRow.project.branch}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-full border border-line bg-paper-sunk">
                    {inspectedRow.sessions.length} sessões
                  </span>
                  {inspectedRow.worktrees > 0 && (
                    <span className="px-2 py-0.5 rounded-full border border-line bg-paper-sunk">
                      {inspectedRow.worktrees} worktrees
                    </span>
                  )}
                </div>
                <MiniChart
                  values={inspectedRow.project.activity14d ?? [0, 0, 0, 0]}
                  variant="area"
                  tone="success"
                  width={96}
                  height={24}
                  ariaLabel={`Ritmo de ${inspectedRow.project.name}`}
                />
              </div>

              <div className="rounded-[9px] border border-line-soft bg-paper-sunk/70 p-3 space-y-2">
                <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-quiet">
                  Tarefas e ambiente
                </div>
                <div className="font-mono text-[11px] text-ink-soft flex justify-between">
                  <span>
                    {inspectedRow.tasks.doing} em andamento · {inspectedRow.tasks.open} abertas ·{' '}
                    {inspectedRow.tasks.completed} concluídas
                  </span>
                  <span>
                    {inspectedRow.rssMiB ? `${inspectedRow.rssMiB} MiB` : 'sem processos'}
                  </span>
                </div>
                {inspectedRow.processes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {inspectedRow.processes.slice(0, 4).map((pr) => (
                      <span
                        key={pr.pid}
                        className="font-mono text-[10.5px] px-2 py-0.5 rounded-full border border-line bg-card text-foreground"
                      >
                        {pr.name} · PID {pr.pid} · {pr.rssMiB} MiB
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {inspectedRow.latestFact && (
                <div className="rounded-[9px] border border-line-soft bg-paper-sunk/70 p-3">
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-quiet mb-1">
                    Último registro na memória
                  </div>
                  <div className="text-[12.5px] text-foreground">{inspectedRow.latestFact}</div>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-quiet">
                  Conversas recentes {inspected?.harness ? `· ${inspected.harness}` : ''}
                </div>
                {(inspected?.harness
                  ? inspectedRow.byTool[inspected.harness]
                  : inspectedRow.sessions
                )
                  .slice(0, 8)
                  .map((s) => {
                    const restricted = desktopRestriction(s);
                    const st = HARNESS_STYLE[(s.tool as HarnessId) ?? 'Hermes'] ?? HARNESS_STYLE.Hermes;
                    return (
                      <div
                        key={s.uid}
                        className="rounded-[8px] border border-line-soft bg-paper-sunk/60 p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={cx(
                              'px-2 py-0.5 rounded-full text-[10.5px] font-medium border',
                              st.bg,
                              st.border,
                              st.text,
                            )}
                          >
                            {s.tool}
                          </span>
                          <span className="font-mono text-[10.5px] text-ink-quiet">
                            {relTime(s.updatedAt)}
                          </span>
                        </div>
                        <div className="text-[12.5px] font-medium text-foreground">
                          {smartSessionLabel(s)}
                        </div>
                        {!restricted && (
                          <button
                            type="button"
                            onClick={() => openOriginThread(s.tool, s.id, s.desktopId)}
                            className="inline-flex items-center gap-1 text-[11px] text-moss hover:underline cursor-pointer pt-0.5"
                          >
                            Abrir na origem <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>

              <div className="flex flex-wrap gap-2 mt-auto pt-3 border-t border-line-soft">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => openChatFor(inspectedRow.project.id, inspected?.harness)}
                >
                  <MessageSquare className="w-3.5 h-3.5" /> Continuar no Chat
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setInspected(null);
                    navigate('project', { projectId: inspectedRow.project.id });
                  }}
                >
                  Abrir projeto
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setInspected(null);
                    navigate('atlas', { projectId: inspectedRow.project.id });
                  }}
                >
                  <Compass className="w-3.5 h-3.5" /> Atlas
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => toggleProjectPin(inspectedRow.project.id)}
                >
                  <Pin className="w-3.5 h-3.5" />
                  {inspectedRow.project.pinned ? 'Fixado' : 'Fixar'}
                </Button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
