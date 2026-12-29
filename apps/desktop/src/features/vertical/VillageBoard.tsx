/** Visão geral no próprio quadro da vila: decidir o próximo passo e tocar as tarefas sem abrir painel. */
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { ArrowRight, Check, MessageSquare, Plus, Undo2 } from 'lucide-react';
import type { Project, TaskItem } from '@bordo/domain';
import { ActivityStrip14d, InlineEdit, cx } from '@bordo/ui';
import { useBordoStore } from '../../store/useBordoStore';
import { writeApi, type ApiProject } from '../core/ProjectsSessionsDeliverablesDiary';
import { openTask } from './TaskDetail';

type Status = 'open' | 'doing' | 'completed';
export interface WaitingChat {
  uid: string;
  titulo: string;
  quem: string;
}

/** Prazo primeiro, depois a mais nova; entre as concluídas, a última mexida. */
export function splitTasks(tasks: TaskItem[], projectId: string): Record<Status, TaskItem[]> {
  const mine = tasks.filter((t) => t.projectId === projectId);
  const byDue = (a: TaskItem, b: TaskItem) =>
    (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || b.createdAt.localeCompare(a.createdAt);
  return {
    open: mine.filter((t) => t.status === 'open').sort(byDue),
    doing: mine.filter((t) => t.status === 'doing').sort(byDue),
    completed: mine
      .filter((t) => t.status === 'completed')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  };
}

const dueText = (due?: string): string => {
  if (!due) return '';
  const days = Math.round(
    (Date.parse(due.slice(0, 10) + 'T12:00:00') - new Date().setHours(12, 0, 0, 0)) / 86_400_000,
  );
  if (!Number.isFinite(days)) return '';
  if (days < 0) return `atrasada ${-days} d`;
  return days === 0 ? 'vence hoje' : days === 1 ? 'vence amanhã' : `vence em ${days} dias`;
};

function Card({ task, ghost }: { task: TaskItem; ghost?: boolean }) {
  const setTaskStatus = useBordoStore((s) => s.setTaskStatus);
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: task.id, disabled: ghost });
  const [busy, setBusy] = useState(false);
  const move = async (status: Status) => {
    if (busy) return;
    setBusy(true);
    try {
      await setTaskStatus(task.id, status);
    } finally {
      setBusy(false);
    }
  };
  const done = task.status === 'completed';
  const due = done ? '' : dueText(task.dueDate);
  const title = cx(
    'block w-full text-left text-[13px] leading-[1.35] line-clamp-3 [overflow-wrap:anywhere]',
    done ? 'text-ink-quiet' : 'text-ink',
  );
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      data-task={task.id}
      className={cx(
        'group/t flex items-start gap-2 rounded-[6px] px-2 py-1.5 cursor-grab active:cursor-grabbing',
        done ? 'hover:bg-paper-hover' : 'border border-line bg-card',
        ghost && 'rotate-1 shadow-lg',
        isDragging && !ghost && 'opacity-30',
        busy && 'opacity-60',
      )}
    >
      <button
        type="button"
        aria-label={`${done ? 'Reabrir' : 'Concluir'} ${task.title}`}
        title={done ? 'Reabrir' : 'Concluir'}
        disabled={busy}
        onClick={() => void move(done ? 'open' : 'completed')}
        className={cx(
          'mt-px grid h-[17px] w-[17px] shrink-0 place-items-center rounded-full border cursor-pointer',
          done
            ? 'border-moss bg-moss text-white'
            : 'border-line-input text-transparent hover:border-moss hover:text-moss-text',
        )}
      >
        <Check className="h-3 w-3" strokeWidth={3} />
      </button>
      <div className="min-w-0 flex-1">
        {task.id.startsWith('api-task-') ? (
          <button
            type="button"
            title={task.title}
            onClick={() => openTask(task.id)}
            className={cx(title, 'cursor-pointer hover:underline underline-offset-2')}
          >
            {task.title}
          </button>
        ) : (
          <span className={title} title={task.title}>
            {task.title}
          </span>
        )}
        {due && (
          <span
            className={cx('text-[11.5px]', due.startsWith('atrasada') ? 'text-danger' : 'text-ink-quiet')}
          >
            {due}
          </span>
        )}
      </div>
      {!done && (
        <button
          type="button"
          disabled={busy}
          aria-label={`${task.status === 'open' ? 'Começar' : 'Devolver para A fazer'}: ${task.title}`}
          title={task.status === 'open' ? 'Começar' : 'Devolver para A fazer'}
          onClick={() => void move(task.status === 'open' ? 'doing' : 'open')}
          className="shrink-0 rounded-[4px] p-0.5 text-ink-quiet opacity-0 group-hover/t:opacity-100 focus-visible:opacity-100 hover:bg-paper-hover hover:text-ink cursor-pointer"
        >
          {task.status === 'open' ? (
            <ArrowRight className="h-3.5 w-3.5" />
          ) : (
            <Undo2 className="h-3.5 w-3.5" />
          )}
        </button>
      )}
    </div>
  );
}

