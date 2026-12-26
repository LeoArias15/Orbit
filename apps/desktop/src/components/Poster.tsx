import type { MetaPreview } from "@orbit/addons";
import { useState } from "react";

/** Póster, o el título si no hay imagen o no carga. */
export function Poster({ meta }: { meta: MetaPreview }) {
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

export function TitleCard({ meta, onOpen }: { meta: MetaPreview; onOpen: () => void }) {
  return (
    <button type="button" className="card" onClick={onOpen}>
      <Poster meta={meta} />
      <span className="card-name">{meta.name}</span>
      {meta.releaseInfo && <span className="muted small">{meta.releaseInfo}</span>}
    </button>
  );
}
