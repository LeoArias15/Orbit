import { type Addon, type Meta, type MetaPreview, type Video, browsableCatalogs } from "@orbit/addons";
import {
  type Entry,
  type Library,
  entryOf,
  nextVideo,
  startedEntries,
  resumePoint,
  setDismissed,
  setFollowed,
  setRating,
  setSaved,
  viewingOf,
} from "@orbit/library";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Open } from "../App";
import { BackButton } from "../components/BackButton";
import { Icon } from "../components/Icon";
import { Carousel } from "../components/Carousel";
import { Choice } from "../components/Choice";
import { ListMenu } from "../components/ListMenu";
import { TitleCard } from "../components/Poster";
import { Rating } from "../components/Rating";
import { type Art, Aura, Backdrop, Glass, useAnnouncedArt } from "../components/Scene";
import { SourcePanel } from "../components/SourcePanel";
import { WebLinks } from "../components/WebLinks";
import { addonClient } from "../lib/backend";
import { ON_TV } from "../lib/device";
import { clock, episodeName, episodeNumber, genreName, remaining, summary } from "../lib/format";
import { t } from "../lib/i18n";
import { loadMeta } from "../lib/sources";
import { artOf, toTitle, videosInOrder } from "../lib/titles";
import { useAsync } from "../lib/useAsync";
import { useDescription } from "../lib/useDescription";
import type { LibraryStore } from "../lib/useLibrary";
import { useSources } from "../lib/useSources";

/** Nombres del reparto que caben sin tapar lo demás. */
const CAST_SIZE = 8;
/** Títulos parecidos que valen una fila. */
const RELATED_MIN = 4;

