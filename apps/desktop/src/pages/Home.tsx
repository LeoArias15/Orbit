import { useCalm } from "../lib/calm";
import { type Addon, type Catalog, type MetaPreview, browsableCatalogs } from "@orbit/addons";
import {
  type Entry,
  type Library,
  type Title,
  entryOf,
  setDismissed,
  setSaved,
  startedEntries,
} from "@orbit/library";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { Open } from "../App";
import { Carousel } from "../components/Carousel";
import { Icon } from "../components/Icon";
import { Orbit } from "../components/Orbit";
import { PlatformRow } from "../components/PlatformRow";
import { useKeptFocus } from "../components/RemoteControls";
import { Poster, TitleCard } from "../components/Poster";
import { Ring } from "../components/Ring";
import { type Art, Backdrop, Glass, useAnnouncedArt } from "../components/Scene";
import { addonClient } from "../lib/backend";
import { ON_TV } from "../lib/device";
import { clock, remaining, savedEpisode, summary, typeName } from "../lib/format";
import { t } from "../lib/i18n";
import { artOf, savedTitleView, toTitle } from "../lib/titles";
import { useAsync } from "../lib/useAsync";
import { titleKey, useAvailability } from "../lib/useAvailability";
import { translatedDescription, useDescription } from "../lib/useDescription";
import type { LibraryStore } from "../lib/useLibrary";

/** Títulos por fila. El resto está en «Ver todo». */
const ROW_SIZE = 20;
const FEATURED_SIZE = 5;
/** Destacados que se toman de lo que quedó a medias. */
const FEATURED_STARTED = 2;
/** Tiempo que dura cada destacado: da para leer su descripción. */
const FEATURED_SECONDS = 8;

/** En la tele, lo que espera desde la última tecla pulsada en el banner. */
const REST = 4000;

/** Tiempo para arrepentirse de quitar un título. */
const UNDO_TIME = 8000;

interface HomeProps {
  addons: Addon[];
  library: Library;
  change: LibraryStore["change"];
  open: Open;
  goToAddons: () => void;
}

interface Row {
  addon: Addon;
  catalog: Catalog;
}

const rowKey = ({ addon, catalog }: Row) =>
  `${addon.manifestUrl} ${catalog.type} ${catalog.id}`;

export function Home(props: HomeProps) {
  const { addons, library, open } = props;
  const started = startedEntries(library);
  /** Lo último que se quitó de «Seguir viendo», mientras se puede deshacer. */
  const [removed, setRemoved] = useState<Title>();
  useEffect(() => {
    if (!removed) return;
    const timer = window.setTimeout(() => setRemoved(undefined), UNDO_TIME);
    return () => window.clearTimeout(timer);
  }, [removed]);
  const dismiss = (title: Title, dismissed: boolean) => {
    props.change((current) => setDismissed(current, title, dismissed, new Date()));
    setRemoved(dismissed ? title : undefined);
  };
  const rows: Row[] = addons.flatMap((addon) =>
    browsableCatalogs(addon.manifest).map((catalog) => ({ addon, catalog })),
  );
  if (rows.length === 0 && started.length === 0) {
    return (
      <div className="empty">
        <h1>{t("Aún no hay nada que ver")}</h1>
        <p className="muted">
          {addons.length === 0
            ? t("Orbit muestra lo que traen tus Add-ons. Instala el primero con su enlace.")
            : t("Tus Add-ons activos no traen catálogo. Instala o activa uno que sí lo tenga.")}
        </p>
        <button type="button" className="primary" onClick={props.goToAddons}>
          {t("Ir a Add-ons")}
        </button>
      </div>
    );
  }
  return (
    <>
      <button
        type="button"
        className="secondary glass tonight"
        onClick={() => open({ page: "tonight" })}
      >
        <Icon name="tonight" size={20} />
        {t("¿Qué veo hoy?")}
      </button>
      <Featured started={started} row={rows[0]} {...props} />
      <PlatformRow open={open} />
      {started.length > 0 && (
        <Carousel title={t("Seguir viendo")}>
          {started.map((entry) => (
            <Started
              key={titleKey(entry.title)}
              entry={entry}
              addons={addons}
              open={open}
              dismiss={() => dismiss(entry.title, true)}
            />
          ))}
        </Carousel>
      )}
      {rows.map((row) => (
        <CatalogRow key={rowKey(row)} {...row} open={open} />
      ))}
      {removed && (
        <p className="toast" role="status">
          <span>{t("«{name}» ya no está en «Seguir viendo».", { name: removed.name })}</span>
          <button type="button" className="link" onClick={() => dismiss(removed, false)}>
            {t("Deshacer")}
          </button>
        </p>
      )}
    </>
  );
}

