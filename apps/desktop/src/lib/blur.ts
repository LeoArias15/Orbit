const WIDTH = 64;
const HEIGHT = 34;

/**
 * Copia pequeña y ya desenfocada de una imagen. Ampliada parece vidrio sin
 * calcular nada por cuadro, que es lo que hace lento a `backdrop-filter`.
 */
export function paintBlur(canvas: HTMLCanvasElement, image: HTMLImageElement) {
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context || !image.naturalWidth) return;
  const { naturalWidth: width, naturalHeight: height } = image;
  // Mismo recorte que `object-fit: cover` con la posición de la imagen grande.
  const scale = Math.max(WIDTH / width, HEIGHT / height);
  const [drawnWidth, drawnHeight] = [width * scale, height * scale];
  context.imageSmoothingQuality = "high";
  context.drawImage(
    image,
    (WIDTH - drawnWidth) / 2,
    (HEIGHT - drawnHeight) * 0.25,
    drawnWidth,
    drawnHeight,
  );
  // Sumar copias corridas hacia los lados equivale a un desenfoque suave.
  context.globalAlpha = 0.4;
  for (const step of [3, 2, 1]) {
    for (const [x, y] of [[step, 0], [-step, 0], [0, step], [0, -step]] as const) {
      context.drawImage(canvas, x, y);
    }
  }
}

/**
 * Los colores de una imagen, más vivos y todos igual de oscuros: el texto se lee
 * encima de cualquier portada. No lee sus píxeles, porque muchos servidores de
 * imágenes no lo permiten.
 */
export function paintTint(canvas: HTMLCanvasElement, image: HTMLImageElement) {
  paintBlur(canvas, image);
  const context = canvas.getContext("2d");
  if (!context) return;
  const cover = (mode: GlobalCompositeOperation, color: string, alpha: number) => {
    context.globalCompositeOperation = mode;
    context.globalAlpha = alpha;
    context.fillStyle = color;
    context.fillRect(0, 0, WIDTH, HEIGHT);
  };
  cover("saturation", "#f00", 0.18);
  cover("luminosity", "#303030", 0.9);
}
