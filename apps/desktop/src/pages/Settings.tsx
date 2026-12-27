import { LANGUAGES } from "@orbit/addons";
import type { ReactNode } from "react";
import type { Open } from "../App";
import { Choice } from "../components/Choice";
import { CountryChoice } from "../components/CountryChoice";
import { Ambient, type Art, Glass } from "../components/Scene";
import { UpdateCheck } from "../components/UpdateNotice";
import { platforms, platformsReady } from "../lib/backend";
import { languageName } from "../lib/format";
import { LOCALES, type Locale, getLocale, setLocale, t } from "../lib/i18n";
import { useAsync } from "../lib/useAsync";
import { useCountry } from "../lib/useCountry";
import type { Updates } from "../lib/useUpdates";

export function Settings(props: {
  language: string;
  setLanguage: (language: string) => void;
  updates: Updates;
  art: Art;
  open: Open;
}) {
  const { language, setLanguage, updates, art, open } = props;
  const [country, chooseCountry] = useCountry();
  // Sin la clave de TMDB no hay plataformas, y el país no cambia nada.
  const countries = useAsync(
    async () => ((await platformsReady()) ? await platforms.countries() : []),
    [],
  );
  return (
    <>
      <Ambient art={art} />
      <h1>{t("Ajustes")}</h1>
      <p className="page-intro">{t("Cómo quieres que se vea y se oiga Orbit.")}</p>
      <Glass art={art} className="panel settings">
        <Setting
          name={t("Idioma de Orbit")}
          detail={t("Los botones, los menús y, cuando existen, los títulos y las descripciones.")}
        >
          <Choice
            label={t("Idioma de Orbit")}
            value={getLocale()}
            options={LOCALES}
            onChange={(value) => setLocale(value as Locale)}
          />
        </Setting>
        <Setting
          name={t("Idioma para ver")}
          detail={t("Orbit prefiere las fuentes con audio o subtítulos en este idioma.")}
        >
          <Choice
            label={t("Idioma para ver")}
            value={language}
            options={LANGUAGES.map((code) => ({ value: code, name: languageName(code) }))}
            onChange={setLanguage}
          />
        </Setting>
        {countries.status === "done" && countries.value.length > 0 && country !== undefined && (
          <Setting
            name={t("País")}
            detail={t("Las plataformas y sus catálogos son los de este país.")}
          >
            <CountryChoice countries={countries.value} value={country} onChange={chooseCountry} />
          </Setting>
        )}
        {/* Las películas se identifican con TMDB. */}
        {countries.status === "done" && countries.value.length > 0 && (
          <Setting
            name="Letterboxd"
            detail={t("Trae tus películas vistas, tus calificaciones y tu lista por ver.")}
          >
            <button
              type="button"
              className="secondary glass"
              onClick={() => open({ page: "import" })}
            >
              {t("Importar")}
            </button>
          </Setting>
        )}
      </Glass>
      <p className="hint muted">
        {t(
          "Lo que escriben los Add-ons, como sus catálogos y descripciones, sale en el idioma que use cada uno.",
        )}
      </p>
      <UpdateCheck updates={updates} />
    </>
  );
}

function Setting(props: { name: string; detail: string; children: ReactNode }) {
  return (
    <div className="setting">
      <div>
        <h2>{props.name}</h2>
        <p className="muted small">{props.detail}</p>
      </div>
      {props.children}
    </div>
  );
}
