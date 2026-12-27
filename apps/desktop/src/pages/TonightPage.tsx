import { type Addon, type MetaPreview, browsableCatalogs } from "@orbit/addons";
import {
  type Library,
  type Mood,
  type Reason,
  type Suggestion,
  type Wish,
  moodGenres,
  savedEntries,
  startedEntries,
  suggest,
} from "@orbit/library";
import { useRef, useState } from "react";
import type { Open } from "../App";
import { AvailabilityNote } from "../components/AvailabilityNote";
import { BackButton } from "../components/BackButton";
import { EndlessOrbit } from "../components/Orbit";
import { Poster } from "../components/Poster";
import { Ambient, type Art } from "../components/Scene";
import { Segments } from "../components/Segments";
import { TmdbCredit } from "../components/TmdbCredit";
import { addonClient, platforms, platformsReady } from "../lib/backend";
import { ON_TV } from "../lib/device";
import { summary } from "../lib/format";
import { type Label, localeTag, t } from "../lib/i18n";
import { type Availability, availability } from "../lib/sources";
import { savedTitleView, toTitle } from "../lib/titles";
import { useAsync } from "../lib/useAsync";
import { titleKey } from "../lib/useAvailability";

const SHOWN = 3;
/** De los mejores se mira cuáles se pueden ver, para ponerlos antes. */
const CHECKED = 9;
const CHECK_TIME = 6000;
/** Catálogos que se consultan, para no esperar a todos. */
const CATALOGS = 8;

const moods: { value: Mood; name: Label }[] = [
  { value: "any", name: "Sorpréndeme" },
  { value: "laugh", name: "Reír" },
  { value: "thrill", name: "Emoción" },
  { value: "think", name: "Pensar" },
  { value: "scare", name: "Asustarme" },
  { value: "love", name: "Romance" },
  { value: "relax", name: "Relajarme" },
];
const times: { value: string; name: Label }[] = [
  { value: "60", name: "Menos de 1 hora" },
  { value: "120", name: "Hasta 2 horas" },
  { value: "", name: "Sin prisa" },
];

interface Found extends Suggestion<MetaPreview> {
  addon: Addon | undefined;
  state: Availability;
}

const isPlan = ({ type }: { type: string }) => type === "movie" || type === "series";

async function findPlans(addons: Addon[], library: Library, wish: Wish) {
  const origin = new Map<string, Addon>();
  const mine = [...startedEntries(library), ...savedEntries(library)].map(({ title }) => {
    const { addon, preview } = savedTitleView(title, addons);
    if (addon) origin.set(titleKey(preview), addon);
    return preview;
  });
  const catalogs = addons
    .flatMap((addon) => browsableCatalogs(addon.manifest).map((catalog) => ({ addon, catalog })))
    .filter(({ catalog }) => isPlan(catalog))
    .slice(0, CATALOGS)
    .map(async ({ addon, catalog }) => {
      const { items } = await addonClient.catalog(addon, catalog);
      for (const item of items) {
        if (!origin.has(titleKey(item))) origin.set(titleKey(item), addon);
      }
      return items;
    });
  const tmdb = (await platformsReady().catch(() => false))
    ? (["movie", "series"] as const).map((type) =>
        platforms.best(type, moodGenres[wish.mood], wish.minutes),
      )
    : [];
  const answers = await Promise.allSettled([...catalogs, ...tmdb]);
  const all = answers.flatMap((it) => (it.status === "fulfilled" ? it.value : []));

  const best = suggest([...mine, ...all].filter(isPlan), library, wish).slice(0, CHECKED * 2);
  // Con el identificador común se reconoce lo que ya se vio y lo que viene repetido.
  const identified = await Promise.all(
    best.map(({ title }) => platforms.identify(title).catch(() => title)),
  );
  const plans = suggest(identified, library, wish);
  const states = await Promise.all(
    plans.slice(0, CHECKED).map(({ title }) =>
      Promise.race([
        availability(origin.get(titleKey(title)), addons, title),
        new Promise<Availability>((resolve) => setTimeout(resolve, CHECK_TIME, "unknown")),
      ]).catch((): Availability => "unknown"),
    ),
  );
  const found = plans.map(
    (plan, index): Found => ({
      ...plan,
      addon: origin.get(titleKey(plan.title)),
      state: states[index] ?? "unknown",
    }),
  );
  return {
    plans: found.toSorted((a, b) => Number(b.state === "ready") - Number(a.state === "ready")),
    tmdb: tmdb.length > 0,
  };
}

