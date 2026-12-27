import { type Genre, genresOf } from "./genres";
import type { Entry, Library } from "./index";

export interface YearSummary {
  year: number;
  seconds: number;
  /** Películas y otros títulos sin episodios que se terminaron. */
  movies: number;
  episodes: number;
  /** Segundos por mes, de enero a diciembre. */
  months: number[];
  /** De más a menos tiempo. */
  genres: { genre: Genre; seconds: number }[];
  /** A lo que más tiempo se le dedicó. */
  top: { entry: Entry; seconds: number }[];
  /** Lo calificado ese año, de mejor a peor. */
  rated: Entry[];
  first: Entry | undefined;
}

const yearOf = (date: string) => new Date(date).getFullYear();

/** Años con algo visto o calificado, del más reciente al más antiguo. */
export function yearsOf({ entries }: Library): number[] {
  const years = Object.values(entries).flatMap(({ viewings, ratedAt }) => [
    ...viewings.filter(({ undated }) => !undated).map(({ at }) => yearOf(at)),
    ...(ratedAt ? [yearOf(ratedAt)] : []),
  ]);
  return [...new Set(years)].sort((a, b) => b - a);
}

/**
 * Resumen de un año con lo que guarda el historial: de cada video, hasta dónde se
 * llegó la última vez. Lo que se vio dos veces cuenta una.
 */
export function yearSummary({ entries }: Library, year: number): YearSummary {
  const months = Array.from({ length: 12 }, () => 0);
  const genres = new Map<Genre, number>();
  const top: YearSummary["top"] = [];
  let [movies, episodes] = [0, 0];
  let first: { entry: Entry; at: string } | undefined;
  for (const entry of Object.values(entries)) {
    const viewings = entry.viewings.filter(({ at, undated }) => !undated && yearOf(at) === year);
    if (viewings.length === 0) continue;
    let seconds = 0;
    for (const { position, finished, episode, at } of viewings) {
      seconds += position;
      months[new Date(at).getMonth()]! += position;
      if (finished && episode) episodes += 1;
      else if (finished) movies += 1;
      if (!first || at < first.at) first = { entry, at };
    }
    for (const genre of genresOf(entry.title)) {
      genres.set(genre, (genres.get(genre) ?? 0) + seconds);
    }
    top.push({ entry, seconds });
  }
  return {
    year,
    seconds: months.reduce((a, b) => a + b, 0),
    movies,
    episodes,
    months,
    genres: [...genres]
      .map(([genre, seconds]) => ({ genre, seconds }))
      .sort((a, b) => b.seconds - a.seconds),
    top: top.sort((a, b) => b.seconds - a.seconds),
    rated: Object.values(entries)
      .filter(({ rating, ratedAt }) => rating && ratedAt && yearOf(ratedAt) === year)
      .sort((a, b) => b.rating! - a.rating!),
    first: first?.entry,
  };
}
