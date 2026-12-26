import { LANGUAGES } from "@orbit/addons";
import { load } from "@tauri-apps/plugin-store";
import { useEffect, useState } from "react";

const KEY = "language";
/** El mismo de la interfaz. El del sistema puede no ser el de la persona. */
const initial = "es";
const openStore = () => load("settings.json", { autoSave: false, defaults: { [KEY]: initial } });

/** Idioma en el que se prefiere ver todo. */
export function useLanguage() {
  const [language, setLanguage] = useState(initial);
  useEffect(() => {
    openStore()
      .then((store) => store.get<string>(KEY))
      .then((saved) => {
        if (saved && LANGUAGES.includes(saved)) setLanguage(saved);
      })
      .catch(console.error);
  }, []);

  const choose = (next: string) => {
    setLanguage(next);
    openStore()
      .then(async (store) => {
        await store.set(KEY, next);
        await store.save();
      })
      .catch(console.error);
  };
  return [language, choose] as const;
}
