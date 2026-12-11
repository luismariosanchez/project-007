import { useCallback, useEffect, useState } from "react";
import {
  IconAlertTriangle,
  IconChevronLeft,
  IconExternalLink,
  IconHistory,
  IconPlus,
  IconRefresh,
  IconRocket,
} from "@tabler/icons-react";
import { api, errorText, isNotReady, type DeployRecord, type Project, type ProjectsStatus } from "../lib/api";
import { defaults } from "../lib/defaults";
import { ago } from "../lib/format";
import { AppIcon } from "../lib/icons";
import { ServerSetup } from "../components/ServerSetup";
import { useHub } from "../lib/store";
import { askConfirm } from "../components/Confirm";
import { Modal } from "../components/Modal";
import { LogsDialog } from "../components/LogsDialog";
import { EmptyState } from "../components/PageHeader";
import { TopBarActions } from "../components/TopBar";
import { EnvDialog } from "../components/EnvDialog";
import { ProjectDeploys, stepLabel } from "../components/ProjectDeploys";
import { DeleteProjectDialog } from "../components/DeleteProjectDialog";
import { NewProjectDialog } from "../components/NewProjectDialog";
import { Group, LinkRow, Row, StatusChip, Switch, type Tone } from "../components/Grouped";
import { addKnownApp, removeFromApps } from "../lib/appActions";

/** Estado del proyecto contado en lenguaje normal. */
function statusOf(p: Project, deploying: boolean): { text: string; tone: Tone } {
  if (deploying) return { text: "Publicando", tone: "busy" };
  if (p.paused) return { text: "En pausa", tone: "off" };
  if (p.state === "running") return { text: "Contenedor en marcha", tone: "ok" };
  if (p.state === "static") return { text: "Archivos publicados", tone: "ok" };
  if (p.state === "none") return { text: "Sin publicar", tone: "warn" };
  if (p.state === "exited") return { text: "Apagado", tone: "off" };
  return { text: p.state, tone: "off" };
}

function ProjectIssues({ project: p }: { project: Project }) {
  return (
    <>
      {p.repoError && <p className="text-warn">Consulta del repositorio · {p.repoError}</p>}
      {p.failed && (
        <p className="alert-bad">
          Error al publicar{p.failureStep && ` · ${stepLabel(p.failureStep, p.mode === "static")}`}
          {p.failureReason && ` · ${p.failureReason}`}
        </p>
      )}
      {p.failureStep === "legacy" && (
        <p className="text-warn">El script anterior guardó un error de origen desconocido. Consulta el historial del servidor.</p>
      )}
    </>
  );
}

function whenOf(p: Project, deploying: boolean, lastOk?: DeployRecord): string {
  if (deploying) return "Publicando la última versión…";
  if (p.paused) return "No se publican cambios nuevos";
  if (lastOk) return `Publicado ${ago(lastOk.start + lastOk.duration)}`;
  if (!p.commit) return "Todavía no se ha descargado de GitHub";
  return `Último cambio ${ago(p.committedAt)}`;
}

