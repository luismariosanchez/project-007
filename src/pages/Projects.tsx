import { useCallback, useEffect, useState } from "react";
import {
  IconExternalLink,
  IconFileText,
  IconHistory,
  IconKey,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlus,
  IconRefresh,
  IconRocket,
  IconVariable,
} from "@tabler/icons-react";
import { api, errorText, isNotReady, type Project, type ProjectsStatus } from "../lib/api";
import { defaults } from "../lib/defaults";
import { ServerSetup } from "../components/ServerSetup";
import { useHub } from "../lib/store";
import { Modal } from "../components/Modal";
import { LogsDialog } from "../components/LogsDialog";
import { EmptyState, PageHeader } from "../components/PageHeader";
import { EnvDialog } from "../components/EnvDialog";
import { DeployLogDialog } from "../components/DeployLogDialog";
import { NewProjectDialog } from "../components/NewProjectDialog";

function ago(ts: number | null) {
  if (!ts) return "";
  const s = Math.max(0, Math.round(Date.now() / 1000 - ts));
  if (s < 3600) return `hace ${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} d`;
}

function badge(p: Project, deploying: boolean) {
  if (deploying) return { text: "Desplegando", cls: "bg-accent-soft text-accent" };
  if (p.paused) return { text: "Pausado", cls: "bg-hover text-muted" };
  if (p.failed) return { text: "Falló el último build", cls: "bg-bad/15 text-bad" };
  if (p.state === "running") return { text: "En marcha", cls: "bg-ok/15 text-ok" };
  if (p.state === "static") return { text: "Estático", cls: "bg-ok/15 text-ok" };
  if (p.state === "none") return { text: "Sin desplegar", cls: "bg-warn/15 text-warn" };
  return { text: p.state === "exited" ? "Parado" : p.state, cls: "bg-hover text-muted" };
}

