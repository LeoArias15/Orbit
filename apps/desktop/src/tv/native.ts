/*
 * En la tele no hay Tauri: la interfaz habla con apps/tv por un canal de mensajes.
 * Este archivo ocupa el lugar de los paquetes de Tauri (ver vite.config.ts) y
 * ofrece de cada uno solo lo que Orbit usa.
 */

/** Lo pone Android en la página, y solo en la de Orbit. */
interface Port {
  postMessage: (message: string) => void;
  onmessage: ((event: { data: string }) => void) | null;
}

declare global {
  interface Window {
    orbitNative: Port;
  }
}

/** Mismos nombres que en apps/tv/app/src/main/java/app/orbit/tv/Bridge.kt. */
type Message =
  | { id: number; value: unknown }
  | { id: number; error: string }
  | { event: string; payload: unknown }
  | { channel: number; payload: unknown };

interface Waiting {
  resolve: (value: unknown) => void;
  reject: (error: string) => void;
}

type Handler = (payload: unknown) => void;

let last = 0;
const waiting = new Map<number, Waiting>();
const channels = new Map<number, Handler>();
const listeners = new Map<string, Set<Handler>>();

const port = window.orbitNative;
port.onmessage = ({ data }) => {
  const message = JSON.parse(data) as Message;
  if ("event" in message) {
    for (const listener of listeners.get(message.event) ?? []) listener(message.payload);
  } else if ("channel" in message) {
    channels.get(message.channel)?.(message.payload);
  } else {
    const call = waiting.get(message.id);
    waiting.delete(message.id);
    if ("error" in message) call?.reject(message.error);
    else call?.resolve(message.value);
  }
};

export function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const id = ++last;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as Waiting["resolve"], reject });
    port.postMessage(JSON.stringify({ id, command, args }));
  });
}

/** Por donde una orden larga cuenta cómo va. */
export class Channel<T> {
  readonly id = ++last;

  constructor(onMessage: (message: T) => void) {
    channels.set(this.id, onMessage as Handler);
  }

  toJSON() {
    return this.id;
  }
}

export async function listen<T>(
  event: string,
  handler: (event: { payload: T }) => void,
): Promise<() => void> {
  const listener: Handler = (payload) => handler({ payload: payload as T });
  const all = listeners.get(event) ?? new Set();
  listeners.set(event, all.add(listener));
  return () => void all.delete(listener);
}

export const getVersion = () => invoke<string>("app_version");

/** En la tele, Orbit siempre ocupa toda la pantalla. */
export const getCurrentWindow = () => ({
  isFullscreen: async () => false,
  setFullscreen: async (_: boolean) => {},
});

interface Store {
  get: <T>(key: string) => Promise<T | undefined>;
  set: (key: string, value: unknown) => Promise<void>;
  save: () => Promise<void>;
}

const stores = new Map<string, Promise<Store>>();

export function load(file: string): Promise<Store> {
  const open = stores.get(file) ?? openStore(file);
  stores.set(file, open);
  // Si no se pudo leer, la próxima vez se intenta de nuevo.
  open.catch(() => stores.delete(file));
  return open;
}

async function openStore(file: string): Promise<Store> {
  const values = JSON.parse((await invoke<string | null>("read_store", { file })) ?? "{}");
  return {
    get: async <T>(key: string) => values[key] as T | undefined,
    set: async (key, value) => {
      values[key] = value;
    },
    save: () => invoke<void>("write_store", { file, json: JSON.stringify(values) }),
  };
}
