import type { z } from "zod";
import {
  type Catalog,
  type Manifest,
  type Meta,
  type MetaPreview,
  type Stream,
  type Subtitle,
  type Video,
  catalogResponseSchema,
  manifestSchema,
  metaResponseSchema,
  streamsResponseSchema,
  subtitlesResponseSchema,
} from "./schemas";
import { type TitleIdentity, imdbIdOf, isSameTitle } from "./sameTitle";
import { type ExtraArgs, normalizeAddonUrl, resourceUrl } from "./urls";

/** Descarga un JSON. Lo aporta cada aplicación. */
export type FetchJson = (url: string) => Promise<unknown>;

export interface Addon {
  manifestUrl: string;
  manifest: Manifest;
}

export interface AddonFailure {
  addon: Addon;
  message: string;
}

/** Lo que respondieron varios Add-ons: uno caído no tapa a los demás. */
export interface Gathered<T> {
  results: { addon: Addon; items: T[] }[];
  failures: AddonFailure[];
}

/** Tamaño de página del formato de Stremio. */
export const PAGE_SIZE = 100;

/** Catálogos en los que se busca un mismo título, por Add-on. */
const MATCH_CATALOGS = 3;

export class AddonResponseError extends Error {}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  return error instanceof Error ? error.message : "Error desconocido";
}

/** ¿Hay que preguntar a este Add-on por este contenido? */
export function supports(
  manifest: Manifest,
  resource: string,
  type: string,
  id: string,
): boolean {
  return manifest.resources.some((entry) => {
    if (entry.name !== resource) return false;
    const types = entry.types ?? manifest.types;
    const prefixes = entry.inherits ? manifest.idPrefixes : entry.idPrefixes;
    return (
      types.includes(type) &&
      (!prefixes?.length || prefixes.some((prefix) => id.startsWith(prefix)))
    );
  });
}

/** Dónde pueden tener la ficha de un título, en el orden en que se pregunta. */
export const metaUrls = (addons: Addon[], type: string, id: string): string[] =>
  addons
    .filter((it) => supports(it.manifest, "meta", type, id))
    .map((it) => resourceUrl(it.manifestUrl, "meta", type, id));

function supportsExtra(catalog: Catalog, name: string): boolean {
  return Boolean(
    catalog.extra?.some((extra) => extra.name === name) ||
      catalog.extraSupported?.includes(name),
  );
}

/**
 * Parámetros mínimos para pedir un catálogo además de los ya dados, o
 * `undefined` si falta alguno que no se puede adivinar, como la búsqueda.
 */
function requiredArgs(catalog: Catalog, given: ExtraArgs = {}): ExtraArgs | undefined {
  const required = new Set([
    ...(catalog.extra ?? []).filter((extra) => extra.isRequired).map((extra) => extra.name),
    ...(catalog.extraRequired ?? []),
  ]);
  const args = { ...given };
  for (const name of required) {
    if (name in args) continue;
    const option = catalog.extra?.find((extra) => extra.name === name)?.options?.[0];
    if (option === undefined) return undefined;
    args[name] = option;
  }
  return args;
}

export function browsableCatalogs(manifest: Manifest): Catalog[] {
  return manifest.catalogs.filter((catalog) => requiredArgs(catalog) !== undefined);
}

export function searchableCatalogs(manifest: Manifest): Catalog[] {
  return manifest.catalogs.filter(
    (catalog) =>
      supportsExtra(catalog, "search") && requiredArgs(catalog, { search: "" }) !== undefined,
  );
}

export class AddonClient {
  constructor(private readonly fetchJson: FetchJson) {}

  /** Lee el manifiesto de un enlace, sin instalar nada. */
  async inspect(input: string): Promise<Addon> {
    const manifestUrl = normalizeAddonUrl(input);
    const manifest = await this.request(manifestUrl, manifestSchema);
    return { manifestUrl, manifest };
  }

  async catalog(
    addon: Addon,
    catalog: Catalog,
    skip = 0,
  ): Promise<{ items: MetaPreview[]; hasMore: boolean }> {
    const args = requiredArgs(catalog);
    if (!args) throw new AddonResponseError("Este catálogo solo sirve para buscar.");
    if (skip > 0) args.skip = skip;
    const url = resourceUrl(addon.manifestUrl, "catalog", catalog.type, catalog.id, args);
    const { metas } = await this.request(url, catalogResponseSchema);
    return {
      items: metas,
      hasMore: supportsExtra(catalog, "skip") && metas.length >= PAGE_SIZE,
    };
  }

  async search(addon: Addon, catalog: Catalog, query: string): Promise<MetaPreview[]> {
    const args = requiredArgs(catalog, { search: query });
    if (!args) throw new AddonResponseError("Este catálogo no permite buscar.");
    const url = resourceUrl(addon.manifestUrl, "catalog", catalog.type, catalog.id, args);
    return (await this.request(url, catalogResponseSchema)).metas;
  }

