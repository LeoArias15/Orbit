import type { Addon } from "@orbit/addons";
import { type Entry, type Library, keyOf, yearSummary, yearsOf } from "@orbit/library";
import { useState } from "react";
import type { Open } from "../App";
import { BackButton } from "../components/BackButton";
import { Poster } from "../components/Poster";
import { Aura, useAnnouncedArt } from "../components/Scene";
import { Segments } from "../components/Segments";
import { formatDate, watchTime } from "../lib/format";
import { type Label, rich, t } from "../lib/i18n";
import { artOf, savedTitleView } from "../lib/titles";

const TOP_SIZE = 5;
const GENRES_SIZE = 5;
/** Con menos títulos, un resumen dice poco. */
const ENOUGH = 3;

/** Lo que se vio en un año, solo con el historial de esta computadora. */
export function YearPage(props: {
  addons: Addon[];
  library: Library;
  open: Open;
  back: () => void;
}) {
  const { addons, library, open } = props;
  const years = yearsOf(library);
  const [year, setYear] = useState(years[0] ?? new Date().getFullYear());
  const { seconds, movies, episodes, top, rated, genres, first, ...summary } = yearSummary(
    library,
    year,
  );
  const favorite = top[0]?.entry.title;
  const art = favorite ? artOf(favorite) : {};
  useAnnouncedArt(art);
  const openEntry = ({ title }: Entry) => open(savedTitleView(title, addons));
  const months = Array.from({ length: 12 }, (_, month) =>
    formatDate(new Date(2026, month, 1), { month: "long" }),
  );
  const longest = Math.max(...summary.months);
  const count = (value: number, one: Label, many: Label) => ({
    value: String(value),
    name: t(value === 1 ? one : many),
  });
  const figures = [
    { value: watchTime(seconds), name: t("frente a la pantalla") },
    count(movies, "película terminada", "películas terminadas"),
    count(episodes, "episodio terminado", "episodios terminados"),
    count(rated.length, "título calificado", "títulos calificados"),
  ];
  return (
    <div className="tinted">
      <Aura image={art.poster ?? art.wide} />
      <BackButton onClick={props.back} />
      <header className="page-header">
        <h1>{t("Tu {year} en Orbit", { year })}</h1>
        {years.length > 1 && (
          <Segments
            label={t("Año")}
            value={String(year)}
            options={years.map((it) => ({ value: String(it), name: String(it) }))}
            onChange={(value) => setYear(Number(value))}
          />
        )}
      </header>
      {top.length < ENOUGH && (
        <p className="page-intro">
          {top.length === 0
            ? t("Todavía no hay nada que contar. Ve algo en Orbit y aparecerá aquí.")
            : t("Aún hay poco que contar. Esto crece con lo que veas en Orbit.")}
        </p>
      )}
      {(top.length > 0 || rated.length > 0) && (
        <>
          <dl className="figures">
            {figures.map(({ value, name }) => (
              <div key={name} className="glass">
                <dd>{value}</dd>
                <dt>{name}</dt>
              </div>
            ))}
          </dl>
          <div className="year">
            {seconds > 0 && (
              <section className="panel glass">
                <h2>{t("Mes a mes")}</h2>
                <ol className="bars">
                  {summary.months.map((value, month) => (
                    <li
                      key={months[month]}
                      tabIndex={0}
                      aria-label={`${months[month]}: ${watchTime(value)}`}
                    >
                      <span className="bar-value">{watchTime(value)}</span>
                      <span className="bar" style={{ height: `${(value / longest) * 100}%` }} />
                      <span className="muted small">{months[month]!.slice(0, 3)}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {genres.length > 0 && (
              <section className="panel glass">
                <h2>{t("Tus géneros")}</h2>
                <ol className="genre-bars">
                  {genres.slice(0, GENRES_SIZE).map(({ genre, seconds }) => (
                    <li key={genre}>
                      <span>{t(genre)}</span>
                      <span className="muted small">{watchTime(seconds)}</span>
                      <span
                        className="bar"
                        style={{ width: `${(seconds / genres[0]!.seconds) * 100}%` }}
                      />
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {top.length > 0 && (
              <Covers
                title={t("A lo que más tiempo le diste")}
                items={top.slice(0, TOP_SIZE).map(({ entry, seconds }) => ({
                  entry,
                  note: watchTime(seconds),
                }))}
                openEntry={openEntry}
              />
            )}
            {rated.length > 0 && (
              <Covers
                title={t("Tus mejor calificadas")}
                items={rated
                  .slice(0, TOP_SIZE)
                  .map((entry) => ({ entry, note: t("{rating} de 10", { rating: entry.rating ?? "" }) }))}
                openEntry={openEntry}
              />
            )}
          </div>
          {first && (
            <p className="muted block">
              {rich(
                "Lo primero que viste en {year} fue {title}. Si ves algo dos veces, aquí cuenta una.",
                { year, title: <strong>{first.title.name}</strong> },
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Covers(props: {
  title: string;
  items: { entry: Entry; note: string }[];
  openEntry: (entry: Entry) => void;
}) {
  return (
    <section className="panel glass">
      <h2>{props.title}</h2>
      <ol className="year-covers">
        {props.items.map(({ entry, note }) => (
          <li key={keyOf(entry.title)}>
            <button type="button" className="card" onClick={() => props.openEntry(entry)}>
              <Poster meta={{ ...entry.title, posterShape: "poster" }} />
              <span className="card-name one-line">{entry.title.name}</span>
              <span className="muted small">{note}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
