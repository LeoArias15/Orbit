import { Icon } from "./Icon";

/** Un valor que sube y baja de a pasos. */
export function Stepper(props: {
  name: string;
  value: string;
  less: string;
  more: string;
  step: (way: 1 | -1) => void;
}) {
  const { name, value, less, more, step } = props;
  return (
    <div className="stepper">
      <span className="grow">{name}</span>
      <button type="button" className="round" aria-label={less} onClick={() => step(-1)}>
        <Icon name="minus" size={20} />
      </button>
      <span className="time">{value}</span>
      <button type="button" className="round" aria-label={more} onClick={() => step(1)}>
        <Icon name="plus" size={20} />
      </button>
    </div>
  );
}
