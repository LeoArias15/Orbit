import { LANGUAGES, playsSmoothly } from "@orbit/addons";
import { useState } from "react";
import { fileSize, languageName } from "../lib/format";
import { languageText, qualityName, reasonText } from "../lib/sourceText";
import type { RankedSource, Sources } from "../lib/useSources";
import { Icon, Logo } from "./Icon";

/** Fuentes a la vista antes de «Ver todas». */
const VISIBLE = 4;

const unsupportedNames = {
  torrent: "por torrent",
  youtube: "de YouTube",
  external: "que abren otra página",
  unknown: "con un formato desconocido",
};

const rejectedNames = {
  unavailable: "que no responden",
  denied: "que piden permiso para entrar",
  protected: "con protección contra copia",
  page: "que llevan a una página y no a un video",
};

/** Qué fuente eligió Orbit, por qué, y las demás para cambiarla a mano. */
export function SourcePanel(props: {
  sources: Sources;
  episode: string | undefined;
  language: string;
  setLanguage: (language: string) => void;
}) {
  const { sources, episode, language, setLanguage } = props;
  const { status, ranked, selected, manual, select, device, untested, busy } = sources;
  const [showAll, setShowAll] = useState(false);

  if (status === "loading") {
    return <p className="muted block">Buscando fuentes y comprobando que abran…</p>;
  }
  const more = untested > 0 && (
    <button type="button" className="link" disabled={busy} onClick={sources.checkMore}>
      {busy ? "Comprobando…" : `Comprobar más (quedan ${untested})`}
    </button>
  );
  if (!selected || !device) {
    return (
      <section className="panel sources">
        <h2>No disponible en Orbit con tus Add-ons</h2>
        <p className="muted">
          {untested > 0
            ? "Ninguna de las fuentes comprobadas abre."
            : `Ninguno de tus Add-ons tiene un video que Orbit pueda reproducir para este ${episode ? "episodio" : "título"}.`}
        </p>
        <div className="links">
          {more}
          <button type="button" className="link" disabled={busy} onClick={sources.retry}>
            Volver a comprobar
          </button>
        </div>
        <LeftOut sources={sources} />
      </section>
    );
  }

  const name = sourceName(selected);
  const visible = showAll ? ranked : ranked.slice(0, VISIBLE);
  // La elegida siempre se ve, aunque esté más abajo.
  const shown = visible.includes(selected) ? visible : [...visible, selected];
  return (
    <section className="panel sources" aria-label="Fuente">
      <header>
        <Logo size={44} />
        <div>
          <h2>{manual ? `Elegiste ${name}` : `Orbit eligió ${name}`}</h2>
          <p className="muted">
            {[languageText(selected, language), selected.item.addon.manifest.name]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {manual && (
          <button type="button" className="secondary" onClick={() => select()}>
            Volver a automático
          </button>
        )}
      </header>
      <div className="reasons">
        <div>
          <Icon name="screen" />
          <span>
            <span className="muted small">Tu pantalla</span>
            <strong>
              {device.screen.width} × {device.screen.height}
            </strong>
          </span>
        </div>
        <div>
          <Icon name="chip" />
          <span>
            <span className="muted small">Tu equipo</span>
            <strong>
              {playsSmoothly(selected.info, device) ? "La reproduce sin trabas" : "Puede trabarse"}
            </strong>
          </span>
        </div>
        <label>
          <Icon name="language" />
          <span>
            <span className="muted small">Tu idioma</span>
            <select value={language} onChange={(event) => setLanguage(event.target.value)}>
              {LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {languageName(code)}
                </option>
              ))}
            </select>
          </span>
        </label>
      </div>
      {ranked.length > 1 && (
        <fieldset>
          <legend className="muted">O elige otra a mano</legend>
          {shown.map((source) => (
            <SourceOption
              key={ranked.indexOf(source)}
              source={source}
              checked={source === selected}
              language={language}
              choose={() => select(source)}
            />
          ))}
          {ranked.length > VISIBLE && (
            <button type="button" className="link" onClick={() => setShowAll(!showAll)}>
              {showAll ? "Ver menos" : `Ver las ${ranked.length} fuentes`}
            </button>
          )}
        </fieldset>
      )}
      {more}
      <LeftOut sources={sources} />
    </section>
  );
}

/** Lo que se dejó fuera y por qué. Cerrado: a la mayoría no le hace falta. */
function LeftOut({ sources }: { sources: Sources }) {
  const { unsupported, rejected, broken, failures } = sources;
  const reasons = [
    ...[...rejected].map(([reason, count]) => `${count} ${rejectedNames[reason]}`),
    ...(broken > 0 ? [`${broken} que fallaron al reproducirlas`] : []),
    ...[...unsupported].map(([kind, count]) => `${count} ${unsupportedNames[kind]}`),
    ...failures.map(({ addon, message }) => `${addon.manifest.name} no respondió: ${message}`),
  ];
  if (reasons.length === 0) return null;
  return (
    <details className="muted small">
      <summary>Fuentes que Orbit dejó fuera</summary>
      <ul>
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </details>
  );
}

function sourceName({ info, item }: RankedSource): string {
  return qualityName(info) ?? item.stream.name?.replace(/\s+/g, " ").trim() ?? "esta fuente";
}

function SourceOption(props: {
  source: RankedSource;
  checked: boolean;
  language: string;
  choose: () => void;
}) {
  const { source, checked, language, choose } = props;
  const { info, item } = source;
  const { name, description, title } = item.stream;
  // Lo que escribió el Add-on ayuda a distinguir dos fuentes parecidas.
  const details = [name, description ?? title].filter(Boolean).join(" · ").replace(/\s+/g, " ");
  return (
    <label className="option" data-checked={checked || undefined}>
      <input type="radio" name="source" checked={checked} onChange={choose} />
      <span className="grow">
        <span className="source-name">
          <strong>{sourceName(source)}</strong>
          {languageText(source, language)}
        </span>
        <span className="muted small">
          {reasonText(source, language)} · {item.addon.manifest.name}
        </span>
        {details && (
          <span className="muted small one-line" title={details}>
            {details}
          </span>
        )}
      </span>
      {info.bytes && <span className="muted small">{fileSize(info.bytes)}</span>}
    </label>
  );
}
