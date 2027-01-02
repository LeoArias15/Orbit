import { LANGUAGES } from "@orbit/addons";
import type { Open } from "../App";
import type { Library } from "@orbit/library";
import { Choice } from "../components/Choice";
import { CountryChoice } from "../components/CountryChoice";
import { DataSettings } from "../components/DataSettings";
import { PlatformChooser } from "../components/PlatformRow";
import { Ambient, type Art, Glass } from "../components/Scene";
import { Setting, Switch } from "../components/Setting";
import { Stepper } from "../components/Stepper";
import { TmdbCredit } from "../components/TmdbCredit";
import { UpdateCheck } from "../components/UpdateNotice";
import { platforms, platformsReady } from "../lib/backend";
import { languageName } from "../lib/format";
import { LOCALES, type Locale, getLocale, localeTag, setLocale, t } from "../lib/i18n";
import { useCalm } from "../lib/calm";
import { useNotices } from "../lib/notices";
import { SEEK_STEPS, WAITS, resizeSubtitles, usePlayback, type PlaybackSettings } from "../lib/playback";
import { useAsync } from "../lib/useAsync";
import { readSetting, saveSetting } from "../lib/settings";
import { useEffect, useState } from "react";
import { useCountry } from "../lib/useCountry";
import { useHiddenPlatforms } from "../lib/useHiddenPlatforms";
import type { LibraryStore } from "../lib/useLibrary";
import type { Updates } from "../lib/useUpdates";

/** Valor de «los subtítulos en el idioma del audio». */
const SAME = "same";

