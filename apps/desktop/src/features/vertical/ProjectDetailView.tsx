import { KnowledgeTimeline } from './KnowledgeTimeline';
import { TaskArchive } from './TaskDetail';
import type { ApiProject } from '../core/ProjectsSessionsDeliverablesDiary';
import {
  ProjectTask,
  ProjectCapture,
  ProjectFiles,
  ProjectSkills,
  ProjectPrivacy,
} from './ProjectTools';
import {
  SessionsView,
  DeliverablesView,
  ProjectEditor,
} from '../core/ProjectsSessionsDeliverablesDiary';
import { HermesPanel } from '../system/HermesPanel';
import { ProjectKanbanBoard } from './ProjectKanbanBoard';
import { CopyableField } from '@/components/inputs/copyable-field';
import React from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Brain,
  Compass,
  GitBranch,
  MessageSquare,
  Pin,
} from 'lucide-react';
import type { ProjectTabId } from '@bordo/domain';
import {
  ActivityStrip14d,
  Badge,
  Button,
  EmptyState,
  EntityRow,
  Frame,
  InlineEdit,
  MetricStrip,
  ProvenanceTag,
  cx,
} from '@bordo/ui';
import { useBordoStore } from '../../store/useBordoStore';

const TABS: Array<{ id: ProjectTabId; label: string }> = [
  { id: 'overview', label: 'Visão geral' },
  { id: 'sessions', label: 'Sessões' },
  { id: 'deliverables', label: 'Entregas' },
  { id: 'files', label: 'Arquivos' },
  { id: 'environment', label: 'Ambiente' },
  { id: 'skills', label: 'Skills' },
  { id: 'memory', label: 'Memória' },
];

