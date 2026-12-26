import type { Addon, Catalog, MetaPreview, PlayableSource, Subtitle } from "@orbit/addons";
import type { Title } from "@orbit/library";
import { useState } from "react";
import { Icon, Logo } from "./components/Icon";
import { useAddons } from "./lib/useAddons";
import { useLanguage } from "./lib/useLanguage";
import { useLibrary } from "./lib/useLibrary";
import { Addons } from "./pages/Addons";
import { CatalogPage } from "./pages/CatalogPage";
import { Detail } from "./pages/Detail";
import { Home } from "./pages/Home";
import { LibraryPage } from "./pages/LibraryPage";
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
  /** La elegida y sus repuestos, por si falla. */
  options: PlaybackOption[];
  /** Avisa de una fuente que no se pudo reproducir. */
  reject: (source: PlayableSource) => void;
}

export interface PlaybackOption {
  source: PlayableSource;
  /** Subtítulos que vienen con la propia fuente. */
  subtitles: Subtitle[];
  /** Ya anuncia audio en el idioma preferido. */
  spoken: boolean;
}

export type View =
  | { page: "home" }
  | { page: "search" }
  | { page: "library" }
  | { page: "addons" }
  | { page: "catalog"; addon: Addon; catalog: Catalog }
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
  const [language, setLanguage] = useLanguage();
  const [stack, setStack] = useState<View[]>([{ page: "home" }]);
  const open: Open = (view) => setStack((views) => [...views, view]);
  const back = () => setStack((views) => (views.length > 1 ? views.slice(0, -1) : views));

  const { addons } = installed;
  const root = stack[0]!.page;
  const playing = stack.at(-1)!.page === "player";
  const { library, change } = store;
  if (!addons || !library) return null;
  const goToAddons = () => setStack([{ page: "addons" }]);

  const render = (view: View) => {
    switch (view.page) {
      case "home":
        return <Home addons={addons} library={library} open={open} goToAddons={goToAddons} />;
      case "search":
        return <Search addons={addons} open={open} goToAddons={goToAddons} />;
      case "library":
        return <LibraryPage addons={addons} library={library} change={change} open={open} />;
      case "addons":
        return <Addons installed={installed} />;
      case "catalog":
        return <CatalogPage {...view} open={open} back={back} />;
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
    <div className="app">
      {!playing && (
        <nav className="nav" aria-label="Principal">
          <Logo />
          {sections.map(({ page, name }) => (
            <button
              key={page}
              type="button"
              aria-current={root === page ? "page" : undefined}
              onClick={() => setStack([{ page }])}
            >
              <Icon name={page} />
              {name}
            </button>
          ))}
        </nav>
      )}
      {/* Las pantallas anteriores siguen montadas: al volver están como se dejaron. */}
      {stack.map((view, index) => (
        <main
          key={`${index}-${view.page}`}
          className={view.page === "player" ? "screen" : "screen main"}
          hidden={index !== stack.length - 1}
        >
          {render(view)}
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
