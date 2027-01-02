import { ON_TV } from "./device";

/** Un selector enfocado deja su lista ya montada pero oculta: esa no cuenta. */
export const OPEN_POPUP = ".floating:not([hidden])";

export type Direction = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

const FOCUSABLE =
  "button:enabled, input:enabled, summary, a[href], select:enabled, [tabindex='0']";

/** Lo que se sale del eje cuesta más que la distancia: se busca lo de enfrente. */
const SIDE_COST = 3;
/** Más que cualquier distancia dentro de una página. */
const BAR_COST = 1e6;

const isText = (element: Element | null) =>
  element instanceof HTMLInputElement && ["text", "search", "url"].includes(element.type);

/** Distancia de `from` a `to` en esa dirección, o infinito si queda en otra. */
function cost(from: DOMRect, to: DOMRect, direction: Direction): number {
  const horizontal = direction === "ArrowLeft" || direction === "ArrowRight";
  const forward = {
    ArrowLeft: from.left - to.right,
    ArrowRight: to.left - from.right,
    ArrowUp: from.top - to.bottom,
    ArrowDown: to.top - from.bottom,
  }[direction];
  // Un margen, porque los elementos crecen al enfocarse.
  if (forward < -12) return Infinity;
  const aside = horizontal
    ? Math.max(0, from.top - to.bottom, to.top - from.bottom)
    : Math.max(0, from.left - to.right, to.left - from.right);
  const center = horizontal
    ? Math.abs(from.top + from.height / 2 - to.top - to.height / 2)
    : Math.abs(from.left + from.width / 2 - to.left - to.width / 2);
  // A los lados no se cambia de fila.
  if (horizontal && aside > 0) return Infinity;
  return Math.max(0, forward) + aside * SIDE_COST + center * 0.2;
}

/** Lo que se tocó al final, por si desaparece con el foco puesto. */
let lastPlace: DOMRect | undefined;

const middle = ({ left, top, width, height }: DOMRect) => [left + width / 2, top + height / 2] as const;

function nearest(places: HTMLElement[], place: DOMRect): HTMLElement | undefined {
  const [x, y] = middle(place);
  const away = (element: HTMLElement) => {
    const [left, top] = middle(element.getBoundingClientRect());
    return Math.hypot(left - x, top - y);
  };
  return places.toSorted((a, b) => away(a) - away(b))[0];
}

/** Lleva el foco a lo más cercano en esa dirección, sin salir de `area`. */
export function moveFocus(direction: Direction, area: ParentNode = document): void {
  const active = document.activeElement;
  const places = [...area.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => element !== active && element.getClientRects().length > 0,
  );
  if (!active || active === document.body || !area.contains(active)) {
    const inPage = places.filter((element) => element.closest(`main, ${OPEN_POPUP}`));
    (lastPlace && active === document.body ? nearest(inPage, lastPlace) : inPage[0])?.focus();
    return;
  }
  const from = active.getBoundingClientRect();
  let best: HTMLElement | undefined;
  let least = Infinity;
  // La barra flota encima: con la página bajada, primero va lo que quedó más arriba.
  const inPage = active.closest("main:not([hidden])");
  const scrolled = ON_TV && inPage !== null && inPage.scrollTop > 0;
  for (const element of places) {
    const bar = scrolled && !inPage.contains(element) ? BAR_COST : 0;
    const price = cost(from, element.getBoundingClientRect(), direction) + bar;
    if (price < least) [best, least] = [element, price];
  }
  if (!best) return;
  best.focus({ preventScroll: true });
  // El teclado de la tele ya se queda a la vista.
  if (best.closest(".tv-keyboard")) return;
  if (ON_TV && best.closest(".featured, .detail-text, .nav")) {
    // Lo de arriba se ve entero, con su título.
    document.querySelector("main:not([hidden])")?.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  // Un carrusel se desliza solo al recibir el foco: aquí solo se sube o se baja.
  const page = best.closest(".carousel-view") && best.closest(".main");
  if (page) {
    const { top, height } = best.getBoundingClientRect();
    page.scrollBy({ top: top + height / 2 - page.clientHeight / 2, behavior: "smooth" });
  } else best.scrollIntoView({ block: "center", behavior: "smooth" });
}

/** Enter no marca por sí solo las casillas ni las opciones. */
export function pressChoice(event: KeyboardEvent): boolean {
  const { activeElement: active } = document;
  if (event.key !== "Enter" || !(active instanceof HTMLInputElement)) return false;
  if (active.type !== "radio" && active.type !== "checkbox") return false;
  active.click();
  return true;
}

/** Mueve el foco con las flechas, como en una tele. Devuelve cómo quitarlo. */
export function followArrowKeys(): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    const active = document.activeElement;
    // El reproductor y las listas desplegables tienen sus propias teclas.
    if (document.querySelector(".player")) return;
    const popup = [...document.querySelectorAll(OPEN_POPUP)].at(-1);
    if (popup?.querySelector("[role='listbox'], [role='menu']")) return;
    if (pressChoice(event) || !event.key.startsWith("Arrow")) return;
    const direction = event.key as Direction;
    if (isText(active) && (direction === "ArrowLeft" || direction === "ArrowRight")) return;
    event.preventDefault();
    // En la tele va antes que los botones: una lista cerrada se abriría con la flecha.
    if (ON_TV) event.stopPropagation();
    moveFocus(direction, popup);
  };
  const recover = (place: DOMRect) => {
    const { activeElement } = document;
    if (activeElement && activeElement !== document.body) return;
    if (!document.hasFocus() || document.querySelector(`${OPEN_POPUP}, .player`)) return;
    const places = [...document.querySelectorAll<HTMLElement>("main:not([hidden]) :enabled")];
    nearest(places.filter((it) => it.matches(FOCUSABLE) && it.getClientRects().length > 0), place)?.focus();
  };
  const remember = ({ target }: FocusEvent) => {
    if (!(target instanceof HTMLElement)) return;
    lastPlace = target.getBoundingClientRect();
    // En la tele siempre hay algo elegido, también si lo que se pulsó desaparece.
    if (ON_TV) setTimeout(recover, 200, lastPlace);
  };
  window.addEventListener("keydown", onKeyDown, ON_TV);
  window.addEventListener("focusout", remember);
  return () => {
    window.removeEventListener("keydown", onKeyDown, ON_TV);
    window.removeEventListener("focusout", remember);
  };
}
