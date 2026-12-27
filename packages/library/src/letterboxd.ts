import { type Library, type Title, type Viewing, changeEntry, entryOf } from "./index";

/** Una película de los archivos que Letterboxd deja descargar. */
export interface LetterboxdFilm {
  name: string;
  year: number | undefined;
  /** Cuándo se vio. Sin entrada en el diario solo se sabe cuándo se marcó. */
  watched?: { date: string; undated: boolean };
  /** Del 1 al 10. */
  rating?: { value: number; date: string };
  /** Cuándo se agregó a su lista por ver. */
  savedAt?: string;
}

/** Lee un CSV con comillas, comas y saltos de línea dentro de un campo. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[""]];
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    const row = rows.at(-1)!;
    if (quoted && char === '"' && source[index + 1] === '"') {
      row[row.length - 1] += '"';
      index += 1;
    } else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) row.push("");
    else if (char === "\n" && !quoted) rows.push([""]);
    else row[row.length - 1] += char;
  }
  const [names = [], ...values] = rows;
  return values
    .filter((row) => row.length > 1)
    .map((row) => Object.fromEntries(names.map((name, column) => [name.trim(), row[column] ?? ""])));
}

/** Letterboxd da solo el día: a mediodía no cambia de fecha con la zona horaria. */
function noon(day: string | undefined): string | undefined {
  const [, year, month, date] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? "") ?? [];
  return year && new Date(Number(year), Number(month) - 1, Number(date), 12).toISOString();
}

/**
 * Junta los archivos de Letterboxd, cada uno con su nombre, en una lista de
 * películas. Los que falten se dan por vacíos.
 */
export function readLetterboxd(files: Record<string, string>): LetterboxdFilm[] {
  const films = new Map<string, LetterboxdFilm>();
  const each = (file: string, add: (film: LetterboxdFilm, row: Record<string, string>) => void) => {
    for (const row of parseCsv(files[file] ?? "")) {
      const name = row["Name"]?.trim();
      if (!name) continue;
      const year = Number(row["Year"]) || undefined;
      const key = `${name} ${year ?? ""}`;
      const film = films.get(key) ?? { name, year };
      films.set(key, film);
      add(film, row);
    }
  };
  each("watched.csv", (film, row) => {
    const date = noon(row["Date"]);
    if (date) film.watched = { date, undated: true };
  });
  each("diary.csv", (film, row) => {
    const date = noon(row["Watched Date"]) ?? noon(row["Date"]);
    if (!date) return;
    // De las que se vieron varias veces, la última.
    if (!film.watched || film.watched.undated || film.watched.date < date) {
      film.watched = { date, undated: false };
    }
  });
  each("ratings.csv", (film, row) => {
    const value = Math.round(Number(row["Rating"]) * 2);
    const date = noon(row["Date"]);
    if (date && value >= 1 && value <= 10) film.rating = { value, date };
  });
  each("watchlist.csv", (film, row) => {
    const date = noon(row["Date"]);
    if (date) film.savedAt = date;
  });
  return [...films.values()].filter((film) => film.watched || film.rating || film.savedAt);
}

export interface FoundFilm {
  film: LetterboxdFilm;
  title: Title;
  minutes: number | undefined;
}

/** Suma lo de Letterboxd sin cambiar nada de lo que ya había en Orbit. */
export function addFilms(library: Library, found: FoundFilm[]): Library {
  return found.reduce((current, { film, title, minutes }) => {
    const known = entryOf(current, title);
    return changeEntry(current, known?.title ?? title, (entry) => {
      const { watched, rating, savedAt } = film;
      const duration = (minutes || 1) * 60;
      const viewing: Viewing | undefined = watched && {
        videoId: title.id,
        position: duration,
        duration,
        finished: true,
        at: watched.date,
        ...(watched.undated && { undated: true }),
      };
      return {
        ...entry,
        viewings: entry.viewings.length > 0 || !viewing ? entry.viewings : [viewing],
        ...(rating && entry.rating === undefined && { rating: rating.value, ratedAt: rating.date }),
        // Lo que ya se vio no hace falta en «Por ver».
        ...(savedAt && !viewing && !entry.savedAt && entry.viewings.length === 0 && { savedAt }),
      };
    });
  }, library);
}
