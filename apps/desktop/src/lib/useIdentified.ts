import type { Addon, MetaPreview } from "@orbit/addons";
import { useState } from "react";
import { platforms } from "./backend";
import { titleKey, useAvailability } from "./useAvailability";

/** Para títulos de TMDB: su identificador en los Add-ons y si se pueden ver. */
export function useIdentified(addons: Addon[]) {
  const { known, check } = useAvailability(addons);
  /** Con el identificador que entienden los Add-ons, cuando ya se conoce. */
  const [identified, setIdentified] = useState(new Map<string, MetaPreview>());

  const identify = async (preview: MetaPreview) => {
    // Si TMDB no contesta, el nombre y el año bastan para buscarlo.
    const full = await platforms.identify(preview).catch(() => preview);
    setIdentified((current) => new Map(current).set(titleKey(preview), full));
    return full;
  };
  const stateOf = (preview: MetaPreview) => {
    const full = identified.get(titleKey(preview));
    return full && known.get(titleKey(full));
  };
  const checkOne = (preview: MetaPreview) =>
    void identify(preview).then((full) => check(undefined, full));
  return { identify, stateOf, checkOne };
}
