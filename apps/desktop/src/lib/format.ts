import type { MetaPreview } from "@orbit/addons";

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
