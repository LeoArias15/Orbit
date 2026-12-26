import {
  type Addon,
  type AddonFailure,
  type Device,
  type Gathered,
  type PlayableSource,
  type Ranked,
  type Stream,
  type StreamKind,
  type Video,
  playableSource,
  rankSources,
  streamInfo,
  streamKind,
} from "@orbit/addons";
import { useMemo, useState } from "react";
import { addonClient, deviceInfo } from "./backend";
import { useAsync } from "./useAsync";

export interface PlayableStream {
  /** Nombre del Add-on que la ofrece. */
  addonName: string;
  stream: Stream;
  source: PlayableSource;
}

export type RankedSource = Ranked<PlayableStream>;

export interface Sources {
  status: "loading" | "done" | "failed";
  /** De la mejor a la peor. */
  ranked: RankedSource[];
  selected: RankedSource | undefined;
  /** La persona eligió otra distinta de la automática. */
  manual: boolean;
  /** Sin argumento, vuelve a la automática. */
  select: (source?: RankedSource) => void;
  unsupported: Map<Exclude<StreamKind, "direct">, number>;
  failures: AddonFailure[];
  device: Device | undefined;
}

/** Busca las fuentes de un video y elige la que más conviene en este equipo. */
export function useSources(props: {
  addon: Addon | undefined;
  addons: Addon[];
  type: string;
  video: Video | undefined;
  title: string;
  language: string;
}): Sources {
  const { addon, addons, type, video, title, language } = props;
  const [chosen, setChosen] = useState<Stream>();

  const found = useAsync(async () => {
    if (!video) return undefined;
    // Si la ficha ya trae las fuentes, el formato pide no buscar más.
    const origin = addon ?? addons[0];
    const gathered: Promise<Gathered<Stream>> | Gathered<Stream> =
      video.streams && origin
        ? { results: [{ addon: origin, items: video.streams }], failures: [] }
        : addonClient.streams(addons, type, video.id);
    const [answers, device] = await Promise.all([gathered, deviceInfo()]);
    return { gathered: answers, device };
  }, [video]);

  const value = found.status === "done" ? found.value : undefined;
  const { ranked, unsupported } = useMemo(() => {
    const unsupported: Sources["unsupported"] = new Map();
    const playable: { item: PlayableStream; info: ReturnType<typeof streamInfo> }[] = [];
    for (const { addon, items } of value?.gathered.results ?? []) {
      for (const stream of items) {
        const source = playableSource(stream);
        const kind = streamKind(stream);
        if (source) {
          const item = { addonName: addon.manifest.name, stream, source };
          playable.push({ item, info: streamInfo(stream, title) });
        } else if (kind !== "direct") {
          unsupported.set(kind, (unsupported.get(kind) ?? 0) + 1);
        }
      }
    }
    return {
      ranked: value ? rankSources(playable, value.device, language) : [],
      unsupported,
    };
  }, [value, title, language]);

  const manual = ranked.find(({ item }) => item.stream === chosen);
  return {
    status: found.status === "done" && !value ? "loading" : found.status,
    ranked,
    selected: manual ?? ranked[0],
    manual: manual !== undefined && manual !== ranked[0],
    select: (source) => setChosen(source?.item.stream),
    unsupported,
    failures: value?.gathered.failures ?? [],
    device: value?.device,
  };
}
