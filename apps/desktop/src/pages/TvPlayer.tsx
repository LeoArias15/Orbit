import { baseLanguage } from "@orbit/addons";
import { followingVideo, recordProgress } from "@orbit/library";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Playback } from "../App";
import { Icon, Logo } from "../components/Icon";
import { Poster } from "../components/Poster";
import { Aura } from "../components/Scene";
import { Slider } from "../components/Slider";
import { SourceOptions, sourceName } from "../components/SourcePanel";
import { UpNext } from "../components/UpNext";
import { type PlayerState, type Tv, type TvVideo, tvPlayer } from "../lib/backend";
import { type OfferedSubtitle, findSubtitles } from "../lib/addonSubtitles";
import { errorText } from "../lib/errorText";
import { clock, savedEpisode } from "../lib/format";
import { t, translateError } from "../lib/i18n";
import { usePlayback } from "../lib/playback";
import { useMediaControls } from "../lib/useMediaControls";
import type { RankedSource } from "../lib/useSources";
import type { PlayerProps } from "./Player";

const SAVE_EVERY = 10_000;

interface TvPlayerProps extends PlayerProps {
  tv: Tv;
  /** Los que se veían en la computadora. */
  subtitle: OfferedSubtitle | undefined;
  /** Sin uno elegido, se busca el primero en este idioma. */
  subtitleLanguage: string | undefined;
  go: (playback: Playback) => void;
  /** Vuelve a la computadora desde donde va. */
  here: (playback: Playback) => void;
}

