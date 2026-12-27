import type { Addon, MetaPreview } from "@orbit/addons";
import type { Order, Platform, TitleType } from "@orbit/platforms";
import { type CSSProperties, useEffect, useState } from "react";
import type { Open } from "../App";
import { AvailabilityNote } from "../components/AvailabilityNote";
import { BackButton } from "../components/BackButton";
import { Carousel } from "../components/Carousel";
import { OnlyReady } from "../components/OnlyReady";
import { TitleCard } from "../components/Poster";
import { Segments } from "../components/Segments";
import { TmdbCredit } from "../components/TmdbCredit";
import { platforms } from "../lib/backend";
import { type Label, t } from "../lib/i18n";
import { useAsync } from "../lib/useAsync";
import { titleKey, useAvailability } from "../lib/useAvailability";

const types: { value: TitleType; name: Label }[] = [
  { value: "movie", name: "Películas" },
  { value: "series", name: "Series" },
];

export function PlatformPage(props: {
  platform: Platform;
  from: DOMRect;
  addons: Addon[];
  open: Open;
  back: () => void;
}) {
  const { platform, from, addons, open } = props;
  const offered = types
    .filter(({ value }) => platform.providers[value])
    .map(({ value, name }) => ({ value, name: t(name) }));
  const [type, setType] = useState(offered[0]!.value);
  const [onlyReady, setOnlyReady] = useState(false);
  const wash = {
    "--color": platform.color,
    "--from": `translate(${from.x}px, ${from.y}px) scale(${from.width / window.innerWidth}, ${from.height / window.innerHeight})`,
  } as CSSProperties;
  const row = { platform, type, addons, onlyReady, open };
  return (
    <div className="platform-page">
      <div className="platform-wash" style={wash} aria-hidden="true" />
      <BackButton onClick={props.back} />
      <h1>{platform.name}</h1>
      <div className="search-tools">
        {offered.length > 1 && (
          <Segments label={t("Tipo")} value={type} options={offered} onChange={setType} />
        )}
        <OnlyReady value={onlyReady} onChange={setOnlyReady} />
      </div>
      <Row key={`popular ${type}`} title={t("Populares")} order="popular" {...row} />
      <Row key={`recent ${type}`} title={t("Estrenos recientes")} order="recent" {...row} />
      <TmdbCredit country={platform.country} />
    </div>
  );
}

function Row(props: {
  title: string;
  order: Order;
  platform: Platform;
  type: TitleType;
  addons: Addon[];
  onlyReady: boolean;
  open: Open;
}) {
  const { title, order, platform, type, addons, onlyReady, open } = props;
  const found = useAsync(() => platforms.titles(platform, type, order), []);
  const { known, check } = useAvailability(addons);
  /** Con el identificador que entienden los Add-ons, cuando ya se conoce. */
  const [identified, setIdentified] = useState(new Map<string, MetaPreview>());

  const identify = async (preview: MetaPreview) => {
    // Si TMDB no contesta, el nombre y el año bastan para buscarlo.
    const full = await platforms.identify(preview).catch(() => preview);
    setIdentified((current) => new Map(current).set(preview.id, full));
    return full;
  };
  const stateOf = (preview: MetaPreview) => {
    const full = identified.get(preview.id);
    return full && known.get(titleKey(full));
  };

  const checkOne = (preview: MetaPreview) =>
    void identify(preview).then((full) => check(undefined, full));
  // Para dejar solo lo que se puede ver hay que comprobar también lo que no está a la vista.
  useEffect(() => {
    if (onlyReady && found.status === "done") found.value.forEach(checkOne);
  }, [onlyReady, found.status]);

  if (found.status === "loading") return <p className="muted platform-wait">{t("Cargando…")}</p>;
  if (found.status === "failed") return <p className="error">{found.message}</p>;
  const items = onlyReady
    ? found.value.filter((it) => stateOf(it) === "ready")
    : found.value;
  const pending = onlyReady && found.value.some((it) => stateOf(it) === undefined);
  return (
    <Carousel title={title}>
      {items.map((preview) => (
        <TitleCard
          key={preview.id}
          meta={preview}
          note={<AvailabilityNote preview={preview} state={stateOf(preview)} />}
          onSeen={() => checkOne(preview)}
          onOpen={() =>
            void identify(preview).then((full) =>
              open({ page: "detail", addon: undefined, preview: full }),
            )
          }
        />
      ))}
      {pending ? (
        <p className="muted platform-none" role="status">
          {t("Comprobando qué puedes ver…")}
        </p>
      ) : (
        items.length === 0 && (
          <p className="muted platform-none">
            {onlyReady
              ? t(
                  "Tus Add-ons no traen nada de esto. Apaga el filtro y abre un título para ir a su plataforma.",
                )
              : t("TMDB no tiene títulos aquí.")}
          </p>
        )
      )}
    </Carousel>
  );
}
