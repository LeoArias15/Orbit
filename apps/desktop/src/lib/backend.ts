import { getVersion } from "@tauri-apps/api/app";
import { Channel, invoke } from "@tauri-apps/api/core";
import { type UnlistenFn, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  AddonClient,
  type Device,
  type PlayableSource,
  type SourceCheck,
  type TorrentSource,
  remember,
} from "@orbit/addons";
import { Platforms } from "@orbit/platforms";
import { tmdbLanguages } from "./i18n";
import { sampleAddonResponse } from "./sampleAddon";

/** Buscar y luego abrir la ficha pregunta lo mismo: se pide una sola vez. */
const ANSWER_LIFE = 2 * 60_000;
const CHECK_LIFE = 5 * 60_000;

const fetchAnswer = remember(
  async (url: string) =>
    sampleAddonResponse(url) ?? invoke<unknown>("fetch_addon_json", { url }),
  ANSWER_LIFE,
);

export const addonClient = new AddonClient(fetchAnswer);

const check = remember(
  (url: string, headers: PlayableSource["headers"], addonUrl: string) =>
    invoke<SourceCheck>("check_source", { url, headers, addonUrl }),
  CHECK_LIFE,
);

/** Abre el principio de una fuente para saber si es un video. */
export const checkSource = (source: PlayableSource, addonUrl: string): Promise<SourceCheck> =>
  // Saber si alguien la comparte exigiría conectarse antes de darle a Ver.
  isP2p(source)
    ? Promise.resolve("unchecked")
    : check(source.url, source.headers, addonUrl);

/** Los datos de TMDB viven solo en la memoria, mientras Orbit está abierto. */
const TMDB_LIFE = 60 * 60_000;

const fetchTmdb = remember(
  (path: string, params: Record<string, string>) => invoke<unknown>("tmdb_get", { path, params }),
  TMDB_LIFE,
);

export const platforms = new Platforms(fetchTmdb, undefined, tmdbLanguages);

/** Abre una página segura en el navegador de la persona. */
export const openLink = (url: string) => invoke<void>("open_link", { url });

/** Si esta versión trae la clave de TMDB. */
export const platformsReady = () => invoke<boolean>("tmdb_ready");

/** Mismos nombres que en apps/desktop/src-tauri/src/updates.rs. */
export interface Update {
  version: string;
  /** Novedades, en Markdown. */
  notes: string;
  bytes: number;
}

export type UpdateProgress = { step: "downloading"; percent: number } | { step: "installing" };

export const updates = {
  current: getVersion,
  /** La versión más nueva, si no es la que está abierta. */
  check: () => invoke<Update | null>("update_check"),
  /** Descarga, comprueba la firma e instala. En Ubuntu pide la contraseña; en Windows cierra Orbit. */
  install: (follow: (progress: UpdateProgress) => void) =>
    invoke<void>("update_install", { onProgress: new Channel<UpdateProgress>(follow) }),
  restart: () => invoke<void>("update_restart"),
};

/** Lo próximo que se pida vendrá de los Add-ons y no de la memoria. */
export function forgetAnswers() {
  fetchAnswer.forget();
  check.forget();
}

/** Mismos nombres que en apps/desktop/src-tauri/src/p2p.rs. */
export interface P2pSettings {
  enabled: boolean;
  uploadKilobytes: number;
  diskMegabytes: number;
}

/** Una obra con autor y licencia comprobados: ver crates/orbit-p2p. */
export interface P2pWork {
  infoHash: string;
  name: string;
  author: string;
  license: string;
  evidence: string;
  publisher: string;
  bytes: number;
}

export interface P2pOverview {
  settings: P2pSettings;
  /** Las obras comprobadas, para señalarlas. No son las únicas que se reproducen. */
  works: P2pWork[];
}

const P2P = "orbit-p2p:";

/** Cómo va la apertura de un torrent, en vivo desde el módulo P2P. */
export interface P2pStatus {
  phase: "metadata" | "downloading" | "ready";
  /** Personas conectadas; null mientras se busca la lista de archivos. */
  peers: number | null;
  downloadMbps: number;
  downloadedBytes: number;
  totalBytes: number;
  elapsedSeconds: number;
}

/** Avisa de cada cambio de estado mientras se abre un torrent. */
export const onP2pStatus = (handler: (status: P2pStatus) => void): Promise<UnlistenFn> =>
  listen<P2pStatus>("p2p-status", ({ payload }) => handler(payload));

