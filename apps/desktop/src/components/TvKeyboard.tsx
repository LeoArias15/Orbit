import { type ReactNode, useEffect, useRef, useState } from "react";
import { canListen, listenToVoice } from "../lib/backend";
import { TEXT_FIELD } from "../lib/device";
import { errorText } from "../lib/errorText";
import { localeTag, t } from "../lib/i18n";
import { openKeyboard } from "../lib/useRemote";
import { Icon } from "./Icon";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
/** Siete por fila: con la letra propia del idioma, las filas quedan completas. */
const keysFor = (language: string) =>
  [...LETTERS, language.startsWith("pt") ? "ç" : "ñ", "'", ..."1234567890", "-", ":", "&", "."];

/**
 * Teclado para buscar con el control. Ocupa solo un lado, así los resultados se ven
 * mientras se escribe. También deja hablar, o usar el teclado de la tele, que es el
 * que se conecta con el del celular.
 */
export function TvKeyboard(props: {
  label: string;
  placeholder: string;
  text: string;
  change: (edit: (text: string) => string) => void;
}) {
  const { label, placeholder, text, change } = props;
  const field = useRef<HTMLInputElement>(null);
  const [voice, setVoice] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => void canListen().then(setVoice, () => setVoice(false)), []);

  // Un teclado de verdad conectado a la tele escribe sin pasar por el campo.
  useEffect(() => {
    const type = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.target instanceof HTMLInputElement) return;
      if (!document.querySelector("main:not([hidden]) .tv-keyboard")) return;
      if (event.key === "Backspace") change((text) => text.slice(0, -1));
      else if (event.key.length === 1) change((text) => text + event.key);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", type);
    return () => window.removeEventListener("keydown", type);
  }, []);

  const speak = () => {
    setError(undefined);
    listenToVoice(localeTag())
      .then((heard) => heard && change(() => heard))
      .catch((reason) => setError(errorText(reason)));
  };
  const wide = (name: string, icon: ReactNode, act: () => void) => (
    <button type="button" className="wide" onClick={act}>
      {icon}
      {name}
    </button>
  );
  return (
    <div className="tv-keyboard">
      <label className="tv-query glass">
        <Icon name="search" size={24} />
        <input
          {...TEXT_FIELD}
          ref={field}
          aria-label={label}
          placeholder={placeholder}
          value={text}
          onChange={({ target }) => change(() => target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <div className="tv-keys" role="group" aria-label={t("Teclado")}>
        {keysFor(localeTag()).map((key, index) => (
          <button
            key={key}
            // Lo primero que se enfoca al llegar a la página.
            id={index === 0 ? "search" : undefined}
            type="button"
            onClick={() => change((text) => text + key)}
          >
            {key}
          </button>
        ))}
      </div>
      <div className="tv-keys-wide">
        {wide(t("Espacio"), null, () => change((text) => `${text} `))}
        {wide(t("Borrar letra"), null, () => change((text) => text.slice(0, -1)))}
        {wide(t("Borrar todo"), null, () => change(() => ""))}
        {voice && wide(t("Hablar"), <Icon name="voice" size={20} />, speak)}
        {wide(t("Usar el celular"), <Icon name="phone" size={20} />, () => {
          // Al soltar OK: si no, el teclado recién abierto recibe esa misma tecla.
          const open = () => field.current && openKeyboard(field.current);
          window.addEventListener("keyup", open, { once: true });
        })}
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
