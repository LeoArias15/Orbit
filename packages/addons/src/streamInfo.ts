import { baseLanguage, mentionedLanguages } from "./languages";
import type { Stream } from "./schemas";

export type Codec = "h264" | "hevc" | "vp9" | "av1";

/** Lo que una fuente cuenta de sí misma. `undefined` es que no lo dice. */
export interface StreamInfo {
  /** Líneas de alto de la calidad anunciada: 1080, 2160… */
  height: number | undefined;
  codec: Codec | undefined;
  tenBit: boolean;
  hdr: boolean;
  /** Dolby Vision sin una versión HDR10 de respaldo. */
  dolbyVisionOnly: boolean;
  /** Grabada en el cine. */
  recorded: boolean;
  audio: string[];
  subtitles: string[];
  /** Anuncia varios idiomas sin decir cuáles. */
  multiLanguage: boolean;
  bytes: number | undefined;
}

const heights: [number, RegExp][] = [
  [2160, /\b(2160[pi]?|4k|uhd)\b/i],
  [1440, /\b(1440p?|2k|qhd)\b/i],
  [1080, /\b(1080[pi]?|fhd|full ?hd)\b/i],
  [720, /\b(720p?|hd)\b/i],
  [480, /\b(576[pi]?|480[pi]?|360p|240p|sd|dvd(rip)?)\b/i],
];

const codecs: [Codec, RegExp][] = [
  ["hevc", /\b(hevc|[xh][. ]?265)\b/i],
  ["av1", /\bav1\b/i],
  ["vp9", /\bvp9\b/i],
  ["h264", /\b(avc|[xh][. ]?264)\b/i],
];

const units: Record<string, number> = { M: 2 ** 20, G: 2 ** 30, T: 2 ** 40 };

const firstMatch = <T>(options: [T, RegExp][], text: string): T | undefined =>
  options.find(([, pattern]) => pattern.test(text))?.[0];

const unique = (values: string[]) => [...new Set(values)];

/**
 * Los Add-ons describen sus fuentes con texto libre. El título se aparta antes
 * de leerlo: «The Italian Job» no está en italiano.
 */
export function streamInfo(stream: Stream, title: string): StreamInfo {
  const words = title.match(/[\p{L}\p{N}]+/gu) ?? [];
  const titlePattern = new RegExp(
    `(?<![\\p{L}\\p{N}])${words.join("[^\\p{L}\\p{N}]+")}(?![\\p{L}\\p{N}])`,
    "giu",
  );
  const text = [
    stream.name,
    stream.title,
    stream.description,
    stream.behaviorHints?.filename,
  ]
    .filter((part) => part !== undefined)
    .map((part) => (words.length ? part.replace(titlePattern, " ") : part).replaceAll("_", " "))
    .join("\n");

  // «Subs: español» y «Spanish subs» hablan de subtítulos, no del audio.
  const mentions: string[] = [];
  const spoken = text.replace(
    /\bvose\b|\bsub(?:s|bed|titles?|t[íi]tulos?|titulad[ao]s?)?\b[ .:([-]*[\p{L}\p{Regional_Indicator}-]+|(?<![\p{L}\d])[\p{L}\p{Regional_Indicator}]+[ .-]?sub(?:s|bed|titles?|titulad[ao]s?)?\b/giu,
    (mention) => {
      mentions.push(/^vose$/i.test(mention) ? "español" : mention);
      return " ";
    },
  );

  const dolbyVision = /\b(dv|dovi|dolby ?vision)\b/i.test(text);
  const hdr10 = /\bhdr(10)?(\+|\b)/i.test(text);
  const size = /(\d+(?:[.,]\d+)?)\s*([MGT])i?B\b/i.exec(text);
  return {
    height: firstMatch(heights, text),
    codec: firstMatch(codecs, text),
    tenBit: hdr10 || dolbyVision || /\b(10[ -]?bits?|hi10p?)\b/i.test(text),
    hdr: hdr10 || dolbyVision,
    dolbyVisionOnly: dolbyVision && !hdr10,
    // En mayúsculas y nunca al final, para no confundirlo con un archivo «.ts».
    recorded:
      /\b(HD-?)?(CAM|TS|TC)(Rip|RIP)?\b(?=.)/.test(text) || /\b(telesync|camrip)\b/i.test(text),
    audio: mentionedLanguages(spoken),
    subtitles: unique([
      ...(stream.subtitles ?? []).map(({ lang }) => baseLanguage(lang)),
      ...mentions.flatMap(mentionedLanguages),
    ]),
    multiLanguage: /\b(multi|dual)\b/i.test(text),
    bytes:
      stream.behaviorHints?.videoSize ??
      (size ? Number(size[1]!.replace(",", ".")) * units[size[2]!.toUpperCase()]! : undefined),
  };
}
