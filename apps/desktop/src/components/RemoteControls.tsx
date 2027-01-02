import { type CSSProperties, useLayoutEffect, useRef } from "react";
import { clock } from "../lib/format";
import { t } from "../lib/i18n";
import { Icon } from "./Icon";
import { Slider } from "./Slider";

export interface RemoteAction {
  name: string;
  icon: Parameters<typeof Icon>[0]["name"];
  /** Lo elegido ahora, junto al nombre. */
  detail?: string | undefined;
  /** El menú que abre, si abre uno. */
  menu?: string;
  open?: boolean;
  disabled?: boolean;
  act: () => void;
}

/**
 * Los controles del video en la tele. La barra ocupa su propia fila: en ella,
 * izquierda y derecha mueven el video, OK lo pausa y abajo lleva a los botones.
 */
export function RemoteControls(props: {
  position: number;
  duration: number | null;
  paused: boolean;
  /** Se está eligiendo adónde saltar. */
  seeking: boolean;
  actions: RemoteAction[];
}) {
  const { position, duration, paused, seeking, actions } = props;
  const progress = duration ? Math.min(1, position / duration) : 0;
  return (
    <footer className="player-bottom remote smoked">
      <div className="remote-bar">
        <span className="remote-state">
          <Icon name={paused ? "play" : "pause"} size={26} />
        </span>
        <span className="time">{clock(position)}</span>
        <span className="remote-track" style={{ "--at": progress } as CSSProperties}>
          <Slider label={t("Avance")} value={position} max={duration ?? 0} onChange={() => {}} live />
          {seeking && <span className="remote-target">{clock(position)}</span>}
        </span>
        <span className="time">{duration === null ? "–" : clock(duration)}</span>
      </div>
      <div className="remote-actions">
        {actions.map(({ name, icon, detail, menu, open, disabled, act }) => (
          <button
            key={name}
            type="button"
            data-menu={menu}
            aria-expanded={menu ? open : undefined}
            disabled={disabled}
            onClick={act}
          >
            <Icon name={icon} size={22} />
            <span>{name}</span>
            {detail && <span className="remote-detail">{detail}</span>}
          </button>
        ))}
      </div>
    </footer>
  );
}

/**
 * En la tele el banner cambia aunque tenga el foco: el botón equivalente del
 * siguiente título se queda con él.
 */
export function useKeptFocus(enabled: boolean, changes: unknown[]) {
  const last = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (!enabled || !last.current) return;
    const { activeElement } = document;
    const text = document.querySelector("main:not([hidden]) .featured-text");
    if (!text || (activeElement !== document.body && !text.contains(activeElement))) return;
    const same = text.querySelector<HTMLElement>(last.current) ?? text.querySelector<HTMLElement>(".primary");
    same?.focus({ preventScroll: true });
  }, changes);
  /** Hay que avisarle de cada cambio de foco dentro del banner. */
  return (target: Element | undefined) => {
    last.current = target?.closest(".featured-text")
      ? [".primary", ".secondary", ".round"].find((kind) => target.matches(kind))
      : undefined;
  };
}
