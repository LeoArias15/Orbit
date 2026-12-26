/**
 * Recuerda las respuestas un rato y junta las peticiones iguales. Los fallos no
 * se recuerdan, para poder reintentar.
 */
export function remember<Args extends [string, ...unknown[]], T>(
  load: (...args: Args) => Promise<T>,
  milliseconds: number,
  now: () => number = Date.now,
): ((...args: Args) => Promise<T>) & { forget: () => void } {
  const answers = new Map<string, { value: Promise<T>; until: number }>();
  const recall = (...args: Args) => {
    const time = now();
    for (const [key, { until }] of answers) if (until <= time) answers.delete(key);
    const key = JSON.stringify(args);
    const known = answers.get(key);
    if (known) return known.value;
    const value = load(...args);
    const entry = { value, until: time + milliseconds };
    answers.set(key, entry);
    value.catch(() => {
      if (answers.get(key) === entry) answers.delete(key);
    });
    return value;
  };
  return Object.assign(recall, { forget: () => answers.clear() });
}

/** Deja correr a la vez como mucho `size` tareas; las demás esperan su turno. */
export function limitTo(size: number): <T>(task: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (task) => {
    if (running >= size) await new Promise<void>((resolve) => waiting.push(resolve));
    else running += 1;
    try {
      return await task();
    } finally {
      // El turno pasa directo al siguiente, sin soltarlo.
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}
