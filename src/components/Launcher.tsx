import { useEffect, useMemo, useRef, useState } from "react";
import { IconLayoutGrid } from "@tabler/icons-react";
import { emitTo, listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errorText, type AppEntry, type AppStatus, type Container, type HubCmd } from "../lib/api";
import { defaults } from "../lib/defaults";
import type { PaletteActions } from "../lib/commands";
import { pushRecent, readRecent } from "../lib/recent";
import { readOpenMode } from "../lib/store";
import { PaletteBody, type GridSection } from "./CommandPalette";

/** Pide algo a la ventana principal y la trae al frente. */
async function toMain(cmd: HubCmd) {
  await api.showMain();
  await emitTo(defaults().uiLabel, "hub-cmd", cmd);
}

/** Abre una app: en su propia ventana (sin pasar por el hub) o, en modo pestañas, dentro del hub. */
function openApp(a: AppEntry) {
  pushRecent(a.id);
  if (readOpenMode() === "window") api.appWindowOpen(a.id, a.url, a.name).catch(() => {});
  else toMain({ type: "openApp", id: a.id });
}

function openAddress(url: string) {
  if (readOpenMode() === "window") api.appWindowOpen(null, url, new URL(url).hostname).catch(() => {});
  else toMain({ type: "openUrl", url });
}

/**
 * Lanzador global (ventana `launcher`): aparece con el atajo de teclado desde cualquier sitio
 * de Windows y se esconde al perder el foco. Sin escribir nada enseña favoritas y recientes.
 */
export function Launcher() {
  const [apps, setApps] = useState<AppEntry[]>([]);
  const [status, setStatus] = useState<Record<string, AppStatus>>({});
  const [containers, setContainers] = useState<Container[] | null>(null);
  const [recent, setRecent] = useState<number[]>([]);
  const [shown, setShown] = useState(0);
  const [error, setError] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  const reload = () => {
    api.listApps().then(setApps).catch((e) => setError(errorText(e)));
    api.getStatus().then(setStatus).catch(() => {});
    api.dockerCached().then(setContainers).catch(() => setContainers(null));
    setRecent(readRecent());
  };

  useEffect(() => {
    reload();
    const un = listen("launcher-show", () => {
      setError("");
      setShown((n) => n + 1);
      reload();
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  // La ventana mide lo mismo que el contenido.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => api.launcherResize(Math.ceil(el.getBoundingClientRect().height)).catch(() => {}));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const grid = useMemo<GridSection[]>(() => {
    const favorites = apps.filter((a) => a.pinned).slice(0, 10);
    const byId = new Map(apps.map((a) => [a.id, a]));
    const recents = recent
      .map((id) => byId.get(id))
      .filter((a): a is AppEntry => !!a && !a.pinned)
      .slice(0, 5);
    if (favorites.length === 0 && recents.length === 0) return [{ title: "Apps", apps: apps.slice(0, 10) }];
    return [
      { title: "Favoritas", apps: favorites },
      { title: "Usadas hace poco", apps: recents },
    ];
  }, [apps, recent]);

  const actions = useMemo<PaletteActions>(
    () => ({
      openApp,
      openUrl: openAddress,
      view: (view) => toMain({ type: "view", view }),
      terminal: (container) => toMain({ type: "terminal", container }),
      scan: () => {
        toMain({ type: "view", view: "discovery" });
        api.runDiscovery().catch(() => {});
      },
      // El resultado llega como notificación de Windows: esta ventana ya se habrá cerrado.
      docker: (name, action) => {
        api.dockerAction(name, action, true).catch(() => {});
      },
    }),
    [],
  );

  return (
    <div ref={rootRef} className="flex max-h-[560px] flex-col overflow-hidden bg-elevated">
      <PaletteBody
        apps={apps}
        containers={containers}
        actions={actions}
        onClose={() => api.launcherHide()}
        resetKey={shown}
        footerHint="Homelab Hub"
        placeholder="Buscar una app o escribir una URL"
        grid={grid}
        status={status}
        onOpenApp={(a, inBrowser) => {
          if (inBrowser) {
            pushRecent(a.id);
            openUrl(a.url).catch(() => {});
          } else openApp(a);
        }}
        gridFooter={
          <>
            <button
              className="flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 font-medium text-fg hover:bg-hover"
              onClick={() => {
                api.launcherHide();
                toMain({ type: "view", view: "home" });
              }}
            >
              <IconLayoutGrid size={15} className="text-muted" />
              Todas las apps
            </button>
            <span className="ml-auto pr-2">
              <span className="kbd">↵</span> abrir · <span className="kbd">Ctrl ↵</span> en el navegador
            </span>
          </>
        }
      />
      {error && <p className="border-t border-line px-4 py-2 text-[12px] text-bad">{error}</p>}
    </div>
  );
}
