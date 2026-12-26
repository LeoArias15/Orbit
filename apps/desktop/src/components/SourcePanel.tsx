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

/** Qué fuente eligió Orbit, por qué, y las demás para cambiarla a mano. */
export function SourcePanel(props: {
  sources: Sources;
  episode: string | undefined;
  language: string;
  setLanguage: (language: string) => void;
}) {
  const { sources, episode, language, setLanguage } = props;
  const { status, ranked, selected, manual, select, unsupported, failures, device } = sources;
  const [showAll, setShowAll] = useState(false);

  const unsupportedList = [...unsupported]
    .map(([kind, count]) => `${count} ${unsupportedNames[kind]}`)
    .join(", ");
  const errors = (
    <>
      {failures.map(({ addon, message }) => (
        <p key={addon.manifestUrl} className="error small">
          {addon.manifest.name}: {message}
        </p>
      ))}
    </>
  );

  if (status === "loading") {
    return <p className="muted block">Buscando en tus Add-ons…</p>;
  }
  if (!selected || !device) {
    return (
      <section className="panel sources">
        <h2>{unsupportedList ? "No se puede ver en Orbit" : "Sin fuente todavía"}</h2>
        <p className="muted">
          {unsupportedList
            ? `Tus Add-ons solo tienen fuentes que Orbit no reproduce: ${unsupportedList}. Hace falta un Add-on que dé enlaces directos.`
            : `Ninguno de tus Add-ons tiene un video para este ${episode ? "episodio" : "título"}.`}
        </p>
        {errors}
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
            {[languageText(selected, language), selected.item.addonName]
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
      {unsupportedList && (
        <p className="muted small">Hay otras fuentes que Orbit no reproduce: {unsupportedList}.</p>
      )}
      {errors}
    </section>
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
          {reasonText(source, language)} · {item.addonName}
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
