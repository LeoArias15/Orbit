/** Cada género con los nombres que le dan los Add-ons, en minúsculas y sin acentos. */
const names = {
  Acción: ["accion", "action", "action & adventure"],
  Animación: ["animacion", "animation", "anime"],
  Aventura: ["aventura", "adventure"],
  Bélica: ["belica", "war", "war & politics"],
  "Ciencia ficción": ["ciencia ficcion", "sci-fi", "science fiction", "sci-fi & fantasy"],
  Comedia: ["comedia", "comedy"],
  Crimen: ["crimen", "crime"],
  Documental: ["documental", "documentary"],
  Drama: ["drama"],
  Familia: ["familia", "familiar", "family", "kids"],
  Fantasía: ["fantasia", "fantasy"],
  Historia: ["historia", "history"],
  Misterio: ["misterio", "mystery"],
  Música: ["musica", "music", "musical"],
  Romance: ["romance"],
  Suspenso: ["suspenso", "suspense", "thriller"],
  Terror: ["terror", "horror"],
  Western: ["western"],
} as const;

export type Genre = keyof typeof names;

const known = new Map<string, Genre>(
  Object.entries(names).flatMap(([genre, all]) => all.map((name) => [name, genre as Genre] as const)),
);

const plain = (name: string) =>
  name.trim().toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "");

/** Los mismos géneros, en español los que Orbit conoce. */
export const genreNames = (genres: string[] = []): string[] => [
  ...new Set(genres.map((name) => known.get(plain(name)) ?? name)),
];

/** Los géneros de un título con un solo nombre, vengan en el idioma que vengan. */
export function genresOf({ genres = [] }: { genres?: string[] | undefined }): Genre[] {
  return [...new Set(genres.flatMap((name) => known.get(plain(name)) ?? []))];
}
