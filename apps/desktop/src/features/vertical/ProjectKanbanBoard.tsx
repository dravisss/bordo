import React from 'react';
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import type { TaskItem } from '@bordo/domain';
import { cn } from '@/lib/utils';

type ColumnStatus = 'open' | 'doing' | 'completed';

const COLUMNS: Array<{ status: ColumnStatus; label: string }> = [
  { status: 'open', label: 'Abertas' },
  { status: 'doing', label: 'Em andamento' },
  { status: 'completed', label: 'Concluídas' },
];

function DraggableTaskCard({
  task,
  onToggle,
}: {
  task: TaskItem;
  onToggle: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    data: { status: task.status },
  });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'rounded-md border border-border bg-card p-2 space-y-1 text-[12px] transition-shadow',
        isDragging && 'opacity-70 shadow-lg ring-1 ring-moss/40 z-20 relative',
      )}
    >
      <div className="flex items-start gap-1.5">
        <button
          type="button"
          aria-label={`Arrastar tarefa ${task.title}`}
          {...listeners}
          {...attributes}
          className="mt-0.5 text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing shrink-0"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>
        <div className="font-medium text-foreground break-words leading-snug flex-1 min-w-0">
          {task.title}
        </div>
      </div>
      <div className="flex items-center justify-between gap-1 text-[10.5px] text-muted-foreground pl-5">
        <span>{task.dueDate ? task.dueDate.slice(0, 10) : 'Sem prazo'}</span>
        <button
          type="button"
          onClick={() => onToggle(task.id)}
          className="text-moss-text hover:underline cursor-pointer"
        >
          {task.status === 'completed' ? 'Reabrir' : 'Concluir'}
        </button>
      </div>
    </div>
  );
}

function DroppableColumn({
  status,
  label,
  tasks,
  onToggle,
}: {
  status: ColumnStatus;
  label: string;
  tasks: TaskItem[];
  onToggle: (id: string) => void;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: status });
  return (
    <div
      ref={setNodeRef}
      data-kanban-col={status}
      className={cn(
        'rounded-lg border bg-paper p-2 space-y-1.5 min-w-0 min-h-[120px] transition-colors',
        isOver ? 'border-moss bg-moss-wash/30' : 'border-border',
      )}
    >
      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-ink-quiet px-1">
        <span>{label}</span>
        <span className="tabular-nums">{tasks.length}</span>
      </div>
      {tasks.length === 0 ? (
        <p className="text-[11px] text-muted px-1 py-2 m-0">Arraste uma tarefa para cá</p>
      ) : (
        tasks.map((t) => <DraggableTaskCard key={t.id} task={t} onToggle={onToggle} />)
      )}
    </div>
  );
}

export function ProjectKanbanBoard({
  tasks,
  onMoveStatus,
  onToggle,
}: {
  tasks: TaskItem[];
  onMoveStatus: (taskId: string, status: ColumnStatus) => void;
  onToggle: (taskId: string) => void;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const handleDragEnd = (event: DragEndEvent) => {
    const target = event.over?.id as ColumnStatus | undefined;
    const taskId = String(event.active.id);
    if (target && (target === 'open' || target === 'doing' || target === 'completed')) {
      onMoveStatus(taskId, target);
    }
  };

  return (
    <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
        {COLUMNS.map((col) => (
          <DroppableColumn
            key={col.status}
            status={col.status}
            label={col.label}
            tasks={tasks.filter((t) => t.status === col.status)}
            onToggle={onToggle}
          />
        ))}
      </div>
    </DndContext>
  );
}
