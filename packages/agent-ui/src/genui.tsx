import {Measurement,ResourceSurvey} from './resources';
import React, { createContext, useContext } from 'react';
import { JSONUIProvider, Renderer, type ComponentRegistry } from '@json-render/react';
import { Activity, CheckCircle2, Compass, GitBranch, Sparkles, ArrowUpRight } from 'lucide-react';
import type { GenUISpec } from '@bordo/domain';
import { Badge, Button } from '@bordo/ui';

export interface GenUIActions {
  onRegisterDecision?: (payload: {
    projectId: string;
    title: string;
    detail: string;
    source: string;
  }) => void;
  onAddNextStep?: (payload: { projectId: string; step: string }) => void;
  onPrepareReview?: (projectId: string, step: string) => void;
  onOpenAtlas?: (projectId: string) => void;
  onOpenProject?: (projectId: string) => void;
}

const GenUIActionsContext = createContext<GenUIActions | undefined>(undefined);

const DiagnosticTable: ComponentRegistry[string] = ({ element }) => {
  const p = element.props as {
    projectName?: string;
    sampledAt?: string;
    scope?: string;
    diskFreeGiB?: number;
    processes?: Array<{
      pid: number;
      name: string;
      rssMiB: number;
      cpuPercent: number;
      ports?: number[];
      state?: string;
    }>;
  };
  const procs = Array.isArray(p.processes) ? p.processes : [];
  return (
    <section className="rounded-[7px] border border-line bg-paper p-3.5 my-2">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          <Activity className="w-4 h-4 text-moss" />
          <span>Medições reais · {p.projectName || 'Ambiente'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {p.diskFreeGiB !== undefined && (
            <Badge tone={p.diskFreeGiB < 20 ? 'warn' : 'moss'}>
              Disco livre: {p.diskFreeGiB} GiB
            </Badge>
          )}
          {p.sampledAt && <Badge tone="neutral">{p.sampledAt}</Badge>}
        </div>
      </div>
      {procs.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] border-collapse">
            <thead>
              <tr className="border-b border-line text-left text-[11.5px] text-ink-quiet">
                <th className="py-1.5 pr-3">Processo · PID</th>
                <th className="py-1.5 pr-3">RAM</th>
                <th className="py-1.5 pr-3">CPU</th>
                <th className="py-1.5 pr-3">Portas</th>
                <th className="py-1.5">Estado</th>
              </tr>
            </thead>
            <tbody>
              {procs.map((row) => (
                <tr key={row.pid} className="border-b border-line-soft last:border-b-0">
                  <td className="py-1.5 pr-3 font-medium text-ink">
                    {row.name}{' '}
                    <span className="text-muted font-mono text-[11px]">#{row.pid}</span>
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums">{row.rssMiB} MiB</td>
                  <td className="py-1.5 pr-3 tabular-nums">{row.cpuPercent}%</td>
                  <td className="py-1.5 pr-3 font-mono text-[11.5px]">
                    {row.ports?.length ? row.ports.join(', ') : '—'}
                  </td>
                  <td className="py-1.5">
                    <Badge tone={row.state === 'active' ? 'moss' : 'neutral'}>
                      {row.state ?? 'ativo'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-[12.5px] text-ink-quiet m-0">
          Nenhum processo ativo atribuído a este diretório.
        </p>
      )}
      {p.scope && <p className="text-[11.5px] text-muted mt-2 mb-0">{p.scope}</p>}
    </section>
  );
};

const DecisionProposal: ComponentRegistry[string] = ({ element }) => {
  const actions = useContext(GenUIActionsContext);
  const p = element.props as {
    projectId: string;
    projectName?: string;
    title: string;
    detail: string;
    source?: string;
  };
  const [saved, setSaved] = React.useState(false);
  return (
    <section className="rounded-[7px] border border-terracotta/35 bg-card p-3.5 my-2">
      <div className="flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-terracotta mb-1">
        <GitBranch className="w-3.5 h-3.5" />
        Proposta de decisão · {p.projectName || p.projectId}
      </div>
      <div className="font-editorial text-[16px] text-ink">{p.title}</div>
      <p className="text-[12.5px] text-ink-soft mt-1 mb-3">{p.detail}</p>
      <div className="flex flex-wrap items-center gap-2">
        {saved ? (
          <>
            <Badge tone="moss">
              <CheckCircle2 className="w-3.5 h-3.5" /> Registrada na Memória &amp; Atlas
            </Badge>
            {actions?.onOpenAtlas && (
              <Button size="sm" variant="secondary" onClick={() => actions.onOpenAtlas?.(p.projectId)}>
                <Compass className="w-3.5 h-3.5" /> Ver relação no Atlas
              </Button>
            )}
          </>
        ) : (
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              actions?.onRegisterDecision?.({
                projectId: p.projectId,
                title: p.title,
                detail: p.detail,
                source: p.source ?? 'Hermes · GenUI',
              });
              setSaved(true);
            }}
          >
            <Sparkles className="w-3.5 h-3.5" /> Registrar decisão na Memória
          </Button>
        )}
      </div>
    </section>
  );
};

const NextStepCard: ComponentRegistry[string] = ({ element }) => {
  const actions = useContext(GenUIActionsContext);
  const p = element.props as { projectId: string; projectName?: string; step: string };
  const [added, setAdded] = React.useState(false);
  return (
    <section className="rounded-[7px] border border-line bg-moss-wash/45 p-3 my-2 flex flex-wrap items-center justify-between gap-2">
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-moss-text">
          Próximo passo sugerido · {p.projectName || p.projectId}
        </div>
        <div className="text-[13px] text-ink mt-0.5">{p.step}</div>
      </div>
      {added ? (
        <Badge tone="moss">Adicionado ao projeto</Badge>
      ) : (
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            actions?.onAddNextStep?.({ projectId: p.projectId, step: p.step });
            setAdded(true);
          }}
        >
          Adicionar ao projeto
        </Button>
      )}
      {actions?.onPrepareReview && <Button size="sm" variant="ghost" onClick={()=>actions.onPrepareReview?.(p.projectId,p.step)}>Preparar revisão ↗</Button>}
    </section>
  );
};