export const p2p = {
  overview: () => invoke<P2pOverview>("p2p_overview"),
  configure: (settings: P2pSettings) => invoke<void>("p2p_configure", { settings }),
  /**
   * Un torrent como fuente. El módulo P2P lo cambia por una dirección
   * local al reproducirlo. El archivo y los trackers viajan en la
   * propia dirección para que dos fuentes del mismo torrent con
   * distinto archivo no se confundan entre sí.
   */
  source: ({ infoHash, fileIdx, filename, trackers }: TorrentSource): PlayableSource => {
    const params = new URLSearchParams();
    if (fileIdx !== undefined) params.set("file", String(fileIdx));
    if (filename) params.set("name", filename);
    for (const tracker of trackers) params.append("tr", tracker);
    const query = params.toString();
    return { url: P2P + infoHash + (query ? `?${query}` : ""), headers: {} };
  },
};

const isP2p = ({ url }: PlayableSource) => url.startsWith(P2P);

/** El reproductor recibe siempre un enlace HTTP, venga de donde venga. */
async function webUrl(source: PlayableSource): Promise<string> {
  if (isP2p(source)) {
    const rest = source.url.slice(P2P.length);
    const mark = rest.indexOf("?");
    const infoHash = mark < 0 ? rest : rest.slice(0, mark);
    const params = new URLSearchParams(mark < 0 ? "" : rest.slice(mark + 1));
    const file = params.get("file");
    const fileIdx = file !== null && /^\d+$/.test(file) ? Number(file) : null;
    return invoke<string>("p2p_open", {
      infoHash,
      fileIdx,
      filename: params.get("name"),
      trackers: params.getAll("tr"),
    });
  }
  await invoke<void>("p2p_close");
  return source.url;
}

/** Mismos nombres que en apps/desktop/src-tauri/src/notices.rs. */
export interface FollowedShow {
  key: string;
  name: string;
  urls: string[];
  since: string | undefined;
  seen: string[];
}

/** Deja anotado de qué avisar cuando Orbit está cerrado. */
export const saveFollowed = (shows: FollowedShow[]) => invoke<void>("save_followed", { shows });

export const libraryFile = {
  read: () => invoke<string | null>("read_library"),
  write: (json: string) => invoke<void>("write_library", { json }),
  backup: (json: string, stamp: string) => invoke<string>("backup_library", { json, stamp }),
};

export function deviceInfo(): Promise<Device> {
  return invoke<Device>("device_info").catch(() => ({
    screen: {
      width: Math.round(window.screen.width * window.devicePixelRatio),
      height: Math.round(window.screen.height * window.devicePixelRatio),
    },
    threads: navigator.hardwareConcurrency,
    decoders: [],
  }));
}

/** Mismos nombres que en crates/orbit-player/src/state.rs. */
export interface Track {
  id: number;
  kind: "video" | "audio" | "subtitle";
  title: string | null;
  language: string | null;
  codec: string | null;
  external: boolean;
  selected: boolean;
}

export interface PlayerState {
  status: "idle" | "loading" | "ready";
  position: number;
  duration: number | null;
  paused: boolean;
  buffering: boolean;
  volume: number;
  muted: boolean;
  tracks: Track[];
}

export type PlayerEvent =
  | { type: "state"; state: PlayerState }
  | { type: "ended" }
  | { type: "failed"; message: string };

export interface PlayerOptions {
  hardware: boolean;
  subtitleColor: string;
  subtitleOutline: number;
  subtitleBackground: number;
}

/** Cambia con cada orden de abrir o parar: abrir por P2P tarda, y puede quedar vieja. */
let turn = 0;

export const player = {
  load: async (
    source: PlayableSource,
    start: number,
    languages: string[],
    subtitleLanguages: string[],
    options: PlayerOptions,
  ) => {
    const mine = ++turn;
    const url = await webUrl(source);
    if (mine !== turn) return;
    // Un ajuste que mpv no acepte no debe impedir ver el video.
    await invoke<void>("player_configure", { options }).catch(console.error);
    if (mine !== turn) return;
    await invoke<void>("player_load", {
      url,
      headers: source.headers,
      start,
      languages,
      subtitleLanguages,
    });
  },
  stop: async () => {
    turn += 1;
    await Promise.all([invoke<void>("player_stop"), invoke<void>("p2p_close")]);
  },
  setPaused: (paused: boolean) => invoke<void>("player_set_paused", { paused }),
  seek: (seconds: number) => invoke<void>("player_seek", { seconds }),
  setVolume: (volume: number) => invoke<void>("player_set_volume", { volume }),
  setMuted: (muted: boolean) => invoke<void>("player_set_muted", { muted }),
  setAudio: (id: number) => invoke<void>("player_set_audio", { id }),
  setSubtitle: (id: number | null) => invoke<void>("player_set_subtitle", { id }),
  addSubtitle: (url: string, title: string, language: string) =>
    invoke<void>("player_add_subtitle", { url, title, language }),
  setSubtitleDelay: (seconds: number) =>
    invoke<void>("player_set_subtitle_delay", { seconds }),
  setSubtitleScale: (scale: number) => invoke<void>("player_set_subtitle_scale", { scale }),
  setSubtitlePosition: (percent: number) =>
    invoke<void>("player_set_subtitle_position", { percent }),
  onEvent: (handler: (event: PlayerEvent) => void): Promise<UnlistenFn> =>
    listen<PlayerEvent>("player", ({ payload }) => handler(payload)),
};

