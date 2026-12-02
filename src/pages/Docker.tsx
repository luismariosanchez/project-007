import { useCallback, useEffect, useState } from "react";
import {
  IconBrandDocker,
  IconCheck,
  IconLoader2,
  IconSquarePlus,
  IconChevronDown,
  IconChevronRight,
  IconExternalLink,
  IconPlayerPlayFilled,
  IconRotate,
  IconSquare,
  IconTerminal,
  IconRefresh,
} from "@tabler/icons-react";
import { api, errorText, type AppEntry, type Container, type Stats } from "../lib/api";
import { AppIcon } from "../lib/icons";
import { useHub } from "../lib/store";
import { announceAdded, removeFromApps } from "../lib/appActions";
import { askConfirm } from "../components/Confirm";
import { LogsDialog } from "../components/LogsDialog";
import { EmptyState } from "../components/PageHeader";
import { TopBarActions } from "../components/TopBar";

type Filter = "all" | "on" | "off";

const UNITS: [RegExp, string][] = [
  [/^less than a second$/i, "un momento"],
  [/^about a minute$/i, "1 min"],
  [/^about an hour$/i, "1 hora"],
  [/^(\d+) seconds?$/i, "$1 s"],
  [/^(\d+) minutes?$/i, "$1 min"],
  [/^(\d+) hours?$/i, "$1 h"],
  [/^(\d+) days?$/i, "$1 días"],
  [/^(\d+) weeks?$/i, "$1 semanas"],
  [/^(\d+) months?$/i, "$1 meses"],
  [/^(\d+) years?$/i, "$1 años"],
];

function spanish(span: string): string {
  const s = span.trim();
  for (const [re, out] of UNITS) if (re.test(s)) return s.replace(re, out);
  return s;
}

/** "Up 6 days (healthy)" → "Encendido hace 6 días"; "Exited (1) 3 hours ago" → "Se apagó por un error hace 3 h". 137 y 143 son paradas normales (docker stop). */
function describe(c: Container): string {
  const up = c.status.match(/^Up (.+?)(?: \(.*\))?$/i);
  if (up) return `Encendido hace ${spanish(up[1])}`;
  const ex = c.status.match(/^Exited \((\d+)\) (.+) ago$/i);
  if (ex) return ["0", "137", "143"].includes(ex[1]) ? `Apagado hace ${spanish(ex[2])}` : `Se apagó por un error hace ${spanish(ex[2])}`;
  if (/^Created/i.test(c.status)) return "Creado, sin encender";
  if (/^Restarting/i.test(c.status)) return "Reiniciándose…";
  return c.status;
}

const percent = (v: string | undefined) => Math.min(100, Math.max(0, parseFloat(v ?? "") || 0));

