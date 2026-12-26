import { errorMessage } from "@orbit/addons";
import { useEffect, useState } from "react";
import { type P2pOverview, type P2pSettings, p2p } from "../lib/backend";
import { Choice } from "./Choice";
import { type Art, Glass } from "./Scene";

const UPLOADS = [50, 200, 1000];
const DISKS = [500, 2000, 5000];

const speedName = (kilobytes: number) =>
  kilobytes >= 1000 ? `${kilobytes / 1000} MB por segundo` : `${kilobytes} KB por segundo`;
const sizeName = (megabytes: number) =>
  megabytes >= 1000 ? `${megabytes / 1000} GB` : `${megabytes} MB`;

/** Enciende el módulo P2P, después de contar qué implica. */
export function P2pPanel({ art }: { art: Art }) {
  const [overview, setOverview] = useState<P2pOverview>();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    p2p.overview().then(setOverview, (reason) => setError(errorMessage(reason)));
  }, []);

  const save = async (settings: P2pSettings) => {
    setError(undefined);
    setAsking(false);
    try {
      await p2p.configure(settings);
      setOverview((current) => current && { ...current, settings });
    } catch (reason) {
      setError(errorMessage(reason));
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
        <h2>Películas por P2P</h2>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          aria-label="Usar P2P"
          checked={settings.enabled}
          onChange={({ target }) =>
            target.checked ? setAsking(true) : void save({ ...settings, enabled: false })
          }
        />
      </header>
      <p>
        Las personas que ven la película se la pasan entre sí. Orbit solo reproduce así obras cuyo
        autor y licencia ya se comprobaron. Los demás torrents no se abren.
      </p>
      {asking && (
        <div className="p2p-notice" role="alertdialog" aria-label="Antes de activar P2P">
          <h3>Antes de activarlo</h3>
          <ul>
            <li>
              <strong>Otras personas ven tu dirección de internet</strong> mientras ves una película
              por P2P.
            </li>
            <li>
              <strong>También subes partes de la película</strong> a los demás, hasta{" "}
              {speedName(settings.uploadKilobytes)}.
            </li>
            <li>
              Lo descargado ocupa espacio mientras la ves, hasta {sizeName(settings.diskMegabytes)}.
              Se borra al salir.
            </li>
          </ul>
          <button
            type="button"
            className="primary"
            onClick={() => save({ ...settings, enabled: true })}
          >
            Activar P2P
          </button>
          <button type="button" className="secondary plain" onClick={() => setAsking(false)}>
            Cancelar
          </button>
        </div>
      )}
      {settings.enabled && (
        <>
          <div className="p2p-limits">
            <span>Subir hasta</span>
            <Choice
              label="Límite de subida"
              value={String(settings.uploadKilobytes)}
              options={UPLOADS.map((it) => ({ value: String(it), name: speedName(it) }))}
              onChange={(value) => save({ ...settings, uploadKilobytes: Number(value) })}
            />
            <span>Usar hasta</span>
            <Choice
              label="Límite de espacio"
              value={String(settings.diskMegabytes)}
              options={DISKS.map((it) => ({ value: String(it), name: sizeName(it) }))}
              onChange={(value) => save({ ...settings, diskMegabytes: Number(value) })}
            />
          </div>
          <p className="muted small">Los cambios valen desde la siguiente película.</p>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <details className="muted small">
        <summary>Las {works.length} películas comprobadas</summary>
        <ul>
          {works.map(({ infoHash, name, author, license, publisher, evidence }) => (
            <li key={infoHash}>
              {name}, de {author}. Licencia {license}, comprobada en{" "}
              <span className="address">{evidence}</span>. Torrent publicado por {publisher}.
            </li>
          ))}
        </ul>
      </details>
    </Glass>
  );
}
