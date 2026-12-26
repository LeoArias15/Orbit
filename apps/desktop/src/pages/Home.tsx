import { type Addon, type Catalog, type MetaPreview, browsableCatalogs } from "@orbit/addons";
import { type Entry, type Library, entryOf, setSaved, startedEntries } from "@orbit/library";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { Open } from "../App";
import { Carousel } from "../components/Carousel";
import { Icon } from "../components/Icon";
import { Poster, TitleCard } from "../components/Poster";
import { Ring } from "../components/Ring";
import { type Art, Backdrop, Glass, useAnnouncedArt } from "../components/Scene";
import { addonClient } from "../lib/backend";
import { clock, remaining, summary, typeName } from "../lib/format";
import { artOf, savedTitleView, toTitle } from "../lib/titles";
import { useAsync } from "../lib/useAsync";
import { titleKey, useAvailability } from "../lib/useAvailability";
import type { LibraryStore } from "../lib/useLibrary";

/** Títulos por fila. El resto está en «Ver todo». */
const ROW_SIZE = 20;
const FEATURED_SIZE = 5;
/** Destacados que se toman de lo que quedó a medias. */
const FEATURED_STARTED = 2;
/** Tiempo que dura cada destacado: da para leer su descripción. */
const FEATURED_TIME = 8000;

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
  const rows: Row[] = addons.flatMap((addon) =>
    browsableCatalogs(addon.manifest).map((catalog) => ({ addon, catalog })),
  );
  if (rows.length === 0 && started.length === 0) {
    return (
      <div className="empty">
        <h1>Aún no hay nada que ver</h1>
        <p className="muted">
          {addons.length === 0
            ? "Orbit muestra lo que traen tus Add-ons. Instala el primero con su enlace."
            : "Tus Add-ons activos no traen catálogo. Instala o activa uno que sí lo tenga."}
        </p>
        <button type="button" className="primary" onClick={props.goToAddons}>
          Ir a Add-ons
        </button>
      </div>
    );
  }
  return (
    <>
      <Featured started={started} row={rows[0]} {...props} />
      {started.length > 0 && (
        <Carousel title="Seguir viendo">
          {started.map((entry) => (
            <Started key={titleKey(entry.title)} entry={entry} addons={addons} open={open} />
          ))}
        </Carousel>
      )}
      {rows.map((row) => (
        <CatalogRow key={rowKey(row)} {...row} open={open} />
      ))}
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
    const image = next && artOf(next.preview).wide;
    if (image) new Image().src = image;
  }, [slide && titleKey(slide.preview), nextKey]);
  const turning = !held && slides.length > 1;
  useTurns(section, turning, nextKey, () => setChosen(nextKey));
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
      aria-label="Destacados"
      data-scene
      // Solo cuenta señalar el texto o los botones: el ratón suele descansar en la imagen.
      onPointerOver={({ target }) => setHeld(isControl(target))}
      onPointerLeave={() => setHeld(false)}
      onFocus={({ target }) => setHeld(target.matches(":focus-visible"))}
      onBlur={() => setHeld(false)}
    >
      <Backdrop art={art} />
      <div className="featured-text" key={titleKey(preview)}>
        <h1>{preview.name}</h1>
        <p className="facts">{viewing?.episode ?? summary(preview)}</p>
        {preview.description && <p className="featured-description">{preview.description}</p>}
        <div className="actions">
          {ready && (
            <button
              type="button"
              className="primary"
              onClick={() => open({ ...view, autoplay: true })}
            >
              <Icon name="play" size={20} />
              {viewing ? `Continuar en ${clock(viewing.position)}` : "Ver ahora"}
            </button>
          )}
          <button
            type="button"
            className={ready ? "secondary glass" : "primary"}
            onClick={() => open(view)}
          >
            Ver ficha
          </button>
          <button
            type="button"
            className="round large glass"
            aria-pressed={saved}
            aria-label={saved ? "Quitar de «Por ver»" : "Agregar a «Por ver»"}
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
                onClick={() => setChosen(titleKey(it.preview))}
              >
                <Poster meta={{ name: it.preview.name.charAt(0), poster: poster ?? wide }} />
                {it === slide && <Ring progress={0.125} size={52} line={2.5} />}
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

/** Llama a `turn` cada cierto tiempo, mientras `section` esté a la vista. */
function useTurns(
  section: RefObject<HTMLElement | null>,
  active: boolean,
  /** Al cambiar, el tiempo empieza de nuevo. */
  step: string | undefined,
  turn: () => void,
) {
  const [visible, setVisible] = useState(false);
  const latest = useRef(turn);
  latest.current = turn;
  const present = step !== undefined;
  useEffect(() => {
    if (!section.current) return;
    const observer = new IntersectionObserver(
      (entries) => setVisible(entries.at(-1)!.isIntersecting),
      { threshold: 0.5 },
    );
    observer.observe(section.current);
    return () => observer.disconnect();
  }, [present]);
  useEffect(() => {
    if (!active || !visible) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) latest.current();
    }, FEATURED_TIME);
    return () => window.clearInterval(timer);
  }, [active, visible, step]);
}

function Started({ entry, addons, open }: { entry: Entry; addons: Addon[]; open: Open }) {
  const { title } = entry;
  const viewing = entry.viewings[0]!;
  return (
    <button
      type="button"
      className="card started"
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
            {[viewing.episode, remaining(viewing)].filter(Boolean).join(" · ")}
          </span>
        </span>
      </span>
    </button>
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
          <p className="muted">Cargando…</p>
        ) : (
          <p className="error">{page.message}</p>
        )}
      </section>
    );
  }
  const { items, hasMore } = page.value;
  if (items.length === 0) return null;
  return (
    <Carousel
      title={name}
      detail={detail}
      action={
        (hasMore || items.length > ROW_SIZE) && (
          <button
            type="button"
            className="link"
            onClick={() => open({ page: "catalog", addon, catalog })}
          >
            Ver todo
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
    </Carousel>
  );
}
