import useEmblaCarousel from "embla-carousel-react";
import { WheelGesturesPlugin } from "embla-carousel-wheel-gestures";
import { type FocusEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "../lib/i18n";
import { Icon } from "./Icon";

/** Fila que se desliza con el ratón, el panel táctil, los botones o el teclado. */
export function Carousel(props: {
  title: string;
  className?: string;
  /** De dónde sale, junto al título. */
  detail?: string;
  /** Botón al final del encabezado. */
  action?: ReactNode;
  children: ReactNode;
}) {
  const [viewport, embla] = useEmblaCarousel(
    { align: "start", containScroll: "trimSnaps", slidesToScroll: "auto" },
    [WheelGesturesPlugin()],
  );
  const [ends, setEnds] = useState({ start: true, end: true });
  useEffect(() => {
    if (!embla) return;
    const update = () =>
      setEnds({ start: !embla.canScrollPrev(), end: !embla.canScrollNext() });
    update();
    embla.on("select", update).on("reInit", update);
    return () => {
      embla.off("select", update).off("reInit", update);
    };
  }, [embla]);
  /** Las tarjetas entran la primera vez que la fila queda a la vista. */
  const [seen, setSeen] = useState(false);
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      setSeen(true);
    });
    observer.observe(section.current!);
    return () => observer.disconnect();
  }, []);
  /** Al llegar con el teclado, la tarjeta se pone a la vista. */
  const follow = ({ currentTarget, target }: FocusEvent<HTMLElement>) => {
    if (!embla || !target.matches(":focus-visible")) return;
    const slide = [...currentTarget.children].findIndex((it) => it.contains(target));
    const snap = embla.internalEngine().slideRegistry.findIndex((it) => it.includes(slide));
    if (snap >= 0) embla.scrollTo(snap);
  };
  const still = ends.start && ends.end;
  return (
    <section ref={section} className={`carousel ${props.className ?? ""}`} data-seen={seen || undefined}>
      <header>
        <h2>{props.title}</h2>
        {props.detail && <span className="muted">{props.detail}</span>}
        <span className="spacer" />
        {props.action}
        {!still && (
          <>
            <button
              type="button"
              className="round glass"
              aria-label={t("Anterior")}
              disabled={ends.start}
              onClick={() => embla?.scrollPrev()}
            >
              <Icon name="back" size={20} />
            </button>
            <button
              type="button"
              className="round glass"
              aria-label={t("Siguiente")}
              disabled={ends.end}
              onClick={() => embla?.scrollNext()}
            >
              <Icon name="next" size={20} />
            </button>
          </>
        )}
      </header>
      <div className="carousel-view" ref={viewport}>
        <div className="carousel-track" onFocus={follow}>{props.children}</div>
      </div>
    </section>
  );
}
