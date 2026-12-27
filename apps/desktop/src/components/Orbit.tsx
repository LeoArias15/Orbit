const WIDTH = 66;
const HEIGHT = 94;
const RADIUS = 17;

/** Rectángulo redondeado que empieza arriba, al centro, y sigue el reloj. */
const PATH = [
  `M${WIDTH / 2} 0`,
  `H${WIDTH - RADIUS}`,
  `A${RADIUS} ${RADIUS} 0 0 1 ${WIDTH} ${RADIUS}`,
  `V${HEIGHT - RADIUS}`,
  `A${RADIUS} ${RADIUS} 0 0 1 ${WIDTH - RADIUS} ${HEIGHT}`,
  `H${RADIUS}`,
  `A${RADIUS} ${RADIUS} 0 0 1 0 ${HEIGHT - RADIUS}`,
  `V${RADIUS}`,
  `A${RADIUS} ${RADIUS} 0 0 1 ${RADIUS} 0`,
  "Z",
].join("");

/**
 * El punto del logo da una vuelta a la portada y avisa al completarla. La propia
 * animación es el reloj: si se detiene, el cambio también espera.
 */
export function Orbit(props: { seconds: number; paused: boolean; onLap: () => void }) {
  const { seconds, paused, onLap } = props;
  const lap = {
    animationDuration: `${seconds}s`,
    animationPlayState: paused ? "paused" : "running",
  };
  return (
    <span className="orbit" aria-hidden="true">
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} fill="none">
        <path d={PATH} className="orbit-track" />
        <path d={PATH} className="orbit-trail" pathLength="1" style={lap} />
      </svg>
      <span
        className="orbit-dot"
        style={{ ...lap, offsetPath: `path("${PATH}")` }}
        onAnimationEnd={onLap}
      />
    </span>
  );
}
