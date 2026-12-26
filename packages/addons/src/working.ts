/** Lo que se encontró al abrir un enlace. Mismos nombres que en source_check.rs. */
export type SourceCheck =
  | "file"
  | "hls"
  | "dash"
  /** No se pudo comprobar, como los de la red de casa. Puede funcionar. */
  | "unchecked"
  | "page"
  | "protected"
  | "denied"
  | "unavailable";

export function mayPlay(check: SourceCheck): boolean {
  return ["file", "hls", "dash", "unchecked"].includes(check);
}

export interface Working<T> {
  /** Las que se pueden abrir, en el mismo orden. */
  items: T[];
  rejected: Map<Exclude<SourceCheck, "file" | "hls" | "dash" | "unchecked">, number>;
  /** Cuántas quedan sin comprobar. */
  untested: number;
}

/** Enlaces que se abren a la vez. */
const BATCH = 4;

/**
 * Comprueba las fuentes de la mejor a la peor, hasta reunir `wanted` que sirvan
 * o haber abierto `limit`. Un Add-on puede dar cientos: no se abren todas.
 */
export async function findWorking<T>(
  sources: T[],
  check: (source: T) => Promise<SourceCheck>,
  { wanted, limit }: { wanted: number; limit: number },
): Promise<Working<T>> {
  const items: T[] = [];
  const rejected: Working<T>["rejected"] = new Map();
  const end = Math.min(limit, sources.length);
  let tested = 0;
  while (tested < end && items.length < wanted) {
    const batch = sources.slice(tested, Math.min(tested + BATCH, end));
    tested += batch.length;
    const checks = await Promise.all(batch.map(check));
    checks.forEach((result, index) => {
      if (mayPlay(result)) items.push(batch[index]!);
      else {
        const reason = result as Exclude<SourceCheck, "file" | "hls" | "dash" | "unchecked">;
        rejected.set(reason, (rejected.get(reason) ?? 0) + 1);
      }
    });
  }
  return { items, rejected, untested: sources.length - tested };
}
