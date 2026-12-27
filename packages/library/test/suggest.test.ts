import { describe, expect, it } from "vitest";
import {
  genreNames,
  type Candidate,
  type Library,
  type Title,
  emptyLibrary,
  genresOf,
  minutesOf,
  recordProgress,
  setRating,
  setSaved,
  suggest,
} from "../src";

const now = new Date("2026-12-27T00:00:00.000Z");
const movie = (id: string, genre: string, more: Partial<Candidate> = {}): Candidate & Title =>
  ({ id, type: "movie", name: id, genres: [genre], runtime: "90 min", ...more }) as never;
const names = (candidates: Candidate[], library: Library, wish: Parameters<typeof suggest>[2]) =>
  suggest(candidates, library, wish).map(({ title }) => title.name);

describe("géneros y duración", () => {
  it("nombra en español los que conoce, sin repetir, y deja los demás", () => {
    expect(genreNames(["Action", "Sci-Fi", "Acción", "Short"])).toEqual([
      "Acción",
      "Ciencia ficción",
      "Short",
    ]);
  });

  it("entiende los géneros en los dos idiomas", () => {
    expect(genresOf({ genres: ["Sci-Fi", "Ciencia ficción", "Comedy", "Otro"] })).toEqual([
      "Ciencia ficción",
      "Comedia",
    ]);
  });

  it("lee la duración como la escriben los Add-ons", () => {
    expect(["1h 35min", "95 min", "2h", "PT1H5M", "95", "larga", undefined].map(minutesOf)).toEqual(
      [95, 95, 120, 65, 95, undefined, undefined],
    );
  });
});

describe("¿qué veo hoy?", () => {
  it("respeta el tiempo y el humor", () => {
    const all = [
      movie("corta", "Comedy"),
      movie("larga", "Comedy", { runtime: "2h 40min" }),
      movie("miedo", "Horror"),
    ];
    expect(names(all, emptyLibrary, { mood: "laugh", minutes: 120 })).toEqual(["corta"]);
    expect(names(all, emptyLibrary, { mood: "laugh" })).toEqual(["corta", "larga"]);
    expect(names(all, emptyLibrary, { mood: "any" })).toHaveLength(3);
  });

  it("pone antes el género que la persona califica mejor", () => {
    let library = setRating(emptyLibrary, movie("vista", "Horror"), 10, now);
    library = setRating(library, movie("otra", "Comedy"), 2, now);
    const all = [movie("risa", "Comedia"), movie("susto", "Terror"), movie("drama", "Drama")];
    const [first, , last] = suggest(all, library, { mood: "any" });
    expect(first).toMatchObject({
      title: { name: "susto" },
      reason: { kind: "genre", genre: "Terror" },
    });
    expect(last?.title.name).toBe("risa");
  });

  it("no repite lo que ya vio o calificó, y adelanta lo que tenía por ver", () => {
    const [vista, guardada, nueva] = ["vista", "guardada", "nueva"].map((id) => movie(id, "Drama"));
    let library = recordProgress(
      emptyLibrary,
      vista!,
      { videoId: "v", position: 99, duration: 100 },
      now,
    );
    library = setSaved(library, guardada!, true, now);
    expect(names([nueva!, vista!, guardada!, nueva!], library, { mood: "any" })).toEqual([
      "guardada",
      "nueva",
    ]);
  });
});
