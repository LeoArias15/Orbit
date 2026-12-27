import { type FoundFilm, type LetterboxdFilm, readLetterboxd } from "@orbit/library";
import { strFromU8, unzipSync } from "fflate";
import { platforms } from "./backend";
import { t } from "./i18n";
import { toTitle } from "./titles";

export const EXPORT_PAGE = "https://letterboxd.com/settings/data/";

const FILES = ["watched.csv", "diary.csv", "ratings.csv", "watchlist.csv"];
/** Una exportación de miles de películas ocupa menos de 1 MB. */
const MAX_BYTES = 50 * 1024 * 1024;
/** Preguntas a TMDB a la vez. */
const AT_ONCE = 6;
/** TMDB pide esperar si se le pregunta muy rápido. */
const RETRY_AFTER = 3000;

/** Las películas del archivo .zip que da Letterboxd. */
export async function readExport(file: File): Promise<LetterboxdFilm[]> {
  let films: LetterboxdFilm[] = [];
  try {
    // En las carpetas del .zip está lo que la persona borró: solo cuenta lo de fuera.
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: ({ name, originalSize }) => FILES.includes(name) && originalSize < MAX_BYTES,
    });
    films = readLetterboxd(
      Object.fromEntries(Object.entries(files).map(([name, data]) => [name, strFromU8(data)])),
    );
  } catch (error) {
    console.error(error);
  }
  if (films.length === 0) {
    throw new Error(t("Ese archivo no es una exportación de Letterboxd, o está vacía."));
  }
  return films;
}

async function find(film: LetterboxdFilm): Promise<FoundFilm | undefined> {
  const ask = () => platforms.film(film.name, film.year);
  const found = await ask().catch(async () => {
    await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER));
    return ask();
  });
  return found && { film, title: toTitle(found.title, undefined), minutes: found.minutes };
}

/** Busca cada película en TMDB. `follow` recibe cuántas van y dice si se sigue. */
export async function findFilms(
  films: LetterboxdFilm[],
  follow: (done: number) => boolean,
): Promise<{ found: FoundFilm[]; missing: LetterboxdFilm[] }> {
  const results: (FoundFilm | undefined)[] = [];
  let [next, done, open] = [0, 0, true];
  const work = async () => {
    while (open && next < films.length) {
      const index = next++;
      try {
        results[index] = await find(films[index]!);
      } catch (error) {
        open = false;
        throw error;
      }
      done += 1;
      open &&= follow(done);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return {
    found: results.filter((it) => it !== undefined),
    missing: films.filter((_, index) => !results[index]),
  };
}
