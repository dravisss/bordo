import React from 'react';
import { Activity, GitBranch, Radio } from 'lucide-react';
import type { ComponentRegistry } from '@json-render/react';
import { Badge } from '@bordo/ui';

type Total = { count: number; rssMiB: number | null; cpuPercent: number | null };
type Summary = { sampledAt: string; pressure?: string; totals: Total };
type Reading = Summary & {
  error?: string;
  lastValid?: Summary;
  unassigned?: Total;
  warnings?: string[];
  limits?: string;
  method?: string;
  scope: string | string[];
  processes: Array<
    Total & { pid: number; project: string; name: string; ports: number[] | null; sharedPort?: boolean }
  >;
  projects: Array<Total & { projectId: string; name: string }>;
  comparison?: {
    previous?: Summary;
    status: string;
    intervalSeconds?: number;
    deltaRssMiB?: number;
    deltaCpuPoints?: number;
    reason?: string;
  };
};
const fmt = (v: number | null | undefined, suffix: string) =>
  typeof v === 'number' && Number.isFinite(v)
    ? v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + suffix
    : 'indisponível';
const stamp = (v: string) => new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });
const summary = (t: Total) =>
  t.count
    ? fmt(t.rssMiB, ' MiB RSS') +
      ' · ' +
      fmt(t.cpuPercent, '% CPU') +
      ' · ' +
      t.count +
      (t.count === 1 ? ' processo' : ' processos')
    : 'Sem atribuição confirmada';
const shell =
  'my-3 rounded-lg border border-line bg-paper p-3 text-xs text-ink-soft space-y-2 [overflow-wrap:anywhere]';
const disclosure = 'cursor-pointer py-1 font-medium text-ink hover:text-moss';
const previous = (p?: Summary) =>
  p ? (
    <p>
      Última leitura válida · {stamp(p.sampledAt)} · {summary(p.totals)}
    </p>
  ) : null;
