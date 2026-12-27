import type { Addon, Video } from "@orbit/addons";
import { useEffect, useState } from "react";
import type { Playback } from "../App";
import { player } from "../lib/backend";
import { episodeName } from "../lib/format";
import { t } from "../lib/i18n";
import { usePlayback } from "../lib/playback";
import { useSources } from "../lib/useSources";
import { Icon } from "./Icon";
import { Orbit } from "./Orbit";
import { Poster } from "./Poster";
import { Aura } from "./Scene";

/**
 * El episodio que sigue. Mientras el punto da la vuelta se busca su fuente, y al
 * completarla empieza solo. Si se apagó en Ajustes, espera a que lo pidan.
 */
export function UpNext(props: {
  playback: Playback;
  video: Video;
  addons: Addon[];
  go: (playback: Playback) => void;
  back: () => void;
}) {
  const { playback, video, addons, go, back } = props;
  const { title, language, series } = playback;
  const [due, setDue] = useState(false);
  const [{ autoNext, nextSeconds }] = usePlayback();
  const sources = useSources({
    addon: series.addon,
    addons,
    title: series.title,
    video,
    language,
  });
  const source = sources.selected;
  const missing = sources.status !== "loading" && !source;
  const episode = episodeName(video);

  // Se puede llegar aquí en los créditos: que no sigan sonando.
  useEffect(() => void player.stop(), []);
  useEffect(() => {
    if (!due || !source) return;
    series.follow(video);
    go({
      ...playback,
      videoId: video.id,
      episode,
      start: 0,
      sources: sources.ranked,
      selected: source,
      // La ficha busca por su cuenta las fuentes del episodio nuevo.
      select: () => {},
      reject: () => {},
    });
  }, [due, source]);

  return (
    <div className="up-next">
      <Aura image={title.poster ?? title.background} />
      <span className="cover">
        <Poster
          meta={{
            name: episode,
            poster: video.thumbnail ?? title.background ?? title.poster,
            posterShape: "landscape",
          }}
        />
        {autoNext && !missing && !due && (
          <Orbit
            width={400}
            height={225}
            radius={28}
            seconds={nextSeconds}
            paused={false}
            onLap={() => setDue(true)}
          />
        )}
      </span>
      <p className="muted">{t("Siguiente capítulo de {title}", { title: title.name })}</p>
      <h1>{episode}</h1>
      {missing && <p role="status">{t("Orbit no encontró una fuente que funcione.")}</p>}
      <div className="actions">
        {!missing && (
          <button
            type="button"
            className="primary"
            disabled={due}
            autoFocus
            onClick={() => setDue(true)}
          >
            <Icon name="play" size={20} />
            {due ? t("Buscando la mejor fuente…") : t("Ver ahora")}
          </button>
        )}
        <button type="button" className="secondary glass" autoFocus={missing} onClick={back}>
          {t("Volver a la ficha")}
        </button>
      </div>
    </div>
  );
}
