import {
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { paintBlur, paintTint } from "../lib/blur";

/** Imagen de fondo de una pantalla. */
export interface Art {
  /** Apaisada y grande: se ve nítida. */
  wide?: string | undefined;
  /** Póster: ampliado se vería mal, así que solo se usa desenfocado. */
  poster?: string | undefined;
}

/** Avisa a la barra de navegación de qué imagen tiene detrás. */
export const ArtContext = createContext<(image: string | undefined) => void>(() => {});

export function useAnnouncedArt({ wide, poster }: Art) {
  const announce = useContext(ArtContext);
  const image = wide ?? poster;
  useEffect(() => announce(image), [announce, image]);
}

interface Layer {
  id: number;
  image: string;
}

/** La imagen y la anterior, que se queda debajo mientras la nueva aparece. */
function useLayers(image: string | undefined): Layer[] {
  const [layers, setLayers] = useState<Layer[]>([]);
  const last = layers.at(-1);
  if (last?.image === image) return layers;
  const next = image ? [...layers.slice(-1), { id: (last?.id ?? 0) + 1, image }] : [];
  setLayers(next);
  return next;
}

/** Imagen desenfocada que llena su caja. */
export function Blurred(props: { image: string | undefined; paint?: Paint }) {
  const { image, paint = paintBlur } = props;
  return useLayers(image).map((layer) => (
    <BlurredLayer key={layer.id} image={layer.image} paint={paint} />
  ));
}

type Paint = typeof paintBlur;

function BlurredLayer({ image, paint }: { image: string; paint: Paint }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let current = true;
    const loader = new Image();
    loader.onload = () => {
      if (!current || !canvas.current) return;
      paint(canvas.current, loader);
      setReady(true);
    };
    loader.src = image;
    return () => {
      current = false;
    };
  }, [image]);
  return <canvas ref={canvas} className="blurred" data-ready={ready || undefined} />;
}

/** Fondo de una pantalla: la imagen del título con su degradado. */
export function Backdrop({ art }: { art: Art }) {
  const [broken, setBroken] = useState<string>();
  const wide = art.wide === broken ? undefined : art.wide;
  const layers = useLayers(wide);
  return (
    <div className="backdrop" aria-hidden="true">
      {wide ? (
        layers.map(({ id, image }) => (
          <img
            key={id}
            src={image}
            alt=""
            onLoad={({ currentTarget }) => (currentTarget.dataset.ready = "")}
            onError={() => setBroken(image)}
          />
        ))
      ) : (
        <Blurred image={art.poster} />
      )}
      <span className="shade" />
    </div>
  );
}

/** Los colores de la portada, repartidos por toda la página. */
export function Aura({ image }: { image: string | undefined }) {
  return (
    <div className="aura" aria-hidden="true">
      <Blurred image={image} paint={paintTint} />
    </div>
  );
}

/** Fondo tranquilo de las pantallas sin un título propio. */
export function Ambient({ art }: { art: Art }) {
  useAnnouncedArt(art);
  return (
    <div className="backdrop ambient" aria-hidden="true">
      <Blurred image={art.wide ?? art.poster} />
      <span className="shade" />
    </div>
  );
}

/**
 * Fondo de un panel de vidrio: la misma imagen que tiene detrás, desenfocada y
 * en su mismo sitio. Va dentro de un elemento `.glass`.
 */
export function Frost({ art }: { art: Art }) {
  const frost = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState({ x: 0, y: 0, width: 0 });
  useLayoutEffect(() => {
    const panel = frost.current!.parentElement!;
    const scene = panel.closest<HTMLElement>("[data-scene]")!;
    const measure = () => {
      const [own, all] = [panel.getBoundingClientRect(), scene.getBoundingClientRect()];
      if (all.width > 0) {
        setPlace({ x: all.left - own.left, y: all.top - own.top, width: all.width });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of [panel, panel.parentElement!, scene]) observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <span ref={frost} className="frost" aria-hidden="true">
      <span
        className="backdrop"
        style={{ left: place.x, top: place.y, width: place.width }}
      >
        <Blurred image={art.wide ?? art.poster} />
        <span className="shade" />
      </span>
    </span>
  );
}

/** Panel de vidrio sobre el fondo de su pantalla. */
export function Glass(props: { art: Art; className?: string; children: ReactNode }) {
  return (
    <div className={`glass ${props.className ?? ""}`}>
      <Frost art={props.art} />
      {props.children}
    </div>
  );
}
