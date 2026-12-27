import { type Meta, errorMessage } from "@orbit/addons";
import { platformOf, searchUrl } from "@orbit/platforms";
import { useState } from "react";
import { openLink, platforms, platformsReady } from "../lib/backend";
import type { WebLink } from "../lib/sources";
import { countryName } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { useCountry } from "../lib/useCountry";
import { Icon } from "./Icon";
import { type Art, Glass } from "./Scene";

interface Exit {
  name: string;
  /** Qué se abre y de quién viene el enlace. */
  detail: string;
  url: string;
}

const domainOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** Lo que se abre fuera de Orbit. Aparte de las fuentes, que se ven aquí. */
export function WebLinks({ meta, links, art }: { meta: Meta; links: WebLink[]; art: Art }) {
  const [error, setError] = useState<string>();
  const { type, id, imdb_id, name } = meta;
  const [country] = useCountry();
  const offer = useAsync(
    async () =>
      country && (await platformsReady())
        ? platforms.offer({ type, id, imdb_id }, country)
        : undefined,
    [type, id, imdb_id, country],
  );
  const offered = offer.status === "done" ? offer.value : undefined;

  const exact = new Map<string, Exit>();
  const others: Exit[] = [];
  for (const { addon, name: label, url } of links) {
    const platform = platformOf(url);
    const detail = `${addon.manifest.name} · ${domainOf(url)}`;
    if (platform && !exact.has(platform.id)) {
      exact.set(platform.id, { name: `Ver en ${platform.name}`, detail, url });
    } else {
      others.push({ name: label ?? domainOf(url), detail, url });
    }
  }
  const searches: Exit[] = (offered?.platforms ?? []).flatMap((platform) => {
    if (exact.has(platform.id)) return [];
    const search = searchUrl(platform.id, name);
    if (search) {
      const detail = "Abre su buscador con el título";
      return [{ name: `Buscar en ${platform.name}`, detail, url: search }];
    }
    return offered?.url
      ? [{ name: platform.name, detail: "Enlace en la página de TMDB", url: offered.url }]
      : [];
  });
  const watch = [...exact.values(), ...searches];
  if (watch.length === 0 && others.length === 0) return null;

  const open = (url: string) => {
    setError(undefined);
    openLink(url).catch((reason) => setError(errorMessage(reason)));
  };
  return (
    <Glass art={art} className="panel">
      <h2>Fuera de Orbit</h2>
      <p className="muted small">
        Se abre en tu navegador, con tu cuenta de cada sitio.
        {searches.length > 0 &&
          country &&
          ` Disponibilidad en ${countryName(country)}: JustWatch, a través de TMDB.`}
      </p>
      {watch.length > 0 && <Exits exits={watch} open={open} />}
      {others.length > 0 && (
        <>
          <h3>Enlaces de tus Add-ons</h3>
          <Exits exits={others} open={open} />
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Glass>
  );
}

function Exits({ exits, open }: { exits: Exit[]; open: (url: string) => void }) {
  return (
    <ul className="exits">
      {exits.map(({ name, detail, url }) => (
        <li key={`${name} ${url}`}>
          <button type="button" className="option" onClick={() => open(url)}>
            <span className="grow">
              <strong className="one-line">{name}</strong>
              <span className="muted small one-line">{detail}</span>
            </span>
            <Icon name="outside" size={20} />
          </button>
        </li>
      ))}
    </ul>
  );
}
