import { useEffect, useRef, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { IconEdit, IconExternalLink, IconEyeOff, IconPhoto, IconPlayerPlay, IconStar, IconStarOff } from "@tabler/icons-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errorText, type AppEntry } from "../lib/api";
import { AppIcon } from "../lib/icons";
import { useHub } from "../lib/store";
import { askConfirm } from "./Confirm";

const MENU_W = 224;

/** Icono de app en la tira del inicio: clic para abrir, clic derecho para el menú, arrastrar para ordenar. */
export function AppTile({ app, onEdit, onIcon }: { app: AppEntry; onEdit: (a: AppEntry) => void; onIcon: (a: AppEntry) => void }) {
  const status = useHub((s) => s.status[String(app.id)]);
  const isOpen = useHub((s) => s.openWindows.includes(app.id) || s.tabs.some((t) => t.appId === app.id));
  const openApp = useHub((s) => s.openApp);
  const toast = useHub((s) => s.toast);
  const justAdded = useHub((s) => s.justAdded.includes(app.id));
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const tileRef = useRef<HTMLButtonElement | null>(null);
  const { listeners, attributes, setNodeRef, transform, transition, isDragging } = useSortable({ id: app.id });

  const down = status ? !status.online : false;

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector("button")?.focus();
    const off = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(null);
    const close = () => setMenu(null);
    window.addEventListener("mousedown", off);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("mousedown", off);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  const closeMenu = () => {
    setMenu(null);
    tileRef.current?.focus();
  };

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    setMenu(null);
    try {
      await fn();
      if (ok) toast(ok);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  const hide = async () => {
    setMenu(null);
    const ok = await askConfirm({
      title: `¿Ocultar ${app.name} del inicio?`,
      message:
        app.source === "manual"
          ? undefined
          : "No se volverá a añadir sola. Si cambias de idea, puedes recuperarla en Descubrimiento.",
      confirmLabel: "Ocultar",
      danger: true,
    });
    if (ok) act(() => api.deleteApp(app.id), `${app.name} oculta`);
  };

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging || menu ? 10 : undefined }}
      className="relative"
    >
      <button
        ref={tileRef}
        {...attributes}
        {...listeners}
        onClick={() => openApp(app)}
        onContextMenu={(e) => {
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          // Con teclado (tecla Menú) no hay coordenadas: el menú sale bajo el icono.
          const x = e.clientX || r.left + r.width / 2;
          const y = e.clientY || r.bottom;
          setMenu({ x: Math.min(x, window.innerWidth - MENU_W - 8), y: Math.min(y, window.innerHeight - 270) });
        }}
        aria-label={`${app.name}${down ? ", sin conexión" : ""}${isOpen ? ", abierta" : ""}`}
        title={app.name}
        className={`flex w-full flex-col items-center gap-1.5 rounded-[14px] px-1 pb-1.5 pt-2 transition-colors hover:bg-line/60 ${
          menu || isDragging ? "bg-line/60" : ""
        } ${isDragging ? "shadow-pop" : ""}`}
      >
        <span className="relative">
          <span className={`block ${down ? "opacity-45 grayscale" : ""} ${justAdded ? "animate-tile-in rounded-[15px]" : ""}`}>
            <AppIcon app={app} size={52} solid />
          </span>
          {down && <span className="absolute -right-1 -top-1 size-3.5 rounded-full border-2 border-hover bg-bad" aria-hidden="true" />}
          {(app.isNew || justAdded) && !down && (
            <span className="absolute -right-1 -top-1 size-3.5 rounded-full border-2 border-hover bg-accent" aria-hidden="true" />
          )}
        </span>
        <span className="max-w-full truncate text-[12px] font-medium">{app.name}</span>
        {down && <span className="-mt-1.5 text-[11px] font-semibold text-bad">Sin conexión</span>}
        {isOpen && !down && <span className="-mt-1 size-1 rounded-full bg-faint" aria-hidden="true" />}
      </button>

      {menu && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Opciones de ${app.name}`}
          className="fixed z-50 flex animate-pop-in flex-col rounded-[11px] border border-line bg-elevated p-[5px] text-[13px] shadow-pop"
          style={{ left: menu.x, top: menu.y, width: MENU_W }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              closeMenu();
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
              const i = items.indexOf(document.activeElement as HTMLButtonElement);
              items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
            }
          }}
        >
          <MenuItem icon={<IconPlayerPlay size={15} />} label="Abrir" onClick={() => (setMenu(null), openApp(app))} />
          <MenuItem icon={<IconExternalLink size={15} />} label="Abrir en el navegador" onClick={() => act(() => openUrl(app.url))} />
          <MenuItem
            icon={app.pinned ? <IconStarOff size={15} /> : <IconStar size={15} />}
            label={app.pinned ? "Quitar de favoritas" : "Añadir a favoritas"}
            onClick={() => act(() => api.updateApp(app.id, { pinned: !app.pinned }))}
          />
          <div className="mx-1.5 my-1 h-px bg-line" />
          <MenuItem
            icon={<IconPhoto size={15} />}
            label="Cambiar icono…"
            onClick={() => {
              setMenu(null);
              onIcon(app);
            }}
          />
          <MenuItem
            icon={<IconEdit size={15} />}
            label="Nombre y etiqueta…"
            onClick={() => {
              setMenu(null);
              onEdit(app);
            }}
          />
          <div className="mx-1.5 my-1 h-px bg-line" />
          <MenuItem icon={<IconEyeOff size={15} />} label="Ocultar" danger onClick={hide} />
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className={`flex h-[30px] w-full items-center gap-2.5 rounded-[7px] px-2.5 text-left outline-none transition-colors ${
        danger ? "text-bad hover:bg-bad/10 focus:bg-bad/10" : "text-fg hover:bg-accent hover:text-white focus:bg-accent focus:text-white"
      }`}
    >
      <span className="opacity-70">{icon}</span>
      {label}
    </button>
  );
}