/** Control remoto: el video está en la tele. */
export function TvPlayer(props: TvPlayerProps) {
  const { tv, subtitle, subtitleLanguage, playback, addons, change, back, go, here } = props;
  const { title, episode } = playback;
  const [state, setState] = useState<PlayerState>({
    status: "loading",
    position: playback.start,
    duration: null,
    paused: false,
    buffering: false,
    volume: 100,
    muted: false,
    tracks: [],
  });
  const [{ seekStep }] = usePlayback();
  const [current, setCurrent] = useState(playback.selected);
  const [failure, setFailure] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [choosing, setChoosing] = useState(false);
  const [target, setTarget] = useState<number>();
  const [ended, setEnded] = useState(false);
  const next = useMemo(
    () => followingVideo(playback.series.videos, playback.videoId, new Date()),
    [],
  );
  const open = useRef<(source: RankedSource) => void>(undefined);

  useEffect(() => {
    let mounted = true;
    let watched: { position: number; duration: number } | undefined;
    /** Donde seguiría otra fuente. */
    let reached = playback.start;
    const saveProgress = () => {
      if (!watched) return;
      const progress = { videoId: playback.videoId, episode, ...watched };
      watched = undefined;
      change((library) => recordProgress(library, title, progress, new Date()));
    };
    const fail = (message: string) => {
      if (!mounted) return;
      saveProgress();
      setFailure(message);
    };
    /** La última fuente pedida: buscar subtítulos tarda, y puede quedar vieja. */
    let latest: RankedSource | undefined;
    const pickSubtitle = async (source: RankedSource) => {
      if (subtitle || !subtitleLanguage) return subtitle;
      const wanted = baseLanguage(subtitleLanguage);
      const offered = await findSubtitles(playback, source, addons);
      return offered.find(({ language }) => baseLanguage(language) === wanted);
    };
    const send = async (source: RankedSource) => {
      latest = source;
      const chosen = await pickSubtitle(source);
      if (!mounted || latest !== source) return;
      const video: TvVideo = {
        start: reached,
        title: title.name,
        episode: savedEpisode(episode),
        image: title.background ?? title.poster,
        subtitle: chosen,
      };
      await tvPlayer.open(tv, source.item.source, video);
    };
    open.current = (source) => {
      saveProgress();
      setCurrent(source);
      setFailure(undefined);
      setState((state) => ({ ...state, status: "loading", position: reached }));
      send(source).catch((error) => fail(errorText(error)));
    };
    const saving = window.setInterval(saveProgress, SAVE_EVERY);
    const listening = tvPlayer.onEvent((event) => {
      if (!mounted) return;
      if (event.type === "failed") fail(translateError(event.message));
      else if (event.type === "ended") {
        saveProgress();
        if (next) setEnded(true);
        else back();
      } else {
        const { status, position, duration } = event.state;
        setState(event.state);
        if (status !== "ready") return;
        reached = position;
        if (duration) watched = { position, duration };
      }
    });
    listening
      .then(() => {
        if (mounted) open.current?.(playback.selected);
      })
      .catch((error) => fail(errorText(error)));
    return () => {
      mounted = false;
      window.clearInterval(saving);
      saveProgress();
      void listening.then((stopListening) => stopListening());
      void tvPlayer.close();
    };
  }, []);

  const run = (action: Promise<unknown>) => {
    setNotice(undefined);
    action.catch((error) => setNotice(errorText(error)));
  };
  const seekTo = (seconds: number) => {
    const position = Math.min(Math.max(0, seconds), state.duration ?? Infinity);
    // La tele tarda en contar dónde quedó.
    setState((state) => ({ ...state, position }));
    run(tvPlayer.seek(position));
  };
  const togglePause = () => run(tvPlayer.setPaused(!state.paused));
  const changeVolume = (volume: number) => {
    setState((state) => ({ ...state, volume, muted: false }));
    run(tvPlayer.setVolume(volume));
    if (state.muted) run(tvPlayer.setMuted(false));
  };

  useMediaControls(playback, next !== undefined, (order) => {
    switch (order.type) {
      case "play":
        return run(tvPlayer.setPaused(false));
      case "pause":
        return run(tvPlayer.setPaused(true));
      case "toggle":
        return togglePause();
      case "skip":
        return seekTo(state.position + order.seconds);
      case "seek":
        return seekTo(order.seconds);
      case "volume":
        return changeVolume(order.volume);
      case "next":
        return setEnded(next !== undefined);
      case "stop":
        return back();
    }
  });

  useEffect(() => {
    // En los créditos se puede pasar al siguiente: que la tele no siga sonando.
    if (ended) void tvPlayer.close();
  }, [ended]);
  if (ended && next) {
    return <UpNext playback={playback} video={next} addons={addons} go={go} back={back} />;
  }

  const ready = state.status === "ready" && failure === undefined;
  const position = target ?? state.position;
  const headline = !ready
    ? t("Conectando con {tv}…", { tv: tv.name })
    : t("Reproduciendo en {tv}", { tv: tv.name });
  return (
    <div className="up-next tv">
      <Aura image={title.poster ?? title.background} />
      <header className="player-top">
        <button type="button" className="round large smoked" aria-label={t("Volver")} onClick={back}>
          <Icon name="back" size={26} />
        </button>
        <span className="spacer" />
        <button
          type="button"
          className="source-chip smoked"
          aria-expanded={choosing}
          onClick={() => setChoosing(!choosing)}
        >
          <Logo size={26} />
          {sourceName(current)}
        </button>
      </header>
      {notice && (
        <p className="notice" role="alert">
          {notice}
        </p>
      )}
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
        {failure ?? headline}
      </p>
      <h1>{[title.name, savedEpisode(episode)].filter(Boolean).join(" · ")}</h1>
      <div className="actions">
        {failure !== undefined && (
          <button type="button" className="primary" onClick={() => open.current?.(current)}>
            {t("Reintentar en la tele")}
          </button>
        )}
        <button
          type="button"
          className="secondary glass"
          onClick={() => here({ ...playback, start: state.position, selected: current })}
        >
          {t("Seguir en la computadora")}
        </button>
      </div>

      {choosing && (
        <div className="menu smoked" role="group" aria-label={t("Fuente")}>
          <h2>{t("Fuente")}</h2>
          <SourceOptions
            sources={playback.sources}
            selected={current}
            language={playback.language}
            select={(source) => {
              playback.select(source);
              open.current?.(source);
              setChoosing(false);
            }}
          />
        </div>
      )}
      <footer className="player-bottom smoked">
        <button
          type="button"
          className="play"
          aria-label={state.paused ? t("Reproducir") : t("Pausar")}
          disabled={!ready}
          onClick={togglePause}
        >
          <Icon name={state.paused ? "play" : "pause"} size={26} />
        </button>
        <button
          type="button"
          className="round"
          aria-label={t("Retroceder {seconds} segundos", { seconds: seekStep })}
          disabled={!ready}
          onClick={() => seekTo(state.position - seekStep)}
        >
          <Icon name="rewind" />
        </button>
        <button
          type="button"
          className="round"
          aria-label={t("Avanzar {seconds} segundos", { seconds: seekStep })}
          disabled={!ready}
          onClick={() => seekTo(state.position + seekStep)}
        >
          <Icon name="forward" />
        </button>
        <span className="time">{clock(position)}</span>
        <Slider
          label={t("Avance")}
          value={position}
          max={ready ? (state.duration ?? 0) : 0}
          onChange={setTarget}
          onCommit={(seconds) => {
            setTarget(undefined);
            seekTo(seconds);
          }}
        />
        <span className="time">{state.duration === null ? "–" : clock(state.duration)}</span>
        <button
          type="button"
          className="round"
          aria-label={state.muted ? t("Activar el sonido") : t("Silenciar")}
          disabled={!ready}
          onClick={() => run(tvPlayer.setMuted(!state.muted))}
        >
          <Icon name={state.muted || state.volume === 0 ? "muted" : "volume"} />
        </button>
        <div className="volume">
          <Slider
            label={t("Volumen")}
            value={state.muted ? 0 : state.volume}
            max={100}
            onChange={changeVolume}
          />
        </div>
      </footer>
    </div>
  );
}
