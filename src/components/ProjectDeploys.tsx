import { useEffect, useRef, useState } from "react";
import { IconCheck, IconLoader2, IconRefresh, IconX } from "@tabler/icons-react";
import { api, errorText, type DeployRecord, type Project } from "../lib/api";
import { useHub } from "../lib/store";
import { Modal } from "./Modal";
import { DeployLog } from "./DeployLogDialog";

/* Publicaciones de un proyecto: la última paso a paso y las anteriores (diseño ProyectoDetalle). */

type StepState = "ok" | "bad" | "busy" | "todo" | "skip";

export function stepLabel(key: string, isStatic: boolean): string {
  switch (key) {
    case "pull":
      return "Consultar el repositorio";
    case "build":
      return "Construir la web";
    case "start":
      return isStatic ? "Publicar los archivos" : "Arrancar la nueva versión";
    case "compose":
      return "Aplicar Docker Compose";
    case "proxy":
      return "Recargar Caddy";
    case "check":
      return "Comprobar que responde";
    default:
      return key;
  }
}

/** Pasos que tiene una publicación de este proyecto (una web estática sin npm no construye nada). */
function expectedSteps(isStatic: boolean, observed: string[]): string[] {
  const steps = ["pull"];
  if (!isStatic || observed.includes("build")) steps.push("build");
  steps.push("start");
  if (observed.includes("compose")) steps.push("compose");
  if (observed.includes("proxy")) steps.push("proxy");
  steps.push("check");
  return steps;
}

/** "48 s", "1 min 12 s". */
export function duration(secs: number): string {
  if (secs < 60) return `${Math.max(0, Math.round(secs))} s`;
  const m = Math.floor(secs / 60);
  const s = Math.round(secs % 60);
  return s ? `${m} min ${s} s` : `${m} min`;
}

function dayDiff(ts: number): number {
  const d = new Date(ts * 1000);
  const today = new Date();
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const b = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return Math.round((b - a) / 86_400_000);
}

/** "hoy, 12:41", "ayer, 9:05", "3 dic, 18:20". */
export function when(ts: number): string {
  const d = new Date(ts * 1000);
  const hm = d.toLocaleTimeString("es-ES", { hour: "numeric", minute: "2-digit" });
  const diff = dayDiff(ts);
  if (diff === 0) return `hoy, ${hm}`;
  if (diff === 1) return `ayer, ${hm}`;
  return `${d.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "")}, ${hm}`;
}

/** "hoy", "ayer", "hace 3 días", "3 dic". */
function day(ts: number): string {
  const diff = dayDiff(ts);
  if (diff <= 0) return "hoy";
  if (diff === 1) return "ayer";
  if (diff < 7) return `hace ${diff} días`;
  return new Date(ts * 1000).toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "");
}

function StepIcon({ state }: { state: StepState }) {
  const base = "flex size-5 shrink-0 items-center justify-center rounded-full";
  if (state === "ok")
    return (
      <span className={`${base} bg-ok/15 text-ok`}>
        <IconCheck size={12} stroke={3} />
      </span>
    );
  if (state === "bad")
    return (
      <span className={`${base} bg-bad/15 text-bad`}>
        <IconX size={12} stroke={3} />
      </span>
    );
  if (state === "busy")
    return (
      <span className={`${base} text-accent`}>
        <IconLoader2 size={17} className="animate-spin" />
      </span>
    );
  return <span className={`${base} border-[1.5px] border-line-strong`} />;
}

function StepRow({ label, state, secs }: { label: string; state: StepState; secs?: number }) {
  return (
    <div className={`flex min-h-10 items-center gap-2.5 px-3.5 py-1 ${state === "todo" || state === "skip" ? "text-muted" : ""}`}>
      <StepIcon state={state} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-[12px] tabular-nums text-muted">
        {state === "skip" ? "No se llegó a hacer" : secs !== undefined ? duration(secs) : state === "busy" ? "…" : ""}
      </span>
    </div>
  );
}

/** Pasos de una publicación guardada. */
function RecordSteps({ rec, isStatic }: { rec: DeployRecord; isStatic: boolean }) {
  const secs = new Map(rec.steps.map((s) => [s.key, s.secs]));
  const steps = expectedSteps(isStatic, [...secs.keys()]);
  return (
    <>
      {steps.map((k) => {
        const failed = !rec.ok && (rec.failStep === k || (!rec.failStep && k === rec.steps[rec.steps.length - 1]?.key));
        const state: StepState = failed ? "bad" : secs.has(k) ? "ok" : "skip";
        return <StepRow key={k} label={stepLabel(k, isStatic)} state={state} secs={secs.get(k)} />;
      })}
    </>
  );
}