const named = <T extends string>(options: { value: T; name: Label }[]) =>
  options.map(({ value, name }) => ({ value, name: t(name) }));

/** Por qué se propone un título. */
function reasonText(reason: Reason): string {
  switch (reason.kind) {
    case "started":
      return t("Ya la empezaste");
    case "saved":
      return t("Está en tu «Por ver»");
    case "genre":
      return t("Te suele gustar: {genre}", { genre: t(reason.genre).toLowerCase() });
    case "public":
      return t("El público le da {rating}", {
        rating: reason.rating.toLocaleString(localeTag(), { maximumFractionDigits: 1 }),
      });
    case "fits":
      return t("Va con lo que pediste");
  }
}

/** Tres propuestas según el tiempo que hay, el humor y los gustos de la persona. */
export function TonightPage(props: {
  addons: Addon[];
  library: Library;
  art: Art;
  open: Open;
  back: () => void;
}) {
  const { addons, library, art, open } = props;
  const [mood, setMood] = useState<Mood>("any");
  const [time, setTime] = useState("120");
  const [round, setRound] = useState(0);
  // Calificar algo mientras tanto no debe cambiar lo que está en pantalla.
  const latest = useRef(library);
  latest.current = library;
  const found = useAsync(() => {
    setRound(0);
    return findPlans(addons, latest.current, { mood, minutes: Number(time) || undefined });
  }, [addons, mood, time]);

  const plans = found.status === "done" ? found.value.plans : [];
  const start = plans.length > 0 ? (round * SHOWN) % plans.length : 0;
  const shown = plans.slice(start, start + SHOWN);
  return (
    <>
      <Ambient art={art} />
      <BackButton onClick={props.back} />
      <h1>{t("¿Qué veo hoy?")}</h1>
      <div className="wish">
        <span>{t("Tengo")}</span>
        <Segments label={t("Tiempo")} value={time} options={named(times)} onChange={setTime} />
        <span>{t("Quiero")}</span>
        <Segments label={t("Humor")} value={mood} options={named(moods)} onChange={setMood} />
      </div>
      {found.status === "loading" && (
        <div className="plans" role="status" aria-label={t("Buscando")}>
          {Array.from({ length: SHOWN }, (_, index) => (
            <span key={index} className="plan waiting">
              <EndlessOrbit width={410} height={232} radius={26} />
            </span>
          ))}
        </div>
      )}
      {found.status === "failed" && <p className="error block">{found.message}</p>}
      {found.status === "done" && plans.length === 0 && (
        <p className="muted block">
          {t("No hay nada así en tus Add-ons. Prueba con más tiempo o con otro humor.")}
        </p>
      )}
      <div className="plans" key={`${mood} ${time} ${round}`}>
        {shown.map(({ title, reason, addon, state }) => (
          <button
            key={titleKey(title)}
            type="button"
            className="plan"
            onClick={() => open({ page: "detail", addon, preview: title })}
          >
            <Poster
              meta={{
                ...toTitle(title, addon),
                poster: title.background ?? title.poster,
                posterShape: "landscape",
              }}
            />
            <span className="plan-reason">{reasonText(reason)}</span>
            <strong className="one-line">{title.name}</strong>
            <span className="muted small one-line">{summary(title)}</span>
            <span className="small plan-state">
              <AvailabilityNote preview={{ ...title, releaseInfo: undefined }} state={state} />
            </span>
          </button>
        ))}
      </div>
      {plans.length > SHOWN && (
        <button
          type="button"
          className="secondary glass plan-more"
          onClick={() => setRound(start + SHOWN >= plans.length ? 0 : round + 1)}
        >
          {t("Otras tres")}
        </button>
      )}
      {found.status === "done" && (
        <p className="muted small block">
          {t(
            ON_TV
              ? "Orbit elige aquí, en tu tele, con tus calificaciones y tu historial."
              : "Orbit elige aquí, en tu computadora, con tus calificaciones y tu historial.",
          )}
        </p>
      )}
      {found.status === "done" && found.value.tmdb && <TmdbCredit />}
    </>
  );
}
