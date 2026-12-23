interface Props {
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}

export function ProgressSlider({ value, onChange, disabled }: Props) {
  return (
    <div className={disabled ? 'editor-progress is-disabled' : 'editor-progress'}>
      <span className="editor-meta-label">进度</span>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        disabled={disabled}
        title={disabled ? '仅进行中的事项可调整进度' : undefined}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="editor-progress-val">{value}%</span>
    </div>
  );
}
