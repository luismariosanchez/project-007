import { IconAlertCircle, IconCircleCheck, IconX } from "@tabler/icons-react";
import { useHub } from "../lib/store";

export function Toasts() {
  const toasts = useHub((s) => s.toasts);
  const active = useHub((s) => s.active);
  const dismiss = useHub((s) => s.dismissToast);
  // Sobre una pestaña web el webview nativo taparía el aviso, así que se muestra encima de la barra de pestañas.
  return (
    <div
      className={`pointer-events-none fixed z-[60] flex flex-col gap-2 ${
        active === "home" ? "bottom-5 right-5" : "left-1/2 top-2 -translate-x-1/2"
      }`}
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const err = t.kind === "error";
        const actions = t.actions ?? [];
        return (
          <div
            key={t.id}
            className={`flex max-w-md animate-slide-up items-start gap-2.5 rounded-xl bg-elevated py-2.5 pl-3.5 text-[13px] text-fg shadow-pop ${
              actions.length ? "pointer-events-auto pr-1.5" : "pr-3.5"
            }`}
          >
            {err ? (
              <IconAlertCircle size={17} className="mt-px shrink-0 text-bad" />
            ) : (
              <IconCircleCheck size={17} className="mt-px shrink-0 text-ok" />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className={`select-text ${err ? "text-bad" : ""}`}>{t.text}</span>
              {actions.length > 0 && (
                <div className="-ml-2 flex flex-wrap gap-0.5">
                  {actions.map((a) => (
                    <button
                      key={a.label}
                      className="rounded-md px-2 py-0.5 text-[12.5px] font-semibold text-accent hover:bg-hover"
                      onClick={() => {
                        dismiss(t.id);
                        a.run();
                      }}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {actions.length > 0 && (
              <button className="icon-btn -my-1 size-7 shrink-0" onClick={() => dismiss(t.id)} aria-label="Cerrar aviso">
                <IconX size={13} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
