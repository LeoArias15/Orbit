import type { Addon, Catalog, MetaPreview } from "@orbit/addons";
import { useEffect, useRef, useState } from "react";
import type { Open } from "../App";
import { BackButton } from "../components/BackButton";
import { TitleCard } from "../components/Poster";
import { Ambient, type Art } from "../components/Scene";
import { addonClient } from "../lib/backend";
import { errorText } from "../lib/errorText";
import { typeName } from "../lib/format";
import { t } from "../lib/i18n";

export function CatalogPage(props: {
  addon: Addon;
  catalog: Catalog;
  art: Art;
  open: Open;
  back: () => void;
}) {
  const { addon, catalog, open } = props;
  const [items, setItems] = useState<MetaPreview[]>([]);
  const [status, setStatus] = useState<"loading" | "more" | "end">("loading");
  const [error, setError] = useState<string>();
  /** Lo recibido del Add-on, que cuenta también los títulos repetidos. */
  const received = useRef(0);

  const loadMore = async () => {
    setStatus("loading");
    setError(undefined);
    try {
      const page = await addonClient.catalog(addon, catalog, received.current);
      received.current += page.items.length;
      setItems((known) => {
        const ids = new Set(known.map((item) => item.id));
        return [...known, ...page.items.filter((item) => !ids.has(item.id))];
      });
      setStatus(page.hasMore ? "more" : "end");
    } catch (reason) {
      setError(errorText(reason));
      setStatus("more");
    }
  };
  useEffect(() => void loadMore(), []);

  return (
    <>
      <Ambient art={props.art} />
      <BackButton onClick={props.back} />
      <h1>{catalog.name ?? typeName(catalog.type)}</h1>
      <p className="muted">
        {typeName(catalog.type)} · {addon.manifest.name}
      </p>
      <div className="grid">
        {items.map((preview) => (
          <TitleCard
            key={preview.id}
            meta={preview}
            onOpen={() => open({ page: "detail", addon, preview })}
          />
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {status === "loading" && <p className="muted">{t("Cargando…")}</p>}
      {status === "more" && (
        <button type="button" className="secondary glass" onClick={loadMore}>
          {error ? t("Reintentar") : t("Cargar más")}
        </button>
      )}
    </>
  );
}