export function ProjectDetailView() {
  const {
    dataset,
    selectedProjectId,
    projectTab,
    navigate,
    goBack,
    updateProjectField,
    toggleProjectPin,
    toggleTaskStatus,
    setTaskStatus,
    createRoom,
    sendChatMessage,
    registerDecision,
  } = useBordoStore();
  const [taskViewMode, setTaskViewMode] = React.useState<'list' | 'board'>('list');

  const project = dataset.projects.find((p) => p.id === selectedProjectId) ?? dataset.projects[0];

  if (!project) {
    return (
      <EmptyState
        title="Nenhum projeto selecionado"
        description="Escolha um projeto para consultar suas tarefas, sessões e arquivos."
        action={<Button onClick={() => navigate('projects')}>Ver projetos</Button>}
      />
    );
  }

  const tasks = dataset.tasks.filter((t) => t.projectId === project.id);
  const sessions = dataset.sessions.filter((s) => s.projectId === project.id && (!s.memoryKind || s.memoryKind==='work'));
  const processes = dataset.environment.processes.filter((pr) => pr.projectId === project.id);
  const worktrees = dataset.environment.worktrees.filter((w) => w.projectId === project.id);
  const memory = dataset.memoryFacts.filter((f) => f.projectId === project.id);
  const totalRss = processes.reduce((acc, p) => acc + p.rssMiB, 0);

  const launchPerformanceInvestigation = () => {
    const roomId = createRoom({
      projectId: project.id,
      title: `${project.name} · Investigação de performance`,
      participants: ['Hermes'],
    });
    useBordoStore.getState().updateRoomConfig(roomId, { access: 'inspect' });
    void sendChatMessage(
      roomId,
      `@Hermes Diagnostique memória, CPU e portas do ambiente de ${project.name}. Diferencie medições de hipóteses e proponha uma decisão.`,
    );
  };

  return (
    <div className="space-y-4">
      {/* Cabeçalho do Projeto */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12px] text-ink-quiet mb-1">
            <button
              type="button"
              onClick={goBack}
              className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Voltar
            </button>
            <span>·</span>
            <span className="uppercase tracking-[0.12em] text-terracotta font-semibold text-[11px]">
              {project.category || 'Projeto'}
            </span>
            {project.branch && (
              <span className="inline-flex items-center gap-1 font-mono text-[11.5px]">
                <GitBranch className="w-3 h-3" /> {project.branch}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-editorial text-[30px] leading-tight text-ink m-0">
              {project.name}
            </h1>
            <ActivityStrip14d values={project.activity14d} />
            <Badge tone={project.status === 'active' ? 'moss' : 'warn'}>{project.status}</Badge>
          </div>
          {project.repositories?.length ? project.repositories.map(r=><div key={r.path} className="mt-2 max-w-[480px] text-xs text-muted">{r.label}<CopyableField value={r.path} type="code" /></div>) : project.root && (
            <div className="mt-1.5 max-w-[480px]">
              <CopyableField value={project.root} type="code" />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => toggleProjectPin(project.id)}
            aria-pressed={Boolean(project.pinned)}
          >
            <Pin className="w-3.5 h-3.5" /> {project.pinned ? 'Fixado' : 'Fixar'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!!project.private}
            onClick={launchPerformanceInvestigation}
          >
            <Activity className="w-3.5 h-3.5 text-moss" /> Investigar performance ↗
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate('atlas', { projectId: project.id })}
          >
            <Compass className="w-3.5 h-3.5" /> Ver no Atlas
          </Button>
          <Button size="sm" variant="primary" onClick={() => createRoom({ projectId: project.id })}>
            <MessageSquare className="w-3.5 h-3.5" /> Conversar com Hermes
          </Button>
        </div>
      </div>

      {/* Abas do Projeto */}
      <nav
        aria-label="Abas do projeto"
        className="flex flex-wrap items-center gap-1 border-b border-line pb-1"
      >
        {TABS.map((t) => {
          const active = projectTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => navigate('project', { projectId: project.id, tab: t.id })}
              className={cx(
                'px-3 py-1.5 text-[13px] font-medium cursor-pointer border-b-2 -mb-[5px] transition-colors',
                active
                  ? 'border-terracotta text-ink'
                  : 'border-transparent text-ink-quiet hover:text-ink',
              )}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      {/* Conteúdo das 7 abas */}
      {projectTab === 'overview' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 items-center">
            <ProjectEditor key={project.id} project={project} />
            <ProjectPrivacy project={project} />
            {project.familyId && dataset.projects.filter(p=>p.familyId===project.familyId && p.id!==project.id).map(p=>
              <button key={p.id} className="text-xs text-moss hover:underline" onClick={()=>navigate('project',{projectId:p.id})}>
                Cadastro relacionado · {p.name} ↗
              </button>)}
            {project.possibleAlias && <span className="text-xs text-ink-quiet">Pasta distinta de {project.possibleAlias} · nomes semelhantes</span>}
          </div>
          <MetricStrip
            items={[
              {
                label: 'Tarefas abertas',
                value: tasks.filter((t) => t.status !== 'completed').length,
              },
              {
                label: 'Conversas de trabalho',
                value: sessions.length,
                onClick: () => navigate('project', { projectId: project.id, tab: 'sessions' }),
              },
              {
                label: 'RAM atribuída',
                value: `${totalRss.toFixed(1)} MiB`,
                hint: `${processes.length} processo(s)`,
                onClick: () => navigate('project', { projectId: project.id, tab: 'environment' }),
              },
              {
                label: 'Fatos na memória',
                value: memory.length,
                onClick: () => navigate('project', { projectId: project.id, tab: 'memory' }),
              },
            ]}
          />

          <HermesPanel key={project.id} project={project} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Frame title="Direção e Contexto" subtitle="Clique no texto para editar no lugar">
              <div key={project.id} className="space-y-4 min-w-0 [overflow-wrap:anywhere]">
                <InlineEdit
                  label="Próximo passo"
                  value={project.nextStep ?? ''}
                  placeholder="Definir o próximo passo concreto…"
                  onSave={(val) => updateProjectField(project.id, 'nextStep', val)}
                />
                <InlineEdit
                  label="Contexto e decisões de trabalho"
                  value={project.context ?? ''}
                  placeholder="Adicionar contexto editorial do projeto…"
                  multiline
                  onSave={(val) => updateProjectField(project.id, 'context', val)}
                />
                {project.legacyContext && !project.context?.includes(project.legacyContext) && (
                  <details className="text-xs text-ink-quiet">
                    <summary className="cursor-pointer">Consultar cópia local anterior</summary>
                    <p className="mt-2 whitespace-pre-wrap">{project.legacyContext}</p>
                  </details>
                )}
              </div>
            </Frame>

            <Frame
              title="Tarefas"
              subtitle="Abra o título para ver a ficha e o histórico."
              count={tasks.length}
              variant="sunk"
              action={
                <div className="inline-flex rounded-[5px] border border-line-control bg-paper p-0.5 text-[11.5px]">
                  <button
                    type="button"
                    onClick={() => setTaskViewMode('list')}
                    className={cx(
                      'px-2 py-0.5 rounded-[4px] cursor-pointer transition-colors',
                      taskViewMode === 'list' ? 'bg-moss text-white font-medium' : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    Lista
                  </button>
                  <button
                    type="button"
                    onClick={() => setTaskViewMode('board')}
                    className={cx(
                      'px-2 py-0.5 rounded-[4px] cursor-pointer transition-colors',
                      taskViewMode === 'board' ? 'bg-moss text-white font-medium' : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    Quadro
                  </button>
                </div>
              }
            >
              <ProjectCapture key={project.id} project={project} />
              {tasks.length ? (
                taskViewMode === 'list' ? (
                  <div>
                    {tasks.map((task) => (
                      <ProjectTask key={task.id} task={task} />
                    ))}
                  </div>
                ) : (
                  <ProjectKanbanBoard
                    tasks={tasks}
                    onMoveStatus={(taskId, status) => void setTaskStatus(taskId, status)}
                    onToggle={(taskId) => void toggleTaskStatus(taskId)}
                  />
                )
              ) : (
                <p className="text-[13px] text-ink-quiet m-0">Nenhuma tarefa registrada.</p>
              )}
              {(project as ApiProject).apiId && (
                <TaskArchive key={project.id} projectId={(project as ApiProject).apiId} />
              )}
            </Frame>
          </div>
        </div>
      )}

      {projectTab === 'sessions' && <SessionsView key={project.id} projectId={project.id} />}
      {projectTab === 'deliverables' && (
        <DeliverablesView key={project.id} projectId={project.id} />
      )}
      {projectTab === 'files' && <ProjectFiles key={project.id} project={project} />}
      {projectTab === 'skills' && <ProjectSkills key={project.id} project={project} />}
      {projectTab === 'environment' && (
        <Frame
          title="Ambiente do Projeto"
          subtitle="Processos deduplicados por PID e worktrees Git"
          action={
            <Button
              size="sm"
              variant="primary"
              disabled={!!project.private}
              onClick={launchPerformanceInvestigation}
            >
              Investigar performance com Hermes ↗
            </Button>
          }
        >
          {processes.length ? (
            processes.map((pr) => (
              <EntityRow
                key={pr.pid}
                title={`${pr.name} · PID ${pr.pid}`}
                meta={`${pr.command} · atribuição: ${pr.attribution}`}
                right={`${pr.rssMiB} MiB · ${pr.cpuPercent}% CPU${pr.ports.length ? ` · :${pr.ports.join(', :')}` : ''}`}
              />
            ))
          ) : (
            <p className="text-[13px] text-ink-quiet m-0">Nenhum processo ativo atribuído.</p>
          )}
          {worktrees.length > 0 && (
            <div className="mt-4 pt-3 border-t border-line-soft">
              <div className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-ink-quiet mb-2">
                Worktrees ({worktrees.length})
              </div>
              {worktrees.map((w) => (
                <EntityRow
                  key={w.path}
                  title={w.branch}
                  meta={w.path}
                  right={
                    <Badge tone={w.orphan ? 'warn' : w.dirty ? 'terracotta' : 'moss'}>
                      {w.orphan
                        ? 'Órfã'
                        : w.dirty == null
                          ? 'Verificar'
                          : w.dirty
                            ? 'Alterações locais'
                            : 'Limpa'}
                    </Badge>
                  }
                />
              ))}
            </div>
          )}
        </Frame>
      )}

      {projectTab === 'memory' && (
        <Frame
          title="Memória Temporal do Projeto"
          count={memory.length}
          action={
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  registerDecision({
                    projectId: project.id,
                    title: `Marco registrado em ${project.name}`,
                    detail: project.nextStep || 'Registro direto pela aba Memória do projeto.',
                    source: 'Cockpit do Projeto',
                  });
                }}
              >
                <Brain className="w-3.5 h-3.5" /> Registrar decisão
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => navigate('atlas', { projectId: project.id })}
              >
                Abrir no Atlas <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          }
        >
          {!project.private && <KnowledgeTimeline key={project.id} id={project.id} />}
          {memory.length ? (
            memory.map((f) => (
              <EntityRow
                key={f.id}
                title={f.title}
                meta={`${f.detail || f.source} · válido desde ${f.validFrom.slice(0, 10)}`}
                right={
                  <div className="flex items-center gap-1.5">
                    <Badge tone={f.kind === 'decision' ? 'terracotta' : 'neutral'}>{f.kind}</Badge>
                    <ProvenanceTag provenance={f.provenance} />
                  </div>
                }
              />
            ))
          ) : (
            <EmptyState
              title="Sem decisões ou entradas de diário adicionais"
              description="As referências às sessões ficam no histórico acima."
            />
          )}
        </Frame>
      )}
    </div>
  );
}
