import type { Addon } from "@orbit/addons";
import {
  type Entry,
  type Library,
  type List,
  type Viewing,
  deleteList,
  forgetViewings,
  genreNames,
  keyOf,
  listEntries,
  ratedEntries,
  renameList,
  resumePoint,
  savedEntries,
  setListed,
  viewedEntries,
} from "@orbit/library";
import { type FormEvent, type ReactNode, useState } from "react";
import type { Open } from "../App";
import { BackButton } from "../components/BackButton";
import { Icon } from "../components/Icon";
import { Poster, TitleCard } from "../components/Poster";
import { Ring } from "../components/Ring";
import { Ambient, type Art } from "../components/Scene";
import { Segments } from "../components/Segments";
import { clock, dayName, remaining } from "../lib/format";
import { savedTitleView } from "../lib/titles";
import type { LibraryStore } from "../lib/useLibrary";

type Tab = "saved" | "history" | "ratings" | "lists";

interface PageProps {
  library: Library;
  change: LibraryStore["change"];
  openEntry: (entry: Entry) => void;
}

export function LibraryPage(props: {
  addons: Addon[];
  library: Library;
  change: LibraryStore["change"];
  art: Art;
  open: Open;
}) {
  const { addons, library, change, art, open } = props;
  const [tab, setTab] = useState<Tab>("saved");
  const [listId, setListId] = useState<string>();
  const list = library.lists.find(({ id }) => id === listId);
  const page: PageProps = {
    library,
    change,
    openEntry: (entry) => open(savedTitleView(entry.title, addons)),
  };

  if (list) {
    return (
      <>
        <Ambient art={art} />
        <ListPage key={list.id} list={list} back={() => setListId(undefined)} {...page} />
      </>
    );
  }

  const saved = savedEntries(library);
  const viewed = viewedEntries(library);
  const rated = ratedEntries(library);
  const tabs: { value: Tab; name: string; count: number }[] = [
    { value: "saved", name: "Por ver", count: saved.length },
    { value: "history", name: "Historial", count: viewed.length },
    { value: "ratings", name: "Calificaciones", count: rated.length },
    { value: "lists", name: "Listas", count: library.lists.length },
  ];
  return (
    <>
      <Ambient art={art} />
      <header className="page-header">
        <h1>Tu biblioteca</h1>
        <Segments label="Secciones" value={tab} options={tabs} onChange={setTab} />
        <button type="button" className="secondary glass" onClick={() => open({ page: "year" })}>
          <Icon name="year" size={20} />
          Tu año
        </button>
      </header>
      {tab === "saved" && (
        <Entries
          entries={saved}
          openEntry={page.openEntry}
          empty="Lo que agregues a «Por ver» desde su ficha aparece aquí."
        />
      )}
      {tab === "history" && <History entries={viewed} {...page} />}
      {tab === "ratings" && (
        <Entries
          entries={rated}
          openEntry={page.openEntry}
          note={({ rating }) => `Le pusiste ${rating}`}
          empty="Califica un título del 1 al 10 en su ficha y aparece aquí."
        />
      )}
      {tab === "lists" && <Lists open={setListId} library={library} />}
    </>
  );
}

function Entries(props: {
  entries: Entry[];
  openEntry: (entry: Entry) => void;
  note?: (entry: Entry) => ReactNode;
  empty: string;
}) {
  if (props.entries.length === 0) return <p className="muted block">{props.empty}</p>;
  return (
    <div className="grid">
      {props.entries.map((entry) => (
        <TitleCard
          key={keyOf(entry.title)}
          meta={entry.title}
          note={props.note?.(entry)}
          onOpen={() => props.openEntry(entry)}
        />
      ))}
    </div>
  );
}

function viewingText(viewing: Viewing): string {
  if (viewing.finished) return viewing.episode ? "Episodio visto" : "Vista completa";
  return resumePoint(viewing) === undefined
    ? "Sin empezar"
    : `Vas en ${clock(viewing.position)} · ${remaining(viewing).toLowerCase()}`;
}

