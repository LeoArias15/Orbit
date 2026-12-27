import {
  type Library,
  clearHistory,
  parseLibrary,
  viewedEntries,
} from "@orbit/library";
import { type ChangeEvent, useRef, useState } from "react";
import { libraryFile } from "../lib/backend";
import { ON_TV } from "../lib/device";
import { errorText } from "../lib/errorText";
import { plural, t } from "../lib/i18n";
import type { LibraryStore } from "../lib/useLibrary";
import { Setting } from "./Setting";

/** Lo que se hace al confirmar algo que no se puede deshacer. */
type Asking = { what: "restore"; library: Library } | { what: "clear" };

/** Copiar, restaurar y borrar lo que Orbit guarda de la persona. */
export function DataSettings({
  library,
  change,
}: { library: Library } & Pick<LibraryStore, "change">) {
  const picker = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState<Asking>();
  const [message, setMessage] = useState<string>();

  const stamp = () => {
    const now = new Date();
    const two = (value: number) => String(value).padStart(2, "0");
    const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
    return `${day}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  };
  const backup = () => libraryFile.backup(JSON.stringify(library), stamp());

  const save = async () => {
    setAsking(undefined);
    try {
      setMessage(t("Copia guardada en {path}", { path: await backup() }));
    } catch (reason) {
      setMessage(errorText(reason));
    }
  };

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setMessage(undefined);
    try {
      setAsking({ what: "restore", library: parseLibrary(await file.text()) });
    } catch (reason) {
      console.error(reason);
      setMessage(t("Ese archivo no es una copia de tu biblioteca de Orbit."));
    }
  };

  const confirm = async () => {
    if (!asking) return;
    setAsking(undefined);
    if (asking.what === "clear") {
      change(clearHistory);
      setMessage(t("Historial borrado."));
      return;
    }
    try {
      // Antes de sustituir, se guarda lo que había.
      const path = await backup();
      change(() => asking.library);
      setMessage(
        t("Biblioteca restaurada. La que tenías quedó en {path}", { path }),
      );
    } catch (reason) {
      setMessage(errorText(reason));
    }
  };

  const titles = (it: Library) =>
    plural(Object.keys(it.entries).length, "{count} título", "{count} títulos");

  return (
    <>
      {/* La tele no trae con qué abrir ni guardar archivos. */}
      {!ON_TV && (
        <>
          <Setting
            name={t("Copia de tu biblioteca")}
            detail={t(
              "Guarda en Descargas lo que sigues, lo visto, tus calificaciones y tus listas.",
            )}
          >
            <button
              type="button"
              className="secondary glass"
              onClick={() => void save()}
            >
              {t("Guardar copia")}
            </button>
          </Setting>
          <Setting
            name={t("Restaurar una copia")}
            detail={t("Cambia tu biblioteca por la de la copia.")}
          >
            <input
              ref={picker}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={pick}
            />
            <button
              type="button"
              className="secondary glass"
              onClick={() => picker.current?.click()}
            >
              {t("Elegir archivo")}
            </button>
          </Setting>
        </>
      )}
      <Setting
        name={t("Borrar el historial")}
        detail={t(
          "Olvida lo que has visto. Lo guardado, las calificaciones y las listas se quedan.",
        )}
      >
        <button
          type="button"
          className="secondary glass"
          disabled={viewedEntries(library).length === 0}
          onClick={() => {
            setMessage(undefined);
            setAsking({ what: "clear" });
          }}
        >
          {t("Borrar")}
        </button>
      </Setting>
      {asking && (
        <div className="setting-confirm" role="alertdialog">
          <p>
            {asking.what === "clear"
              ? t("¿Borrar todo el historial? No se puede deshacer.")
              : t(
                  "¿Restaurar esta copia, con {titles}? Sustituye a tu biblioteca actual.",
                  {
                    titles: titles(asking.library),
                  },
                )}
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => void confirm()}
          >
            {asking.what === "clear" ? t("Sí, borrar") : t("Sí, restaurar")}
          </button>
          <button
            type="button"
            className="secondary plain"
            onClick={() => setAsking(undefined)}
          >
            {t("Cancelar")}
          </button>
        </div>
      )}
      {message && (
        <p className="setting-message small" role="status">
          {message}
        </p>
      )}
    </>
  );
}