export function Settings(props: {
  language: string;
  setLanguage: (language: string) => void;
  updates: Updates;
  art: Art;
  open: Open;
  library: Library;
  change: LibraryStore["change"];
}) {
  const { language, setLanguage, updates, art, open, library, change: changeLibrary } = props;
  const [country, chooseCountry] = useCountry();
  const [playback, change] = usePlayback();
  const [notices, changeNotice] = useNotices();
  const [calm, setCalm] = useCalm();
  const { hidden, setShown } = useHiddenPlatforms();
  const languages = LANGUAGES.map((code) => ({ value: code, name: languageName(code) }));
  // Sin la clave de TMDB no hay plataformas, y el país no cambia nada.
  const countries = useAsync(
    async () => ((await platformsReady()) ? await platforms.countries() : []),
    [],
  );
  const available = useAsync(
    async () => (country && (await platformsReady()) ? platforms.list(country) : []),
    [country],
  );
  return (
    <>
      <Ambient art={art} />
      <h1>{t("Ajustes")}</h1>
      <p className="page-intro">{t("Cómo quieres que se vea y se oiga Orbit.")}</p>
      <h2 className="settings-title">{t("General")}</h2>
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
        {countries.status === "done" && countries.value.length > 0 && country !== undefined && (
          <Setting
            name={t("País")}
            detail={t("Las plataformas y sus catálogos son los de este país.")}
          >
            <CountryChoice countries={countries.value} value={country} onChange={chooseCountry} />
          </Setting>
        )}
        {available.status === "done" && available.value.length > 0 && (
          <Setting
            name={t("Plataformas en Inicio")}
            detail={t("Las que quieres ver en la pantalla de Inicio.")}
          >
            <PlatformChooser
              all={available.value}
              hidden={hidden}
              setShown={setShown}
              className="secondary glass"
            />
          </Setting>
        )}
        <Setting
          name={t("Menos animaciones")}
          detail={t("Orbit se mueve menos y va más ligero.")}
        >
          <Switch label={t("Menos animaciones")} checked={calm} onChange={setCalm} />
        </Setting>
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
      <h2 className="settings-title">{t("Reproductor")}</h2>
      <Glass art={art} className="panel settings">
        <Setting
          name={t("Idioma del audio")}
          detail={t("Orbit prefiere las fuentes con audio o subtítulos en este idioma.")}
        >
          <Choice
            label={t("Idioma del audio")}
            value={language}
            options={languages}
            onChange={setLanguage}
          />
        </Setting>
        <Setting
          name={t("Siguiente capítulo automático")}
          detail={t("Al terminar un capítulo, el que sigue empieza solo.")}
        >
          <Switch
            label={t("Siguiente capítulo automático")}
            checked={playback.autoNext}
            onChange={(autoNext) => change({ autoNext })}
          />
        </Setting>
        {playback.autoNext && (
          <Setting name={t("Espera antes del siguiente")} detail={t("Para alcanzar a cancelarlo.")}>
            <SecondsChoice
              label={t("Espera antes del siguiente")}
              value={playback.nextSeconds}
              options={WAITS}
              onChange={(nextSeconds) => change({ nextSeconds })}
            />
          </Setting>
        )}
        <Setting
          name={t("Saltos al adelantar y atrasar")}
          detail={t("Lo que avanzan las flechas y los botones del reproductor.")}
        >
          <SecondsChoice
            label={t("Saltos al adelantar y atrasar")}
            value={playback.seekStep}
            options={SEEK_STEPS}
            onChange={(seekStep) => change({ seekStep })}
          />
        </Setting>
        <Setting
          name={t("Usar la tarjeta gráfica")}
          detail={t("Gasta menos batería. Apágalo si algún video se ve mal.")}
        >
          <Switch
            label={t("Usar la tarjeta gráfica")}
            checked={playback.hardware}
            onChange={(hardware) => change({ hardware })}
          />
        </Setting>
      </Glass>
      <h2 className="settings-title">{t("Subtítulos")}</h2>
      <Glass art={art} className="panel settings">
        <Setting
          name={t("Idioma de los subtítulos")}
          detail={t("Los que Orbit pone cuando el audio está en otro idioma.")}
        >
          <Choice
            label={t("Idioma de los subtítulos")}
            value={playback.subtitleLanguage ?? SAME}
            options={[{ value: SAME, name: t("Igual que el audio") }, ...languages]}
            onChange={(value) => change({ subtitleLanguage: value === SAME ? null : value })}
          />
        </Setting>
        <SubtitlePreview {...playback} />
        <Setting name={t("Tamaño")} detail={t("También se cambia mientras ves un video.")}>
          <Stepper
            name=""
            value={playback.subtitleSize.toLocaleString(localeTag(), { style: "percent" })}
            less={t("Letra más pequeña")}
            more={t("Letra más grande")}
            step={(way) => change({ subtitleSize: resizeSubtitles(playback.subtitleSize, way) })}
          />
        </Setting>
        <Setting name={t("Color")} detail={t("El de la letra.")}>
          <Choice
            label={t("Color")}
            value={playback.subtitleColor}
            options={[
              { value: "#FFFFFF", name: t("Blanco") },
              { value: "#FFE45C", name: t("Amarillo") },
              { value: "#7FE7F0", name: t("Celeste") },
              { value: "#9BE88A", name: t("Verde") },
            ]}
            onChange={(subtitleColor) => change({ subtitleColor })}
          />
        </Setting>
        <Setting name={t("Contorno")} detail={t("El borde oscuro de cada letra.")}>
          <Choice
            label={t("Contorno")}
            value={String(playback.subtitleOutline)}
            options={[
              { value: "0", name: t("Sin contorno") },
              { value: "1.5", name: t("Delgado") },
              { value: "3", name: t("Normal") },
              { value: "4.5", name: t("Grueso") },
            ]}
            onChange={(value) => change({ subtitleOutline: Number(value) })}
          />
        </Setting>
        <Setting name={t("Fondo")} detail={t("Una caja oscura detrás del texto.")}>
          <Choice
            label={t("Fondo")}
            value={String(playback.subtitleBackground)}
            options={[
              { value: "0", name: t("Sin fondo") },
              { value: "0.5", name: t("Translúcido") },
              { value: "0.9", name: t("Oscuro") },
            ]}
            onChange={(value) => change({ subtitleBackground: Number(value) })}
          />
        </Setting>
      </Glass>
      <h2 className="settings-title">{t("Avisos")}</h2>
      <Glass art={art} className="panel settings">
        <Setting
          name={t("Capítulos nuevos")}
          detail={t("Cuando sale un episodio de una serie que sigues.")}
        >
          <Switch
            label={t("Capítulos nuevos")}
            checked={notices.notifyEpisodes}
            onChange={(on) => changeNotice("notifyEpisodes", on)}
          />
        </Setting>
        <Setting
          name={t("Versiones nuevas de Orbit")}
          detail={t("El aviso se abre solo. Apagado, queda el botón en la barra.")}
        >
          <Switch
            label={t("Versiones nuevas de Orbit")}
            checked={notices.notifyUpdates}
            onChange={(on) => changeNotice("notifyUpdates", on)}
          />
        </Setting>
      </Glass>
      <h2 className="settings-title">{t("Sincronización")}</h2>
      <Glass art={art} className="panel settings">
        <SyncSettings />
      </Glass>
      <h2 className="settings-title">{t("Tus datos")}</h2>
      <Glass art={art} className="panel settings">
        <DataSettings library={library} change={changeLibrary} />
      </Glass>
      <h2 className="settings-title">{t("Atajos del reproductor")}</h2>
      <Glass art={art} className="panel settings shortcuts">
        <Shortcut keys={[t("Espacio"), "K"]} does={t("Pausar y seguir")} />
        <Shortcut keys={["←", "→"]} does={t("Atrasar y adelantar")} />
        <Shortcut keys={["↑", "↓"]} does={t("Subir y bajar el volumen")} />
        <Shortcut keys={["M"]} does={t("Silenciar")} />
        <Shortcut keys={["F"]} does={t("Pantalla completa")} />
        <Shortcut keys={["Esc"]} does={t("Salir")} />
      </Glass>
      <h2 className="settings-title">{t("Acerca de")}</h2>
      <Glass art={art} className="panel settings">
        <Setting
          name="Orbit"
          detail={t("Software libre, con licencia GPL-3.0 o posterior.")}
        />
        <UpdateCheck updates={updates} />
        {countries.status === "done" && countries.value.length > 0 && <TmdbCredit />}
      </Glass>
      <p className="hint muted">
        {t(
          "Lo que escriben los Add-ons, como sus catálogos y descripciones, sale en el idioma que use cada uno.",
        )}
      </p>
    </>
  );
}

