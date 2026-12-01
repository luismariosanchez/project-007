import { useEffect, useRef, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  IconDots,
  IconEdit,
  IconExternalLink,
  IconPin,
  IconPinnedOff,
  IconTrash,
} from "@tabler/icons-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errorText, hostLabel, type AppEntry } from "../lib/api";
import { AppIcon } from "../lib/icons";
import { useHub } from "../lib/store";

export function AppRow({ app, onEdit }: { app: AppEntry; onEdit: (a: AppEntry) => void }) {
  const status = useHub((s) => s.status[String(app.id)]);
  const openApp = useHub((s) => s.openApp);
  const toast = useHub((s) => s.toast);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: app.id });

  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    window.addEventListener("mousedown", off);
    return () => window.removeEventListener("mousedown", off);
  }, [menu]);

  const statusLabel = !status ? "Pendiente" : status.online ? "En línea" : "Caída";
  const statusText = status?.online && status.latencyMs != null ? `${status.latencyMs} ms` : statusLabel;

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    setMenu(false);
    try {
      await fn();
      if (ok) toast(ok);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging || menu ? 10 : undefined }}
      className={`relative flex items-center gap-3 bg-card pr-5 first:rounded-t-[inherit] last:rounded-b-[inherit] not-first:before:absolute not-first:before:inset-x-4 not-first:before:top-0 not-first:before:h-px not-first:before:bg-line hover:bg-hover/55 focus-within:bg-hover/55 ${isDragging ? "rounded-xl shadow-pop before:hidden" : ""}`}
    >
      <button
        ref={setActivatorNodeRef}
        {...listeners}
        onClick={() => openApp(app)}
        className="flex min-w-0 flex-1 items-center gap-4 py-3.5 pl-6 pr-2 text-left focus-visible:-outline-offset-2"
      >
        <AppIcon app={app} size={48} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-display text-[17px] font-semibold tracking-[-0.01em]">{app.name}</span>
          <span className="block truncate text-[14px] text-muted">{hostLabel(app.url)}</span>
        </span>
        {app.isNew && <span className="chip bg-accent-soft text-accent">Nueva</span>}
        <span
          className={`flex w-24 shrink-0 items-center gap-2 text-[15px] tabular-nums ${status && !status.online ? "font-medium text-bad" : "text-muted"}`}
          title={statusLabel}
        >
          <span className={`size-2.5 rounded-full ${!status ? "bg-faint" : status.online ? "bg-ok" : "bg-bad"}`} aria-hidden="true" />
          {statusText !== statusLabel && <span className="sr-only">{statusLabel}, </span>}
          {statusText}
        </span>
      </button>
      <div
        ref={menuRef}
        className="relative"
        onKeyDown={(e) => {
          if (e.key === "Escape" && menu) {
            e.stopPropagation();
            setMenu(false);
            menuButtonRef.current?.focus();
          }
        }}
      >
        <button
          ref={menuButtonRef}
          className={`icon-btn ${menu ? "bg-hover text-fg" : ""}`}
          onClick={() => setMenu(!menu)}
          aria-label={`Opciones de ${app.name}`}
          aria-expanded={menu}
        >
          <IconDots size={20} stroke={2.5} />
        </button>
        {menu && (
          <div className="absolute right-0 top-full z-20 w-52 origin-top-right animate-pop-in rounded-xl border border-line bg-elevated p-1 text-[13px] shadow-pop">
            <MenuItem icon={<IconExternalLink size={15} />} label="Abrir en el navegador" onClick={() => act(() => openUrl(app.url))} />
            <MenuItem
              icon={app.pinned ? <IconPinnedOff size={15} /> : <IconPin size={15} />}
              label={app.pinned ? "Quitar de favoritas" : "Añadir a favoritas"}
              onClick={() => act(() => api.updateApp(app.id, { pinned: !app.pinned }))}
            />
            <MenuItem
              icon={<IconEdit size={15} />}
              label="Editar"
              onClick={() => {
                setMenu(false);
                onEdit(app);
              }}
            />
            <div className="my-1 h-px bg-line" />
            <MenuItem
              icon={<IconTrash size={15} />}
              label="Quitar del inicio"
              danger
              onClick={() => {
                const msg =
                  app.source === "manual"
                    ? `¿Quitar ${app.name} del inicio?`
                    : `¿Quitar ${app.name}? No se volverá a añadir sola (puedes restaurarla en Descubrimiento).`;
                if (confirm(msg)) act(() => api.deleteApp(app.id), `${app.name} quitada`);
                else setMenu(false);
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function MenuItem({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
        danger ? "text-bad hover:bg-bad/10" : "text-fg hover:bg-hover"
      }`}
    >
      <span className={danger ? "" : "text-muted"}>{icon}</span>
      {label}
    </button>
  );
}
