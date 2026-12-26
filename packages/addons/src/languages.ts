/** Códigos de tres letras y propios de los subtítulos que el estándar no traduce. */
const aliases: Record<string, string> = {
  fre: "fr",
  ger: "de",
  dut: "nl",
  chi: "zh",
  cze: "cs",
  gre: "el",
  rum: "ro",
  per: "fa",
  esp: "es",
  lat: "es",
  spl: "es",
  spn: "es",
  pob: "pt",
  pb: "pt",
};

/** Idioma sin región: «spa», «es-MX» y «esp» son «es». */
export function baseLanguage(code: string): string {
  const [first = ""] = code.trim().toLowerCase().split(/[-_]/);
  const alias = aliases[first];
  if (alias) return alias;
  // El formato permite poner aquí un nombre en vez de un código.
  if (first.length > 3) return mentionedLanguages(first)[0] ?? first;
  try {
    return Intl.getCanonicalLocales(first)[0] ?? first;
  } catch {
    return first;
  }
}

/*
 * Cómo nombran cada idioma las fuentes. Solo están los que se pueden elegir en
 * Orbit. Las palabras que también lo son en otro idioma, como «por», no están.
 */
const names: Record<string, string> = {
  es: "spanish|español|espanol|castellano|latino|lat|esp|spa|🇪🇸|🇲🇽",
  en: "english|inglés|ingles|eng|🇬🇧|🇺🇸",
  pt: "portuguese|português|portugues|portugués|dublado|pt-br|ptbr|🇧🇷|🇵🇹",
  fr: "french|truefrench|français|francais|francés|vff|🇫🇷",
  de: "german|deutsch|alemán|🇩🇪",
  it: "italian|italiano|ita|🇮🇹",
  ja: "japanese|japonés|jpn|jap|🇯🇵",
};

const patterns = Object.entries(names).map(
  ([language, words]) =>
    [language, new RegExp(`(?<![\\p{L}\\d])(?:${words})(?![\\p{L}\\d])`, "iu")] as const,
);

export const LANGUAGES = Object.keys(names);

export function mentionedLanguages(text: string): string[] {
  return patterns.flatMap(([language, pattern]) => (pattern.test(text) ? [language] : []));
}

const threeLetters: Record<string, string[]> = {
  es: ["spa"],
  en: ["eng"],
  pt: ["por"],
  fr: ["fra", "fre"],
  de: ["deu", "ger"],
  it: ["ita"],
  ja: ["jpn"],
};

/** Los códigos con los que un video puede marcar sus pistas en este idioma. */
export function trackLanguages(language: string): string[] {
  return [language, ...(threeLetters[language] ?? [])];
}
