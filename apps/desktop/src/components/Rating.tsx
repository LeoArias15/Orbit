import { t } from "../lib/i18n";

const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Calificación del 1 al 10. Volver a pulsar la misma la quita. */
export function Rating(props: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
}) {
  const { value, onChange } = props;
  return (
    <section className="rate" aria-label={t("Tu calificación")}>
      <h2>
        {t("Tu calificación")} <span>{value ? `${value}/10` : t("Sin nota")}</span>
      </h2>
      <div>
        {SCORES.map((score) => (
          <button
            key={score}
            type="button"
            aria-pressed={score === value}
            data-filled={score <= (value ?? 0) || undefined}
            onClick={() => onChange(score === value ? undefined : score)}
          >
            {score}
          </button>
        ))}
      </div>
    </section>
  );
}
