import { useCallback, useEffect, useRef, useState } from "react";
import { type Update, type UpdateProgress, updates } from "./backend";
import { errorText } from "./errorText";
import { notifies } from "./notices";

const CHECK_EVERY = 3 * 60 * 60_000;

type Stage = UpdateProgress | { step: "pending" } | { step: "installed" };

export interface Updates {
  /** Versión abierta. */
  current: string | undefined;
  /** Versión nueva que falta instalar, o ya instalada a la espera de reiniciar. */
  update: Update | undefined;
  stage: Stage;
  /** Por qué no se pudo instalar. */
  error: string | undefined;
  /** El aviso está desplegado. */
  open: boolean;
  setOpen: (open: boolean) => void;
  check: () => Promise<Update | null>;
  install: () => Promise<void>;
}

/** Pregunta al abrir Orbit y cada pocas horas si hay una versión nueva. */
export function useUpdates(): Updates {
  const [current, setCurrent] = useState<string>();
  const [update, setUpdate] = useState<Update>();
  const [stage, setStage] = useState<Stage>({ step: "pending" });
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState(false);
  const announced = useRef<string>(undefined);
  /** Desde que se pide instalar, la versión del aviso ya no cambia. */
  const busy = useRef(false);

  const check = useCallback(async () => {
    const found = await updates.check();
    if (busy.current) return found;
    setUpdate(found ?? undefined);
    // El aviso se despliega solo una vez por versión; el botón se queda.
    if (found && announced.current !== found.version) {
      announced.current = found.version;
      if (notifies("notifyUpdates")) setOpen(true);
    }
    return found;
  }, []);

  useEffect(() => {
    void updates.current().then(setCurrent);
    // Sin conexión no hay nada que avisar: se vuelve a intentar después.
    const quietly = () => void check().catch(() => {});
    quietly();
    const timer = setInterval(quietly, CHECK_EVERY);
    return () => clearInterval(timer);
  }, [check]);

  const install = async () => {
    if (busy.current) return;
    busy.current = true;
    setError(undefined);
    setStage({ step: "downloading", percent: 0 });
    try {
      await updates.install(setStage);
      setStage({ step: "installed" });
      setOpen(true);
    } catch (reason) {
      busy.current = false;
      setStage({ step: "pending" });
      setError(errorText(reason));
      setOpen(true);
    }
  };

  return { current, update, stage, error, open, setOpen, check, install };
}
