import { type ReactNode, useEffect, useRef, useState } from "react";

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

export function TitleCard(props: {
  meta: PosterTitle;
  note?: ReactNode;
  onOpen: () => void;
  /** Apagada, porque no se puede ver. */
  dim?: boolean;
  /** La primera vez que la tarjeta queda a la vista. */
  onSeen?: () => void;
}) {
  const { meta, note, onOpen, dim, onSeen } = props;
  const card = useRef<HTMLButtonElement>(null);
  const seen = useRef(onSeen);
  seen.current = onSeen;
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      seen.current?.();
    });
    observer.observe(card.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <button ref={card} type="button" className="card" data-dim={dim || undefined} onClick={onOpen}>
      <Poster meta={meta} />
      <span className="card-name">{meta.name}</span>
      {(note ?? meta.releaseInfo) && (
        <span className="muted small">{note ?? meta.releaseInfo}</span>
      )}
    </button>
  );
}
