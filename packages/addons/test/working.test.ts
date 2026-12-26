import { describe, expect, it } from "vitest";
import {
  type Addon,
  AddonClient,
  type SourceCheck,
  findWorking,
  isSameTitle,
  limitTo,
  manifestSchema,
  metaPreviewSchema,
  remember,
} from "../src";

const title = (fields: object) =>
  metaPreviewSchema.parse({ id: "x", type: "movie", name: "Nosferatu", ...fields });

describe("el mismo título", () => {
  it("se reconoce por el identificador común aunque cambie el nombre", () => {
    const cinemeta = title({ id: "tt0063350", name: "Night of the Living Dead" });
    const own = title({ id: "abierto-1", imdb_id: "tt0063350", name: "La noche" });
    expect(isSameTitle(cinemeta, own)).toBe(true);
    expect(isSameTitle(title({ id: "tt1", releaseInfo: "1922" }), title({ id: "tt2", releaseInfo: "1922" }))).toBe(false);
  });

  it("sin identificador exige nombre y año", () => {
    const own = title({ releaseInfo: "1922" });
    expect(isSameTitle(title({ id: "tt1", name: "NOSFERATU!", releaseInfo: "1922" }), own)).toBe(true);
    expect(isSameTitle(title({ id: "tt1", releaseInfo: "2024" }), own)).toBe(false);
    expect(isSameTitle(title({ id: "tt1" }), own)).toBe(false);
    expect(isSameTitle(title({ type: "series", releaseInfo: "1922" }), own)).toBe(false);
  });
});

describe("fuentes de una película", () => {
  const addon = (host: string, fields: object): Addon => ({
    manifestUrl: `https://${host}/manifest.json`,
    manifest: manifestSchema.parse({
      id: host,
      name: host,
      version: "1.0.0",
      types: ["movie"],
      resources: ["stream"],
      ...fields,
    }),
  });
  const stream = (url: string) => ({ streams: [{ url }] });
  const client = (answers: Record<string, unknown>) =>
    new AddonClient(async (url) => {
      if (!(url in answers)) throw new Error("No responde");
      return answers[url];
    });
  const imdb = addon("imdb.org", { idPrefixes: ["tt"] });
  const own = addon("own.org", {
    idPrefixes: ["own-"],
    catalogs: [{ type: "movie", id: "all" }],
  });
  const answers = {
    "https://imdb.org/stream/movie/tt5.json": stream("https://a.org/1"),
    "https://own.org/catalog/movie/all.json": {
      metas: [
        { id: "own-1", type: "movie", name: "Otra", releaseInfo: "1922" },
        { id: "own-5", type: "movie", name: "Nosferatu", imdb_id: "tt5" },
      ],
    },
    "https://own.org/stream/movie/own-5.json": stream("https://a.org/2"),
  };
  const urls = async (identity: object, given: Record<string, unknown> = answers) => {
    const { results } = await client(given).movieStreams([imdb, own], title(identity));
    return results.flatMap(({ items }) => items.map(({ url }) => url));
  };

  it("encuentra la versión de un Add-on con identificadores propios", async () => {
    expect(await urls({ id: "tt5" })).toEqual(["https://a.org/1", "https://a.org/2"]);
  });

  it("y al revés, desde el título propio", async () => {
    expect(await urls({ id: "own-5", imdb_id: "tt5" })).toEqual([
      "https://a.org/1",
      "https://a.org/2",
    ]);
  });

  it("también si el Add-on acepta cualquier identificador sin conocerlo", async () => {
    const open = addon("own.org", { catalogs: [{ type: "movie", id: "all" }] });
    const given = { ...answers, "https://own.org/stream/movie/tt5.json": { streams: [] } };
    const { results } = await client(given).movieStreams([open], title({ id: "tt5" }));
    expect(results.flatMap(({ items }) => items.map(({ url }) => url))).toEqual(["https://a.org/2"]);
  });

  it("no mezcla otro título ni falla si un catálogo no responde", async () => {
    expect(await urls({ id: "tt6" })).toEqual([]);
    const { "https://own.org/catalog/movie/all.json": _, ...rest } = answers;
    expect(await urls({ id: "tt5" }, rest)).toEqual(["https://a.org/1"]);
  });
});

describe("comprobación de enlaces", () => {
  const run = async (checks: SourceCheck[], wanted: number, limit = 12) => {
    const opened: number[] = [];
    const found = await findWorking(
      checks.map((_, index) => index),
      async (index) => {
        opened.push(index);
        return checks[index]!;
      },
      { wanted, limit },
    );
    return { ...found, opened: opened.length };
  };

  it("deja fuera páginas y enlaces caídos, y respeta el orden", async () => {
    const found = await run(["page", "file", "unavailable", "hls", "unchecked"], 9);
    expect(found.items).toEqual([1, 3, 4]);
    expect([...found.rejected]).toEqual([
      ["page", 1],
      ["unavailable", 1],
    ]);
    expect(found.untested).toBe(0);
  });

  it("no abre más de las necesarias", async () => {
    expect(await run(Array(300).fill("file"), 4)).toMatchObject({ opened: 4, untested: 296 });
    expect(await run(Array(300).fill("page"), 4)).toMatchObject({ opened: 12, untested: 288 });
  });
});

describe("respuestas recordadas", () => {
  it("no repite la petición hasta que caduca, y olvida los fallos", async () => {
    let time = 0;
    let calls = 0;
    const load = remember(
      async (key: string) => {
        calls += 1;
        if (key === "mal") throw new Error("no");
        return calls;
      },
      100,
      () => time,
    );
    expect(await Promise.all([load("a"), load("a")])).toEqual([1, 1]);
    time = 100;
    expect(await load("a")).toBe(2);
    await expect(load("mal")).rejects.toThrow();
    await expect(load("mal")).rejects.toThrow();
    expect(calls).toBe(4);
  });

  it("limita cuántas corren a la vez", async () => {
    const limited = limitTo(2);
    let running = 0;
    let most = 0;
    const task = async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
    };
    await Promise.all(Array.from({ length: 7 }, () => limited(task)));
    expect(most).toBe(2);
  });
});
