import { describe, expect, it } from "vitest";
import {
  type Addon,
  AddonClient,
  browsableCatalogs,
  searchableCatalogs,
  manifestSchema,
  metaSchema,
  normalizeAddonUrl,
  playableSource,
  resourceUrl,
  configureUrl,
  logoUrl,
  streamKind,
  streamSchema,
  subtitleArgs,
  webPage,
  subtitleUrl,
  supports,
  torrentHash,
  torrentSource,
  videosOf,
} from "../src";

const manifest = (fields: object = {}) =>
  manifestSchema.parse({
    id: "org.prueba",
    name: "Prueba",
    version: "1.0.0",
    types: ["movie"],
    resources: ["catalog", "meta", "stream"],
    catalogs: [],
    ...fields,
  });

const addon = (host: string, fields: object = {}): Addon => ({
  manifestUrl: `https://${host}/manifest.json`,
  manifest: manifest(fields),
});

/** Cliente que responde desde un mapa y apunta lo que se le pide. */
function fakeClient(answers: Record<string, unknown>) {
  const asked: string[] = [];
  const client = new AddonClient(async (url) => {
    asked.push(url);
    if (!(url in answers)) throw new Error("No responde");
    return answers[url];
  });
  return { client, asked };
}

describe("enlaces", () => {
  it.each([
    ["https://a.org/manifest.json", "https://a.org/manifest.json"],
    ["  stremio://a.org/x/manifest.json ", "https://a.org/x/manifest.json"],
    ["https://a.org", "https://a.org/manifest.json"],
    ["https://a.org/opciones=1/configure", "https://a.org/opciones=1/manifest.json"],
    ["https://a.org/manifest.json?clave=1", "https://a.org/manifest.json?clave=1"],
    ["http://127.0.0.1:7000/manifest.json", "http://127.0.0.1:7000/manifest.json"],
  ])("entiende %s", (input, expected) => {
    expect(normalizeAddonUrl(input)).toBe(expected);
  });

  it.each(["", "hola", "file:///etc/passwd", "javascript:alert(1)"])("rechaza «%s»", (input) => {
    expect(() => normalizeAddonUrl(input)).toThrow();
  });

  it("construye las direcciones del formato", () => {
    expect(
      resourceUrl("https://a.org/c/manifest.json?k=1", "catalog", "movie", "top", {
        genre: "Sci-Fi & más",
        skip: 100,
      }),
    ).toBe("https://a.org/c/catalog/movie/top/genre=Sci-Fi%20%26%20m%C3%A1s&skip=100.json?k=1");
    expect(resourceUrl("https://a.org/manifest.json", "stream", "series", "tt1:1:2")).toBe(
      "https://a.org/stream/series/tt1%3A1%3A2.json",
    );
    expect(configureUrl("https://a.org/c/manifest.json")).toBe("https://a.org/c/configure");
  });
});

describe("logos", () => {
  it.each([
    ["https://img.org/logo.png", "https://img.org/logo.png"],
    ["/static/logo.png", "https://a.org/static/logo.png"],
    ["data:image/png;base64,AA==", "data:image/png;base64,AA=="],
    ["file:///etc/passwd", undefined],
    ["", undefined],
    [undefined, undefined],
  ])("resuelve %s", (logo, expected) => {
    expect(logoUrl("https://a.org/c/manifest.json", logo)).toBe(expected);
  });
});

describe("a qué Add-on se pregunta", () => {
  it("hereda tipos y prefijos en la forma corta", () => {
    const short = manifest({ idPrefixes: ["tt"] });
    expect(supports(short, "stream", "movie", "tt1")).toBe(true);
    expect(supports(short, "stream", "movie", "yt1")).toBe(false);
    expect(supports(short, "stream", "series", "tt1")).toBe(false);
    expect(supports(short, "subtitles", "movie", "tt1")).toBe(false);
  });

  it("no hereda los prefijos en la forma completa", () => {
    const full = manifest({
      idPrefixes: ["tt"],
      resources: [{ name: "stream", types: ["series"] }],
    });
    expect(supports(full, "stream", "series", "otro:1")).toBe(true);
  });
});

