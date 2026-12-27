/*
 * Muchas teles traen un WebView de hace años. Lo que Orbit usa y les falta se
 * completa aquí; por debajo de la versión mínima, Android pide actualizarlo.
 */
function fill(target: object, name: string, value: unknown) {
  if (!(name in target)) {
    Object.defineProperty(target, name, { value, writable: true, configurable: true });
  }
}

fill(Array.prototype, "toSorted", function <T>(this: T[], compare?: (a: T, b: T) => number) {
  return [...this].sort(compare);
});
fill(Array.prototype, "toSpliced", function <T>(
  this: T[],
  ...change: [start: number, deleteCount: number, ...items: T[]]
) {
  const copy = [...this];
  copy.splice(...change);
  return copy;
});
fill(Array.prototype, "with", function <T>(this: T[], index: number, value: T) {
  const copy = [...this];
  copy[index < 0 ? copy.length + index : index] = value;
  return copy;
});
fill(Map, "groupBy", <T, K>(items: Iterable<T>, keyOf: (item: T, index: number) => K) => {
  const groups = new Map<K, T[]>();
  let index = 0;
  for (const item of items) {
    const key = keyOf(item, index++);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
});
fill(URL, "canParse", (url: string, base?: string) => {
  try {
    return Boolean(new URL(url, base));
  } catch {
    return false;
  }
});

export {};
