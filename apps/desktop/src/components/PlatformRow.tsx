import { Popover } from "@base-ui/react/popover";
import { type Platform, cardImage } from "@orbit/platforms";
import { type CSSProperties, type ReactNode, useState } from "react";
import type { Open } from "../App";
import { platforms, platformsReady } from "../lib/backend";
import { countryName } from "../lib/format";
import { t } from "../lib/i18n";
import { useAsync } from "../lib/useAsync";
import { suggestedCountry, useCountry } from "../lib/useCountry";
import { useHiddenPlatforms } from "../lib/useHiddenPlatforms";
import { Carousel } from "./Carousel";
import { CountryChoice } from "./CountryChoice";
import { EndlessOrbit } from "./Orbit";

/** Imágenes de títulos populares que pasan por cada tarjeta al señalarla. */
const IMAGES = 3;
/** Medidas de la tarjeta, las mismas que en styles.css. */
const CARD = { width: 236, height: 132, radius: 24 };

/** Fila de Inicio con una tarjeta por plataforma. Sin clave de TMDB no aparece. */
export function PlatformRow({ open }: { open: Open }) {
  const { hidden, setShown } = useHiddenPlatforms();
  const [country, chooseCountry] = useCountry();
  const countries = useAsync(
    async () => ((await platformsReady()) ? await platforms.countries() : []),
    [],
  );
  const found = useAsync(async () => (country ? platforms.list(country) : []), [country]);
  const failure = [countries, found].find((it) => it.status === "failed");
  if (failure) return <Message>{failure.message}</Message>;
  if (countries.status !== "done" || countries.value.length === 0) return null;
  if (country === undefined) return null;
  if (country === null) {
    return <CountryQuestion countries={countries.value} choose={chooseCountry} />;
  }
  const countryChoice = (
    <CountryChoice countries={countries.value} value={country} onChange={chooseCountry} />
  );
  if (found.status !== "done") return <Message action={countryChoice}>{t("Cargando…")}</Message>;
  if (found.value.length === 0) {
    return (
      <Message action={countryChoice}>
        {t("TMDB no tiene plataformas conocidas en {country}.", {
          country: countryName(country),
        })}
      </Message>
    );
  }
  const all = found.value;
  const shown = all.filter(({ id }) => !hidden.includes(id));
  return (
    <Carousel
      title={t("Plataformas")}
      className="platforms"
      action={
        <>
          {countryChoice}
          <PlatformChooser all={all} hidden={hidden} setShown={setShown} />
        </>
      }
    >
      {shown.map((platform) => (
        <PlatformCard key={platform.id} platform={platform} open={open} />
      ))}
    </Carousel>
  );
}

/** La fila mientras no tiene tarjetas. */
function Message({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <section className="carousel waiting">
      <header>
        <h2>{t("Plataformas")}</h2>
        <span className="spacer" />
        {action}
      </header>
      <p className="muted">{children}</p>
    </section>
  );
}

/** Cada país tiene su catálogo: se pregunta una vez, y se cambia en la misma fila. */
function CountryQuestion(props: { countries: string[]; choose: (country: string) => void }) {
  const { countries, choose } = props;
  const [country, setCountry] = useState(() => suggestedCountry(countries) ?? countries[0]!);
  return (
    <section className="carousel waiting">
      <header>
        <h2>{t("¿En qué país estás?")}</h2>
      </header>
      <p>{t("Netflix, Disney+ y las demás tienen títulos distintos en cada país.")}</p>
      <div className="country-question">
        <CountryChoice countries={countries} value={country} onChange={setCountry} />
        <button type="button" className="primary" onClick={() => choose(country)}>
          {t("Ver plataformas de {country}", { country: countryName(country) })}
        </button>
      </div>
    </section>
  );
}

function PlatformCard({ platform, open }: { platform: Platform; open: Open }) {
  const popular = useAsync(
    () => platforms.titles(platform, platform.providers.movie ? "movie" : "series", "popular"),
    [platform],
  );
  const images = (popular.status === "done" ? popular.value : [])
    .flatMap(({ background }) => background ?? [])
    .slice(0, IMAGES);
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
      <span className="platform-face">
        {images.map((image) => (
          <img
            key={image}
            className="platform-image"
            src={cardImage(image)}
            srcSet={`${cardImage(image)} 1x, ${cardImage(image, true)} 2x`}
            alt=""
          />
        ))}
        <span className="platform-label">
          {platform.logo && <img src={platform.logo} alt="" />}
          <span className="platform-name">{platform.name}</span>
        </span>
      </span>
      <EndlessOrbit {...CARD} />
    </button>
  );
}

export function PlatformChooser(props: {
  all: Platform[];
  hidden: string[];
  setShown: (id: string, shown: boolean) => void;
  className?: string;
}) {
  const { all, hidden, setShown, className = "link" } = props;
  return (
    <Popover.Root>
      <Popover.Trigger className={className}>{t("Elegir")}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="floating" sideOffset={8} align="end">
          <Popover.Popup className="popup" aria-label={t("Plataformas en Inicio")}>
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
