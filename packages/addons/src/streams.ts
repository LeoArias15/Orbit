import type { Stream, Subtitle } from "./schemas";
import type { ExtraArgs } from "./urls";

export type StreamKind = "direct" | "torrent" | "youtube" | "external" | "unknown";

export interface PlayableSource {
  url: string;
  headers: Record<string, string>;
}

function isWebUrl(value: string | undefined): value is string {
  return value !== undefined && /^https?:\/\//i.test(value) && URL.canParse(value);
}

/** Hash del torrent de una fuente, si lo es. */
export function torrentHash(stream: Stream): string | undefined {
  const magnet = /^magnet:.*?\burn:btih:([\da-f]{40})\b/i.exec(stream.url ?? "")?.[1];
  const hash = magnet ?? (isWebUrl(stream.url) ? undefined : stream.infoHash);
  return hash?.toLowerCase();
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
