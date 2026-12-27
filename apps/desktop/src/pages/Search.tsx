import {
  type Addon,
  type MetaPreview,
  isSameTitle,
  searchableCatalogs,
} from "@orbit/addons";
import { useEffect, useState } from "react";
import type { Open } from "../App";
import { AvailabilityNote } from "../components/AvailabilityNote";
import { Icon } from "../components/Icon";
import { OnlyReady } from "../components/OnlyReady";
import { TitleCard } from "../components/Poster";
import { Ambient, type Art, Glass } from "../components/Scene";
import { Segments } from "../components/Segments";
import { addonClient } from "../lib/backend";
import { errorText } from "../lib/errorText";
import { typeName } from "../lib/format";
import { plural, t } from "../lib/i18n";
import { titleKey, useAvailability } from "../lib/useAvailability";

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

export function Search(props: {
  addons: Addon[];
  art: Art;
  open: Open;
  goToAddons: () => void;
}) {
  const { addons, art, open } = props;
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
  const chosen = type !== undefined && all.has(type) ? type : undefined;
  const failures = answers.filter(({ error }) => error !== undefined);

  if (!addons.some((addon) => searchableCatalogs(addon.manifest).length > 0)) {
    return (
      <div className="empty">
        <h1>{t("Todavía no se puede buscar")}</h1>
        <p className="muted">
          {t("Orbit busca en tus Add-ons, y ninguno de los que instalaste lo permite.")}
        </p>
        <button type="button" className="primary" onClick={props.goToAddons}>
          {t("Ir a Add-ons")}
        </button>
      </div>
    );
  }
  return (
    <>
      <Ambient art={art} />
      <h1 className="unseen">{t("Buscar")}</h1>
      <Glass art={art} className="search">
        <Icon name="search" size={28} />
        <input
          id="search"
          aria-label={t("Busca por título")}
          placeholder={t("Busca por título")}
          value={text}
          onChange={(event) => setText(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          autoFocus
        />
        {text && (
          <button
            type="button"
            className="round"
            aria-label={t("Borrar la búsqueda")}
            onClick={() => {
              setText("");
              document.getElementById("search")?.focus();
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </Glass>
      <div className="search-tools">
        {all.size > 1 && (
          <Segments
            label={t("Tipo")}
            value={chosen ?? ""}
            options={[
              { value: "", name: t("Todo") },
              ...[...all.keys()].map((value) => ({ value, name: typeName(value) })),
            ]}
            onChange={(value) => setType(value || undefined)}
          />
        )}
        {all.size > 0 && <OnlyReady value={onlyReady} onChange={setOnlyReady} />}
        {query && (
          <p className="muted results" role="status">
            {pending > 0
              ? t("Buscando en tus Add-ons…")
              : total > 0
                ? plural(total, "{count} resultado", "{count} resultados")
                : all.size > 0
                  ? t("Nada de «{query}» se puede ver con tus Add-ons.", { query })
                  : failures.length === 0 && t("Ninguno de tus Add-ons tiene «{query}».", { query })}
          </p>
        )}
      </div>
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
                    {t("Ver los {count}", { count: found.length })}
                  </button>
                )}
              </header>
              <div className="grid">
                {found.slice(0, whole ? undefined : PREVIEW_SIZE).map(({ addon, preview }) => (
                  <TitleCard
                    key={preview.id}
                    meta={preview}
                    note={
                      <AvailabilityNote
                        preview={preview}
                        state={known.get(titleKey(preview))}
                      />
                    }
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
          (error): Answer => ({ addon, type, items: [], error: errorText(error) }),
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
