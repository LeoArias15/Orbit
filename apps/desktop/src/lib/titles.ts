import {
  type Addon,
  type Meta,
  type MetaPreview,
  type Video,
  metaPreviewSchema,
  videosOf,
} from "@orbit/addons";
import type { Title } from "@orbit/library";
import type { Art } from "../components/Scene";

export const artOf = ({ background, poster }: Pick<MetaPreview, "background" | "poster">): Art => ({
  wide: background,
  poster,
});

/** Lo que la biblioteca guarda de una ficha. */
export function toTitle(meta: MetaPreview | Meta, addon: Addon | undefined): Title {
  const { id, type, name, poster, posterShape, background, releaseInfo, genres, runtime } = meta;
  return {
    id,
    type,
    name,
    poster,
    posterShape,
    background,
    releaseInfo,
    genres,
    runtime,
    addonUrl: addon?.manifestUrl,
  };
}

/** Los especiales (temporada 0) y lo que no tiene temporada van al final. */
export function videosInOrder(meta: Meta): Video[] {
  const season = (video: Video) => video.season || Number.MAX_SAFE_INTEGER;
  return videosOf(meta).toSorted(
    (a, b) => season(a) - season(b) || (a.episode ?? 0) - (b.episode ?? 0),
  );
}

export const firstVideo = (meta: Meta): Video | undefined => videosInOrder(meta)[0];

/** Vista para abrir la ficha de un título guardado. */
export function savedTitleView(title: Title, addons: Addon[]) {
  return {
    page: "detail" as const,
    addon: addons.find((addon) => addon.manifestUrl === title.addonUrl),
    preview: metaPreviewSchema.parse(title),
  };
}