export const Measurement: ComponentRegistry[string] = ({ element }) => {
  const r = element.props as Reading,
    c = r.comparison;
  if (r.error)
    return (
      <section className={shell} role="status">
        <b>Medição indisponível</b>
        <p>{r.error}</p>
        {previous(r.lastValid)}
      </section>
    );
  const scope = Array.isArray(r.scope)
    ? r.scope.length === 1
      ? (r.projects.find((p) => p.projectId === r.scope[0])?.name ?? 'Projeto selecionado')
      : r.scope.length + ' projetos'
    : 'Todos os projetos autorizados';
  return (
    <section className={shell} aria-label="Amostra de desempenho">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <strong className="flex gap-2 items-center text-ink">
          <Activity size={15} /> {scope}
        </strong>
        <Badge tone={!r.pressure ? 'neutral' : r.pressure === 'normal' ? 'moss' : 'warn'}>
          Pressão {r.pressure ?? 'desconhecida'}
        </Badge>
      </header>
      <p>{stamp(r.sampledAt)}</p>
      <p className="text-sm text-ink font-medium tabular-nums">{summary(r.totals)}</p>
      {c && (
        <div className="space-y-1 border-y border-line-soft py-2">
          <strong>
            Comparação {c.intervalSeconds !== undefined ? '· ' + fmt(c.intervalSeconds, ' s') : ''}
          </strong>
          {c.previous && (
            <p>
              Antes · {stamp(c.previous.sampledAt)} · {summary(c.previous.totals)}
            </p>
          )}
          {c.deltaRssMiB !== undefined && (
            <p>
              Variação · {fmt(c.deltaRssMiB, ' MiB')} · {fmt(c.deltaCpuPoints, ' p.p. de CPU')}
            </p>
          )}
          <p>
            {c.status}
            {c.reason ? ' · ' + c.reason : ''}
          </p>
        </div>
      )}
      {previous(r.lastValid)}
      {r.projects.length > 1 && (
        <div className="divide-y divide-line-soft">
          {r.projects.slice(0, 4).map((p) => (
            <div key={p.projectId} className="flex flex-wrap items-baseline justify-between gap-x-2 py-1.5">
              <span className="font-medium text-ink">{p.name}</span>
              <span className="tabular-nums">
                {fmt(p.rssMiB, ' MiB')} · {fmt(p.cpuPercent, '% CPU')}
              </span>
            </div>
          ))}
        </div>
      )}
      {r.unassigned && (
        <p className="text-ink-quiet">Fora dos totais · sem projeto identificado · {summary(r.unassigned)}</p>
      )}
      {r.warnings?.map((w) => (
        <p key={w}>{w}</p>
      ))}
      <details>
        <summary className={disclosure}>Processos em destaque e método</summary>
        {r.processes.map((p) => (
          <div key={p.pid} className="py-2 border-t border-line-soft space-y-1">
            <strong>
              {p.project} · {p.name} · PID {p.pid}
            </strong>
            <p>
              {fmt(p.rssMiB, ' MiB RSS')} · {fmt(p.cpuPercent, '% CPU')}
            </p>
            <p>
              {p.ports === null
                ? 'Portas não confirmadas'
                : p.ports.length
                  ? 'Portas TCP · ' + p.ports.join(', ')
                  : 'Sem escuta TCP observada'}
              {p.sharedPort ? ' · compartilhada' : ''}
            </p>
          </div>
        ))}
        <p className="text-ink-quiet">
          {r.method} {r.limits}
        </p>
      </details>
    </section>
  );
};
type Resource = {
  op: 'port' | 'tree';
  classification: 'candidato' | 'protegido' | 'incerto';
  reason: string;
  project: string;
  owner: string;
  connections?: number;
  port: string;
  pid: string;
  folder: string;
  path: string;
  branch: string;
  uniqueCommits: number;
  changed: number;
  untracked: number;
  ignored: number;
};
type Inventory = {
  error?: string;
  items: Resource[];
  readAt: string;
  indexedAt: string;
  next: number | null;
  servers: number;
  secondaryTrees: number;
};
export const ResourceSurvey: ComponentRegistry[string] = ({ element }) => {
  const r = element.props as Inventory;
  if (r.error) return <p className={shell}>{r.error}</p>;
  return (
    <section className={shell} aria-label="Inspeção de recursos">
      <header className="flex items-center justify-between flex-wrap gap-2">
        <strong className="text-ink">Inspeção de recursos</strong>
        <Badge tone="neutral">Somente leitura</Badge>
      </header>
      <p>
        {r.items.length} itens nesta página · {stamp(r.readAt)}
      </p>
      <p className="text-ink-quiet">
        Índice de {stamp(r.indexedAt)} · {r.servers} serviços e {r.secondaryTrees} worktrees secundárias no
        recorte
      </p>
      {r.items.map((x, i) => (
        <details key={i} className="py-1.5 border-t border-line-soft">
          <summary className={disclosure}>
            <span className="inline-flex max-w-full items-center gap-1.5 flex-wrap align-middle">
              {x.op === 'tree' ? <GitBranch size={14} /> : <Radio size={14} />}
              <span>
                {x.project} · {x.op === 'tree' ? x.branch : 'porta ' + x.port}
              </span>
              <Badge
                tone={
                  x.classification === 'candidato'
                    ? 'moss'
                    : x.classification === 'incerto'
                      ? 'warn'
                      : 'neutral'
                }
              >
                {x.classification}
              </Badge>
            </span>
          </summary>
          <p className="my-1 text-ink">{x.reason}</p>
          {x.op === 'tree' ? (
            <p>
              Commits exclusivos · {x.uniqueCommits ?? 'n/d'}
              <br />
              Alterados · {x.changed ?? 'n/d'} · Não rastreados · {x.untracked ?? 'n/d'} · Ignorados ·{' '}
              {x.ignored ?? 'n/d'}
            </p>
          ) : (
            <p>
              PID {x.pid} · {x.owner} · Conexões · {x.connections ?? 'n/d'}
            </p>
          )}
          <p className="text-ink-quiet font-mono mt-1">{x.path ?? x.folder}</p>
        </details>
      ))}
      {r.next !== null && <p>Há mais itens. Peça para continuar a inspeção na próxima página.</p>}
    </section>
  );
};
