import { type ReactNode, useState } from "react";

export interface PosterTitle {
  name: string;
  poster?: string | undefined;
  posterShape?: "poster" | "square" | "landscape" | undefined;
  releaseInfo?: string | undefined;
}

/** Póster, o el título si no hay imagen o no carga. */
export function Poster({ meta }: { meta: PosterTitle }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`poster ${meta.posterShape ?? "poster"}`}>
      {meta.poster && !broken ? (
        <img src={meta.poster} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <span className="poster-title">{meta.name}</span>
      )}
    </span>
  );
}

export function TitleCard(props: { meta: PosterTitle; note?: ReactNode; onOpen: () => void }) {
  const { meta, note, onOpen } = props;
  return (
    <button type="button" className="card" onClick={onOpen}>
      <Poster meta={meta} />
      <span className="card-name">{meta.name}</span>
      {(note ?? meta.releaseInfo) && (
        <span className="muted small">{note ?? meta.releaseInfo}</span>
      )}
    </button>
  );
}
