import { t } from "../lib/i18n";
import { Icon } from "./Icon";

export function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="back round large glass" aria-label={t("Volver")} onClick={onClick}>
      <Icon name="back" size={26} />
    </button>
  );
}
