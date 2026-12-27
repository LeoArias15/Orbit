import { LANGUAGES } from "@orbit/addons";
import { useEffect, useState } from "react";
import { readSetting, saveSetting } from "./settings";

const KEY = "language";
/** El mismo de la interfaz. El del sistema puede no ser el de la persona. */
const initial = "es";

/** Idioma en el que se prefiere ver todo. */
export function useLanguage() {
  const [language, setLanguage] = useState(initial);
  useEffect(() => {
    readSetting<string>(KEY)
      .then((saved) => {
        if (saved && LANGUAGES.includes(saved)) setLanguage(saved);
      })
      .catch(console.error);
  }, []);

  const choose = (next: string) => {
    setLanguage(next);
    saveSetting(KEY, next).catch(console.error);
  };
  return [language, choose] as const;
}
