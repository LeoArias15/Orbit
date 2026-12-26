const MANIFEST = "/manifest.json";

export class AddonUrlError extends Error {}

/** Convierte lo que pega una persona en la dirección del manifiesto. */
export function normalizeAddonUrl(input: string): string {
  const trimmed = input.trim().replace(/^stremio:\/\//i, "https://");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AddonUrlError("Eso no parece un enlace. Pega el enlace completo del Add-on.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new AddonUrlError("El enlace tiene que empezar por https:// o stremio://.");
  }
  url.hash = "";
  if (!url.pathname.endsWith(MANIFEST)) {
    url.pathname = url.pathname.replace(/\/(configure\/?)?$/, "") + MANIFEST;
  }
  return url.href;
}

export type ExtraArgs = Record<string, string | number>;

/** Dirección de un recurso, junto al manifiesto y con sus mismos parámetros. */
export function resourceUrl(
  manifestUrl: string,
  resource: string,
  type: string,
  id: string,
  extra: ExtraArgs = {},
): string {
  const url = new URL(manifestUrl);
  const args = Object.entries(extra)
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .join("&");
  const path = [resource, type, id].map(encodeURIComponent);
  if (args) path.push(args);
  url.pathname = `${url.pathname.slice(0, -MANIFEST.length)}/${path.join("/")}.json`;
  return url.href;
}

/** Página donde se configura un Add-on. */
export function configureUrl(manifestUrl: string): string {
  const url = new URL(manifestUrl);
  url.pathname = `${url.pathname.slice(0, -MANIFEST.length)}/configure`;
  return url.href;
}

/** Logo de un Add-on. Algunos lo dan como ruta junto al manifiesto. */
export function logoUrl(manifestUrl: string, logo: string | undefined): string | undefined {
  if (!logo || !URL.canParse(logo, manifestUrl)) return undefined;
  const url = new URL(logo, manifestUrl);
  return ["https:", "http:", "data:"].includes(url.protocol) ? url.href : undefined;
}