/** Misma clave que usa el backend para reconocer una app por su dirección ("host:puerto"). */
function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase()}:${u.port || (u.protocol === "https:" ? 443 : 80)}`;
  } catch {
    return null;
  }
}

const iconFor = (p: Project) => ({ name: p.name, iconData: null, iconKey: null, category: "" });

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
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    | { kind: "new" }
    | { kind: "env"; name: string }
    | { kind: "logs"; name: string }
    | { kind: "timer" }
    | { kind: "delete"; project: Project }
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

  // Historial de publicaciones del proyecto abierto (null = cargando).
  const [history, setHistory] = useState<DeployRecord[] | null>(null);
  const supported = status?.deployFeatures.includes("history") ?? false;
  const loadHistory = useCallback(async (name: string) => {
    try {
      setHistory(await api.projectHistory(name));
    } catch {
      setHistory([]);
    }
  }, []);
  useEffect(() => {
    setHistory(null);
    if (selected && supported) loadHistory(selected);
  }, [selected, supported, loadHistory]);
  // Al terminar una publicación del proyecto abierto, traer la nueva.
  const doneOfSelected = selected ? projectDone[selected] : undefined;
  useEffect(() => {
    if (selected && supported && doneOfSelected !== undefined) loadHistory(selected);
  }, [doneOfSelected, selected, supported, loadHistory]);

  // Si el timer está publicando en el servidor, ir mirando hasta que acabe.
  const serverBusy = status?.projects.some((p) => p.deploying && projectLogs[p.name] === undefined) ?? false;
  useEffect(() => {
    if (!serverBusy) return;
    const t = setTimeout(() => {
      load();
      if (selected && supported) loadHistory(selected);
    }, 5000);
    return () => clearTimeout(t);
  }, [serverBusy, status, load, selected, supported, loadHistory]);

  const [updatingScript, setUpdatingScript] = useState(false);
  const updateScript = async () => {
    const ok = await askConfirm({
      title: "¿Actualizar deploy.sh?",
      message:
        "Se actualizan el script de publicación y la configuración de Caddy que usa el hub. Se guarda una copia de los archivos que cambien en backups/.",
      confirmLabel: "Actualizar",
    });
    if (!ok) return;
    setUpdatingScript(true);
    try {
      await api.projectUpdateDeployScript();
      toast("deploy.sh actualizado");
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setUpdatingScript(false);
    }
  };

  const [togglingAuto, setTogglingAuto] = useState(false);
  const toggleAuto = async (p: Project, on: boolean) => {
    setTogglingAuto(true);
    try {
      await api.projectSetAuto(p.name, on);
      toast(on ? `${p.name} se publicará solo al subir cambios` : `${p.name} solo se publicará cuando pulses «Publicar de nuevo»`);
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setTogglingAuto(false);
    }
  };

  const onDeleted = async (p: Project) => {
    setDialog(null);
    setSelected(null);
    const app = appOf(p);
    if (app) {
      try {
        await api.deleteApp(app.id);
        await useHub.getState().loadApps();
      } catch {
        /* Si falla, la app queda en el inicio y se puede quitar a mano. */
      }
    }
    toast(`${p.name} eliminado`);
    await load();
  };

  const isDeploying = (p: Project) =>
    p.deploying || (projectLogs[p.name] !== undefined && projectLogs[p.name].length > 0 && projectDone[p.name] === undefined);

  const redeploy = async (p: Project) => {
    const ok = await askConfirm({
      title: `¿Volver a publicar ${p.name}?`,
      message: `Se publicará con lo último de la rama ${p.branch}.`,
      confirmLabel: "Publicar",
    });
    if (!ok) return;
    resetLog(p.name);
    api.projectDeploy(p.name).catch((e) => {
      useHub.getState().appendProjectLog(p.name, `✗ ${errorText(e)}`);
      useHub.getState().setProjectDone(p.name, false);
      toast(errorText(e), "error");
    });
  };

  const togglePause = async (p: Project) => {
    if (
      !p.paused &&
      !(await askConfirm({
        title: `¿Pausar ${p.name}?`,
        message: "Se apaga y no se publicarán cambios nuevos hasta que lo reanudes.",
        confirmLabel: "Pausar",
        danger: true,
      }))
    )
      return;
    setBusy(p.name);
    try {
      if (p.paused) {
        resetLog(p.name);
        await api.projectResume(p.name);
        toast(`${p.name} reanudado`);
      } else {
        await api.projectPause(p.name);
        toast(`${p.name} en pausa`);
      }
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(null);
    }
  };

  const appOf = (p: Project) => {
    if (!p.url) return undefined;
    const o = originOf(p.url);
    return apps.find((a) => a.url === p.url || (o !== null && a.origin === o));
  };

  const [togglingApps, setTogglingApps] = useState(false);
  const toggleInApps = async (p: Project, on: boolean) => {
    if (!p.url) return;
    setTogglingApps(true);
    const app = appOf(p);
    if (on && !app) {
      await addKnownApp({
        name: p.name,
        url: p.url,
        source: p.mode === "static" ? "manual" : "docker",
        container: p.mode === "static" ? null : `site-${p.name}`,
      });
    } else if (!on && app) {
      await removeFromApps(app, `${p.name} ya no sale en Apps.`);
    }
    setTogglingApps(false);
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
        Indica en Ajustes a qué servidor conectarte para publicar tus webs desde GitHub.
      </EmptyState>
    );
  }

  if (notReady) return <ServerSetup onReady={load} />;

  const projects = status?.projects ?? [];
  const current = selected ? projects.find((p) => p.name === selected) : undefined;
  const issues = projects.filter((p) => (p.failed || p.repoError || p.failureStep === "legacy") && !isDeploying(p));

  const actions = (
    <TopBarActions>
      <button className="icon-btn" onClick={load} disabled={loading} aria-label="Actualizar" title="Actualizar">
        <IconRefresh size={16} className={loading ? "animate-spin" : ""} />
      </button>
      <button className="btn" onClick={() => setDialog({ kind: "timer" })} disabled={!status}>
        <IconHistory size={14} />
        Historial
      </button>
      <button className="btn-primary" onClick={() => setDialog({ kind: "new" })} disabled={!status}>
        <IconPlus size={14} stroke={2.25} />
        Nuevo proyecto
      </button>
    </TopBarActions>
  );

  const dialogs = (
    <>
      {dialog?.kind === "new" && status && <NewProjectDialog status={status} onClose={() => setDialog(null)} onChanged={load} />}
      {dialog?.kind === "env" && status && <EnvDialog name={dialog.name} dir={status.dir} onClose={() => setDialog(null)} onSaved={load} />}
      {dialog?.kind === "logs" && <LogsDialog name={`site-${dialog.name}`} onClose={() => setDialog(null)} />}
      {dialog?.kind === "timer" && <TimerLogDialog unit={status?.timerUnit ?? defaults().timerUnit} onClose={() => setDialog(null)} />}
      {dialog?.kind === "delete" && (
        <DeleteProjectDialog project={dialog.project} onClose={() => setDialog(null)} onDeleted={() => onDeleted(dialog.project)} />
      )}
    </>
  );

  /* ---------- Detalle de un proyecto ---------- */
  if (current) {
    const p = current;
    const deploying = isDeploying(p);
    const st = statusOf(p, deploying);
    const isStatic = p.mode === "static";
    const live = (projectLogs[p.name]?.length ?? 0) > 0 && projectDone[p.name] === undefined;
    const lastOk = history?.find((r) => r.ok);
    return (
      <div className="mx-auto flex max-w-[1040px] flex-col gap-6 px-8 pb-10 pt-4">
        {actions}
        <button className="-ml-1 flex items-center gap-0.5 self-start rounded-lg py-1 pr-2 font-medium text-accent hover:bg-hover" onClick={() => setSelected(null)}>
          <IconChevronLeft size={17} stroke={2.2} />
          Proyectos
        </button>

        <header className="flex flex-wrap items-center gap-4">
          <AppIcon app={iconFor(p)} size={64} solid />
          <div className="min-w-[200px] flex-1">
            <h1 className="font-display text-[24px] font-semibold tracking-[-0.026em]">{p.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <StatusChip tone={st.tone}>{st.text}</StatusChip>
              <span className="text-muted">{whenOf(p, deploying, lastOk)}</span>
            </div>
          </div>
          <button className="btn" onClick={() => redeploy(p)} disabled={deploying || p.paused}>
            <IconRefresh size={14} />
            Publicar de nuevo
          </button>
          <button className="btn-primary" onClick={() => open(p)} disabled={!p.url || p.paused}>
            <IconExternalLink size={14} />
            Abrir web
          </button>
        </header>

        {error && <p className="alert-bad">{error}</p>}
        {!deploying && <ProjectIssues project={p} />}

        <div className="grid items-start gap-6 [grid-template-columns:repeat(auto-fit,minmax(340px,1fr))]">
          <div className="flex flex-col gap-6">
            <Group title="Información">
              <Row label="Dirección">
                {p.url ? (
                  <button className="truncate text-accent hover:underline" onClick={() => open(p)}>
                    {p.url.replace(/^https?:\/\//, "")}
                  </button>
                ) : (
                  <span className="text-muted">Todavía no tiene</span>
                )}
              </Row>
              <Row label="Repositorio">
                <span className="truncate text-muted">
                  {p.repo} · {p.branch}
                </span>
              </Row>
              <Row label="Último cambio">
                <span className="truncate text-muted">{p.commit ? `«${p.subject}»` : "—"}</span>
              </Row>
              <Row label="Tipo">
                <span className="text-muted">{isStatic ? "Web estática" : `App con Docker${p.tsPort ? ` · puerto ${p.tsPort}` : ""}`}</span>
              </Row>
            </Group>

            <Group title="Configuración">
                <Row
                  label="Publicar solo al subir cambios"
                  sub={
                    !status?.deployFeatures.includes("auto")
                      ? "Actualiza deploy.sh para poder cambiarlo"
                      : p.auto
                        ? "Cada vez que subes cambios a GitHub se publica sola"
                        : "Solo se publica cuando pulsas «Publicar de nuevo»"
                  }
                  htmlFor="project-auto"
                >
                  <Switch
                    id="project-auto"
                    checked={p.auto}
                    onChange={(v) => toggleAuto(p, v)}
                    disabled={togglingAuto || p.paused || !status?.deployFeatures.includes("auto")}
                  />
                </Row>
                {p.url && (
                  <Row label="Mostrar en Apps" sub="Aparece en el inicio con su icono, como las demás apps" htmlFor="project-in-apps">
                    <Switch id="project-in-apps" checked={!!appOf(p)} onChange={(v) => toggleInApps(p, v)} disabled={togglingApps} />
                  </Row>
                )}
                {!isStatic && (
                  <>
                    <LinkRow label="Variables de entorno" value={p.hasEnv ? "Definidas" : "Ninguna"} onClick={() => setDialog({ kind: "env", name: p.name })} />
                    <LinkRow label="Registros de la app" onClick={() => setDialog({ kind: "logs", name: p.name })} disabled={p.state === "none"} />
                    <LinkRow label="Ver su contenedor" value={`site-${p.name}`} onClick={() => setView("docker")} />
                  </>
                )}
              </Group>

            <Group>
              <button
                className="flex min-h-11 w-full items-center px-3.5 text-left transition-colors enabled:hover:bg-hover/60 disabled:opacity-45"
                onClick={() => togglePause(p)}
                disabled={busy === p.name || deploying}
              >
                {p.paused ? "Reanudar proyecto" : "Pausar proyecto"}
              </button>
              <button
                className="flex min-h-11 w-full items-center px-3.5 text-left text-bad transition-colors enabled:hover:bg-hover/60 disabled:opacity-45"
                onClick={() => setDialog({ kind: "delete", project: p })}
                disabled={busy === p.name || deploying}
              >
                Eliminar proyecto…
              </button>
            </Group>
          </div>

          <ProjectDeploys
            project={p}
            history={supported ? history : []}
            live={live}
            supported={supported}
            updateAvailable={!status?.deployFeatures.includes("repo_status")}
            onUpdateScript={updateScript}
            updatingScript={updatingScript}
            onShowTimer={() => setDialog({ kind: "timer" })}
          />
        </div>
        {dialogs}
      </div>
    );
  }

  /* ---------- Lista de proyectos ---------- */
  return (
    <div className="mx-auto flex max-w-[1040px] flex-col gap-5 px-8 py-6">
      {actions}
      <header>
        <h1 className="page-title">Proyectos</h1>
        <p className="mt-1 text-muted">
          Webs que se publican solas cada vez que subes cambios a GitHub.
          {status && status.timer !== "active" && <span className="text-warn"> La publicación automática está desactivada en el servidor.</span>}
        </p>
      </header>

      {error && <p className="alert-bad">{error}</p>}

      {issues.map((p) => (
        <div key={p.name} className={`flex min-h-10 items-center gap-2.5 rounded-[11px] py-1 pl-3.5 pr-1.5 ${p.failed ? "bg-bad/10 text-bad" : "bg-warn/10 text-warn"}`}>
          <IconAlertTriangle size={16} className="shrink-0" aria-hidden="true" />
          <span className="flex-1">
            <span className="font-semibold">{p.name}</span>
            {p.failed && ` · Error al publicar${p.failureStep ? ` · ${stepLabel(p.failureStep, p.mode === "static")}` : ""}`}
            {p.repoError && " · Error al consultar el repositorio"}
            {p.failureStep === "legacy" && " · Error antiguo de origen desconocido"}
          </span>
          <button className="btn border-transparent bg-transparent font-semibold hover:bg-card" onClick={() => setSelected(p.name)}>
            Ver qué pasó
          </button>
        </div>
      ))}

      {status && projects.length === 0 && (
        <EmptyState icon={<IconRocket size={28} stroke={1.75} />} title="Sin proyectos todavía">
          Crea uno a partir de un repositorio de GitHub y se publicará solo con cada cambio.
        </EmptyState>
      )}

      <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
        {projects.map((p) => {
          const deploying = isDeploying(p);
          const st = statusOf(p, deploying);
          return (
            <article
              key={p.name}
              className={`flex flex-col gap-3 rounded-2xl border border-line bg-card p-4 shadow-card transition-colors hover:border-line-strong ${p.paused ? "opacity-70" : ""}`}
            >
              <div className="flex items-center gap-3">
                <AppIcon app={iconFor(p)} size={46} solid />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[15px] font-semibold tracking-[-0.012em]">{p.name}</h2>
                  <div className="mt-0.5">
                    <StatusChip tone={st.tone}>{st.text}</StatusChip>
                  </div>
                </div>
              </div>
              {deploying && (
                <div className="h-1.5 overflow-hidden rounded-full bg-hover" role="progressbar" aria-label={`Publicando ${p.name}`}>
                  <div className="h-full w-full animate-pulse rounded-full bg-accent/70" />
                </div>
              )}
              <div className="min-w-0 text-[12.5px]">
                <div className="truncate">{p.commit ? `«${p.subject}»` : p.repo}</div>
                <div className="text-[12px] text-muted">{whenOf(p, deploying)}</div>
              </div>
              <div className="mt-auto flex gap-1.5 border-t border-line pt-3">
                <button className="btn flex-1 justify-center" onClick={() => setSelected(p.name)}>
                  Detalles
                </button>
                {p.paused ? (
                  <button className="btn-primary flex-1 justify-center" onClick={() => togglePause(p)} disabled={busy === p.name}>
                    Reanudar
                  </button>
                ) : (
                  <button className="btn-primary flex-1 justify-center" onClick={() => open(p)} disabled={!p.url}>
                    Abrir
                  </button>
                )}
              </div>
            </article>
          );
        })}
        {status && (
          <button
            className="flex min-h-[190px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong text-muted transition-colors hover:bg-hover/50"
            onClick={() => setDialog({ kind: "new" })}
          >
            <span className="flex size-[46px] items-center justify-center rounded-xl bg-hover">
              <IconPlus size={20} stroke={2} />
            </span>
            <span className="font-semibold text-fg">Nuevo proyecto</span>
            <span className="text-[12px]">Desde un repositorio de GitHub</span>
          </button>
        )}
      </div>
      {dialogs}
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
    <Modal title={`Historial de publicaciones (${unit}.timer)`} onClose={onClose} width={900}>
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
