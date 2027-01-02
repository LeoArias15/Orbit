import type {
  Addon,
  Catalog,
  MetaPreview,
  PlayableSource,
  TitleIdentity,
  Video,
} from "@orbit/addons";
import { type Title, viewedEntries } from "@orbit/library";
import type { Platform } from "@orbit/platforms";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, Logo } from "./components/Icon";
import { ArtContext, Frost } from "./components/Scene";
import { EpisodeNotice } from "./components/EpisodeNotice";
import { Thumb } from "./components/Thumb";
import { UpdateButton } from "./components/UpdateNotice";
import { followArrowKeys, OPEN_POPUP } from "./lib/arrowKeys";
import { type Label, plural, t, useLocale } from "./lib/i18n";
import { artOf, savedTitleView } from "./lib/titles";
import { useAddons } from "./lib/useAddons";
import { useNotices } from "./lib/notices";
import { useFollowed } from "./lib/useFollowed";
import { useLanguage } from "./lib/useLanguage";
import { useLibrary } from "./lib/useLibrary";
import type { RankedSource } from "./lib/useSources";
import { useRemote } from "./lib/useRemote";
import { useUpdates } from "./lib/useUpdates";
import { Addons } from "./pages/Addons";
import { CalendarPage } from "./pages/CalendarPage";
import { CatalogPage } from "./pages/CatalogPage";
import { Detail } from "./pages/Detail";
import { Home } from "./pages/Home";
import { ImportPage } from "./pages/ImportPage";
import { LibraryPage } from "./pages/LibraryPage";
import { PlatformPage } from "./pages/PlatformPage";
import { Player } from "./pages/Player";
import { Search } from "./pages/Search";
import { Settings } from "./pages/Settings";
import { TonightPage } from "./pages/TonightPage";
import { YearPage } from "./pages/YearPage";

export interface Playback {
  title: Title;
  videoId: string;
  /** Nombre del episodio, en las series. */
  episode: string | undefined;
  /** Segundo desde el que empieza. */
  start: number;
  language: string;
  /** De la mejor a la peor. */
  sources: RankedSource[];
  /** Por la que empieza. */
  selected: RankedSource;
  /** Recuerda la que se elija durante el video. */
  select: (source: RankedSource) => void;
  /** Avisa de una fuente que no se pudo reproducir. */
  reject: (source: PlayableSource) => void;
  /** Lo necesario para seguir con otro episodio. */
  series: Series;
}

export interface Series {
  addon: Addon | undefined;
  title: TitleIdentity;
  /** En el orden de la serie. */
  videos: Video[];
  /** Avisa de que se pasó a otro episodio. */
  follow: (video: Video) => void;
}

export type View =
  | { page: "home" }
  | { page: "search" }
  | { page: "library" }
  | { page: "addons" }
  | { page: "calendar" }
  | { page: "tonight" }
  | { page: "year" }
  | { page: "settings" }
  | { page: "import" }
  | { page: "catalog"; addon: Addon; catalog: Catalog }
  /** `from` es el sitio de la tarjeta que se abrió: la página crece desde ahí. */
  | { page: "platform"; platform: Platform; from: DOMRect }
  | {
      page: "detail";
      /** Add-on del que salió el título, si sigue instalado. */
      addon: Addon | undefined;
      preview: MetaPreview;
      /** Reproducir en cuanto haya una fuente. */
      autoplay?: boolean;
      /** Episodio que se elige al abrir, si no es el que toca. */
      videoId?: string;
    }
  | { page: "player"; playback: Playback };

export type Open = (view: View) => void;

const sections: { page: "home" | "search" | "calendar" | "library" | "addons"; name: Label }[] = [
  { page: "home", name: "Inicio" },
  { page: "search", name: "Buscar" },
  { page: "calendar", name: "Calendario" },
  { page: "library", name: "Biblioteca" },
  { page: "addons", name: "Add-ons" },
];

/** Lo que se puede bajar, en píxeles, con la barra todavía grande. */
const NEAR_TOP = 60;