  /** Ficha del primer Add-on, por orden de instalación, que la tenga. */
  async meta(addons: Addon[], type: string, id: string): Promise<Meta | undefined> {
    for (const url of metaUrls(addons, type, id)) {
      try {
        return (await this.request(url, metaResponseSchema)).meta;
      } catch {
        // Otro Add-on puede tenerla.
      }
    }
    return undefined;
  }

  streams(addons: Addon[], type: string, videoId: string): Promise<Gathered<Stream>> {
    return this.gather(
      addons,
      "stream",
      type,
      videoId,
      async (url) => (await this.request(url, streamsResponseSchema)).streams,
    );
  }

  /**
   * Fuentes de una película, también de los Add-ons que la conocen con otro
   * identificador.
   */
  async movieStreams(addons: Addon[], title: TitleIdentity): Promise<Gathered<Stream>> {
    const { type, id } = title;
    const imdbId = imdbIdOf(title);
    const direct = await Promise.all(
      addons.map(async (addon) => {
        // El identificador común sirve si el Add-on no entiende el propio.
        const known = [id, imdbId].find(
          (it) => it !== undefined && supports(addon.manifest, "stream", type, it),
        );
        const answer = known === undefined ? undefined : await this.streams([addon], type, known);
        if (answer?.failures.length || answer?.results.some(({ items }) => items.length > 0)) {
          return answer;
        }
        // Un Add-on sin prefijos acepta cualquier identificador, aunque no lo conozca.
        const other = await this.findSame(addon, title);
        return other && other.id !== known ? this.streams([addon], type, other.id) : answer;
      }),
    );
    const answers = direct.filter((answer) => answer !== undefined);
    return {
      results: answers.flatMap(({ results }) => results),
      failures: answers.flatMap(({ failures }) => failures),
    };
  }

  /** El mismo título en los catálogos de un Add-on con identificadores propios. */
  private async findSame(addon: Addon, title: TitleIdentity): Promise<MetaPreview | undefined> {
    const { manifest } = addon;
    if (!manifest.resources.some(({ name }) => name === "stream")) return undefined;
    const searchable = new Set(searchableCatalogs(manifest));
    const catalogs = manifest.catalogs
      .filter((it) => it.type === title.type && (searchable.has(it) || requiredArgs(it)))
      .slice(0, MATCH_CATALOGS);
    const pages = await Promise.allSettled(
      catalogs.map(async (it) =>
        searchable.has(it)
          ? this.search(addon, it, title.name)
          : (await this.catalog(addon, it)).items,
      ),
    );
    return pages
      .flatMap((page) => (page.status === "fulfilled" ? page.value : []))
      .find(
        (it) => isSameTitle(it, title) && supports(manifest, "stream", it.type, it.id),
      );
  }

  /** `args` describe el archivo: ver `subtitleArgs`. */
  subtitles(
    addons: Addon[],
    type: string,
    videoId: string,
    args: ExtraArgs = {},
  ): Promise<Gathered<Subtitle>> {
    return this.gather(
      addons,
      "subtitles",
      type,
      videoId,
      async (url) => (await this.request(url, subtitlesResponseSchema)).subtitles,
      args,
    );
  }

  private async gather<T>(
    addons: Addon[],
    resource: string,
    type: string,
    id: string,
    load: (url: string) => Promise<T[]>,
    args: ExtraArgs = {},
  ): Promise<Gathered<T>> {
    const gathered: Gathered<T> = { results: [], failures: [] };
    const asked = addons.filter((addon) => supports(addon.manifest, resource, type, id));
    const answers = await Promise.allSettled(
      asked.map((addon) => load(resourceUrl(addon.manifestUrl, resource, type, id, args))),
    );
    answers.forEach((answer, index) => {
      const addon = asked[index]!;
      if (answer.status === "fulfilled") {
        gathered.results.push({ addon, items: answer.value });
      } else {
        gathered.failures.push({ addon, message: errorMessage(answer.reason) });
      }
    });
    return gathered;
  }

  private async request<T extends z.ZodType>(url: string, schema: T): Promise<z.output<T>> {
    const result = schema.safeParse(await this.fetchJson(url));
    if (!result.success) {
      throw new AddonResponseError("La respuesta no tiene el formato de un Add-on de Stremio.");
    }
    return result.data;
  }
}

/** Una película no trae lista de videos: su único video es ella misma. */
export function videosOf(meta: Meta): Video[] {
  if (meta.videos.length > 0) return meta.videos;
  return [
    {
      id: meta.id,
      title: meta.name,
      released: undefined,
      season: undefined,
      episode: undefined,
      overview: undefined,
      thumbnail: undefined,
      streams: undefined,
    },
  ];
}
