import { load } from "@tauri-apps/plugin-store";

const open = () => load("settings.json", { autoSave: false, defaults: {} });

export const readSetting = async <T>(key: string): Promise<T | undefined> =>
  (await open()).get<T>(key);

export async function saveSetting(key: string, value: unknown): Promise<void> {
  const store = await open();
  await store.set(key, value);
  await store.save();
}