function History({ entries, change, openEntry }: PageProps & { entries: Entry[] }) {
  if (entries.length === 0) {
    return <p className="muted block">Lo que veas en Orbit aparece aquí.</p>;
  }
  const now = new Date();
  const days = Map.groupBy(entries, ({ viewings }) => dayName(new Date(viewings[0]!.at), now));
  return [...days].map(([day, seen]) => (
    <section key={day} className="panel glass">
      <h2>{day}</h2>
      <ul className="history">
        {seen.map((entry) => {
          const { title, rating } = entry;
          const viewing = entry.viewings[0]!;
          return (
            <li key={keyOf(title)}>
              <button type="button" className="history-title" onClick={() => openEntry(entry)}>
                <Poster meta={title} />
                <span>
                  <strong>{title.name}</strong>
                  <span className="muted small">
                    {viewing.episode ??
                      [title.releaseInfo, genreNames(title.genres)[0]].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
              <span className="history-progress">
                {viewing.finished ? (
                  <Icon name="done" size={26} />
                ) : (
                  <Ring progress={viewing.position / viewing.duration} size={30} line={3} />
                )}
                {viewingText(viewing)}
              </span>
              <span className="history-rating">
                {rating && (
                  <>
                    <strong>{rating}</strong> <span className="muted small">/10</span>
                  </>
                )}
              </span>
              <button
                type="button"
                className="round"
                aria-label={`Quitar ${title.name} del historial`}
                title="Quitar del historial"
                onClick={() => change((library) => forgetViewings(library, title))}
              >
                <Icon name="close" size={20} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  ));
}

const countText = (count: number) => `${count} ${count === 1 ? "título" : "títulos"}`;

function Lists({ library, open }: { library: Library; open: (id: string) => void }) {
  if (library.lists.length === 0) {
    return (
      <p className="muted block">
        Crea tu primera lista desde la ficha de un título, con «Agregar a una lista».
      </p>
    );
  }
  return (
    <div className="lists">
      {library.lists.map((list) => (
        <button key={list.id} type="button" className="glass" onClick={() => open(list.id)}>
          <span className="covers">
            {listEntries(library, list)
              .slice(0, 3)
              .map(({ title }) => (
                <Poster key={keyOf(title)} meta={{ ...title, posterShape: "poster" }} />
              ))}
          </span>
          <strong>{list.name}</strong>
          <span className="muted small">{countText(list.keys.length)}</span>
        </button>
      ))}
    </div>
  );
}

function ListPage(props: PageProps & { list: List; back: () => void }) {
  const { list, library, change, openEntry, back } = props;
  const [name, setName] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const entries = listEntries(library, list);

  const rename = (event: FormEvent) => {
    event.preventDefault();
    if (name?.trim()) change((current) => renameList(current, list.id, name));
    setName(undefined);
  };
  return (
    <>
      <BackButton onClick={back} />
      {name === undefined ? (
        <h1>{list.name}</h1>
      ) : (
        <form className="form-row" onSubmit={rename}>
          <input
            aria-label="Nombre de la lista"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
          <button type="submit" className="primary" disabled={!name.trim()}>
            Guardar
          </button>
        </form>
      )}
      <p className="muted">{countText(entries.length)}</p>
      <div className="actions">
        {deleting ? (
          <>
            <span>¿Eliminar la lista «{list.name}»? Los títulos siguen en tus demás secciones.</span>
            <button
              type="button"
              className="danger"
              onClick={() => {
                change((current) => deleteList(current, list.id));
                back();
              }}
            >
              Eliminar
            </button>
            <button type="button" className="secondary glass" onClick={() => setDeleting(false)}>
              Cancelar
            </button>
          </>
        ) : (
          <>
            <button type="button" className="secondary glass" onClick={() => setName(list.name)}>
              Cambiar nombre
            </button>
            <button type="button" className="secondary glass" onClick={() => setDeleting(true)}>
              Eliminar lista
            </button>
          </>
        )}
      </div>
      {entries.length === 0 && (
        <p className="muted block">Agrega títulos desde su ficha.</p>
      )}
      <div className="grid">
        {entries.map((entry) => (
          <div key={keyOf(entry.title)}>
            <TitleCard meta={entry.title} onOpen={() => openEntry(entry)} />
            <button
              type="button"
              className="link small"
              aria-label={`Quitar ${entry.title.name} de la lista`}
              onClick={() => change((current) => setListed(current, list.id, entry.title, false))}
            >
              Quitar
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
