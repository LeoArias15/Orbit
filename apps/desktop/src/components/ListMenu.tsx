import { type Library, type Title, createList, keyOf, setListed } from "@orbit/library";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { LibraryStore } from "../lib/useLibrary";
import { Icon } from "./Icon";

/** Botón para poner un título en una o varias listas, o en una nueva. */
export function ListMenu(props: {
  title: Title;
  library: Library;
  change: LibraryStore["change"];
}) {
  const { title, library, change } = props;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const key = keyOf(title);
  const count = library.lists.filter(({ keys }) => keys.includes(key)).length;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const create = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    const id = crypto.randomUUID();
    change((current) => setListed(createList(current, id, name), id, title, true));
    setName("");
  };
  return (
    <div className="list-menu" ref={container}>
      <button
        type="button"
        className="secondary"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="list" size={20} />
        {count === 0 ? "Agregar a una lista" : count === 1 ? "En 1 lista" : `En ${count} listas`}
      </button>
      {open && (
        <div className="popover" role="group" aria-label="Listas">
          {library.lists.map((list) => (
            <label key={list.id}>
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
          <form onSubmit={create}>
            <input
              aria-label="Nombre de la lista nueva"
              placeholder="Lista nueva"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus={library.lists.length === 0}
            />
            <button type="submit" className="icon" aria-label="Crear la lista" disabled={!name.trim()}>
              <Icon name="plus" size={20} />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
