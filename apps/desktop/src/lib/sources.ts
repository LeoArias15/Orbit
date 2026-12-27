import {
  type Addon,
  type Gathered,
  type Meta,
  type MetaPreview,
  type PlayableSource,
  type Stream,
  type StreamKind,
  type TitleIdentity,
  type TorrentSource,
  type Video,
  findWorking,
  playableSource,
  streamKind,
  torrentSource,
  webPage,
} from "@orbit/addons";
import { type P2pOverview, type P2pWork, addonClient, checkSource, p2p } from "./backend";
import { firstVideo } from "./titles";

/** Fuentes que se abren, como mucho, antes de dar un título por no disponible. */
export const CHECK_LIMIT = 12;

export interface PlayableStream {
  /** Add-on que la ofrece. */
  addon: Addon;
  stream: Stream;
  source: PlayableSource;
  /** Llega por P2P: el torrent que trajo el Add-on. */
  torrent?: TorrentSource;
  /** Obra con autor y licencia comprobados, si el torrent es una de ellas. */
  work?: P2pWork;
}

/** Página que ofrece un Add-on, para abrirla en el navegador. */
export interface WebLink {
  addon: Addon;
  /** Nombre que le da el Add-on. */
  name: string | undefined;
  url: string;
}

/** `p2pOff` es un torrent que se vería con P2P encendido. */
export type Unsupported = Map<Exclude<StreamKind, "direct"> | "p2pOff", number>;

/** Quien trajo el título tiene preferencia para dar su ficha. */
export function metaOrder(addon: Addon | undefined, addons: Addon[]): Addon[] {
  return addon ? [addon, ...addons.filter((it) => it.manifestUrl !== addon.manifestUrl)] : addons;
}

export const loadMeta = (
  addon: Addon | undefined,
  addons: Addon[],
  { type, id }: MetaPreview,
): Promise<Meta | undefined> => addonClient.meta(metaOrder(addon, addons), type, id);

export async function gatherStreams(
  addon: Addon | undefined,
  addons: Addon[],
  title: TitleIdentity,
  video: Video,
): Promise<Gathered<Stream>> {
  // Si la ficha ya trae las fuentes, el formato pide no buscar más.
  const origin = addon ?? addons[0];
  if (video.streams?.length && origin) {
    return { results: [{ addon: origin, items: video.streams }], failures: [] };
  }
  return title.type === "movie" && video.id === title.id
    ? addonClient.movieStreams(addons, title)
    : addonClient.streams(addons, title.type, video.id);
}

/** Separa lo que el reproductor sabe abrir de lo que no. */
export function splitStreams(
  { results }: Gathered<Stream>,
  { settings, works }: P2pOverview,
): {
  playable: PlayableStream[];
  unsupported: Unsupported;
  links: WebLink[];
} {
  const playable: PlayableStream[] = [];
  const unsupported: Unsupported = new Map();
  const links = new Map<string, WebLink>();
  for (const { addon, items } of results) {
    for (const stream of items) {
      const source = playableSource(stream);
      const torrent = torrentSource(stream);
      const work = torrent
        ? works.find(({ infoHash }) => infoHash === torrent.infoHash)
        : undefined;
      const page = webPage(stream);
      const kind = streamKind(stream);
      if (source) playable.push({ addon, stream, source });
      else if (torrent && settings.enabled) {
        playable.push({ addon, stream, source: p2p.source(torrent), torrent, work });
      } else if (torrent) {
        unsupported.set("p2pOff", (unsupported.get("p2pOff") ?? 0) + 1);
      } else if (page) {
        links.set(page, { addon, name: stream.title ?? stream.name, url: page });
      } else if (kind !== "direct") unsupported.set(kind, (unsupported.get(kind) ?? 0) + 1);
    }
  }
  return { playable, unsupported, links: [...links.values()] };
}

export const checkStream = ({ source, addon }: PlayableStream) =>
  checkSource(source, addon.manifestUrl);

/** `unknown` si algún Add-on no respondió o quedaron fuentes sin abrir. */
export type Availability = "ready" | "missing" | "unknown";

/** De una serie se mira el primer episodio: preguntar por todos sería lento. */
export async function availability(
  addon: Addon | undefined,
  addons: Addon[],
  preview: MetaPreview,
): Promise<Availability> {
  const meta = (await loadMeta(addon, addons, preview)) ?? { ...preview, videos: [] };
  const video = firstVideo(meta);
  if (!video) return "unknown";
  const [answers, overview] = await Promise.all([
    gatherStreams(addon, addons, meta, video),
    p2p.overview(),
  ]);
  const { playable } = splitStreams(answers, overview);
  const { items, untested } = await findWorking(playable, checkStream, {
    wanted: 1,
    limit: CHECK_LIMIT,
  });
  if (items.length > 0) return "ready";
  return untested > 0 || answers.failures.length > 0 ? "unknown" : "missing";
}