export function Docker() {
  const apps = useHub((s) => s.apps);
  const openApp = useHub((s) => s.openApp);
  const setView = useHub((s) => s.setView);
  const openTerminal = useHub((s) => s.openTerminal);
  const toast = useHub((s) => s.toast);
  const report = useHub((s) => s.report);
  const [list, setList] = useState<Container[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [logsFor, setLogsFor] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);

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
    const verbs = { restart: "reiniciar", start: "encender", stop: "apagar" };
    if (
      a !== "start" &&
      !(await askConfirm({
        title: `¿Seguro que quieres ${verbs[a]} ${c.name}?`,
        confirmLabel: a === "stop" ? "Apagar" : "Reiniciar",
        danger: a === "stop",
      }))
    )
      return;
    setBusy(c.name);
    try {
      await api.dockerAction(c.name, a);
      toast(a === "start" ? `${c.name} encendido` : a === "stop" ? `${c.name} apagado` : `${c.name} reiniciado`);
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
        title="Conecta tu servidor"
        actions={
          <button className="btn-primary" onClick={() => setView("settings")}>
            Ir a Ajustes
          </button>
        }
      >
        Indica en Ajustes a qué servidor conectarte para ver y controlar sus contenedores.
      </EmptyState>
    );
  }

  const running = (list ?? []).filter((c) => c.state === "running");
  const stopped = (list ?? []).filter((c) => c.state !== "running");
  const appFor = (c: Container) => apps.find((a) => a.container === c.name);
  /** Puede tener web: publica puertos o la última búsqueda le encontró una (p. ej. detrás de Caddy). */
  const mayHaveWeb = (c: Container) => c.ports.length > 0 || !!report?.found.some((f) => f.app.container === c.name);

  const rows = (items: Container[]) =>
    items.map((c) => (
      <ContainerRow
        key={c.id}
        c={c}
        app={appFor(c)}
        canAdd={c.state === "running" && mayHaveWeb(c)}
        open={expanded === c.name}
        busy={busy === c.name}
        onToggle={() => setExpanded(expanded === c.name ? null : c.name)}
        onAction={(a) => action(c, a)}
        onOpenApp={(a) => openApp(a)}
        onTerminal={() => openTerminal(c.name)}
        onLogs={() => setLogsFor(c.name)}
      />
    ));

  return (
    <div className="mx-auto flex max-w-[1040px] flex-col gap-6 px-8 py-6">
      <TopBarActions>
        <button className="btn" onClick={() => openTerminal()} title="Abrir una terminal en el servidor">
          <IconTerminal size={14} stroke={2} />
          Terminal del servidor
        </button>
        <button className="icon-btn" onClick={load} disabled={loading} aria-label="Actualizar" title="Actualizar">
          <IconRefresh size={16} className={loading ? "animate-spin" : ""} />
        </button>
      </TopBarActions>

      <header className="flex flex-wrap items-end gap-4">
        <div className="min-w-[240px] flex-1">
          <h1 className="page-title">Contenedores</h1>
          <p className="mt-1 text-muted">
            {list ? `${running.length} funcionando · ${stopped.length} ${stopped.length === 1 ? "apagado" : "apagados"}` : "Cargando…"}
          </p>
        </div>
        <div className="segmented segmented-sm" role="group" aria-label="Filtrar">
          {(
            [
              ["all", "Todos"],
              ["on", "Funcionando"],
              ["off", "Apagados"],
            ] as const
          ).map(([v, label]) => (
            <button key={v} aria-pressed={filter === v} onClick={() => setFilter(v)}>
              {label}
            </button>
          ))}
        </div>
      </header>

      {error && <p className="alert-bad">{error}</p>}

      {list && filter !== "on" && stopped.length > 0 && (
        <section>
          <h2 className="section-title mb-2 ml-1">Apagados</h2>
          <div className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-card shadow-card">{rows(stopped)}</div>
        </section>
      )}
      {list && filter !== "off" && running.length > 0 && (
        <section>
          <h2 className="section-title mb-2 ml-1">Funcionando</h2>
          <div className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-card shadow-card">{rows(running)}</div>
        </section>
      )}
      {list && list.length === 0 && <p className="py-10 text-center text-muted">No hay contenedores en el servidor.</p>}

      {logsFor && <LogsDialog name={logsFor} onClose={() => setLogsFor(null)} />}
    </div>
  );
}

function ContainerRow({
  c,
  app,
  canAdd,
  open,
  busy,
  onToggle,
  onAction,
  onOpenApp,
  onTerminal,
  onLogs,
}: {
  c: Container;
  app: AppEntry | undefined;
  canAdd: boolean;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onAction: (a: "restart" | "start" | "stop") => void;
  onOpenApp: (a: AppEntry) => void;
  onTerminal: () => void;
  onLogs: () => void;
}) {
  const on = c.state === "running";
  const desc = describe(c);
  const crashed = !on && desc.startsWith("Se apagó por un error");
  const detailId = `container-${c.id}`;

  return (
    <div>
      <div className="flex min-h-14 items-center gap-3 pr-3.5">
        <button
          className="flex min-w-0 flex-1 items-center gap-3 py-2 pl-3.5 text-left transition-colors"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={detailId}
        >
          <span className={on ? "" : "opacity-45 grayscale"}>
            <AppIcon app={app ?? { name: c.name, iconData: null, iconKey: null, category: "" }} size={34} solid />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-semibold">{c.name}</span>
            <span className={`block truncate text-[12px] ${crashed ? "text-bad" : "text-muted"}`}>
              {desc}
              {app && <span className="animate-fade-in"> · en Apps</span>}
            </span>
          </span>
          {open ? (
            <IconChevronDown size={15} className="shrink-0 text-faint" aria-hidden="true" />
          ) : (
            <IconChevronRight size={15} className="shrink-0 text-faint" aria-hidden="true" />
          )}
        </button>
        {!on && (
          <button className="btn" onClick={() => onAction("start")} disabled={busy}>
            <IconPlayerPlayFilled size={12} />
            Encender
          </button>
        )}
      </div>
      {open && (
        <ContainerDetail id={detailId} c={c} app={app} canAdd={canAdd} busy={busy} onAction={onAction} onOpenApp={onOpenApp} onTerminal={onTerminal} onLogs={onLogs} />
      )}
    </div>
  );
}

