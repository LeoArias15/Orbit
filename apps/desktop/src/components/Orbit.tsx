/** Rectángulo redondeado que empieza arriba, al centro, y sigue el reloj. */
function roundedPath(width: number, height: number, radius: number): string {
  const corner = (x: number, y: number) => `A${radius} ${radius} 0 0 1 ${x} ${y}`;
  return [
    `M${width / 2} 0`,
    `H${width - radius}`,
    corner(width, radius),
    `V${height - radius}`,
    corner(width - radius, height),
    `H${radius}`,
    corner(0, height - radius),
    `V${radius}`,
    corner(radius, 0),
    "Z",
  ].join("");
}

/**
 * El punto del logo da una vuelta a la portada y avisa al completarla. La propia
 * animación es el reloj: si se detiene, el cambio también espera.
 */
export function Orbit(props: { 
  width: number;
  height: number;
  radius: number;
  seconds: number;
  paused: boolean;
  onLap: () => void;
}) {
  const { width, height, radius, seconds, paused, onLap } = props;
  const path = roundedPath(width, height, radius);
  const lap = {
    animationDuration: `${seconds}s`,
    animationPlayState: paused ? "paused" : "running",
  };
  return (
    <span className="orbit" aria-hidden="true">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none">
        <path d={path} className="orbit-track" />
        <path d={path} className="orbit-trail" pathLength="1" style={lap} />
      </svg>
      <span
        className="orbit-dot"
        style={{ ...lap, offsetPath: `path("${path}")` }}
        onAnimationEnd={onLap}
      />
    </span>
  );
}

/** El mismo punto, dando vueltas sin fin con una estela corta. */
export function EndlessOrbit(props: { width: number; height: number; radius: number }) {
  const { width, height, radius } = props;
  const path = roundedPath(width, height, radius);
  return (
    <span className="orbit endless" aria-hidden="true">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none">
        <path d={path} className="orbit-trail" pathLength="1" />
      </svg>
      <span className="orbit-dot" style={{ offsetPath: `path("${path}")` }} />
    </span>
  );
}
