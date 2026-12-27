import { expect, it } from "vitest";
import { Platforms } from "../src";

const key = process.env.TMDB_API_KEY?.trim();

/** Pregunta a TMDB de verdad. Solo corre donde está la clave, y nunca la muestra. */
const fetchTmdb = async (path: string, params: Record<string, string>) => {
    const query = new URLSearchParams(params);
    const token = key!.startsWith("ey");
    if (!token) query.set("api_key", key!);
    const response = await fetch(`https://api.themoviedb.org/3/${path}?${query}`, {
      headers: token ? { authorization: `Bearer ${key}` } : {},
    }).catch(() => undefined);
    if (!response?.ok) throw new Error(`TMDB respondió ${response?.status ?? "sin conexión"}`);
    return response.json();
};

it.runIf(key)("TMDB acepta la clave y responde con el formato esperado", async () => {
  const platforms = new Platforms(fetchTmdb);
  const list = await platforms.list("MX");
  console.log(list.map((it) => `${it.name} ${JSON.stringify(it.providers)}`).join("\n"));
  expect(list.length).toBeGreaterThan(4);
  expect(list.every(({ logo }) => logo)).toBe(true);
  for (const platform of list) {
    const counts = await Promise.all([
      platforms.titles(platform, "movie", "popular"),
      platforms.titles(platform, "movie", "recent"),
      platforms.titles(platform, "series", "popular"),
      platforms.titles(platform, "series", "recent"),
    ]);
    console.log(platform.name, counts.map((it) => `${it.length} ${it[0]?.name}`).join(" · "));
    expect(counts.flat().length).toBeGreaterThan(0);
  }
  const funny = await platforms.best("movie", ["Comedia"], 120);
  expect(funny.length).toBeGreaterThan(5);
  expect(funny.every(({ genres }) => genres?.includes("Comedia"))).toBe(true);
  const [first] = await platforms.titles(list[0]!, "movie", "popular");
  const identified = await platforms.identify(first!);
  expect(identified.id).toMatch(/^tt\d+$/);
  const offer = await platforms.offer(identified, "MX");
  expect(offer.platforms.map(({ id }) => id)).toContain(list[0]!.id);
  expect(offer.url).toMatch(/^https:/);

  const countries = await platforms.countries();
  expect(countries).toEqual(expect.arrayContaining(["MX", "ES", "AR", "US"]));
  // El mismo servicio no tiene lo mismo en otro país.
  const [spanish] = await platforms.list("ES");
  const there = await platforms.titles(spanish!, "movie", "popular");
  const here = await platforms.titles(list[0]!, "movie", "popular");
  expect(there.map(({ id }) => id)).not.toEqual(here.map(({ id }) => id));
  const dune = await platforms.overview({ type: "movie", id: "tt1160419" });
  expect(dune).toMatch(/ (de|la|el) /);

  // Con los nombres y años que escribe Letterboxd.
  const films = await Promise.all([
    platforms.film("Alien", 1979),
    platforms.film("The Good, the Bad and the Ugly", 1966),
    platforms.film("Pan's Labyrinth", 2006),
    platforms.film("Parasite", 2019),
    platforms.film("Roma", 2018),
  ]);
  expect(films.map((it) => it?.title.id)).toEqual([
    "tt0078748",
    "tt0060196",
    "tt0457430",
    "tt6751668",
    "tt6155172",
  ]);
  expect(films[2]?.title.name).toBe("El laberinto del fauno");
  expect(films[0]?.minutes).toBeGreaterThan(100);
  expect(await platforms.film("Una película que no existe 4821", 1999)).toBeUndefined();
}, 60_000);

it.runIf(key)("TMDB encuentra títulos por su descripción", async () => {
  const related = await new Platforms(fetchTmdb).related("carros en Tokio");
  expect(related?.labels).toEqual(["carros", "Tokio"]);
  expect(related?.items.map(({ id }) => id)).toContain("tmdb:9615");
});
