import type { Addon, Meta, MetaPreview, Video } from "@orbit/addons";
import {
  type Entry,
  type Library,
  entryOf,
  nextVideo,
  resumePoint,
  setRating,
  setSaved,
  viewingOf,
} from "@orbit/library";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Open } from "../App";
import { BackButton } from "../components/BackButton";
import { Icon } from "../components/Icon";
import { ListMenu } from "../components/ListMenu";
import { Poster } from "../components/Poster";
import { Rating } from "../components/Rating";
import { SourcePanel } from "../components/SourcePanel";
import { clock, episodeName, remaining, summary } from "../lib/format";
import { loadMeta } from "../lib/sources";
import { toTitle, videosInOrder } from "../lib/titles";
import { useAsync } from "../lib/useAsync";
import type { LibraryStore } from "../lib/useLibrary";
import { useSources } from "../lib/useSources";

/** Nombres del reparto que caben sin tapar lo demás. */
const CAST_SIZE = 8;
/** Fuentes que se intentan antes de rendirse, contando la elegida. */
const ATTEMPTS = 3;

export function Detail(props: {
  addon: Addon | undefined;
  addons: Addon[];
  preview: MetaPreview;
  autoplay?: boolean;
  library: Library;
  change: LibraryStore["change"];
  language: string;
  setLanguage: (language: string) => void;
  open: Open;
  back: () => void;
}) {
  const { addon, addons, preview, library, change, language, open } = props;
  const [picked, setPicked] = useState<Video>();

  const found = useAsync(() => loadMeta(addon, addons, preview), [preview]);
  const loaded = found.status !== "loading";
  const full = found.status === "done" ? found.value : undefined;
  const meta: Meta = useMemo(() => full ?? { ...preview, videos: [] }, [full, preview]);
  const videos = useMemo(() => videosInOrder(meta), [meta]);
  const hasEpisodes = meta.videos.length > 1;

  const title = toTitle(meta, addon);
  const entry = entryOf(library, title);
  // Se decide al abrir la ficha: al volver del reproductor no salta de episodio.
  const proposed = useMemo(() => nextVideo(videos, entry), [videos]);
  const video = loaded ? (picked ?? proposed) : undefined;
  const episode = hasEpisodes && video ? episodeName(video) : undefined;
  const viewing = video && viewingOf(entry, video.id);
  const resume = resumePoint(viewing);

  const sources = useSources({ addon, addons, title: meta, video, language });
  const source = sources.selected;

  const playSelected = (start = 0) => {
    if (!video || !source) return;
    const spares = sources.ranked.filter((it) => it !== source);
    open({
      page: "player",
      playback: {
        title,
        videoId: video.id,
        episode,
        start,
        language,
        options: [source, ...spares].slice(0, ATTEMPTS).map(({ item, language }) => ({
          source: item.source,
          subtitles: item.stream.subtitles ?? [],
          spoken: language === "audio",
        })),
        reject: sources.reject,
      },
    });
  };

  const autoplay = useRef(props.autoplay ?? false);
  useEffect(() => {
    if (!autoplay.current || !source) return;
    autoplay.current = false;
    playSelected(resume);
  }, [source]);

  const searching = !loaded || sources.status === "loading";
  const saved = entry?.savedAt !== undefined;
  const now = () => new Date();
  return (
    <>
      <BackButton onClick={props.back} />
      <div className="detail">
        <div>
          <Poster key={meta.poster} meta={meta} />
          <Rating
            value={entry?.rating}
            onChange={(rating) => change((current) => setRating(current, title, rating, now()))}
          />
        </div>
        <div>
          <h1>{meta.name}</h1>
          <p className="muted">{summary(meta)}</p>
          {meta.description && <p className="description">{meta.description}</p>}
          <div className="actions">
            {(searching || source) && (
              <button
                type="button"
                className="primary"
                disabled={searching}
                onClick={() => playSelected(resume)}
              >
                <Icon name="play" size={20} />
                {searching ? "Buscando la mejor fuente…" : playText(hasEpisodes, video, resume)}
              </button>
            )}
            {resume !== undefined && source && (
              <button type="button" className="secondary" onClick={() => playSelected(0)}>
                Desde el principio
              </button>
            )}
            <button
              type="button"
              className="secondary"
              aria-pressed={saved}
              onClick={() => change((current) => setSaved(current, title, !saved, now()))}
            >
              <Icon name={saved ? "check" : "plus"} size={20} />
              {saved ? "En «Por ver»" : "Agregar a «Por ver»"}
            </button>
            <ListMenu title={title} library={library} change={change} />
          </div>
          {!loaded && <p className="muted block">Cargando…</p>}
          {hasEpisodes && video && (
            <Episodes videos={videos} chosen={video} entry={entry} choose={setPicked} />
          )}
          {video && (
            <SourcePanel
              sources={sources}
              episode={episode}
              language={language}
              setLanguage={props.setLanguage}
            />
          )}
          {meta.cast && meta.cast.length > 0 && (
            <section className="block">
              <h2>Reparto</h2>
              <p className="cast">{meta.cast.slice(0, CAST_SIZE).join(", ")}</p>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function playText(
  hasEpisodes: boolean,
  video: Video | undefined,
  resume: number | undefined,
): string {
  const { season, episode } = video ?? {};
  const number =
    hasEpisodes && season !== undefined && episode !== undefined ? ` T${season} E${episode}` : "";
  return resume === undefined ? `Ver${number || " ahora"}` : `Continuar${number} en ${clock(resume)}`;
}

function Episodes(props: {
  videos: Video[];
  chosen: Video;
  entry: Entry | undefined;
  choose: (video: Video) => void;
}) {
  const { videos, chosen, entry, choose } = props;
  const seasons = [...new Set(videos.map((video) => video.season))];
  const [season, setSeason] = useState(chosen.season);
  const list = useRef<HTMLUListElement>(null);
  // Si el que toca está más abajo, que se vea sin buscarlo.
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && list.current) list.current.scrollTop = row.offsetTop - list.current.offsetTop;
  }, [season]);

  return (
    <section className="block">
      <header className="block-header">
        <h2>Episodios</h2>
        {seasons.length > 1 && (
          <select
            aria-label="Temporada"
            value={seasons.indexOf(season)}
            onChange={(event) => setSeason(seasons[Number(event.target.value)])}
          >
            {seasons.map((value, index) => (
              <option key={value ?? "none"} value={index}>
                {value === undefined ? "Otros" : value === 0 ? "Especiales" : `Temporada ${value}`}
              </option>
            ))}
          </select>
        )}
      </header>
      <ul className="episodes" ref={list}>
        {videos
          .filter((video) => video.season === season)
          .map((video) => {
            const viewing = viewingOf(entry, video.id);
            return (
              <li key={video.id}>
                <button
                  type="button"
                  className="option"
                  aria-pressed={video.id === chosen.id}
                  onClick={() => choose(video)}
                >
                  <span className="grow">{episodeName(video)}</span>
                  {viewing?.finished && <span className="muted small">Visto</span>}
                  {viewing && resumePoint(viewing) !== undefined && (
                    <span className="muted small">{remaining(viewing)}</span>
                  )}
                </button>
              </li>
            );
          })}
      </ul>
    </section>
  );
}