export function Projects() {
  const setView = useHub((s) => s.setView);
  const toast = useHub((s) => s.toast);
  const apps = useHub((s) => s.apps);
  const openApp = useHub((s) => s.openApp);
  const openUrl = useHub((s) => s.openUrl);
  const projectDone = useHub((s) => s.projectDone);
  const projectLogs = useHub((s) => s.projectLogs);
  const resetLog = useHub((s) => s.resetProjectLog);

  const [status, setStatus] = useState<ProjectsStatus | null>(null);
  const [error, setError] = useState("");
  const [notReady, setNotReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    | { kind: "new" }
    | { kind: "env"; name: string }
    | { kind: "deploy"; name: string }
    | { kind: "logs"; name: string }
    | { kind: "timer" }
    | null
  >(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotReady(false);
    try {
      setStatus(await api.projectsStatus());
    } catch (e) {
      if (isNotReady(e)) setNotReady(true);
      else setError(errorText(e));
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

  // Refrescar al terminar cualquier despliegue.
  useEffect(() => {
    if (configured) load();
  }, [projectDone, configured, load]);

  const isDeploying = (p: Project) =>
    p.deploying || (projectLogs[p.name] !== undefined && projectLogs[p.name].length > 0 && projectDone[p.name] === undefined);

  const redeploy = (p: Project) => {
    if (!confirm(`¿Volver a construir y desplegar ${p.name} desde ${p.branch}?`)) return;
    resetLog(p.name);
    setDialog({ kind: "deploy", name: p.name });
    api.projectDeploy(p.name).catch((e) => {
      useHub.getState().appendProjectLog(p.name, `✗ ${errorText(e)}`);
      useHub.getState().setProjectDone(p.name, false);
    });
  };

  const toggle = async (p: Project) => {
    if (!p.paused && !confirm(`¿Pausar ${p.name}? Se para el contenedor y no se redesplegará con nuevos commits hasta reanudarlo.`)) return;
    setBusy(p.name);
    try {
      if (p.paused) {
        resetLog(p.name);
        await api.projectResume(p.name);
        toast(`${p.name} reanudado`);
      } else {
        await api.projectPause(p.name);
        toast(`${p.name} pausado`);
      }
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(null);
    }
  };

  const open = (p: Project) => {
    if (!p.url) return;
    const app = apps.find((a) => a.url === p.url);
    if (app) openApp(app);
    else openUrl(p.url, p.name);
  };

  if (configured === false) {
    return (
      <EmptyState
        icon={<IconRocket size={28} stroke={1.75} />}
        title="Conecta tu servidor"
        actions={
          <button className="btn-primary" onClick={() => setView("settings")}>
            Ir a Ajustes
          </button>
        }
      >
        Configura el acceso SSH en Ajustes para gestionar tus proyectos.
      </EmptyState>
    );
  }

  if (notReady) return <ServerSetup onReady={load} />;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 px-8 py-7">
      <PageHeader
        title="Proyectos"
        subtitle={
          status
            ? `${status.projects.length} en ${status.dir}/sites.conf · despliegue automático ${status.timer === "active" ? "activo (cada minuto)" : status.timer || "desconocido"}`
            : "Cargando…"
        }
      >
        <button className="btn" onClick={() => setDialog({ kind: "timer" })} disabled={!status}>
          <IconHistory size={15} />
          Log automático
        </button>
        <button className="btn" onClick={load} disabled={loading}>
          <IconRefresh size={15} className={loading ? "animate-spin" : ""} />
          Actualizar
        </button>
        <button className="btn-primary" onClick={() => setDialog({ kind: "new" })} disabled={!status}>
          <IconPlus size={15} />
          Nuevo proyecto
        </button>
      </PageHeader>

      {error && <p className="alert-bad">{error}</p>}

      {status && status.projects.length === 0 && (
        <EmptyState icon={<IconRocket size={28} stroke={1.75} />} title="Sin proyectos">
          Aún no hay proyectos en sites.conf.
        </EmptyState>
      )}

      <div className="flex flex-col gap-3">
        {status?.projects.map((p) => {
          const deploying = isDeploying(p);
          const b = badge(p, deploying);
          return (
            <div key={p.name} className="surface flex flex-col gap-2.5 px-5 py-4 transition-colors hover:border-line-strong">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-semibold">{p.name}</span>
                <span className={`chip ${b.cls}`}>{b.text}</span>
                {p.hasEnv && (
                  <span className="flex items-center gap-1 rounded bg-hover px-1.5 py-0.5 text-[11px] text-muted" title="Tiene variables de entorno">
                    <IconVariable size={12} /> env
                  </span>
                )}
                {p.hasKey && (
                  <span className="flex items-center gap-1 rounded bg-hover px-1.5 py-0.5 text-[11px] text-muted" title="Usa clave de despliegue propia">
                    <IconKey size={12} /> clave
                  </span>
                )}
                <span className="ml-auto text-[12px] text-faint">
                  {p.mode === "static" ? "estático" : `:${p.mode}`} {p.tsPort ? `→ puerto ${p.tsPort}` : ""}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[12px] text-muted">
                {p.commit ? (
                  <>
                    <code className="rounded bg-hover px-1 text-[11px]">{p.commit}</code>
                    <span className="truncate">{p.subject}</span>
                    <span className="shrink-0 text-faint">
                      · {p.branch} · {ago(p.committedAt)}
                    </span>
                  </>
                ) : (
                  <span className="text-faint">Sin clonar todavía · {p.repo}</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button className="btn" onClick={() => open(p)} disabled={!p.url || p.paused}>
                  <IconExternalLink size={14} /> Abrir
                </button>
                <button className="btn" onClick={() => redeploy(p)} disabled={deploying || p.paused}>
                  <IconRocket size={14} /> Redesplegar
                </button>
                {(deploying || (projectLogs[p.name]?.length ?? 0) > 0) && (
                  <button className="btn" onClick={() => setDialog({ kind: "deploy", name: p.name })}>
                    <IconFileText size={14} /> Ver despliegue
                  </button>
                )}
                {p.mode !== "static" && (
                  <>
                    <button className="btn" onClick={() => setDialog({ kind: "env", name: p.name })}>
                      <IconVariable size={14} /> Variables
                    </button>
                    <button className="btn" onClick={() => setDialog({ kind: "logs", name: p.name })} disabled={p.state === "none"}>
                      <IconFileText size={14} /> Logs
                    </button>
                  </>
                )}
                <button className="btn" onClick={() => toggle(p)} disabled={busy === p.name || deploying}>
                  {p.paused ? <IconPlayerPlay size={14} /> : <IconPlayerPause size={14} />}
                  {p.paused ? "Reanudar" : "Pausar"}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {dialog?.kind === "new" && status && <NewProjectDialog status={status} onClose={() => setDialog(null)} onChanged={load} />}
      {dialog?.kind === "env" && status && <EnvDialog name={dialog.name} dir={status.dir} onClose={() => setDialog(null)} onSaved={load} />}
      {dialog?.kind === "deploy" && <DeployLogDialog name={dialog.name} onClose={() => setDialog(null)} />}
      {dialog?.kind === "logs" && <LogsDialog name={`site-${dialog.name}`} onClose={() => setDialog(null)} />}
      {dialog?.kind === "timer" && <TimerLogDialog unit={status?.timerUnit ?? defaults().timerUnit} onClose={() => setDialog(null)} />}
    </div>
  );
}

function TimerLogDialog({ unit, onClose }: { unit: string; onClose: () => void }) {
  const [text, setText] = useState("Cargando…");
  const load = () => api.projectTimerLog().then((t) => setText(t.trim() || "(sin entradas)")).catch((e) => setText(errorText(e)));
  useEffect(() => {
    load();
  }, []);
  return (
    <Modal title={`Despliegue automático (${unit}.timer)`} onClose={onClose} width={900}>
      <div className="mb-2 flex justify-end">
        <button className="btn" onClick={load}>
          <IconRefresh size={14} /> Actualizar
        </button>
      </div>
      <pre className="h-[60vh] select-text overflow-auto whitespace-pre-wrap break-all rounded-md bg-panel p-3 font-mono text-[12px] leading-relaxed text-muted">
        {text}
      </pre>
    </Modal>
  );
}
