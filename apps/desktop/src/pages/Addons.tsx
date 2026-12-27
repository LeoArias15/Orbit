import { type Addon, configureUrl, errorMessage, logoUrl } from "@orbit/addons";
import { type FormEvent, useState } from "react";
import { Icon } from "../components/Icon";
import { P2pPanel } from "../components/P2pPanel";
import { Ambient, type Art, Glass } from "../components/Scene";
import { UpdateCheck } from "../components/UpdateNotice";
import { addonClient } from "../lib/backend";
import { SAMPLE_ADDON_URL } from "../lib/sampleAddon";
import type { InstalledAddons } from "../lib/useAddons";
import type { Updates } from "../lib/useUpdates";

const resourceNames: Record<string, string> = {
  catalog: "Catálogo",
  meta: "Fichas",
  stream: "Video",
  subtitles: "Subtítulos",
};

function provides({ manifest }: Addon): string {
  const names = manifest.resources.map(({ name }) => resourceNames[name]).filter(Boolean);
  return [...new Set(names)].join(", ");
}

export function Addons(props: { installed: InstalledAddons; updates: Updates; art: Art }) {
  const { installed, updates, art } = props;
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
      setError(errorMessage(reason));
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
      <h1>Add-ons</h1>
      <p className="page-intro">
        De aquí sale todo lo que ves en Orbit. El de arriba se consulta primero.
      </p>
      <form onSubmit={submit}>
        <Glass art={art} className="link-field">
          <Icon name="link" size={24} />
          <input
            aria-label="Enlace del Add-on"
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder="Pega el enlace de un Add-on"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className="primary" disabled={busy || !link.trim()}>
            Buscar
          </button>
        </Glass>
        <p className="hint">Funciona con Add-ons en formato de Stremio.</p>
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
        <h2 className="unseen">Instalados</h2>
        {addons.length === 0 && <p>Todavía no tienes ninguno.</p>}
        <ul className="addons">
          {addons.map((addon, index) => (
            <li key={addon.manifestUrl} data-off={addon.off || undefined}>
              <Summary addon={addon} />
              <span className="addon-provides">{provides(addon)}</span>
              <button
                type="button"
                className="round"
                aria-label={`Subir ${addon.manifest.name}`}
                title="Consultarlo antes"
                disabled={busy || index === 0}
                onClick={() => attempt(() => installed.moveUp(addon))}
              >
                <Icon name="up" />
              </button>
              <button
                type="button"
                className="round"
                aria-label={`Quitar ${addon.manifest.name}`}
                title="Quitar"
                disabled={busy}
                onClick={() => attempt(() => installed.remove(addon))}
              >
                <Icon name="trash" size={20} />
              </button>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-label={`Usar ${addon.manifest.name}`}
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
          ¿Quieres probar Orbit?{" "}
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => inspect(SAMPLE_ADDON_URL)}
          >
            Usa el Add-on de prueba
          </button>
          , con cine de dominio público y películas abiertas.
        </p>
      )}
      <P2pPanel art={art} />
      <p className="hint muted">
        Los Add-ons los hace la comunidad, no Orbit. Instala solo los de gente en la que confíes.
      </p>
      <UpdateCheck updates={updates} />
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
          versión {manifest.version}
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
      <p className="muted">Trae: {provides(props.addon)}</p>
      {hints?.adult && <p className="warning">Incluye contenido para adultos.</p>}
      {hints?.p2p && (
        <p className="warning">
          Usa torrents. Orbit solo reproduce los que tienen autor y licencia comprobados.
        </p>
      )}
      {hints?.configurationRequired ? (
        <p className="warning">
          Primero hay que configurarlo. Abre esta página en tu navegador y pega aquí el enlace que
          te dé: <span className="address">{configureUrl(props.addon.manifestUrl)}</span>
        </p>
      ) : (
        <button type="button" className="primary" disabled={props.busy} onClick={props.install}>
          {props.update ? "Actualizar" : "Instalar"}
        </button>
      )}
      <button type="button" className="secondary plain" onClick={props.cancel}>
        Cancelar
      </button>
    </div>
  );
}
