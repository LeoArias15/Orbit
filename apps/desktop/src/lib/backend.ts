import { invoke } from "@tauri-apps/api/core";
import { type UnlistenFn, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  AddonClient,
  type Device,
  type PlayableSource,
  type SourceCheck,
  remember,
} from "@orbit/addons";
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
export const checkSource = ({ url, headers }: PlayableSource, addonUrl: string) =>
  check(url, headers, addonUrl);

/** Lo próximo que se pida vendrá de los Add-ons y no de la memoria. */
export function forgetAnswers() {
  fetchAnswer.forget();
  check.forget();
}

export const libraryFile = {
  read: () => invoke<string | null>("read_library"),
  write: (json: string) => invoke<void>("write_library", { json }),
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

export const player = {
  load: ({ url, headers }: PlayableSource, start: number, languages: string[]) =>
    invoke<void>("player_load", { url, headers, start, languages }),
  stop: () => invoke<void>("player_stop"),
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
