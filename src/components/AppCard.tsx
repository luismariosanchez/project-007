import { useEffect, useRef, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  IconDots,
  IconEdit,
  IconExternalLink,
  IconPin,
  IconPinnedOff,
  IconStarFilled,
  IconTrash,
} from "@tabler/icons-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errorText, hostLabel, type AppEntry } from "../lib/api";
import { AppIcon } from "../lib/icons";
import { useHub } from "../lib/store";

export function AppCard({ app, onEdit }: { app: AppEntry; onEdit: (a: AppEntry) => void }) {
  const status = useHub((s) => s.status[String(app.id)]);
  const openApp = useHub((s) => s.openApp);
  const toast = useHub((s) => s.toast);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: app.id });

  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    window.addEventListener("mousedown", off);
    return () => window.removeEventListener("mousedown", off);
  }, [menu]);

  const down = status && !status.online;
  const statusChip = !status ? (
    <span className="chip bg-hover text-faint">
      <span className="dot bg-faint" /> …
    </span>
  ) : status.online ? (
    <span className="chip bg-ok/12 text-ok" title="En línea">
      <span className="dot dot-ok h-1.5 w-1.5" />
      {status.latencyMs != null ? `${status.latencyMs} ms` : "En línea"}
    </span>
  ) : (
    <span className="chip bg-bad/12 text-bad" title="Sin respuesta">
      <span className="dot h-1.5 w-1.5 bg-bad" /> Caída
    </span>
  );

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
      {...attributes}
      {...listeners}
      onClick={() => openApp(app)}
      className={`group relative flex cursor-pointer flex-col gap-3 rounded-xl border bg-card p-3.5 shadow-card transition-[border-color,box-shadow,translate] duration-150 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-pop ${
        app.isNew ? "border-accent/60 ring-2 ring-accent-soft" : "border-line"
      } ${isDragging ? "opacity-90 shadow-pop" : ""} ${down ? "opacity-80" : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <AppIcon app={app} size={40} />
        <div className="flex items-center gap-1.5">
          {app.isNew && <span className="chip bg-accent text-white">Nuevo</span>}
          {app.pinned && <IconStarFilled size={13} className="text-warn" aria-label="Favorita" />}
        </div>
      </div>
      <div className="min-w-0">
        <div className="truncate text-[14px] font-semibold">{app.name}</div>
        <div className="mt-0.5 truncate text-[12px] text-faint">{hostLabel(app.url)}</div>
      </div>
      <div className="flex items-center justify-between">
        {statusChip}
        <div ref={menuRef} className="relative">
          <button
            className={`icon-btn h-7 w-7 ${menu ? "bg-hover text-fg opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setMenu(!menu);
            }}
            aria-label="Opciones"
            aria-expanded={menu}
          >
            <IconDots size={16} />
          </button>
          {menu && (
            <div
              className="absolute right-0 top-8 z-20 w-52 origin-top-right animate-pop-in rounded-xl border border-line bg-elevated p-1 text-[13px] shadow-pop"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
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
