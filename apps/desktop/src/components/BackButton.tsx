import { Icon } from "./Icon";

export function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="back" onClick={onClick}>
      <Icon name="back" size={20} />
      Volver
    </button>
  );
}
