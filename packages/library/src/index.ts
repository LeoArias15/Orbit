import { z } from "zod";

export * from "./calendar";
export * from "./genres";
export * from "./letterboxd";
export * from "./suggest";
export * from "./year";

/*
 * La biblioteca es un solo documento. Cada cambio es una función que devuelve
 * otro documento, así que guardarlo o sincronizarlo es cosa de quien la usa.
 */
const date = z.iso.datetime();

/** Lo justo para mostrar un título sin volver a preguntar a los Add-ons. */
const titleSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  name: z.string().min(1),
  poster: z.string().optional(),
  posterShape: z.enum(["poster", "square", "landscape"]).optional(),
  background: z.string().optional(),
  releaseInfo: z.string().optional(),
  genres: z.array(z.string()).optional(),
  runtime: z.string().optional(),
  /** Add-on del que salió. */
  addonUrl: z.string().optional(),
});

const viewingSchema = z.object({
  videoId: z.string().min(1),
  /** Nombre del episodio. Las películas no lo llevan. */
  episode: z.string().optional(),
  position: z.number().nonnegative(),
  duration: z.number().positive(),
  finished: z.boolean(),
  at: date,
  /** Se vio fuera de Orbit y no se sabe cuándo: `at` es cuando se anotó. */
  undated: z.boolean().optional(),
});

const entrySchema = z.object({
  title: titleSchema,
  /** Cuándo se agregó a «Por ver». */
  savedAt: date.optional(),
  rating: z.int().min(1).max(10).optional(),
  ratedAt: date.optional(),
  /** Cuándo se quitó de «Seguir viendo». Volver a verlo lo trae de regreso. */
  dismissedAt: date.optional(),
  /** Desde cuándo se sigue una serie, para avisar de sus episodios. */
  followedAt: date.optional(),
  /** Un elemento por video, del más reciente al más antiguo. */
  viewings: z.array(viewingSchema).default([]),
});

const listSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Claves de `entries`, en el orden en que se agregaron. */
  keys: z.array(z.string()),
});

const librarySchema = z.object({
  version: z.literal(1),
  entries: z.record(z.string(), entrySchema),
  lists: z.array(listSchema),
});

export type Title = z.output<typeof titleSchema>;
export type Viewing = z.output<typeof viewingSchema>;
export type Entry = z.output<typeof entrySchema>;
export type List = z.output<typeof listSchema>;
export type Library = z.output<typeof librarySchema>;

export const emptyLibrary: Library = { version: 1, entries: {}, lists: [] };

/**
 * Lee una biblioteca guardada. Si no se entiende lanza un error en vez de
 * empezar otra: guardar encima borraría la de la persona.
 */
export function parseLibrary(json: string | null): Library {
  return json === null ? emptyLibrary : librarySchema.parse(JSON.parse(json));
}

/** El mismo título es uno solo, aunque lo traigan varios Add-ons. */
export function keyOf({ type, id }: { type: string; id: string }): string {
  return `${type} ${id}`;
}

export function entryOf(library: Library, title: { type: string; id: string }): Entry | undefined {
  return library.entries[keyOf(title)];
}

function isUsed(library: Library, key: string, entry: Entry): boolean {
  return (
    entry.savedAt !== undefined ||
    entry.rating !== undefined ||
    entry.followedAt !== undefined ||
    entry.viewings.length > 0 ||
    library.lists.some(({ keys }) => keys.includes(key))
  );
}

/** Quita los títulos que ya no están en ninguna parte. */
function prune(library: Library): Library {
  return {
    ...library,
    entries: Object.fromEntries(
      Object.entries(library.entries).filter(([key, entry]) => isUsed(library, key, entry)),
    ),
  };
}

export function changeEntry(library: Library, title: Title, change: (entry: Entry) => Entry): Library {
  const key = keyOf(title);
  const entry = library.entries[key] ?? { title, viewings: [] };
  return prune({
    ...library,
    entries: { ...library.entries, [key]: { ...change(entry), title } },
  });
}

export function setSaved(library: Library, title: Title, saved: boolean, now: Date): Library {
  return changeEntry(library, title, (entry) => ({
    ...entry,
    savedAt: saved ? (entry.savedAt ?? now.toISOString()) : undefined,
  }));
}

export function setFollowed(library: Library, title: Title, followed: boolean, now: Date): Library {
  return changeEntry(library, title, (entry) => ({
    ...entry,
    followedAt: followed ? (entry.followedAt ?? now.toISOString()) : undefined,
  }));
}

/** `undefined` quita la calificación. */
export function setRating(
  library: Library,
  title: Title,
  rating: number | undefined,
  now: Date,
): Library {
  return changeEntry(library, title, (entry) => ({
    ...entry,
    rating,
    ratedAt: rating === undefined ? undefined : now.toISOString(),
  }));
}

/** Menos que esto es haber abierto un video, no haberlo empezado. */
export const STARTED_AFTER = 30;
/** Parte del video en la que suelen empezar los créditos. */
const FINISHED_AT = 0.93;

/** Ya solo quedan los créditos. */
export const inCredits = ({ position, duration }: { position: number; duration: number }) =>
  position / duration >= FINISHED_AT;

export interface Progress {
  videoId: string;
  episode?: string;
  position: number;
  duration: number;
}

