import {
  type Addon,
  type Gathered,
  type Meta,
  type MetaPreview,
  type PlayableSource,
  type Stream,
  type StreamKind,
  type TitleIdentity,
  type Video,
  findWorking,
  playableSource,
  streamKind,
  torrentHash,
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
  /** Llega por P2P, con autor y licencia comprobados. */
  work?: P2pWork;
}

/** `p2pOff` es un torrent comprobado que se vería con P2P encendido. */
export type Unsupported = Map<Exclude<StreamKind, "direct"> | "p2pOff", number>;

/** La ficha de quien trajo el título tiene preferencia. */
export function loadMeta(
  addon: Addon | undefined,
  addons: Addon[],
  { type, id }: MetaPreview,
): Promise<Meta | undefined> {
  const others = addons.filter((it) => it.manifestUrl !== addon?.manifestUrl);
  return addonClient.meta(addon ? [addon, ...others] : addons, type, id);
}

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
} {
  const playable: PlayableStream[] = [];
  const unsupported: Unsupported = new Map();
  for (const { addon, items } of results) {
    for (const stream of items) {
      const source = playableSource(stream);
      const hash = torrentHash(stream);
      const work = works.find(({ infoHash }) => infoHash === hash);
      const kind = work ? "p2pOff" : streamKind(stream);
      if (source) playable.push({ addon, stream, source });
      else if (work && settings.enabled) {
        playable.push({ addon, stream, source: p2p.source(work), work });
      } else if (kind !== "direct") unsupported.set(kind, (unsupported.get(kind) ?? 0) + 1);
    }
  }
  return { playable, unsupported };
}

export const checkStream = ({ source, addon }: PlayableStream) =>
  checkSource(source, addon.manifestUrl);

/** `unknown` si algún Add-on no respondió o quedaron fuentes sin abrir. */
export type Availability = "ready" | "missing" | "unknown";

/** De una serie se mira el primer episodio: preguntar por todos sería lento. */
export async function availability(
  addon: Addon,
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
