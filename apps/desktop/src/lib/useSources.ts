import {
  type Addon,
  type AddonFailure,
  type Device,
  type PlayableSource,
  type Ranked,
  type TitleIdentity,
  type Video,
  type Working,
  findWorking,
  rankSources,
  streamInfo,
} from "@orbit/addons";
import { useRef, useState } from "react";
import { deviceInfo, forgetAnswers, p2p } from "./backend";
import {
  CHECK_LIMIT,
  type PlayableStream,
  type Unsupported,
  checkStream,
  gatherStreams,
  splitStreams,
  type WebLink,
} from "./sources";
import { useAsync } from "./useAsync";

/** Las que se reúnen para poder elegir y tener repuesto si una falla. */
const WANTED = 4;

export type RankedSource = Ranked<PlayableStream>;

const turnOf = ({ item, verdict }: RankedSource) =>
  verdict === "tooHeavy" ? 2 : item.torrent ? 1 : 0;

export interface Sources {
  status: "loading" | "done" | "failed";
  /** Solo las que se pudieron abrir, de la mejor a la peor. */
  ranked: RankedSource[];
  selected: RankedSource | undefined;
  /** La persona eligió otra distinta de la automática. */
  manual: boolean;
  /** Sin argumento, vuelve a la automática. */
  select: (source?: RankedSource) => void;
  /** Marca una que falló al reproducirla, con el motivo. Queda en rojo. */
  reject: (source: PlayableSource, reason?: string) => void;
  /** Las que fallaron, por dirección y con su motivo. */
  brokenSources: Map<string, string>;
  unsupported: Unsupported;
  /** Páginas web de los Add-ons. Nunca cuentan como fuente. */
  links: WebLink[];
  /** Las que no se pudieron abrir, por motivo. */
  rejected: Working<unknown>["rejected"];
  /** Las que fallaron al reproducirlas. */
  broken: number;
  untested: number;
  checkMore: () => void;
  /** Vuelve a preguntar y a comprobar todo. */
  retry: () => void;
  /** Hay una comprobación en marcha. */
  busy: boolean;
  failures: AddonFailure[];
  device: Device | undefined;
}

/** Busca las fuentes de un video, comprueba que abran y elige la mejor. */
export function useSources(props: {
  addon: Addon | undefined;
  addons: Addon[];
  title: TitleIdentity;
  video: Video | undefined;
  language: string;
}): Sources {
  const { addon, addons, title, video, language } = props;
  const [chosen, setChosen] = useState<string>();
  const [broken, setBroken] = useState<Map<string, string>>(new Map());
  const [rounds, setRounds] = useState(1);
  const [tries, setTries] = useState(0);

  const found = useAsync(async () => {
    if (!video) return undefined;
    const [answers, device, overview] = await Promise.all([
      gatherStreams(addon, addons, title, video),
      deviceInfo(),
      p2p.overview(),
    ]);
    const { playable, unsupported, links } = splitStreams(answers, overview);
    const sorted = rankSources(
      playable.map((item) => ({ item, info: streamInfo(item.stream, title.name) })),
      device,
      language,
    )
      // Un enlace directo que no se trabe va antes: no enseña tu dirección a otros.
      .toSorted((a, b) => turnOf(a) - turnOf(b));
    const working = await findWorking(sorted, ({ item }) => checkStream(item), {
      wanted: WANTED * rounds,
      limit: CHECK_LIMIT * rounds,
    });
    return { ...working, video, device, unsupported, links, failures: answers.failures };
  }, [video, language, rounds, tries]);

  // Al cambiar de idioma o comprobar más, lo anterior sigue a la vista.
  const latest = useRef<typeof found & { status: "done" }>(undefined);
  if (found.status === "done") latest.current = found;
  const value = latest.current?.value?.video === video ? latest.current?.value : undefined;

  const all = value?.items ?? [];
  const working = all.filter(({ item }) => !broken.has(item.source.url));
  // Las fallidas quedan a la vista, en rojo y al final, para no repetirlas.
  const ranked = [...working, ...all.filter(({ item }) => broken.has(item.source.url))];
  const manual = working.find(({ item }) => item.source.url === chosen);
  return {
    status: value ? "done" : found.status === "failed" ? "failed" : "loading",
    ranked,
    selected: manual ?? working[0],
    manual: manual !== undefined && manual !== working[0],
    select: (source) => setChosen(source?.item.source.url),
    reject: ({ url }, reason) =>
      setBroken((prev) => new Map(prev).set(url, reason ?? "")),
    brokenSources: broken,
    unsupported: value?.unsupported ?? new Map(),
    links: value?.links ?? [],
    rejected: value?.rejected ?? new Map(),
    broken: broken.size,
    untested: value?.untested ?? 0,
    checkMore: () => setRounds(rounds + 1),
    retry: () => {
      forgetAnswers();
      setBroken(new Map());
      setTries(tries + 1);
    },
    busy: found.status === "loading",
    failures: value?.failures ?? [],
    device: value?.device,
  };
}
