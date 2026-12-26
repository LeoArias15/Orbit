import {
  type Addon,
  type Subtitle,
  baseLanguage,
  errorMessage,
  subtitleUrl,
  trackLanguages,
} from "@orbit/addons";
import { recordProgress } from "@orbit/library";
import { type MouseEvent, useEffect, useRef, useState } from "react";
import type { Playback, PlaybackOption } from "../App";
import { Icon } from "../components/Icon";
import {
  type PlayerState,
  type Track,
  addonClient,
  exitFullscreen,
  player,
  toggleFullscreen,
} from "../lib/backend";
import { clock, languageName } from "../lib/format";
import type { LibraryStore } from "../lib/useLibrary";

const HIDE_CONTROLS_AFTER = 3000;
const SEEK_STEP = 10;
const VOLUME_STEP = 5;
const SAVE_EVERY = 10_000;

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
  return language || track.title || `Pista ${track.id}`;
}

export function Player(props: {
  playback: Playback;
  addons: Addon[];
  change: LibraryStore["change"];
  back: () => void;
}) {
  const { playback, addons, change, back } = props;
  const [state, setState] = useState({ ...loadingState, position: playback.start });
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [menu, setMenu] = useState<"audio" | "subtitles">();
  const [target, setTarget] = useState<number>();
  const controlsVisible = useControlsVisible(state.paused || menu !== undefined);
  const subtitles = useAddonSubtitles(playback, playback.options[attempt]!, addons);

  /** Ejecuta una orden y muestra el error si falla. */
  const run = (action: Promise<unknown>) => {
    setNotice(undefined);
    action.catch((error) => setNotice(errorMessage(error)));
  };

  useEffect(() => {
    let open = true;
    /** Lo último que se reprodujo de verdad. Los directos no tienen avance. */
    let watched: { position: number; duration: number } | undefined;
    let current = 0;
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
      const { source } = playback.options[current]!;
      return player.load(source, reached, trackLanguages(playback.language));
    };
    const tryNext = (message: string) => {
      if (!open) return;
      saveProgress();
      playback.reject(playback.options[current]!.source);
      if (current + 1 >= playback.options.length) {
        setFailure(message);
        return;
      }
      current += 1;
      retrying = true;
      setAttempt(current);
      setState((state) => ({ ...state, status: "loading", position: reached, tracks: [] }));
      setNotice("Esa fuente falló. Probando otra…");
      load().catch((error) => tryNext(errorMessage(error)));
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
          if (paused) saveProgress();
        }
        if (status === "ready" && retrying) {
          retrying = false;
          setNotice(undefined);
        }
      } else if (event.type === "failed") tryNext(event.message);
      else back();
    });
    listening
      .then(() => (open ? load() : undefined))
      .catch((error) => tryNext(errorMessage(error)));
    return () => {
      open = false;
      window.clearInterval(saving);
      saveProgress();
      void listening.then((stopListening) => stopListening());
      void player.stop();
      void exitFullscreen();
    };
  }, []);

  useAutoSubtitle(state, playback, attempt, subtitles, (it) =>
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

  const shortcuts: Record<string, () => void> = {
    " ": togglePause,
    k: togglePause,
    ArrowLeft: () => seekTo(state.position - SEEK_STEP),
    ArrowRight: () => seekTo(state.position + SEEK_STEP),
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
        <h1>No se pudo reproducir</h1>
        <p className="muted">
          {playback.options.length > 1
            ? `Orbit probó ${playback.options.length} fuentes y ninguna funcionó.`
            : "La fuente no responde o su formato no es compatible."}
        </p>
        <p className="muted small address">{failure}</p>
        <button type="button" className="primary" onClick={back}>
          Volver a la ficha
        </button>
      </div>
    );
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
          Cargando…
        </p>
      )}
      <header className="player-top">
        <button type="button" className="icon" aria-label="Volver" onClick={back}>
          <Icon name="back" size={28} />
        </button>
        <h1>{[playback.title.name, playback.episode].filter(Boolean).join(" · ")}</h1>
      </header>
      {notice && (
        <p className="notice" role="alert">
          {notice}
        </p>
      )}

      {menu && (
        <div className="menu" role="group" aria-label={menu === "audio" ? "Audio" : "Subtítulos"}>
          <h2>{menu === "audio" ? "Audio" : "Subtítulos"}</h2>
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
                Sin subtítulos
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
            </>
          )}
        </div>
      )}

      <footer className="player-bottom">
        <div className="timeline">
          <span>{clock(position)}</span>
          <Slider
            label="Avance"
            value={position}
            max={state.duration ?? 0}
            onChange={setTarget}
            onCommit={(seconds) => {
              setTarget(undefined);
              setState((current) => ({ ...current, position: seconds }));
              seekTo(seconds);
            }}
          />
          <span className="muted">{state.duration === null ? "–" : clock(state.duration)}</span>
        </div>
        <div className="buttons">
          <button
            type="button"
            className="play"
            aria-label={state.paused ? "Reproducir" : "Pausar"}
            onClick={togglePause}
          >
            <Icon name={state.paused ? "play" : "pause"} size={26} />
          </button>
          <button
            type="button"
            className="icon"
            aria-label="Retroceder 10 segundos"
            onClick={() => seekTo(state.position - SEEK_STEP)}
          >
            <Icon name="rewind" />
          </button>
          <button
            type="button"
            className="icon"
            aria-label="Avanzar 10 segundos"
            onClick={() => seekTo(state.position + SEEK_STEP)}
          >
            <Icon name="forward" />
          </button>
          <button
            type="button"
            className="icon"
            aria-label={state.muted ? "Activar el sonido" : "Silenciar"}
            onClick={() => run(player.setMuted(!state.muted))}
          >
            <Icon name={state.muted || state.volume === 0 ? "muted" : "volume"} />
          </button>
          <div className="volume">
            <Slider
              label="Volumen"
              value={state.muted ? 0 : state.volume}
              max={100}
              onChange={changeVolume}
            />
          </div>
          <span className="spacer" />
          <button
            type="button"
            className="icon"
            aria-label="Audio"
            aria-expanded={menu === "audio"}
            disabled={audio.length === 0}
            onClick={() => setMenu(menu === "audio" ? undefined : "audio")}
          >
            <Icon name="audio" />
          </button>
          <button
            type="button"
            className="icon"
            aria-label="Subtítulos"
            aria-expanded={menu === "subtitles"}
            disabled={embedded.length + offered.length === 0}
            onClick={() => setMenu(menu === "subtitles" ? undefined : "subtitles")}
          >
            <Icon name="subtitles" />
          </button>
          <button
            type="button"
            className="icon"
            aria-label="Pantalla completa"
            onClick={() => run(toggleFullscreen())}
          >
            <Icon name="fullscreen" />
          </button>
        </div>
      </footer>
    </div>
  );
}

