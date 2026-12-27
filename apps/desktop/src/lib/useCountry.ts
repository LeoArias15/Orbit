import { useEffect, useState } from "react";
import { readSetting, saveSetting } from "./settings";

const KEY = "country";

/** País del que se muestran las plataformas. `null` si la persona aún no lo escoge. */
export function useCountry() {
  const [country, setCountry] = useState<string | null>();
  useEffect(() => {
    readSetting<string>(KEY)
      .then((saved) => setCountry(saved ?? null))
      .catch((error) => {
        console.error(error);
        setCountry(null);
      });
  }, []);

  const choose = (next: string) => {
    setCountry(next);
    saveSetting(KEY, next).catch(console.error);
  };
  return [country, choose] as const;
}

/** El país de la zona horaria de la computadora, para proponerlo. */
export function suggestedCountry(countries: string[]): string | undefined {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return countries.find((code) => timeZonesOf(code).includes(timeZone));
}

/** Falta en los tipos de TypeScript, y es función o propiedad según la versión. */
interface ZonedLocale {
  getTimeZones?: () => string[] | undefined;
  timeZones?: string[];
}

function timeZonesOf(country: string): string[] {
  const locale = new Intl.Locale("und", { region: country }) as ZonedLocale;
  return locale.getTimeZones?.() ?? locale.timeZones ?? [];
}
