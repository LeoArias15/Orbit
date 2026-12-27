import { type Library, emptyLibrary, parseLibrary } from "@orbit/library";
import { useCallback, useEffect, useRef, useState } from "react";
import { libraryFile } from "./backend";
import { errorText } from "./errorText";
import { t } from "./i18n";

export interface LibraryStore {
  /** `undefined` mientras se lee del disco. */
  library: Library | undefined;
  error: string | undefined;
  change: (change: (library: Library) => Library) => void;
}

export function useLibrary(): LibraryStore {
  const [library, setLibrary] = useState<Library>();
  const [error, setError] = useState<string>();
  const current = useRef<Library>(emptyLibrary);
  /** Si no se pudo leer, no se escribe: borraría lo que hay en el disco. */
  const writable = useRef(false);
  const pending = useRef(false);
  const writing = useRef(false);

  useEffect(() => {
    libraryFile
      .read()
      .then((json) => {
        current.current = parseLibrary(json);
        writable.current = true;
      })
      .catch((reason) => {
        console.error(errorText(reason));
        setError(
          t(
            "No se pudo leer tu biblioteca. El archivo sigue intacto, y lo que cambies ahora no se guardará.",
          ),
        );
      })
      .finally(() => setLibrary(current.current));
  }, []);

  /** Una escritura a la vez, siempre con lo último. */
  const save = async () => {
    pending.current = true;
    if (writing.current || !writable.current) return;
    writing.current = true;
    try {
      while (pending.current) {
        pending.current = false;
        await libraryFile.write(JSON.stringify(current.current));
      }
      setError(undefined);
    } catch (reason) {
      setError(t("No se pudo guardar tu biblioteca. {reason}", { reason: errorText(reason) }));
    } finally {
      writing.current = false;
    }
  };

  const change = useCallback((change: (library: Library) => Library) => {
    const next = change(current.current);
    if (next === current.current) return;
    current.current = next;
    setLibrary(next);
    void save();
  }, []);

  return { library, error, change };
}
