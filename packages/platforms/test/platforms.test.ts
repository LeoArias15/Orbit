import { describe, expect, it } from "vitest";
import { type FetchTmdb, Platforms, cardImage, platformOf, searchUrl, understand } from "../src";

const answers: Record<string, unknown> = {
  "watch/providers/movie": {
    results: [
      { provider_id: 8, provider_name: "Netflix", logo_path: "/n.jpg" },
      { provider_id: 119, provider_name: "Amazon Prime Video" },
      { provider_id: 1, provider_name: "Otra" },
    ],
  },
  "watch/providers/regions": { results: [{ iso_3166_1: "ES" }, { iso_3166_1: "MX" }] },
  "watch/providers/tv": { results: [{ provider_id: 8, provider_name: "Netflix" }] },
  "discover/movie": {
    results: [
      { id: 7, title: "Uno", release_date: "2024-05-01", poster_path: "/a.jpg", overview: "", genre_ids: [35, 1], vote_average: 7.46 },
      { id: 8, release_date: "" },
    ],
  },
  "movie/7/external_ids": { imdb_id: "tt0000007" },
  "tv/9/external_ids": { imdb_id: null },
  "find/tt0000007": { movie_results: [{ id: 7 }], tv_results: [] },
  "movie/7/watch/providers": {
    results: {
      MX: {
        link: "https://www.themoviedb.org/movie/7/watch?locale=MX",
        flatrate: [{ provider_id: 8 }],
        rent: [{ provider_id: 119 }],
      },
    },
  },
  "tv/9/watch/providers": { results: {} },
};

function client() {
  const asked: { path: string; params: Record<string, string> }[] = [];
  const fetch: FetchTmdb = async (path, params) => {
    asked.push({ path, params });
    return answers[path];
  };
  return { asked, platforms: new Platforms(fetch, () => new Date("2026-12-27T00:00:00Z")) };
}

