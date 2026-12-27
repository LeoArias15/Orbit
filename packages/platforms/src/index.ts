import type { MetaPreview } from "@orbit/addons";
import { z } from "zod";
import { type Idea, plainWord, understand } from "./topics";

export { understand } from "./topics";

/** Pide algo a TMDB. La clave la pone cada aplicación: aquí no se conoce. */
export type FetchTmdb = (path: string, params: Record<string, string>) => Promise<unknown>;

export type TitleType = "movie" | "series";
export type Order = "popular" | "recent";

/** En qué idioma se pide. Si la sinopsis falta en el primero, se busca en los demás. */
export type Languages = [string, ...string[]];
/** Lo que se ve con la suscripción o gratis, no lo que se renta o compra. */
const INCLUDED = "flatrate|free|ads";
/** Sin votos salen primero cortos y rarezas que nadie conoce. */
const RECENT_VOTES = 5;
/** Para recomendar, solo lo que mucha gente vio y le gustó. */
const GOOD_VOTES = 300;
const GOOD_RATING = 6.8;
/** Los cortos no cuentan como plan para la noche. */
const MIN_MINUTES = 15;

/** Títulos que se muestran por una descripción: tres filas. */
const RELATED_SIZE = 18;
/** Con una fila completa no hace falta añadir coincidencias a medias. */
const ENOUGH = 6;
/** Menos votos suele ser una ficha que nadie ha revisado. */
const RELATED_VOTES = 20;
/** Palabras clave que se prueban por idea, y combinaciones entre ideas. */
const KEYWORDS_PER_IDEA = 4;
const COMBINATIONS = 12;

const IMAGES = "https://image.tmdb.org/t/p";

interface KnownPlatform {
  id: string;
  name: string;
  /** Color con el que brilla su tarjeta. */
  color: string;
  /** Nombres que usa TMDB, del preferido al último. */
  names: string[];
  domains: string[];
  /** Su buscador, al que se le añade el título. */
  search?: string;
}

/** En el orden en que aparecen. Los identificadores los da TMDB: cambian por país. */
const known: KnownPlatform[] = [
  {
    id: "netflix",
    name: "Netflix",
    color: "#e50914",
    names: ["Netflix"],
    domains: ["netflix.com"],
    search: "https://www.netflix.com/search?q=",
  },
  {
    id: "prime",
    name: "Prime Video",
    color: "#1a98ff",
    names: ["Amazon Prime Video", "Prime Video"],
    domains: ["primevideo.com", "amazon.com", "amazon.com.mx"],
    search: "https://www.primevideo.com/search?phrase=",
  },
  {
    id: "disney",
    name: "Disney+",
    color: "#2453e0",
    names: ["Disney Plus", "Disney+"],
    domains: ["disneyplus.com"],
  },
  {
    id: "hbo",
    name: "HBO Max",
    color: "#8a3ffc",
    names: ["HBO Max", "Max"],
    domains: ["hbomax.com", "max.com"],
  },
  {
    id: "apple",
    name: "Apple TV",
    color: "#a9b4c0",
    names: ["Apple TV Plus", "Apple TV+", "Apple TV"],
    domains: ["tv.apple.com"],
    search: "https://tv.apple.com/search?term=",
  },
  {
    id: "paramount",
    name: "Paramount+",
    color: "#0a64ff",
    names: ["Paramount Plus", "Paramount+"],
    domains: ["paramountplus.com"],
  },
  {
    id: "vix",
    name: "ViX",
    color: "#ff5a1f",
    names: ["VIX", "ViX Premium"],
    domains: ["vix.com"],
  },
  {
    id: "crunchyroll",
    name: "Crunchyroll",
    color: "#f47521",
    names: ["Crunchyroll"],
    domains: ["crunchyroll.com"],
    search: "https://www.crunchyroll.com/search?q=",
  },
  {
    id: "claro",
    name: "Claro video",
    color: "#da291c",
    names: ["Claro video"],
    domains: ["clarovideo.com"],
  },
  {
    id: "mubi",
    name: "MUBI",
    color: "#3a5bd9",
    names: ["MUBI"],
    domains: ["mubi.com"],
  },
];

export interface Platform {
  id: string;
  name: string;
  color: string;
  /** Icono cuadrado de su app. */
  logo: string | undefined;
  /** Código del país del que es la oferta: «MX». */
  country: string;
  /** Identificador en TMDB para cada tipo que ofrece en el país. */
  providers: Partial<Record<TitleType, number>>;
}

