import { t } from "../lib/i18n";

/** Interruptor que deja solo los títulos que tus Add-ons pueden reproducir. */
export function OnlyReady(props: { value: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="only-ready">
      <input
        type="checkbox"
        className="switch"
        checked={props.value}
        onChange={(event) => props.onChange(event.target.checked)}
      />
      {t("Solo lo que puedo ver en Orbit")}
    </label>
  );
}