function Slider(props: {
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
}) {
  const { label, value, max, onChange, onCommit } = props;
  const progress = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <input
      type="range"
      aria-label={label}
      min={0}
      max={max}
      step={1}
      value={Math.min(value, max)}
      disabled={max <= 0}
      style={{ "--progress": `${progress}%` } as React.CSSProperties}
      onChange={(event) => onChange(event.target.valueAsNumber)}
      onPointerUp={(event) => onCommit?.(event.currentTarget.valueAsNumber)}
    />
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

interface OfferedSubtitle {
  url: string;
  title: string;
  language: string;
}

/**
 * Si el audio no está en el idioma preferido y el video no trae subtítulos que
 * sí, pone una vez los primeros que ofrezca la fuente o un Add-on.
 */
function useAutoSubtitle(
  { status, tracks }: PlayerState,
  playback: Playback,
  attempt: number,
  offered: OfferedSubtitle[],
  add: (subtitle: OfferedSubtitle) => void,
) {
  /** Último intento ya resuelto: cada fuente trae sus propias pistas. */
  const settled = useRef<number>(undefined);
  useEffect(() => {
    if (playback.options[attempt]!.spoken) return;
    if (settled.current === attempt || status !== "ready") return;
    const selected = tracks.filter((track) => track.selected);
    const covered = selected.some(
      ({ kind, language }) =>
        kind === "subtitle" ||
        (kind === "audio" && language && baseLanguage(language) === playback.language),
    );
    const subtitle = offered.find((it) => baseLanguage(it.language) === playback.language);
    if (covered) settled.current = attempt;
    else if (subtitle) {
      settled.current = attempt;
      add(subtitle);
    }
  }, [status, tracks, offered, attempt]);
}

/** Subtítulos de la fuente y de los Add-ons, con un nombre distinto cada uno. */
function useAddonSubtitles(
  playback: Playback,
  option: PlaybackOption,
  addons: Addon[],
): OfferedSubtitle[] {
  const [found, setFound] = useState<Subtitle[]>([]);
  useEffect(() => {
    let current = true;
    void addonClient.subtitles(addons, playback.title.type, playback.videoId).then(({ results }) => {
      if (current) setFound(results.flatMap(({ items }) => items));
    });
    return () => {
      current = false;
    };
  }, []);

  const repeated = new Map<string, number>();
  const known = new Set<string>();
  return [...option.subtitles, ...found].flatMap((subtitle) => {
    const url = subtitleUrl(subtitle);
    if (!url || known.has(url)) return [];
    known.add(url);
    const name = languageName(subtitle.lang);
    const count = (repeated.get(name) ?? 0) + 1;
    repeated.set(name, count);
    return [{ url, title: count > 1 ? `${name} ${count}` : name, language: subtitle.lang }];
  });
}
