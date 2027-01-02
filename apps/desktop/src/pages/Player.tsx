import {
  type Addon,
  baseLanguage,
  trackLanguages,
} from "@orbit/addons";
import { followingVideo, inCredits, recordProgress } from "@orbit/library";
import { type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import type { Playback } from "../App";
import { Icon, Logo } from "../components/Icon";
import { Stepper } from "../components/Stepper";
import { Slider } from "../components/Slider";
import { TvPicker } from "../components/TvPicker";
import { UpNext } from "../components/UpNext";
import { SourceOptions, sourceName } from "../components/SourcePanel";
import {
  type P2pStatus,
  type PlayerState,
  type Track,
  type TogetherVideo,
  type Tv,
  exitFullscreen,
  onP2pStatus,
  player,
  together,
  toggleFullscreen,
} from "../lib/backend";
import { errorText } from "../lib/errorText";
import { clock, languageName, savedEpisode } from "../lib/format";
import { localeTag, t, translateError } from "../lib/i18n";
import { resizeSubtitles, usePlayback } from "../lib/playback";
import { type OfferedSubtitle, useAddonSubtitles } from "../lib/addonSubtitles";
import { useIntro } from "../lib/useIntro";
import type { LibraryStore } from "../lib/useLibrary";
import { useMediaControls } from "../lib/useMediaControls";
import type { RankedSource } from "../lib/useSources";
import { TogetherPlayer } from "./TogetherPlayer";
import { TvPlayer } from "./TvPlayer";

const HIDE_CONTROLS_AFTER = 3000;
const VOLUME_STEP = 5;
const SAVE_EVERY = 10_000;
/** Fuentes que se intentan seguidas antes de rendirse. */
const ATTEMPTS = 3;
/**
 * Un video que «termina» antes de esto es una conexión cortada. La idea y el
 * margen vienen de stremio-video (MIT): ver docs/CREDITOS.md.
 */
const END_MARGIN = 60;
/** Con menos que esto por delante, saltar la entrada ya no sirve. */
const INTRO_MARGIN = 2;
const DELAY_STEP = 0.5;
/** Altura de los subtítulos para que la barra no los tape. */
const ABOVE_CONTROLS = 84;

const loadingState: PlayerState = {
  status: "loading",
  position: 0,
  duration: null,
  paused: false,
  buffering: false,
  volume: 100,
  muted: false,
  tracks: [],
};

function trackName(track: Track): string {
  const language = track.language && languageName(track.language);
  if (language && track.title && language !== track.title) return `${language} · ${track.title}`;
  return language || track.title || t("Pista {number}", { number: track.id });
}

export interface PlayerProps {
  playback: Playback;
  addons: Addon[];
  change: LibraryStore["change"];
  back: () => void;
}

/** A qué tele se envía el video, y con qué subtítulos. */
interface Sent {
  tv: Tv;
  subtitle: OfferedSubtitle | undefined;
  /** Idioma en el que se buscan los del siguiente episodio, si se estaban usando. */
  subtitleLanguage: string | undefined;
}

/** Las pistas y los ajustes con los que se estaba viendo. */
export type Shown = Omit<TogetherVideo, "start" | "title">;

/** Cada episodio es un video nuevo. La ventana sigue como estaba entre uno y otro. */
export function Player(props: PlayerProps) {
  const [playback, setPlayback] = useState(props.playback);
  const [sent, setSent] = useState<Sent>();
  const [shared, setShared] = useState<Shown>();
  /** La página sigue abierta de un episodio al siguiente. */
  const pageOpen = useRef(false);
  useEffect(
    () => () => {
      void exitFullscreen();
      if (pageOpen.current) void together.close();
    },
    [],
  );
  if (shared) {
    return (
      <TogetherPlayer
        key={playback.videoId}
        {...props}
        shown={shared}
        pageOpen={pageOpen}
        playback={playback}
        go={(playback) => {
          // Las pistas son de este video: en el siguiente se eligen por idioma.
          setShared({
            ...shared,
            duration: null,
            audio: null,
            subtitleTrack: null,
            subtitleUrl: null,
            subtitleDelay: 0,
          });
          setPlayback(playback);
        }}
        here={(playback) => {
          pageOpen.current = false;
          setShared(undefined);
          setPlayback(playback);
        }}
      />
    );
  }
  if (sent) {
    return (
      <TvPlayer
        key={playback.videoId}
        {...props}
        {...sent}
        playback={playback}
        go={(playback) => {
          setSent({ ...sent, subtitle: undefined });
          setPlayback(playback);
        }}
        here={(playback) => {
          setSent(undefined);
          setPlayback(playback);
        }}
      />
    );
  }
  return (
    <VideoPlayer
      key={playback.videoId}
      {...props}
      playback={playback}
      go={setPlayback}
      send={(playback, sent) => {
        setSent(sent);
        setPlayback(playback);
      }}
      share={(playback, shown) => {
        setShared(shown);
        setPlayback(playback);
      }}
    />
  );
}

interface VideoPlayerProps extends PlayerProps {
  go: (playback: Playback) => void;
  /** Sigue en la tele desde donde va. */
  send: (playback: Playback, sent: Sent) => void;
  /** Sigue en el navegador, con otra persona. */
  share: (playback: Playback, shown: Shown) => void;
}

/** Qué se ve mientras un torrent carga: peers, velocidad y avance reales. */
function p2pLoadingText(status: P2pStatus): string {
  if (status.phase === "metadata") {
    return t("Buscando quién comparte esta fuente… ({seconds} s)", {
      seconds: status.elapsedSeconds,
    });
  }
  const peers = status.peers ?? 0;
  const speed = status.downloadMbps.toLocaleString(localeTag(), {
    maximumFractionDigits: 1,
  });
  const percent =
    status.totalBytes > 0
      ? Math.min(100, Math.round((status.downloadedBytes / status.totalBytes) * 100))
      : 0;
  return t("Cargando… {peers} peers · {speed} MB/s · {percent} %", {
    peers,
    speed,
    percent,
  });
}

function VideoPlayer(props: VideoPlayerProps) {
  const { playback, addons, change, back, go, send, share } = props;
  const [state, setState] = useState({ ...loadingState, position: playback.start });
  const [current, setCurrent] = useState(playback.selected);
  const [failed, setFailed] = useState<Map<string, string>>(new Map());
  const [p2pStatus, setP2pStatus] = useState<P2pStatus>();
  const [subtitleDelay, setSubtitleDelay] = useState(0);
  const [settings, changeSettings] = usePlayback();
  const { seekStep, subtitleSize } = settings;
  const subtitleLanguage = settings.subtitleLanguage ?? playback.language;
  const [failure, setFailure] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [menu, setMenu] = useState<"audio" | "subtitles" | "source" | "tv">();
  const [target, setTarget] = useState<number>();
  const controlsVisible = useControlsVisible(state.paused || menu !== undefined);
  const [ended, setEnded] = useState(false);
  const next = useMemo(
    () => followingVideo(playback.series.videos, playback.videoId, new Date()),
    [],
  );
  const { duration } = state;
  const credits = duration !== null && inCredits({ position: state.position, duration });
  const intro = useIntro(playback, current.item.source.url, duration);
  const inIntro =
    intro !== undefined &&
    state.status === "ready" &&
    state.position >= intro.start &&
    state.position < intro.end - INTRO_MARGIN;
  const subtitles = useAddonSubtitles(playback, current, addons);

  useEffect(() => {
    void player.setSubtitlePosition(controlsVisible ? ABOVE_CONTROLS : 100);
  }, [controlsVisible]);

  /** Pasa a otra fuente sin salir del video. */
  const switchTo = useRef<(source: RankedSource) => void>(undefined);

  /** Ejecuta una orden y muestra el error si falla. */
  const run = (action: Promise<unknown>) => {
    setNotice(undefined);
    action.catch((error) => setNotice(errorText(error)));
  };

  useEffect(() => {
    let open = true;
    /** Lo último que se reprodujo de verdad. Los directos no tienen avance. */
    let watched: { position: number; duration: number } | undefined;
    // El motor recuerda el tamaño del video anterior.
    void player.setSubtitleScale(settings.subtitleSize);
    let source = playback.selected;
    const failed = new Map<string, string>();
    /** Fallos seguidos, sin que nada llegara a verse. */
    let misses = 0;
    /** Donde seguiría otra fuente si esta falla. */
    let reached = playback.start;
    let retrying = false;
    const saveProgress = () => {
      if (!watched) return;
      const { videoId, episode, title } = playback;
      const progress = { videoId, episode, ...watched };
      watched = undefined;
      change((library) => recordProgress(library, title, progress, new Date()));
    };
    const load = () => {
      setP2pStatus(undefined);
      setCurrent(source);
      setState((state) => ({ ...state, status: "loading", position: reached, tracks: [] }));
      setSubtitleDelay(0);
      void player.setSubtitleDelay(0);
      return player.load(
        source.item.source,
        reached,
        trackLanguages(playback.language),
        trackLanguages(subtitleLanguage),
        settings,
      );
    };
    /** Un fallo de la fuente anterior no cuenta si ya se eligió otra. */
    const start = () => {
      const started = source;
      load().catch((error) => {
        if (source === started) tryNext(errorText(error));
      });
    };
    switchTo.current = (next) => {
      saveProgress();
      source = next;
      misses = 0;
      start();
    };
    const tryNext = (message: string) => {
      if (!open) return;
      saveProgress();
      playback.reject(source.item.source, message);
      failed.set(source.item.source.url, message);
      setFailed(new Map(failed));
      misses += 1;
      const next = playback.sources.find(({ item }) => !failed.has(item.source.url));
      if (!next || misses >= ATTEMPTS) {
        setFailure(message);
        return;
      }
      source = next;
      retrying = true;
      setNotice(t("Esa fuente falló. Probando otra…"));
      start();
    };
    const saving = window.setInterval(saveProgress, SAVE_EVERY);
    const listening = player.onEvent((event) => {
      if (!open) return;
      if (event.type === "state") {
        const { status, position, duration, paused } = event.state;
        setState(event.state);
        if (status === "ready" && duration) {
          watched = { position, duration };
          reached = position;
          misses = 0;
          if (paused) saveProgress();
        }
        if (status === "ready" && retrying) {
          retrying = false;
          setNotice(undefined);
        }
      } else if (event.type === "failed") tryNext(translateError(event.message));
      else if (watched && watched.position + END_MARGIN < watched.duration) {
        tryNext(t("Se cortó la conexión antes del final."));
      } else if (next) {
        saveProgress();
        setEnded(true);
      } else back();
    });
    listening
      .then(() => {
        if (open) start();
      })
      .catch((error) => tryNext(errorText(error)));
    return () => {
      open = false;
      window.clearInterval(saving);
      saveProgress();
      void listening.then((stopListening) => stopListening());
      void player.stop();
    };
  }, []);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let open = true;
    void onP2pStatus((status) => {
      if (open) setP2pStatus(status);
    }).then((unlisten) => {
      if (open) stop = unlisten;
      else unlisten();
    });
    return () => {
      open = false;
      stop?.();
    };
  }, []);

  useAutoSubtitle(state, playback.language, subtitleLanguage, current, subtitles, (it) =>
    run(player.addSubtitle(it.url, it.title, it.language)),
  );

  const seekTo = (seconds: number) => {
    const limit = state.duration ?? Infinity;
    run(player.seek(Math.min(Math.max(0, seconds), limit)));
  };
  const togglePause = () => run(player.setPaused(!state.paused));
  const changeVolume = (volume: number) => {
    run(player.setVolume(Math.min(100, Math.max(0, volume))));
    if (state.muted) run(player.setMuted(false));
  };
  const leave = async () => {
    if (menu) setMenu(undefined);
    else if (!(await exitFullscreen())) back();
  };

  useMediaControls(playback, next !== undefined, (order) => {
    switch (order.type) {
      case "play":
        return run(player.setPaused(false));
      case "pause":
        return run(player.setPaused(true));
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

  const shortcuts: Record<string, () => void> = {
    " ": togglePause,
    k: togglePause,
    ArrowLeft: () => seekTo(state.position - seekStep),
    ArrowRight: () => seekTo(state.position + seekStep),
    ArrowUp: () => changeVolume(state.volume + VOLUME_STEP),
    ArrowDown: () => changeVolume(state.volume - VOLUME_STEP),
    m: () => run(player.setMuted(!state.muted)),
    f: () => run(toggleFullscreen()),
    Escape: () => run(leave()),
  };
  const latestShortcuts = useRef(shortcuts);
  latestShortcuts.current = shortcuts;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      // La barra espaciadora ya pulsa el botón que tenga el foco.
      if (event.key === " " && event.target instanceof HTMLButtonElement) return;
      const shortcut = latestShortcuts.current[event.key];
      if (!shortcut) return;
      event.preventDefault();
      shortcut();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (failure !== undefined) {
    return (
      <div className="empty opaque">
        <h1>{t("No se pudo reproducir")}</h1>
        <p className="muted">
          {failed.size > 1
            ? t("Orbit probó {count} fuentes y ninguna funcionó.", { count: failed.size })
            : t("La fuente no responde o su formato no es compatible.")}
        </p>
        <p className="muted small address">{failure}</p>
        <button type="button" className="primary" onClick={back}>
          {t("Volver a la ficha")}
        </button>
      </div>
    );
  }

  if (ended && next) {
    return <UpNext playback={playback} video={next} addons={addons} go={go} back={back} />;
  }

  const audio = state.tracks.filter((track) => track.kind === "audio");
  const embedded = state.tracks.filter((track) => track.kind === "subtitle");
  // Al elegir un subtítulo de un Add-on, pasa a ser una pista más.
  const loaded = new Set(embedded.filter((it) => it.external).map((it) => it.title));
  const offered = subtitles.filter((subtitle) => !loaded.has(subtitle.title));
  const position = target ?? state.position;
  const busy = state.status === "loading" || state.buffering;

  // Tras un clic, el teclado vuelve a controlar el video y no el botón.
  const releaseFocus = (event: MouseEvent) => {
    if (event.detail > 0 && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };
  const watchTogether = () => {
    const subtitle = embedded.find((track) => track.selected);
    const added = subtitle?.external
      ? subtitles.find(({ title }) => title === subtitle.title)
      : undefined;
    share(
      { ...playback, start: state.position, selected: current },
      {
        duration: state.duration,
        languages: trackLanguages(playback.language),
        subtitleLanguages: subtitle ? trackLanguages(subtitleLanguage) : [],
        audio: audio.find((track) => track.selected)?.id ?? null,
        subtitleTrack: subtitle && !added ? subtitle.id : null,
        subtitleUrl: added?.url ?? null,
        subtitleDelay,
        subtitleScale: subtitleSize,
      },
    );
  };
  const choose = (action: Promise<unknown>) => {
    run(action);
    setMenu(undefined);
  };

  return (
    <div
      className={controlsVisible ? "player" : "player quiet"}
      data-loading={state.status === "loading" || undefined}
      onClick={releaseFocus}
    >
      <div
        className="surface"
        onClick={() => (menu ? setMenu(undefined) : togglePause())}
        onDoubleClick={() => run(toggleFullscreen())}
      />
      {busy && (
        <p className="busy" role="status">
          {p2pStatus && state.status === "loading" ? p2pLoadingText(p2pStatus) : t("Cargando…")}
        </p>
      )}
      <header className="player-top">
        <button type="button" className="round large smoked" aria-label={t("Volver")} onClick={back}>
          <Icon name="back" size={26} />
        </button>
        <h1 className="smoked">
          {[playback.title.name, savedEpisode(playback.episode)].filter(Boolean).join(" · ")}
        </h1>
        <span className="spacer" />
        <button
          type="button"
          className="source-chip smoked"
          aria-expanded={menu === "source"}
          onClick={() => setMenu(menu === "source" ? undefined : "source")}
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

      {inIntro && !menu && (
        <button type="button" className="next-up smoked" onClick={() => seekTo(intro.end)}>
          <Icon name="skip" size={22} />
          {t("Saltar intro")}
        </button>
      )}
      {next && credits && !menu && (
        <button type="button" className="next-up smoked" onClick={() => setEnded(true)}>
          <Icon name="skip" size={22} />
          {t("Siguiente capítulo")}
        </button>
      )}

      {menu === "source" && (
        <div className="menu smoked" role="group" aria-label={t("Fuente")}>
          <h2>{t("Fuente")}</h2>
          <SourceOptions
            sources={playback.sources}
            selected={current}
            language={playback.language}
            failed={failed}
            select={(source) => {
              playback.select(source);
              switchTo.current?.(source);
              setMenu(undefined);
            }}
          />
        </div>
      )}
      {menu === "tv" && (
        <TvPicker
          choose={(tv) => {
            const shown = new Set(embedded.filter((it) => it.selected).map((it) => it.title));
            const subtitle = subtitles.find((it) => shown.has(it.title));
            send(
              { ...playback, start: state.position, selected: current },
              { tv, subtitle, subtitleLanguage: subtitle?.language },
            );
          }}
        />
      )}
      {(menu === "audio" || menu === "subtitles") && (
        <div
          className="menu smoked"
          role="group"
          aria-label={menu === "audio" ? t("Audio") : t("Subtítulos")}
        >
          <h2>{menu === "audio" ? t("Audio") : t("Subtítulos")}</h2>
          {menu === "audio" &&
            audio.map((track) => (
              <button
                key={track.id}
                type="button"
                className="option"
                aria-pressed={track.selected}
                onClick={() => choose(player.setAudio(track.id))}
              >
                {trackName(track)}
              </button>
            ))}
          {menu === "subtitles" && (
            <>
              <button
                type="button"
                className="option"
                aria-pressed={!embedded.some((track) => track.selected)}
                onClick={() => choose(player.setSubtitle(null))}
              >
                {t("Sin subtítulos")}
              </button>
              {embedded.map((track) => (
                <button
                  key={track.id}
                  type="button"
                  className="option"
                  aria-pressed={track.selected}
                  onClick={() => choose(player.setSubtitle(track.id))}
                >
                  {track.external ? track.title : trackName(track)}
                </button>
              ))}
              {offered.map(({ url, title, language }) => (
                <button
                  key={url}
                  type="button"
                  className="option"
                  aria-pressed={false}
                  onClick={() => choose(player.addSubtitle(url, title, language))}
                >
                  {title}
                </button>
              ))}
              <Stepper
                name={t("Tamaño")}
                value={`${Math.round(subtitleSize * 100)} %`}
                less={t("Letra más pequeña")}
                more={t("Letra más grande")}
                step={(way) => {
                  const size = resizeSubtitles(subtitleSize, way);
                  changeSettings({ subtitleSize: size });
                  run(player.setSubtitleScale(size));
                }}
              />
              <Stepper
                name={t("Retraso")}
                value={`${subtitleDelay.toLocaleString(localeTag())} s`}
                less={t("Adelantar los subtítulos")}
                more={t("Retrasar los subtítulos")}
                step={(way) => {
                  const delay = subtitleDelay + way * DELAY_STEP;
                  setSubtitleDelay(delay);
                  run(player.setSubtitleDelay(delay));
                }}
              />
            </>
          )}
        </div>
      )}

      <footer className="player-bottom smoked">
        <button
          type="button"
          className="play"
          aria-label={state.paused ? t("Reproducir") : t("Pausar")}
          onClick={togglePause}
        >
          <Icon name={state.paused ? "play" : "pause"} size={26} />
        </button>
        <button
          type="button"
          className="round"
          aria-label={t("Retroceder {seconds} segundos", { seconds: seekStep })}
          onClick={() => seekTo(state.position - seekStep)}
        >
          <Icon name="rewind" />
        </button>
        <button
          type="button"
          className="round"
          aria-label={t("Avanzar {seconds} segundos", { seconds: seekStep })}
          onClick={() => seekTo(state.position + seekStep)}
        >
          <Icon name="forward" />
        </button>
        <span className="time">{clock(position)}</span>
        <Slider
          label={t("Avance")}
          value={position}
          max={state.duration ?? 0}
          onChange={setTarget}
          onCommit={(seconds) => {
            setTarget(undefined);
            setState((current) => ({ ...current, position: seconds }));
            seekTo(seconds);
          }}
        />
        <span className="time">{state.duration === null ? "–" : clock(state.duration)}</span>
        <button
          type="button"
          className="round"
          aria-label={state.muted ? t("Activar el sonido") : t("Silenciar")}
          onClick={() => run(player.setMuted(!state.muted))}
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
        <button
          type="button"
          className="round"
          aria-label={t("Audio")}
          aria-expanded={menu === "audio"}
          disabled={audio.length === 0}
          onClick={() => setMenu(menu === "audio" ? undefined : "audio")}
        >
          <Icon name="audio" />
        </button>
        <button
          type="button"
          className="round"
          aria-label={t("Subtítulos")}
          aria-expanded={menu === "subtitles"}
          disabled={embedded.length + offered.length === 0}
          onClick={() => setMenu(menu === "subtitles" ? undefined : "subtitles")}
        >
          <Icon name="subtitles" />
        </button>
        <button
          type="button"
          className="round"
          aria-label={t("Enviar a la tele")}
          aria-expanded={menu === "tv"}
          onClick={() => setMenu(menu === "tv" ? undefined : "tv")}
        >
          <Icon name="tv" />
        </button>
        <button
          type="button"
          className="round"
          aria-label={t("Ver juntos")}
          disabled={state.status !== "ready"}
          onClick={watchTogether}
        >
          <Icon name="together" />
        </button>
        <button
          type="button"
          className="round"
          aria-label={t("Pantalla completa")}
          onClick={() => run(toggleFullscreen())}
        >
          <Icon name="fullscreen" />
        </button>
      </footer>
    </div>
  );
}

/** Muestra los controles al mover el ratón y los oculta tras un rato quieto. */
function useControlsVisible(keep: boolean): boolean {
  const [active, setActive] = useState(true);
  useEffect(() => {
    let timer: number;
    const wake = () => {
      setActive(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setActive(false), HIDE_CONTROLS_AFTER);
    };
    wake();
    window.addEventListener("pointermove", wake);
    window.addEventListener("keydown", wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("keydown", wake);
    };
  }, []);
  return active || keep;
}

/**
 * Si el audio no está en el idioma preferido y el video no trae subtítulos que
 * sí, pone una vez los primeros que ofrezca la fuente o un Add-on.
 */
function useAutoSubtitle(
  { status, tracks }: PlayerState,
  preferred: string,
  subtitlePreferred: string,
  current: RankedSource,
  offered: OfferedSubtitle[],
  add: (subtitle: OfferedSubtitle) => void,
) {
  /** Último intento ya resuelto: cada fuente trae sus propias pistas. */
  const settled = useRef<string>(undefined);
  useEffect(() => {
    const { url } = current.item.source;
    if (current.language === "audio" || settled.current === url || status !== "ready") return;
    const selected = tracks.filter((track) => track.selected);
    const covered = selected.some(
      ({ kind, language }) =>
        kind === "subtitle" ||
        (kind === "audio" && language && baseLanguage(language) === preferred),
    );
    const subtitle = offered.find((it) => baseLanguage(it.language) === subtitlePreferred);
    if (covered) settled.current = url;
    else if (subtitle) {
      settled.current = url;
      add(subtitle);
    }
  }, [status, tracks, offered, current]);
}
