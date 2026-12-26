import {
  type Addon,
  type Gathered,
  type MetaPreview,
  type Stream,
  type StreamKind,
  type Video,
  playableSource,
  streamKind,
  videosOf,
} from "@orbit/addons";
import { useState } from "react";
import type { Open } from "../App";
import { BackButton } from "../components/BackButton";
import { Icon } from "../components/Icon";
import { Poster } from "../components/Poster";
import { addonClient } from "../lib/backend";
import { summary } from "../lib/format";
import { useAsync } from "../lib/useAsync";

export function Detail(props: {
  addon: Addon;
  addons: Addon[];
  preview: MetaPreview;
  open: Open;
  back: () => void;
}) {
  const { addon, addons, preview } = props;
  const [chosen, setChosen] = useState<Video>();

  // La ficha de quien trajo el título tiene preferencia.
  const found = useAsync(
    () =>
      addonClient.meta(
        [addon, ...addons.filter((it) => it.manifestUrl !== addon.manifestUrl)],
        preview.type,
        preview.id,
      ),
    [preview],
  );
  const full = found.status === "done" ? found.value : undefined;
  const meta = full ?? { ...preview, videos: [] };
  const videos = videosOf(meta);
  const hasEpisodes = meta.videos.length > 1;
  const video = hasEpisodes ? chosen : videos[0];

  return (
    <>
      <BackButton onClick={props.back} />
      <div className="detail">
        <Poster key={meta.poster} meta={meta} />
        <div>
          <h1>{meta.name}</h1>
          <p className="muted">{summary(meta)}</p>
          {meta.description && <p className="description">{meta.description}</p>}
          {found.status === "loading" ? (
            <p className="muted">Cargando…</p>
          ) : (
            <>
              {hasEpisodes && <Episodes videos={videos} chosen={chosen} choose={setChosen} />}
              {video && (
                <Sources
                  key={video.id}
                  addon={addon}
                  addons={addons}
                  type={meta.type}
                  video={video}
                  title={hasEpisodes ? `${meta.name} · ${episodeName(video)}` : meta.name}
                  open={props.open}
                />
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}

function episodeName({ season, episode, title }: Video): string {
  const number =
    season !== undefined && episode !== undefined ? `T${season} E${episode}` : undefined;
  return [number, title].filter(Boolean).join(" · ") || "Video";
}

function Episodes(props: {
  videos: Video[];
  chosen: Video | undefined;
  choose: (video: Video) => void;
}) {
  // Los especiales (temporada 0) van al final.
  const seasons = [...new Set(props.videos.map((video) => video.season))].sort(
    (a, b) => (a || Infinity) - (b || Infinity) || 0,
  );
  const [season, setSeason] = useState(seasons[0]);
  const episodes = props.videos
    .filter((video) => video.season === season)
    .sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0));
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
      <ul className="episodes">
        {episodes.map((video) => (
          <li key={video.id}>
            <button
              type="button"
              className="option"
              aria-pressed={video.id === props.chosen?.id}
              onClick={() => props.choose(video)}
            >
              {episodeName(video)}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const unsupportedNames: Record<Exclude<StreamKind, "direct">, string> = {
  torrent: "por torrent",
  youtube: "de YouTube",
  external: "que abren otra página",
  unknown: "con un formato desconocido",
};

function Sources(props: {
  addon: Addon;
  addons: Addon[];
  type: string;
  video: Video;
  title: string;
  open: Open;
}) {
  const { addon, addons, type, video, title, open } = props;
  const found = useAsync<Gathered<Stream>>(async () => {
    // Si la ficha ya trae las fuentes, el formato pide no buscar más.
    if (video.streams) return { results: [{ addon, items: video.streams }], failures: [] };
    return addonClient.streams(addons, type, video.id);
  }, [video]);

  if (found.status === "loading") {
    return <p className="muted block">Buscando en tus Add-ons…</p>;
  }
  if (found.status === "failed") return <p className="error block">{found.message}</p>;

  const { results, failures } = found.value;
  const streams = results.flatMap(({ addon, items }) =>
    items.map((stream) => ({ addon, stream, source: playableSource(stream) })),
  );
  const playable = streams.flatMap(({ source, ...rest }) => (source ? [{ ...rest, source }] : []));
  const unsupported = new Map<string, number>();
  for (const { stream } of streams) {
    const kind = streamKind(stream);
    if (kind === "direct") continue;
    unsupported.set(unsupportedNames[kind], (unsupported.get(unsupportedNames[kind]) ?? 0) + 1);
  }

  const unsupportedList = [...unsupported].map(([name, count]) => `${count} ${name}`).join(", ");
  const onlyUnsupported = playable.length === 0 && unsupported.size > 0;

  return (
    <section className="block">
      <h2>{onlyUnsupported ? "No se puede ver en Orbit" : "Elige una fuente"}</h2>
      {streams.length === 0 && (
        <p className="muted">Ninguno de tus Add-ons tiene un video para este título.</p>
      )}
      <ul className="sources">
        {playable.map(({ addon, stream, source }, index) => (
          <li key={index}>
            <button
              type="button"
              className="option"
              onClick={() =>
                open({
                  page: "player",
                  playback: {
                    title,
                    type,
                    videoId: video.id,
                    source,
                    subtitles: stream.subtitles ?? [],
                  },
                })
              }
            >
              <Icon name="play" size={20} />
              <span>
                <strong>{stream.name || "Reproducir"}</strong>
                <span className="muted small lines">
                  {[stream.description ?? stream.title, addon.manifest.name]
                    .filter(Boolean)
                    .join("\n")}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {onlyUnsupported && (
        <p className="muted">
          Tus Add-ons solo tienen fuentes que Orbit no reproduce: {unsupportedList}. Hace falta un
          Add-on que dé enlaces directos.
        </p>
      )}
      {!onlyUnsupported && unsupported.size > 0 && (
        <p className="muted">Hay otras fuentes que Orbit no reproduce: {unsupportedList}.</p>
      )}
      {failures.map(({ addon, message }) => (
        <p key={addon.manifestUrl} className="error">
          {addon.manifest.name}: {message}
        </p>
      ))}
    </section>
  );
}
