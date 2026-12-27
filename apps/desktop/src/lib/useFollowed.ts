import { type Addon, type Video, metaUrls } from "@orbit/addons";
import {
  type Entry,
  type Library,
  followedEntries,
  keyOf,
  releasedSince,
  viewingOf,
} from "@orbit/library";
import { load } from "@tauri-apps/plugin-store";
import { useEffect, useState } from "react";
import { type FollowedShow, saveFollowed } from "./backend";
import { loadMeta, metaOrder } from "./sources";
import { savedTitleView, videosInOrder } from "./titles";

/** Orbit puede quedarse abierto varios días. */
const REFRESH = 3 * 60 * 60_000;
const KEY = "episodesSeenAt";
const openStore = () => load("settings.json", { autoSave: false, defaults: {} });

export interface Show {
  entry: Entry;
  videos: Video[];
}

export interface NewEpisode {
  entry: Entry;
  video: Video;
}

/** Las series que se siguen, con sus episodios, y los que salieron sin que se avisara. */
export function useFollowed(addons: Addon[] | undefined, library: Library | undefined) {
  const [shows, setShows] = useState<Show[]>();
  /** Hasta cuándo se dio por avisado. `null` si nunca, sin valor mientras se lee. */
  const [seenAt, setSeenAt] = useState<string | null>();
  const [turn, setTurn] = useState(0);
  const followed = library ? followedEntries(library) : [];
  const keys = library && followed.map(({ title }) => keyOf(title)).join("\n");

  useEffect(() => {
    openStore()
      .then((store) => store.get<string>(KEY))
      .then((saved) => setSeenAt(saved ?? null))
      .catch(console.error);
    const timer = window.setInterval(() => setTurn((it) => it + 1), REFRESH);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!addons || keys === undefined) return;
    let current = true;
    const loading = followed.map(async (entry): Promise<Show> => {
      const { addon, preview } = savedTitleView(entry.title, addons);
      const meta = await loadMeta(addon, addons, preview).catch(() => undefined);
      return { entry, videos: meta ? videosInOrder(meta) : [] };
    });
    void Promise.all(loading).then((found) => current && setShows(found));
    return () => {
      current = false;
    };
  }, [addons, keys, turn]);

  const watched = addons && library && JSON.stringify(followed.map((it) => toWatch(it, addons)));
  useEffect(() => {
    if (watched) saveFollowed(JSON.parse(watched) as FollowedShow[]).catch(console.error);
  }, [watched]);

  const now = new Date();
  const news: NewEpisode[] =
    seenAt === undefined
      ? []
      : (shows ?? []).flatMap(({ entry, videos }) => {
          const since = [seenAt ?? "", entry.followedAt ?? ""].toSorted().at(-1)!;
          return releasedSince(videos, new Date(since), now)
            .filter(({ id }) => !viewingOf(library && library.entries[keyOf(entry.title)], id))
            .map((video) => ({ entry, video }));
        });
  const markSeen = () => {
    const date = new Date().toISOString();
    setSeenAt(date);
    openStore()
      .then(async (store) => {
        await store.set(KEY, date);
        await store.save();
      })
      .catch(console.error);
  };
  return { shows, news, markSeen };
}

function toWatch({ title, followedAt, viewings }: Entry, addons: Addon[]): FollowedShow {
  const { addon } = savedTitleView(title, addons);
  return {
    key: keyOf(title),
    name: title.name,
    urls: metaUrls(metaOrder(addon, addons), title.type, title.id),
    since: followedAt,
    seen: viewings.map(({ videoId }) => videoId),
  };
}
