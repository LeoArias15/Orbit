import { useLayoutEffect, useRef, useState } from "react";

/** Fondo del botón elegido, que se desliza al elegir otro. Va dentro del grupo. */
export function Thumb({ selected }: { selected: string }) {
  const thumb = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<{ left: number; width: number }>();
  useLayoutEffect(() => {
    const group = thumb.current!.parentElement!;
    const measure = () => {
      const button = group.querySelector<HTMLElement>(
        ":scope > [aria-pressed='true'], :scope > [aria-current]",
      );
      if (button?.offsetWidth) setPlace({ left: button.offsetLeft, width: button.offsetWidth });
    };
    measure();
    // La letra puede llegar después y cambiar el ancho de los botones.
    const observer = new ResizeObserver(measure);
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
    />
  );
}
