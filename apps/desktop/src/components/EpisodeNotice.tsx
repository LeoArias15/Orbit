import type { NewEpisode } from "../lib/useFollowed";
import { episodeNumber } from "../lib/format";
import { rich, t } from "../lib/i18n";
import { Icon } from "./Icon";

/** Aviso de los episodios que salieron de las series que se siguen. */
export function EpisodeNotice(props: {
  news: NewEpisode[];
  see: (episode: NewEpisode) => void;
  close: () => void;
}) {
  const { news, see, close } = props;
  const last = news.at(-1)!;
  const more = news.length - 1;
  const names = {
    episode: <strong>{episodeNumber(last.video) ?? t("un episodio")}</strong>,
    title: last.entry.title.name,
  };
  return (
    <p className="toast" role="status">
      <Icon name="follow" size={20} />
      <span>
        {more === 0
          ? rich("Salió {episode} de {title}", names)
          : rich(
              more === 1
                ? "Salió {episode} de {title} y {count} episodio más"
                : "Salió {episode} de {title} y {count} episodios más",
              { ...names, count: more },
            )}
      </span>
      <button type="button" className="link" onClick={() => see(last)}>
        {t("Ver")}
      </button>
      <button type="button" className="round" aria-label={t("Cerrar el aviso")} onClick={close}>
        <Icon name="close" size={18} />
      </button>
    </p>
  );
}