interface Slide {
  preview: MetaPreview;
  addon: Addon | undefined;
  entry?: Entry;
}

/** Lo que quedó a medias y lo primero del primer catálogo, uno a la vez. */
function Featured(props: HomeProps & { started: Entry[]; row: Row | undefined }) {
  const { addons, library, change, open, started, row } = props;
  const [chosen, setChosen] = useState<string>();
  /** Alguien lo está usando: que no cambie bajo su mano. */
  const [held, setHeld] = useState(false);
  const [calm] = useCalm();
  const section = useRef<HTMLElement>(null);
  const { known, check } = useAvailability(addons);
  const page = useAsync(
    async () => (row ? (await addonClient.catalog(row.addon, row.catalog)).items : []),
    [row && rowKey(row)],
  );

  const slides: Slide[] = started.slice(0, FEATURED_STARTED).map((entry) => {
    const { preview, addon } = savedTitleView(entry.title, addons);
    return { preview, addon, entry };
  });
  const keys = new Set(slides.map(({ preview }) => titleKey(preview)));
  for (const preview of page.status === "done" ? page.value : []) {
    if (slides.length >= FEATURED_SIZE) break;
    if (!keys.has(titleKey(preview))) slides.push({ preview, addon: row?.addon });
  }
  const slide = slides.find(({ preview }) => titleKey(preview) === chosen) ?? slides[0];
  const art: Art = slide ? artOf(slide.preview) : {};
  useAnnouncedArt(art);
  const next = slides[(slides.indexOf(slide!) + 1) % slides.length];
  const nextKey = next && titleKey(next.preview);
  // El siguiente se prepara antes, para que su imagen y su botón ya estén.
  useEffect(() => {
    for (const it of [slide, next]) {
      if (it?.addon && !it.entry) check(it.addon, it.preview);
    }
    if (next) void translatedDescription(next.preview);
    const image = next && artOf(next.preview).wide;
    if (image) new Image().src = image;
  }, [slide && titleKey(slide.preview), nextKey]);
  const description = useDescription(slide?.preview);
  const visible = useVisible(section, slide !== undefined);
  const first = slide && known.get(titleKey(slide.preview));
  const keepFocus = useKeptFocus(ON_TV, [slide && titleKey(slide.preview), first]);
  // Con el control siempre hay algo enfocado: solo espera tras pulsar una tecla.
  const resting = useRef(0);
  useEffect(() => () => window.clearTimeout(resting.current), []);
  const hold = () => {
    if (!ON_TV) return;
    setHeld(true);
    window.clearTimeout(resting.current);
    resting.current = window.setTimeout(() => {
      // En las miniaturas se está eligiendo: ahí no cambia solo.
      if (document.activeElement?.closest(".picker")) hold();
      else setHeld(false);
    }, REST);
  };
  if (!slide) return <div className="featured" data-scene />;

  const { preview, addon, entry } = slide;
  const viewing = entry?.viewings[0];
  const ready = viewing !== undefined || known.get(titleKey(preview)) === "ready";
  const view = { page: "detail" as const, addon, preview };
  const saved = entryOf(library, preview)?.savedAt !== undefined;
  return (
    <section
      ref={section}
      className="featured"
      aria-label={t("Destacados")}
      data-scene
      // Solo cuenta señalar el texto o los botones: el ratón suele descansar en la imagen.
      onPointerOver={({ target }) => setHeld(isControl(target))}
      onPointerLeave={() => setHeld(false)}
      onFocus={({ target }) => {
        if (!ON_TV) return setHeld(target.matches(":focus-visible"));
        keepFocus(target);
      }}
      onBlur={({ relatedTarget }) => {
        if (!ON_TV) return setHeld(false);
        if (relatedTarget) keepFocus(relatedTarget);
      }}
      onKeyUp={hold}
    >
      <Backdrop art={art} />
      <div className="featured-text" key={titleKey(preview)}>
        <h1>{preview.name}</h1>
        <p className="facts">{savedEpisode(viewing?.episode) ?? summary(preview)}</p>
        {description.text && (
          <p className="featured-description" data-waiting={description.waiting || undefined}>
            {description.text}
          </p>
        )}
        <div className="actions">
          {ready && (
            <button
              type="button"
              className="primary"
              onClick={() => open({ ...view, autoplay: true })}
            >
              <Icon name="play" size={20} />
              {viewing
                ? t("Continuar en {time}", { time: clock(viewing.position) })
                : t("Ver ahora")}
            </button>
          )}
          <button
            type="button"
            className={ready ? "secondary glass" : "primary"}
            onClick={() => open(view)}
          >
            {t("Ver ficha")}
          </button>
          <button
            type="button"
            className="round large glass"
            aria-pressed={saved}
            aria-label={saved ? t("Quitar de «Por ver»") : t("Agregar a «Por ver»")}
            onClick={() =>
              change((current) => setSaved(current, toTitle(preview, addon), !saved, new Date()))
            }
          >
            <Icon name={saved ? "check" : "plus"} size={22} />
          </button>
        </div>
      </div>
      {slides.length > 1 && (
        <Glass art={art} className="picker">
          {slides.map((it) => {
            const { poster, wide } = artOf(it.preview);
            return (
              <button
                key={titleKey(it.preview)}
                type="button"
                aria-label={it.preview.name}
                aria-pressed={it === slide}
                onFocus={() => ON_TV && setChosen(titleKey(it.preview))}
                onClick={() =>
                  ON_TV && it === slide ? open(view) : setChosen(titleKey(it.preview))
                }
              >
                <Poster meta={{ name: it.preview.name, poster: poster ?? wide }} />
                {it === slide && (
                  <Orbit
                    width={66}
                    height={94}
                    radius={17}
                    seconds={FEATURED_SECONDS}
                    paused={calm || held || !visible}
                    onLap={() => setChosen(nextKey)}
                  />
                )}
              </button>
            );
          })}
        </Glass>
      )}
    </section>
  );
}

