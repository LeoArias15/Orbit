import { addonClient } from "./backend";
import { SAMPLE_ADDON_URL } from "./sampleAddon";
import type { InstalledAddon } from "./useAddons";

/**
 * Los que trae la tele, donde escribir un enlace con el control cuesta: catálogo,
 * subtítulos, Torrentio y video abierto. Se quitan como cualquier otro.
 */
const STARTERS = [
  "https://v3-cinemeta.strem.io/manifest.json",
  "https://opensubtitles-v3.strem.io/manifest.json",
  "https://torrentio.strem.fun/sort=seeders%7Clanguage=latino/manifest.json",
  SAMPLE_ADDON_URL,
];

/** Los que aún no se han puesto en esta tele. El que no responda queda para la próxima vez. */
export async function newStarters(given: string[]): Promise<InstalledAddon[]> {
  const found = await Promise.allSettled(
    STARTERS.filter((url) => !given.includes(url)).map((url) => addonClient.inspect(url)),
  );
  return found.flatMap((it) => (it.status === "fulfilled" ? it.value : []));
}
