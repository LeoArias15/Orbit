import type { MetaPreview } from "@orbit/addons";
import type { Availability } from "../lib/sources";

const notes: Record<Availability, string | undefined> = {
  ready: "Lista para ver",
  missing: "No disponible",
  unknown: undefined,
};

/** El año de un título y si se puede ver con los Add-ons instalados. */
export function AvailabilityNote(props: {
  preview: MetaPreview;
  /** Sin valor mientras se comprueba. */
  state: Availability | undefined;
}) {
  const { preview, state } = props;
  const text = state ? notes[state] : "Comprobando…";
  return (
    <>
      {preview.releaseInfo && <span>{preview.releaseInfo}</span>}
      {text && <span data-availability={state}>{text}</span>}
    </>
  );
}
