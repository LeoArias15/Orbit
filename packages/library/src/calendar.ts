export interface Episode {
  id: string;
  season?: number | undefined;
  episode?: number | undefined;
  released?: string | undefined;
}

/**
 * Cuándo sale un episodio. La medianoche exacta en UTC es una fecha sin hora: en
 * México caería en el día anterior.
 */
export function releaseDate({ released }: Pick<Episode, "released">): Date | undefined {
  const date = new Date(released ?? "");
  if (Number.isNaN(date.getTime())) return undefined;
  return date.getTime() % 86_400_000 === 0
    ? new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
    : date;
}

/** Los que salieron después de `since` y hasta ahora. */
export function releasedSince<T extends Episode>(videos: T[], since: Date, now: Date): T[] {
  return videos.filter((video) => {
    const date = releaseDate(video);
    return date && date > since && date <= now;
  });
}

export const dayKey = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");

/** Las semanas de un mes, de lunes a domingo, con los días vecinos que las completan. */
export function monthWeeks(year: number, month: number): Date[][] {
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  return Array.from({ length: Math.ceil((offset + days) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => new Date(year, month, week * 7 + day - offset + 1)),
  );
}