/** Mismos nombres que en apps/desktop/src-tauri/src/cast.rs. */
export interface Tv {
  id: string;
  name: string;
}

export interface TvVideo {
  start: number;
  title: string;
  episode: string | undefined;
  image: string | undefined;
  subtitle: { url: string; title: string; language: string } | undefined;
}

type TvOrder =
  | { type: "pause"; paused: boolean }
  | { type: "seek"; seconds: number }
  | { type: "volume"; volume: number }
  | { type: "mute"; muted: boolean };

const orderTv = (order: TvOrder) => invoke<void>("cast_order", { order });

/** La tele reproduce y Orbit queda como control remoto. */
export const tvPlayer = {
  find: () => invoke<Tv[]>("cast_find"),
  open: async (tv: Tv, source: PlayableSource, video: TvVideo) => {
    const mine = ++turn;
    const url = await webUrl(source);
    if (mine !== turn) return;
    await invoke<void>("cast_open", {
      tv: tv.id,
      video: { ...video, url, headers: source.headers },
    });
  },
  close: async () => {
    turn += 1;
    await Promise.all([invoke<void>("cast_close"), invoke<void>("p2p_close")]);
  },
  setPaused: (paused: boolean) => orderTv({ type: "pause", paused }),
  seek: (seconds: number) => orderTv({ type: "seek", seconds }),
  setVolume: (volume: number) => orderTv({ type: "volume", volume }),
  setMuted: (muted: boolean) => orderTv({ type: "mute", muted }),
  onEvent: (handler: (event: PlayerEvent) => void): Promise<UnlistenFn> =>
    listen<PlayerEvent>("cast", ({ payload }) => handler(payload)),
};

/** Mismos nombres que en apps/desktop/src-tauri/src/juntos.rs. */
export interface TogetherVideo {
  start: number;
  duration: number | null;
  title: string;
  languages: string[];
  /** Si no se eligió ninguno, se busca en estos idiomas. */
  subtitleLanguages: string[];
  audio: number | null;
  subtitleTrack: number | null;
  subtitleUrl: string | null;
  subtitleDelay: number;
  subtitleScale: number;
}

/** El video se ve en Cinito, en el navegador, que se lo transmite a la otra persona. */
export const together = {
  /** Da la dirección de la página, o nada si ya se pidió otra cosa. */
  open: async (source: PlayableSource, video: TogetherVideo): Promise<string | undefined> => {
    const mine = ++turn;
    const url = await webUrl(source);
    if (mine !== turn) return undefined;
    return invoke<string>("together_open", {
      video: { ...video, url, headers: source.headers },
    });
  },
  close: async () => {
    turn += 1;
    await Promise.all([invoke<void>("together_close"), invoke<void>("p2p_close")]);
  },
  onEvent: (handler: (event: PlayerEvent) => void): Promise<UnlistenFn> =>
    listen<PlayerEvent>("together", ({ payload }) => handler(payload)),
};

/** Segundos desde el inicio del video. */
export interface Intro {
  start: number;
  end: number;
}

export const findIntro = (episode: {
  imdb: string;
  season: number;
  episode: number;
  duration: number;
}) => invoke<Intro | null>("find_intro", episode);

/** Mismos nombres que en apps/desktop/src-tauri/src/media.rs. */
export interface MediaVideo {
  title: string;
  episode: string | undefined;
  image: string | undefined;
  hasNext: boolean;
}

/** Lo que se pide con las teclas multimedia, los audífonos o el panel del sistema. */
export type MediaOrder =
  | { type: "play" | "pause" | "toggle" | "stop" | "next" }
  | { type: "skip" | "seek"; seconds: number }
  | { type: "volume"; volume: number };

export const mediaControls = {
  show: (video: MediaVideo) => invoke<void>("media_show", { video }),
  hide: () => invoke<void>("media_show", { video: null }),
  onOrder: (handler: (order: MediaOrder) => void): Promise<UnlistenFn> =>
    listen<MediaOrder>("media", ({ payload }) => handler(payload)),
};

export async function toggleFullscreen(): Promise<void> {
  const window = getCurrentWindow();
  await window.setFullscreen(!(await window.isFullscreen()));
}

/** Devuelve si la ventana estaba en pantalla completa. */
export async function exitFullscreen(): Promise<boolean> {
  const window = getCurrentWindow();
  const wasFullscreen = await window.isFullscreen();
  if (wasFullscreen) await window.setFullscreen(false);
  return wasFullscreen;
}
