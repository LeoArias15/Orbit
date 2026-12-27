import { describe, expect, it } from "vitest";
import {
  type Title,
  dayKey,
  emptyLibrary,
  followedEntries,
  monthWeeks,
  recordProgress,
  releaseDate,
  releasedSince,
  setFollowed,
  setRating,
  yearSummary,
  yearsOf,
} from "../src";

const title = (id: string, genres: string[], type = "movie"): Title => ({
  id,
  type,
  name: id,
  genres,
});

describe("calendario", () => {
  it("una serie seguida se queda aunque no se haya visto nada", () => {
    const library = setFollowed(emptyLibrary, title("s", [], "series"), true, new Date());
    expect(followedEntries(library)).toHaveLength(1);
    expect(setFollowed(library, title("s", [], "series"), false, new Date())).toEqual(emptyLibrary);
  });

  it("una fecha sin hora es ese mismo día aquí, esté donde esté la computadora", () => {
    expect(dayKey(releaseDate({ released: "2026-12-27T00:00:00.000Z" })!)).toBe("2026-12-27");
    expect(releaseDate({ released: "pronto" })).toBeUndefined();
    expect(releaseDate({})).toBeUndefined();
  });

  it("solo avisa de lo que salió desde la última vez", () => {
    const videos = ["2026-12-20T12:00:00Z", "2026-12-26T12:00:00Z", "2027-01-02T12:00:00Z"].map(
      (released, index) => ({ id: String(index), released }),
    );
    const since = new Date("2026-12-25T00:00:00Z");
    const found = releasedSince(videos, since, new Date("2026-12-27T12:00:00Z"));
    expect(found.map(({ id }) => id)).toEqual(["1"]);
  });

  it("completa las semanas del mes de lunes a domingo", () => {
    const weeks = monthWeeks(2026, 11);
    expect(weeks).toHaveLength(5);
    expect(dayKey(weeks[0]![0]!)).toBe("2026-11-30");
    expect(dayKey(weeks.at(-1)![6]!)).toBe("2027-01-03");
  });
});

describe("tu año", () => {
  const see = (library: typeof emptyLibrary, it: Title, videoId: string, at: string, hours: number) =>
    recordProgress(
      library,
      it,
      {
        videoId,
        position: hours * 3600,
        duration: 2 * 3600,
        ...(it.type === "series" && { episode: videoId }),
      },
      new Date(at),
    );

  it("suma solo lo de ese año", () => {
    const [risa, serie, vieja] = [
      title("risa", ["Comedy"]),
      title("serie", ["Drama"], "series"),
      title("vieja", ["Drama"]),
    ];
    let library = see(emptyLibrary, vieja, "v", "2025-06-10T12:00:00Z", 2);
    library = see(library, risa, "r", "2026-03-10T12:00:00Z", 2);
    library = see(library, serie, "e1", "2026-05-10T12:00:00Z", 2);
    library = see(library, serie, "e2", "2026-05-11T12:00:00Z", 1);
    library = setRating(library, risa, 9, new Date("2026-03-11T12:00:00Z"));
    expect(yearsOf(library)).toEqual([2026, 2025]);
    const summary = yearSummary(library, 2026);
    expect(summary).toMatchObject({ seconds: 5 * 3600, movies: 1, episodes: 1 });
    expect([summary.months[2], summary.months[4]]).toEqual([2 * 3600, 3 * 3600]);
    expect(summary.genres.map(({ genre }) => genre)).toEqual(["Drama", "Comedia"]);
    expect(summary.top[0]?.entry.title.name).toBe("serie");
    expect(summary.rated.map((it) => it.title.name)).toEqual(["risa"]);
    expect(summary.first?.title.name).toBe("risa");
  });

  it("un año sin nada queda en ceros", () => {
    expect(yearSummary(emptyLibrary, 2026)).toMatchObject({ seconds: 0, top: [], first: undefined });
  });
});
