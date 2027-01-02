export function Slider(props: {
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  /** Puede tener el foco aunque no haya duración, como en un directo. */
  live?: boolean;
}) {
  const { label, value, max, onChange, onCommit, live } = props;
  const progress = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <input
      type="range"
      aria-label={label}
      min={0}
      max={max}
      step={1}
      value={Math.min(value, max)}
      disabled={max <= 0 && !live}
      style={{ "--progress": `${progress}%` } as React.CSSProperties}
      onChange={(event) => onChange(event.target.valueAsNumber)}
      onPointerUp={(event) => onCommit?.(event.currentTarget.valueAsNumber)}
    />
  );
}
