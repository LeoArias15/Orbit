import { genreNames } from "@orbit/library";
import { type MetaPreview, type Video, baseLanguage } from "@orbit/addons";

const languages = new Intl.DisplayNames("es", { type: "language" });
const types: Record<string, string> = {
  movie: "Películas",
  series: "Series",
  channel: "Canales",
  tv: "TV en vivo",
};

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function typeName(type: string): string {
  return types[type] ?? capitalize(type);
}

const countries = new Intl.DisplayNames("es", { type: "region" });
export const countryName = (code: string) => countries.of(code) ?? code;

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
    genreNames(meta.genres).slice(0, 3).join(", "),
    meta.runtime,
  ]
    .filter(Boolean)
    .join(" · ");
}

export const episodeNumber = ({ season, episode }: Pick<Video, "season" | "episode">) =>
  season !== undefined && episode !== undefined ? `T${season} E${episode}` : undefined;

export function episodeName(video: Video): string {
  return [episodeNumber(video), video.title].filter(Boolean).join(" · ") || "Video";
}

/** Lo que falta por ver, en minutos. */
export function remaining({ position, duration }: { position: number; duration: number }): string {
  const minutes = Math.max(1, Math.round((duration - position) / 60));
  return minutes === 1 ? "Queda 1 min" : `Quedan ${minutes} min`;
}

const weekday = new Intl.DateTimeFormat("es", { weekday: "long" });
const shortDate = new Intl.DateTimeFormat("es", { day: "numeric", month: "long" });
const fullDate = new Intl.DateTimeFormat("es", { day: "numeric", month: "long", year: "numeric" });

const midnight = (day: Date) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
const daysBetween = (from: Date, to: Date) =>
  Math.round((midnight(to) - midnight(from)) / 86_400_000);

/** «Hoy», «Mañana», «El miércoles» o la fecha, para algo que viene. */
export function upcomingName(date: Date, now: Date): string {
  const days = daysBetween(now, date);
  if (days <= 0) return "Hoy";
  if (days === 1) return "Mañana";
  return days < 7 ? `El ${weekday.format(date)}` : shortDate.format(date);
}

/** «45 min» o «12 h 30 min». */
export function watchTime(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return [hours > 0 && `${hours} h`, (minutes % 60 > 0 || hours === 0) && `${minutes % 60} min`]
    .filter(Boolean)
    .join(" ");
}

/** «Hoy», «Ayer», «El miércoles» o la fecha completa. */
export function dayName(date: Date, now: Date): string {
  const days = daysBetween(date, now);
  if (days <= 0) return "Hoy";
  if (days === 1) return "Ayer";
  return days < 7 ? `El ${weekday.format(date)}` : fullDate.format(date);
}

export function fileSize(bytes: number): string {
  const [value, unit] = bytes >= 2 ** 30 ? [bytes / 2 ** 30, "GB"] : [bytes / 2 ** 20, "MB"];
  return `${value.toLocaleString("es-MX", { maximumFractionDigits: value < 10 ? 1 : 0 })} ${unit}`;
}
