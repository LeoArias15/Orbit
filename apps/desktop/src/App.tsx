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
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Icon, Logo } from "./components/Icon";
import { ArtContext, Frost } from "./components/Scene";
import { Thumb } from "./components/Thumb";
import { UpdateButton } from "./components/UpdateNotice";
import { followArrowKeys } from "./lib/arrowKeys";
import { artOf } from "./lib/titles";
import { useAddons } from "./lib/useAddons";
import { useLanguage } from "./lib/useLanguage";
import { useLibrary } from "./lib/useLibrary";
import type { RankedSource } from "./lib/useSources";
import { useUpdates } from "./lib/useUpdates";
import { Addons } from "./pages/Addons";
import { CatalogPage } from "./pages/CatalogPage";
import { Detail } from "./pages/Detail";
import { Home } from "./pages/Home";
import { LibraryPage } from "./pages/LibraryPage";
import { PlatformPage } from "./pages/PlatformPage";
import { Player } from "./pages/Player";
import { Search } from "./pages/Search";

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
    }
  | { page: "player"; playback: Playback };

export type Open = (view: View) => void;

const sections = [
  { page: "home", name: "Inicio" },
  { page: "search", name: "Buscar" },
  { page: "library", name: "Biblioteca" },
  { page: "addons", name: "Add-ons" },
] as const;

export function App() {
  const installed = useAddons();
  const store = useLibrary();
  const updates = useUpdates();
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
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Con un menú abierto, Escape solo lo cierra. El reproductor tiene el suyo.
      if (event.key !== "Escape" || document.querySelector(".floating, .player, .up-next")) return;
      back();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  const addons = useMemo(
    () => installed.addons?.filter(({ off }) => !off),
    [installed.addons],
  );
  const root = stack[0]!.page;
  const playing = stack.at(-1)!.page === "player";
  const { library, change } = store;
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
        return <Addons installed={installed} updates={updates} art={art} />;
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
      {!playing && (
        <nav className="nav glass" aria-label="Principal">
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
              {name}
            </button>
          ))}
          <UpdateButton updates={updates} />
        </nav>
      )}
      {/* Las pantallas anteriores siguen montadas: al volver están como se dejaron. */}
      {stack.map((view, index) => (
        <main
          key={`${index}-${view.page}`}
          className={view.page === "player" ? "screen" : "screen main"}
          hidden={index !== stack.length - 1}
        >
          <Screen index={index} announce={announce}>
            {render(view)}
          </Screen>
        </main>
      ))}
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
