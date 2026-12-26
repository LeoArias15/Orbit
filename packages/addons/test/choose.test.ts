import { describe, expect, it } from "vitest";
import {
  type Device,
  baseLanguage,
  playsSmoothly,
  rankSources,
  screenTier,
  streamInfo,
  streamSchema,
} from "../src";

const info = (text: string, title = "Película", extra: object = {}) =>
  streamInfo(streamSchema.parse({ url: "https://a.org/v", title: text, ...extra }), title);

/** La computadora de Fabian: 1366x768, Intel HD 620, 4 hilos. */
const laptop: Device = {
  screen: { width: 1366, height: 768 },
  threads: 4,
  decoders: [
    { codec: "h264", tenBit: false, maxHeight: 4096 },
    { codec: "hevc", tenBit: true, maxHeight: 4096 },
    { codec: "vp9", tenBit: true, maxHeight: 4096 },
  ],
};
const noCard: Device = { ...laptop, decoders: [] };
const screen = (width: number, height: number): Device => ({
  ...laptop,
  screen: { width, height },
});

const rank = (texts: string[], device = laptop, language = "es") =>
  rankSources(
    texts.map((text) => ({ item: text, info: info(text) })),
    device,
    language,
  );
const best = (...args: Parameters<typeof rank>) => rank(...args)[0]?.item;

describe("lo que cuenta una fuente", () => {
  it.each([
    ["Pelicula.2020.2160p.WEB-DL.x265", 2160],
    ["4K HDR", 2160],
    ["2K", 1440],
    ["Pelicula 1080p BluRay", 1080],
    ["Full HD", 1080],
    ["HD 720", 720],
    ["DVDRip", 480],
    ["WEBRip x264", undefined],
  ])("lee la calidad de «%s»", (text, height) => {
    expect(info(text).height).toBe(height);
  });

  it("lee formato, color y tamaño", () => {
    expect(info("2160p HEVC HDR10+ DV\n💾 18.6 GB")).toMatchObject({
      codec: "hevc",
      tenBit: true,
      hdr: true,
      dolbyVisionOnly: false,
      bytes: 18.6 * 2 ** 30,
    });
    expect(info("2160p H.265 Dolby Vision").dolbyVisionOnly).toBe(true);
    expect(info("1080p AV1 10bit")).toMatchObject({ codec: "av1", tenBit: true, hdr: false });
    expect(info("1080p", "x", { behaviorHints: { videoSize: 5 } }).bytes).toBe(5);
  });

  it("separa el audio de los subtítulos", () => {
    expect(info("1080p Latino")).toMatchObject({ audio: ["es"], subtitles: [] });
    expect(info("1080p English | Subs: Español")).toMatchObject({
      audio: ["en"],
      subtitles: ["es"],
    });
    expect(info("1080p VOSE")).toMatchObject({ audio: [], subtitles: ["es"] });
    expect(info("1080p Spanish subs")).toMatchObject({ audio: [], subtitles: ["es"] });
    expect(info("🇲🇽 1080p")).toMatchObject({ audio: ["es"] });
    expect(info("1080p MULTI").multiLanguage).toBe(true);
  });

  it("no confunde el título con los datos", () => {
    expect(info("The.Italian.Job.2003.1080p", "The Italian Job").audio).toEqual([]);
    expect(info("CAM 1080p", "Cam").recorded).toBe(false);
    expect(info("It 1080p", "It").height).toBe(1080);
    expect(info("1080p", "¿?").height).toBe(1080);
  });

  it("reconoce las grabadas en el cine, pero no los archivos .ts", () => {
    expect(info("Pelicula.2026.HDTS.1080p").recorded).toBe(true);
    expect(info("Pelicula.2026.TS.x264").recorded).toBe(true);
    expect(info("Pelicula.1080p.HDCAM.x264").recorded).toBe(true);
    expect(info("canal.TS").recorded).toBe(false);
    expect(info("canal.1080p.ts").recorded).toBe(false);
  });

  it("incluye los subtítulos que trae", () => {
    const subtitles = [{ url: "https://a.org/s", lang: "spa" }];
    expect(info("1080p", "x", { subtitles }).subtitles).toEqual(["es"]);
  });
});

describe("idiomas", () => {
  it.each([
    ["spa", "es"],
    ["es-MX", "es"],
    ["spl", "es"],
    ["ENG", "en"],
    ["fre", "fr"],
    ["pt_BR", "pt"],
    ["Spanish", "es"],
    ["", ""],
  ])("«%s» es «%s»", (code, expected) => {
    expect(baseLanguage(code)).toBe(expected);
  });
});

describe("elección automática", () => {
  it.each([
    [1366, 768, 1080],
    [1280, 720, 720],
    [1920, 1080, 1080],
    [1920, 1200, 1080],
    [2560, 1440, 1440],
    [5120, 2880, 2160],
  ])("en una pantalla de %dx%d basta %dp", (width, height, tier) => {
    expect(screenTier(screen(width, height))).toBe(tier);
  });

  it("no elige 4K si la pantalla no lo aprovecha", () => {
    const sources = ["2160p español", "720p español", "1080p español"];
    expect(rank(sources).map(({ item, verdict }) => [item, verdict])).toEqual([
      ["1080p español", "best"],
      ["720p español", "almostScreen"],
      ["2160p español", "beyondScreen"],
    ]);
    expect(best(sources, screen(3840, 2160))).toBe("2160p español");
  });

  it("prefiere el idioma a la nitidez, y el audio a los subtítulos", () => {
    expect(best(["1080p English", "1080p subs español", "720p latino"])).toBe("720p latino");
    expect(best(["1080p English", "720p latino"], laptop, "en")).toBe("1080p English");
  });

  it("deja para el final lo que se trabaría o está grabado en el cine", () => {
    const sources = ["2160p español x265", "1080p español HDCAM x264", "480p"];
    expect(rank(sources, noCard).map(({ verdict }) => verdict)).toEqual([
      "noLanguage",
      "recorded",
      "tooHeavy",
    ]);
  });

  it("tiene en cuenta lo que decodifica la tarjeta", () => {
    expect(playsSmoothly(info("2160p HEVC 10bit"), laptop)).toBe(true);
    expect(playsSmoothly(info("2160p AV1"), laptop)).toBe(false);
    expect(playsSmoothly(info("2160p H264 10bit"), laptop)).toBe(false);
    expect(playsSmoothly(info("1080p AV1"), laptop)).toBe(true);
    expect(playsSmoothly(info("2160p"), noCard)).toBe(false);
  });

  it("si empatan, respeta el orden del Add-on", () => {
    expect(rank(["1080p b", "1080p a"]).map(({ item }) => item)).toEqual(["1080p b", "1080p a"]);
  });

  it("evita Dolby Vision solo, que se vería con otros colores", () => {
    expect(rank(["1080p DV español", "1080p español"])[1]?.verdict).toBe("wrongColors");
  });
});
