import { describe, expect, it } from "vitest";
import {
  type Library,
  type Title,
  createList,
  deleteList,
  clearHistory,
  emptyLibrary,
  entryOf,
  followingVideo,
  forgetViewings,
  listEntries,
  nextVideo,
  parseLibrary,
  ratedEntries,
  recordProgress,
  renameList,
  resumePoint,
  savedEntries,
  setListed,
  setDismissed,
  setRating,
  setSaved,
  startedEntries,
  viewedEntries,
  viewingOf,
} from "../src";

const title = (id: string, name = id): Title => ({ id, name, type: "movie" });
const at = (minute: number) => new Date(Date.UTC(2026, 11, 26, 20, minute));
const names = (entries: { title: Title }[]) => entries.map((entry) => entry.title.name);
const watch = (library: Library, id: string, position: number, minute = 0) =>
  recordProgress(library, title(id), { videoId: id, position, duration: 6000 }, at(minute));

describe("guardar y leer", () => {
  it("se lee igual que se guardó", () => {
    let library = setSaved(emptyLibrary, title("a"), true, at(0));
    library = setRating(library, title("a"), 9, at(1));
    library = watch(library, "a", 100);
    library = setListed(createList(library, "l1", "Terror"), "l1", title("a"), true);
    expect(parseLibrary(JSON.stringify(library))).toEqual(library);
  });

  it("sin nada guardado empieza vacía, pero no pisa una que no entiende", () => {
    expect(parseLibrary(null)).toEqual(emptyLibrary);
    expect(() => parseLibrary("{")).toThrow();
    expect(() => parseLibrary('{"version":2}')).toThrow();
  });
});

describe("por ver y calificaciones", () => {
  it("lo último que se guarda va primero", () => {
    let library = setSaved(emptyLibrary, title("a"), true, at(0));
    library = setSaved(library, title("b"), true, at(1));
    library = setSaved(library, title("a"), true, at(2));
    expect(names(savedEntries(library))).toEqual(["b", "a"]);
  });

  it("una calificación se cambia y se quita", () => {
    let library = setRating(emptyLibrary, title("a"), 7, at(0));
    library = setRating(library, title("b"), 9, at(1));
    expect(names(ratedEntries(library))).toEqual(["b", "a"]);
    library = setRating(library, title("a"), 10, at(2));
    expect(names(ratedEntries(library))).toEqual(["a", "b"]);
    library = setRating(library, title("a"), undefined, at(3));
    expect(entryOf(library, title("a"))).toBeUndefined();
  });

  it("quitar de una parte no borra las demás", () => {
    let library = setSaved(emptyLibrary, title("a"), true, at(0));
    library = setRating(library, title("a"), 8, at(0));
    library = setSaved(library, title("a"), false, at(1));
    expect(entryOf(library, title("a"))?.rating).toBe(8);
  });
});

describe("historial", () => {
  it("sigue donde se quedó", () => {
    const library = watch(emptyLibrary, "a", 4360);
    expect(resumePoint(viewingOf(entryOf(library, title("a")), "a"))).toBe(4360);
    expect(names(startedEntries(library))).toEqual(["a"]);
  });

  it("no cuenta un video que solo se abrió", () => {
    expect(watch(emptyLibrary, "a", 5)).toBe(emptyLibrary);
  });

  it("volver al principio también se recuerda", () => {
    const library = watch(watch(emptyLibrary, "a", 4000), "a", 5, 1);
    expect(resumePoint(entryOf(library, title("a"))?.viewings[0])).toBeUndefined();
    expect(names(viewedEntries(library))).toEqual(["a"]);
  });

  it("los créditos cuentan como vista", () => {
    expect(startedEntries(watch(emptyLibrary, "a", 5700))).toEqual([]);
    expect(names(viewedEntries(watch(emptyLibrary, "a", 5700)))).toEqual(["a"]);
  });

  it("lo último que se vio va primero y se puede olvidar", () => {
    let library = watch(watch(emptyLibrary, "a", 100, 0), "b", 100, 1);
    library = watch(library, "a", 200, 2);
    expect(names(viewedEntries(library))).toEqual(["a", "b"]);
    expect(names(viewedEntries(forgetViewings(library, title("a"))))).toEqual(["b"]);
  });

  it("borrar el historial deja lo calificado", () => {
    let library = watch(watch(emptyLibrary, "a", 100, 0), "b", 100, 1);
    library = clearHistory(setRating(library, title("a"), 9, at(2)));
    expect(viewedEntries(library)).toEqual([]);
    expect(entryOf(library, title("a"))).toMatchObject({ rating: 9 });
  });

  it("quitar de «Seguir viendo» conserva el historial, y verlo otra vez lo devuelve", () => {
    const seen = setRating(watch(emptyLibrary, "a", 100, 0), title("a"), 9, at(0));
    const removed = setDismissed(seen, title("a"), true, at(1));
    expect(startedEntries(removed)).toEqual([]);
    expect(names(viewedEntries(removed))).toEqual(["a"]);
    expect(entryOf(removed, title("a"))).toMatchObject({ rating: 9 });
    expect(names(startedEntries(setDismissed(removed, title("a"), false, at(2))))).toEqual(["a"]);
    expect(names(startedEntries(watch(removed, "a", 200, 3)))).toEqual(["a"]);
  });

  it("en una serie propone el episodio a medias o el siguiente", () => {
    const videos = [{ id: "1" }, { id: "2" }, { id: "3" }];
    const see = (library: Library, videoId: string, position: number, minute: number) =>
      recordProgress(library, title("s"), { videoId, position, duration: 1000 }, at(minute));
    const next = (library: Library) => nextVideo(videos, entryOf(library, title("s")))?.id;

    expect(next(emptyLibrary)).toBe("1");
    let library = see(emptyLibrary, "1", 990, 0);
    expect(next(library)).toBe("2");
    library = see(library, "2", 400, 1);
    expect(next(library)).toBe("2");
    expect(next(see(library, "3", 990, 2))).toBe("3");
    expect(nextVideo([], undefined)).toBeUndefined();
  });

  it("tras un episodio va el siguiente que ya se estrenó, nunca un especial", () => {
    const videos = [
      { id: "1", season: 1, released: "2026-12-01T00:00:00.000Z" },
      { id: "2", season: 2 },
      { id: "3", season: 2, released: "2027-01-05T00:00:00.000Z" },
      { id: "4", season: 2 },
      { id: "extra", season: 0 },
    ];
    const next = (id: string) => followingVideo(videos, id, at(0))?.id;
    expect(next("1")).toBe("2");
    expect(next("2")).toBeUndefined();
    expect(next("3")).toBe("4");
    expect(next("4")).toBeUndefined();
    expect(next("otro")).toBeUndefined();
  });
});

describe("listas", () => {
  it("se crean, se llenan, se renombran y se borran", () => {
    let library = createList(emptyLibrary, "l1", " Terror ");
    library = setListed(library, "l1", title("a"), true);
    library = setListed(library, "l1", title("b"), true);
    library = setListed(library, "l1", title("b"), true);
    expect(library.lists[0]?.name).toBe("Terror");
    expect(names(listEntries(library, library.lists[0]!))).toEqual(["a", "b"]);
    library = setListed(library, "l1", title("a"), false);
    expect(entryOf(library, title("a"))).toBeUndefined();
    library = renameList(library, "l1", "Miedo");
    expect(library.lists[0]).toMatchObject({ name: "Miedo", keys: ["movie b"] });
    expect(deleteList(library, "l1")).toEqual(emptyLibrary);
  });
});
