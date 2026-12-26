import { type Addon, configureUrl, errorMessage, logoUrl } from "@orbit/addons";
import { type FormEvent, useState } from "react";
import { addonClient } from "../lib/backend";
import { SAMPLE_ADDON_URL } from "../lib/sampleAddon";
import type { InstalledAddons } from "../lib/useAddons";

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

export function Addons({ installed }: { installed: InstalledAddons }) {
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
      <h1>Add-ons</h1>
      <p className="muted">De aquí sale todo lo que ves en Orbit.</p>
      <form className="panel" onSubmit={submit}>
        <label htmlFor="link">Instalar con un enlace</label>
        <div className="form-row">
          <input
            id="link"
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder="https://…/manifest.json"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className="primary" disabled={busy || !link.trim()}>
            Buscar
          </button>
        </div>
        <p className="muted small">Funciona con Add-ons en formato de Stremio.</p>
        {(error ?? installed.error) && (
          <p className="error" role="alert">
            {error ?? installed.error}
          </p>
        )}
        {candidate && (
          <Candidate
            key={candidate.manifestUrl}
            addon={candidate}
            update={isInstalled(candidate.manifestUrl)}
            busy={busy}
            install={() => install(candidate)}
            cancel={() => setCandidate(undefined)}
          />
        )}
      </form>

      <section className="block">
        <h2>Instalados</h2>
        {addons.length === 0 && <p className="muted">Todavía no hay ninguno.</p>}
        <ul className="addons">
          {addons.map((addon) => (
            <li key={addon.manifestUrl}>
              <Summary addon={addon} />
              <button
                type="button"
                className="secondary"
                aria-label={`Quitar ${addon.manifest.name}`}
                disabled={busy}
                onClick={() => attempt(() => installed.remove(addon))}
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
        {!isInstalled(SAMPLE_ADDON_URL) && (
          <p className="muted">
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
        <p className="muted">
          Los Add-ons los hace la comunidad, no Orbit. Instala solo los de gente en la que confíes.
        </p>
      </section>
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
          {[provides(addon), `versión ${manifest.version}`].filter(Boolean).join(" · ")}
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
      {hints?.adult && <p className="warning">Incluye contenido para adultos.</p>}
      {hints?.p2p && (
        <p className="warning">Usa torrents, y Orbit no los reproduce.</p>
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
      <button type="button" className="secondary" onClick={props.cancel}>
        Cancelar
      </button>
    </div>
  );
}
