import { errorMessage } from "@orbit/addons";
import { type DependencyList, useEffect, useState } from "react";

export type AsyncState<T> =
  | { status: "loading" }
  | { status: "done"; value: T }
  | { status: "failed"; message: string };

/** Ejecuta `task` cuando cambian `deps` y descarta las respuestas atrasadas. */
export function useAsync<T>(task: () => Promise<T>, deps: DependencyList): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ status: "loading" });
  useEffect(() => {
    let current = true;
    setState({ status: "loading" });
    task().then(
      (value) => current && setState({ status: "done", value }),
      (error) => current && setState({ status: "failed", message: errorMessage(error) }),
    );
    return () => {
      current = false;
    };
  }, deps);
  return state;
}
