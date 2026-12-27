import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

interface Place {
  left: number;
  width: number;
  /** Se desliza al elegir otro. Si el grupo cambia de tamaño, va pegado a su botón. */
  slides: boolean;
}

/** Fondo del botón elegido, que se desliza al elegir otro. Va dentro del grupo. */
export function Thumb({ selected }: { selected: string }) {
  const thumb = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<Place>();
  useLayoutEffect(() => {
    const group = thumb.current!.parentElement!;
    const measure = (slides: boolean) => {
      const button = group.querySelector<HTMLElement>(
        ":scope > [aria-pressed='true'], :scope > [aria-current]",
      );
      if (!button?.offsetWidth) return;
      const { offsetLeft: left, offsetWidth: width } = button;
      setPlace((current) =>
        current?.left === left && current.width === width ? current : { left, width, slides },
      );
    };
    measure(true);
    // La barra se encoge, y la letra puede llegar después. En el mismo cuadro, para no ir atrás.
    const observer = new ResizeObserver(() => flushSync(() => measure(false)));
    observer.observe(group);
    return () => observer.disconnect();
  }, [selected]);
  return (
    <span
      ref={thumb}
      className="thumb"
      aria-hidden="true"
      style={place && { width: place.width, transform: `translateX(${place.left}px)` }}
      data-ready={place && ""}
      data-slides={place?.slides ? "" : undefined}
    />
  );
}