function SecondsChoice(props: {
  label: string;
  value: number;
  options: number[];
  onChange: (value: number) => void;
}) {
  return (
    <Choice
      label={props.label}
      value={String(props.value)}
      options={props.options.map((seconds) => ({
        value: String(seconds),
        name: t("{seconds} segundos", { seconds }),
      }))}
      onChange={(value) => props.onChange(Number(value))}
    />
  );
}

/** Una muestra parecida a como los dibuja el reproductor. */
function SubtitlePreview(props: PlaybackSettings) {
  const { subtitleColor, subtitleSize, subtitleOutline, subtitleBackground } = props;
  return (
    <div className="subtitle-preview">
      <span
        style={{
          color: subtitleColor,
          fontSize: `${20 * subtitleSize}px`,
          WebkitTextStroke: `${subtitleOutline}px #000`,
          background: `rgb(0 0 0 / ${subtitleBackground})`,
        }}
      >
        {t("Así se verán los subtítulos.")}
      </span>
    </div>
  );
}

function Shortcut({ keys, does }: { keys: string[]; does: string }) {
  return (
    <p className="setting">
      <span>{does}</span>
      <span>
        {keys.map((key) => (
          <kbd key={key}>{key}</kbd>
        ))}
      </span>
    </p>
  );
}

/** Dirección y token del servidor Orbit Web con el que se sincroniza. */
function SyncSettings() {
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  useEffect(() => {
    readSetting<string>("syncUrl").then((v) => setUrl(v ?? "http://127.0.0.1:8787")).catch(() => {});
    readSetting<string>("syncToken").then((v) => setToken(v ?? "")).catch(() => {});
  }, []);
  return (
    <>
      <Setting
        name={t("Servidor Orbit Web")}
        detail={t("Add-ons, biblioteca, vistos y ajustes se sincronizan solos con la web.")}
      >
        <input
          aria-label={t("Servidor Orbit Web")}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          onBlur={() => saveSetting("syncUrl", url.trim()).catch(console.error)}
          placeholder="http://127.0.0.1:8787"
          autoComplete="off"
          spellCheck={false}
        />
      </Setting>
      <Setting
        name={t("Token de sincronización")}
        detail={t("El que muestra Orbit Web al arrancar, en data/token.txt.")}
      >
        <input
          aria-label={t("Token de sincronización")}
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          onBlur={() => saveSetting("syncToken", token.trim()).catch(console.error)}
          autoComplete="off"
          spellCheck={false}
        />
      </Setting>
    </>
  );
}
