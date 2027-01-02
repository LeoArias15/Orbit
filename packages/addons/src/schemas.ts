import { z } from "zod";

/*
 * Formato de Stremio. Muchos Add-ons no lo cumplen del todo, así que lo opcional
 * que venga mal se ignora en vez de rechazar la respuesta entera.
 */
const text = z.string().optional().catch(undefined);
const texts = z.array(z.string()).optional().catch(undefined);
const flag = z.boolean().optional().catch(undefined);
/** Algunos Add-ons mandan números donde el formato pide texto. */
const label = z
  .union([z.string(), z.number()])
  .transform(String)
  .optional()
  .catch(undefined);

/** Lista que descarta los elementos que no se entienden. */
function listOf<T extends z.ZodType>(item: T) {
  return z.array(z.unknown()).transform((values) =>
    values.flatMap((value): z.output<T>[] => {
      const result = item.safeParse(value);
      return result.success ? [result.data] : [];
    }),
  );
}

const resource = z.union([
  z.string().transform((name) => ({
    name,
    types: undefined as string[] | undefined,
    idPrefixes: undefined as string[] | undefined,
    inherits: true,
  })),
  z
    .object({ name: z.string(), types: texts, idPrefixes: texts })
    .transform((value) => ({ ...value, inherits: false })),
]);

const catalogExtra = z.object({
  name: z.string(),
  isRequired: flag,
  options: z
    .array(z.string().nullable())
    .transform((options) => options.filter((option) => option !== null))
    .optional()
    .catch(undefined),
});

export const catalogSchema = z.object({
  type: z.string(),
  id: z.string(),
  name: text,
  extra: listOf(catalogExtra).optional().catch(undefined),
  // Forma antigua de declarar lo mismo que `extra`.
  extraSupported: texts,
  extraRequired: texts,
});

export const manifestSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string(),
  description: text,
  logo: text,
  types: z.array(z.string()).catch([]),
  idPrefixes: texts,
  resources: listOf(resource),
  catalogs: listOf(catalogSchema).catch([]),
  behaviorHints: z
    .object({
      adult: flag,
      p2p: flag,
      configurable: flag,
      configurationRequired: flag,
    })
    .optional()
    .catch(undefined),
});

export const subtitleSchema = z.object({
  id: label,
  url: z.string().min(1),
  lang: z.string().catch(""),
});

export const streamSchema = z.object({
  url: text,
  ytId: text,
  infoHash: text,
  // Qué archivo del torrent es el video, en un paquete con varios.
  fileIdx: z.number().int().nonnegative().optional().catch(undefined),
  // Dónde encontrar a quien comparte el torrent: «tracker:udp://…».
  sources: texts,
  externalUrl: text,
  name: text,
  title: text,
  description: text,
  subtitles: listOf(subtitleSchema).optional().catch(undefined),
  behaviorHints: z
    .object({
      filename: text,
      videoHash: text,
      videoSize: z.number().positive().optional().catch(undefined),
      proxyHeaders: z
        .object({
          request: z.record(z.string(), z.string()).optional().catch(undefined),
        })
        .optional()
        .catch(undefined),
    })
    .optional()
    .catch(undefined),
});

export const metaPreviewSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  name: z.string().min(1),
  poster: text,
  /** Identificador común a muchos Add-ons, aunque cada uno use el suyo. */
  imdb_id: text,
  posterShape: z.enum(["poster", "square", "landscape"]).optional().catch(undefined),
  background: text,
  logo: text,
  description: text,
  releaseInfo: label,
  runtime: label,
  imdbRating: label,
  genres: texts,
  director: texts,
  cast: texts,
});

export const videoSchema = z
  .object({
    id: z.string().min(1),
    title: text,
    name: text,
    released: text,
    season: z.number().optional().catch(undefined),
    episode: z.number().optional().catch(undefined),
    overview: text,
    description: text,
    thumbnail: text,
    streams: listOf(streamSchema).optional().catch(undefined),
  })
  .transform(({ name, description, ...video }) => ({
    ...video,
    title: video.title ?? name,
    overview: video.overview ?? description,
  }));

export const metaSchema = metaPreviewSchema.extend({
  videos: listOf(videoSchema).catch([]).default([]),
});

export const catalogResponseSchema = z.object({ metas: listOf(metaPreviewSchema) });
export const metaResponseSchema = z.object({ meta: metaSchema });
export const streamsResponseSchema = z.object({ streams: listOf(streamSchema) });
export const subtitlesResponseSchema = z.object({ subtitles: listOf(subtitleSchema) });

export type Manifest = z.output<typeof manifestSchema>;
export type Catalog = z.output<typeof catalogSchema>;
export type MetaPreview = z.output<typeof metaPreviewSchema>;
export type Meta = z.output<typeof metaSchema>;
export type Video = z.output<typeof videoSchema>;
export type Stream = z.output<typeof streamSchema>;
export type Subtitle = z.output<typeof subtitleSchema>;
