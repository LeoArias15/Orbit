import { type Device, LANGUAGES, playsSmoothly } from "@orbit/addons";
import { useState } from "react";
import { fileSize, languageName } from "../lib/format";
import { languageText, qualityName, reasonText } from "../lib/sourceText";
import type { RankedSource, Sources } from "../lib/useSources";
import { Choice } from "./Choice";
import { Logo } from "./Icon";
import { type Art, Glass } from "./Scene";

/** Fuentes a la vista antes de «Ver todas»: una fila. */
const VISIBLE = 4;

const unsupportedNames = {
  torrent: "por torrent, sin autor ni licencia comprobados",
  p2pOff: "por torrent con licencia comprobada: se ven si activas P2P en Add-ons",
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
  art: Art;
  episode: string | undefined;
  language: string;
  setLanguage: (language: string) => void;
}) {
  const { sources, art, episode, language, setLanguage } = props;
  const { status, ranked, selected, manual, select, device, untested, busy, unsupported } =
    sources;
  const [showAll, setShowAll] = useState(false);

  if (status === "loading") {
    return (
      <Glass art={art} className="panel sources">
        <p>Buscando fuentes y comprobando que abran…</p>
      </Glass>
    );
  }
  const more = untested > 0 && (
    <button type="button" className="link" disabled={busy} onClick={sources.checkMore}>
      {busy ? "Comprobando…" : `Comprobar más (quedan ${untested})`}
    </button>
  );
  if (!selected || !device) {
    return (
      <Glass art={art} className="panel sources">
        <h2>No disponible en Orbit con tus Add-ons</h2>
        <p>
          {untested > 0
            ? "Ninguna de las fuentes comprobadas abre."
            : unsupported.has("p2pOff")
              ? "Se puede ver por P2P, que está apagado. Actívalo en Add-ons."
              : unsupported.has("torrent")
                ? "Tus Add-ons solo tienen torrents, y nadie ha comprobado su autor ni su licencia. Orbit no los reproduce."
                : `Ninguno de tus Add-ons tiene un video que Orbit pueda reproducir para este ${episode ? "episodio" : "título"}.`}
        </p>
        <div className="links">
          {more}
          <button type="button" className="link" disabled={busy} onClick={sources.retry}>
            Volver a comprobar
          </button>
        </div>
        <LeftOut sources={sources} />
      </Glass>
    );
  }

  const name = [sourceName(selected), languageText(selected, language)].filter(Boolean).join(" · ");
  const visible = showAll ? ranked : ranked.slice(0, VISIBLE);
  // La elegida siempre se ve, aunque esté más abajo.
  const shown = visible.includes(selected) ? visible : [...visible, selected];
  return (
    <Glass art={art} className="panel sources">
      <header>
        <Logo size={40} />
        <div>
          <h2>{manual ? `Elegiste ${name}` : `Orbit eligió ${name}`}</h2>
          <p className="muted">{whyText(selected, device)}</p>
        </div>
        {manual && (
          <button type="button" className="secondary plain" onClick={() => select()}>
            Volver a automático
          </button>
        )}
        <Choice
          label="Tu idioma"
          value={language}
          options={LANGUAGES.map((code) => ({ value: code, name: languageName(code) }))}
          onChange={setLanguage}
        />
      </header>
      <SourceOptions
        className="source-row"
        sources={shown}
        selected={selected}
        language={language}
        select={select}
      />
      <div className="links">
        {ranked.length > VISIBLE && (
          <button type="button" className="link" onClick={() => setShowAll(!showAll)}>
            {showAll ? "Ver menos" : `Ver las ${ranked.length} fuentes`}
          </button>
        )}
        {more}
      </div>
      <LeftOut sources={sources} />
    </Glass>
  );
}

function whyText({ info }: RankedSource, device: Device): string {
  const { width, height } = device.screen;
  return `Tu pantalla es de ${width} × ${height}. ${
    playsSmoothly(info, device)
      ? "Tu computadora la reproduce sin trabas."
      : "Puede trabarse en tu computadora."
  }`;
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

export function sourceName({ info, item }: RankedSource): string {
  return qualityName(info) ?? item.stream.name?.replace(/\s+/g, " ").trim() ?? "Fuente";
}

/** Las fuentes para elegir una, en la ficha o durante el video. */
export function SourceOptions(props: {
  sources: RankedSource[];
  selected: RankedSource;
  language: string;
  select: (source: RankedSource) => void;
  className?: string;
}) {
  const { sources, selected, language, select } = props;
  return (
    <fieldset className={props.className} aria-label="Fuentes">
      {sources.map((source, index) => {
        const { info, item } = source;
        const { name, description, title } = item.stream;
        // Lo que escribió el Add-on ayuda a distinguir dos fuentes parecidas.
        const details = [name, description ?? title].filter(Boolean).join(" · ");
        const checked = source === selected;
        return (
          <label
            key={`${index} ${item.source.url}`}
            className="option"
            data-checked={checked || undefined}
            title={details}
          >
            <input type="radio" name="source" checked={checked} onChange={() => select(source)} />
            <span className="grow">
              <span className="source-name">
                <strong>{sourceName(source)}</strong>
                {info.bytes && <span className="muted small">{fileSize(info.bytes)}</span>}
              </span>
              <span className="one-line">{languageText(source, language) || "Idioma sin indicar"}</span>
              <span className="muted small">{reasonText(source, language)}</span>
              <span className={`muted small ${item.work ? "" : "one-line"}`}>
                {item.work
                  ? `P2P · ${item.work.author} · ${item.work.license}`
                  : item.addon.manifest.name}
              </span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
