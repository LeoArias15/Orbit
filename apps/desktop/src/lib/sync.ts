/**
 * Sincronización automática con Orbit Web (/api/state del servidor casero):
 * Add-ons, biblioteca (con vistos y progreso), ajustes y P2P.
 * La dirección y el token se configuran en Ajustes > Sincronización
 * (claves locales `syncUrl`/`syncToken`, no se sincronizan).
 * Si el servidor no responde, la app funciona igual que siempre.
 */
import { load } from "@tauri-apps/plugin-store";
import { libraryFile, p2p, type P2pSettings } from "./backend";

const SETTING_KEYS = [
  "locale", "language", "country", "hiddenPlatforms", "calm",
  "playback", "notifyEpisodes", "notifyUpdates", "episodesSeenAt",
];

interface Meta {
  revision: number;
  addonsSeen: Record<string, string>;
  addonsHashes: Record<string, string>;
  addonsRemoved: Record<string, string>;
  settingsTimes: Record<string, string>;
  p2pUpdatedAt: string | null;
}
const emptyMeta = (): Meta => ({
  revision: 0, addonsSeen: {}, addonsHashes: {}, addonsRemoved: {},
  settingsTimes: {}, p2pUpdatedAt: null,
});

interface SyncState {
  revision: number;
  updatedAt: string | null;
  library: unknown;
  addons: { items: Array<Record<string, unknown>>; removed: Record<string, string>; updatedAt: string | null };
  settings: Record<string, { value: unknown; updatedAt: string }>;
  p2pSettings: (P2pSettings & { updatedAt?: string }) | null;
}

const settingsStore = () => load("settings.json", { autoSave: false, defaults: {} });
const addonsStore = () => load("addons.json", { autoSave: false, defaults: { addons: [] } });

async function config(): Promise<{ base: string; token: string }> {
  const store = await settingsStore();
  const url = (await store.get<string>("syncUrl")) || "http://127.0.0.1:8787";
  const token = (await store.get<string>("syncToken")) || "";
  return { base: url.replace(/\/$/, ""), token };
}

async function readMeta(): Promise<Meta> {
  const store = await settingsStore();
  return { ...emptyMeta(), ...((await store.get<Meta>("syncMeta")) ?? {}) };
}
async function writeMeta(meta: Meta): Promise<void> {
  const store = await settingsStore();
  await store.set("syncMeta", meta);
  await store.save();
}

async function collect(meta: Meta): Promise<SyncState> {
  const now = new Date().toISOString();
  const addons = (await (await addonsStore()).get<Array<Record<string, unknown>>>("addons")) ?? [];
  const items: Array<Record<string, unknown>> = addons.map((item) => {
    const url = String(item.manifestUrl || "");
    const { _syncAt, ...rest } = item;
    const hash = JSON.stringify(rest);
    const stamp = meta.addonsHashes[url] === hash && meta.addonsSeen[url]
      ? meta.addonsSeen[url] : now;
    meta.addonsSeen[url] = stamp;
    meta.addonsHashes[url] = hash;
    delete meta.addonsRemoved[url];
    return { ...item, _syncAt: stamp };
  });
  for (const url of Object.keys(meta.addonsSeen)) {
    if (!items.some((item) => item.manifestUrl === url)) {
      meta.addonsRemoved[url] = now;
      delete meta.addonsSeen[url];
      delete meta.addonsHashes[url];
    }
  }
  const store = await settingsStore();
  const settings: SyncState["settings"] = {};
  for (const key of SETTING_KEYS) {
    const value = await store.get(key);
    if (value !== undefined) {
      settings[key] = { value, updatedAt: meta.settingsTimes[key] || now };
    }
  }
  let library: unknown = null;
  try {
    const json = await libraryFile.read();
    library = json ? JSON.parse(json) : null;
  } catch { library = null; }
  let p2pSettings: SyncState["p2pSettings"] = null;
  try {
    const overview = await p2p.overview();
    p2pSettings = { ...overview.settings, updatedAt: meta.p2pUpdatedAt || now };
  } catch { /* sin P2P no pasa nada */ }
  return {
    revision: meta.revision, updatedAt: now,
    library: library && typeof library === "object" && "entries" in (library as object) ? library : null,
    addons: { items, removed: meta.addonsRemoved, updatedAt: now },
    settings, p2pSettings,
  };
}

