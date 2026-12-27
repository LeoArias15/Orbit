import { useEffect, useRef } from "react";
import type { Playback } from "../App";
import { type MediaOrder, mediaControls } from "./backend";
import { savedEpisode } from "./format";

/** Enseña el video en el panel del sistema y obedece lo que se pida desde ahí. */
export function useMediaControls(
  { title, episode }: Playback,
  hasNext: boolean,
  obey: (order: MediaOrder) => void,
) {
  const latest = useRef(obey);
  latest.current = obey;
  useEffect(() => {
    const image = title.poster ?? title.background;
    void mediaControls.show({ title: title.name, episode: savedEpisode(episode), image, hasNext });
    const listening = mediaControls.onOrder((order) => latest.current(order));
    return () => {
      void mediaControls.hide();
      void listening.then((stopListening) => stopListening());
    };
  }, []);
}
