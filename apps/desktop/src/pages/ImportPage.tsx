import { type LetterboxdFilm, addFilms } from "@orbit/library";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { BackButton } from "../components/BackButton";
import { Ambient, type Art, Glass } from "../components/Scene";
import { openLink } from "../lib/backend";
import { errorText } from "../lib/errorText";
import { plural, t } from "../lib/i18n";
import { EXPORT_PAGE, findFilms, readExport } from "../lib/letterboxd";
import type { LibraryStore } from "../lib/useLibrary";

type Step =
  | { step: "choose"; error?: string }
  | { step: "working"; done: number; total: number }
  | { step: "done"; added: number; missing: LetterboxdFilm[] };

/** Trae de Letterboxd lo visto, lo calificado y lo que está por ver. */
export function ImportPage(props: {
  change: LibraryStore["change"];
  art: Art;
  back: () => void;
  goToLibrary: () => void;
}) {
  const { change, art, back, goToLibrary } = props;
  const [state, setState] = useState<Step>({ step: "choose" });
  const open = useRef(true);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const start = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Elegir otra vez el mismo archivo también cuenta.
    event.target.value = "";
    if (!file) return;
    try {
      const films = await readExport(file);
      const total = films.length;
      setState({ step: "working", done: 0, total });
      const { found, missing } = await findFilms(films, (done) => {
        if (open.current) setState({ step: "working", done, total });
        return open.current;
      });
      if (!open.current) return;
      change((library) => addFilms(library, found));
      setState({ step: "done", added: found.length, missing });
    } catch (reason) {
      if (open.current) setState({ step: "choose", error: errorText(reason) });
    }
  };

  return (
    <>
      <Ambient art={art} />
      <BackButton onClick={back} />
      <h1>{t("Importar de Letterboxd")}</h1>
      <p className="page-intro">
        {t("Trae tus películas vistas, tus calificaciones y tu lista por ver.")}
      </p>
      <Glass art={art} className="panel import">
        {state.step === "choose" && (
          <>
            <ol>
              <li>
                {t("En Letterboxd, entra en Settings, Data, y pulsa «Export your data».")}{" "}
                <button
                  type="button"
                  className="link"
                  onClick={() => void openLink(EXPORT_PAGE).catch(console.error)}
                >
                  {t("Abrir esa página")}
                </button>
              </li>
              <li>{t("Elige aquí el archivo .zip que se descargó. No hace falta abrirlo.")}</li>
            </ol>
            {state.error && (
              <p className="error" role="alert">
                {state.error}
              </p>
            )}
            <input ref={picker} type="file" accept=".zip,application/zip" hidden onChange={start} />
            <button type="button" className="primary" onClick={() => picker.current?.click()}>
              {t("Elegir archivo")}
            </button>
            <p className="muted small">
              {t(
                "Lo que ya tienes en Orbit no cambia. A TMDB solo se le pregunta el nombre y el año de cada película.",
              )}
            </p>
          </>
        )}
        {state.step === "working" && (
          <>
            <p role="status">
              {t("Buscando tus películas: {done} de {total}", {
                done: state.done,
                total: state.total,
              })}
            </p>
            <progress value={state.done} max={state.total} />
            <p className="muted small">{t("Si sales de esta pantalla, no se importa nada.")}</p>
          </>
        )}
        {state.step === "done" && (
          <>
            <h2>
              {plural(
                state.added,
                "{count} película está en tu biblioteca",
                "{count} películas están en tu biblioteca",
              )}
            </h2>
            {state.missing.length > 0 && (
              <details>
                <summary>
                  {plural(
                    state.missing.length,
                    "{count} no se encontró",
                    "{count} no se encontraron",
                  )}
                </summary>
                <ul className="muted small">
                  {state.missing.map(({ name, year }) => (
                    <li key={`${name} ${year}`}>{[name, year].filter(Boolean).join(" · ")}</li>
                  ))}
                </ul>
              </details>
            )}
            <button type="button" className="primary" onClick={goToLibrary}>
              {t("Ver mi biblioteca")}
            </button>
          </>
        )}
      </Glass>
    </>
  );
}
