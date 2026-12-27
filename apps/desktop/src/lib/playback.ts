import { useSyncExternalStore } from "react";
import { readSetting, saveSetting } from "./settings";

/** Cómo le gusta a cada quien que se vea un video. */
export interface PlaybackSettings {
  /** `null`: los subtítulos van en el mismo idioma que el audio. */
  subtitleLanguage: string | null;
  autoNext: boolean;
  /** Segundos que espera antes de pasar al siguiente capítulo. */
  nextSeconds: number;
  /** Segundos que avanzan o retroceden las flechas. */
  seekStep: number;
  hardware: boolean;
  /** 1 es el tamaño normal. */
  subtitleSize: number;
  subtitleColor: string;
  subtitleOutline: number;
  subtitleBackground: number;
}

export const DEFAULTS: PlaybackSettings = {
  subtitleLanguage: null,
  autoNext: true,
  nextSeconds: 10,
  seekStep: 10,
  hardware: true,
  subtitleSize: 1,
  subtitleColor: "#FFFFFF",
  subtitleOutline: 3,
  subtitleBackground: 0,
};

export const WAITS = [5, 10, 15, 30];
export const SEEK_STEPS = [5, 10, 15, 30];

export const resizeSubtitles = (size: number, way: 1 | -1) =>
  Math.round(Math.min(3, Math.max(0.5, size + way * 0.1)) * 10) / 10;

const KEY = "playback";
let current = DEFAULTS;
const listeners = new Set<() => void>();

/** Se lee antes de dibujar, para que el primer video ya salga como se pidió. */
export async function loadPlayback(): Promise<void> {
  try {
    current = { ...DEFAULTS, ...(await readSetting<Partial<PlaybackSettings>>(KEY)) };
  } catch (error) {
    console.error(error);
  }
}

function change(next: Partial<PlaybackSettings>): void {
  current = { ...current, ...next };
  listeners.forEach((listener) => listener());
  saveSetting(KEY, current).catch(console.error);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function usePlayback() {
  return [useSyncExternalStore(subscribe, () => current), change] as const;
}
