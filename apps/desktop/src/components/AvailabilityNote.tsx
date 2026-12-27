import type { MetaPreview } from "@orbit/addons";
import { type Label, t } from "../lib/i18n";
import type { Availability } from "../lib/sources";

const notes: Record<Availability, Label | undefined> = {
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
  const note = state ? notes[state] : "Comprobando…";
  return (
    <>
      {preview.releaseInfo && <span>{preview.releaseInfo}</span>}
      {note && <span data-availability={state}>{t(note)}</span>}
    </>
  );
}
