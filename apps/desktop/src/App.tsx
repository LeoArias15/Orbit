import type { Addon, Catalog, MetaPreview, PlayableSource, Subtitle } from "@orbit/addons";
import { useState } from "react";
import { Icon, Logo } from "./components/Icon";
import { useAddons } from "./lib/useAddons";
import { Addons } from "./pages/Addons";
import { CatalogPage } from "./pages/CatalogPage";
import { Detail } from "./pages/Detail";
import { Home } from "./pages/Home";
import { Player } from "./pages/Player";

export interface Playback {
  title: string;
  type: string;
  videoId: string;
  source: PlayableSource;
  /** Subtítulos que vienen con la propia fuente. */
  subtitles: Subtitle[];
}

export type View =
  | { page: "home" }
  | { page: "addons" }
  | { page: "catalog"; addon: Addon; catalog: Catalog }
  | { page: "detail"; addon: Addon; preview: MetaPreview }
  | { page: "player"; playback: Playback };

export type Open = (view: View) => void;

export function App() {
  const installed = useAddons();
  const [stack, setStack] = useState<View[]>([{ page: "home" }]);
  const open: Open = (view) => setStack((views) => [...views, view]);
  const back = () => setStack((views) => (views.length > 1 ? views.slice(0, -1) : views));

  const { addons } = installed;
  const root = stack[0]!.page;
  const playing = stack.at(-1)!.page === "player";
  if (!addons) return null;

  const render = (view: View) => {
    switch (view.page) {
      case "home":
        return <Home addons={addons} open={open} goToAddons={() => setStack([{ page: "addons" }])} />;
      case "addons":
        return <Addons installed={installed} />;
      case "catalog":
        return <CatalogPage {...view} open={open} back={back} />;
      case "detail":
        return <Detail {...view} addons={addons} open={open} back={back} />;
      case "player":
        return <Player playback={view.playback} addons={addons} back={back} />;
    }
  };

  return (
    <div className="app">
      {!playing && (
        <nav className="nav" aria-label="Principal">
          <Logo />
          {(["home", "addons"] as const).map((page) => (
            <button
              key={page}
              type="button"
              aria-current={root === page ? "page" : undefined}
              onClick={() => setStack([{ page }])}
            >
              <Icon name={page} />
              {page === "home" ? "Inicio" : "Add-ons"}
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
    </div>
  );
}
