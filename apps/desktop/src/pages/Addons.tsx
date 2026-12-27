import { type Addon, configureUrl, logoUrl } from "@orbit/addons";
import { type FormEvent, useState } from "react";
import { Icon } from "../components/Icon";
import { P2pPanel } from "../components/P2pPanel";
import { Ambient, type Art, Glass } from "../components/Scene";
import { addonClient } from "../lib/backend";
import { ON_TV, TEXT_FIELD } from "../lib/device";
import { errorText } from "../lib/errorText";
import { type Label, rich, t } from "../lib/i18n";
import { SAMPLE_ADDON_URL } from "../lib/sampleAddon";
import type { InstalledAddons } from "../lib/useAddons";

const resourceNames: Record<string, Label> = {
  catalog: "Catálogo",
  meta: "Fichas",
  stream: "Video",
  subtitles: "Subtítulos",
};

function provides({ manifest }: Addon): string {
  const names = manifest.resources.flatMap(({ name }) => {
    const known = resourceNames[name];
    return known ? [t(known)] : [];
  });
  return [...new Set(names)].join(", ");
}

export function Addons(props: { installed: InstalledAddons; art: Art }) {
  const { installed, art } = props;
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [candidate, setCandidate] = useState<Addon>();
  const addons = installed.addons ?? [];
  const isInstalled = (url: string) => addons.some((addon) => addon.manifestUrl === url);

  const attempt = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };
  const inspect = (url: string) =>
    attempt(async () => {
      setCandidate(undefined);
      setCandidate(await addonClient.inspect(url));
    });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void inspect(link);
  };
  const install = (addon: Addon) =>
    attempt(async () => {
      await installed.install(addon);
      setCandidate(undefined);
      setLink("");
    });

  return (
    <>
      <Ambient art={art} />
      <h1>{t("Add-ons")}</h1>
      <p className="page-intro">
        {t("De aquí sale todo lo que ves en Orbit. El de arriba se consulta primero.")}
      </p>
      <form onSubmit={submit}>
        <Glass art={art} className="link-field">
          <Icon name="link" size={24} />
          <input
            {...TEXT_FIELD}
            aria-label={t("Enlace del Add-on")}
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder={t("Pega el enlace de un Add-on")}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className="primary" disabled={busy || !link.trim()}>
            {t("Buscar")}
          </button>
        </Glass>
        <p className="hint">{t("Funciona con Add-ons en formato de Stremio.")}
          {ON_TV && ` ${t("Es más fácil escribirlo con el control remoto de Google en tu celular.")}`}</p>
        {(error ?? installed.error) && (
          <p className="error hint" role="alert">
            {error ?? installed.error}
          </p>
        )}
      </form>
      {candidate && (
        <Glass art={art} className="panel">
          <Candidate
            key={candidate.manifestUrl}
            addon={candidate}
            update={isInstalled(candidate.manifestUrl)}
            busy={busy}
            install={() => install(candidate)}
            cancel={() => setCandidate(undefined)}
          />
        </Glass>
      )}

      <Glass art={art} className="panel">
        <h2 className="unseen">{t("Instalados")}</h2>
        {addons.length === 0 && <p>{t("Todavía no tienes ninguno.")}</p>}
        <ul className="addons">
          {addons.map((addon, index) => (
            <li key={addon.manifestUrl} data-off={addon.off || undefined}>
              <Summary addon={addon} />
              <span className="addon-provides">{provides(addon)}</span>
              <button
                type="button"
                className="round"
                aria-label={t("Subir {name}", { name: addon.manifest.name })}
                title={t("Consultarlo antes")}
                disabled={busy || index === 0}
                onClick={() => attempt(() => installed.moveUp(addon))}
              >
                <Icon name="up" />
              </button>
              <button
                type="button"
                className="round"
                aria-label={t("Quitar {name}", { name: addon.manifest.name })}
                title={t("Quitar")}
                disabled={busy}
                onClick={() => attempt(() => installed.remove(addon))}
              >
                <Icon name="trash" size={20} />
              </button>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-label={t("Usar {name}", { name: addon.manifest.name })}
                checked={!addon.off}
                disabled={busy}
                onChange={({ target }) => attempt(() => installed.setOn(addon, target.checked))}
              />
            </li>
          ))}
        </ul>
      </Glass>
      {!isInstalled(SAMPLE_ADDON_URL) && (
        <p className="hint">
          {rich("¿Quieres probar Orbit? {link}, con cine de dominio público y películas abiertas.", {
            link: (
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => inspect(SAMPLE_ADDON_URL)}
              >
                {t("Usa el Add-on de prueba")}
              </button>
            ),
          })}
        </p>
      )}
      {/* El módulo P2P es solo de la app de escritorio. */}
      {!ON_TV && <P2pPanel art={art} />}
      <p className="hint muted">
        {t("Los Add-ons los hace la comunidad, no Orbit. Instala solo los de gente en la que confíes.")}
      </p>
    </>
  );
}

function Summary({ addon }: { addon: Addon }) {
  const { manifest } = addon;
  return (
    <div className="addon">
      <AddonLogo addon={addon} />
      <div>
        <strong>{manifest.name}</strong>
        {manifest.description && <p className="muted clamp">{manifest.description}</p>}
        <p className="muted small">
          {t("versión {version}", { version: manifest.version })}
        </p>
      </div>
    </div>
  );
}

/** Logo del Add-on, o su inicial si no tiene o no carga. */
function AddonLogo({ addon: { manifest, manifestUrl } }: { addon: Addon }) {
  const [broken, setBroken] = useState(false);
  const logo = logoUrl(manifestUrl, manifest.logo);
  if (logo && !broken) {
    return <img className="addon-logo" src={logo} alt="" onError={() => setBroken(true)} />;
  }
  return (
    <span className="addon-logo initial" aria-hidden="true">
      {manifest.name.charAt(0).toUpperCase()}
    </span>
  );
}

function Candidate(props: {
  addon: Addon;
  update: boolean;
  busy: boolean;
  install: () => void;
  cancel: () => void;
}) {
  const hints = props.addon.manifest.behaviorHints;
  return (
    <div className="candidate">
      <Summary addon={props.addon} />
      <p className="muted">{t("Trae: {resources}", { resources: provides(props.addon) })}</p>
      {hints?.adult && <p className="warning">{t("Incluye contenido para adultos.")}</p>}
      {hints?.p2p && (
        <p className="warning">
          {t("Usa torrents. Orbit solo reproduce los que tienen autor y licencia comprobados.")}
        </p>
      )}
      {hints?.configurationRequired ? (
        <p className="warning">
          {rich(
            "Primero hay que configurarlo. Abre esta página en tu navegador y pega aquí el enlace que te dé: {url}",
            { url: <span className="address">{configureUrl(props.addon.manifestUrl)}</span> },
          )}
        </p>
      ) : (
        <button type="button" className="primary" disabled={props.busy} onClick={props.install}>
          {props.update ? t("Actualizar") : t("Instalar")}
        </button>
      )}
      <button type="button" className="secondary plain" onClick={props.cancel}>
        {t("Cancelar")}
      </button>
    </div>
  );
}
