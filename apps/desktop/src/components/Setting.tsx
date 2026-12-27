import type { ReactNode } from "react";

/** Una fila de Ajustes: qué es, para qué sirve y el control. */
export function Setting(props: {
  name: string;
  detail: string;
  children?: ReactNode;
}) {
  return (
    <div className="setting">
      <div>
        <h2>{props.name}</h2>
        <p className="muted small">{props.detail}</p>
      </div>
      {props.children}
    </div>
  );
}

export function Switch(props: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="switch"
      aria-label={props.label}
      checked={props.checked}
      onChange={(event) => props.onChange(event.target.checked)}
    />
  );
}