export function recordProgress(
  library: Library,
  title: Title,
  progress: Progress,
  now: Date,
): Library {
  const known = viewingOf(entryOf(library, title), progress.videoId);
  const finished = inCredits(progress);
  if (!known && !finished && progress.position < STARTED_AFTER) return library;
  const viewing: Viewing = { ...progress, finished, at: now.toISOString() };
  return changeEntry(library, title, (entry) => ({
    ...entry,
    viewings: [viewing, ...entry.viewings.filter((it) => it.videoId !== viewing.videoId)],
  }));
}

/** Lo quita de «Seguir viendo» sin tocar su historial, o lo devuelve. */
export function setDismissed(
  library: Library,
  title: Title,
  dismissed: boolean,
  now: Date,
): Library {
  return changeEntry(library, title, (entry) => ({
    ...entry,
    dismissedAt: dismissed ? now.toISOString() : undefined,
  }));
}

export function forgetViewings(library: Library, title: Title): Library {
  return changeEntry(library, title, (entry) => ({ ...entry, viewings: [] }));
}

/** Borra todo lo visto. Lo guardado, las calificaciones y las listas se quedan. */
export function clearHistory(library: Library): Library {
  return viewedEntries(library).reduce(
    (current, { title }) => forgetViewings(current, title),
    library,
  );
}

export function viewingOf(entry: Entry | undefined, videoId: string): Viewing | undefined {
  return entry?.viewings.find((viewing) => viewing.videoId === videoId);
}

/** Segundo desde el que seguir, o `undefined` si toca verlo desde el principio. */
export function resumePoint(viewing: Viewing | undefined): number | undefined {
  return viewing && !viewing.finished && viewing.position >= STARTED_AFTER
    ? viewing.position
    : undefined;
}

/**
 * El video que toca: el que se quedó a medias, o el que sigue al último visto.
 * `videos` va en el orden de la serie.
 */
export function nextVideo<T extends { id: string }>(
  videos: T[],
  entry: Entry | undefined,
): T | undefined {
  const last = entry?.viewings[0];
  const index = videos.findIndex(({ id }) => id === last?.videoId);
  if (!last || index < 0) return videos[0];
  return last.finished ? (videos[index + 1] ?? videos[index]) : videos[index];
}

/** El episodio que sigue a uno. Los especiales y lo que no se ha estrenado no cuentan. */
export function followingVideo<
  T extends { id: string; season?: number | undefined; released?: string | undefined },
>(videos: T[], id: string, now: Date): T | undefined {
  const index = videos.findIndex((video) => video.id === id);
  const next = index < 0 ? undefined : videos[index + 1];
  if (!next || (videos[index]!.season && !next.season)) return undefined;
  return next.released && Date.parse(next.released) > now.getTime() ? undefined : next;
}

const newestFirst = (date: (entry: Entry) => string | undefined) => (a: Entry, b: Entry) =>
  (date(b) ?? "").localeCompare(date(a) ?? "");

export function savedEntries({ entries }: Library): Entry[] {
  return Object.values(entries)
    .filter(({ savedAt }) => savedAt !== undefined)
    .sort(newestFirst(({ savedAt }) => savedAt));
}

export function followedEntries({ entries }: Library): Entry[] {
  return Object.values(entries)
    .filter(({ followedAt }) => followedAt !== undefined)
    .sort(newestFirst(({ followedAt }) => followedAt));
}

export function viewedEntries({ entries }: Library): Entry[] {
  return Object.values(entries)
    .filter(({ viewings }) => viewings.length > 0)
    .sort(newestFirst(({ viewings }) => viewings[0]?.at));
}

/** Lo que se dejó a medias, menos lo que la persona quitó después de verlo. */
export function startedEntries(library: Library): Entry[] {
  return viewedEntries(library).filter(
    ({ viewings, dismissedAt }) =>
      resumePoint(viewings[0]) !== undefined && !(dismissedAt && dismissedAt >= viewings[0]!.at),
  );
}

export function ratedEntries({ entries }: Library): Entry[] {
  return Object.values(entries)
    .filter(({ rating }) => rating !== undefined)
    .sort(
      (a, b) => b.rating! - a.rating! || newestFirst(({ ratedAt }) => ratedAt)(a, b),
    );
}

export function listEntries({ entries }: Library, list: List): Entry[] {
  return list.keys.flatMap((key) => entries[key] ?? []);
}

export function createList(library: Library, id: string, name: string): Library {
  return { ...library, lists: [...library.lists, { id, name: name.trim(), keys: [] }] };
}

export function renameList(library: Library, id: string, name: string): Library {
  return changeList(library, id, (list) => ({ ...list, name: name.trim() }));
}

export function deleteList(library: Library, id: string): Library {
  return prune({ ...library, lists: library.lists.filter((list) => list.id !== id) });
}

export function setListed(library: Library, id: string, title: Title, listed: boolean): Library {
  const key = keyOf(title);
  const changed = changeList(library, id, (list) => ({
    ...list,
    keys: [...list.keys.filter((it) => it !== key), ...(listed ? [key] : [])],
  }));
  return changeEntry(changed, title, (entry) => entry);
}

function changeList(library: Library, id: string, change: (list: List) => List): Library {
  return {
    ...library,
    lists: library.lists.map((list) => (list.id === id ? change(list) : list)),
  };
}
