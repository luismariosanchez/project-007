import { useEffect, useMemo, useRef, useState } from "react";
import { emitTo, listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errorText, type AppEntry, type AppStatus, type Container, type HubCmd } from "../lib/api";
import { defaults } from "../lib/defaults";
import type { PaletteActions } from "../lib/commands";
import { pushRecent, readRecent } from "../lib/recent";
import { readOpenMode } from "../lib/store";
import { PaletteBody, launcherSections } from "./CommandPalette";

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

  const grid = useMemo(() => launcherSections(apps, recent), [apps, recent]);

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
    // Margen transparente alrededor para la sombra; la tarjeta lleva las esquinas de 16 px del diseño.
    <div ref={rootRef} className="p-3">
      <div className="flex max-h-[560px] flex-col overflow-hidden rounded-2xl border border-line bg-elevated shadow-[0_12px_32px_-8px_#0f172a59,0_2px_6px_#0f172a1a]">
        <PaletteBody
          apps={apps}
          containers={containers}
          actions={actions}
          onClose={() => api.launcherHide()}
          resetKey={shown}
          grid={grid}
          status={status}
          onOpenApp={(a, inBrowser) => {
            if (inBrowser) {
              pushRecent(a.id);
              openUrl(a.url).catch(() => {});
            } else openApp(a);
          }}
          onAllApps={() => toMain({ type: "view", view: "home" })}
        />
        {error && <p className="border-t border-line px-4 py-2 text-[12px] text-bad">{error}</p>}
      </div>
    </div>
  );
}