describe("catálogos", () => {
  it("deja fuera los que solo sirven para buscar", () => {
    const catalogs = [
      { type: "movie", id: "top" },
      { type: "movie", id: "buscar", extra: [{ name: "search", isRequired: true }] },
      { type: "movie", id: "antiguo", extraRequired: ["search"] },
      {
        type: "movie",
        id: "genero",
        extra: [{ name: "genre", isRequired: true, options: ["Drama"] }],
      },
    ];
    expect(browsableCatalogs(manifest({ catalogs })).map(({ id }) => id)).toEqual([
      "top",
      "genero",
    ]);
  });

  it("pide la página siguiente y sabe cuándo hay más", async () => {
    const metas = Array.from({ length: 100 }, (_, index) => ({
      id: `tt${index}`,
      type: "movie",
      name: `Película ${index}`,
    }));
    const { client } = fakeClient({
      "https://a.org/catalog/movie/top.json": { metas },
      "https://a.org/catalog/movie/top/skip=100.json": { metas: metas.slice(0, 5) },
    });
    const a = addon("a.org", {
      catalogs: [{ type: "movie", id: "top", extra: [{ name: "skip" }] }],
    });
    const catalog = a.manifest.catalogs[0]!;
    expect((await client.catalog(a, catalog)).hasMore).toBe(true);
    const next = await client.catalog(a, catalog, 100);
    expect(next.items).toHaveLength(5);
    expect(next.hasMore).toBe(false);
  });

  it("descarta solo los títulos mal formados", async () => {
    const { client } = fakeClient({
      "https://a.org/catalog/movie/top.json": {
        metas: [
          { id: "1", type: "movie" },
          null,
          { id: "2", type: "movie", name: "Bien", imdbRating: 7.5, poster: null, releaseInfo: 1926 },
        ],
      },
    });
    const a = addon("a.org", { catalogs: [{ type: "movie", id: "top" }] });
    const { items } = await client.catalog(a, a.manifest.catalogs[0]!);
    expect(items).toMatchObject([
      { id: "2", name: "Bien", imdbRating: "7.5", poster: undefined, releaseInfo: "1926" },
    ]);
  });
});

describe("fichas y fuentes", () => {
  it("rechaza lo que no es un Add-on", async () => {
    const { client } = fakeClient({ "https://a.org/manifest.json": { hola: 1 } });
    await expect(client.inspect("https://a.org")).rejects.toThrow("formato");
  });

  it("usa la ficha de otro Add-on si el primero falla", async () => {
    const { client, asked } = fakeClient({
      "https://b.org/meta/movie/tt1.json": { meta: { id: "tt1", type: "movie", name: "Una" } },
    });
    const meta = await client.meta([addon("a.org"), addon("b.org")], "movie", "tt1");
    expect(meta?.name).toBe("Una");
    expect(asked).toHaveLength(2);
    expect(videosOf(meta!).map(({ id }) => id)).toEqual(["tt1"]);
  });

  it("reúne las fuentes aunque un Add-on esté caído", async () => {
    const { client } = fakeClient({
      "https://b.org/stream/movie/tt1.json": { streams: [{ url: "https://v.org/v.mp4" }] },
    });
    const found = await client.streams([addon("a.org"), addon("b.org")], "movie", "tt1");
    expect(found.results).toHaveLength(1);
    expect(found.failures).toMatchObject([{ message: "No responde" }]);
  });

  it("acepta episodios con «name» en lugar de «title»", () => {
    const meta = metaSchema.parse({
      id: "tt1",
      type: "series",
      name: "Serie",
      videos: [{ id: "tt1:1:1", name: "Piloto", season: 1, episode: 1 }],
    });
    expect(meta.videos[0]).toMatchObject({ title: "Piloto", season: 1 });
  });

  it.each([
    [{ url: "https://v.org/v.mp4" }, "direct"],
    [{ infoHash: "abc" }, "torrent"],
    [{ url: "magnet:?xt=urn:btih:abc" }, "torrent"],
    [{ ytId: "abc" }, "youtube"],
    [{ externalUrl: "https://otro.org" }, "external"],
    [{ url: "file:///etc/passwd" }, "unknown"],
  ])("clasifica %o como %s", (stream, kind) => {
    const parsed = streamSchema.parse(stream);
    expect(streamKind(parsed)).toBe(kind);
    expect(playableSource(parsed) !== undefined).toBe(kind === "direct");
  });

  it("solo ofrece páginas web seguras, y nunca un torrent como página", () => {
    const page = (stream: object) => webPage(streamSchema.parse(stream));
    expect(page({ externalUrl: "https://www.netflix.com/title/1" })).toBe(
      "https://www.netflix.com/title/1",
    );
    for (const externalUrl of ["http://a.org/", "stremio:///detail", "magnet:?xt=1", "file:///a"]) {
      expect(page({ externalUrl })).toBeUndefined();
    }
    expect(page({ infoHash: "a".repeat(40), externalUrl: "https://a.org/" })).toBeUndefined();
  });

  it("conserva las cabeceras que pide la fuente", () => {
    const stream = streamSchema.parse({
      url: "https://v.org/v.mp4",
      behaviorHints: { proxyHeaders: { request: { Referer: "https://v.org" } } },
    });
    expect(playableSource(stream)?.headers).toEqual({ Referer: "https://v.org" });
  });

  it("quita el servidor local de Stremio de los subtítulos", () => {
    const url = (value: string) => subtitleUrl({ id: "1", url: value, lang: "spa" });
    expect(url("http://127.0.0.1:11470/subtitles.vtt?from=https%3A%2F%2Fs.org%2Fa.srt")).toBe(
      "https://s.org/a.srt",
    );
    expect(url("https://s.org/a.srt")).toBe("https://s.org/a.srt");
    expect(url("http://127.0.0.1:11470/abc/3")).toBeUndefined();
  });
});

