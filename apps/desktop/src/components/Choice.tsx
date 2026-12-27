import { Select } from "@base-ui/react/select";
import { Icon } from "./Icon";

/** Lista desplegable con el aspecto de Orbit. */
export function Choice(props: {
  label: string;
  /** `null` si aún no se elige nada. */
  value: string | null;
  options: { value: string; name: string }[];
  onChange: (value: string) => void;
  /** Lo que se lee mientras no se elige nada. */
  placeholder?: string;
}) {
  const { label, value, options, onChange } = props;
  return (
    <Select.Root
      value={value}
      items={options.map((option) => ({ value: option.value, label: option.name }))}
      onValueChange={(next) => next !== null && onChange(next)}
    >
      <Select.Trigger className="choice" aria-label={label}>
        <Select.Value placeholder={props.placeholder} />
        <Icon name="down" size={18} />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner className="floating" sideOffset={8} alignItemWithTrigger={false}>
          <Select.Popup className="popup">
            {options.map((option) => (
              <Select.Item key={option.value} value={option.value} className="popup-item">
                <Select.ItemText>{option.name}</Select.ItemText>
                <Select.ItemIndicator>
                  <Icon name="check" size={18} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
