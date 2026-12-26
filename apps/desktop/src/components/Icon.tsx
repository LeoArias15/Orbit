const paths = {
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  library: "M5 4v16M10 4v16M15 4.5l4.5 15",
  check: "M5 12.5l4.5 4.5L19 7",
  plus: "M12 5v14M5 12h14",
  list: "M4 7h10M4 12h10M4 17h6M18 11v8M14 15h8",
  screen: "M3 5h18v11H3zM9 20h6M12 16v4",
  chip: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  language: "M4 5h16v11H10l-5 4v-4H4zM8 10.5h8",
  close: "M6 6l12 12M18 6L6 18",
  addons: "M4 4h7v7H4zM13 13h7v7h-7zM4 13h7v7H4zM16.5 4v7M13 7.5h7",
  back: "M15 5l-7 7 7 7",
  play: "M7 4.5v15l12.5-7.5z",
  pause: "M8 5v14M16 5v14",
  rewind: "M11 6l-7 6 7 6zM20 6l-7 6 7 6z",
  forward: "M13 6l7 6-7 6zM4 6l7 6-7 6z",
  volume: "M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11",
  muted: "M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5",
  audio: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  subtitles: "M3 5h18v14H3zM7 12h4M14 12h3M7 15.5h2M12 15.5h5",
  fullscreen: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
} as const;

export function Icon({ name, size = 24 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

/** Símbolo de Orbit, igual que brand/orbit-symbol-dark.svg. */
export function Logo({ size = 38 }: { size?: number }) {
  return (
    <svg role="img" aria-label="Orbit" viewBox="16 16 68 68" width={size} height={size}>
      <mask id="logo-gap" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
        <rect width="100" height="100" fill="#fff" />
        <circle cx="69" cy="31" r="15" fill="#000" />
      </mask>
      <circle
        cx="50"
        cy="50"
        r="27"
        fill="none"
        stroke="#F4F7FA"
        strokeWidth="9"
        mask="url(#logo-gap)"
      />
      <circle cx="69" cy="31" r="9" fill="#22CCFF" />
    </svg>
  );
}
