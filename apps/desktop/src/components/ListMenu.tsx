import { Popover } from "@base-ui/react/popover";
import { type Library, type Title, createList, keyOf, setListed } from "@orbit/library";
import { type FormEvent, useState } from "react";
import { TEXT_FIELD } from "../lib/device";
import { plural, t } from "../lib/i18n";
import type { LibraryStore } from "../lib/useLibrary";
import { Icon } from "./Icon";

/** Botón para poner un título en una o varias listas, o en una nueva. */
export function ListMenu(props: {
  title: Title;
  library: Library;
  change: LibraryStore["change"];
}) {
  const { title, library, change } = props;
  const [name, setName] = useState("");
  const key = keyOf(title);
  const count = library.lists.filter(({ keys }) => keys.includes(key)).length;

  const create = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    const id = crypto.randomUUID();
    change((current) => setListed(createList(current, id, name), id, title, true));
    setName("");
  };
  return (
    <Popover.Root>
      <Popover.Trigger className="secondary glass">
        <Icon name="list" size={20} />
        {count === 0 ? t("Listas") : plural(count, "En {count} lista", "En {count} listas")}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="floating" sideOffset={8} align="start">
          <Popover.Popup className="popup" aria-label={t("Listas")}>
            {library.lists.map((list) => (
              <label key={list.id} className="popup-item">
                <input
                  type="checkbox"
                  checked={list.keys.includes(key)}
                  onChange={({ target }) =>
                    change((current) => setListed(current, list.id, title, target.checked))
                  }
                />
                {list.name}
              </label>
            ))}
            <form className="popup-form" onSubmit={create}>
              <input
                {...TEXT_FIELD}
                aria-label={t("Nombre de la lista nueva")}
                placeholder={t("Lista nueva")}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <button
                type="submit"
                className="round"
                aria-label={t("Crear la lista")}
                disabled={!name.trim()}
              >
                <Icon name="plus" size={20} />
              </button>
            </form>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
