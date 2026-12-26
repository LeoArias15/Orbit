import { type Addon, type Catalog, browsableCatalogs } from "@orbit/addons";
import type { Open } from "../App";
import { TitleCard } from "../components/Poster";
import { addonClient } from "../lib/backend";
import { typeName } from "../lib/format";
import { useAsync } from "../lib/useAsync";

/** Títulos por fila. El resto está en «Ver todo». */
const ROW_SIZE = 14;

export function Home(props: { addons: Addon[]; open: Open; goToAddons: () => void }) {
  const rows = props.addons.flatMap((addon) =>
    browsableCatalogs(addon.manifest).map((catalog) => ({ addon, catalog })),
  );
  if (rows.length === 0) {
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
      <h1>Inicio</h1>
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
