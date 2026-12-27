import { countryName } from "../lib/format";
import { localeTag, t } from "../lib/i18n";
import { Choice } from "./Choice";

/** Lista de países por su nombre, en orden alfabético. */
export function CountryChoice(props: {
  countries: string[];
  /** `null` si aún no se escoge. */
  value: string | null;
  onChange: (country: string) => void;
}) {
  const options = props.countries
    .map((value) => ({ value, name: countryName(value) }))
    .toSorted((a, b) => a.name.localeCompare(b.name, localeTag()));
  return <Choice label={t("País")} value={props.value} placeholder={t("Elige tu país")} options={options} onChange={props.onChange} />;
}
