import type { Stream, Subtitle } from "./schemas";
import type { ExtraArgs } from "./urls";

export type StreamKind = "direct" | "torrent" | "youtube" | "external" | "unknown";

export interface PlayableSource {
  url: string;
  headers: Record<string, string>;
}

/** Un torrent tal como lo trae un Add-on, listo para el módulo P2P. */
export interface TorrentSource {
  /** Hash v1, en hexadecimal y minúsculas. */
  infoHash: string;
  /** Qué archivo del torrent es el video, si el Add-on lo dice. */
  fileIdx: number | undefined;
  /** Cómo se llama ese archivo, si el Add-on lo dice. */
  filename: string | undefined;
  /** Trackers para encontrar a quien lo comparte, además de la DHT. */
  trackers: string[];
}

function isWebUrl(value: string | undefined): value is string {
  return value !== undefined && /^https?:\/\//i.test(value) && URL.canParse(value);
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Hash en hexadecimal, venga en hexadecimal o en base32 como en algunos magnets. */
function normalizeHash(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const hash = value.trim();
  if (/^[\da-f]{40}$/i.test(hash)) return hash.toLowerCase();
  if (!/^[a-z2-7]{32}$/i.test(hash)) return undefined;
  let bits = 0;
  let held = 0;
  let hex = "";
  for (const letter of hash.toUpperCase()) {
    held = (held << 5) | BASE32.indexOf(letter);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      hex += ((held >> bits) & 0xff).toString(16).padStart(2, "0");
      held &= (1 << bits) - 1;
    }
  }
  return hex.length === 40 ? hex : undefined;
}

const TRACKER_SCHEMES = ["udp://", "http://", "https://", "ws://", "wss://"];

/** Trackers sin repetidos ni direcciones raras, vengan de donde vengan. */
function cleanTrackers(values: string[]): string[] {
  const trackers: string[] = [];
  for (const value of values) {
    const tracker = value.trim().replace(/^tracker:/i, "");
    const known = TRACKER_SCHEMES.some((scheme) => tracker.startsWith(scheme));
    if (known && tracker.length <= 2048 && !trackers.includes(tracker)) {
      trackers.push(tracker);
    }
    if (trackers.length >= 32) break;
  }
  return trackers;
}

/**
 * El torrent de una fuente, si lo es y se entiende. Un enlace directo
 * manda sobre el hash que lo acompañe: no enseña la dirección a nadie.
 */
export function torrentSource(stream: Stream): TorrentSource | undefined {
  let rawHash: string | undefined;
  let fromMagnet: string[] = [];
  if (stream.url?.toLowerCase().startsWith("magnet:")) {
    let magnet: URL;
    try {
      magnet = new URL(stream.url);
    } catch {
      return undefined;
    }
    const xt = magnet.searchParams
      .getAll("xt")
      .find((value) => value.toLowerCase().startsWith("urn:btih:"));
    rawHash = xt?.slice("urn:btih:".length);
    fromMagnet = magnet.searchParams.getAll("tr");
  } else if (!isWebUrl(stream.url)) {
    rawHash = stream.infoHash;
  }
  const infoHash = normalizeHash(rawHash);
  if (infoHash === undefined) return undefined;
  return {
    infoHash,
    fileIdx: stream.fileIdx,
    filename: stream.behaviorHints?.filename,
    trackers: cleanTrackers([...fromMagnet, ...(stream.sources ?? [])]),
  };
}

/** Hash del torrent de una fuente, si lo es. */
export function torrentHash(stream: Stream): string | undefined {
  return torrentSource(stream)?.infoHash;
}

export function streamKind(stream: Stream): StreamKind {
  if (stream.url?.startsWith("magnet:")) return "torrent";
  if (isWebUrl(stream.url)) return "direct";
  if (stream.infoHash) return "torrent";
  if (stream.ytId) return "youtube";
  if (stream.externalUrl) return "external";
  return "unknown";
}

/** Lo que necesita el reproductor, o `undefined` si Orbit no puede con la fuente. */
export function playableSource(stream: Stream): PlayableSource | undefined {
  if (!isWebUrl(stream.url)) return undefined;
  return {
    url: stream.url,
    headers: stream.behaviorHints?.proxyHeaders?.request ?? {},
  };
}

/**
 * Página web a la que lleva una fuente que no es un video. Solo HTTPS: los demás
 * enlaces abrirían programas de la computadora.
 */
export function webPage(stream: Stream): string | undefined {
  const { externalUrl } = stream;
  if (streamKind(stream) !== "external" || !externalUrl) return undefined;
  return URL.canParse(externalUrl) && new URL(externalUrl).protocol === "https:"
    ? externalUrl
    : undefined;
}

/** Datos del archivo con los que un Add-on encuentra el subtítulo que va a tiempo. */
export function subtitleArgs({ behaviorHints }: Stream): ExtraArgs {
  const { videoHash, videoSize, filename } = behaviorHints ?? {};
  return {
    ...(videoHash && { videoHash }),
    ...(videoSize && { videoSize }),
    ...(filename && { filename }),
  };
}

/**
 * Algunos Add-ons envuelven sus subtítulos en el servidor local de Stremio, que
 * aquí no existe. Orbit usa la dirección original.
 */
export function subtitleUrl(subtitle: Subtitle): string | undefined {
  if (!isWebUrl(subtitle.url)) return undefined;
  const url = new URL(subtitle.url);
  const isStremioServer =
    url.port === "11470" && ["127.0.0.1", "localhost"].includes(url.hostname);
  if (!isStremioServer) return subtitle.url;
  const original = url.searchParams.get("from") ?? undefined;
  return isWebUrl(original) ? original : undefined;
}