export function App() {
  useLocale();
  const installed = useAddons();
  const store = useLibrary();
  const updates = useUpdates();
  const [{ notifyEpisodes }] = useNotices();
  const [language, setLanguage] = useLanguage();
  const [stack, setStack] = useState<View[]>([{ page: "home" }]);
  const open: Open = (view) => setStack((views) => [...views, view]);
  const back = () => setStack((views) => (views.length > 1 ? views.slice(0, -1) : views));

  const [images, setImages] = useState<Record<number, string | undefined>>({});
  const announce = useCallback(
    (index: number, image: string | undefined) =>
      setImages((current) => ({ ...current, [index]: image })),
    [],
  );
  useEffect(followArrowKeys, []);
  const goBack = useRemote({
    depth: stack.length,
    page: stack.at(-1)!.page,
    back,
    goHome: () => setStack([{ page: "home" }]),
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Con un menú abierto, Escape solo lo cierra. El reproductor tiene el suyo.
      if (event.key !== "Escape" || document.querySelector(`${OPEN_POPUP}, .player, .up-next`)) return;
      // El navegador de la tele, si no, quita el foco.
      event.preventDefault();
      goBack.current();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  const addons = useMemo(
    () => installed.addons?.filter(({ off }) => !off),
    [installed.addons],
  );
  const { shows, news, markSeen } = useFollowed(addons, store.library);
  const root = stack[0]!.page;
  const playing = stack.at(-1)!.page === "player";
  const { library, change } = store;
  /** Lejos del principio de la página: la barra se encoge para no estorbar. */
  const [scrolled, setScrolled] = useState(false);
  const screen = useRef<HTMLElement>(null);
  useEffect(() => setScrolled((screen.current?.scrollTop ?? 0) > NEAR_TOP), [stack]);
  if (!addons || !library) return null;
  // Las pantallas sin título propio toman el color de lo último que se vio.
  const lastSeen = viewedEntries(library)[0]?.title;
  const art = lastSeen ? artOf(lastSeen) : {};
  const goToAddons = () => setStack([{ page: "addons" }]);

  const render = (view: View) => {
    switch (view.page) {
      case "home":
        return (
          <Home
            addons={addons}
            library={library}
            change={change}
            open={open}
            goToAddons={goToAddons}
          />
        );
      case "search":
        return <Search addons={addons} art={art} open={open} goToAddons={goToAddons} />;
      case "library":
        return (
          <LibraryPage addons={addons} library={library} change={change} art={art} open={open} />
        );
      case "addons":
        return <Addons installed={installed} art={art} />;
      case "settings":
        return (
          <Settings
            language={language}
            setLanguage={setLanguage}
            updates={updates}
            art={art}
            open={open}
            library={library}
            change={change}
          />
        );
      case "import":
        return (
          <ImportPage
            change={change}
            art={art}
            back={back}
            goToLibrary={() => setStack([{ page: "library" }])}
          />
        );
      case "calendar":
        return (
          <CalendarPage
            shows={shows}
            markSeen={markSeen}
            addons={addons}
            library={library}
            change={change}
            art={art}
            open={open}
          />
        );
      case "tonight":
        return (
          <TonightPage addons={addons} library={library} art={art} open={open} back={back} />
        );
      case "year":
        return <YearPage addons={addons} library={library} open={open} back={back} />;
      case "catalog":
        return <CatalogPage {...view} art={art} open={open} back={back} />;
      case "platform":
        return <PlatformPage {...view} addons={addons} open={open} back={back} />;
      case "detail":
        return (
          <Detail
            {...view}
            addons={addons}
            library={library}
            change={change}
            language={language}
            setLanguage={setLanguage}
            open={open}
            back={back}
          />
        );
      case "player":
        return <Player playback={view.playback} addons={addons} change={change} back={back} />;
    }
  };

  return (
    <div className="app" data-scene>
      {!playing && <span className="nav-shadow" data-shown={scrolled || undefined} />}
      {!playing && (
        <nav className="nav glass" aria-label={t("Principal")} data-small={scrolled || undefined}>
          <Frost art={{ wide: images[stack.length - 1] }} />
          <Thumb selected={root} />
          <Logo />
          {sections.map(({ page, name }) => (
            <button
              key={page}
              type="button"
              aria-current={root === page ? "page" : undefined}
              onClick={() => setStack([{ page }])}
            >
              <Icon name={page} size={20} />
              <span className="nav-name">{t(name)}</span>
              {page === "calendar" && news.length > 0 && (
                <span className="badge" aria-label={plural(news.length, "{count} nuevo", "{count} nuevos")}>
                  {news.length}
                </span>
              )}
            </button>
          ))}
          <button
            type="button"
            className="nav-settings"
            aria-label={t("Ajustes")}
            title={t("Ajustes")}
            aria-current={root === "settings" ? "page" : undefined}
            onClick={() => setStack([{ page: "settings" }])}
          >
            <Icon name="settings" size={20} />
          </button>
          <UpdateButton updates={updates} />
        </nav>
      )}
      {/* Las pantallas anteriores siguen montadas: al volver están como se dejaron. */}
      {stack.map((view, index) => (
        <main
          key={`${index}-${view.page}`}
          className={view.page === "player" ? "screen" : "screen main"}
          hidden={index !== stack.length - 1}
          ref={index === stack.length - 1 ? screen : undefined}
          onScroll={({ currentTarget }) => setScrolled(currentTarget.scrollTop > NEAR_TOP)}
        >
          <Screen index={index} announce={announce}>
            {render(view)}
          </Screen>
        </main>
      ))}
      {notifyEpisodes && stack.length === 1 && root === "home" && news.length > 0 && (
        <EpisodeNotice
          news={news}
          close={markSeen}
          see={({ entry, video }) => {
            markSeen();
            open({ ...savedTitleView(entry.title, addons), videoId: video.id });
          }}
        />
      )}
      {!playing && store.error && (
        <p className="alert" role="alert">
          {store.error}
        </p>
      )}
    </div>
  );
}

function Screen(props: {
  index: number;
  announce: (index: number, image: string | undefined) => void;
  children: ReactNode;
}) {
  const { index, announce } = props;
  const own = useCallback((image?: string) => announce(index, image), [index, announce]);
  return <ArtContext value={own}>{props.children}</ArtContext>;
}
