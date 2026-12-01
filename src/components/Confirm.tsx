import { useEffect, useRef } from "react";
import { create } from "zustand";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useHub } from "../lib/store";

export type ConfirmOptions = {
  title: string;
  message?: string;
  /** Texto del botón principal (por defecto «Aceptar»). */
  confirmLabel?: string;
  /** Texto del botón secundario (por defecto «Cancelar»). */
  cancelLabel?: string;
  /** Acción destructiva: botón principal en rojo. */
  danger?: boolean;
};

type Pending = ConfirmOptions & { resolve: (v: boolean | null) => void };

const useConfirmStore = create<{ pending: Pending | null }>(() => ({ pending: null }));

/**
 * Sustituto de `window.confirm` con el estilo de la app.
 * Devuelve true (botón principal), false (botón secundario) o null (cerrado con Esc o clic fuera).
 */
export function askConfirm(opts: ConfirmOptions): Promise<boolean | null> {
  return new Promise((resolve) => {
    useConfirmStore.getState().pending?.resolve(null);
    useConfirmStore.setState({ pending: { ...opts, resolve } });
  });
}

/** Se monta una vez en App: pinta el diálogo de confirmación cuando hay uno pendiente. */
export function ConfirmHost() {
  const pending = useConfirmStore((s) => s.pending);
  return pending ? <ConfirmDialog key={pending.title + (pending.message ?? "")} {...pending} /> : null;
}

function ConfirmDialog({ title, message, confirmLabel = "Aceptar", cancelLabel = "Cancelar", danger, resolve }: Pending) {
  const push = useHub((s) => s.pushOverlay);
  const pop = useHub((s) => s.popOverlay);
  const okRef = useRef<HTMLButtonElement>(null);

  const done = (v: boolean | null) => {
    useConfirmStore.setState({ pending: null });
    resolve(v);
  };

  useEffect(() => {
    // Oculta los webviews nativos mientras el diálogo esté abierto (quedan por encima del HTML).
    push();
    const prev = document.activeElement as HTMLElement | null;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        done(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      pop();
      prev?.focus?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[70] flex animate-fade-in items-center justify-center bg-black/55 p-6 backdrop-blur-[2px]"
      onMouseDown={() => done(null)}
    >
      <div
        className="w-full max-w-[400px] animate-pop-in rounded-2xl bg-elevated p-5 shadow-pop"
        onMouseDown={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={message ? "confirm-msg" : undefined}
      >
        <div className="flex items-start gap-3">
          {danger && (
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-bad/12 text-bad">
              <IconAlertTriangle size={18} />
            </span>
          )}
          <div className="min-w-0">
            <h2 id="confirm-title" className="font-display text-[15px] font-semibold leading-snug">
              {title}
            </h2>
            {message && (
              <p id="confirm-msg" className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-muted">
                {message}
              </p>
            )}
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn" onClick={() => done(false)}>
            {cancelLabel}
          </button>
          <button
            ref={okRef}
            className={danger ? "btn-primary !bg-bad" : "btn-primary"}
            onClick={() => done(true)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
