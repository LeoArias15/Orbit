import { type Addon, type MetaPreview, limitTo } from "@orbit/addons";
import { useRef, useState } from "react";
import { type Availability, availability } from "./sources";

/** Títulos que se comprueban a la vez, para no saturar a los Add-ons. */
const CHECKS = 4;

export const titleKey = ({ type, id }: Pick<MetaPreview, "type" | "id">) => `${type} ${id}`;

/** Comprueba si los títulos se pueden ver, según van quedando a la vista. */
export function useAvailability(addons: Addon[]) {
  const [known, setKnown] = useState(new Map<string, Availability>());
  const work = useRef({ asked: new Set<string>(), turn: limitTo(CHECKS) });
  const check = (addon: Addon | undefined, preview: MetaPreview) => {
    const { asked, turn } = work.current;
    const key = titleKey(preview);
    if (asked.has(key)) return;
    asked.add(key);
    void turn(() => availability(addon, addons, preview))
      .catch((): Availability => "unknown")
      .then((state) => setKnown((current) => new Map(current).set(key, state)));
  };
  return { known, check };
}
