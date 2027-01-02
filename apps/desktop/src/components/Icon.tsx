import {
  AudioLines,
  Bell,
  Blocks,
  CalendarDays,
  ChartColumn,
  Captions,
  Cast,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  ExternalLink,
  House,
  Library,
  Link,
  ListPlus,
  Maximize,
  Mic,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Settings,
  SkipForward,
  Smartphone,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

const icons = {
  home: House,
  search: Search,
  library: Library,
  addons: Blocks,
  settings: Settings,
  calendar: CalendarDays,
  follow: Bell,
  tonight: Sparkles,
  year: ChartColumn,
  check: Check,
  done: CircleCheck,
  plus: Plus,
  minus: Minus,
  list: ListPlus,
  link: Link,
  outside: ExternalLink,
  close: X,
  trash: Trash2,
  back: ChevronLeft,
  next: ChevronRight,
  up: ChevronUp,
  down: ChevronDown,
  play: Play,
  pause: Pause,
  skip: SkipForward,
  rewind: RotateCcw,
  forward: RotateCw,
  volume: Volume2,
  muted: VolumeX,
  audio: AudioLines,
  subtitles: Captions,
  fullscreen: Maximize,
  tv: Cast,
  voice: Mic,
  phone: Smartphone,
};

export function Icon({ name, size = 24 }: { name: keyof typeof icons; size?: number }) {
  const Shape = icons[name];
  const solid = name === "play" || name === "pause";
  return <Shape aria-hidden="true" size={size} fill={solid ? "currentColor" : "none"} />;
}

/** Símbolo de Orbit, igual que brand/orbit-symbol-dark.svg. */
export function Logo({ size = 32 }: { size?: number }) {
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