describe("torrents", () => {
  const hash = "08ada5a7a6183aae1e09d831df6748d566095a10";
  const hashOf = (fields: object) => torrentHash(streamSchema.parse(fields));
  const torrentOf = (fields: object) => torrentSource(streamSchema.parse(fields));

  it("lee el hash, venga en hexadecimal o en base32", () => {
    expect(hashOf({ infoHash: hash.toUpperCase() })).toBe(hash);
    expect(hashOf({ url: `magnet:?dn=Sintel&xt=urn:btih:${hash}&tr=udp://x` })).toBe(hash);
    expect(hashOf({ infoHash: "BCW2LJ5GDA5K4HQJ3AY56Z2I2VTASWQQ" })).toBe(hash);
  });

  it("conserva el archivo y los trackers que dice el Add-on", () => {
    expect(
      torrentOf({
        infoHash: hash,
        fileIdx: 3,
        sources: [
          "tracker:udp://tracker.example.org:1337/announce",
          "dht:" + hash,
          "tracker:udp://tracker.example.org:1337/announce",
          "tracker:file:///etc/passwd",
        ],
        behaviorHints: { filename: "episodio-03.mkv" },
      }),
    ).toEqual({
      infoHash: hash,
      fileIdx: 3,
      filename: "episodio-03.mkv",
      trackers: ["udp://tracker.example.org:1337/announce"],
    });
    expect(
      torrentOf({
        url: `magnet:?xt=urn:btih:${hash}&tr=${encodeURIComponent("udp://tracker.example.org:1337/announce")}`,
      })?.trackers,
    ).toEqual(["udp://tracker.example.org:1337/announce"]);
  });

  it("no toma por torrent un enlace directo ni un magnet a medias", () => {
    expect(hashOf({ url: "https://example.org/a.mp4", infoHash: hash })).toBeUndefined();
    expect(hashOf({ url: `magnet:?xt=urn:btih:${hash}ff` })).toBeUndefined();
    expect(hashOf({ infoHash: "abc" })).toBeUndefined();
    expect(hashOf({ externalUrl: "https://example.org" })).toBeUndefined();
  });
});

describe("subtítulos", () => {
  it("dice qué archivo se está viendo para que vayan a tiempo", async () => {
    const stream = streamSchema.parse({
      url: "https://a.org/v.mkv",
      behaviorHints: { videoHash: "8e24", videoSize: 700, filename: "Mi video.mkv" },
    });
    const url =
      "https://s.org/subtitles/movie/tt1/videoHash=8e24&videoSize=700&filename=Mi%20video.mkv.json";
    const { client, asked } = fakeClient({ [url]: { subtitles: [{ id: "1", url, lang: "spa" }] } });
    const addons = [addon("s.org", { resources: ["subtitles"] })];
    const { results } = await client.subtitles(addons, "movie", "tt1", subtitleArgs(stream));
    expect(asked).toEqual([url]);
    expect(results[0]?.items).toHaveLength(1);
  });

  it("no agrega nada si la fuente no da esos datos", () => {
    expect(subtitleArgs(streamSchema.parse({ url: "https://a.org/v.mkv" }))).toEqual({});
  });
});

describe("búsqueda", () => {
  const catalogs = [
    { type: "movie", id: "top", extra: [{ name: "search" }, { name: "skip" }] },
    { type: "movie", id: "solo", extra: [{ name: "search", isRequired: true }] },
    { type: "movie", id: "sin" },
    {
      type: "movie",
      id: "imposible",
      extra: [{ name: "search" }, { name: "clave", isRequired: true }],
    },
    { type: "series", id: "viejo", extraSupported: ["search"] },
  ];

  it("distingue los catálogos en los que se puede buscar", () => {
    const ids = searchableCatalogs(manifest({ catalogs })).map(({ id }) => id);
    expect(ids).toEqual(["top", "solo", "viejo"]);
  });

  it("pide lo que se escribió, con espacios y barras", async () => {
    const it = addon("a.org", { catalogs });
    const { client, asked } = fakeClient({
      "https://a.org/catalog/movie/solo/search=yo%2Ft%C3%BA%20%26%20m%C3%A1s.json": {
        metas: [{ id: "tt1", type: "movie", name: "Una" }],
      },
    });
    const found = await client.search(it, it.manifest.catalogs[1]!, "yo/tú & más");
    expect(found.map(({ name }) => name)).toEqual(["Una"]);
    expect(asked).toHaveLength(1);
  });
});
