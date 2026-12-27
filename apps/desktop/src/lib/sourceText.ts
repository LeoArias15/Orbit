import { ON_TV } from "./device";
import type { Ranked, StreamInfo, Verdict } from "@orbit/addons";
import { languageWord } from "./format";
import { type Label, t } from "./i18n";

export function qualityName({ height, hdr }: StreamInfo): string | undefined {
  if (height === undefined) return undefined;
  const name = height === 2160 ? "4K" : height === 1440 ? "2K" : `${height}p`;
  return hdr ? `${name} HDR` : name;
}

export function languageText({ info, language }: Ranked<unknown>, preferred: string): string {
  if (language === "audio") return t("Audio en {language}", { language: languageWord(preferred) });
  if (language === "subtitles") return t("Subtítulos en {language}", { language: languageWord(preferred) });
  if (language === "multi") return t("Varios idiomas");
  return info.audio[0]
    ? t("Audio en {language}", { language: languageWord(info.audio[0]) })
    : "";
}

const reasons: Record<Exclude<Verdict, "noLanguage">, Label> = {
  best: "La más nítida que tu pantalla aprovecha",
  almostScreen: "Casi igual en tu pantalla, y pesa menos",
  belowScreen: "Menos nítida de lo que tu pantalla permite",
  beyondScreen: "Tu pantalla no la aprovecharía",
  unknownQuality: "No dice qué calidad tiene",
  recorded: "Grabada en el cine",
  wrongColors: "Dolby Vision: se vería con otros colores",
  tooHeavy: ON_TV ? "Se trabaría en tu tele" : "Se trabaría en tu computadora",
};

export function reasonText({ verdict }: Ranked<unknown>, preferred: string): string {
  return verdict === "noLanguage"
    ? t("No dice que esté en {language}", { language: languageWord(preferred) })
    : t(reasons[verdict]);
}