const isControl = (target: EventTarget) =>
  target instanceof Element && target.closest(".featured-text, .picker") !== null;

/** Si `section` está a la vista, y la ventana también. */
function useVisible(section: RefObject<HTMLElement | null>, present: boolean): boolean {
  const [inView, setInView] = useState(false);
  const [shown, setShown] = useState(!document.hidden);
  useEffect(() => {
    const update = () => setShown(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (!section.current) return;
    const observer = new IntersectionObserver(
      (entries) => setInView(entries.at(-1)!.isIntersecting),
      { threshold: 0.5 },
    );
    observer.observe(section.current);
    return () => observer.disconnect();
  }, [present]);
  return inView && shown;
}

function Started(props: {
  entry: Entry;
  addons: Addon[];
  open: Open;
  dismiss: () => void;
}) {
  const { entry, addons, open, dismiss } = props;
  const { title } = entry;
  const viewing = entry.viewings[0]!;
  return (
    <div className="started">
      <button
        type="button"
        className="card"
        onClick={() => open({ ...savedTitleView(title, addons), autoplay: true })}
      >
        <Poster
          meta={{
            name: title.name,
            poster: title.background ?? title.poster,
            posterShape: "landscape",
          }}
        />
        <span className="started-text">
          <Ring progress={viewing.position / viewing.duration} size={38} line={3.5} />
          <span>
            <strong className="one-line">{title.name}</strong>
            <span className="small one-line">
              {[savedEpisode(viewing.episode), remaining(viewing)].filter(Boolean).join(" · ")}
            </span>
          </span>
        </span>
      </button>
      <button
        type="button"
        className="started-remove"
        aria-label={t("Quitar {name} de «Seguir viendo»", { name: title.name })}
        title={t("Quitar de «Seguir viendo»")}
        onClick={dismiss}
      >
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}

function CatalogRow({ addon, catalog, open }: Row & { open: Open }) {
  const page = useAsync(() => addonClient.catalog(addon, catalog), [addon, catalog]);
  const name = catalog.name ?? typeName(catalog.type);
  const detail = `${typeName(catalog.type)} · ${addon.manifest.name}`;
  if (page.status !== "done") {
    return (
      <section className="carousel waiting">
        <header>
          <h2>{name}</h2>
          <span className="muted">{detail}</span>
        </header>
        {page.status === "loading" ? (
          <p className="muted">{t("Cargando…")}</p>
        ) : (
          <p className="error">{page.message}</p>
        )}
      </section>
    );
  }
  const { items, hasMore } = page.value;
  if (items.length === 0) return null;
  const more = hasMore || items.length > ROW_SIZE;
  const openAll = () => open({ page: "catalog", addon, catalog });
  return (
    <Carousel
      title={name}
      detail={detail}
      action={
        more && !ON_TV && (
          <button
            type="button"
            className="link"
            onClick={openAll}
          >
            {t("Ver todo")}
          </button>
        )
      }
    >
      {items.slice(0, ROW_SIZE).map((preview) => (
        <TitleCard
          key={preview.id}
          meta={preview}
          onOpen={() => open({ page: "detail", addon, preview })}
        />
      ))}
      {/* Con el control se llega al final de la fila, no a su encabezado. */}
      {more && ON_TV && <TitleCard key="more" meta={{ name: t("Ver todo") }} onOpen={openAll} />}
    </Carousel>
  );
}
