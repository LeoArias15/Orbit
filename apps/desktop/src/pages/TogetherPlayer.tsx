import { followingVideo, recordProgress } from "@orbit/library";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Playback } from "../App";
import { Icon } from "../components/Icon";
import { Poster } from "../components/Poster";
import { Aura } from "../components/Scene";
import { UpNext } from "../components/UpNext";
import { openLink, together } from "../lib/backend";
import { errorText } from "../lib/errorText";
import { clock, savedEpisode } from "../lib/format";
import { t } from "../lib/i18n";
import type { PlayerProps, Shown } from "./Player";

const SAVE_EVERY = 10_000;

interface TogetherPlayerProps extends PlayerProps {
  shown: Shown;
  /** Con la página ya abierta, el video cambia ahí mismo. */
  pageOpen: RefObject<boolean>;
  go: (playback: Playback) => void;
  /** Vuelve a la computadora desde donde va. */
  here: (playback: Playback) => void;
}

/** El video está en el navegador, donde lo ven dos personas. Aquí se guarda el avance. */
export function TogetherPlayer(props: TogetherPlayerProps) {
  const { shown, pageOpen, playback, addons, change, back, go, here } = props;
  const { title, episode } = playback;
  const name = [title.name, savedEpisode(episode)].filter(Boolean).join(" · ");
  const [position, setPosition] = useState<number>();
  const [link, setLink] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [ended, setEnded] = useState(false);
  const next = useMemo(
    () => followingVideo(playback.series.videos, playback.videoId, new Date()),
    [],
  );
  const reached = useRef(playback.start);

  useEffect(() => {
    let mounted = true;
    let watched: { position: number; duration: number } | undefined;
    const saveProgress = () => {
      if (!watched) return;
      const progress = { videoId: playback.videoId, episode, ...watched };
      watched = undefined;
      change((library) => recordProgress(library, title, progress, new Date()));
    };
    const fail = (error: unknown) => {
      if (mounted) setFailure(errorText(error));
    };
    const saving = window.setInterval(saveProgress, SAVE_EVERY);
    const listening = together.onEvent((event) => {
      if (!mounted || event.type === "failed") return;
      if (event.type === "ended") {
        saveProgress();
        if (next) setEnded(true);
        else back();
        return;
      }
      const { position, duration } = event.state;
      reached.current = position;
      setPosition(position);
      if (duration) watched = { position, duration };
    });
    listening
      .then(() =>
        together.open(playback.selected.item.source, {
          ...shown,
          start: playback.start,
          title: name,
        }),
      )
      .then(async (page) => {
        if (!mounted || !page) return;
        setLink(page);
        if (pageOpen.current) return;
        pageOpen.current = true;
        await openLink(page);
      })
      .catch(fail);
    return () => {
      mounted = false;
      window.clearInterval(saving);
      saveProgress();
      void listening.then((stopListening) => stopListening());
    };
  }, []);

  if (ended && next) {
    return <UpNext playback={playback} video={next} addons={addons} go={go} back={back} />;
  }

  return (
    <div className="up-next tv">
      <Aura image={title.poster ?? title.background} />
      <header className="player-top">
        <button type="button" className="round large smoked" aria-label={t("Volver")} onClick={back}>
          <Icon name="back" size={26} />
        </button>
      </header>
      <span className="cover">
        <Poster
          meta={{
            name: title.name,
            poster: title.background ?? title.poster,
            posterShape: "landscape",
          }}
        />
      </span>
      <p className="muted" role="status">
        {failure ??
          (position === undefined
            ? t("Sigue en tu navegador: abre la sala y pasa el código.")
            : t("Viendo juntos en tu navegador · {time}", { time: clock(position) }))}
      </p>
      <h1>{name}</h1>
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={!link}
          onClick={() => link && openLink(link).catch((error) => setFailure(errorText(error)))}
        >
          {t("Abrir la página de nuevo")}
        </button>
        <button
          type="button"
          className="secondary glass"
          onClick={() => {
            void together.close().finally(() => here({ ...playback, start: reached.current }));
          }}
        >
          {t("Seguir en la computadora")}
        </button>
      </div>
    </div>
  );
}
