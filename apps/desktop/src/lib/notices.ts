import { useSyncExternalStore } from "react";
import { readSetting, saveSetting } from "./settings";

/**
 * Qué se avisa. Van sueltos en settings.json porque el aviso con Orbit cerrado
 * también lee `notifyEpisodes`. Si faltan, cuentan como encendidos.
 */
export type Notice = "notifyEpisodes" | "notifyUpdates";

let current: Record<Notice, boolean> = { notifyEpisodes: true, notifyUpdates: true };
const listeners = new Set<() => void>();

export const notifies = (notice: Notice) => current[notice];

export async function loadNotices(): Promise<void> {
  try {
    for (const notice of Object.keys(current) as Notice[]) {
      current[notice] = (await readSetting<boolean>(notice)) ?? true;
    }
  } catch (error) {
    console.error(error);
  }
}

function change(notice: Notice, on: boolean): void {
  current = { ...current, [notice]: on };
  listeners.forEach((listener) => listener());
  saveSetting(notice, on).catch(console.error);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useNotices() {
  return [useSyncExternalStore(subscribe, () => current), change] as const;
}
