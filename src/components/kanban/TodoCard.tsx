import { useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import type { Todo } from '../../types/todo';
import { STATUS_LABELS } from '../../types/todo';
import { cx } from '../../lib/classnames';
import { formatDate, formatReminder, isOverdue, isReminderDue } from '../../lib/date';
import { useTodoStore } from '../../store/useTodoStore';
import { ProgressBar } from '../ui/ProgressBar';

interface Props {
  todo: Todo;
  selected?: boolean;
  onClick?: () => void;
  onDoubleClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}

function StatusIcon({ status }: { status: Todo['status'] }) {
  const icon = status === 'done' ? '✓' : status === 'cancelled' ? '✕' : status === 'in-progress' ? '●' : '';
  return (
    <span className={cx('todo-status-icon', `status-${status}`)} title={STATUS_LABELS[status]}>
      {icon}
    </span>
  );
}

function PriorityDot({ priority }: { priority: Todo['priority'] }) {
  return <span className={cx('priority-dot', `p-${priority}`)} title={priority} />;
}

export function TodoCard({ todo, selected, onClick, onDoubleClick, onContextMenu }: Props) {
  const update = useTodoStore((s) => s.update);
  const [progressPreview, setProgressPreview] = useState<number | null>(null);
  const shownProgress = progressPreview ?? todo.progress;

  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: todo.id,
    data: { quadrant: todo.quadrant }
  });

  const style = transform
    ? { transform: CSS.Translate.toString(transform) }
    : undefined;

  const overdue = isOverdue(todo.due, todo.status);
  const remindDue =
    !!todo.remind &&
    isReminderDue(todo.remind) &&
    (todo.status === 'todo' || todo.status === 'in-progress');

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cx(
        'todo-card',
        `status-${todo.status}`,
        isDragging && 'is-dragging',
        selected && 'selected'
      )}
      data-status={todo.status}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      {...listeners}
      {...attributes}
    >
      <div className="todo-title">
        <StatusIcon status={todo.status} /> {todo.title}
      </div>
      <ProgressBar
        className="todo-progress"
        value={todo.progress}
        disabled={todo.status !== 'in-progress'}
        onPreview={setProgressPreview}
        onChange={(v) => update(todo.id, { progress: v })}
      />
      <div className="todo-meta">
        <PriorityDot priority={todo.priority} />
        <span className="todo-meta-item">{shownProgress}%</span>
        {todo.due && (
          <span className={cx('todo-meta-item', overdue && 'overdue')}>
            📅 {formatDate(todo.due)}
          </span>
        )}
        {todo.remind && (
          <span
            className={cx('todo-meta-item', remindDue && 'overdue')}
            title={`提醒：${formatReminder(todo.remind)}`}
          >
            🔔 {formatReminder(todo.remind)}
          </span>
        )}
      </div>
      {todo.tags.length > 0 && (
        <div className="todo-tags">
          {todo.tags.map((t) => (
            <span key={t} className="todo-tag">
              {t}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
