import React, { useMemo } from 'react';
import type { HarnessId, MemoryFact, ProcessInfo, Project, SessionRecord, TaskItem } from '@bordo/domain';
import { Button, cx } from '@bordo/ui';
import { MiniChart } from '@/components/surfaces/mini-chart';
import { Pin, Compass } from 'lucide-react';

const HARNESSES: HarnessId[] = ['Hermes', 'Codex', 'Claude', 'Antigravity'];
const HCOL: Record<HarnessId, string> = {
  Hermes: '#558f79',
  Codex: '#c56744',
  Claude: '#c78b2a',
  Antigravity: '#4f84a8',
};
const PALETTE = ['#558f79', '#c56744', '#c78b2a', '#4f84a8', '#8f74cf', '#7d8a83'];

/** 1. Histograma empilhado interativo de 30 dias × 4 Harnesses */
export function SessionHistogram30d({
  sessions,
  selectedDate,
  onSelectDate,
}: {
  sessions: SessionRecord[];
  selectedDate: string | null;
  onSelectDate: (date: string | null) => void;
}) {
  const { days, maxDay } = useMemo(() => {
    const map = new Map<string, Record<HarnessId, number>>();
    for (const s of sessions) {
      if (s.archived || !s.updatedAt) continue;
      if (!HARNESSES.includes(s.tool as HarnessId)) continue;
      const d = s.updatedAt.slice(0, 10);
      const cur = map.get(d) ?? { Hermes: 0, Codex: 0, Claude: 0, Antigravity: 0 };
      cur[s.tool as HarnessId] += 1;
      map.set(d, cur);
    }
    const today = new Date();
    const out: Array<{ date: string; counts: Record<HarnessId, number>; total: number }> = [];
    for (let i = 29; i >= 0; i--) {
      const dt = new Date(today.getTime() - i * 86400000).toISOString().slice(0, 10);
      const counts = map.get(dt) ?? { Hermes: 0, Codex: 0, Claude: 0, Antigravity: 0 };
      const total = HARNESSES.reduce((sum, h) => sum + counts[h], 0);
      out.push({ date: dt, counts, total });
    }
    return { days: out, maxDay: Math.max(1, ...out.map((x) => x.total)) };
  }, [sessions]);

  return (
    <section className="rounded-[10px] border border-line bg-card p-3.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="font-editorial text-[16px] text-ink m-0">Ritmo de sessões (30 dias)</h3>
          {selectedDate && (
            <Button size="sm" variant="ghost" onClick={() => onSelectDate(null)}>
              Dia {selectedDate} ✕
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2 text-[11px] text-ink-soft">
          {HARNESSES.map((h) => (
            <span key={h} className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: HCOL[h] }} />
              {h}
            </span>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-[32px_1fr] gap-2 items-stretch">
        <div className="flex flex-col justify-between text-right font-mono text-[9.5px] text-ink-quiet py-1">
          <span>{maxDay}</span>
          <span>{Math.round(maxDay / 2)}</span>
          <span>0</span>
        </div>
        <div className="grid grid-cols-[repeat(30,minmax(0,1fr))] gap-[3px] items-end h-[96px] border-b border-line-soft pb-0.5">
          {days.map((d) => {
            const isSel = selectedDate === d.date;
            return (
              <button
                key={d.date}
                type="button"
                title={`${d.date}: ${d.total} sessões`}
                onClick={() => onSelectDate(isSel ? null : d.date)}
                className={cx(
                  'h-full flex flex-col justify-end gap-[1px] rounded-[3px] p-[1px] cursor-pointer transition-colors hover:bg-paper-hover',
                  isSel && 'ring-1 ring-foreground bg-paper-hover',
                )}
              >
                {HARNESSES.map((h) => {
                  const c = d.counts[h];
                  if (!c) return null;
                  const pct = Math.max(5, (c / maxDay) * 100);
                  return (
                    <span
                      key={h}
                      style={{ height: `${pct.toFixed(1)}%`, backgroundColor: HCOL[h] }}
                      className="w-full rounded-[2px] block"
                    />
                  );
                })}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex justify-between pl-10 font-mono text-[9.5px] text-ink-quiet">
        <span>{days[0]?.date.slice(5)}</span>
        <span>{days[10]?.date.slice(5)}</span>
        <span>{days[20]?.date.slice(5)}</span>
        <span>Hoje</span>
      </div>
    </section>
  );
}

/** 2. Calendário Heatmap semanal em largura total (120 dias, Dom–Sáb alinhados + meses exatos) */
export function CalendarHeatmap120d({
  sessions,
  facts,
  selectedDate,
  onSelectDate,
}: {
  sessions: SessionRecord[];
  facts: MemoryFact[];
  selectedDate: string | null;
  onSelectDate: (date: string | null) => void;
}) {
  const { weeks, weekHeaders, maxCount } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of sessions) {
      const d = s.updatedAt?.slice(0, 10);
      if (d && d.length === 10) counts.set(d, (counts.get(d) ?? 0) + 1);
    }
    for (const f of facts) {
      const d = f.validFrom?.slice(0, 10);
      if (d && d.length === 10) counts.set(d, (counts.get(d) ?? 0) + 1);
    }
    const today = new Date();
    const days: Array<{ date: string; count: number }> = [];
    for (let i = 119; i >= 0; i--) {
      const dt = new Date(today.getTime() - i * 86400000).toISOString().slice(0, 10);
      days.push({ date: dt, count: counts.get(dt) ?? 0 });
    }
    const firstDow = new Date(`${days[0]!.date}T12:00:00`).getDay();
    const padded: Array<{ date: string; count: number } | null> = [
      ...Array(firstDow).fill(null),
      ...days,
    ];
    const wks: Array<Array<{ date: string; count: number } | null>> = [];
    for (let i = 0; i < padded.length; i += 7) {
      const wk = padded.slice(i, i + 7);
      while (wk.length < 7) wk.push(null);
      wks.push(wk);
    }
    let lastM = '';
    const hdrs = wks.map((wk) => {
      const first = wk.find(Boolean);
      if (!first) return '';
      const ym = first.date.slice(0, 7);
      if (ym !== lastM) {
        lastM = ym;
        return new Date(`${first.date}T12:00:00`).toLocaleDateString('pt-BR', { month: 'short' });
      }
      return '';
    });
    return {
      weeks: wks,
      weekHeaders: hdrs,
      maxCount: Math.max(1, ...days.map((d) => d.count)),
    };
  }, [sessions, facts]);

  const dayLabels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  return (
    <section className="rounded-[10px] border border-line bg-card p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="font-editorial text-[17px] text-ink m-0">
            Calendário de atividade (120 dias)
          </h2>
          {selectedDate && (
            <Button size="sm" variant="ghost" onClick={() => onSelectDate(null)}>
              Data {selectedDate} ✕
            </Button>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-ink-quiet">
          <span>Menos</span>
          {[0, 0.25, 0.5, 0.75, 1].map((k) => (
            <span
              key={k}
              className="w-3 h-3 rounded-[3px] border border-line-soft inline-block"
              style={{
                backgroundColor:
                  k === 0 ? 'var(--color-paper-sunk)' : `rgba(85, 143, 121, ${0.22 + k * 0.78})`,
              }}
            />
          ))}
          <span>Mais</span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <table className="w-full border-separate border-spacing-[4px] table-fixed">
          <thead>
            <tr>
              <th className="w-[34px]" />
              {weekHeaders.map((lbl, idx) => (
                <th
                  key={idx}
                  className="text-left font-mono text-[10px] font-medium text-ink-quiet pb-1"
                >
                  {lbl}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dayLabels.map((dn, dow) => (
              <tr key={dn}>
                <td className="font-mono text-[10px] text-ink-quiet text-right pr-1.5">
                  {dow % 2 === 1 ? dn : ''}
                </td>
                {weeks.map((wk, wi) => {
                  const c = wk[dow];
                  if (!c) return <td key={wi} />;
                  const ratio = c.count ? Math.max(0.22, c.count / maxCount) : 0;
                  const isSel = selectedDate === c.date;
                  return (
                    <td key={wi}>
                      <button
                        type="button"
                        title={`${c.date} (${dn}): ${c.count} registros`}
                        onClick={() => onSelectDate(isSel ? null : c.date)}
                        className={cx(
                          'w-full aspect-square min-h-[16px] max-h-[28px] rounded-[4px] border border-line-soft block cursor-pointer transition-transform hover:scale-110',
                          isSel && 'ring-2 ring-terracotta ring-offset-1',
                        )}
                        style={{
                          backgroundColor:
                            ratio === 0
                              ? 'var(--color-paper-sunk)'
                              : `rgba(85, 143, 121, ${(0.2 + ratio * 0.8).toFixed(2)})`,
                        }}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** 3. Saúde Visual do Ambiente: Gauge circular de Disco + Barra 100% de RAM por projeto */
export function EnvironmentHealthVisual({
  processes,
  projects,
  diskFreeGiB,
  worktreeCount,
  selectedProjectId,
  onSelectProject,
}: {
  processes: ProcessInfo[];
  projects: Project[];
  diskFreeGiB?: number | null;
  worktreeCount: number;
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
}) {
  const { segments, totalRam } = useMemo(() => {
    const names = new Map(projects.map((p) => [p.id, p.name]));
    const byProj = new Map<string, { id: string; name: string; rssMiB: number; count: number }>();
    for (const pr of processes) {
      if (pr.state !== 'active' || (pr.rssMiB ?? 0) <= 0) continue;
      const key = pr.projectId || 'other';
      const cur = byProj.get(key) ?? {
        id: key,
        name: key === 'other' ? 'Sem vínculo' : names.get(key) ?? pr.projectName ?? key,
        rssMiB: 0,
        count: 0,
      };
      cur.rssMiB += pr.rssMiB;
      cur.count += 1;
      byProj.set(key, cur);
    }
    const sorted = [...byProj.values()].sort((a, b) => b.rssMiB - a.rssMiB);
    const top5 = sorted.slice(0, 5);
    const rest = sorted.slice(5);
    const restRss = rest.reduce((s, x) => s + x.rssMiB, 0);
    const segs =
      restRss > 0
        ? [
            ...top5,
            {
              id: '',
              name: `Outros (${rest.length})`,
              rssMiB: restRss,
              count: rest.reduce((s, x) => s + x.count, 0),
            },
          ]
        : top5;
    return { segments: segs, totalRam: Math.max(1, segs.reduce((s, x) => s + x.rssMiB, 0)) };
  }, [processes, projects]);

  const disk = typeof diskFreeGiB === 'number' ? diskFreeGiB : null;
  const pct = disk !== null ? Math.min(100, Math.max(8, Math.round((disk / 500) * 100))) : 40;
  const circ = 2 * Math.PI * 36;
  const dash = circ - (pct / 100) * circ;

  return (
    <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-3">
      <div className="rounded-[10px] border border-line bg-card p-3.5 flex flex-col items-center justify-center text-center gap-1.5">
        <svg width="88" height="88" viewBox="0 0 88 88">
          <circle
            cx="44"
            cy="44"
            r="36"
            fill="none"
            stroke="var(--color-paper-sunk)"
            strokeWidth="7"
          />
          <circle
            cx="44"
            cy="44"
            r="36"
            fill="none"
            stroke={disk !== null && disk < 25 ? '#c78b2a' : '#558f79'}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circ.toFixed(1)}
            strokeDashoffset={dash.toFixed(1)}
            transform="rotate(-90 44 44)"
          />
          <text
            x="44"
            y="43"
            textAnchor="middle"
            fill="currentColor"
            className="font-mono text-[13px] font-bold"
          >
            {disk !== null ? disk.toFixed(1) : '—'}
          </text>
          <text
            x="44"
            y="56"
            textAnchor="middle"
            fill="var(--color-ink-quiet)"
            className="font-mono text-[8.5px]"
          >
            GiB livres
          </text>
        </svg>
        <div className="text-[11px] text-ink-quiet">
          {disk !== null && disk < 25 ? 'Disco em alerta' : 'Disco saudável'} · {worktreeCount}{' '}
          worktrees
        </div>
      </div>

      <div className="rounded-[10px] border border-line bg-card p-3.5 flex flex-col justify-between gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-editorial text-[16px] text-ink m-0">
            Memória por projeto (100% do RSS)
          </h2>
          <span className="font-mono text-[11px] text-ink-quiet">{totalRam.toFixed(1)} MiB</span>
        </div>
        <div className="h-[14px] rounded-[7px] bg-paper-sunk overflow-hidden flex gap-0.5">
          {segments.map((seg, i) => {
            const w = (seg.rssMiB / totalRam) * 100;
            return (
              <button
                key={`${seg.id}-${i}`}
                type="button"
                title={`${seg.name}: ${seg.rssMiB.toFixed(1)} MiB (${Math.round(w)}%)`}
                onClick={() => onSelectProject(selectedProjectId === seg.id ? '' : seg.id)}
                style={{ width: `${w.toFixed(1)}%`, backgroundColor: PALETTE[i % PALETTE.length] }}
                className="h-full rounded-[3px] cursor-pointer hover:brightness-110 transition-all"
              />
            );
          })}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {segments.map((seg, i) => (
            <button
              key={`${seg.id}-${i}`}
              type="button"
              onClick={() => onSelectProject(selectedProjectId === seg.id ? '' : seg.id)}
              className={cx(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] cursor-pointer transition-colors',
                selectedProjectId === seg.id && seg.id
                  ? 'border-foreground bg-paper-hover text-foreground font-semibold'
                  : 'border-line bg-paper text-ink-soft hover:text-foreground',
              )}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: PALETTE[i % PALETTE.length] }}
              />
              <span>{seg.name}</span>
              <span className="font-mono text-[10.5px] text-ink-quiet">
                {seg.rssMiB.toFixed(0)} MiB
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 4. Card Visual de Portfólio para Projetos (sparkline 14d, harnesses, RAM, worktrees, tarefas) */
export function ProjectPortfolioCard({
  project,
  sessions,
  tasks,
  rssMiB,
  totalRssMiB,
  worktrees,
  latestFact,
  onOpen,
  onTogglePin,
}: {
  project: Project;
  sessions: SessionRecord[];
  tasks: TaskItem[];
  rssMiB: number;
  totalRssMiB: number;
  worktrees: number;
  latestFact?: string;
  onOpen: () => void;
  onTogglePin: () => void;
}) {
  const counts: Record<HarnessId, number> = { Hermes: 0, Codex: 0, Claude: 0, Antigravity: 0 };
  for (const s of sessions) {
    if (HARNESSES.includes(s.tool as HarnessId)) counts[s.tool as HarnessId] += 1;
  }
  const totH = Math.max(1, HARNESSES.reduce((sum, h) => sum + counts[h], 0));
  const open = tasks.filter((t) => t.status === 'open').length;
  const doing = tasks.filter((t) => t.status === 'doing').length;
  const completed = tasks.filter((t) => t.status === 'completed').length;
  const totT = open + doing + completed;
  const donePct = totT ? Math.round((completed / totT) * 100) : 0;
  const doingPct = totT ? Math.round((doing / totT) * 100) : 0;

  const arr = project.activity14d?.length >= 10 ? project.activity14d : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const prev5 = arr.slice(-10, -5).reduce((a, b) => a + b, 0);
  const curr5 = arr.slice(-5).reduce((a, b) => a + b, 0);
  const trendSym = curr5 > prev5 * 1.15 && curr5 >= 2 ? '↗' : prev5 > curr5 * 1.35 && prev5 >= 2 ? '↘' : '→';
  const trendCls = trendSym === '↗' ? 'text-moss font-bold' : trendSym === '↘' ? 'text-[#c78b2a] font-bold' : 'text-ink-quiet';

  return (
    <article
      onClick={onOpen}
      className="rounded-[10px] border border-line bg-card p-3.5 flex flex-col gap-2.5 cursor-pointer hover:border-moss transition-colors"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label={project.pinned ? `Desafixar ${project.name}` : `Fixar ${project.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onTogglePin();
              }}
              className="text-ink-quiet hover:text-terracotta cursor-pointer shrink-0"
            >
              <Pin className={cx('w-3.5 h-3.5', project.pinned && 'text-terracotta fill-terracotta')} />
            </button>
            <span
              className="font-editorial text-[17px] leading-snug text-ink truncate"
              title={project.name}
            >
              {project.name}
            </span>
            <span className={cx('text-[11px] shrink-0', trendCls)}>{trendSym}</span>
          </div>
          <div className="font-mono text-[10.5px] text-ink-quiet truncate pl-5">
            {project.category || 'Sem categoria'}
            {project.branch ? ` · ⎇ ${project.branch}` : ''}
          </div>
        </div>
        <div className="w-[72px] shrink-0 pt-1">
          <MiniChart
            values={project.activity14d ?? [0, 0, 0, 0]}
            variant="area"
            tone="success"
            width={72}
            height={20}
            ariaLabel={`Ritmo de ${project.name}`}
          />
        </div>
      </div>

      <div className="text-[11.5px] text-ink-soft truncate">
        {project.nextStep?.trim() || latestFact || project.root || 'Ativo no acervo'}
      </div>

      <div className="space-y-1">
        <div className="flex flex-wrap gap-2 text-[10.5px] text-ink-quiet">
          {HARNESSES.filter((h) => counts[h] > 0).map((h) => (
            <span key={h} className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: HCOL[h] }} />
              {h} <span className="font-mono">{counts[h]}</span>
            </span>
          ))}
        </div>
        <div className="h-[6px] rounded-full bg-paper-sunk overflow-hidden flex gap-0.5">
          {HARNESSES.map((h) => {
            const pct = (counts[h] / totH) * 100;
            if (pct <= 0) return null;
            return (
              <div
                key={h}
                style={{ width: `${pct.toFixed(1)}%`, backgroundColor: HCOL[h] }}
                className="h-full rounded-full"
              />
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 pt-0.5">
        <div>
          <div className="flex justify-between font-mono text-[9.5px] text-ink-quiet mb-0.5">
            <span>RAM</span>
            <span>{rssMiB > 0 ? `${rssMiB.toFixed(0)} MiB` : '0 MiB'}</span>
          </div>
          <div className="h-[4px] rounded-full bg-paper-sunk overflow-hidden">
            <div
              style={{
                width: `${Math.min(100, Math.round((rssMiB / Math.max(1, totalRssMiB)) * 100))}%`,
              }}
              className="h-full bg-terracotta rounded-full"
            />
          </div>
        </div>
        <div>
          <div className="flex justify-between font-mono text-[9.5px] text-ink-quiet mb-0.5">
            <span>Worktrees</span>
            <span>{worktrees}</span>
          </div>
          <div className="h-[4px] rounded-full bg-paper-sunk overflow-hidden">
            <div
              style={{ width: `${Math.min(100, worktrees * 20)}%` }}
              className="h-full bg-[#4f84a8] rounded-full"
            />
          </div>
        </div>
      </div>

      <div>
        <div className="h-[5px] rounded-full bg-paper-sunk overflow-hidden flex">
          <div style={{ width: `${donePct}%` }} className="h-full bg-moss" />
          <div style={{ width: `${doingPct}%` }} className="h-full bg-terracotta" />
        </div>
        <div className="flex justify-between font-mono text-[10px] text-ink-quiet mt-1">
          <span>
            {totT ? `${doing} em andamento · ${open} abertas` : `${sessions.length} sessões`}
          </span>
          <span>{project.status}</span>
        </div>
      </div>
    </article>
  );
}

/** 5. Ranking Visual de Skills com menções reais observadas nas sessões + chamada discreta ao Atlas */
export function SkillsUsageBars({
  skills,
  sessions,
  onOpenAtlas,
  onSelectSkill,
}: {
  skills: Array<{ id: string; name: string }>;
  sessions: SessionRecord[];
  onOpenAtlas: () => void;
  onSelectSkill: (name: string) => void;
}) {
  const ranked = useMemo(() => {
    const corpus = sessions
      .filter((s) => !s.archived)
      .map((s) => `${s.title} ${s.preview ?? ''}`)
      .join('\n')
      .toLowerCase();
    const list = skills.map((sk) => {
      const nm = sk.name.toLowerCase();
      let uses = 0;
      if (nm.length >= 4) {
        const needle = `/${nm}`;
        let pos = corpus.indexOf(needle);
        while (pos !== -1 && uses < 200) {
          uses++;
          pos = corpus.indexOf(needle, pos + needle.length);
        }
        if (uses === 0) {
          let p2 = corpus.indexOf(nm);
          while (p2 !== -1 && uses < 200) {
            uses++;
            p2 = corpus.indexOf(nm, p2 + nm.length);
          }
        }
      }
      return { skill: sk, uses };
    });
    return list.sort((a, b) => b.uses - a.uses).slice(0, 8);
  }, [skills, sessions]);

  const maxUse = Math.max(1, ...ranked.map((r) => r.uses));
  if (!ranked.length) return null;

  return (
    <section className="rounded-[10px] border border-line bg-card p-3.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-editorial text-[17px] text-ink m-0">
          Skills mais observadas nas sessões
        </h2>
        <Button size="sm" variant="ghost" onClick={onOpenAtlas}>
          <Compass className="w-3.5 h-3.5" /> Explorar no Atlas ↗
        </Button>
      </div>
      <div className="space-y-1.5">
        {ranked.map(({ skill, uses }) => {
          const pct = uses > 0 ? Math.max(6, (uses / maxUse) * 100) : 0;
          return (
            <button
              key={skill.id}
              type="button"
              onClick={() => onSelectSkill(skill.name)}
              className="w-full grid grid-cols-[180px_1fr_80px] gap-2.5 items-center text-left py-0.5 hover:bg-paper-hover rounded px-1 cursor-pointer"
            >
              <span className="text-[12px] font-mono text-moss-text truncate">/{skill.name}</span>
              <div className="h-[7px] rounded-full bg-paper-sunk overflow-hidden">
                {pct > 0 && (
                  <div
                    style={{ width: `${pct.toFixed(1)}%` }}
                    className="h-full rounded-full bg-moss"
                  />
                )}
              </div>
              <span className="font-mono text-[10.5px] text-ink-quiet text-right tabular-nums">
                {uses > 0 ? `${uses} menções` : 'sem uso'}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
