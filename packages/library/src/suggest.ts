import { type Genre, genresOf } from "./genres";
import { type Entry, type Library, entryOf, keyOf } from "./index";

export type Mood = "laugh" | "thrill" | "think" | "scare" | "love" | "relax" | "any";

/** Géneros que van con cada humor. `any` los acepta todos. */
export const moodGenres: Record<Mood, Genre[]> = {
  laugh: ["Comedia"],
  thrill: ["Acción", "Aventura", "Suspenso", "Crimen", "Ciencia ficción"],
  think: ["Drama", "Documental", "Historia", "Misterio", "Bélica"],
  scare: ["Terror"],
  love: ["Romance"],
  relax: ["Animación", "Familia", "Fantasía", "Música"],
  any: [],
};

export interface Candidate {
  id: string;
  type: string;
  name: string;
  genres?: string[] | undefined;
  runtime?: string | undefined;
  /** Nota del público, de 0 a 10. */
  imdbRating?: string | undefined;
}

export interface Wish {
  mood: Mood;
  /** Tiempo que hay. Sin valor, el que haga falta. */
  minutes?: number | undefined;
}

/** Por qué se propone un título. La aplicación lo escribe en su idioma. */
export type Reason =
  | { kind: "started" }
  | { kind: "saved" }
  | { kind: "genre"; genre: Genre }
  | { kind: "public"; rating: number }
  | { kind: "fits" };

export interface Suggestion<T> {
  title: T;
  reason: Reason;
}

/** Minutos de «1h 30min», «95 min» o «PT1H35M». */
export function minutesOf(runtime: string | undefined): number | undefined {
  const [, hours] = /(\d+)\s*h/i.exec(runtime ?? "") ?? [];
  const [, minutes] = /(\d+)\s*m/i.exec(runtime ?? "") ?? [];
  if (hours || minutes) return Number(hours ?? 0) * 60 + Number(minutes ?? 0);
  return /^\d+$/.test(runtime?.trim() ?? "") ? Number(runtime) : undefined;
}

/** La mitad de la escala: por debajo, un género resta. */
const NEUTRAL = 5.5;
/** Haber terminado algo dice menos que calificarlo. */
const FINISHED = 0.5;

/** Cuánto gusta cada género, según las calificaciones y lo que se terminó de ver. */
export function tasteOf({ entries }: Library): Map<Genre, number> {
  const votes = new Map<Genre, number[]>();
  for (const { title, rating, viewings } of Object.values(entries)) {
    const vote =
      rating !== undefined
        ? (rating - NEUTRAL) / (10 - NEUTRAL)
        : viewings.some(({ finished }) => finished)
          ? FINISHED
          : undefined;
    if (vote === undefined) continue;
    for (const genre of genresOf(title)) votes.set(genre, [...(votes.get(genre) ?? []), vote]);
  }
  // Un voto suelto pesa menos que varios iguales.
  return new Map(
    [...votes].map(([genre, all]) => [genre, all.reduce((a, b) => a + b, 0) / (all.length + 1)]),
  );
}

const isKnown = (entry: Entry | undefined) =>
  entry !== undefined &&
  (entry.rating !== undefined ||
    (entry.title.type !== "series" && entry.viewings.some(({ finished }) => finished)));

/**
 * Lo que mejor queda con el tiempo, el humor y los gustos de la persona, de mejor
 * a peor. Se decide aquí mismo: nada de su biblioteca sale de la computadora.
 */
export function suggest<T extends Candidate>(
  candidates: T[],
  library: Library,
  { mood, minutes }: Wish,
): Suggestion<T>[] {
  const taste = tasteOf(library);
  const wanted = moodGenres[mood];
  const found = new Map<string, Suggestion<T> & { score: number }>();
  for (const title of candidates) {
    const key = keyOf(title);
    const entry = entryOf(library, title);
    const genres = genresOf(title);
    const length = minutesOf(title.runtime);
    if (found.has(key) || isKnown(entry)) continue;
    if (wanted.length > 0 && !genres.some((genre) => wanted.includes(genre))) continue;
    if (minutes !== undefined && length !== undefined && length > minutes) continue;

    const liked = genres
      .map((genre) => ({ genre, weight: taste.get(genre) ?? 0 }))
      .sort((a, b) => b.weight - a.weight);
    const publicRating = Number(title.imdbRating) || undefined;
    const started = (entry?.viewings.length ?? 0) > 0;
    const saved = entry?.savedAt !== undefined;
    const score =
      (liked.length > 0 ? liked.reduce((sum, it) => sum + it.weight, 0) / liked.length : 0) * 3 +
      ((publicRating ?? 6) - 6) * 0.5 +
      (saved ? 1.5 : 0) +
      (started ? 1 : 0) -
      (minutes !== undefined && length === undefined ? 0.5 : 0);
    const favorite = liked[0] && liked[0].weight > 0.2 ? liked[0].genre : undefined;
    const reason: Reason = started
      ? { kind: "started" }
      : saved
        ? { kind: "saved" }
        : favorite
          ? { kind: "genre", genre: favorite }
          : publicRating && publicRating >= 7
            ? { kind: "public", rating: publicRating }
            : { kind: "fits" };
    found.set(key, { title, reason, score });
  }
  return [...found.values()]
    .sort((a, b) => b.score - a.score)
    .map(({ title, reason }) => ({ title, reason }));
}
