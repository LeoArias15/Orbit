import { type Addon, errorMessage } from "@orbit/addons";
import { load } from "@tauri-apps/plugin-store";
import { useEffect, useRef, useState } from "react";

const KEY = "addons";
const openStore = () => load("addons.json", { autoSave: false, defaults: { [KEY]: [] } });

export interface InstalledAddons {
  /** `undefined` mientras se leen del disco. */
  addons: Addon[] | undefined;
  error: string | undefined;
  install: (addon: Addon) => Promise<void>;
  remove: (addon: Addon) => Promise<void>;
}

export function useAddons(): InstalledAddons {
  const [addons, setAddons] = useState<Addon[]>();
  const [error, setError] = useState<string>();
  const current = useRef<Addon[]>([]);

  useEffect(() => {
    openStore()
      .then((store) => store.get<Addon[]>(KEY))
      .then((saved) => {
        current.current = saved ?? [];
        setAddons(current.current);
      })
      .catch((reason) => {
        setError(`No se pudieron leer tus Add-ons. ${errorMessage(reason)}`);
        setAddons([]);
      });
  }, []);

  const save = async (next: Addon[]) => {
    const store = await openStore();
    await store.set(KEY, next);
    await store.save();
    current.current = next;
    setAddons(next);
  };

  return {
    addons,
    error,
    // Instalar de nuevo el mismo enlace lo actualiza sin moverlo de sitio.
    install: (addon) => {
      const index = current.current.findIndex((it) => it.manifestUrl === addon.manifestUrl);
      return save(
        index < 0 ? [...current.current, addon] : current.current.with(index, addon),
      );
    },
    remove: (addon) =>
      save(current.current.filter((it) => it.manifestUrl !== addon.manifestUrl)),
  };
}
