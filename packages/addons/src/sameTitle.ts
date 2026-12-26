import type { MetaPreview } from "./schemas";

export type TitleIdentity = Pick<MetaPreview, "id" | "type" | "name" | "imdb_id" | "releaseInfo">;

/** Los catálogos no siempre coinciden en el año de estreno. */
const YEAR_MARGIN = 1;

const isImdbId = (value: string | undefined): value is string =>
  value !== undefined && /^tt\d+$/.test(value);

export function imdbIdOf({ id, imdb_id }: TitleIdentity): string | undefined {
  return [imdb_id, id].find(isImdbId);
}

function plainName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function yearOf({ releaseInfo }: TitleIdentity): number | undefined {
  const year = /\d{4}/.exec(releaseInfo ?? "")?.[0];
  return year === undefined ? undefined : Number(year);
}

/**
 * Con identificador común manda él. Sin él hacen falta el nombre y el año: solo
 * con el nombre se confundiría una película con su nueva versión.
 */
export function isSameTitle(a: TitleIdentity, b: TitleIdentity): boolean {
  if (a.type !== b.type) return false;
  const ids = [imdbIdOf(a), imdbIdOf(b)];
  if (ids[0] && ids[1]) return ids[0] === ids[1];
  const [yearA, yearB] = [yearOf(a), yearOf(b)];
  const name = plainName(a.name);
  return (
    name !== "" &&
    name === plainName(b.name) &&
    yearA !== undefined &&
    yearB !== undefined &&
    Math.abs(yearA - yearB) <= YEAR_MARGIN
  );
}
