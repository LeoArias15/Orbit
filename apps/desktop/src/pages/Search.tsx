import { type Addon, type MetaPreview, errorMessage, searchableCatalogs } from "@orbit/addons";
import { useEffect, useState } from "react";
import type { Open } from "../App";
import { Icon } from "../components/Icon";
import { TitleCard } from "../components/Poster";
import { addonClient } from "../lib/backend";
import { typeName } from "../lib/format";

const WAIT_AFTER_TYPING = 350;
/** Títulos por tipo mientras se ven todos juntos: dos filas en su pantalla. */
const PREVIEW_SIZE = 12;

interface Answer {
  addon: Addon;
  type: string;
  items: MetaPreview[];
  error?: string;
}

interface Found {
  addon: Addon;
  preview: MetaPreview;
}

export function Search(props: { addons: Addon[]; open: Open; goToAddons: () => void }) {
  const { addons, open } = props;
  const [text, setText] = useState("");
  const [type, setType] = useState<string>();
  const query = useSettled(text.trim());
  const { answers, asked } = useSearch(addons, query);

  const groups = groupByType(answers);
  const pending = asked - answers.length;
  const total = [...groups.values()].reduce((sum, found) => sum + found.length, 0);
  // Una búsqueda nueva puede no traer nada del tipo elegido.
  const chosen = type !== undefined && groups.has(type) ? type : undefined;
  const failures = answers.filter(({ error }) => error !== undefined);

  if (!addons.some((addon) => searchableCatalogs(addon.manifest).length > 0)) {
    return (
      <div className="empty">
        <h1>Todavía no se puede buscar</h1>
        <p className="muted">
          Orbit busca en tus Add-ons, y ninguno de los que instalaste lo permite.
        </p>
        <button type="button" className="primary" onClick={props.goToAddons}>
          Ir a Add-ons
        </button>
      </div>
    );
  }
  return (
    <>
      <h1 className="search-title">
        <label htmlFor="search">Busca por título</label>
      </h1>
      <div className="search">
        <Icon name="search" size={32} />
        <input
          id="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          autoFocus
        />
        {text && (
          <button
            type="button"
            className="icon"
            aria-label="Borrar la búsqueda"
            onClick={() => {
              setText("");
              document.getElementById("search")?.focus();
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      {groups.size > 1 && (
        <div className="chips" role="group" aria-label="Tipo">
          {[undefined, ...groups.keys()].map((value) => (
            <button
              key={value ?? ""}
              type="button"
              aria-pressed={chosen === value}
              onClick={() => setType(value)}
            >
              {value === undefined ? "Todo" : typeName(value)}
            </button>
          ))}
        </div>
      )}
      {query && (
        <p className="muted results" role="status">
          {pending > 0
            ? "Buscando en tus Add-ons…"
            : total > 0
              ? `${total} ${total === 1 ? "resultado" : "resultados"}`
              : failures.length === 0 && `Ninguno de tus Add-ons tiene «${query}».`}
        </p>
      )}
      {[...groups]
        .filter(([key]) => chosen === undefined || key === chosen)
        .map(([key, found]) => {
          const all = key === chosen || groups.size === 1;
          return (
            <section key={key} className="block">
              <header className="block-header">
                <h2>{typeName(key)}</h2>
                {!all && found.length > PREVIEW_SIZE && (
                  <button type="button" className="link" onClick={() => setType(key)}>
                    Ver los {found.length}
                  </button>
                )}
              </header>
              <div className="grid">
                {found.slice(0, all ? undefined : PREVIEW_SIZE).map(({ addon, preview }) => (
                  <TitleCard
                    key={preview.id}
                    meta={preview}
                    onOpen={() => open({ page: "detail", addon, preview })}
                  />
                ))}
              </div>
            </section>
          );
        })}
      {failures.map(({ addon, type, error }) => (
        <p key={`${addon.manifestUrl} ${type}`} className="error">
          {addon.manifest.name}: {error}
        </p>
      ))}
    </>
  );
}

/** El valor, cuando deja de cambiar. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), WAIT_AFTER_TYPING);
    return () => window.clearTimeout(timer);
  }, [value]);
  return settled;
}

/** Pregunta a todos y entrega lo que llega, sin esperar al más lento. */
function useSearch(addons: Addon[], query: string): { answers: Answer[]; asked: number } {
  const [state, setState] = useState<{ asked: number; answers: (Answer | undefined)[] }>({
    asked: 0,
    answers: [],
  });
  useEffect(() => {
    let current = true;
    const places = query
      ? addons.flatMap((addon) =>
          searchableCatalogs(addon.manifest).map((catalog) => ({ addon, catalog })),
        )
      : [];
    setState({ asked: places.length, answers: [] });
    places.forEach(({ addon, catalog }, index) => {
      const { type } = catalog;
      addonClient
        .search(addon, catalog, query)
        .then(
          (items): Answer => ({ addon, type, items }),
          (error): Answer => ({ addon, type, items: [], error: errorMessage(error) }),
        )
        .then((answer) => {
          if (!current) return;
          setState(({ asked, answers }) => {
            // Cada respuesta tiene su sitio, para que el orden no dependa de la prisa.
            const next = answers.slice();
            next[index] = answer;
            return { asked, answers: next };
          });
        });
    });
    return () => {
      current = false;
    };
  }, [addons, query]);
  return { asked: state.asked, answers: state.answers.filter((answer) => answer !== undefined) };
}

/** Títulos sin repetir, aunque los traigan varios Add-ons. */
function groupByType(answers: Answer[]): Map<string, Found[]> {
  const groups = new Map<string, Found[]>();
  const known = new Set<string>();
  for (const { addon, items } of answers) {
    for (const preview of items) {
      const key = `${preview.type} ${preview.id}`;
      if (known.has(key)) continue;
      known.add(key);
      groups.set(preview.type, [...(groups.get(preview.type) ?? []), { addon, preview }]);
    }
  }
  return groups;
}