const MARK = /^\[([a-z0-9_]+)\] :: (\w+)$/;

/** Pasos de la publicación en marcha, a partir de las líneas "[nombre] :: paso" del registro en directo. */
function LiveSteps({ name, isStatic }: { name: string; isStatic: boolean }) {
  const lines = useHub((s) => s.projectLogs[name] ?? []);
  const done = useHub((s) => s.projectDone[name]);
  // Momento en que se vio cada paso (para contar cuánto tardó).
  const seen = useRef(new Map<string, number>());
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const order: string[] = [];
  for (const l of lines) {
    const m = MARK.exec(l.trim());
    if (m && m[1] === name && !order.includes(m[2])) order.push(m[2]);
  }
  const now = Date.now();
  for (const k of order) if (!seen.current.has(k)) seen.current.set(k, now);
  const endedAt = useRef<number | null>(null);
  if (done !== undefined && endedAt.current === null) endedAt.current = now;

  const current = order[order.length - 1];
  const steps = expectedSteps(isStatic, order);
  return (
    <>
      {steps.map((k) => {
        const idx = order.indexOf(k);
        let state: StepState = "todo";
        let secs: number | undefined;
        if (idx >= 0) {
          const from = seen.current.get(k)!;
          const next = order[idx + 1];
          const to = next ? seen.current.get(next)! : (endedAt.current ?? now);
          secs = (to - from) / 1000;
          if (k !== current) state = "ok";
          else state = done === undefined ? "busy" : done ? "ok" : "bad";
        } else if (done !== undefined) {
          state = "skip";
        } else if (!current && k === "pull") {
          state = "busy"; // Aún preparando (esperando al timer, conectando…).
        }
        return <StepRow key={k} label={stepLabel(k, isStatic)} state={state} secs={state === "busy" ? undefined : secs} />;
      })}
    </>
  );
}

function FooterLink({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <button className="flex min-h-10 w-full items-center bg-hover/40 px-3.5 text-left font-medium text-accent hover:bg-hover/70" onClick={onClick}>
      {children}
    </button>
  );
}

/** Registro completo de una publicación: en directo (la de ahora) o el guardado en el servidor. */
export function DeployLogModal({ name, rec, onClose }: { name: string; rec: DeployRecord | null; onClose: () => void }) {
  const [text, setText] = useState("Cargando…");
  useEffect(() => {
    if (!rec) return;
    api
      .projectHistoryLog(name, rec.start)
      .then((t) => setText(t.trim() || "(sin salida)"))
      .catch((e) => setText(errorText(e)));
  }, [name, rec]);
  const title = rec ? `${rec.subject ? `«${rec.subject}»` : name} · ${when(rec.start)}` : `Publicando ${name}`;
  return (
    <Modal title={title} onClose={onClose} width={900}>
      {rec ? (
        <>
          <p className="mb-2 text-[12.5px] text-muted">
            {rec.ok ? "Publicada" : rec.failStep === "pull" ? "Falló la consulta del repositorio" : `Falló · ${stepLabel(rec.failStep, false)}`} en{" "}
            {duration(rec.duration)} · {rec.trigger === "manual" ? "desde el hub" : "automática"}
            {rec.commit && <> · commit <span className="font-mono">{rec.commit}</span></>}
          </p>
          <pre className="h-[60vh] select-text overflow-auto whitespace-pre-wrap break-all rounded-md bg-panel p-3 font-mono text-[12px] leading-relaxed text-muted">
            {text}
          </pre>
        </>
      ) : (
        <DeployLog name={name} height="60vh" />
      )}
    </Modal>
  );
}

/**
 * Columna derecha del detalle: «Última publicación» y «Publicaciones anteriores».
 * `history` = null mientras carga; `live` = hay una publicación lanzada desde el hub con registro en directo.
 */
