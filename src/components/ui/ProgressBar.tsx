import { useRef, useState } from 'react';
import { cx } from '../../lib/classnames';

interface Props {
  value: number;
  onChange: (value: number) => void;
  /** 拖动过程中实时回调预览值（松开时回调 null），用于同步外部百分比文案 */
  onPreview?: (value: number | null) => void;
  className?: string;
  disabled?: boolean;
  title?: string;
}

const STEP = 5;

function snap(raw: number): number {
  return Math.max(0, Math.min(100, Math.round(raw / STEP) * STEP));
}

/**
 * 可直接拖动的进度条：按下/拖动设置进度，松手时才提交 onChange（避免拖动中频繁写盘）。
 * pointerdown 阻止冒泡，避免触发卡片/列表行的拖拽或点击。
 */
export function ProgressBar({
  value,
  onChange,
  onPreview,
  className,
  disabled,
  title = '拖动调整进度'
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [draft, setDraft] = useState<number | null>(null);

  const shown = draft ?? value;

  const valueFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return value;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return value;
    return snap(((clientX - rect.left) / rect.width) * 100);
  };

  const emitPreview = (v: number | null) => {
    onPreview?.(v);
  };

  const stopDrag = () => {
    draggingRef.current = false;
    setDragging(false);
    setDraft(null);
    emitPreview(null);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const next = valueFromClientX(e.clientX);
    draggingRef.current = true;
    setDragging(true);
    setDraft(next);
    emitPreview(next);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    const next = valueFromClientX(e.clientX);
    setDraft(next);
    emitPreview(next);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    const next = valueFromClientX(e.clientX);
    stopDrag();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (next !== value) onChange(next);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    stopDrag();
  };

  const handleLostPointerCapture = () => {
    if (!draggingRef.current) return;
    stopDrag();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = snap(value + STEP);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = snap(value - STEP);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = 100;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    if (next !== value) onChange(next);
  };

  const stepBy = (delta: number) => {
    if (disabled) return;
    const next = snap(value + delta);
    if (next !== value) onChange(next);
  };

  const stopButtonDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
  };

  const canDec = !disabled && value > 0;
  const canInc = !disabled && value < 100;
  const effectiveTitle = disabled ? '仅进行中的事项可调整进度' : title;

  return (
    <div
      className={cx(
        'progress-control',
        dragging && 'is-dragging',
        disabled && 'is-disabled',
        className
      )}
      style={disabled ? { cursor: 'default' } : undefined}
    >
      <button
        type="button"
        className={cx('progress-step', !canDec && 'is-disabled')}
        aria-label="进度减少 5%"
        aria-disabled={!canDec || undefined}
        tabIndex={disabled ? -1 : 0}
        title="进度 -5%"
        onPointerDown={stopButtonDrag}
        onClick={(e) => {
          e.stopPropagation();
          stepBy(-STEP);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
      >
        <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true">
          <path
            d="M10 3.5 5.5 8 10 12.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <div
        ref={trackRef}
        className="progress-bar"
        role="slider"
        aria-label={effectiveTitle}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={shown}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : 0}
        title={effectiveTitle}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handleLostPointerCapture}
        onKeyDown={handleKeyDown}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
      >
        <div className="progress-rail">
          <div
            className={cx('progress-fill', shown >= 100 && 'full')}
            style={{ width: `${shown}%` }}
          />
        </div>
      </div>
      <button
        type="button"
        className={cx('progress-step', !canInc && 'is-disabled')}
        aria-label="进度增加 5%"
        aria-disabled={!canInc || undefined}
        tabIndex={disabled ? -1 : 0}
        title="进度 +5%"
        onPointerDown={stopButtonDrag}
        onClick={(e) => {
          e.stopPropagation();
          stepBy(STEP);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
      >
        <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true">
          <path
            d="M6 3.5 10.5 8 6 12.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </div>
  );
}