function ContainerDetail({
  id,
  c,
  app,
  canAdd,
  busy,
  onAction,
  onOpenApp,
  onTerminal,
  onLogs,
}: {
  id: string;
  c: Container;
  app: AppEntry | undefined;
  canAdd: boolean;
  busy: boolean;
  onAction: (a: "restart" | "start" | "stop") => void;
  onOpenApp: (a: AppEntry) => void;
  onTerminal: () => void;
  onLogs: () => void;
}) {
  const on = c.state === "running";
  const [stats, setStats] = useState<Stats | null>(null);
  const [tail, setTail] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // Solo se anima «En Apps» si se acaba de añadir desde aquí, no al desplegar uno que ya estaba.
  const [addedHere, setAddedHere] = useState(false);

  const addToApps = async () => {
    setAdding(true);
    try {
      const entry = await api.addContainerApp(c.name);
      // Que el botón cambie ya, sin esperar a que se recargue la lista de apps.
      await useHub.getState().loadApps();
      setAddedHere(true);
      announceAdded(entry);
    } catch (e) {
      useHub.getState().toast(errorText(e), "error");
    } finally {
      setAdding(false);
    }
  };

  useEffect(() => {
    if (on) api.dockerStats(c.name).then(setStats).catch(() => setStats(null));
    api.dockerLogs(c.name)
      .then((t) => setTail(t.trim().split("\n").slice(-4).join("\n")))
      .catch((e) => setTail(errorText(e)));
  }, [c.name, on]);

  return (
    <div id={id} className="flex flex-col gap-4 bg-panel pb-4 pl-[62px] pr-4 pt-1">
      <div className="flex flex-wrap gap-1.5">
        {app && (
          <button className="btn-primary" onClick={() => onOpenApp(app)}>
            <IconExternalLink size={14} />
            Abrir app
          </button>
        )}
        {app ? (
          <>
            <span className={`btn cursor-default border-ok/25 bg-ok/10 text-ok ${addedHere ? "animate-pop" : ""}`}>
              <IconCheck size={14} stroke={2.6} />
              En Apps
            </span>
            <button className="btn border-transparent bg-transparent text-muted hover:bg-hover hover:text-fg" onClick={() => removeFromApps(app)}>
              Quitar de Apps
            </button>
          </>
        ) : (
          canAdd &&
          (adding ? (
            <button className="btn text-muted" disabled>
              <IconLoader2 size={14} className="animate-spin" />
              Añadiendo…
            </button>
          ) : (
            <button className="btn" onClick={addToApps}>
              <IconSquarePlus size={14} stroke={2} />
              Añadir a Apps
            </button>
          ))
        )}
        {on && (
          <button className="btn" onClick={onTerminal}>
            <IconTerminal size={14} stroke={2} />
            Terminal
          </button>
        )}
        {on && (
          <button className="btn" onClick={() => onAction("restart")} disabled={busy}>
            <IconRotate size={14} stroke={2} />
            Reiniciar
          </button>
        )}
        {on ? (
          <button className="btn text-bad!" onClick={() => onAction("stop")} disabled={busy}>
            <IconSquare size={13} stroke={2} />
            Apagar
          </button>
        ) : (
          <button className="btn-primary" onClick={() => onAction("start")} disabled={busy}>
            <IconPlayerPlayFilled size={12} />
            Encender
          </button>
        )}
      </div>

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
        {on && <Meter label="CPU" value={stats?.cpu ?? "…"} pct={percent(stats?.cpu)} />}
        {on && <Meter label="Memoria" value={stats?.mem.replace(/iB/g, "B") ?? "…"} pct={percent(stats?.memPerc)} />}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-muted">Puertos</span>
          {c.ports.length > 0 ? (
            c.ports.map((p) => (
              <span key={p} className="rounded-full bg-hover px-2 py-0.5 text-[11.5px] tabular-nums">
                {p}
              </span>
            ))
          ) : (
            <span className="text-[12px] text-faint">Ninguno publicado</span>
          )}
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center">
          <span className="text-[12px] font-semibold text-muted">Últimos registros</span>
          <button className="ml-auto rounded-md px-1.5 py-0.5 text-[12px] font-medium text-accent hover:bg-hover" onClick={onLogs}>
            Ver todos
          </button>
        </div>
        <pre className="select-text overflow-x-auto whitespace-pre-wrap break-all rounded-[10px] border border-line bg-card px-3 py-2.5 font-mono text-[11.5px] leading-relaxed text-muted">
          {tail ?? "Cargando…"}
        </pre>
      </div>
      <p className="text-[12px] text-faint">Imagen: {c.image}</p>
    </div>
  );
}

function Meter({ label, value, pct }: { label: string; value: string; pct: number }) {
  return (
    <div>
      <div className="mb-1.5 flex text-[12px]">
        <span className="text-muted">{label}</span>
        <span className="ml-auto tabular-nums">{value}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-line" role="meter" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
