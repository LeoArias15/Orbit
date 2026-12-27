import { useEffect, useState } from "react";
import { type P2pOverview, type P2pSettings, p2p } from "../lib/backend";
import { errorText } from "../lib/errorText";
import { rich, t } from "../lib/i18n";
import { Choice } from "./Choice";
import { type Art, Glass } from "./Scene";

const UPLOADS = [50, 200, 1000];
const DISKS = [500, 2000, 5000, 10000, 20000];

const speedName = (kilobytes: number) =>
  t("{speed} por segundo", {
    speed: kilobytes >= 1000 ? `${kilobytes / 1000} MB` : `${kilobytes} KB`,
  });
const sizeName = (megabytes: number) =>
  megabytes >= 1000 ? `${megabytes / 1000} GB` : `${megabytes} MB`;

/** Enciende el módulo P2P, después de contar qué implica. */
export function P2pPanel({ art }: { art: Art }) {
  const [overview, setOverview] = useState<P2pOverview>();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    p2p.overview().then(setOverview, (reason) => setError(errorText(reason)));
  }, []);

  const save = async (settings: P2pSettings) => {
    setError(undefined);
    setAsking(false);
    try {
      await p2p.configure(settings);
      setOverview((current) => current && { ...current, settings });
    } catch (reason) {
      setError(errorText(reason));
    }
  };

  if (!overview) {
    return error ? (
      <p className="error hint" role="alert">
        {error}
      </p>
    ) : null;
  }
  const { settings, works } = overview;
  return (
    <Glass art={art} className="panel p2p">
      <header className="panel-header">
        <h2>{t("Películas por P2P")}</h2>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          aria-label={t("Usar P2P")}
          checked={settings.enabled}
          onChange={({ target }) =>
            target.checked ? setAsking(true) : void save({ ...settings, enabled: false })
          }
        />
      </header>
      <p>
        {t("Las personas que ven la película se la pasan entre sí. Con P2P activado, Orbit reproduce los torrents que traen tus Add-ons. Las obras cuyo autor y licencia ya se comprobaron se señalan como tales; en las demás no consta ni autor ni licencia.")}
      </p>
      {asking && (
        <div className="p2p-notice" role="alertdialog" aria-label={t("Antes de activar P2P")}>
          <h3>{t("Antes de activarlo")}</h3>
          <ul>
            <li>
              {rich(
                "**Otras personas ven tu dirección de internet** mientras ves una película por P2P.",
              )}
            </li>
            <li>
              {rich("**También subes partes de la película** a los demás, hasta {speed}.", {
                speed: speedName(settings.uploadKilobytes),
              })}
            </li>
            <li>
              {t("Lo descargado ocupa espacio mientras la ves, hasta {size}. Se borra al salir.", {
                size: sizeName(settings.diskMegabytes),
              })}
            </li>
          </ul>
          <button
            type="button"
            className="primary"
            onClick={() => save({ ...settings, enabled: true })}
          >
            {t("Activar P2P")}
          </button>
          <button type="button" className="secondary plain" onClick={() => setAsking(false)}>
            {t("Cancelar")}
          </button>
        </div>
      )}
      {settings.enabled && (
        <>
          <div className="p2p-limits">
            <span>{t("Subir hasta")}</span>
            <Choice
              label={t("Límite de subida")}
              value={String(settings.uploadKilobytes)}
              options={UPLOADS.map((it) => ({ value: String(it), name: speedName(it) }))}
              onChange={(value) => save({ ...settings, uploadKilobytes: Number(value) })}
            />
            <span>{t("Usar hasta")}</span>
            <Choice
              label={t("Límite de espacio")}
              value={String(settings.diskMegabytes)}
              options={DISKS.map((it) => ({ value: String(it), name: sizeName(it) }))}
              onChange={(value) => save({ ...settings, diskMegabytes: Number(value) })}
            />
          </div>
          <p className="muted small">{t("Los cambios valen desde la siguiente película.")}</p>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <details className="muted small">
        <summary>{t("Las {count} películas con autor y licencia comprobados", { count: works.length })}</summary>
        <ul>
          {works.map(({ infoHash, name, author, license, publisher, evidence }) => (
            <li key={infoHash}>
              {rich(
                "{name}, de {author}. Licencia {license}, comprobada en {evidence}. Torrent publicado por {publisher}.",
                {
                  name,
                  author,
                  license,
                  evidence: <span className="address">{evidence}</span>,
                  publisher,
                },
              )}
            </li>
          ))}
        </ul>
      </details>
    </Glass>
  );
}
