const RADIUS = 47;

/** Anillo del logo: el punto marca hasta dónde se vio. */
export function Ring({ progress, size, line }: { progress: number; size: number; line: number }) {
  const scale = 100 / size;
  const dot = line * 1.45 * scale;
  const angle = progress * 2 * Math.PI;
  const [x, y] = [50 + RADIUS * Math.sin(angle), 50 - RADIUS * Math.cos(angle)];
  return (
    <svg
      className="ring"
      viewBox="0 0 100 100"
      width={size}
      height={size}
      fill="none"
      strokeWidth={line * scale}
      aria-hidden="true"
    >
      <circle cx="50" cy="50" r={RADIUS} stroke="#ffffff38" />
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
  );
}
