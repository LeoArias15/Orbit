import { countryName } from "../lib/format";
import { Choice } from "./Choice";

/** Lista de países por su nombre, en orden alfabético. */
export function CountryChoice(props: {
  countries: string[];
  value: string;
  onChange: (country: string) => void;
}) {
  const options = props.countries
    .map((value) => ({ value, name: countryName(value) }))
    .toSorted((a, b) => a.name.localeCompare(b.name, "es"));
  return <Choice label="País" value={props.value} options={options} onChange={props.onChange} />;
}
