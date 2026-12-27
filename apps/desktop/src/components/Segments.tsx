import { Thumb } from "./Thumb";

/** Botones unidos de los que uno está elegido. */
export function Segments<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; name: string; count?: number }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segments glass" role="group" aria-label={props.label}>
      <Thumb selected={props.value} />
      {props.options.map(({ value, name, count }) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === props.value}
          onClick={() => props.onChange(value)}
        >
          {name}
          {count !== undefined && <span className="muted">{count}</span>}
        </button>
      ))}
    </div>
  );
}