describe("Platforms", () => {
  it("muestra solo las que hay en el país, con su identificador de cada tipo", async () => {
    const list = await client().platforms.list("MX");
    expect(list.map(({ name, country, providers }) => ({ name, country, providers }))).toEqual([
      { name: "Netflix", country: "MX", providers: { movie: 8, series: 8 } },
      { name: "Prime Video", country: "MX", providers: { movie: 119 } },
    ]);
  });

  it("convierte los títulos y deja fuera los que no tienen nombre", async () => {
    const { platforms } = client();
    const [netflix] = await platforms.list("MX");
    expect(await platforms.titles(netflix!, "movie", "popular")).toEqual([
      {
        id: "tmdb:7",
        type: "movie",
        name: "Uno",
        poster: "https://image.tmdb.org/t/p/w342/a.jpg",
        background: undefined,
        description: undefined,
        releaseInfo: "2024",
        genres: ["Comedia"],
        imdbRating: "7.5",
      },
    ]);
  });

  it("en los recientes no pide lo que aún no se estrena", async () => {
    const { asked, platforms } = client();
    const [netflix] = await platforms.list("MX");
    await platforms.titles(netflix!, "movie", "recent");
    expect(asked.at(-1)!.params).toMatchObject({
      sort_by: "primary_release_date.desc",
      "primary_release_date.lte": "2026-12-27",
      watch_region: "MX",
      with_watch_providers: "8",
    });
  });

  it("recomienda por género y duración, sin decir para quién", async () => {
    const { asked, platforms } = client();
    expect(await platforms.best("movie", ["Comedia", "Terror"], 90)).toHaveLength(1);
    expect(asked.at(-1)!.params).toMatchObject({
      with_genres: "35|27",
      "with_runtime.lte": "90",
    });
    expect(await platforms.best("series", ["Terror"])).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  it("da el icono de cada una y sus imágenes en tamaño de tarjeta", async () => {
    const list = await client().platforms.list("MX");
    expect(list.map(({ logo }) => logo)).toEqual([
      "https://image.tmdb.org/t/p/w154/n.jpg",
      undefined,
    ]);
    expect(cardImage("https://image.tmdb.org/t/p/w1280/a.jpg")).toMatch(/\/w300\/a.jpg$/);
  });

  it("pregunta por el país que se le pide", async () => {
    const { asked, platforms } = client();
    const [netflix] = await platforms.list("ES");
    await platforms.titles(netflix!, "movie", "popular");
    expect(asked.map(({ params }) => params.watch_region)).toEqual(["ES", "ES", "ES"]);
    expect(await platforms.countries()).toEqual(["ES", "MX"]);
  });

  it("da la sinopsis en español, aunque solo esté en la de España", async () => {
    const overviews: Record<string, string> = { "es-MX": "", "es-ES": "Un robot." };
    const platforms = new Platforms(async (_path, { language }) => ({
      movie_results: [{ id: 7, overview: overviews[language!] }],
      tv_results: [],
    }));
    expect(await platforms.overview({ type: "movie", id: "tt0000007" })).toBe("Un robot.");
    expect(await platforms.overview({ type: "series", id: "tt0000007" })).toBeUndefined();
    expect(await platforms.overview({ type: "movie", id: "propio" })).toBeUndefined();
  });

  it("no pregunta por un tipo que la plataforma no ofrece", async () => {
    const { asked, platforms } = client();
    const prime = (await platforms.list("MX"))[1]!;
    const before = asked.length;
    expect(await platforms.titles(prime, "series", "popular")).toEqual([]);
    expect(asked).toHaveLength(before);
  });

  it("encuentra una película por su nombre en inglés, y si hay duda no la da", async () => {
    const results = [
      { id: 1, title: "Roma", release_date: "1972-03-16" },
      { id: 2, title: "Roma", release_date: "2018-08-25" },
      { id: 3, title: "Roma, ciudad", release_date: "2018-01-01" },
      { id: 4, title: "Dogs", original_title: "Perros", release_date: "2000-06-16" },
    ];
    const platforms = new Platforms(async (path) =>
      path === "search/movie"
        ? { results }
        : { id: 2, title: "Roma", imdb_id: "tt6155172", runtime: 135, genres: [{ id: 18 }] },
    );
    expect(await platforms.film("Roma", 2018)).toMatchObject({
      title: { id: "tt6155172", type: "movie", name: "Roma", genres: ["Drama"] },
      minutes: 135,
    });
    expect(await platforms.film("perros", 2001)).toBeDefined();
    expect(await platforms.film("Roma")).toBeUndefined();
    expect(await platforms.film("Roma", 1990)).toBeUndefined();
  });

  it("busca el identificador de IMDb, y sin él deja el título igual", async () => {
    const { platforms } = client();
    const movie = { id: "tmdb:7", type: "movie", name: "Uno" } as never;
    const series = { id: "tmdb:9", type: "series", name: "Dos" } as never;
    expect(await platforms.identify(movie)).toMatchObject({ id: "tt0000007", name: "Uno" });
    expect(await platforms.identify(series)).toBe(series);
  });

  it("dice dónde está un título, sin contar lo que solo se renta", async () => {
    const { platforms } = client();
    const offer = await platforms.offer({ type: "movie", id: "tt0000007" }, "MX");
    expect(offer.platforms.map(({ name }) => name)).toEqual(["Netflix"]);
    expect(offer.url).toContain("themoviedb.org");
    const nowhere = { platforms: [], url: undefined };
    expect(await platforms.offer({ type: "movie", id: "tt0000007" }, "ES")).toEqual(nowhere);
    expect(await platforms.offer({ type: "series", id: "tmdb:9" }, "MX")).toEqual(nowhere);
    expect(await platforms.offer({ type: "channel", id: "x" }, "MX")).toEqual(nowhere);
  });
});

describe("enlaces", () => {
  it("reconoce la página de un título en su plataforma", () => {
    expect(platformOf("https://www.netflix.com/title/1")?.name).toBe("Netflix");
    expect(platformOf("https://www.netflix.com/")).toBeUndefined();
    expect(platformOf("https://netflix.com.example.org/title/1")).toBeUndefined();
  });

  it("busca con el título completo", () => {
    expect(searchUrl("netflix", "¿Qué & cómo?")).toBe(
      "https://www.netflix.com/search?q=%C2%BFQu%C3%A9%20%26%20c%C3%B3mo%3F",
    );
    expect(searchUrl("vix", "Uno")).toBeUndefined();
  });
});

describe("buscar por descripción", () => {
  const labels = (text: string) => understand(text).ideas.map(({ label }) => label);

  it("reconoce temas, lugares, géneros y países, en singular o en plural", () => {
    expect(labels("carros en Tokio")).toEqual(["carros", "Tokio"]);
    expect(understand("cars in Tokyo").ideas).toMatchObject([
      { keywords: ["car race", "street race", "sports car", "car"] },
      { keywords: ["tokyo, japan"] },
    ]);
    expect(labels("comedias románticas en París")).toEqual(["comedias", "románticas", "París"]);
    expect(understand("series coreanas de zombies")).toMatchObject({
      type: "series",
      ideas: [{ origin: "KR" }, { keywords: ["zombie", "zombie apocalypse"] }],
    });
  });

  it("prefiere la expresión más larga", () => {
    expect(labels("carreras de carros")).toEqual(["carreras de carros"]);
    expect(labels("asesinos en serie")).toEqual(["asesinos en serie"]);
  });

  it("no confunde un nombre con una descripción", async () => {
    const platforms = new Platforms(() => Promise.reject(new Error("No debe preguntar.")));
    expect(await platforms.related("Harry Potter")).toBeUndefined();
  });

  it("pone primero lo que tiene todas las ideas, y dice lo que no encontró", async () => {
    const ids: Record<string, number> = { "street race": 1, car: 2, "tokyo, japan": 3 };
    const title = (id: number, popularity: number) => ({ id, title: `T${id}`, popularity });
    const found: Record<string, object[]> = {
      "1,3": [title(10, 1)],
      "2,3": [title(11, 5), title(10, 1)],
      "1": [title(20, 90), { ...title(21, 95), title: "ヒーロー" }],
      "2": [title(10, 1)],
      "3": [title(30, 99), title(31, 98)],
    };
    const platforms = new Platforms(async (path, params) => {
      if (path === "search/keyword") {
        const id = ids[params.query!];
        const other = { id: 99, name: `${params.query} de otra cosa` };
        return { results: id ? [other, { id, name: params.query }] : [other] };
      }
      return { results: path === "discover/movie" ? (found[params.with_keywords!] ?? []) : [] };
    });
    const related = await platforms.related("carros rarísimos en Tokio");
    expect(related?.items.map(({ name }) => name)).toEqual(["T11", "T10"]);
    expect(related?.partial.map(({ name }) => name)).toEqual(["T20", "T30", "T31"]);
    expect(related).toMatchObject({ labels: ["carros", "Tokio"], unknown: ["rarísimos"] });
  });
});
