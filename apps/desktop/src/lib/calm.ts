import { useSyncExternalStore } from "react";
import { readSetting, saveSetting } from "./settings";

/** «Menos animaciones»: quita lo que se mueve solo por adorno. */
const KEY = "calm";
let current = false;
const listeners = new Set<() => void>();

function apply(on: boolean): void {
  current = on;
  document.documentElement.toggleAttribute("data-calm", on);
  listeners.forEach((listener) => listener());
}

export async function loadCalm(): Promise<void> {
  try {
    apply((await readSetting<boolean>(KEY)) ?? false);
  } catch (error) {
    console.error(error);
  }
}

function change(on: boolean): void {
  apply(on);
  saveSetting(KEY, on).catch(console.error);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useCalm() {
  return [useSyncExternalStore(subscribe, () => current), change] as const;
}
