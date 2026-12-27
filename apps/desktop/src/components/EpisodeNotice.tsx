import type { NewEpisode } from "../lib/useFollowed";
import { episodeNumber } from "../lib/format";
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
  return (
    <p className="toast" role="status">
      <Icon name="follow" size={20} />
      <span>
        Salió <strong>{episodeNumber(last.video) ?? "un episodio"}</strong> de {last.entry.title.name}
        {more > 0 && ` y ${more} ${more === 1 ? "episodio" : "episodios"} más`}
      </span>
      <button type="button" className="link" onClick={() => see(last)}>
        Ver
      </button>
      <button type="button" className="round" aria-label="Cerrar el aviso" onClick={close}>
        <Icon name="close" size={18} />
      </button>
    </p>
  );
}
