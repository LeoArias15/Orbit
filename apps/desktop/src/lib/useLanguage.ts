import { LANGUAGES } from "@orbit/addons";
import { useEffect, useState } from "react";
import { useLocale } from "./i18n";
import { readSetting, saveSetting } from "./settings";

const KEY = "language";

/** Idioma en el que se prefiere ver todo. Mientras no se elija, el de la interfaz. */
export function useLanguage() {
  const locale = useLocale();
  const [chosen, setLanguage] = useState<string>();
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
  return [chosen ?? locale, choose] as const;
}
