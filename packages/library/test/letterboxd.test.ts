import { describe, expect, it } from "vitest";
import {
  type Title,
  addFilms,
  emptyLibrary,
  entryOf,
  parseCsv,
  parseLibrary,
  readLetterboxd,
  recordProgress,
  setRating,
  yearSummary,
  yearsOf,
} from "../src";

const files = {
  "watched.csv":
    "Date,Name,Year,Letterboxd URI\n2020-01-02,Alien,1979,https://boxd.it/a\n2020-01-02,\"Good, the Bad and the \"\"Ugly\"\", The\",1966,https://boxd.it/b\n",
  "diary.csv":
    "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\r\n2024-03-06,Alien,1979,https://boxd.it/x,4.5,,,2024-03-05\r\n2023-03-06,Alien,1979,https://boxd.it/y,4,,,2023-03-05\r\n",
  "ratings.csv": "Date,Name,Year,Letterboxd URI,Rating\n2024-03-06,Alien,1979,https://boxd.it/a,4.5\n",
  "watchlist.csv":
    "Date,Name,Year,Letterboxd URI\n2025-05-05,Paprika,2006,https://boxd.it/c\n2025-05-05,Sin año,,https://boxd.it/d\n",
};
const title = (id: string): Title => ({ id, name: id, type: "movie", genres: ["Terror"] });

describe("Letterboxd", () => {
  it("lee comillas, comas y saltos de línea dentro de un campo", () => {
    expect(parseCsv('a,b\n"1,""2""\n3",4\n\n')).toEqual([{ a: '1,"2"\n3', b: "4" }]);
    expect(parseCsv("")).toEqual([]);
  });

  it("junta los archivos en una película por título", () => {
    const films = readLetterboxd(files);
    expect(films.map(({ name, year }) => [name, year])).toEqual([
      ["Alien", 1979],
      ['Good, the Bad and the "Ugly", The', 1966],
      ["Paprika", 2006],
      ["Sin año", undefined],
    ]);
    expect(films[0]!.rating?.value).toBe(9);
    expect(films[0]!.watched?.undated).toBe(false);
    expect(new Date(films[0]!.watched!.date).getFullYear()).toBe(2024);
    expect(films[1]!.watched?.undated).toBe(true);
    expect(films[2]!.savedAt).toBeDefined();
    expect(readLetterboxd({})).toEqual([]);
  });

  it("se suma a la biblioteca, y lo que no tiene fecha no cuenta en el resumen del año", () => {
    const [alien, ugly, paprika] = readLetterboxd(files);
    const library = addFilms(emptyLibrary, [
      { film: alien!, title: title("tt1"), minutes: 117 },
      { film: ugly!, title: title("tt2"), minutes: undefined },
      { film: paprika!, title: title("tt3"), minutes: 90 },
    ]);
    expect(parseLibrary(JSON.stringify(library))).toEqual(library);
    expect(yearsOf(library)).toEqual([2024]);
    expect(yearSummary(library, 2024)).toMatchObject({ movies: 1, seconds: 117 * 60 });
    expect(yearSummary(library, 2020).movies).toBe(0);
    expect(entryOf(library, title("tt3"))?.viewings).toEqual([]);
  });

  it("no cambia lo que ya había, ni al importar dos veces", () => {
    const [alien] = readLetterboxd(files);
    const now = new Date("2026-12-26T00:00:00Z");
    const progress = { videoId: "tt1", position: 600, duration: 6000 };
    let library = setRating(emptyLibrary, title("tt1"), 3, now);
    library = recordProgress(library, title("tt1"), progress, now);
    const found = [{ film: alien!, title: { ...title("tt1"), name: "Otro" }, minutes: 117 }];
    expect(addFilms(library, found)).toEqual(library);
    const imported = addFilms(emptyLibrary, found);
    expect(addFilms(imported, found)).toEqual(imported);
  });
});