/** Títulos que tienen que ver con una descripción. */
export interface Related {
  /** Lo que se entendió, con las palabras de la persona. */
  labels: string[];
  /** Lo que no se pudo buscar. */
  unknown: string[];
  /** Lo que tiene todas las ideas. */
  items: MetaPreview[];
  /** Lo que tiene solo una parte, si con todas hay poco. */
  partial: MetaPreview[];
}

type TitleId = Pick<MetaPreview, "type" | "id" | "imdb_id">;

/** Dónde se ve un título con suscripción o gratis. */
export interface Offer {
  platforms: Platform[];
  /** Página de TMDB con los enlaces directos a cada plataforma. */
  url: string | undefined;
}

/**
 * La plataforma cuya página es esta. La portada del sitio no cuenta: no lleva a
 * ningún título.
 */
export function platformOf(url: string): { id: string; name: string } | undefined {
  const { hostname, pathname } = new URL(url);
  if (pathname === "/") return undefined;
  const found = known.find(({ domains }) =>
    domains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`)),
  );
  return found && { id: found.id, name: found.name };
}

/** Página para buscar un título en una plataforma, si tiene una conocida. */
export function searchUrl(platformId: string, title: string): string | undefined {
  const search = known.find(({ id }) => id === platformId)?.search;
  return search && search + encodeURIComponent(title);
}

/** La imagen de fondo de un título, en el tamaño de una tarjeta. */
export const cardImage = (background: string, sharp = false): string =>
  background.replace("/w1280/", sharp ? "/w780/" : "/w300/");

const text = z.string().min(1).optional().catch(undefined);

const providersSchema = z.object({
  results: z.array(
    z.object({ provider_id: z.number(), provider_name: z.string(), logo_path: text }),
  ),
});
const titleSchema = z
  .object({
    id: z.number(),
    title: text,
    original_title: text,
    name: text,
    overview: text,
    poster_path: text,
    backdrop_path: text,
    release_date: text,
    first_air_date: text,
    genre_ids: z.array(z.number()).default([]).catch([]),
    vote_average: z.number().optional().catch(undefined),
    popularity: z.number().default(0).catch(0),
  })
  .transform((it) => ({ ...it, name: it.title ?? it.name }));
const pageSchema = z.object({ results: z.array(titleSchema) });
const detailsSchema = z.object({
  imdb_id: text,
  runtime: z.number().optional().catch(undefined),
  genres: z.array(z.object({ id: z.number() })).default([]).catch([]),
});
const keywordsSchema = z.object({
  results: z.array(z.object({ id: z.number(), name: z.string() })),
});
const idsSchema = z.object({ imdb_id: text });
const foundSchema = z.object({
  movie_results: z.array(z.object({ id: z.number(), overview: text })),
  tv_results: z.array(z.object({ id: z.number(), overview: text })),
});
const offeredBy = z.array(z.object({ provider_id: z.number() })).default([]);
const offerSchema = z.object({
  results: z.record(
    z.string(),
    z.object({ link: text, flatrate: offeredBy, free: offeredBy, ads: offeredBy }),
  ),
});
const countriesSchema = z.object({ results: z.array(z.object({ iso_3166_1: z.string() })) });

/** Identificadores de TMDB para los géneros, con los nombres que usa en español. */
const genreIds: Record<string, Partial<Record<TitleType, number>>> = {
  Acción: { movie: 28, series: 10759 },
  Animación: { movie: 16, series: 16 },
  Aventura: { movie: 12, series: 10759 },
  Bélica: { movie: 10752, series: 10768 },
  "Ciencia ficción": { movie: 878, series: 10765 },
  Comedia: { movie: 35, series: 35 },
  Crimen: { movie: 80, series: 80 },
  Documental: { movie: 99, series: 99 },
  Drama: { movie: 18, series: 18 },
  Familia: { movie: 10751, series: 10751 },
  Fantasía: { movie: 14, series: 10765 },
  Historia: { movie: 36 },
  Misterio: { movie: 9648, series: 9648 },
  Música: { movie: 10402 },
  Romance: { movie: 10749 },
  Suspenso: { movie: 53 },
  Terror: { movie: 27 },
  Western: { movie: 37, series: 37 },
};

const paths = { movie: "movie", series: "tv" } as const;

function read<T extends z.ZodType>(schema: T, answer: unknown): z.output<T> {
  const result = schema.safeParse(answer);
  if (!result.success) throw new Error("La respuesta de TMDB no tiene el formato esperado.");
  return result.data;
}

const isImdb = (id: string) => /^tt\d+$/.test(id);

/** Letterboxd toma de TMDB sus películas, con el título en inglés. */
const LETTERBOXD_LANGUAGE = "en-US";

const plain = (name: string) => name.toLowerCase().replace(/\s+/g, "");

export class Platforms {
  constructor(
    private readonly fetchTmdb: FetchTmdb,
    private readonly now: () => Date = () => new Date(),
    /** Se pregunta cada vez, porque la persona puede cambiarlo. */
    private readonly languages: () => Languages = () => ["es-MX", "es-ES"],
  ) {}

  private get language(): string {
    return this.languages()[0];
  }

  /** Códigos de los países de los que TMDB conoce la oferta. */
  async countries(): Promise<string[]> {
    const answer = await this.fetchTmdb("watch/providers/regions", { language: this.language });
    return read(countriesSchema, answer).results.map((it) => it.iso_3166_1);
  }

  /** Las conocidas que TMDB tiene en el país. */
  async list(country: string): Promise<Platform[]> {
    const types: TitleType[] = ["movie", "series"];
    const answers = await Promise.all(
      types.map(async (type) => {
        const path = `watch/providers/${paths[type]}`;
        const params = { watch_region: country, language: this.language };
        const { results } = read(providersSchema, await this.fetchTmdb(path, params));
        return new Map(results.map((it) => [plain(it.provider_name), it]));
      }),
    );
    return known.flatMap(({ id, name, color, names }) => {
      const providers: Platform["providers"] = {};
      let logo: string | undefined;
      types.forEach((type, index) => {
        const provider = names.map((it) => answers[index]!.get(plain(it))).find((it) => it);
        if (!provider) return;
        providers[type] = provider.provider_id;
        logo ??= provider.logo_path && `${IMAGES}/w154${provider.logo_path}`;
      });
      return Object.keys(providers).length > 0 ? [{ id, name, color, logo, country, providers }] : [];
    });
  }

  /** Títulos de una plataforma. TMDB no dice cuándo llegó cada uno, solo su estreno. */
  async titles(platform: Platform, type: TitleType, order: Order): Promise<MetaPreview[]> {
    const provider = platform.providers[type];
    if (provider === undefined) return [];
    const date = type === "movie" ? "primary_release_date" : "first_air_date";
    const { results } = read(
      pageSchema,
      await this.fetchTmdb(`discover/${paths[type]}`, {
        language: this.language,
        include_adult: "false",
        watch_region: platform.country,
        with_watch_providers: String(provider),
        with_watch_monetization_types: INCLUDED,
        sort_by: order === "popular" ? "popularity.desc" : `${date}.desc`,
        ...(order === "recent" && {
          [`${date}.lte`]: this.now().toISOString().slice(0, 10),
          "vote_count.gte": String(RECENT_VOTES),
        }),
      }),
    );
    return results.flatMap((it) => (it.name ? [toPreview(it, it.name, type)] : []));
  }

  /**
   * Títulos bien valorados de alguno de los géneros, y que quepan en el tiempo que
   * hay. Sin géneros, de cualquiera. Un tipo que no tenga esos géneros no da nada.
   */
  async best(type: TitleType, genres: string[], minutes?: number): Promise<MetaPreview[]> {
    const ids = new Set(genres.flatMap((genre) => genreIds[genre]?.[type] ?? []));
    if (genres.length > 0 && ids.size === 0) return [];
    const { results } = read(
      pageSchema,
      await this.fetchTmdb(`discover/${paths[type]}`, {
        language: this.language,
        include_adult: "false",
        sort_by: "popularity.desc",
        "vote_count.gte": String(GOOD_VOTES),
        "vote_average.gte": String(GOOD_RATING),
        "with_runtime.gte": String(MIN_MINUTES),
        ...(ids.size > 0 && { with_genres: [...ids].join("|") }),
        ...(minutes && { "with_runtime.lte": String(minutes) }),
      }),
    );
    return results.flatMap((it) => (it.name ? [toPreview(it, it.name, type)] : []));
  }

  /**
   * Títulos que tienen que ver con una frase como «carros en Tokio». Aparte
   * de los que lo tienen todo, si son pocos, da los que tienen una parte. Si no se reconoce
   * ningún tema, no pregunta nada: puede ser el nombre de una película.
   */
  async related(text: string): Promise<Related | undefined> {
    const { ideas, unknown, type } = understand(text);
    if (ideas.length === 0) return undefined;
    // Una palabra desconocida puede existir tal cual: «ferrari», «sudoku».
    const guesses = unknown.map((label): Idea => ({ label, keywords: [plainWord(label)] }));
    const known = await Promise.all(
      [...ideas, ...guesses].map(async (idea) => ({ ...idea, ids: await this.keywordIds(idea) })),
    );
    const useful = known.filter(({ keywords, ids }) => !keywords || ids.length > 0);
    const topics = useful.filter(({ keywords }) => keywords);
    const labels = useful.map(({ label }) => label);
    const answer = (items: MetaPreview[], partial: MetaPreview[] = []): Related => ({
      labels,
      unknown: known.filter((it) => !useful.includes(it)).map(({ label }) => label),
      items,
      partial,
    });
    if (useful.length === 0) return answer([]);

    const wanted = type ? [type] : (["movie", "series"] as const);
    const search = async (keywords: string) =>
      (await Promise.all(wanted.map((it) => this.withTopics(it, useful, keywords)))).flat();
    const all = async (groups: number[][]) => {
      const together = combinations(groups).slice(0, COMBINATIONS);
      return (await Promise.all(together.map(search))).flat();
    };
    const whole = byPopularity(await all(topics.map(({ ids }) => ids)));
    const items = whole.slice(0, RELATED_SIZE).map(({ preview }) => preview);
    if (whole.length >= ENOUGH || topics.length < 2) return answer(items);

    // Con todo hay poco: se completa con lo que tiene todas las ideas menos una.
    const missingOne = topics.map((topic) => topics.filter((it) => it !== topic));
    const parts = await Promise.all(missingOne.map((some) => all(some.map(({ ids }) => ids))));
    const seen = new Set(whole.map(({ preview }) => preview.id));
    const lists = parts
      .map((part) => byPopularity(part.filter(({ preview }) => !seen.has(preview.id))))
      .sort((a, b) => a.length - b.length);
    // Uno de cada lista, para que la idea más común no tape a las demás.
    const longest = Math.max(...lists.map(({ length }) => length));
    const mixed = Array.from({ length: longest }, (_, turn) =>
      lists.flatMap((list) => list[turn] ?? []),
    ).flat();
    const partial = [...new Map(mixed.map((it) => [it.preview.id, it])).values()];
    return answer(items, partial.slice(0, RELATED_SIZE).map(({ preview }) => preview));
  }

  /** Los identificadores de una palabra clave, si TMDB la tiene con ese nombre. */
  private async keywordIds({ keywords = [] }: Idea): Promise<number[]> {
    const found = await Promise.all(
      keywords.slice(0, KEYWORDS_PER_IDEA).map(async (query) => {
        const answer = await this.fetchTmdb("search/keyword", { query });
        return read(keywordsSchema, answer)
          .results.filter(({ name }) => plainWord(name) === plainWord(query))
          .map(({ id }) => id);
      }),
    );
    return [...new Set(found.flat())];
  }

  private async withTopics(type: TitleType, ideas: Idea[], keywords: string) {
    const genres = ideas.flatMap(({ genre }) => genre ?? []);
    const ids = genres.map((genre) => genreIds[genre]?.[type]);
    // Un género que no existe en las series no puede dar ninguna.
    if (ids.includes(undefined)) return [];
    const origins = ideas.flatMap(({ origin }) => origin ?? []);
    const { results } = read(
      pageSchema,
      await this.fetchTmdb(`discover/${paths[type]}`, {
        language: this.language,
        include_adult: "false",
        sort_by: "popularity.desc",
        "vote_count.gte": String(RELATED_VOTES),
        ...(keywords && { with_keywords: keywords }),
        ...(ids.length > 0 && { with_genres: ids.join(",") }),
        ...(origins.length > 0 && { with_origin_country: origins.join("|") }),
      }),
    );
    return results.flatMap((it) =>
      // Sin traducir y en otro alfabeto no se puede leer.
      it.name && /\p{Script=Latin}|^\P{L}+$/u.test(it.name)
        ? [{ preview: toPreview(it, it.name, type), popularity: it.popularity }]
        : [],
    );
  }

  /**
   * El mismo título con el identificador de IMDb, que es el que entienden los
   * Add-ons. Si no tiene, se queda como estaba.
   */
  async identify(preview: MetaPreview): Promise<MetaPreview> {
    const id = /^tmdb:(\d+)$/.exec(preview.id)?.[1];
    if (!id) return preview;
    const path = `${paths[preview.type as TitleType]}/${id}/external_ids`;
    const { imdb_id } = read(idsSchema, await this.fetchTmdb(path, {}));
    return imdb_id ? { ...preview, id: imdb_id, imdb_id } : preview;
  }

  /** Dónde está un título en el país. TMDB solo conoce películas y series. */
  async offer({ type, id, imdb_id }: TitleId, country: string): Promise<Offer> {
    const nowhere: Offer = { platforms: [], url: undefined };
    if (type !== "movie" && type !== "series") return nowhere;
    const own = /^tmdb:(\d+)$/.exec(id)?.[1];
    const tmdbId = own ?? (await this.find(type, imdb_id ?? id, this.language))?.id;
    if (tmdbId === undefined) return nowhere;
    const answer = await this.fetchTmdb(`${paths[type]}/${tmdbId}/watch/providers`, {});
    const here = read(offerSchema, answer).results[country];
    if (!here) return nowhere;
    const ids = new Set(
      [...here.flatrate, ...here.free, ...here.ads].map(({ provider_id }) => provider_id),
    );
    const platforms = (await this.list(country)).filter(({ providers }) => ids.has(providers[type]!));
    return { platforms, url: here.link };
  }

  /** La sinopsis traducida de un título que se conoce por su identificador de IMDb. */
  async overview({ type, id, imdb_id }: TitleId): Promise<string | undefined> {
    if (type !== "movie" && type !== "series") return undefined;
    for (const language of this.languages()) {
      const found = await this.find(type, imdb_id ?? id, language);
      if (!found || found.overview) return found?.overview;
    }
    return undefined;
  }

  /**
   * Una película por su nombre en inglés y su año, con el identificador de IMDb y
   * en el idioma de la persona. Si hay duda, no da ninguna.
   */
  async film(name: string, year?: number): Promise<{ title: MetaPreview; minutes?: number } | undefined> {
    const id =
      (year && (await this.searchFilm(name, year, { primary_release_year: String(year) }))) ||
      (await this.searchFilm(name, year, {}));
    if (!id) return undefined;
    const answer = await this.fetchTmdb(`movie/${id}`, { language: this.language });
    const { imdb_id, runtime, genres } = read(detailsSchema, answer);
    const it = read(titleSchema, { ...(answer as object), genre_ids: genres.map(({ id }) => id) });
    const title = toPreview(it, it.name ?? name, "movie");
    return {
      title: imdb_id ? { ...title, id: imdb_id, imdb_id } : title,
      ...(runtime && { minutes: runtime }),
    };
  }

  private async searchFilm(name: string, year: number | undefined, params: Record<string, string>) {
    const answer = await this.fetchTmdb("search/movie", {
      query: name,
      include_adult: "false",
      language: LETTERBOXD_LANGUAGE,
      ...params,
    });
    const same = read(pageSchema, answer).results.filter(
      (it) =>
        [it.name, it.original_title].some((other) => other && plain(other) === plain(name)) &&
        // La fecha puede ser la de otro país.
        (!year || Math.abs(Number(it.release_date?.slice(0, 4)) - year) <= 1),
    );
    const exact = same.filter((it) => it.release_date?.startsWith(String(year)));
    const [found, another] = exact.length > 0 ? exact : same;
    return another && !year ? undefined : found?.id;
  }

  private async find(type: TitleType, imdbId: string, language: string) {
    if (!isImdb(imdbId)) return undefined;
    const params = { external_source: "imdb_id", language };
    const found = read(foundSchema, await this.fetchTmdb(`find/${imdbId}`, params));
    return (type === "movie" ? found.movie_results : found.tv_results)[0];
  }
}

interface Ranked {
  preview: MetaPreview;
  popularity: number;
}

/** Sin repetir, del más popular al menos. */
function byPopularity(found: Ranked[]): Ranked[] {
  const unique = new Map(found.map((it) => [`${it.preview.type} ${it.preview.id}`, it]));
  return [...unique.values()].sort((a, b) => b.popularity - a.popularity);
}

/** Una palabra clave de cada grupo, en todas las formas posibles: «1,3», «1,4»… */
const combinations = (groups: number[][]): string[] =>
  groups
    .reduce<number[][]>((all, ids) => all.flatMap((start) => ids.map((id) => [...start, id])), [[]])
    .map((ids) => ids.join(","));

function toPreview(
  it: z.output<typeof titleSchema>,
  name: string,
  type: TitleType,
): MetaPreview {
  return {
    id: `tmdb:${it.id}`,
    type,
    name,
    poster: it.poster_path && `${IMAGES}/w342${it.poster_path}`,
    background: it.backdrop_path && `${IMAGES}/w1280${it.backdrop_path}`,
    description: it.overview,
    releaseInfo: (it.release_date ?? it.first_air_date)?.slice(0, 4),
    genres: Object.keys(genreIds).filter((name) =>
      it.genre_ids.includes(genreIds[name]![type] ?? -1),
    ),
    imdbRating: it.vote_average ? it.vote_average.toFixed(1) : undefined,
  } as MetaPreview;
}
