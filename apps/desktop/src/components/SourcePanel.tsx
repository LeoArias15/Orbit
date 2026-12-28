import { type Device, LANGUAGES, playsSmoothly } from "@orbit/addons";
import { useState } from "react";
import { fileSize, languageName } from "../lib/format";
import { t, translateError } from "../lib/i18n";
import { languageText, qualityName, reasonText } from "../lib/sourceText";
import type { RankedSource, Sources } from "../lib/useSources";
import { Choice } from "./Choice";
import { Logo } from "./Icon";
import { type Art, Glass } from "./Scene";

/** Fuentes a la vista antes de «Ver todas»: una fila. */
const VISIBLE = 4;

const unsupportedNames = {
  torrent: "{count} por torrent en un formato que Orbit no reconoce",
  p2pOff: "{count} por torrent: se ven si activas P2P en Add-ons",
  youtube: "{count} de YouTube",
  external: "{count} que abren otra página",
  unknown: "{count} con un formato desconocido",
} as const;

const rejectedNames = {
  unavailable: "{count} que no responden",
  denied: "{count} que piden permiso para entrar",
  protected: "{count} con protección contra copia",
  page: "{count} que llevan a una página y no a un video",
} as const;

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
        <p>{t("Buscando fuentes y comprobando que abran…")}</p>
      </Glass>
    );
  }
  const more = untested > 0 && (
    <button type="button" className="link" disabled={busy} onClick={sources.checkMore}>
      {busy ? t("Comprobando…") : t("Comprobar más (quedan {count})", { count: untested })}
    </button>
  );
  if (!selected || !device) {
    return (
      <Glass art={art} className="panel sources">
        <h2>{t("No disponible en Orbit con tus Add-ons")}</h2>
        <p>
          {untested > 0
            ? t("Ninguna de las fuentes comprobadas abre.")
            : unsupported.has("p2pOff")
              ? t("Se puede ver por P2P, que está apagado. Actívalo en Add-ons.")
              : unsupported.has("torrent")
                ? t("Tus Add-ons solo tienen torrents en un formato que Orbit no reconoce.")
                : t(
                    episode
                      ? "Ninguno de tus Add-ons tiene un video que Orbit pueda reproducir para este episodio."
                      : "Ninguno de tus Add-ons tiene un video que Orbit pueda reproducir para este título.",
                  )}
        </p>
        <div className="links">
          {more}
          <button type="button" className="link" disabled={busy} onClick={sources.retry}>
            {t("Volver a comprobar")}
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
          <h2>{t(manual ? "Elegiste {source}" : "Orbit eligió {source}", { source: name })}</h2>
          <p className="muted">{whyText(selected, device)}</p>
        </div>
        {manual && (
          <button type="button" className="secondary plain" onClick={() => select()}>
            {t("Volver a automático")}
          </button>
        )}
        <Choice
          label={t("Tu idioma")}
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
        failed={sources.brokenSources}
      />
      <div className="links">
        {ranked.length > VISIBLE && (
          <button type="button" className="link" onClick={() => setShowAll(!showAll)}>
            {showAll ? t("Ver menos") : t("Ver las {count} fuentes", { count: ranked.length })}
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
  return t(
    playsSmoothly(info, device)
      ? "Tu pantalla es de {size}. Tu computadora la reproduce sin trabas."
      : "Tu pantalla es de {size}. Puede trabarse en tu computadora.",
    { size: `${width} × ${height}` },
  );
}

/** Lo que se dejó fuera y por qué. Cerrado: a la mayoría no le hace falta. */
function LeftOut({ sources }: { sources: Sources }) {
  const { unsupported, rejected, broken, failures } = sources;
  const reasons = [
    ...[...rejected].map(([reason, count]) => t(rejectedNames[reason], { count })),
    ...(broken > 0 ? [t("{count} que fallaron al reproducirlas", { count: broken })] : []),
    ...[...unsupported].map(([kind, count]) => t(unsupportedNames[kind], { count })),
    ...failures.map(({ addon, message }) =>
      t("{addon} no respondió: {reason}", {
        addon: addon.manifest.name,
        reason: translateError(message),
      }),
    ),
  ];
  if (reasons.length === 0) return null;
  return (
    <details className="muted small">
      <summary>{t("Fuentes que Orbit dejó fuera")}</summary>
      <ul>
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </details>
  );
}

export function sourceName({ info, item }: RankedSource): string {
  return qualityName(info) ?? item.stream.name?.replace(/\s+/g, " ").trim() ?? t("Fuente");
}

/** Las fuentes para elegir una, en la ficha o durante el video. */
export function SourceOptions(props: {
  sources: RankedSource[];
  selected: RankedSource;
  language: string;
  select: (source: RankedSource) => void;
  className?: string;
  /** Las que ya fallaron, por dirección y con su motivo: van en rojo. */
  failed?: Map<string, string>;
}) {
  const { sources, selected, language, select, failed } = props;
  return (
    <fieldset className={props.className} aria-label={t("Fuentes")}>
      {sources.map((source, index) => {
        const { info, item } = source;
        const { name, description, title } = item.stream;
        // Lo que escribió el Add-on ayuda a distinguir dos fuentes parecidas.
        const details = [name, description ?? title].filter(Boolean).join(" · ");
        const checked = source === selected;
        const failure = failed?.get(item.source.url);
        return (
          <label
            key={`${index} ${item.source.url}`}
            className={failure !== undefined ? "option failed" : "option"}
            data-checked={checked || undefined}
            title={failure ? `${details} · ${failure}` : details}
          >
            <input
              type="radio"
              name="source"
              checked={checked}
              disabled={failure !== undefined}
              onChange={() => select(source)}
            />
            <span className="grow">
              <span className="source-name">
                <strong>{sourceName(source)}</strong>
                {info.bytes && <span className="muted small">{fileSize(info.bytes)}</span>}
              </span>
              <span className="one-line">
                {languageText(source, language) || t("Idioma sin indicar")}
              </span>
              <span className="muted small">{reasonText(source, language)}</span>
              {failure !== undefined && (
                <span className="failed-reason">
                  {failure ? t("Falló: {reason}", { reason: failure }) : t("Falló al reproducirla")}
                </span>
              )}
              <span className={`muted small ${item.work ? "" : "one-line"}`}>
                {item.work
                  ? `P2P · ${item.work.author} · ${item.work.license}`
                  : item.torrent
                    ? `P2P · ${item.addon.manifest.name}`
                    : item.addon.manifest.name}
              </span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
