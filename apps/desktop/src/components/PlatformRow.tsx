import { Popover } from "@base-ui/react/popover";
import type { Platform } from "@orbit/platforms";
import type { CSSProperties } from "react";
import type { Open } from "../App";
import { platforms, platformsReady } from "../lib/backend";
import { useAsync } from "../lib/useAsync";
import { useHiddenPlatforms } from "../lib/useHiddenPlatforms";
import { Carousel } from "./Carousel";
import { EndlessOrbit } from "./Orbit";

/** Portadas que asoman detrás de cada tarjeta. */
const COVERS = 3;

/** Fila de Inicio con una tarjeta por plataforma. Sin clave de TMDB no aparece. */
export function PlatformRow({ open }: { open: Open }) {
  const { hidden, setShown } = useHiddenPlatforms();
  const found = useAsync(async () => ((await platformsReady()) ? platforms.list() : []), []);
  if (found.status === "failed") {
    return (
      <section className="carousel">
        <header>
          <h2>Plataformas</h2>
        </header>
        <p className="muted">{found.message}</p>
      </section>
    );
  }
  if (found.status === "loading" || found.value.length === 0) return null;
  const all = found.value;
  const shown = all.filter(({ id }) => !hidden.includes(id));
  return (
    <Carousel
      title="Plataformas"
      className="platforms"
      action={<Chooser all={all} hidden={hidden} setShown={setShown} />}
    >
      {shown.map((platform) => (
        <PlatformCard key={platform.id} platform={platform} open={open} />
      ))}
    </Carousel>
  );
}

function PlatformCard({ platform, open }: { platform: Platform; open: Open }) {
  const popular = useAsync(
    () => platforms.titles(platform, platform.providers.movie ? "movie" : "series", "popular"),
    [platform],
  );
  const covers = (popular.status === "done" ? popular.value : [])
    .filter(({ poster }) => poster)
    .slice(0, COVERS);
  return (
    <button
      type="button"
      className="platform"
      style={{ "--color": platform.color } as CSSProperties}
      onClick={({ currentTarget }) =>
        open({
          page: "platform",
          platform,
          from: currentTarget.querySelector(".platform-face")!.getBoundingClientRect(),
        })
      }
    >
      <span className="platform-covers" aria-hidden="true">
        {covers.map(({ id, poster }) => (
          <img key={id} src={poster} alt="" />
        ))}
      </span>
      <span className="platform-face">
        <span className="platform-name">{platform.name}</span>
      </span>
      <EndlessOrbit width={196} height={104} radius={24} />
    </button>
  );
}

function Chooser(props: {
  all: Platform[];
  hidden: string[];
  setShown: (id: string, shown: boolean) => void;
}) {
  const { all, hidden, setShown } = props;
  return (
    <Popover.Root>
      <Popover.Trigger className="link">Elegir</Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="floating" sideOffset={8} align="end">
          <Popover.Popup className="popup" aria-label="Plataformas en Inicio">
            {all.map(({ id, name }) => (
              <label key={id} className="popup-item">
                <input
                  type="checkbox"
                  checked={!hidden.includes(id)}
                  onChange={({ target }) => setShown(id, target.checked)}
                />
                {name}
              </label>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
