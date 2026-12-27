import { type Tv, tvPlayer } from "../lib/backend";
import { errorText } from "../lib/errorText";
import { t } from "../lib/i18n";
import { useEffect, useState } from "react";

/** Menú con las teles que hay en la red. Busca al abrirse. */
export function TvPicker({ choose }: { choose: (tv: Tv) => void }) {
  const [tvs, setTvs] = useState<Tv[]>();
  const [failure, setFailure] = useState<string>();
  const [round, setRound] = useState(0);

  useEffect(() => {
    let open = true;
    setTvs(undefined);
    setFailure(undefined);
    tvPlayer
      .find()
      .then((found) => {
        if (open) setTvs(found);
      })
      .catch((error) => {
        if (open) setFailure(errorText(error));
      });
    return () => {
      open = false;
    };
  }, [round]);

  const done = tvs !== undefined || failure !== undefined;
  return (
    <div className="menu smoked" role="group" aria-label={t("Enviar a la tele")}>
      <h2>{t("Enviar a la tele")}</h2>
      {!done && (
        <p className="muted" role="status">
          {t("Buscando teles en tu red…")}
        </p>
      )}
      {failure && <p role="alert">{failure}</p>}
      {tvs?.length === 0 && (
        <p className="muted">
          {t(
            "No apareció ninguna tele. Tiene que estar prendida, en la misma red Wi-Fi que esta computadora, y tener Chromecast o Google TV.",
          )}
        </p>
      )}
      {tvs?.map((tv) => (
        <button key={tv.id} type="button" className="option" onClick={() => choose(tv)}>
          {tv.name}
        </button>
      ))}
      {done && (
        <button type="button" className="link" onClick={() => setRound(round + 1)}>
          {t("Buscar de nuevo")}
        </button>
      )}
    </div>
  );
}
