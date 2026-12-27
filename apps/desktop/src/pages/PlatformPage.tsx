import type { Addon, MetaPreview } from "@orbit/addons";
import type { Order, Platform, TitleType } from "@orbit/platforms";
import { type CSSProperties, useState } from "react";
import type { Open } from "../App";
import { AvailabilityNote } from "../components/AvailabilityNote";
import { BackButton } from "../components/BackButton";
import { Carousel } from "../components/Carousel";
import { TitleCard } from "../components/Poster";
import { Segments } from "../components/Segments";
import { TmdbCredit } from "../components/TmdbCredit";
import { platforms } from "../lib/backend";
import { useAsync } from "../lib/useAsync";
import { titleKey, useAvailability } from "../lib/useAvailability";

const types: { value: TitleType; name: string }[] = [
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
  const offered = types.filter(({ value }) => platform.providers[value]);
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
          <Segments label="Tipo" value={type} options={offered} onChange={setType} />
        )}
        <label className="only-ready">
          <input
            type="checkbox"
            checked={onlyReady}
            onChange={(event) => setOnlyReady(event.target.checked)}
          />
          Solo lo que puedo ver
        </label>
      </div>
      <Row key={`popular ${type}`} title="Populares" order="popular" {...row} />
      <Row key={`recent ${type}`} title="Estrenos recientes" order="recent" {...row} />
      <TmdbCredit />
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

  if (found.status === "loading") return <p className="muted platform-wait">Cargando…</p>;
  if (found.status === "failed") return <p className="error">{found.message}</p>;
  const items = onlyReady
    ? found.value.filter((it) => [undefined, "ready"].includes(stateOf(it)))
    : found.value;
  return (
    <Carousel title={title}>
      {items.length === 0 && (
        <p className="muted platform-none">
          {onlyReady ? "Nada de esto se puede ver con tus Add-ons." : "TMDB no tiene títulos aquí."}
        </p>
      )}
      {items.map((preview) => (
        <TitleCard
          key={preview.id}
          meta={preview}
          note={<AvailabilityNote preview={preview} state={stateOf(preview)} />}
          onSeen={() => void identify(preview).then((full) => check(undefined, full))}
          onOpen={() =>
            void identify(preview).then((full) =>
              open({ page: "detail", addon: undefined, preview: full }),
            )
          }
        />
      ))}
    </Carousel>
  );
}
