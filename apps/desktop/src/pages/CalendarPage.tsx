import type { Addon, Video } from "@orbit/addons";
import {
  type Library,
  dayKey,
  entryOf,
  keyOf,
  monthWeeks,
  releaseDate,
  setFollowed,
  viewedEntries,
  savedEntries,
  viewingOf,
} from "@orbit/library";
import { useEffect, useState } from "react";
import type { Open } from "../App";
import { Icon } from "../components/Icon";
import { Poster, TitleCard } from "../components/Poster";
import { Ambient, type Art } from "../components/Scene";
import { capitalize, episodeName, episodeNumber, formatDate, upcomingName } from "../lib/format";
import { t } from "../lib/i18n";
import { savedTitleView } from "../lib/titles";
import type { Show } from "../lib/useFollowed";
import type { LibraryStore } from "../lib/useLibrary";

const NEXT_SIZE = 5;
/** Episodios que caben en un día. El resto se cuenta. */
const DAY_SIZE = 2;

interface Release {
  show: Show;
  video: Video;
  date: Date;
}

/** Cuándo salen los episodios de las series que se siguen. */
export function CalendarPage(props: {
  shows: Show[] | undefined;
  markSeen: () => void;
  addons: Addon[];
  library: Library;
  change: LibraryStore["change"];
  art: Art;
  open: Open;
}) {
  const { shows, markSeen, addons, library, change, art, open } = props;
  const now = new Date();
  const [month, setMonth] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  useEffect(markSeen, []);

  const releases: Release[] = (shows ?? [])
    .flatMap((show) =>
      show.videos.flatMap((video) => {
        const date = releaseDate(video);
        return date && video.season !== 0 ? [{ show, video, date }] : [];
      }),
    )
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const days = Map.groupBy(releases, ({ date }) => dayKey(date));
  const today = dayKey(now);
  // El 1 de enero de 2024 fue lunes.
  const weekdays = Array.from({ length: 7 }, (_, day) =>
    capitalize(formatDate(new Date(2024, 0, day + 1), { weekday: "short" }).replace(".", "")),
  );
  const next = releases.filter(({ date }) => dayKey(date) >= today).slice(0, NEXT_SIZE);
  const move = (step: number) =>
    setMonth(new Date(month.getFullYear(), month.getMonth() + step, 1));
  const openShow = ({ show, video }: Release) =>
    open({ ...savedTitleView(show.entry.title, addons), videoId: video.id });

  return (
    <>
      <Ambient art={art} />
      <header className="page-header">
        <h1>{t("Calendario")}</h1>
        {shows && shows.length > 0 && (
          <div className="month-tools">
            <button
              type="button"
              className="round glass"
              aria-label={t("Mes anterior")}
              onClick={() => move(-1)}
            >
              <Icon name="back" />
            </button>
            <h2 aria-live="polite">{capitalize(formatDate(month, { month: "long", year: "numeric" }))}</h2>
            <button
              type="button"
              className="round glass"
              aria-label={t("Mes siguiente")}
              onClick={() => move(1)}
            >
              <Icon name="next" />
            </button>
          </div>
        )}
      </header>
      {!shows && <p className="muted block">{t("Cargando…")}</p>}
      {shows?.length === 0 && (
        <FollowSome addons={addons} library={library} change={change} open={open} />
      )}
      {shows && shows.length > 0 && (
        <div className="calendar">
          <section className="calendar-next">
            <h2>{t("Lo próximo")}</h2>
            {next.length === 0 && (
              <p className="muted">
                {t("Tus Add-ons no tienen fechas nuevas para las series que sigues.")}
              </p>
            )}
            <ul>
              {next.map((it) => (
                <li key={`${keyOf(it.show.entry.title)} ${it.video.id}`}>
                  <button type="button" className="option" onClick={() => openShow(it)}>
                    <Poster meta={{ ...it.show.entry.title, posterShape: "poster" }} />
                    <span>
                      <span className="small calendar-when">{upcomingName(it.date, now)}</span>
                      <strong className="one-line">{it.show.entry.title.name}</strong>
                      <span className="muted small one-line">{episodeName(it.video)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <table className="month glass" key={dayKey(month)}>
            <thead>
              <tr>
                {weekdays.map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {monthWeeks(month.getFullYear(), month.getMonth()).map((week) => (
                <tr key={dayKey(week[0]!)}>
                  {week.map((date) => {
                    const key = dayKey(date);
                    const out = days.get(key) ?? [];
                    return (
                      <td
                        key={key}
                        data-outside={date.getMonth() !== month.getMonth() || undefined}
                        aria-current={key === today ? "date" : undefined}
                      >
                        <span className="day">{date.getDate()}</span>
                        {out.slice(0, DAY_SIZE).map((it) => (
                          <button
                            key={`${keyOf(it.show.entry.title)} ${it.video.id}`}
                            type="button"
                            title={`${it.show.entry.title.name} · ${episodeName(it.video)}`}
                            data-seen={
                              viewingOf(entryOf(library, it.show.entry.title), it.video.id)
                                ?.finished || undefined
                            }
                            onClick={() => openShow(it)}
                          >
                            <span className="one-line">{it.show.entry.title.name}</span>
                            <span className="muted">{episodeNumber(it.video)}</span>
                          </button>
                        ))}
                        {out.length > DAY_SIZE && (
                          <span className="muted small">{t("y {count} más", { count: out.length - DAY_SIZE })}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Para empezar: las series que ya están en la biblioteca. */
function FollowSome(props: {
  addons: Addon[];
  library: Library;
  change: LibraryStore["change"];
  open: Open;
}) {
  const { addons, library, change, open } = props;
  const known = new Map(
    [...viewedEntries(library), ...savedEntries(library)]
      .filter(({ title }) => title.type === "series")
      .map((entry) => [keyOf(entry.title), entry]),
  );
  return (
    <>
      <p className="page-intro">
        {t("Sigue una serie desde su ficha con «Seguir». Aquí verás cuándo sale cada episodio, y Orbit te avisará al abrirse si salió uno nuevo.")}
      </p>
      {known.size > 0 && (
        <section className="block">
          <h2>{t("Series de tu biblioteca")}</h2>
          <div className="grid">
            {[...known.values()].map(({ title }) => (
              <div key={keyOf(title)}>
                <TitleCard meta={title} onOpen={() => open(savedTitleView(title, addons))} />
                <button
                  type="button"
                  className="link"
                  aria-label={t("Seguir {name}", { name: title.name })}
                  onClick={() => change((it) => setFollowed(it, title, true, new Date()))}
                >
                  {t("Seguir")}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
