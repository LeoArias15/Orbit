import { Fragment, type ReactNode, createElement, useSyncExternalStore } from "react";
import type { Languages } from "@orbit/platforms";
import { readSetting, saveSetting } from "../settings";
import { type Message, en } from "./en";
import { pt } from "./pt";

interface LocaleInfo {
  name: string;
  /** Con región. Los que siguen al primero solo se usan si a TMDB le falta algo en ese. */
  tags: Languages;
  messages: Record<Message, string> | undefined;
}

/*
 * Los textos se escriben en español en el código, y cada idioma los traduce en su
 * archivo. Para añadir uno: su archivo, con todos los textos de `Message`, y su
 * línea aquí. Si falta alguno, no compila.
 */
const locales = {
  es: { name: "Español", tags: ["es-MX", "es-ES"], messages: undefined },
  en: { name: "English", tags: ["en-US"], messages: en },
  pt: { name: "Português", tags: ["pt-BR", "pt-PT"], messages: pt },
} satisfies Record<string, LocaleInfo>;

export type Locale = keyof typeof locales;

/** Cada idioma con el nombre que le dan quienes lo hablan. */
export const LOCALES = Object.entries(locales).map(([value, { name }]) => ({
  value: value as Locale,
  name,
}));

const KEY = "locale";
const isLocale = (value: string | undefined): value is Locale =>
  value !== undefined && Object.hasOwn(locales, value);

let current: Locale = "es";
const listeners = new Set<() => void>();

function use(locale: Locale) {
  current = locale;
  document.documentElement.lang = localeTag();
  for (const listener of listeners) listener();
}

/** Va antes de mostrar nada, para que Orbit no cambie de idioma a la vista. */
export async function loadLocale(): Promise<void> {
  try {
    const saved = await readSetting<string>(KEY);
    if (isLocale(saved)) use(saved);
  } catch (error) {
    console.error(error);
  }
}

export function setLocale(locale: Locale) {
  use(locale);
  saveSetting(KEY, locale).catch(console.error);
}

export const getLocale = () => current;

const info = (): LocaleInfo => locales[current];

/** Con región, para las fechas y los números. */
export const localeTag = (): string => info().tags[0];

export const tmdbLanguages = (): Languages => info().tags;

/** Idioma de la interfaz. Quien lo usa se vuelve a mostrar cuando cambia. */
export function useLocale(): Locale {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, getLocale);
}

/** Los `{huecos}` de un texto. */
type Slots<M extends string> = M extends `${string}{${infer Slot}}${infer Rest}`
  ? Slot | Slots<Rest>
  : never;
/** Los textos sin huecos: caben en una tabla y se traducen al mostrarlos. */
export type Label = {
  [M in Message]: [Slots<M>] extends [never] ? M : never;
}[Message];

type Values<M extends string, V> = [Slots<M>] extends [never] ? [] : [values: Record<Slots<M>, V>];

const translated = (message: Message): string => info().messages?.[message] ?? message;

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (slot, name: string) => String(values[name] ?? slot));

export function t<M extends Message>(message: M, ...[values]: Values<M, string | number>): string {
  return fill(translated(message), values ?? {});
}

/** El primer texto si es uno, el segundo si no. Los dos reciben `{count}`. */
export function plural(count: number, one: Message, many: Message): string {
  const number = count.toLocaleString(localeTag());
  return fill(translated(count === 1 ? one : many), { count: number });
}

/** Como `t`, con `**negritas**` y con elementos en los huecos. */
export function rich<M extends Message>(message: M, ...[values]: Values<M, ReactNode>): ReactNode {
  const slots = (values ?? {}) as Record<string, ReactNode>;
  const parts = translated(message)
    .split(/(\{\w+\}|\*\*.+?\*\*)/)
    .map((part) => {
      if (part.startsWith("**")) return createElement("strong", null, part.slice(2, -2));
      return part.startsWith("{") ? slots[part.slice(1, -1)] : part;
    });
  return createElement(Fragment, null, ...parts);
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Los textos con huecos, como patrones que los reconocen ya rellenos. */
const patterns = (Object.keys(en) as Message[])
  .filter((message) => message.includes("{") && !message.startsWith("{"))
  .map((message) => {
    const names = [...message.matchAll(/\{(\w+)\}/g)].map(([, name]) => name!);
    const pieces = message.split(/\{\w+\}/).map(escaped);
    return { message, names, pattern: new RegExp(`^${pieces.join("(.+?)")}$`) };
  });

/**
 * Traduce un error que llega ya escrito en español, desde Rust o desde los paquetes.
 * Uno que no se conoce se queda como está.
 */
export function translateError(text: string): string {
  if (current === "es") return text;
  if (Object.hasOwn(en, text)) return translated(text as Message);
  for (const { message, names, pattern } of patterns) {
    const found = pattern.exec(text);
    if (!found) continue;
    const values = Object.fromEntries(names.map((name, index) => [name, found[index + 1]!]));
    return fill(translated(message), values);
  }
  return text;
}
