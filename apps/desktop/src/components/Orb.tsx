import { type CSSProperties, useState } from "react";

const RADIUS = 47;

/**
 * Un video a medias: la imagen es redonda y su anillo, como el del logo, tiene
 * el punto donde se quedó.
 */
export function Orb(props: { image: string | undefined; progress: number; size: number }) {
  const { image, progress, size } = props;
  const [broken, setBroken] = useState(false);
  // El anillo mide lo mismo en pantalla sea cual sea el tamaño.
  const line = (size > 200 ? 3 : 4) * (100 / size);
  const dot = (size > 200 ? 8 : 6.5) * (100 / size);
  const angle = progress * 2 * Math.PI;
  const [x, y] = [50 + RADIUS * Math.sin(angle), 50 - RADIUS * Math.cos(angle)];
  return (
    <span className="orb" style={{ "--size": `${size}px` } as CSSProperties} aria-hidden="true">
      {image && !broken && <img src={image} alt="" onError={() => setBroken(true)} />}
      <svg viewBox="0 0 100 100" fill="none" strokeWidth={line}>
        <circle cx="50" cy="50" r={RADIUS} stroke="var(--line)" />
        <circle
          cx="50"
          cy="50"
          r={RADIUS}
          stroke="var(--text)"
          pathLength="1"
          strokeDasharray={`${progress} 1`}
          transform="rotate(-90 50 50)"
        />
        <circle cx={x} cy={y} r={dot * 1.6} fill="var(--background)" />
        <circle cx={x} cy={y} r={dot} fill="var(--accent)" />
      </svg>
    </span>
  );
}
