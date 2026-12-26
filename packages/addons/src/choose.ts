import type { Codec, StreamInfo } from "./streamInfo";

/** Un formato que la tarjeta de video decodifica por su cuenta. */
export interface Decoder {
  codec: Codec;
  tenBit: boolean;
  maxHeight: number;
}

export interface Device {
  screen: { width: number; height: number };
  /** Hilos del procesador, que decodifica lo que la tarjeta no puede. */
  threads: number;
  decoders: Decoder[];
}

export type LanguageMatch = "audio" | "subtitles" | "multi" | "none";

/** Por qué una fuente queda donde queda, de lo más grave a lo mejor. */
export type Verdict =
  | "tooHeavy"
  | "wrongColors"
  | "recorded"
  | "noLanguage"
  | "beyondScreen"
  | "belowScreen"
  | "unknownQuality"
  | "almostScreen"
  | "best";

export interface Ranked<T> {
  item: T;
  info: StreamInfo;
  language: LanguageMatch;
  verdict: Verdict;
}

const tiers = [
  { height: 480, width: 854 },
  { height: 720, width: 1280 },
  { height: 1080, width: 1920 },
  { height: 1440, width: 2560 },
  { height: 2160, width: 3840 },
];

/** La calidad más baja que llena la pantalla sin tener que agrandar la imagen. */
export function screenTier({ screen }: Device): number {
  const tier = tiers.find(
    ({ width, height }) => width >= screen.width || height >= screen.height,
  );
  return tier?.height ?? 2160;
}

/** Lo más alto que el procesador decodifica solo sin trabarse. */
function softwareLimit(threads: number): number {
  if (threads >= 16) return 2160;
  if (threads >= 8) return 1440;
  return threads >= 4 ? 1080 : 720;
}

export function playsSmoothly(info: StreamInfo, device: Device): boolean {
  const height = info.height ?? 1080;
  // Lo habitual cuando la fuente no lo dice.
  const codec = info.codec ?? (height >= 2160 ? "hevc" : "h264");
  return (
    height <= softwareLimit(device.threads) ||
    device.decoders.some(
      (decoder) =>
        decoder.codec === codec &&
        decoder.maxHeight >= height &&
        (decoder.tenBit || !info.tenBit),
    )
  );
}

function matchLanguage(info: StreamInfo, language: string): LanguageMatch {
  if (info.audio.includes(language)) return "audio";
  if (info.subtitles.includes(language)) return "subtitles";
  return info.multiLanguage ? "multi" : "none";
}

const languageOrder: LanguageMatch[] = ["audio", "subtitles", "multi", "none"];

/**
 * Cuánto se aleja la calidad de lo que la pantalla aprovecha. Por debajo pesa
 * lo que falta para llenarla; por encima solo se desperdician datos.
 */
function qualityLoss(info: StreamInfo, device: Device): number {
  const best = screenTier(device);
  const extra = info.hdr ? 0.05 : 0;
  if (info.height === undefined) return 0.3 + extra;
  if (info.height < best) return 1 - Math.min(1, info.height / device.screen.height) + extra;
  const above = tiers.filter(({ height }) => height > best && height <= info.height!).length;
  return above * 0.1 + extra;
}

function verdictOf(info: StreamInfo, language: LanguageMatch, device: Device): Verdict {
  if (!playsSmoothly(info, device)) return "tooHeavy";
  if (info.dolbyVisionOnly) return "wrongColors";
  if (info.recorded) return "recorded";
  const best = screenTier(device);
  if (info.height !== undefined && info.height > best) return "beyondScreen";
  if (language === "none") return "noLanguage";
  if (info.height === undefined) return "unknownQuality";
  if (info.height === best) return "best";
  return info.height >= device.screen.height * 0.9 ? "almostScreen" : "belowScreen";
}

/**
 * Ordena las fuentes de mejor a peor: primero que se vea bien en este equipo,
 * luego el idioma y luego la calidad. Si empatan, manda el orden del Add-on.
 */
export function rankSources<T>(
  sources: { item: T; info: StreamInfo }[],
  device: Device,
  language: string,
): Ranked<T>[] {
  return sources
    .map(({ item, info }) => {
      const match = matchLanguage(info, language);
      const problems =
        (playsSmoothly(info, device) ? 0 : 4) +
        (info.dolbyVisionOnly ? 2 : 0) +
        (info.recorded ? 1 : 0);
      return {
        ranked: { item, info, language: match, verdict: verdictOf(info, match, device) },
        order: [
          problems,
          languageOrder.indexOf(match),
          qualityLoss(info, device),
        ],
      };
    })
    .sort((a, b) => {
      const index = a.order.findIndex((value, position) => value !== b.order[position]);
      return index < 0 ? 0 : a.order[index]! - b.order[index]!;
    })
    .map(({ ranked }) => ranked);
}