async function apply(state: SyncState, meta: Meta): Promise<void> {
  const items = state.addons?.items ?? [];
  const addons = await addonsStore();
  await addons.set("addons", items);
  await addons.save();
  meta.addonsSeen = Object.fromEntries(
    items.map((item) => [String(item.manifestUrl), String(item._syncAt || state.updatedAt || "")]),
  );
  meta.addonsHashes = Object.fromEntries(items.map((item) => {
    const { _syncAt, ...rest } = item;
    return [String(item.manifestUrl), JSON.stringify(rest)];
  }));
  meta.addonsRemoved = state.addons?.removed ?? {};
  const store = await settingsStore();
  for (const [key, entry] of Object.entries(state.settings ?? {})) {
    await store.set(key, entry.value);
    meta.settingsTimes[key] = entry.updatedAt;
  }
  await store.save();
  if (state.library) await libraryFile.write(JSON.stringify(state.library));
  if (state.p2pSettings) {
    const { updatedAt, ...settings } = state.p2pSettings;
    await p2p.configure(settings).catch(() => undefined);
    meta.p2pUpdatedAt = updatedAt ?? null;
  }
  meta.revision = state.revision;
  await writeMeta(meta);
}

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const { base, token } = await config();
  return fetch(`${base}${path}`, {
    ...init,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  });
}

let lastHash = "";
let lastSettings: Record<string, unknown> = {};
let lastP2p = "";
let pushing = false;

async function snapshotSettings(): Promise<Record<string, unknown>> {
  const store = await settingsStore();
  const out: Record<string, unknown> = {};
  for (const key of SETTING_KEYS) out[key] = await store.get(key);
  return out;
}

async function push(): Promise<void> {
  if (pushing) return;
  const meta = await readMeta();
  const before = await collect(meta);
  if (JSON.stringify(before) === lastHash) return;
  const now = new Date().toISOString();
  const current = await snapshotSettings();
  for (const key of SETTING_KEYS) {
    if (JSON.stringify(lastSettings[key]) !== JSON.stringify(current[key])) {
      meta.settingsTimes[key] = now;
    }
  }
  lastSettings = current;
  const p2pNow = JSON.stringify((await p2p.overview().catch(() => null))?.settings ?? null);
  if (p2pNow !== lastP2p) { meta.p2pUpdatedAt = now; lastP2p = p2pNow; }
  const state = await collect(meta);
  pushing = true;
  try {
    const r = await api("/api/state", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(state),
    });
    if (!r.ok) return;
    const merged = (await r.json()) as SyncState;
    const changedElsewhere =
      JSON.stringify(merged.addons?.items ?? []) !== JSON.stringify(state.addons.items) ||
      JSON.stringify(merged.library) !== JSON.stringify(state.library);
    await apply(merged, meta);
    lastHash = JSON.stringify(await collect(await readMeta()));
    if (changedElsewhere) location.reload();
  } catch { /* servidor apagado: se reintenta en el siguiente ciclo */ }
  finally { pushing = false; }
}

/** Fusión inicial antes de pintar. Si el servidor no responde, sigue local. */
export async function syncOnStart(): Promise<void> {
  try {
    const meta = await readMeta();
    const local = await collect(meta);
    const r = await api("/api/state", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(local),
    });
    if (r.ok) await apply((await r.json()) as SyncState, meta);
  } catch { /* modo local */ }
  lastSettings = await snapshotSettings().catch(() => ({}));
  lastP2p = JSON.stringify((await p2p.overview().catch(() => null))?.settings ?? null);
  lastHash = JSON.stringify(await collect(await readMeta()).catch(() => ({})));
  setInterval(() => { void push(); }, 3000);
  setInterval(async () => {
    try {
      const meta = await readMeta();
      if (JSON.stringify(await collect(meta)) !== lastHash) return;
      const r = await api("/api/state");
      if (!r.ok) return;
      const state = (await r.json()) as SyncState;
      if (state.revision > meta.revision) {
        await apply(state, meta);
        location.reload();
      }
    } catch { /* sin servidor */ }
  }, 60_000);
}
