import { useEffect, useMemo, useRef, useState } from "react";
import { emitTo, listen } from "@tauri-apps/api/event";
import { api, errorText, type AppEntry, type Container, type HubCmd } from "../lib/api";
import { defaults } from "../lib/defaults";
import type { PaletteActions } from "../lib/commands";
import { PaletteBody } from "./CommandPalette";

/** Pide algo a la ventana principal y la trae al frente. */
async function toMain(cmd: HubCmd) {
  await api.showMain();
  await emitTo(defaults().uiLabel, "hub-cmd", cmd);
}

/**
 * Buscador global (ventana `launcher`): aparece con el atajo de teclado desde cualquier
 * sitio de Windows y se esconde al perder el foco.
 */
export function Launcher() {
  const [apps, setApps] = useState<AppEntry[]>([]);
  const [containers, setContainers] = useState<Container[] | null>(null);
  const [shown, setShown] = useState(0);
  const [error, setError] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  const reload = () => {
    api.listApps().then(setApps).catch((e) => setError(errorText(e)));
    api.dockerCached().then(setContainers).catch(() => setContainers(null));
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

  const actions = useMemo<PaletteActions>(
    () => ({
      openApp: (a) => toMain({ type: "openApp", id: a.id }),
      openUrl: (url) => toMain({ type: "openUrl", url }),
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
      />
      {error && <p className="border-t border-line px-4 py-2 text-[12px] text-bad">{error}</p>}
    </div>
  );
}
