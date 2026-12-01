import { useEffect, useRef, useState, type ReactNode } from "react";
import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errorText, type AppEntry, type AppWindowInfo } from "../lib/api";
import { AppIcon } from "../lib/icons";

const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

/** Icono de trazo (mismos trazos que el diseño). */
function Svg({ size = 16, width = 1.9, fill = false, children }: { size?: number; width?: number; fill?: boolean; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? "currentColor" : "none"}
      stroke={fill ? "none" : "currentColor"}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const I = {
  back: (
    <Svg width={2}>
      <path d="M15 6l-6 6 6 6" />
    </Svg>
  ),
  forward: (
    <Svg width={2}>
      <path d="M9 6l6 6-6 6" />
    </Svg>
  ),
  reload: (
    <Svg size={15} width={2}>
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 5v6h-6" />
    </Svg>
  ),
  hub: (
    <Svg size={15}>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
    </Svg>
  ),
  dots: (
    <Svg size={15} fill>
      <circle cx="6" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="18" cy="12" r="1.6" />
    </Svg>
  ),
  search: (
    <Svg size={15}>
      <circle cx="11" cy="11" r="6" />
      <path d="M20 20l-4.5-4.5" />
    </Svg>
  ),
  copy: (
    <Svg size={15}>
      <rect x="8" y="8" width="11" height="11" rx="2" />
      <path d="M16 8V6a1 1 0 0 0-1-1H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h2" />
    </Svg>
  ),
  external: (
    <Svg size={15}>
      <path d="M14 5h5v5M19 5l-8 8" />
      <path d="M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" />
    </Svg>
  ),
  zoom: (
    <Svg size={15}>
      <circle cx="11" cy="11" r="6" />
      <path d="M20 20l-4.5-4.5M9 11h4" />
    </Svg>
  ),
  star: (
    <Svg size={15}>
      <path d="M12 4l2.5 5.2 5.5.8-4 3.9.9 5.6L12 17l-4.9 2.5.9-5.6-4-3.9 5.5-.8z" />
    </Svg>
  ),
  toTab: (
    <Svg size={15}>
      <path d="M5 12h12M13 6l6 6-6 6" />
    </Svg>
  ),
  close: (
    <Svg size={13} width={2}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  ),
};

/**
 * Barra superior de la ventana propia de una app: navegación, nombre (zona para arrastrar),
 * volver al hub, menú y los botones de la ventana. La web de la app va debajo, en otro webview;
 * mientras el menú está abierto esta barra (transparente) se estira sobre toda la ventana.
 */
export function AppBar() {
  const label = getCurrentWebview().label;
  const webLabel = label.replace(/^appbar-/, "appweb-");
  const win = getCurrentWindow();

  const [info, setInfo] = useState<AppWindowInfo | null>(null);
  const [app, setApp] = useState<AppEntry | undefined>();
  const [url, setUrl] = useState("");
  const [pageTitle, setPageTitle] = useState("");
  const [zoom, setZoom] = useState(1);
  const [menu, setMenu] = useState(false);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const findRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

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
      listen("appweb-find", () => setFinding(true)),
    ];
    // Si la ventana pierde el foco con el menú abierto, se cierra.
    const blur = () => setMenu(false);
    window.addEventListener("blur", blur);
    return () => {
      subs.forEach((p) => p.then((un) => un()));
      window.removeEventListener("blur", blur);
    };
  }, []);

  // Estirar la barra sobre la ventana mientras el menú está abierto.
  useEffect(() => {
    api.appBarExpand(label, menu).catch(() => {});
    if (menu) menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [menu]);

  useEffect(() => {
    if (finding) {
      findRef.current?.focus();
      findRef.current?.select();
    }
  }, [finding]);

  const nav = (action: "back" | "forward" | "reload") => api.tabNav(webLabel, action).catch(() => {});
  const flash = (text: string) => {
    setNote(text);
    setTimeout(() => setNote(""), 1600);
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
  const run = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };

  const toggleFavorite = () => {
    if (!app) return;
    api.updateApp(app.id, { pinned: !app.pinned })
      .then(() => setApp({ ...app, pinned: !app.pinned }))
      .catch((e) => flash(errorText(e)));
  };

  const moveToHub = async () => {
    await emitTo("ui", "hub-cmd", { type: "openTab", url, title: app?.name ?? info?.title ?? url, appId: info?.appId ?? null });
    await api.showMain().catch(() => {});
    win.close();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (menu) return setMenu(false);
        if (finding) return stopFind();
      }
      if (menu && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
        return;
      }
      if (!e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (k === "f") setFinding(true);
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
  const navBtn = "inline-flex size-[30px] shrink-0 items-center justify-center rounded-[7px] text-muted transition-colors hover:bg-hover hover:text-fg";
  const winBtn = "inline-flex h-10 w-[46px] shrink-0 items-center justify-center text-fg/80 transition-colors";

  return (
    <div className="relative h-full">
      {/* Con el menú abierto, el resto de la ventana es una capa invisible que lo cierra al pulsar. */}
      {menu && <div className="absolute inset-0 top-10" onMouseDown={() => setMenu(false)} aria-hidden="true" />}

      <div className="relative flex h-10 select-none items-center border-b border-line bg-panel pl-2">
        <button className={navBtn} onClick={() => nav("back")} aria-label="Atrás" title="Atrás">
          {I.back}
        </button>
        <button className={navBtn} onClick={() => nav("forward")} aria-label="Adelante" title="Adelante">
          {I.forward}
        </button>
        <button className={navBtn} onClick={() => nav("reload")} aria-label="Recargar" title="Recargar (Ctrl+R)">
          {I.reload}
        </button>

        {finding ? (
          <form
            className="mx-auto flex h-7 w-full max-w-[360px] items-center gap-2 rounded-lg bg-hover px-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              api.tabFind(webLabel, query, false).catch(() => {});
            }}
          >
            <span className="text-muted">{I.search}</span>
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
              {I.close}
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

        <button className={navBtn} onClick={() => api.showMain().catch(() => {})} aria-label="Volver a Homelab Hub" title="Volver a Homelab Hub">
          {I.hub}
        </button>
        <button
          className={`${navBtn} mr-1.5 ${menu ? "bg-line text-fg" : ""}`}
          onClick={() => setMenu(!menu)}
          aria-label="Más opciones"
          aria-haspopup="menu"
          aria-expanded={menu}
        >
          {I.dots}
        </button>

        <button className={`${winBtn} hover:bg-hover`} onClick={() => win.minimize()} aria-label="Minimizar">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M0 5h10" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
        <button className={`${winBtn} hover:bg-hover`} onClick={() => win.toggleMaximize()} aria-label="Maximizar">
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <rect x="0.5" y="0.5" width="9" height="9" stroke="currentColor" />
          </svg>
        </button>
        <button className={`${winBtn} hover:bg-[#c42b1c] hover:text-white`} onClick={() => win.close()} aria-label="Cerrar">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M0 0l10 10M10 0L0 10" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>

        {menu && (
          <div
            ref={menuRef}
            role="menu"
            aria-label="Opciones de la ventana"
            className="absolute right-[144px] top-9 z-10 flex w-[250px] animate-pop-in flex-col rounded-[11px] border border-line bg-elevated p-[5px] text-[13px] shadow-pop"
          >
            <MenuItem icon={I.search} label="Buscar en la página" hint="Ctrl F" onClick={run(() => setFinding(true))} />
            <MenuItem
              icon={I.copy}
              label="Copiar enlace"
              onClick={run(() => navigator.clipboard.writeText(url).then(() => flash("Enlace copiado")))}
            />
            <MenuItem icon={I.external} label="Abrir en el navegador" onClick={run(() => openUrl(url).catch(() => {}))} />
            <div className="flex h-[31px] items-center gap-2.5 px-[9px]">
              <span className="text-muted">{I.zoom}</span>
              Zoom
              <span className="ml-auto flex items-center gap-0.5">
                <button className="inline-flex size-6 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg" onClick={() => stepZoom(-1)} aria-label="Reducir">
                  −
                </button>
                <span className="w-[42px] text-center text-[12px] tabular-nums">{Math.round(zoom * 100)} %</span>
                <button className="inline-flex size-6 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg" onClick={() => stepZoom(1)} aria-label="Ampliar">
                  +
                </button>
              </span>
            </div>
            <div className="mx-1.5 my-1 h-px bg-line" />
            {app && (
              <MenuItem icon={I.star} label={app.pinned ? "Quitar de favoritas" : "Añadir a favoritas"} onClick={run(toggleFavorite)} />
            )}
            <MenuItem icon={I.toTab} label="Mover a una pestaña del hub" onClick={run(moveToHub)} />
          </div>
        )}
      </div>
    </div>
  );
}

function MenuItem({ icon, label, hint, onClick }: { icon: ReactNode; label: string; hint?: string; onClick: () => void }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className="group flex h-[31px] w-full items-center gap-2.5 rounded-[7px] px-[9px] text-left text-fg outline-none transition-colors hover:bg-accent-soft focus:bg-accent-soft"
    >
      <span className="text-muted">{icon}</span>
      {label}
      {hint && <span className="ml-auto text-[11px] text-muted">{hint}</span>}
    </button>
  );
}
