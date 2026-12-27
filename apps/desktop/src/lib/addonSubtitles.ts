import { type Addon, type Stream, type Subtitle, subtitleArgs, subtitleUrl } from "@orbit/addons";
import { useEffect, useState } from "react";
import type { Playback } from "../App";
import { addonClient } from "./backend";
import { languageName } from "./format";
import type { RankedSource } from "./useSources";

export interface OfferedSubtitle {
  url: string;
  title: string;
  language: string;
}

async function ask(playback: Playback, stream: Stream, addons: Addon[]): Promise<Subtitle[]> {
  const { title, videoId } = playback;
  const args = subtitleArgs(stream);
  const { results } = await addonClient.subtitles(addons, title.type, videoId, args);
  return results.flatMap(({ items }) => items);
}

/** Los de la fuente y los encontrados, con un nombre distinto cada uno. */
function offer(stream: Stream, found: Subtitle[]): OfferedSubtitle[] {
  const repeated = new Map<string, number>();
  const known = new Set<string>();
  return [...(stream.subtitles ?? []), ...found].flatMap((subtitle) => {
    const url = subtitleUrl(subtitle);
    if (!url || known.has(url)) return [];
    known.add(url);
    const name = languageName(subtitle.lang);
    const count = (repeated.get(name) ?? 0) + 1;
    repeated.set(name, count);
    return [{ url, title: count > 1 ? `${name} ${count}` : name, language: subtitle.lang }];
  });
}

/** Subtítulos de la fuente y de los Add-ons. */
export async function findSubtitles(
  playback: Playback,
  { item: { stream } }: RankedSource,
  addons: Addon[],
): Promise<OfferedSubtitle[]> {
  return offer(stream, await ask(playback, stream, addons));
}

/** Lo mismo durante el video: los de la fuente están desde el principio. */
export function useAddonSubtitles(
  playback: Playback,
  { item: { source, stream } }: RankedSource,
  addons: Addon[],
): OfferedSubtitle[] {
  const [found, setFound] = useState<Subtitle[]>([]);
  useEffect(() => {
    let current = true;
    void ask(playback, stream, addons).then((subtitles) => {
      if (current) setFound(subtitles);
    });
    return () => {
      current = false;
    };
  }, [source.url]);
  return offer(stream, found);
}
