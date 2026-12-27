import { load } from "@tauri-apps/plugin-store";
import { useEffect, useState } from "react";

const KEY = "hiddenPlatforms";
const openStore = () => load("settings.json", { autoSave: false, defaults: { [KEY]: [] } });

/** Plataformas que la persona no quiere en Inicio. */
export function useHiddenPlatforms() {
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    openStore()
      .then((store) => store.get<string[]>(KEY))
      .then((saved) => setHidden(saved ?? []))
      .catch(console.error);
  }, []);

  const setShown = (id: string, shown: boolean) => {
    const next = shown ? hidden.filter((it) => it !== id) : [...hidden, id];
    setHidden(next);
    openStore()
      .then(async (store) => {
        await store.set(KEY, next);
        await store.save();
      })
      .catch(console.error);
  };
  return { hidden, setShown };
}
