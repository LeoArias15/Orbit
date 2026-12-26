import { type MetaPreview, type Video, baseLanguage } from "@orbit/addons";

const languages = new Intl.DisplayNames("es", { type: "language" });
const types: Record<string, string> = {
  movie: "Películas",
  series: "Series",
  channel: "Canales",
  tv: "TV en vivo",
};

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function typeName(type: string): string {
  return types[type] ?? capitalize(type);
}

export function languageName(code: string): string {
  if (!code) return "Idioma desconocido";
  try {
    return capitalize(languages.of(code) ?? code);
  } catch {
    // El formato permite poner aquí un nombre en vez de un código.
    return code;
  }
}

export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const pad = (value: number) => String(value).padStart(2, "0");
  const minutes = Math.floor(total / 60);
  return `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(total % 60)}`;
}

export function summary(meta: MetaPreview): string {
  return [
    meta.releaseInfo,
    meta.director?.slice(0, 2).join(", "),
    meta.genres?.slice(0, 3).join(", "),
    meta.runtime,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function episodeName({ season, episode, title }: Video): string {
  const number =
    season !== undefined && episode !== undefined ? `T${season} E${episode}` : undefined;
  return [number, title].filter(Boolean).join(" · ") || "Video";
}

/** Lo que falta por ver, en minutos. */
export function remaining({ position, duration }: { position: number; duration: number }): string {
  const minutes = Math.max(1, Math.round((duration - position) / 60));
  return minutes === 1 ? "Queda 1 min" : `Quedan ${minutes} min`;
}

const weekday = new Intl.DateTimeFormat("es", { weekday: "long" });
const fullDate = new Intl.DateTimeFormat("es", { day: "numeric", month: "long", year: "numeric" });

/** «Hoy», «Ayer», «El miércoles» o la fecha completa. */
export function dayName(date: Date, now: Date): string {
  const midnight = (day: Date) =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000);
  if (days <= 0) return "Hoy";
  if (days === 1) return "Ayer";
  return days < 7 ? `El ${weekday.format(date)}` : fullDate.format(date);
}

export function fileSize(bytes: number): string {
  const [value, unit] = bytes >= 2 ** 30 ? [bytes / 2 ** 30, "GB"] : [bytes / 2 ** 20, "MB"];
  return `${value.toLocaleString("es-MX", { maximumFractionDigits: value < 10 ? 1 : 0 })} ${unit}`;
}
