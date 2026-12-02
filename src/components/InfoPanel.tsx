import { useCallback, useEffect, useState } from "react";
import { IconFileText, IconRefresh, IconRotateClockwise } from "@tabler/icons-react";
import { api, errorText, type AppEntry, type Stats } from "../lib/api";
import { AppIcon } from "../lib/icons";
import { useHub } from "../lib/store";
import { askConfirm } from "./Confirm";
import { LogsDialog } from "./LogsDialog";

const SOURCE: Record<string, string> = { manual: "Añadida a mano", scan: "Escaneo de red", docker: "Contenedor Docker" };

export function InfoPanel({ app, url }: { app?: AppEntry; url: string }) {
  const status = useHub((s) => (app ? s.status[String(app.id)] : undefined));
  const toast = useHub((s) => s.toast);
  const [stats, setStats] = useState<Stats | null>(null);
  const [statsError, setStatsError] = useState("");
  const [logsFor, setLogsFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadStats = useCallback(() => {
    if (!app?.container) return;
    setStatsError("");
    api.dockerStats(app.container).then(setStats).catch((e) => setStatsError(errorText(e)));
  }, [app?.container]);

  useEffect(() => {
    setStats(null);
    loadStats();
  }, [loadStats]);

  const restart = async () => {
    if (!app?.container) return;
    if (!(await askConfirm({ title: `¿Reiniciar el contenedor ${app.container}?`, confirmLabel: "Reiniciar" }))) return;
    setBusy(true);
    try {
      await api.dockerAction(app.container, "restart");
      toast(`${app.container} reiniciado`);
      loadStats();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const row = (k: string, v: React.ReactNode) => (
    <div className="flex justify-between gap-3 text-[12px]">
      <span className="text-faint">{k}</span>
      <span className="truncate text-right text-muted">{v}</span>
    </div>
  );

  return (
    <aside className="flex w-64 shrink-0 flex-col gap-4 overflow-auto border-l border-line bg-card p-4">
      {app ? (
        <>
          <div className="flex items-center gap-3">
            <AppIcon app={app} size={36} />
            <div className="min-w-0">
              <div className="truncate font-medium">{app.name}</div>
              <div className="text-[12px] text-faint">{app.category}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[13px]">
            <span className={`h-2 w-2 rounded-full ${status ? (status.online ? "bg-ok" : "bg-bad") : "bg-faint"}`} />
            {status ? (status.online ? `En línea · ${status.latencyMs} ms` : "Sin respuesta") : "Comprobando…"}
          </div>
          <div className="flex flex-col gap-1.5">
            {row("Origen", SOURCE[app.source] ?? app.source)}
            {row("Host", app.host ?? "-")}
            {row("Puerto", app.port ?? "-")}
            {app.container && row("Contenedor", app.container)}
            {app.image && row("Imagen", <span title={app.image}>{app.image}</span>)}
          </div>
          {app.container && (
            <div className="flex flex-col gap-2 border-t border-line pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-muted">Recursos</span>
                <button className="icon-btn h-6 w-6" onClick={loadStats} aria-label="Actualizar">
                  <IconRefresh size={14} />
                </button>
              </div>
              {statsError ? (
                <p className="text-[12px] text-bad">{statsError}</p>
              ) : stats ? (
                <div className="flex flex-col gap-1.5">
                  {row("CPU", stats.cpu)}
                  {row("Memoria", stats.mem)}
                  {row("Red", stats.net)}
                  {row("Estado", stats.status)}
                </div>
              ) : (
                <p className="text-[12px] text-faint">Cargando…</p>
              )}
              <div className="mt-1 flex flex-wrap gap-2">
                <button className="btn" onClick={restart} disabled={busy}>
                  <IconRotateClockwise size={14} />
                  Reiniciar
                </button>
                <button className="btn" onClick={() => setLogsFor(app.container)}>
                  <IconFileText size={14} />
                  Logs
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="flex flex-col gap-2 text-[13px]">
          <div className="font-medium">Página suelta</div>
          <p className="break-all text-faint">{url}</p>
          <p className="text-faint">Usa el botón de chincheta para añadirla a la pantalla de inicio.</p>
        </div>
      )}
      {logsFor && <LogsDialog name={logsFor} onClose={() => setLogsFor(null)} />}
    </aside>
  );
}
