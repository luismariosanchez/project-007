import { IconAlertCircle, IconCircleCheck } from "@tabler/icons-react";
import { useHub } from "../lib/store";

export function Toasts() {
  const toasts = useHub((s) => s.toasts);
  const active = useHub((s) => s.active);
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
        return (
          <div
            key={t.id}
            className="flex max-w-sm animate-slide-up items-start gap-2.5 rounded-xl bg-elevated px-3.5 py-2.5 text-[13px] text-fg shadow-pop"
          >
            {err ? (
              <IconAlertCircle size={17} className="mt-px shrink-0 text-bad" />
            ) : (
              <IconCircleCheck size={17} className="mt-px shrink-0 text-ok" />
            )}
            <span className={`select-text ${err ? "text-bad" : ""}`}>{t.text}</span>
          </div>
        );
      })}
    </div>
  );
}
