import type { Ranked, StreamInfo, Verdict } from "@orbit/addons";
import { languageName } from "./format";

const inLanguage = (code: string) => `en ${languageName(code).toLowerCase()}`;

export function qualityName({ height, hdr }: StreamInfo): string | undefined {
  if (height === undefined) return undefined;
  const name = height === 2160 ? "4K" : height === 1440 ? "2K" : `${height}p`;
  return hdr ? `${name} HDR` : name;
}

export function languageText({ info, language }: Ranked<unknown>, preferred: string): string {
  if (language === "audio") return `Audio ${inLanguage(preferred)}`;
  if (language === "subtitles") return `Subtítulos ${inLanguage(preferred)}`;
  if (language === "multi") return "Varios idiomas";
  return info.audio[0] ? `Audio ${inLanguage(info.audio[0])}` : "";
}

const reasons: Record<Exclude<Verdict, "noLanguage">, string> = {
  best: "La más nítida que tu pantalla aprovecha",
  almostScreen: "Casi igual en tu pantalla, y pesa menos",
  belowScreen: "Menos nítida de lo que tu pantalla permite",
  beyondScreen: "Tu pantalla no la aprovecharía",
  unknownQuality: "No dice qué calidad tiene",
  recorded: "Grabada en el cine",
  wrongColors: "Dolby Vision: se vería con otros colores",
  tooHeavy: "Se trabaría en tu computadora",
};

export function reasonText({ verdict }: Ranked<unknown>, preferred: string): string {
  return verdict === "noLanguage" ? `No dice que esté ${inLanguage(preferred)}` : reasons[verdict];
}
