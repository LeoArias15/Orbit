import { imdbIdOf } from "@orbit/addons";
import { useEffect, useState } from "react";
import type { Playback } from "../App";
import { type Intro, findIntro } from "./backend";

/** Dónde está la entrada del episodio, si alguien la ha marcado. */
export function useIntro(
  { series, videoId }: Playback,
  sourceUrl: string,
  duration: number | null,
): Intro | undefined {
  const [found, setFound] = useState<Intro>();
  const known = duration !== null;
  useEffect(() => {
    setFound(undefined);
    const imdb = imdbIdOf(series.title);
    const { season, episode } = series.videos.find(({ id }) => id === videoId) ?? {};
    if (!known || !imdb || !season || !episode) return;
    let current = true;
    findIntro({ imdb, season, episode, duration })
      .then((intro) => current && setFound(intro ?? undefined))
      .catch(console.error);
    return () => {
      current = false;
    };
    // Otra fuente puede durar distinto. En una misma, la duración solo se afina.
  }, [sourceUrl, known]);
  return found;
}
