/** As partes da ficha de projeto que também abrem dentro da vila do Atlas. */
import React from 'react';
import { ArrowUpRight, Brain } from 'lucide-react';
import type { Project } from '@bordo/domain';
import { Badge, Button, EmptyState, EntityRow, Frame, InlineEdit, ProvenanceTag, cx } from '@bordo/ui';
import { useBordoStore } from '../../store/useBordoStore';
import type { ApiProject } from '../core/ProjectsSessionsDeliverablesDiary';
import { KnowledgeTimeline } from './KnowledgeTimeline';
import { ProjectKanbanBoard } from './ProjectKanbanBoard';
import { ProjectCapture, ProjectTask } from './ProjectTools';
import { TaskArchive } from './TaskDetail';

type Props = { project: Project };

export function investigatePerformance(project: Project) {
  const roomId = useBordoStore.getState().createRoom({
    projectId: project.id,
    title: `${project.name} · Investigação de performance`,
    participants: ['Hermes'],
  });
  useBordoStore.getState().updateRoomConfig(roomId, { access: 'inspect' });
  void useBordoStore
    .getState()
    .sendChatMessage(
      roomId,
      `@Hermes Diagnostique memória, CPU e portas do ambiente de ${project.name}. Diferencie medições de hipóteses e proponha uma decisão.`,
    );
}

export function ProjectDirection({ project }: Props) {
  const updateProjectField = useBordoStore((s) => s.updateProjectField);
  return (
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
  );
}

export function ProjectTasks({ project }: Props) {
  const { dataset, setTaskStatus, toggleTaskStatus } = useBordoStore();
  const [taskViewMode, setTaskViewMode] = React.useState<'list' | 'board'>('list');
  const tasks = dataset.tasks.filter((t) => t.projectId === project.id);
  return (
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
        <TaskArchive key={`arquivo:${project.id}`} projectId={(project as ApiProject).apiId} />
      )}
    </Frame>
  );
}

export function ProjectEnvironment({ project }: Props) {
  const { environment } = useBordoStore((s) => s.dataset);
  const processes = environment.processes.filter((pr) => pr.projectId === project.id);
  const worktrees = environment.worktrees.filter((w) => w.projectId === project.id);
  return (
    <Frame
      title="Ambiente do Projeto"
      subtitle="Processos deduplicados por PID e worktrees Git"
      action={
        <Button
          size="sm"
          variant="primary"
          disabled={!!project.private}
          onClick={() => investigatePerformance(project)}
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
  );
}

export function ProjectMemory({ project }: Props) {
  const { dataset, navigate, registerDecision } = useBordoStore();
  const memory = dataset.memoryFacts.filter((f) => f.projectId === project.id);
  return (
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
          <Button size="sm" variant="ghost" onClick={() => navigate('atlas', { projectId: project.id })}>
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
  );
}
