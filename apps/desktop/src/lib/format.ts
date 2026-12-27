import { genreNames, genresOf } from "@orbit/library";
import { type MetaPreview, type Video, baseLanguage } from "@orbit/addons";
import { type Label, localeTag, t } from "./i18n";

const types: Record<string, Label> = {
  movie: "Películas",
  series: "Series",
  channel: "Canales",
  tv: "TV en vivo",
};

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function typeName(type: string): string {
  const name = types[type];
  return name ? t(name) : capitalize(type);
}

export const countryName = (code: string) =>
  new Intl.DisplayNames(localeTag(), { type: "region" }).of(code) ?? code;

/** El género en el idioma de la interfaz, si es de los conocidos. */
export function genreName(name: string): string {
  const [genre] = genresOf({ genres: [name] });
  return genre ? t(genre) : name;
}

export const languageName = (code: string) => capitalize(languageWord(code));

/** Como se escribe dentro de una frase: «español», pero «Spanish». */
export function languageWord(code: string): string {
  if (!code) return t("Idioma desconocido");
  try {
    return new Intl.DisplayNames(localeTag(), { type: "language" }).of(code) ?? code;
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
    genreNames(meta.genres).slice(0, 3).map(genreName).join(", "),
    meta.runtime,
  ]
    .filter(Boolean)
    .join(" · ");
}

export const episodeNumber = ({ season, episode }: Pick<Video, "season" | "episode">) =>
  season !== undefined && episode !== undefined
    ? t("T{season} E{episode}", { season, episode })
    : undefined;

/** El episodio que guarda la biblioteca, escrito quizá con Orbit en otro idioma. */
export const savedEpisode = (episode: string | undefined) =>
  episode?.replace(/^[TS](\d+) E(\d+)/, (_, season: string, number: string) =>
    t("T{season} E{episode}", { season, episode: number }),
  );

export function episodeName(video: Video): string {
  return [episodeNumber(video), video.title].filter(Boolean).join(" · ") || t("Video");
}

/** Lo que falta por ver, en minutos. */
export function remaining({ position, duration }: { position: number; duration: number }): string {
  const minutes = Math.max(1, Math.round((duration - position) / 60));
  return minutes === 1 ? t("Queda 1 min") : t("Quedan {minutes} min", { minutes });
}

export const formatDate = (date: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(localeTag(), options).format(date);

const weekday = (date: Date) =>
  capitalize(t("El {day}", { day: formatDate(date, { weekday: "long" }) }));

const midnight = (day: Date) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
const daysBetween = (from: Date, to: Date) =>
  Math.round((midnight(to) - midnight(from)) / 86_400_000);

/** «Hoy», «Mañana», «El miércoles» o la fecha, para algo que viene. */
export function upcomingName(date: Date, now: Date): string {
  const days = daysBetween(now, date);
  if (days <= 0) return t("Hoy");
  if (days === 1) return t("Mañana");
  return days < 7 ? weekday(date) : formatDate(date, { day: "numeric", month: "long" });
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
  if (days <= 0) return t("Hoy");
  if (days === 1) return t("Ayer");
  return days < 7
    ? weekday(date)
    : formatDate(date, { day: "numeric", month: "long", year: "numeric" });
}

export function fileSize(bytes: number): string {
  const [value, unit] = bytes >= 2 ** 30 ? [bytes / 2 ** 30, "GB"] : [bytes / 2 ** 20, "MB"];
  return `${value.toLocaleString(localeTag(), { maximumFractionDigits: value < 10 ? 1 : 0 })} ${unit}`;
}
