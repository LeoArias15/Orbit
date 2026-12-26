import {
  type Addon,
  type MetaPreview,
  errorMessage,
  isSameTitle,
  limitTo,
  searchableCatalogs,
} from "@orbit/addons";
import { useEffect, useRef, useState } from "react";
import type { Open } from "../App";
import { Icon } from "../components/Icon";
import { TitleCard } from "../components/Poster";
import { addonClient } from "../lib/backend";
import { typeName } from "../lib/format";
import { type Availability, availability } from "../lib/sources";

const WAIT_AFTER_TYPING = 350;
/** Títulos por tipo mientras se ven todos juntos: dos filas en su pantalla. */
const PREVIEW_SIZE = 12;
/** Títulos que se comprueban a la vez, para no saturar a los Add-ons. */
const CHECKS = 4;

const notes: Record<Availability, string | undefined> = {
  ready: "Lista para ver",
  missing: "No disponible en Orbit",
  unknown: undefined,
};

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

  const [onlyReady, setOnlyReady] = useState(false);
  const { known, check } = useAvailability(addons);

  const all = groupByType(answers);
  // Lo que falta por comprobar se queda hasta saber si se puede ver.
  const groups = onlyReady
    ? new Map(
        [...all]
          .map(([type, found]) => {
            const kept = found.filter(({ preview }) => {
              const state = known.get(titleKey(preview));
              return state === undefined || state === "ready";
            });
            return [type, kept] as const;
          })
          .filter(([, found]) => found.length > 0),
      )
    : all;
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
      {all.size > 0 && (
        <label className="only-ready">
          <input
            type="checkbox"
            checked={onlyReady}
            onChange={(event) => setOnlyReady(event.target.checked)}
          />
          Solo lo que puedo ver
        </label>
      )}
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
              : all.size > 0
                ? `Nada de «${query}» se puede ver con tus Add-ons.`
                : failures.length === 0 && `Ninguno de tus Add-ons tiene «${query}».`}
        </p>
      )}
      {[...groups]
        .filter(([key]) => chosen === undefined || key === chosen)
        .map(([key, found]) => {
          const whole = key === chosen || groups.size === 1;
          return (
            <section key={key} className="block">
              <header className="block-header">
                <h2>{typeName(key)}</h2>
                {!whole && found.length > PREVIEW_SIZE && (
                  <button type="button" className="link" onClick={() => setType(key)}>
                    Ver los {found.length}
                  </button>
                )}
              </header>
              <div className="grid">
                {found.slice(0, whole ? undefined : PREVIEW_SIZE).map(({ addon, preview }) => (
                  <TitleCard
                    key={preview.id}
                    meta={preview}
                    note={cardNote(preview, known.get(titleKey(preview)))}
                    onSeen={() => check(addon, preview)}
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

const titleKey = ({ type, id }: MetaPreview) => `${type} ${id}`;

function cardNote({ releaseInfo }: MetaPreview, state: Availability | undefined) {
  const text = state ? notes[state] : "Comprobando…";
  return (
    <>
      {releaseInfo && <span>{releaseInfo}</span>}
      {text && <span data-availability={state}>{text}</span>}
    </>
  );
}

/** Comprueba si los títulos se pueden ver, según van quedando a la vista. */
function useAvailability(addons: Addon[]) {
  const [known, setKnown] = useState(new Map<string, Availability>());
  const work = useRef({ asked: new Set<string>(), turn: limitTo(CHECKS) });
  const check = (addon: Addon, preview: MetaPreview) => {
    const { asked, turn } = work.current;
    const key = titleKey(preview);
    if (asked.has(key)) return;
    asked.add(key);
    void turn(() => availability(addon, addons, preview))
      .catch((): Availability => "unknown")
      .then((state) => setKnown((current) => new Map(current).set(key, state)));
  };
  return { known, check };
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
      const key = titleKey(preview);
      const group = groups.get(preview.type) ?? [];
      // La ficha de una película reúne las fuentes de todos: basta una tarjeta.
      const repeated =
        preview.type === "movie" &&
        group.some((it) => it.addon !== addon && isSameTitle(it.preview, preview));
      if (known.has(key) || repeated) continue;
      known.add(key);
      groups.set(preview.type, [...group, { addon, preview }]);
    }
  }
  return groups;
}
