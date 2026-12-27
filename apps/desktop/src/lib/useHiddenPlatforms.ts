import { useEffect, useState } from "react";
import { readSetting, saveSetting } from "./settings";

const KEY = "hiddenPlatforms";

/** Plataformas que la persona no quiere en Inicio. */
export function useHiddenPlatforms() {
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    readSetting<string[]>(KEY)
      .then((saved) => setHidden(saved ?? []))
      .catch(console.error);
  }, []);

  const setShown = (id: string, shown: boolean) => {
    const next = shown ? hidden.filter((it) => it !== id) : [...hidden, id];
    setHidden(next);
    saveSetting(KEY, next).catch(console.error);
  };
  return { hidden, setShown };
}
