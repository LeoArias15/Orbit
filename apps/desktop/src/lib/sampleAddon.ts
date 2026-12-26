/*
 * El Add-on de prueba viene con la aplicación, sin servidor. Usa una dirección
 * reservada que nunca existe en internet, y el resto de Orbit lo trata como a
 * cualquier otro.
 */
const HOST = "http://cine-abierto.orbit.invalid";
const FOLDER = "../../../../addons/cine-abierto";

const files = import.meta.glob("../../../../addons/cine-abierto/**/*.json", {
  eager: true,
  import: "default",
});

export const SAMPLE_ADDON_URL = `${HOST}/manifest.json`;

export function sampleAddonResponse(url: string): unknown {
  if (!url.startsWith(`${HOST}/`)) return undefined;
  const file = files[FOLDER + url.slice(HOST.length)];
  if (file === undefined) throw new Error("El Add-on de prueba no tiene ese contenido.");
  return file;
}
