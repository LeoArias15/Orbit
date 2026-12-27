import { Popover } from "@base-ui/react/popover";
import { useState } from "react";
import { updates as backend } from "../lib/backend";
import { ON_TV } from "../lib/device";
import { errorText } from "../lib/errorText";
import { fileSize } from "../lib/format";
import { t } from "../lib/i18n";
import type { Updates } from "../lib/useUpdates";

/** Botón de la barra que aparece cuando hay una versión nueva, con su aviso. */
export function UpdateButton({ updates }: { updates: Updates }) {
  const { update, stage, open, setOpen } = updates;
  if (!update) return null;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="update-button">
        <span className="update-dot" aria-hidden="true" />
        {stage.step === "installed"
          ? t("Reiniciar")
          : stage.step === "pending"
            ? t("Actualizar")
            : t("Actualizando")}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="floating" sideOffset={14} align="end">
          {/* Se despliega solo: no debe quitar el foco de donde se escribe. */}
          <Popover.Popup className="popup update" initialFocus={false}>
            <Notice updates={updates} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Notice({ updates }: { updates: Updates }) {
  const { current, update, stage, error, setOpen, install } = updates;
  if (!update) return null;
  if (stage.step === "installed") {
    return (
      <>
        <Popover.Title>{t("Orbit {version} está instalada", { version: update.version })}</Popover.Title>
        <p className="muted">{t("Reinicia Orbit para empezar a usarla.")}</p>
        <div className="update-actions">
          <button type="button" className="primary" onClick={() => void backend.restart()}>
            {t("Reiniciar Orbit")}
          </button>
          <button type="button" className="secondary plain" onClick={() => setOpen(false)}>
            {t("Después")}
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <Popover.Title>
        {t("Hay una versión nueva: Orbit {version}", { version: update.version })}
      </Popover.Title>
      <p className="muted small">
        {t("Tienes la {current}. Pesa {size}.", {
          current: current ?? "",
          size: fileSize(update.bytes),
        })}
      </p>
      <Notes markdown={update.notes} />
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
      {stage.step === "pending" ? (
        <div className="update-actions">
          <button type="button" className="primary" onClick={() => void install()}>
            {t("Actualizar")}
          </button>
          <button type="button" className="secondary plain" onClick={() => setOpen(false)}>
            {t("Después")}
          </button>
        </div>
      ) : (
        <div className="update-progress" role="status">
          <progress
            aria-label={t("Descarga")}
            max={100}
            value={stage.step === "downloading" ? stage.percent : 100}
          />
          <p className="small">
            {stage.step === "downloading"
              ? t("Descargando. Puedes seguir usando Orbit.")
              : t(
                  ON_TV
                    ? "Confirma la instalación en la ventana de tu tele."
                    : "Instalando. Tu sistema te pide la contraseña.",
                )}
          </p>
        </div>
      )}
    </>
  );
}

/** Las novedades de una versión: párrafos, puntos y negritas. */
function Notes({ markdown }: { markdown: string }) {
  // Lo que sigue explica cómo instalar desde la terminal, y aquí sobra.
  const lines = markdown
    .split(/^## Instalar/m)[0]!
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  return (
    <div className="update-notes small">
      {lines.map((line, index) => (
        <p key={index} data-point={line.startsWith("- ") || undefined}>
          {line
            .replace(/^(- |#+ )/, "")
            .split("**")
            .map((text, part) => (part % 2 ? <strong key={part}>{text}</strong> : text))}
        </p>
      ))}
    </div>
  );
}

/** Versión abierta, con un botón para buscar otra sin esperar. */
export function UpdateCheck({ updates }: { updates: Updates }) {
  const { current, update, check, setOpen } = updates;
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const look = async () => {
    setBusy(true);
    setMessage(undefined);
    try {
      if (await check()) setOpen(true);
      else setMessage(t("Tienes la más reciente."));
    } catch (reason) {
      setMessage(errorText(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <p className="hint muted" role="status">
      Orbit {current}.{" "}
      {update ? (
        <button type="button" className="link" onClick={() => setOpen(true)}>
          {t("Hay una versión nueva")}
        </button>
      ) : (
        <button type="button" className="link" disabled={busy} onClick={() => void look()}>
          {busy ? t("Buscando…") : t("Buscar actualizaciones")}
        </button>
      )}{" "}
      {message}
    </p>
  );
}
