import type { Addon } from "@orbit/addons";
import { load } from "@tauri-apps/plugin-store";
import { useEffect, useRef, useState } from "react";
import { ON_TV } from "./device";
import { errorText } from "./errorText";
import { t } from "./i18n";
import { newStarters } from "./starterAddons";

const KEY = "addons";
/** Los de inicio que ya se pusieron: si la persona quita uno, no vuelve. */
const GIVEN = "starters";
/** Lo que se espera a los de inicio antes de mostrar Orbit sin ellos. */
const PATIENCE = 6000;
const openStore = () => load("addons.json", { autoSave: false, defaults: { [KEY]: [] } });

export interface InstalledAddon extends Addon {
  /** Sigue instalado, pero Orbit no le pregunta. */
  off?: boolean;
}

export interface InstalledAddons {
  /** En el orden en que se consultan. `undefined` mientras se leen del disco. */
  addons: InstalledAddon[] | undefined;
  error: string | undefined;
  install: (addon: Addon) => Promise<void>;
  remove: (addon: Addon) => Promise<void>;
  setOn: (addon: Addon, on: boolean) => Promise<void>;
  moveUp: (addon: Addon) => Promise<void>;
}

export function useAddons(): InstalledAddons {
  const [addons, setAddons] = useState<InstalledAddon[]>();
  const [error, setError] = useState<string>();
  const current = useRef<InstalledAddon[]>([]);

  useEffect(() => {
    openStore()
      .then((store) => store.get<InstalledAddon[]>(KEY))
      .then((saved) => {
        current.current = saved ?? [];
        if (!ON_TV || current.current.length > 0) setAddons(current.current);
        if (ON_TV) return addStarters();
      })
      .catch((reason) => {
        setError(t("No se pudieron leer tus Add-ons. {reason}", { reason: errorText(reason) }));
        setAddons([]);
      });
  }, []);

  const save = async (next: InstalledAddon[]) => {
    const store = await openStore();
    await store.set(KEY, next);
    await store.save();
    current.current = next;
    setAddons(next);
  };

  const addStarters = async () => {
    const late = setTimeout(() => setAddons(current.current), PATIENCE);
    try {
      const store = await openStore();
      const given = (await store.get<string[]>(GIVEN)) ?? [];
      const starters = await newStarters(given);
      if (starters.length === 0) return;
      await store.set(GIVEN, [...given, ...starters.map(({ manifestUrl }) => manifestUrl)]);
      await save([...current.current, ...starters.filter((it) => indexOf(it) < 0)]);
    } finally {
      clearTimeout(late);
      setAddons(current.current);
    }
  };

  const indexOf = (addon: Addon) =>
    current.current.findIndex((it) => it.manifestUrl === addon.manifestUrl);

  return {
    addons,
    error,
    setOn: (addon, on) =>
      save(
        current.current.with(indexOf(addon), {
          manifestUrl: addon.manifestUrl,
          manifest: addon.manifest,
          ...(!on && { off: true }),
        }),
      ),
    moveUp: (addon) => {
      const index = indexOf(addon);
      return index > 0
        ? save(current.current.toSpliced(index, 1).toSpliced(index - 1, 0, addon))
        : Promise.resolve();
    },
    // Instalar de nuevo el mismo enlace lo actualiza sin moverlo de sitio.
    install: (addon) => {
      const index = indexOf(addon);
      return save(
        index < 0 ? [...current.current, addon] : current.current.with(index, addon),
      );
    },
    remove: (addon) =>
      save(current.current.filter((it) => it.manifestUrl !== addon.manifestUrl)),
  };
}
