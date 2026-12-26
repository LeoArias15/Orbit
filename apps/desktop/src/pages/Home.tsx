import { type Addon, type Catalog, browsableCatalogs } from "@orbit/addons";
import { type Entry, type Library, startedEntries } from "@orbit/library";
import type { Open } from "../App";
import { Icon } from "../components/Icon";
import { Orb } from "../components/Orb";
import { TitleCard } from "../components/Poster";
import { addonClient } from "../lib/backend";
import { clock, remaining, typeName } from "../lib/format";
import { savedTitleView } from "../lib/titles";
import { useAsync } from "../lib/useAsync";

/** Títulos por fila. El resto está en «Ver todo». */
const ROW_SIZE = 14;
/** Títulos a medias, además del principal. */
const STARTED_SIZE = 6;

export function Home(props: {
  addons: Addon[];
  library: Library;
  open: Open;
  goToAddons: () => void;
}) {
  const [latest, ...others] = startedEntries(props.library);
  const rows = props.addons.flatMap((addon) =>
    browsableCatalogs(addon.manifest).map((catalog) => ({ addon, catalog })),
  );
  if (rows.length === 0 && !latest) {
    return (
      <div className="empty">
        <h1>Aún no hay nada que ver</h1>
        <p className="muted">
          {props.addons.length === 0
            ? "Orbit muestra lo que traen tus Add-ons. Instala el primero con su enlace."
            : "Los Add-ons que instalaste no traen catálogo. Instala uno que sí lo tenga."}
        </p>
        <button type="button" className="primary" onClick={props.goToAddons}>
          Ir a Add-ons
        </button>
      </div>
    );
  }
  return (
    <>
      {latest ? <Latest entry={latest} {...props} /> : <h1>Inicio</h1>}
      {others.length > 0 && (
        <section className="block">
          <header className="block-header">
            <h2>Seguir viendo</h2>
          </header>
          <div className="started">
            {others.slice(0, STARTED_SIZE).map((entry) => (
              <Started key={`${entry.title.type} ${entry.title.id}`} entry={entry} {...props} />
            ))}
          </div>
        </section>
      )}
      {rows.map(({ addon, catalog }) => (
        <CatalogRow
          key={`${addon.manifestUrl} ${catalog.type} ${catalog.id}`}
          addon={addon}
          catalog={catalog}
          open={props.open}
        />
      ))}
    </>
  );
}

interface StartedProps {
  entry: Entry;
  addons: Addon[];
  open: Open;
}

/** Lo último que se dejó a medias. */
function Latest({ entry, addons, open }: StartedProps) {
  const { title } = entry;
  const viewing = entry.viewings[0]!;
  const view = savedTitleView(title, addons);
  const facts = [title.releaseInfo, title.genres?.slice(0, 2).join(", "), title.runtime];
  return (
    <section className="latest" aria-label="Continuar viendo">
      <div>
        <p className="muted">Te quedaste a la mitad</p>
        <h1>{title.name}</h1>
        <p className="muted">{viewing.episode ?? facts.filter(Boolean).join(" · ")}</p>
        <div className="actions">
          <button
            type="button"
            className="primary"
            onClick={() => open({ ...view, autoplay: true })}
          >
            <Icon name="play" size={20} />
            Continuar en {clock(viewing.position)}
          </button>
          <button type="button" className="secondary" onClick={() => open(view)}>
            Ver ficha
          </button>
        </div>
      </div>
      <Orb
        image={title.background ?? title.poster}
        progress={viewing.position / viewing.duration}
        size={280}
      />
    </section>
  );
}

function Started({ entry, addons, open }: StartedProps) {
  const { title } = entry;
  const viewing = entry.viewings[0]!;
  return (
    <button
      type="button"
      onClick={() => open({ ...savedTitleView(title, addons), autoplay: true })}
    >
      <Orb
        image={title.poster ?? title.background}
        progress={viewing.position / viewing.duration}
        size={84}
      />
      <span>
        <strong>{title.name}</strong>
        <span className="muted small">
          {[viewing.episode, remaining(viewing)].filter(Boolean).join(" · ")}
        </span>
      </span>
    </button>
  );
}

function CatalogRow({ addon, catalog, open }: { addon: Addon; catalog: Catalog; open: Open }) {
  const page = useAsync(() => addonClient.catalog(addon, catalog), [addon, catalog]);
  if (page.status === "done" && page.value.items.length === 0) return null;
  return (
    <section className="block">
      <header className="block-header">
        <h2>{catalog.name ?? typeName(catalog.type)}</h2>
        <span className="muted">
          {typeName(catalog.type)} · {addon.manifest.name}
        </span>
        {page.status === "done" && (page.value.hasMore || page.value.items.length > ROW_SIZE) && (
          <button
            type="button"
            className="link"
            onClick={() => open({ page: "catalog", addon, catalog })}
          >
            Ver todo
          </button>
        )}
      </header>
      {page.status === "loading" && <p className="muted">Cargando…</p>}
      {page.status === "failed" && <p className="error">{page.message}</p>}
      {page.status === "done" && (
        <div className="row">
          {page.value.items.slice(0, ROW_SIZE).map((preview) => (
            <TitleCard
              key={preview.id}
              meta={preview}
              onOpen={() => open({ page: "detail", addon, preview })}
            />
          ))}
        </div>
      )}
    </section>
  );
}
