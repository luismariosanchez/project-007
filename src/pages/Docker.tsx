import { useCallback, useEffect, useState } from "react";
import {
  IconBrandDocker,
  IconExternalLink,
  IconFileText,
  IconPlayerPlay,
  IconPlayerStop,
  IconRefresh,
  IconRotateClockwise,
  IconTerminal2,
} from "@tabler/icons-react";
import { api, errorText, type Container } from "../lib/api";
import { useHub } from "../lib/store";
import { LogsDialog } from "../components/LogsDialog";
import { EmptyState, PageHeader } from "../components/PageHeader";

export function Docker() {
  const apps = useHub((s) => s.apps);
  const openApp = useHub((s) => s.openApp);
  const setView = useHub((s) => s.setView);
  const openTerminal = useHub((s) => s.openTerminal);
  const toast = useHub((s) => s.toast);
  const [list, setList] = useState<Container[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [logsFor, setLogsFor] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setList(await api.dockerList());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    api.getSettings().then((s) => {
      const ok = s.sshTarget.trim().length > 0;
      setConfigured(ok);
      if (ok) load();
    });
  }, [load]);

  const action = async (c: Container, a: "restart" | "start" | "stop") => {
    const verbs = { restart: "reiniciar", start: "iniciar", stop: "parar" };
    if (a !== "start" && !confirm(`¿Seguro que quieres ${verbs[a]} ${c.name}?`)) return;
    setBusy(c.name);
    try {
      await api.dockerAction(c.name, a);
      toast(`${c.name}: hecho`);
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(null);
    }
  };

  if (configured === false) {
    return (
      <EmptyState
        icon={<IconBrandDocker size={28} stroke={1.75} />}
        title="Conecta tu servidor Docker"
        actions={
          <button className="btn-primary" onClick={() => setView("settings")}>
            Ir a Ajustes
          </button>
        }
      >
        El hub se conecta por SSH (a través de Tailscale) y ejecuta <code className="kbd">docker ps</code>. Indica el destino SSH, p. ej.{" "}
        <code className="kbd">usuario@mi-servidor</code>, en Ajustes.
      </EmptyState>
    );
  }

  const running = list?.filter((c) => c.state === "running").length ?? 0;

  return (
    <div className="mx-auto flex max-w-[1040px] flex-col gap-5 px-8 py-6">
      <PageHeader title="Contenedores" subtitle={list ? `${running} en marcha de ${list.length}` : "Cargando…"}>
        <button className="btn" onClick={() => openTerminal()} title="Abrir una terminal SSH en el servidor">
          <IconTerminal2 size={15} />
          Terminal del servidor
        </button>
        <button className="btn" onClick={load} disabled={loading}>
          <IconRefresh size={15} className={loading ? "animate-spin" : ""} />
          Actualizar
        </button>
      </PageHeader>
      {error && <p className="alert-bad">{error}</p>}
      {list && (
        <div className="list">
          {list.map((c) => {
            const app = apps.find((a) => a.container === c.name);
            const on = c.state === "running";
            return (
              <div key={c.id} className="flex items-center gap-3 list-row">
                <span className={`h-2 w-2 shrink-0 rounded-full ${on ? "bg-ok" : "bg-faint"}`} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{c.name}</div>
                  <div className="truncate text-[12px] text-faint" title={c.image}>
                    {c.image} · {c.status}
                  </div>
                </div>
                <div className="hidden gap-1 md:flex">
                  {c.ports.slice(0, 4).map((p) => (
                    <span key={p} className="rounded bg-hover px-1.5 py-0.5 text-[11px] text-muted">
                      :{p}
                    </span>
                  ))}
                </div>
                <div className="flex items-center">
                  {app && (
                    <button className="icon-btn" title="Abrir" aria-label="Abrir" onClick={() => openApp(app)}>
                      <IconExternalLink size={16} />
                    </button>
                  )}
                  {on && (
                    <button className="icon-btn" title="Terminal dentro del contenedor" aria-label="Terminal" onClick={() => openTerminal(c.name)}>
                      <IconTerminal2 size={16} />
                    </button>
                  )}
                  <button className="icon-btn" title="Logs" aria-label="Logs" onClick={() => setLogsFor(c.name)}>
                    <IconFileText size={16} />
                  </button>
                  {on ? (
                    <>
                      <button className="icon-btn" title="Reiniciar" aria-label="Reiniciar" disabled={busy === c.name} onClick={() => action(c, "restart")}>
                        <IconRotateClockwise size={16} />
                      </button>
                      <button className="icon-btn" title="Parar" aria-label="Parar" disabled={busy === c.name} onClick={() => action(c, "stop")}>
                        <IconPlayerStop size={16} />
                      </button>
                    </>
                  ) : (
                    <button className="icon-btn" title="Iniciar" aria-label="Iniciar" disabled={busy === c.name} onClick={() => action(c, "start")}>
                      <IconPlayerPlay size={16} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {logsFor && <LogsDialog name={logsFor} onClose={() => setLogsFor(null)} />}
    </div>
  );
}
