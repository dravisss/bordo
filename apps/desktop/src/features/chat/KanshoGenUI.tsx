import React from 'react';
import type { ComponentRegistry } from '@json-render/react';
import { QuestionOptionsCard, type QuestionOption } from '@/components/agent/question-options-card';
import { PlanTodo, type PlanStep } from '@/components/agent/plan-todo';
import { InlineArtifactCard, type InlineArtifactKind } from '@/components/agent/inline-artifact-card';
import { DiffView, type DiffFile } from '@/components/sandbox/diff-view';
import { TestResultCard, type TestCase } from '@/components/sandbox/test-result-card';
import { MiniChart } from '@/components/surfaces/mini-chart';
import { CitationCard, type CitationKind } from '@/components/agent/citation-card';
import { ThinkingProcess, type ThinkingProcessStep } from '@/components/agent/thinking-process';
import {
  OrchestratorDelegationCard,
  type DelegationStep,
} from '@/components/control-plane/orchestrator-delegation-card';
import type { ArtifactPreviewPayload } from '@bordo/agent-ui';

export function buildKanshoGenUIRegistry(opts: {
  onAnswerChoice?: (question: string, answerText: string) => void;
  onInspectArtifact?: (artifact: ArtifactPreviewPayload) => void;
}): ComponentRegistry {
  return {
    ChoicePrompt: ({ element }) => {
      const p = element.props as {
        question?: string;
        options?: QuestionOption[];
        multiple?: boolean;
        allowOther?: boolean;
      };
      const [submitted, setSubmitted] = React.useState<string | null>(null);
      const question = p.question ?? 'Escolha uma direção';
      const options = Array.isArray(p.options) ? p.options : [];
      if (submitted) {
        return (
          <div className="my-2 rounded-lg border border-moss/35 bg-moss-wash/40 px-3 py-2 text-[12.5px] text-foreground">
            <span className="font-medium text-moss-text">Escolha enviada:</span> {submitted}
          </div>
        );
      }
      return (
        <div className="my-2">
          <QuestionOptionsCard
            question={question}
            options={options}
            multiple={Boolean(p.multiple)}
            allowOther={p.allowOther ?? true}
            otherLabel="Outra opção"
            otherPlaceholder="Descreva sua escolha…"
            onSubmit={(ans) => {
              const text =
                ans.type === 'option'
                  ? (options.find((o) => o.value === ans.value)?.label ?? ans.value)
                  : ans.type === 'other'
                    ? ans.text
                    : [
                        ...ans.values.map((v) => options.find((o) => o.value === v)?.label ?? v),
                        ans.otherText,
                      ]
                        .filter(Boolean)
                        .join(', ');
              setSubmitted(text);
              opts.onAnswerChoice?.(question, text);
            }}
          />
        </div>
      );
    },

    PlanChecklist: ({ element }) => {
      const p = element.props as { title?: string; steps?: PlanStep[] };
      const [steps, setSteps] = React.useState<PlanStep[]>(Array.isArray(p.steps) ? p.steps : []);
      return (
        <div className="my-2 rounded-lg border border-border bg-paper p-3">
          <PlanTodo
            title={p.title ?? 'Plano de execução'}
            steps={steps}
            onToggle={(id, nextStatus) =>
              setSteps((cur) => cur.map((s) => (s.id === id ? { ...s, status: nextStatus } : s)))
            }
          />
        </div>
      );
    },

    DiffPreview: ({ element }) => {
      const p = element.props as { files?: DiffFile[]; defaultOpen?: boolean };
      const files = Array.isArray(p.files) ? p.files : [];
      if (!files.length) return null;
      return (
        <div className="my-2">
          <DiffView files={files} defaultOpen={p.defaultOpen ?? true} />
        </div>
      );
    },

    TestReport: ({ element }) => {
      const p = element.props as { suiteName?: string; tests?: TestCase[]; duration?: number };
      const tests = Array.isArray(p.tests) ? p.tests : [];
      return (
        <div className="my-2">
          <TestResultCard
            suiteName={p.suiteName ?? 'Verificação automatizada'}
            tests={tests}
            duration={p.duration}
          />
        </div>
      );
    },

    ArtifactCard: ({ element }) => {
      const p = element.props as {
        name?: string;
        kind?: InlineArtifactKind;
        meta?: string;
        content?: string;
        language?: string;
      };
      return (
        <div className="my-2">
          <InlineArtifactCard
            name={p.name ?? 'artefato.txt'}
            kind={p.kind ?? 'file'}
            meta={p.meta}
            onOpen={
              p.content && opts.onInspectArtifact
                ? () =>
                    opts.onInspectArtifact?.({
                      title: p.name ?? 'Artefato',
                      language: p.language ?? 'text',
                      content: p.content!,
                    })
                : undefined
            }
          />
        </div>
      );
    },

    MiniTrend: ({ element }) => {
      const p = element.props as {
        label?: string;
        values?: number[];
        variant?: 'line' | 'area' | 'bar';
        tone?: 'accent' | 'success' | 'warning' | 'danger';
      };
      const values = Array.isArray(p.values) ? p.values : [];
      return (
        <div className="my-2 inline-flex items-center gap-3 rounded-lg border border-border bg-paper px-3 py-2">
          {p.label && <span className="text-[12px] font-medium text-foreground">{p.label}</span>}
          <MiniChart values={values} variant={p.variant ?? 'area'} tone={p.tone ?? 'success'} />
        </div>
      );
    },

    CitationList: ({ element }) => {
      const p = element.props as {
        items?: Array<{
          title: string;
          source: string;
          url?: string;
          snippet?: string;
          kind?: CitationKind;
        }>;
      };
      const items = Array.isArray(p.items) ? p.items : [];
      if (!items.length) return null;
      return (
        <div className="my-2 grid gap-1.5">
          {items.map((item, i) => (
            <CitationCard
              key={`${item.source}-${i}`}
              index={i + 1}
              title={item.title}
              source={item.source}
              url={item.url}
              snippet={item.snippet}
              kind={item.kind ?? 'doc'}
            />
          ))}
        </div>
      );
    },

    ThinkingTrace: ({ element }) => {
      const p = element.props as {
        label?: string;
        summary?: string;
        durationMs?: number;
        steps?: ThinkingProcessStep[];
      };
      return (
        <div className="my-2">
          <ThinkingProcess
            label={p.label ?? 'Raciocínio'}
            summary={p.summary}
            durationMs={p.durationMs}
            status="complete"
            defaultOpen={false}
            steps={Array.isArray(p.steps) ? p.steps : []}
          />
        </div>
      );
    },

    DelegationSummary: ({ element }) => {
      const p = element.props as {
        id?: string;
        orchestrator?: string;
        model?: string;
        plan?: string;
        contract?: string;
        steps?: DelegationStep[];
      };
      const steps = Array.isArray(p.steps) ? p.steps : [];
      if (!steps.length) return null;
      return (
        <div className="my-2">
          <OrchestratorDelegationCard
            id={p.id ?? 'delegacao'}
            orchestrator={{ name: p.orchestrator ?? 'Hermes', model: p.model }}
            plan={p.plan ?? 'Coordenação entre agentes'}
            contract={p.contract}
            steps={steps}
            defaultOpen={false}
          />
        </div>
      );
    },
  };
}
