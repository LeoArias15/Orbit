import { type Addon, type Meta, type MetaPreview, metaPreviewSchema } from "@orbit/addons";
import type { Title } from "@orbit/library";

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

/** Vista para abrir la ficha de un título guardado. */
export function savedTitleView(title: Title, addons: Addon[]) {
  return {
    page: "detail" as const,
    addon: addons.find((addon) => addon.manifestUrl === title.addonUrl),
    preview: metaPreviewSchema.parse(title),
  };
}
