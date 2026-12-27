type Direction = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

const FOCUSABLE =
  "button:enabled, input:enabled, summary, a[href], select:enabled, [tabindex='0']";

/** Lo que se sale del eje cuesta más que la distancia: se busca lo de enfrente. */
const SIDE_COST = 3;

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

/** Mueve el foco con las flechas, como en una tele. Devuelve cómo quitarlo. */
export function followArrowKeys(): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    const active = document.activeElement;
    // Los menús abiertos y el reproductor tienen sus propias teclas.
    if (document.querySelector(".floating, .player")) return;
    if (event.key === "Enter" && active instanceof HTMLInputElement) {
      if (active.type === "radio" || active.type === "checkbox") active.click();
      return;
    }
    if (!event.key.startsWith("Arrow")) return;
    const direction = event.key as Direction;
    if (isText(active) && (direction === "ArrowLeft" || direction === "ArrowRight")) return;

    const places = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (element) => element !== active && element.checkVisibility({ visibilityProperty: true }),
    );
    event.preventDefault();
    if (!active || active === document.body) {
      places.find((element) => element.closest("main"))?.focus();
      return;
    }
    const from = active.getBoundingClientRect();
    let best: HTMLElement | undefined;
    let least = Infinity;
    for (const element of places) {
      const price = cost(from, element.getBoundingClientRect(), direction);
      if (price < least) [best, least] = [element, price];
    }
    if (!best) return;
    best.focus({ preventScroll: true });
    // Un carrusel se desliza solo al recibir el foco: aquí solo se sube o se baja.
    const page = best.closest(".carousel-view") && best.closest(".main");
    if (page) {
      const { top, height } = best.getBoundingClientRect();
      page.scrollBy({ top: top + height / 2 - page.clientHeight / 2, behavior: "smooth" });
    } else best.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
}