export function ProjectDeploys({
  project: p,
  history,
  live,
  supported,
  updateAvailable,
  onUpdateScript,
  updatingScript,
  onShowTimer,
}: {
  project: Project;
  history: DeployRecord[] | null;
  live: boolean;
  supported: boolean;
  updateAvailable: boolean;
  onUpdateScript: () => void;
  updatingScript: boolean;
  onShowTimer: () => void;
}) {
  const [logOf, setLogOf] = useState<DeployRecord | "live" | null>(null);
  const isStatic = p.mode === "static";
  const last = history?.find((r) => r.ok || r.failStep !== "pull");
  const previous = history?.filter((r) => r !== last).slice(0, 7) ?? [];
  const hasLiveLog = useHub((s) => (s.projectLogs[p.name]?.length ?? 0) > 0);

  let header: string | null = null;
  if (live) header = "ahora";
  else if (p.deploying) header = "en marcha";
  else if (last) header = `${when(last.start)} · ${duration(last.duration)}`;

  return (
    <section className="flex flex-col gap-6">
      <div>
        <div className="mb-1.5 ml-3.5 mr-1 flex items-baseline gap-2">
          <h2 className="section-title">Última publicación</h2>
          {header && <span className="ml-auto text-[12px] text-muted">{header}</span>}
        </div>
        <div className="divide-y divide-line overflow-hidden rounded-[11px] border border-line bg-card">
          {live ? (
            <>
              <LiveSteps name={p.name} isStatic={isStatic} />
              <FooterLink onClick={() => setLogOf("live")}>Ver el registro completo</FooterLink>
            </>
          ) : p.deploying ? (
            <div className="flex items-center gap-2.5 px-3.5 py-3 text-muted">
              <IconLoader2 size={16} className="animate-spin text-accent" />
              Publicando los cambios que has subido a GitHub…
            </div>
          ) : last ? (
            <>
              {last.subject && (
                <div className="px-3.5 py-2.5">
                  <span className="font-medium">«{last.subject}»</span>
                  <span className="text-muted"> · {last.trigger === "manual" ? "desde el hub" : "al subir cambios"}</span>
                </div>
              )}
              <RecordSteps rec={last} isStatic={isStatic} />
              <FooterLink onClick={() => setLogOf(last)}>Ver el registro completo</FooterLink>
            </>
          ) : history === null && supported ? (
            <div className="px-3.5 py-3 text-muted">Cargando…</div>
          ) : (
            <>
              <div className="px-3.5 py-3 text-muted">
                {p.failed ? "La última publicación falló." : "Todavía no hay publicaciones guardadas."}{" "}
                {supported ? "Aparecerán aquí en cuanto subas cambios o publiques de nuevo." : ""}
              </div>
              {hasLiveLog && <FooterLink onClick={() => setLogOf("live")}>Ver el registro de la última vez</FooterLink>}
              <FooterLink onClick={onShowTimer}>Ver el historial del servidor</FooterLink>
            </>
          )}
        </div>
      </div>

      {updateAvailable && (
        <div className="rounded-[11px] border border-line bg-card px-3.5 py-3">
          <p className="font-medium">Actualización del script de publicación</p>
          <p className="mt-1 text-[12.5px] leading-snug text-muted">
            La actualización separa los errores de Git de los fallos de publicación y revisa cómo se cargan las rutas de Caddy.
          </p>
          <button className="btn mt-2.5" onClick={onUpdateScript} disabled={updatingScript}>
            <IconRefresh size={14} className={updatingScript ? "animate-spin" : ""} />
            Actualizar deploy.sh
          </button>
        </div>
      )}

      {previous.length > 0 && (
        <div>
          <h2 className="section-title mb-1.5 ml-3.5">Historial de intentos</h2>
          <div className="divide-y divide-line overflow-hidden rounded-[11px] border border-line bg-card">
            {previous.map((r) => (
              <button
                key={r.start}
                className="flex min-h-11 w-full items-center gap-3 px-3.5 py-1.5 text-left transition-colors hover:bg-hover/60"
                onClick={() => setLogOf(r)}
                title={`${when(r.start)} · ${duration(r.duration)}${r.commit ? ` · ${r.commit}` : ""}`}
              >
                <span className={`size-2 shrink-0 rounded-full ${r.ok ? "bg-ok" : "bg-bad"}`} aria-label={r.ok ? "Publicada" : "Falló"} />
                <span className="min-w-0 flex-1 truncate">{r.subject ? `«${r.subject}»` : r.commit || "Sin cambio"}</span>
                <span className="shrink-0 text-[12px] text-muted">
                  {day(r.start)}
                  {!r.ok && (r.failStep === "pull" ? " · error de consulta" : " · error de publicación")}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {logOf && <DeployLogModal name={p.name} rec={logOf === "live" ? null : logOf} onClose={() => setLogOf(null)} />}
    </section>
  );
}
