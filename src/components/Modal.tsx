import { useEffect, useRef, type ReactNode } from "react";
import { IconX } from "@tabler/icons-react";
import { useHub } from "../lib/store";

/** Mientras haya un modal abierto se ocultan los webviews nativos (que siempre quedan por encima del HTML). */
function useOverlay(open: boolean) {
  const push = useHub((s) => s.pushOverlay);
  const pop = useHub((s) => s.popOverlay);
  useEffect(() => {
    if (!open) return;
    push();
    return () => pop();
  }, [open, push, pop]);
}

/** Modales abiertos, del de abajo al de arriba: Escape solo cierra el de arriba. */
const stack: object[] = [];

export function Modal({
  title,
  onClose,
  children,
  width = 460,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}) {
  useOverlay(true);
  const me = useRef({}).current;
  useEffect(() => {
    stack.push(me);
    return () => {
      stack.splice(stack.indexOf(me), 1);
    };
  }, [me]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && stack[stack.length - 1] === me && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, me]);
  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in items-center justify-center bg-black/55 p-6 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div
        className="flex max-h-full w-full animate-pop-in flex-col overflow-hidden rounded-2xl bg-elevated shadow-pop"
        style={{ maxWidth: width }}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="font-display text-[16px] font-semibold">{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar">
            <IconX size={16} />
          </button>
        </div>
        <div className="min-h-0 overflow-auto p-5">{children}</div>
      </div>
    </div>
  );
}