const EvidenceList: ComponentRegistry[string] = ({ element }) => {
  const actions = useContext(GenUIActionsContext);
  const p = element.props as {
    title?: string;
    items?: Array<{ label: string; detail: string; projectId?: string }>;
  };
  const items = Array.isArray(p.items) ? p.items : [];
  return (
    <section className="rounded-[7px] border border-line bg-paper p-3 my-2 space-y-1.5">
      {p.title && <div className="text-[12px] font-semibold text-ink">{p.title}</div>}
      {items.map((it, i) => (
        <div
          key={i}
          className="flex items-center justify-between gap-2 text-[12.5px] border-t border-line-soft first:border-t-0 pt-1.5 first:pt-0"
        >
          <div>
            <span className="font-medium text-ink">{it.label}</span>
            <span className="text-ink-quiet"> — {it.detail}</span>
          </div>
          {it.projectId && actions?.onOpenProject && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => actions.onOpenProject?.(it.projectId!)}
            >
              Abrir <ArrowUpRight className="w-3 h-3" />
            </Button>
          )}
        </div>
      ))}
    </section>
  );
};

const Stack: ComponentRegistry[string] = ({ children }) => <div className="space-y-2">{children}</div>;

const GENUI_REGISTRY: ComponentRegistry = {
  Measurement,
  ResourceSurvey,
  DiagnosticTable,
  DecisionProposal,
  NextStepCard,
  EvidenceList,
  Stack,
};

export function GenUIRenderer({
  spec,
  actions,
  extraRegistry,
}: {
  spec: GenUISpec;
  actions?: GenUIActions;
  extraRegistry?: ComponentRegistry;
}) {
  const mergedRegistry = React.useMemo(
    () => (extraRegistry ? { ...GENUI_REGISTRY, ...extraRegistry } : GENUI_REGISTRY),
    [extraRegistry],
  );
  return (
    <GenUIActionsContext.Provider value={actions}>
      <JSONUIProvider registry={mergedRegistry}>
        <Renderer registry={mergedRegistry} spec={spec as never} />
      </JSONUIProvider>
    </GenUIActionsContext.Provider>
  );
}