export function Detail(props: {
  addon: Addon | undefined;
  addons: Addon[];
  preview: MetaPreview;
  autoplay?: boolean;
  videoId?: string;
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
  const proposed = useMemo(
    () => videos.find(({ id }) => id === props.videoId) ?? nextVideo(videos, entry),
    [videos],
  );
  const video = loaded ? (picked ?? proposed) : undefined;
  const episode = hasEpisodes && video ? episodeName(video) : undefined;
  const viewing = video && viewingOf(entry, video.id);
  const resume = resumePoint(viewing);

  const sources = useSources({ addon, addons, title: meta, video, language });
  const source = sources.selected;

  const playSelected = (start = 0) => {
    if (!video || !source) return;
    open({
      page: "player",
      playback: {
        title,
        videoId: video.id,
        episode,
        start,
        language,
        sources: sources.ranked,
        selected: source,
        select: sources.select,
        reject: sources.reject,
        series: { addon, title: meta, videos, follow: setPicked },
      },
    });
  };

  const autoplay = useRef(props.autoplay ?? false);
  useEffect(() => {
    if (!autoplay.current || !source) return;
    autoplay.current = false;
    playSelected(resume);
  }, [source]);

  /** En la tele, OK en un episodio lo reproduce: el botón queda muy arriba. */
  const chooseEpisode = (chosen: Video) => {
    if (ON_TV && chosen.id === video?.id && source) return playSelected(resume);
    autoplay.current = ON_TV;
    setPicked(chosen);
  };

  const searching = !loaded || sources.status === "loading";
  const saved = entry?.savedAt !== undefined;
  const followed = entry?.followedAt !== undefined;
  const now = () => new Date();
  const art = artOf(meta);
  useAnnouncedArt(art);
  const description = useDescription(meta);
  return (
    <div className="detail" data-scene>
      <Aura image={art.poster ?? art.wide} />
      <Backdrop art={art} />
      <BackButton onClick={props.back} />
      <div className="detail-text">
        <h1>{meta.name}</h1>
        <p className="facts">{summary(meta)}</p>
        {description.text && (
          <p className="description" data-waiting={description.waiting || undefined}>
            {description.text}
          </p>
        )}
        <div className="actions">
          {(searching || source) && (
            <button
              type="button"
              className="primary"
              disabled={searching}
              onClick={() => playSelected(resume)}
            >
              <Icon name="play" size={20} />
              {searching ? t("Buscando la mejor fuente…") : playText(hasEpisodes, video, resume)}
            </button>
          )}
          {resume !== undefined && source && (
            <button type="button" className="secondary glass" onClick={() => playSelected(0)}>
              {t("Desde el principio")}
            </button>
          )}
          <button
            type="button"
            className="secondary glass"
            aria-pressed={saved}
            onClick={() => change((current) => setSaved(current, title, !saved, now()))}
          >
            <Icon name={saved ? "check" : "plus"} size={20} />
            {t("Por ver")}
          </button>
          {meta.type === "series" && (
            <button
              type="button"
              className="secondary glass"
              aria-pressed={followed}
              title={t("Avisa cuando sale un episodio nuevo")}
              onClick={() => change((current) => setFollowed(current, title, !followed, now()))}
            >
              <Icon name={followed ? "check" : "follow"} size={20} />
              {followed ? t("Siguiendo") : t("Seguir")}
            </button>
          )}
          <ListMenu title={title} library={library} change={change} />
          {ON_TV && entry && startedEntries(library).includes(entry) && (
            <button
              type="button"
              className="secondary glass"
              onClick={() => change((current) => setDismissed(current, title, true, now()))}
            >
              {t("Quitar de «Seguir viendo»")}
            </button>
          )}
        </div>
      </div>
      {!loaded && <p className="muted">{t("Cargando…")}</p>}
      {video && (
        <SourcePanel
          sources={sources}
          art={art}
          episode={episode}
          language={language}
          setLanguage={props.setLanguage}
        />
      )}
      {loaded && <WebLinks meta={meta} links={sources.links} art={art} />}
      {hasEpisodes && video && (
        <Episodes art={art} videos={videos} chosen={video} entry={entry} choose={chooseEpisode} />
      )}
      <div className="detail-facts">
        {meta.cast && meta.cast.length > 0 && (
          <section>
            <h2>{t("Reparto")}</h2>
            <ul className="cast">
              {meta.cast.slice(0, CAST_SIZE).map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </section>
        )}
        <Rating
          value={entry?.rating}
          onChange={(rating) => change((current) => setRating(current, title, rating, now()))}
        />
      </div>
      {addon && loaded && <Related addon={addon} meta={meta} open={open} />}
    </div>
  );
}

/** Otros títulos del mismo Add-on que comparten género. */
function Related({ addon, meta, open }: { addon: Addon; meta: Meta; open: Open }) {
  const found = useAsync(async () => {
    const catalog = browsableCatalogs(addon.manifest).find(({ type }) => type === meta.type);
    if (!catalog || !meta.genres?.length) return undefined;
    const { items } = await addonClient.catalog(addon, catalog);
    // El primer género con bastantes títulos.
    for (const genre of meta.genres) {
      const related = items.filter((it) => it.id !== meta.id && it.genres?.includes(genre));
      if (related.length >= RELATED_MIN) return { genre, related };
    }
    return undefined;
  }, [meta]);
  if (found.status !== "done" || !found.value) return null;
  const { genre, related } = found.value;
  return (
    <Carousel title={t("Más de {genre}", { genre: genreName(genre).toLowerCase() })} detail={addon.manifest.name}>
      {related.map((preview) => (
        <TitleCard
          key={preview.id}
          meta={preview}
          onOpen={() => open({ page: "detail", addon, preview })}
        />
      ))}
    </Carousel>
  );
}

function playText(
  hasEpisodes: boolean,
  video: Video | undefined,
  resume: number | undefined,
): string {
  const episode = hasEpisodes && video ? episodeNumber(video) : undefined;
  if (resume === undefined) return episode ? t("Ver {episode}", { episode }) : t("Ver ahora");
  const time = clock(resume);
  return episode
    ? t("Continuar {episode} en {time}", { episode, time })
    : t("Continuar en {time}", { time });
}

function Episodes(props: {
  art: Art;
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
    <Glass art={props.art} className="panel">
      <header className="panel-header">
        <h2>{t("Episodios")}</h2>
        {seasons.length > 1 && (
          <Choice
            label={t("Temporada")}
            value={String(seasons.indexOf(season))}
            options={seasons.map((value, index) => ({
              value: String(index),
              name:
                value === undefined
                  ? t("Otros")
                  : value === 0
                    ? t("Especiales")
                    : t("Temporada {number}", { number: value }),
            }))}
            onChange={(index) => setSeason(seasons[Number(index)])}
          />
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
                  {viewing?.finished && <span className="muted small">{t("Visto")}</span>}
                  {viewing && resumePoint(viewing) !== undefined && (
                    <span className="muted small">{remaining(viewing)}</span>
                  )}
                </button>
              </li>
            );
          })}
      </ul>
    </Glass>
  );
}