function Column({
  status,
  name,
  count,
  empty,
  action,
  children,
}: {
  status: Status;
  name: string;
  count: number;
  empty: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      data-column={status}
      aria-label={name}
      className={cx(
        'flex min-w-0 flex-col rounded-[8px] transition-colors @min-[560px]:min-h-0',
        isOver && 'bg-moss-wash',
      )}
    >
      <header className="flex h-7 shrink-0 items-center gap-1.5 px-1">
        <h4 className="m-0 text-[13px] font-semibold text-ink">{name}</h4>
        <span className="text-[13px] tabular-nums text-ink-quiet">{count}</span>
        {action}
      </header>
      <div className="space-y-1.5 pb-2 pr-1 [scrollbar-width:thin] @min-[560px]:min-h-0 @min-[560px]:flex-1 @min-[560px]:overflow-y-auto @min-[560px]:overscroll-contain">
        {children}
        {count === 0 && (
          <p className="m-0 rounded-[6px] border border-dashed border-line-input px-3 py-4 text-center text-[12.5px] text-ink-quiet">
            {empty}
          </p>
        )}
      </div>
    </section>
  );
}

function NewTask({
  project,
  onClose,
  onPending,
}: {
  project: ApiProject;
  onClose: () => void;
  /** Mostra a tarefa enquanto a API responde e o índice não volta; `false` a retira. */
  onPending: (title: string, show: boolean) => void;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const clean = title.trim();
        if (!clean || busy) return;
        setBusy(true);
        setTitle('');
        onPending(clean, true);
        const ok = project.apiId
          ? await writeApi('createTask', undefined, { project_id: project.apiId, title: clean })
          : (useBordoStore.getState().captureNote(clean, project.id), true);
        setBusy(false);
        if (!ok) {
          onPending(clean, false);
          setTitle(clean);
        }
        input.current?.focus();
      }}
    >
      <input
        ref={input}
        autoFocus
        value={title}
        readOnly={busy}
        aria-label="Título da tarefa"
        placeholder="O que precisa ser feito? Enter salva"
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => !title.trim() && !busy && onClose()}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          onClose();
        }}
        className="w-full rounded-[6px] border border-line-input bg-card px-2.5 py-1.5 text-[13px] text-ink"
      />
    </form>
  );
}

