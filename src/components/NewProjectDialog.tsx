import { useEffect, useState } from "react";
import { IconBrandGithub, IconExternalLink, IconLock, IconRefresh, IconWorld } from "@tabler/icons-react";
import { api, errorText, type ProjectsStatus, type RepoInfo } from "../lib/api";
import { defaults } from "../lib/defaults";
import { useHub } from "../lib/store";
import { Modal } from "./Modal";
import { DeployLog, DeployStatus } from "./DeployLogDialog";

type Step = "link" | "config" | "run";
type Kind = "container" | "static";

export function NewProjectDialog({ status, onClose, onChanged }: { status: ProjectsStatus; onClose: () => void; onChanged: () => void }) {
  const toast = useHub((s) => s.toast);
  const openUrl = useHub((s) => s.openUrl);
  const resetLog = useHub((s) => s.resetProjectLog);
  const appendLog = useHub((s) => s.appendProjectLog);
  const done = useHub((s) => s.projectDone);

  const [step, setStep] = useState<Step>("link");
  const [link, setLink] = useState("");
  const [info, setInfo] = useState<RepoInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [name, setName] = useState("");
  const [branch, setBranch] = useState("main");
  const [kind, setKind] = useState<Kind>("container");
  const [port, setPort] = useState("3000");
  const [sub, setSub] = useState("dist");
  const [template, setTemplate] = useState(status.templates[0] ?? "");
  const [dockerfile, setDockerfile] = useState("");
  const [env, setEnv] = useState("");
  const [deployKey, setDeployKey] = useState(false);
  const [tsPort, setTsPort] = useState<number | null>(null);
  const [created, setCreated] = useState(false);

  const needsDockerfile = kind === "container" && info !== null && !info.hasDockerfile;

  // Cargar la plantilla elegida en el editor.
  useEffect(() => {
    if (!needsDockerfile || !template) return;
    api
      .projectTemplate(template)
      .then(setDockerfile)
      .catch((e) => setError(errorText(e)));
  }, [template, needsDockerfile]);

  const analyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!link.trim()) return setError("Pega el enlace del repositorio de GitHub");
    setBusy(true);
    setError("");
    try {
      const i = await api.githubRepoInfo(link);
      setInfo(i);
      let n = i.suggestedName;
      if (status.projects.some((p) => p.name === n)) n = `${n}_2`;
      setName(n);
      setBranch(i.defaultBranch);
      setDeployKey(i.private);
      setKind(i.framework === "Estático" ? "static" : "container");
      setSub(i.framework === "Estático" ? "." : "dist");
      setStep("config");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const validate = (): string | null => {
    if (!new RegExp(defaults().projectNameRe).test(name)) return "El nombre solo puede tener minúsculas, números y _";
    if (status.projects.some((p) => p.name === name)) return `Ya existe un proyecto llamado ${name}`;
    if (!/^[A-Za-z0-9._/-]+$/.test(branch)) return "Rama no válida";
    if (kind === "container") {
      const p = Number(port);
      if (!Number.isInteger(p) || p < 1 || p > 65535) return "El puerto interno debe ser un número entre 1 y 65535";
      if (needsDockerfile && !dockerfile.trim()) return "El repo no trae Dockerfile: elige una plantilla y adáptala";
    } else if (!/^[A-Za-z0-9._/-]+$/.test(sub)) return "Subcarpeta no válida";
    const bad = env.split("\n").findIndex((l) => !/^\s*(#.*)?$|^\s*[A-Za-z_][A-Za-z0-9_]*=.*$/.test(l));
    if (bad >= 0) return `Variables, línea ${bad + 1}: usa el formato NOMBRE=valor`;
    return null;
  };

  const deploy = async (n: string) => {
    try {
      const ok = await api.projectDeploy(n);
      onChanged();
      if (!ok) setError("El comando falló. Revisa el registro para ver el motivo.");
    } catch (err) {
      const message = errorText(err);
      appendLog(n, `✗ ${message}`);
      setError(message);
      useHub.getState().setProjectDone(n, false);
      onChanged();
    }
  };

  const run = async () => {
    const v = validate();
    if (v) return setError(v);
    if (!info) return;
    setError("");
    resetLog(name);
    setStep("run");
    try {
      const assigned = await api.projectCreate({
        name,
        fullName: info.fullName,
        sshUrl: info.sshUrl,
        branch,
        port: kind === "container" ? Number(port) : null,
        sub: kind === "static" ? sub : null,
        dockerfile: needsDockerfile ? dockerfile : null,
        template: needsDockerfile ? template || null : null,
        env: env.trim() ? env : null,
        deployKey,
      });
      setTsPort(assigned);
      setCreated(true);
      onChanged();
      await deploy(name);
    } catch (err) {
      appendLog(name, `✗ ${errorText(err)}`);
      useHub.getState().setProjectDone(name, false);
      setError(errorText(err));
    }
  };

  const publicHost = status.tsHost || status.lanIp;
  const url = tsPort && publicHost ? `https://${publicHost}:${tsPort}/` : null;
  const finished = done[name];

  return (
    <Modal title="Nuevo proyecto" onClose={onClose} width={step === "link" ? 520 : 780}>
      {step === "link" && (
        <form onSubmit={analyze} className="flex flex-col gap-3">
          <p className="text-[13px] text-muted">
            Pega el enlace del repositorio. Se desplegará con el deploy.sh del servidor y quedará publicado en {status.tsHost ? "Tailscale" : "la LAN"}, puerto{" "}
            {status.nextPort}.
          </p>
          <div className="flex items-center gap-2">
            <IconBrandGithub size={20} className="text-muted" />
            <input
              className="field"
              autoFocus
              value={link}
              onChange={(e) => {
                setLink(e.target.value);
                setError("");
              }}
              placeholder="https://github.com/usuario/mi-proyecto"
            />
          </div>
          {error && <p className="select-text text-[13px] text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button className="btn-primary" disabled={busy}>
              {busy ? "Analizando…" : "Analizar"}
            </button>
          </div>
        </form>
      )}

      {step === "config" && info && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2.5">
            <IconBrandGithub size={20} className="text-muted" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-medium">{info.fullName}</div>
              <div className="truncate text-[12px] text-faint">{info.description || info.sshUrl}</div>
            </div>
            <span className="rounded bg-hover px-1.5 py-0.5 text-[11px] text-muted">{info.framework}</span>
            {info.private && (
              <span className="flex items-center gap-1 rounded bg-warn/15 px-1.5 py-0.5 text-[11px] text-warn">
                <IconLock size={12} /> Privado
              </span>
            )}
            <span className="rounded bg-hover px-1.5 py-0.5 text-[11px] text-muted">
              {info.hasDockerfile ? "Trae Dockerfile" : "Sin Dockerfile"}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-1 flex flex-col gap-1">
              <span className="text-[13px] font-medium">Nombre</span>
              <input className="field font-mono" value={name} onChange={(e) => setName(e.target.value)} />
              <span className="text-[11px] text-faint">Contenedor site-{name || "…"}</span>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[13px] font-medium">Rama</span>
              <input className="field" value={branch} onChange={(e) => setBranch(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[13px] font-medium">Tipo</span>
              <select className="field" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                <option value="container">Contenedor (Dockerfile)</option>
                <option value="static">Web estática</option>
              </select>
            </label>
          </div>

          {kind === "container" ? (
            <>
              <label className="flex w-48 flex-col gap-1">
                <span className="text-[13px] font-medium">Puerto interno</span>
                <input className="field" value={port} onChange={(e) => setPort(e.target.value)} />
              </label>
              {info.hasDockerfile ? (
                <p className="text-[13px] text-muted">Se usará el Dockerfile del propio repositorio.</p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-medium">Dockerfile a partir de la plantilla</span>
                    <select className="field h-8 w-48" value={template} onChange={(e) => setTemplate(e.target.value)}>
                      {status.templates.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <span className="text-[12px] text-faint">
                    Las plantillas son los Dockerfiles de tus otros proyectos: revisa rutas, nombres de paquete y puerto antes de desplegar.
                  </span>
                  <textarea
                    className="h-56 w-full resize-y select-text rounded-md border border-line bg-panel p-3 font-mono text-[12px] text-fg outline-none focus:border-accent"
                    value={dockerfile}
                    onChange={(e) => setDockerfile(e.target.value)}
                    spellCheck={false}
                  />
                </div>
              )}
            </>
          ) : (
            <label className="flex w-64 flex-col gap-1">
              <span className="text-[13px] font-medium">Subcarpeta a publicar</span>
              <input className="field" value={sub} onChange={(e) => setSub(e.target.value)} placeholder="dist" />
              <span className="text-[11px] text-faint">Se sirve tal cual: el repo debe incluir los archivos ya compilados.</span>
            </label>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-medium">Variables de entorno (opcional)</span>
            <textarea
              className="h-20 w-full resize-y select-text rounded-md border border-line bg-panel p-2 font-mono text-[12px] text-fg outline-none focus:border-accent"
              value={env}
              onChange={(e) => setEnv(e.target.value)}
              placeholder={"API_KEY=...\nDATABASE_URL=..."}
              spellCheck={false}
            />
            <span className="text-[11px] text-faint">Se guardan solo en el servidor (env/{name || "…"}.env, permisos 600).</span>
          </label>

          <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
            <input type="checkbox" className="h-4 w-4" checked={deployKey} onChange={(e) => setDeployKey(e.target.checked)} />
            Crear clave de despliegue de solo lectura y registrarla en GitHub
            {info.private && <span className="text-faint">(necesaria: repo privado)</span>}
          </label>

          <p className="flex items-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-[13px] text-accent">
            <IconWorld size={16} />
            Se publicará en https://{publicHost}:{status.nextPort}/ · Caddy se reinicia unos segundos al añadir el puerto.
          </p>

          {error && <p className="select-text text-[13px] text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            <button className="btn" onClick={() => setStep("link")}>
              Atrás
            </button>
            <button className="btn-primary" onClick={run}>
              Crear y desplegar
            </button>
          </div>
        </div>
      )}

      {step === "run" && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-medium">{name}</span>
            <DeployStatus name={name} />
          </div>
          <DeployLog name={name} />
          {error && <p className="select-text text-[13px] text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            {created && finished === false && (
              <button
                className="btn"
                onClick={() => {
                  setError("");
                  resetLog(name);
                  deploy(name);
                }}
              >
                <IconRefresh size={15} /> Reintentar despliegue
              </button>
            )}
            {finished === true && url && (
              <button
                className="btn-primary"
                onClick={() => {
                  onClose();
                  openUrl(url, name);
                }}
              >
                <IconExternalLink size={15} /> Abrir
              </button>
            )}
            <button
              className="btn"
              onClick={() => {
                if (finished === undefined) toast("El despliegue sigue en segundo plano");
                onClose();
              }}
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
