import React, { useState } from 'react';
import { BrailleLoader } from '@/components/loaders/braille-loader';
import { HumanApprovalCard } from '@/components/agent/human-approval-card';
import { DiffView, type DiffLine } from '@/components/sandbox/diff-view';
import { CodeBlock } from '@/components/agent/code-block';
import { Badge, Button, EmptyState, Frame, MetricStrip, PillFilter } from '@bordo/ui';
import { EnvironmentHealthVisual } from '../core/VisualWidgets';
import { invokeNative, revealInFinder, runEnvironmentAction } from '../../bridge/client';
import { useBordoStore } from '../../store/useBordoStore';
import type { WorktreeInfo } from '@bordo/domain';
type Tree = WorktreeInfo & { main?: boolean; locked?: boolean; exists?: boolean };
type Target = { op: 'tree'; path: string } | { op: 'port'; pid: string; port: string };
const field = 'bg-card border border-line-input px-2.5 py-1.5 rounded-[5px] text-[13px] min-w-0';
export function Verify({ target }: { target: Target }) {
  const [busy, wait] = useState(false);
  const [result, show] = useState<{ nonce?: string; message: string; error?: boolean }>();
  const [applying, apply] = useState(false);
  const handle = async (nonce?: string) => {
    if (busy) return;
    wait(true);
    apply(!!nonce);
    try {
      const res = await runEnvironmentAction({ ...target, phase: nonce ? 'apply' : 'check', nonce });
      if (!res || res.error || (!res.done && (!res.safe || !res.nonce))) {
        show({
          message: res?.error || 'Sem confirmação do Mac. Atualize o índice antes de tentar novamente.',
          error: true,
        });
        return;
      }
      if (res.done) {
        show({ message: res.message || 'Operação concluída.' });
        useBordoStore.getState().notify(res.message || 'Operação concluída.');
        void useBordoStore.getState().triggerRefreshIndex();
      } else show({ nonce: res.nonce, message: res.message || 'Confira o alvo antes de confirmar.' });
    } finally {
      wait(false);
    }
  };
  return (
    <div className="text-[12.5px]">
      {!result && !busy && (
        <Button size="sm" onClick={() => void handle()}>
          {target.op === 'tree' ? 'Verificar remoção' : 'Verificar parada · :' + target.port}
        </Button>
      )}
      {busy ? (
        <p role="status" className="m-0 inline-flex items-center gap-1.5 text-ink-quiet">
          <BrailleLoader />
          <span>{applying ? 'Revalidando e executando…' : 'Verificando sem alterar o alvo…'}</span>
        </p>
      ) : (
        result &&
          (result.nonce ? (
            <div className="mt-2">
              <div role="status" className="sr-only">
                {result.message}
              </div>
              <HumanApprovalCard
                agent={{ name: 'Ambiente do Mac', initials: 'AM' }}
                action={
                  target.op === 'tree'
                    ? 'Confirmar remoção desta worktree'
                    : 'Confirmar parada do PID ' + target.pid
                }
                summary={`${result.message} Esta prévia vale 60 segundos. O Bordo verifica o alvo novamente antes de agir.`}
                urgency="high"
                waitingFor={target.op === 'tree' ? target.path : `Porta :${target.port}`}
                approveLabel={
                  target.op === 'tree'
                    ? 'Confirmar remoção desta worktree'
                    : 'Confirmar parada do PID ' + target.pid
                }
                denyLabel="Cancelar"
                onApprove={() => void handle(result.nonce)}
                onDeny={() => show(undefined)}
              />
            </div>
          ) : (
            <div className="rounded-[6px] border border-line bg-paper p-3 mt-2 space-y-2">
              <p role="status" className={result.error ? 'text-danger break-all' : 'text-ink break-all'}>
                {result.message}
              </p>
              <div className="flex flex-wrap gap-1">
                <Button variant="ghost" size="sm" onClick={() => show(undefined)}>
                  Fechar
                </Button>
              </div>
            </div>
          ))
      )}
    </div>
  );
}
function TreeRow({ tree: t }: { tree: Tree }) {
  const [diff, show] = useState('');
  const inspect = async () => {
    show('Consultando o Git…');
    const r = await invokeNative<string | { error?: string }>('changes', { path: t.path }, 24000);
    show(
      typeof r === 'string'
        ? r || 'Nenhuma alteração retornada pelo Git.'
        : r?.error || 'Git indisponível neste caminho.',
    );
  };
  return (
    <div className="py-3 border-b border-line-soft last:border-0 text-[13px] space-y-2">
      <div className="flex flex-wrap gap-2 items-center">
        <strong>{t.projectName}</strong>
        <code>{t.branch || 'HEAD destacado'}</code>
        <Badge tone={t.orphan || t.locked ? 'warn' : t.dirty ? 'danger' : 'neutral'}>
          {t.main
            ? 'Principal'
            : t.locked
              ? 'Bloqueada'
              : t.orphan
                ? 'Ausente ou removível'
                : t.dirty
                  ? 'Com alterações'
                  : t.dirty === false
                    ? 'Limpa'
                    : 'Secundária'}
        </Badge>
      </div>
      <div className="text-ink-quiet text-[12px] break-all select-text">{t.path}</div>
      {t.exists !== false && (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" onClick={() => revealInFinder(t.path)}>
            Finder ↗
          </Button>
          <Button size="sm" onClick={() => (diff ? show('') : void inspect())}>
            {diff ? 'Ocultar Git' : 'Inspecionar Git'}
          </Button>
          {!t.main && !t.orphan && !t.locked && <Verify target={{ op: 'tree', path: t.path }} />}
        </div>
      )}
      {diff &&
        (() => {
          const lines = diff.split('\n');
          const looksLikeDiff = lines.some((l) => l.startsWith('@@') || l.startsWith('+++') || l.startsWith('---'));
          if (looksLikeDiff) {
            const parsed: DiffLine[] = lines.map((text) => ({
              kind: text.startsWith('@@')
                ? 'hunk'
                : text.startsWith('+') && !text.startsWith('+++')
                  ? 'added'
                  : text.startsWith('-') && !text.startsWith('---')
                    ? 'removed'
                    : 'unchanged',
              text,
            }));
            return <DiffView files={[{ path: t.branch || t.path, lines: parsed }]} defaultOpen />;
          }
          return <CodeBlock code={diff} language="diff" filename={t.branch || 'git status'} maxHeight={260} />;
        })()}
    </div>
  );
}
export function EnvironmentView() {
  const { dataset, triggerRefreshIndex, refreshing, createRoom, setDraft, navigate } = useBordoStore();
  const [tab, change] = useState('services');
  const [query, search] = useState('');
  const [project, select] = useState('');
  const [order, sort] = useState('rss');
  const [state, filter] = useState('all');
  const env = dataset.environment;
  const matches = (q: string) => q.toLowerCase().includes(query.trim().toLowerCase());
  const procs = env.processes.filter(
    (p) =>
      ((project === 'other' && !p.projectId) || !project || project === p.projectId) &&
      matches([p.projectName, p.pid, p.name, p.command, p.cwd, p.ports.join(' ')].join(' ')),
  );
  const rows = procs
    .filter((p) => state === 'all' || p.state === state)
    .sort((a, b) =>
      order === 'rss'
        ? b.rssMiB - a.rssMiB
        : order === 'cpu'
          ? b.cpuPercent - a.cpuPercent
          : order === 'pid'
            ? a.pid - b.pid
            : (a.projectName || a.name).localeCompare(b.projectName || b.name),
    );
  const trees: Tree[] = env.worktrees.filter(
    (t) => (!project || project === t.projectId) && matches([t.projectName, t.branch, t.path].join(' ')),
  );
  const ids = new Set([...env.worktrees, ...env.processes].map((x) => x.projectId));
  const p = dataset.projects.find((x) => x.id === project);
  const draft = () => {
    if (!p) return;
    const id = createRoom({
      projectId: p.id,
      title: 'Diagnóstico · ' + p.name,
      participants: ['Hermes'],
    });
    setDraft(
      id,
      '@Hermes investigue em modo de leitura os processos, portas, consumo de RAM e worktrees deste projeto. Identifique riscos e sugira ações com evidências, sem remover ou encerrar nada.',
    );
    navigate('chat');
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-editorial text-[30px] text-ink m-0">Ambiente</h1>
          <p className="text-[12.5px] text-ink-quiet">
            Serviços com portas abertas · leitura de {new Date(env.sampledAt).toLocaleString('pt-BR')}
          </p>
        </div>
        <Button size="sm" disabled={refreshing} onClick={() => void triggerRefreshIndex()}>
          {refreshing ? 'Atualizando…' : 'Atualizar o índice'}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <select
          className={field + ' max-w-[250px]'}
          aria-label="Projeto do ambiente"
          value={project}
          onChange={(e) => {
            select(e.target.value);
            if (e.target.value === 'other') change('services');
          }}
        >
          <option value="">Todos os projetos</option>
          <option value="other">Sem vínculo</option>
          {dataset.projects
            .filter((x) => ids.has(x.id))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
        </select>
        <input
          type="search"
          className={field + ' flex-1'}
          placeholder="Projeto, porta, PID, branch ou pasta…"
          aria-label="Buscar no ambiente"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {p && (
          <Button size="sm" disabled={p.private} onClick={draft}>
            Preparar diagnóstico no Chat
          </Button>
        )}
      </div>
      <EnvironmentHealthVisual
        processes={env.processes}
        projects={dataset.projects}
        diskFreeGiB={env.diskFreeGiB}
        worktreeCount={env.worktrees.length}
        selectedProjectId={project}
        onSelectProject={(id) => {
          select(id);
          if (id === 'other') change('services');
        }}
      />
      <MetricStrip
        items={[
          { label: 'Processos únicos', value: procs.length, onClick: () => change('services') },
          {
            label: 'RAM monitorada',
            value: procs.reduce((n, p) => n + p.rssMiB, 0).toFixed(1) + ' MiB',
          },
          {
            label: 'Worktrees extras',
            value: trees.filter((t) => !t.main).length,
            onClick: () => change('trees'),
          },
          {
            label: 'Disco livre no Mac',
            value: env.diskTotalGiB ? env.diskFreeGiB + ' GiB' : 'Sem leitura',
            hint: env.diskTotalGiB && env.diskFreeGiB < 20 ? 'Abaixo de 20 GiB' : undefined,
          },
        ]}
      />
      <div className="flex flex-wrap gap-2">
        <PillFilter active={tab === 'services'} onClick={() => change('services')}>
          Serviços e portas
        </PillFilter>
        <PillFilter active={tab === 'trees'} onClick={() => change('trees')}>
          Worktrees
        </PillFilter>
        <PillFilter active={tab === 'main'} onClick={() => change('main')}>
          Pastas principais
        </PillFilter>
      </div>
      {tab === 'services' ? (
        <Frame
          title="Serviços"
          count={rows.length}
          subtitle="Cada PID aparece uma vez. Atividade indica CPU de pelo menos 0,5% na última leitura."
        >
          <div className="flex flex-wrap gap-2">
            <select
              value={order}
              onChange={(e) => sort(e.target.value)}
              aria-label="Ordenar processos"
              className={field}
            >
              <option value="rss">Maior RAM</option>
              <option value="cpu">Maior CPU</option>
              <option value="project">Projeto</option>
              <option value="pid">PID</option>
            </select>
            <select
              className={field}
              aria-label="Estado dos processos"
              value={state}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="all">Todos os estados</option>
              <option value="active">Ativos</option>
              <option value="idle">Baixa atividade</option>
            </select>
          </div>
          {rows.map((proc) => (
            <div
              key={proc.pid}
              className="py-3 border-b border-line-soft last:border-0 text-[13px] space-y-1.5"
            >
              <div className="flex flex-wrap justify-between gap-2 items-center">
                <div className="flex flex-wrap gap-2 items-center">
                  <strong>{proc.name}</strong>
                  <span className="text-muted">PID {proc.pid}</span>
                  <button
                    type="button"
                    className="text-moss hover:underline cursor-pointer"
                    onClick={() => select(proc.projectId || 'other')}
                  >
                    {proc.projectName || 'Sem vínculo'}
                  </button>
                </div>
                <div className="tabular-nums">
                  {proc.rssMiB} MiB · {proc.cpuPercent}% CPU
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {proc.ports.map((port) => (
                  <Button
                    key={port}
                    size="sm"
                    title={'Abrir http://localhost:' + port}
                    onClick={() => void invokeNative('openPort', { port })}
                  >
                    :{port} ↗
                  </Button>
                ))}
              </div>
              <details>
                <summary className="cursor-pointer text-[12px] text-ink-quiet">
                  Comando, pasta e verificação de parada
                </summary>
                <div className="text-[12px] space-y-2 py-2">
                  <code className="break-all select-text">{proc.command}</code>
                  {proc.cwd && (
                    <button
                      className="block cursor-pointer break-all text-moss hover:underline"
                      onClick={() => revealInFinder(proc.cwd!)}
                    >
                      {proc.cwd} ↗
                    </button>
                  )}
                  {proc.projectId && proc.ports.length === 1 ? (
                    <Verify
                      target={{ op: 'port', pid: String(proc.pid), port: String(proc.ports[0]) }}
                    />
                  ) : (
                    <p>A parada exige um projeto identificado e uma única porta local.</p>
                  )}
                </div>
              </details>
            </div>
          ))}
          {!rows.length && (
            <EmptyState
              title="Nenhum processo neste recorte"
              description="Confira a busca, o projeto e o estado selecionado."
            />
          )}
        </Frame>
      ) : (
        <Frame
          title={tab === 'main' ? 'Pastas principais' : 'Worktrees secundárias'}
          count={trees.filter((t) => !!t.main === (tab === 'main')).length}
          subtitle="A verificação consulta o Git e o uso atual. A remoção exige outra confirmação e preserva a branch."
        >
          {trees
            .filter((t) => !!t.main === (tab === 'main'))
            .sort((a, b) => a.projectName.localeCompare(b.projectName))
            .map((t) => (
              <TreeRow key={t.path} tree={t} />
            ))}
          {!trees.some((t) => !!t.main === (tab === 'main')) && (
            <p className="text-[13px] text-ink-quiet">Nenhuma pasta neste recorte.</p>
          )}
        </Frame>
      )}
    </div>
  );
}
