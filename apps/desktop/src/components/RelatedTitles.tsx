import type { Addon, MetaPreview } from "@orbit/addons";
import type { Related } from "@orbit/platforms";
import type { Open } from "../App";
import { localeTag, t } from "../lib/i18n";
import { useIdentified } from "../lib/useIdentified";
import { AvailabilityNote } from "./AvailabilityNote";
import { TitleCard } from "./Poster";
import { TmdbCredit } from "./TmdbCredit";

const quoted = (words: string[]) =>
  new Intl.ListFormat(localeTag(), { type: "conjunction" }).format(
    words.map((word) => `«${word}»`),
  );

/** Títulos que tienen que ver con lo que se describió, aunque no se llamen así. */
export function RelatedTitles(props: {
  related: Related;
  addons: Addon[];
  onlyReady: boolean;
  open: Open;
}) {
  const { related, addons, onlyReady, open } = props;
  const { labels, unknown, items, partial } = related;
  const { identify, stateOf, checkOne } = useIdentified(addons);
  if (labels.length === 0) return null;

  const grid = (titles: MetaPreview[]) => (
    <div className="grid">
      {titles
        .filter((it) => !onlyReady || [undefined, "ready"].includes(stateOf(it)))
        .map((preview) => (
          <TitleCard
            key={`${preview.type} ${preview.id}`}
            meta={preview}
            note={<AvailabilityNote preview={preview} state={stateOf(preview)} />}
            onSeen={() => checkOne(preview)}
            onOpen={() =>
              void identify(preview).then((full) =>
                open({ page: "detail", addon: undefined, preview: full }),
              )
            }
          />
        ))}
    </div>
  );
  return (
    <>
      <section className="block">
        <header className="block-header">
          <h2>{t("Relacionado con {ideas}", { ideas: quoted(labels) })}</h2>
          {unknown.length > 0 && (
            <span className="muted">
              {t("No encontré nada para {ideas}.", { ideas: quoted(unknown) })}
            </span>
          )}
        </header>
        {items.length === 0 && <p className="muted">{t("Ningún título lo tiene todo.")}</p>}
        {grid(items)}
      </section>
      {partial.length > 0 && (
        <section className="block">
          <header className="block-header">
            <h2>{t("Tienen una parte")}</h2>
          </header>
          {grid(partial)}
        </section>
      )}
      <TmdbCredit />
    </>
  );
}
