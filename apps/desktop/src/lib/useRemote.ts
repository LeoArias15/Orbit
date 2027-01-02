import { type RefObject, useEffect, useRef } from "react";
import { OPEN_POPUP } from "./arrowKeys";
import { exitApp, onKeyboard, setTyping } from "./backend";
import { ON_TV } from "./device";

const FIRST = "button:enabled, input:enabled";

/** El teclado sale al enfocar un campo que lo permite. */
export function openKeyboard(field: HTMLInputElement): void {
  field.blur();
  field.inputMode = "text";
  field.focus();
}

/** Lo que más se quiere pulsar al llegar a una página. */
function firstChoice(): HTMLElement | null | undefined {
  const page = document.querySelector("main:not([hidden])");
  return (
    page?.querySelector<HTMLElement>("#search, .primary:enabled") ??
    [...(page?.querySelectorAll<HTMLElement>(FIRST) ?? [])].find(
      (element) => !element.matches(".back, [type='range']") && element.getClientRects().length > 0,
    )
  );
}

/**
 * Con control remoto siempre tiene que haber algo elegido: al abrir una página, su
 * botón principal; al volver, lo que se había dejado. Fuera de la tele no hace nada.
 * Devuelve lo que hace el botón Atrás.
 */
export function useRemote(props: {
  /** Páginas abiertas, una sobre otra. */
  depth: number;
  page: string;
  back: () => void;
  goHome: () => void;
}): RefObject<() => void> {
  const { depth, page, back, goHome } = props;
  /** Lo último elegido en cada página abierta. */
  const chosen = useRef<(HTMLElement | undefined)[]>([]);
  const before = useRef(0);

  useEffect(() => {
    if (!ON_TV) return;
    const returning = depth < before.current;
    before.current = depth;
    // El reproductor elige por su cuenta, pero cuenta para saber que se vuelve de él.
    if (page === "player") return;
    chosen.current.length = Math.min(chosen.current.length, depth);
    const left = chosen.current[depth - 1];
    if (returning && left?.isConnected) {
      left.focus();
      return;
    }
    // El botón principal puede tardar: aparece al encontrar una fuente.
    const choose = () => {
      if (document.querySelector(OPEN_POPUP)) return;
      const choice = firstChoice();
      if (choice && choice !== document.activeElement) choice.focus({ preventScroll: true });
    };
    choose();
    const observer = new MutationObserver(choose);
    observer.observe(document.getElementById("root")!, {
      subtree: true,
      childList: true,
      attributeFilter: ["disabled"],
    });
    // En cuanto la persona se mueve, ya no se le cambia nada.
    const stop = () => observer.disconnect();
    window.addEventListener("keydown", stop, { once: true, capture: true });
    return () => {
      stop();
      window.removeEventListener("keydown", stop, true);
    };
  }, [depth, page]);

  useEffect(() => {
    if (!ON_TV) return;
    const remember = ({ target }: FocusEvent) => {
      if (!(target instanceof HTMLElement)) return;
      // Una página nueva puede enfocar algo antes de que se cuente como abierta.
      const pages = [...document.querySelectorAll("main")];
      const index = pages.findIndex((page) => page.contains(target));
      if (index >= 0) chosen.current[index] = target;
      void setTyping(target.matches("input:not([type]), input[type='text'], input[type='url']"));
    };
    const forget = ({ target }: FocusEvent) => {
      void setTyping(false);
      if (target instanceof HTMLInputElement && target.inputMode) target.inputMode = "none";
    };
    const keyboard = onKeyboard(() => {
      const field = document.activeElement;
      if (field instanceof HTMLInputElement) openKeyboard(field);
    });
    window.addEventListener("focusin", remember);
    window.addEventListener("focusout", forget);
    return () => {
      window.removeEventListener("focusin", remember);
      window.removeEventListener("focusout", forget);
      void keyboard.then((stop) => stop());
    };
  }, []);

  /** En la primera página sube a la barra, luego a Inicio, y de ahí sale. */
  const goBack = () => {
    if (!ON_TV || depth > 1) return back();
    const nav = document.querySelector(".nav");
    if (nav && !nav.contains(document.activeElement)) {
      nav.querySelector<HTMLElement>("[aria-current]")?.focus();
      document.querySelector("main:not([hidden])")?.scrollTo({ top: 0, behavior: "smooth" });
    } else if (page !== "home") goHome();
    else void exitApp();
  };
  const latest = useRef(goBack);
  latest.current = goBack;
  return latest;
}
