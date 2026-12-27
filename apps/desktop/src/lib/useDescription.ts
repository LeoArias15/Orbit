import type { MetaPreview } from "@orbit/addons";
import { platforms, platformsReady } from "./backend";
import { useAsync } from "./useAsync";

type Described = Pick<MetaPreview, "type" | "id" | "imdb_id" | "description">;

/** La sinopsis en el idioma de la interfaz, si TMDB la tiene. Muchos Add-ons solo la dan en inglés. */
export const translatedDescription = async (title: Described): Promise<string | undefined> => {
  try {
    return (await platformsReady()) ? await platforms.overview(title) : undefined;
  } catch {
    return undefined;
  }
};

/** Mientras se busca la traducción, el texto original solo guarda su lugar. */
export function useDescription(title: Described | undefined) {
  const { type, id, imdb_id } = title ?? {};
  const key = `${type} ${imdb_id ?? id}`;
  const found = useAsync(
    async () => ({ key, text: title && (await translatedDescription(title)) }),
    [key],
  );
  const answer = found.status === "done" && found.value.key === key ? found.value : undefined;
  return { text: answer?.text ?? title?.description, waiting: !answer };
}
