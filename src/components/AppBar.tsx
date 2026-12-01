import { useEffect, useRef, useState } from "react";
import {
  IconArrowLeft,
  IconArrowRight,
  IconDots,
  IconLayoutGrid,
  IconLoader2,
  IconMinus,
  IconRefresh,
  IconSearch,
  IconSquare,
  IconX,
} from "@tabler/icons-react";
import { listen } from "@tauri-apps/api/event";
import { LogicalPosition } from "@tauri-apps/api/dpi";
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errorText, type AppEntry, type AppWindowInfo } from "../lib/api";
import { AppIcon } from "../lib/icons";

const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

/**
 * Barra superior de la ventana propia de una app: navegación, nombre (zona para arrastrar),
 * volver al hub, menú y los botones de la ventana. La web de la app va debajo, en otro webview.
 */
export function AppBar() {
  const label = getCurrentWebview().label;
  const webLabel = label.replace(/^appbar-/, "appweb-");
  const win = getCurrentWindow();

  const [info, setInfo] = useState<AppWindowInfo | null>(null);
  const [app, setApp] = useState<AppEntry | undefined>();
  const [url, setUrl] = useState("");
  const [pageTitle, setPageTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const findRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    api.appWindowInfo(label)
      .then((i) => {
        setInfo(i);
        setUrl(i.url);
        if (i.appId !== null) api.listApps().then((list) => setApp(list.find((a) => a.id === i.appId)));
      })
      .catch(() => {});
    const subs = [
      listen<string>("appweb-url", (e) => setUrl(e.payload)),
      listen<string>("appweb-title", (e) => setPageTitle(e.payload)),
      listen<boolean>("appweb-loading", (e) => setLoading(e.payload)),
      listen("appweb-find", () => startFind()),
    ];
    return () => subs.forEach((p) => p.then((un) => un()));
  }, []);

  useEffect(() => {
    if (finding) findRef.current?.focus();
  }, [finding]);

  const nav = (action: "back" | "forward" | "reload") => api.tabNav(webLabel, action).catch(() => {});
  const flash = (text: string) => {
    setNote(text);
    setTimeout(() => setNote(""), 1600);
  };

  const startFind = () => {
    setFinding(true);
    findRef.current?.select();
  };
  const stopFind = () => {
    setFinding(false);
    setQuery("");
    api.tabFind(webLabel, "").catch(() => {});
  };

  const setZoomLevel = (z: number) => {
    setZoom(z);
    api.appWindowZoom(label, z).catch(() => {});
  };
  const stepZoom = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= zoom - 0.001);
    setZoomLevel(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? 4 : i) + dir))]);
  };

  const showMenu = async () => {
    const items: (MenuItem | Submenu | PredefinedMenuItem)[] = [
      await MenuItem.new({ text: "Buscar en la página\tCtrl+F", action: startFind }),
      await MenuItem.new({
        text: "Copiar enlace",
        action: () => navigator.clipboard.writeText(url).then(() => flash("Enlace copiado")),
      }),
      await MenuItem.new({ text: "Abrir en el navegador", action: () => openUrl(url).catch(() => {}) }),
      await Submenu.new({
        text: `Zoom (${Math.round(zoom * 100)} %)`,
        items: [
          await MenuItem.new({ text: "Ampliar", action: () => stepZoom(1) }),
          await MenuItem.new({ text: "Reducir", action: () => stepZoom(-1) }),
          await MenuItem.new({ text: "Tamaño normal", action: () => setZoomLevel(1) }),
        ],
      }),
    ];
    if (app) {
      items.push(
        await PredefinedMenuItem.new({ item: "Separator" }),
        await MenuItem.new({
          text: app.pinned ? "Quitar de favoritas" : "Añadir a favoritas",
          action: () =>
            api
              .updateApp(app.id, { pinned: !app.pinned })
              .then(() => setApp({ ...app, pinned: !app.pinned }))
              .catch((e) => flash(errorText(e))),
        }),
      );
    }
    const menu = await Menu.new({ items });
    const r = menuRef.current?.getBoundingClientRect();
    await menu.popup(r ? new LogicalPosition(r.right - 220, r.bottom + 4) : undefined);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && finding) return stopFind();
      if (!e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (k === "f") startFind();
      else if (k === "w") win.close();
      else if (k === "r") nav("reload");
      else if (k === "+" || k === "=") stepZoom(1);
      else if (k === "-") stepZoom(-1);
      else if (k === "0") setZoomLevel(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const name = app?.name ?? info?.title ?? "";
  const title = info?.appId === null && pageTitle ? pageTitle : name;
  const iconBtn =
    "inline-flex size-[30px] shrink-0 items-center justify-center rounded-[7px] text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40";

  return (
    <div className="flex h-10 select-none items-center border-b border-line bg-panel pl-2">
      <button className={iconBtn} onClick={() => nav("back")} aria-label="Atrás" title="Atrás">
        <IconArrowLeft size={16} stroke={2} />
      </button>
      <button className={iconBtn} onClick={() => nav("forward")} aria-label="Adelante" title="Adelante">
        <IconArrowRight size={16} stroke={2} />
      </button>
      <button className={iconBtn} onClick={() => nav("reload")} aria-label="Recargar" title="Recargar (Ctrl+R)">
        {loading ? <IconLoader2 size={15} className="animate-spin" /> : <IconRefresh size={15} stroke={2} />}
      </button>

      {finding ? (
        <form
          className="mx-auto flex h-7 w-full max-w-[360px] items-center gap-2 rounded-lg bg-hover px-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            api.tabFind(webLabel, query, false).catch(() => {});
          }}
        >
          <IconSearch size={14} className="shrink-0 text-muted" aria-hidden="true" />
          <input
            ref={findRef}
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint"
            placeholder="Buscar en la página"
            aria-label="Buscar en la página"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.shiftKey) {
                e.preventDefault();
                api.tabFind(webLabel, query, true).catch(() => {});
              }
            }}
          />
          <button type="button" className="text-muted hover:text-fg" onClick={stopFind} aria-label="Cerrar búsqueda">
            <IconX size={13} />
          </button>
        </form>
      ) : (
        <div data-tauri-drag-region className="flex h-full min-w-0 flex-1 items-center justify-center gap-2 px-3">
          {name && (
            <span className="pointer-events-none">
              <AppIcon app={app ?? { name, iconData: null, iconKey: null, category: "" }} size={18} solid />
            </span>
          )}
          <span className="pointer-events-none truncate font-semibold">{note || title}</span>
        </div>
      )}

      <button className={iconBtn} onClick={() => api.showMain().catch(() => {})} aria-label="Volver a Homelab Hub" title="Volver a Homelab Hub">
        <IconLayoutGrid size={15} stroke={2} />
      </button>
      <button ref={menuRef} className={`${iconBtn} mr-1`} onClick={showMenu} aria-label="Más opciones" title="Más opciones">
        <IconDots size={16} stroke={2} />
      </button>

      <button className="inline-flex h-10 w-[46px] items-center justify-center text-fg/80 hover:bg-hover" onClick={() => win.minimize()} aria-label="Minimizar">
        <IconMinus size={14} stroke={1.5} />
      </button>
      <button className="inline-flex h-10 w-[46px] items-center justify-center text-fg/80 hover:bg-hover" onClick={() => win.toggleMaximize()} aria-label="Maximizar">
        <IconSquare size={12} stroke={1.5} />
      </button>
      <button className="inline-flex h-10 w-[46px] items-center justify-center text-fg/80 hover:bg-[#c42b1c] hover:text-white" onClick={() => win.close()} aria-label="Cerrar">
        <IconX size={15} stroke={1.5} />
      </button>
    </div>
  );
}