export function VillageOverview({
  project,
  waiting,
  days,
  onChat,
}: {
  project: Project;
  waiting: WaitingChat[];
  days: number[];
  onChat: (uid: string) => void;
}) {
  const allTasks = useBordoStore((s) => s.dataset.tasks);
  const attention = useBordoStore((s) => s.dataset.attention);
  const setTaskStatus = useBordoStore((s) => s.setTaskStatus);
  const updateProjectField = useBordoStore((s) => s.updateProjectField);
  const navigate = useBordoStore((s) => s.navigate);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<Array<{ title: string; before: number }>>([]);
  const [dragged, setDragged] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const tasks = splitTasks(allTasks, project.id);
  const same = (title: string) =>
    allTasks.filter((t) => t.projectId === project.id && t.title === title).length;
  const saving = pending.filter((p) => same(p.title) <= p.before);
  const notices = attention.filter((a) => a.projectId === project.id && !a.resolved);
  const next = project.nextStep ?? '';
  const ghost = dragged ? allTasks.find((t) => t.id === dragged) : undefined;
  const row =
    'flex w-full items-baseline gap-2 rounded-[5px] px-1.5 py-1 text-left text-[13px] text-ink cursor-pointer hover:bg-paper-hover';
  const waits = waiting.length + notices.length;

  return (
    <div className="@container h-full">
      <div className="flex h-full flex-col gap-3 overflow-y-auto px-[4%] pb-[2.5%] pt-[3.5%] @min-[560px]:overflow-hidden">
        <div className="grid shrink-0 gap-x-8 gap-y-2 @min-[560px]:grid-cols-[1.35fr_1fr]">
          <div
            data-next-step
            className="min-w-0 [&_button_p]:font-serif [&_button_p]:text-[19px] [&_button_p]:leading-[1.3] [&_button_p]:line-clamp-3 [&_textarea]:h-[92px] [&_span]:normal-case [&_span]:tracking-normal"
          >
            <InlineEdit
              key={project.id}
              label="Próximo passo"
              value={next}
              placeholder="Definir o próximo passo concreto…"
              multiline={next.length > 70 || next.includes('\n')}
              onSave={(v) => updateProjectField(project.id, 'nextStep', v)}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h4
                className={cx('m-0 text-[12px] font-semibold', waits ? 'text-terracotta' : 'text-ink-quiet')}
              >
                {waits ? 'Esperando você' : 'Nada esperando você'}
              </h4>
              {days.some(Boolean) && (
                <span className="ml-auto" title="Sessões por dia nos últimos 14 dias">
                  <ActivityStrip14d values={days} />
                </span>
              )}
            </div>
            <div className="-mx-1.5 mt-1 max-h-[96px] overflow-y-auto [scrollbar-width:thin]">
              {waiting.map((w) => (
                <button
                  key={w.uid}
                  type="button"
                  className={row}
                  title={w.quem}
                  onClick={() => onChat(w.uid)}
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 self-center text-ink-quiet" />
                  <span className="min-w-0 flex-1 truncate">{w.titulo}</span>
                  <span className="shrink-0 text-[11.5px] text-ink-quiet">{w.quem.split(' ')[0]}</span>
                </button>
              ))}
              {notices.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  className={row}
                  title={n.reason}
                  onClick={() => navigate('attention')}
                >
                  <span className="min-w-0 flex-1 truncate">{n.title}</span>
                  <span className="shrink-0 text-[11.5px] text-ink-quiet">Atenção</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        <DndContext
          sensors={sensors}
          onDragStart={(e) => setDragged(String(e.active.id))}
          onDragCancel={() => setDragged(null)}
          onDragEnd={(e) => {
            setDragged(null);
            const to = e.over?.id;
            if (to === 'open' || to === 'doing' || to === 'completed')
              void setTaskStatus(String(e.active.id), to);
          }}
        >
          <div className="grid shrink-0 gap-x-4 gap-y-2 border-t border-line pt-2 @min-[560px]:min-h-0 @min-[560px]:flex-1 @min-[560px]:grid-cols-[1.5fr_1.15fr_1fr]">
            <Column
              status="open"
              name="A fazer"
              count={tasks.open.length + saving.length}
              empty="Nenhuma tarefa aberta"
              action={
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="ml-auto inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[12.5px] text-moss-text cursor-pointer hover:bg-paper-hover"
                >
                  <Plus className="h-3.5 w-3.5" /> Nova tarefa
                </button>
              }
            >
              {adding && (
                <NewTask
                  project={project as ApiProject}
                  onClose={() => setAdding(false)}
                  onPending={(title, show) =>
                    setPending((l) => {
                      const rest = l.filter((p) => p.title !== title && same(p.title) <= p.before);
                      return show ? [{ title, before: same(title) }, ...rest] : rest;
                    })
                  }
                />
              )}
              {saving.map((p) => (
                <div
                  key={p.title}
                  className="rounded-[6px] border border-line bg-card px-2 py-1.5 pl-[33px] text-[13px] leading-[1.35] text-ink-soft"
                >
                  {p.title}
                  <span className="block text-[11.5px] text-ink-quiet">salvando…</span>
                </div>
              ))}
              {tasks.open.map((t) => (
                <Card key={t.id} task={t} />
              ))}
            </Column>
            <Column
              status="doing"
              name="Fazendo"
              count={tasks.doing.length}
              empty="Arraste para cá o que começou"
            >
              {tasks.doing.map((t) => (
                <Card key={t.id} task={t} />
              ))}
            </Column>
            <Column
              status="completed"
              name="Feitas"
              count={tasks.completed.length}
              empty="Nada concluído ainda"
            >
              {tasks.completed.slice(0, 30).map((t) => (
                <Card key={t.id} task={t} />
              ))}
            </Column>
          </div>
          {createPortal(
            <DragOverlay dropAnimation={null}>
              {ghost && (
                <div className="vila-folha">
                  <Card task={ghost} ghost />
                </div>
              )}
            </DragOverlay>,
            document.body,
          )}
        </DndContext>
      </div>
    </div>
  );
}
