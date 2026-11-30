import { useEffect, useRef, useState } from "react";
import {
  IconArrowLeft,
  IconArrowRight,
  IconExternalLink,
  IconInfoCircle,
  IconPinned,
  IconRefresh,
} from "@tabler/icons-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errorText, normalizeUrl, type Bounds } from "../lib/api";
import { useHub } from "../lib/store";
import { InfoPanel } from "./InfoPanel";

function rectOf(el: HTMLElement): Bounds {
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
}

/**
 * Reserva el hueco donde se pinta el webview nativo de la pestaña activa y lo mantiene
 * sincronizado (posición, tamaño, visibilidad) con la interfaz.
 */
export function WebArea() {
  const active = useHub((s) => s.active);
  const tab = useHub((s) => s.tabs.find((t) => t.id === s.active));
  const overlays = useHub((s) => s.overlays);
  const paletteOpen = useHub((s) => s.paletteOpen);
  const infoOpen = useHub((s) => s.infoOpen);
  const setInfoOpen = useHub((s) => s.setInfoOpen);
  const apps = useHub((s) => s.apps);
  const toast = useHub((s) => s.toast);
  const holeRef = useRef<HTMLDivElement>(null);
  const [address, setAddress] = useState("");
  const [editing, setEditing] = useState(false);

  const hidden = !tab || overlays > 0 || paletteOpen;
  const app = tab?.appId ? apps.find((a) => a.id === tab.appId) : undefined;

  // Mostrar/ocultar/crear el webview.
  useEffect(() => {
    if (hidden || !tab || !holeRef.current) {
      api.tabHideAll().catch(() => {});
      return;
    }
    api.tabOpen(tab.id, tab.url, rectOf(holeRef.current)).catch((e) => toast(errorText(e), "error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, hidden]);

  // Seguir el tamaño del hueco (redimensionar ventana, abrir el panel de info…).
  useEffect(() => {
    const el = holeRef.current;
    if (!el || !tab || hidden) return;
    const ro = new ResizeObserver(() => {
      api.tabSetBounds(tab.id, rectOf(el)).catch(() => {});
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab?.id, hidden]);

  useEffect(() => {
    if (!editing) setAddress(tab?.currentUrl ?? "");
  }, [tab?.currentUrl, editing]);

  if (!tab) return null;

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const u = normalizeUrl(address);
    if (!u) return toast("URL no válida", "error");
    setEditing(false);
    (document.activeElement as HTMLElement | null)?.blur();
    api.tabNavigate(tab.id, u).catch((err) => toast(errorText(err), "error"));
  };

  const pin = async () => {
    try {
      await api.addApp({ name: tab.title === tab.url ? "" : tab.title, url: tab.currentUrl });
      toast("Añadida a la pantalla de inicio");
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line bg-bg px-2">
        <button className="icon-btn" onClick={() => api.tabNav(tab.id, "back")} aria-label="Atrás">
          <IconArrowLeft size={17} />
        </button>
        <button className="icon-btn" onClick={() => api.tabNav(tab.id, "forward")} aria-label="Adelante">
          <IconArrowRight size={17} />
        </button>
        <button className="icon-btn" onClick={() => api.tabNav(tab.id, "reload")} aria-label="Recargar">
          <IconRefresh size={17} />
        </button>
        <form onSubmit={go} className="mx-1 min-w-0 flex-1">
          <input
            className="h-8 w-full rounded-md border border-line bg-card px-3 text-[13px] text-fg outline-none focus:border-accent"
            value={address}
            onFocus={(e) => {
              setEditing(true);
              e.target.select();
            }}
            onBlur={() => setEditing(false)}
            onChange={(e) => setAddress(e.target.value)}
            spellCheck={false}
          />
        </form>
        {!app && (
          <button className="icon-btn" onClick={pin} title="Añadir al inicio" aria-label="Añadir al inicio">
            <IconPinned size={17} />
          </button>
        )}
        <button className="icon-btn" onClick={() => openUrl(tab.currentUrl)} title="Abrir en el navegador" aria-label="Abrir en el navegador">
          <IconExternalLink size={17} />
        </button>
        <button
          className={`icon-btn ${infoOpen ? "bg-accent-soft text-accent" : ""}`}
          onClick={() => setInfoOpen(!infoOpen)}
          title="Información"
          aria-label="Información"
        >
          <IconInfoCircle size={17} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        <div ref={holeRef} className="relative min-w-0 flex-1 bg-panel">
          {hidden && (
            <div className="flex h-full items-center justify-center text-[13px] text-faint">{tab.title}</div>
          )}
        </div>
        {infoOpen && <InfoPanel app={app} url={tab.currentUrl} />}
      </div>
    </div>
  );
}
