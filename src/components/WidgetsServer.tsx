import { useContext, useEffect, useState, type ReactNode } from "react";
import { IconAlertTriangle, IconBrandDocker, IconCheck, IconLoader2, IconPower, IconRadar, IconTerminal2 } from "@tabler/icons-react";
import { api, errorText, type Container, type ServerInfo, type UpdateInfo } from "../lib/api";
import { lastHours, readDownSince, readHistory } from "../lib/history";
import { bytes, diskName, pct, refreshServer, uptime, useServer, type ServerState } from "../lib/server";
import { useHub } from "../lib/store";
import { askConfirm } from "./Confirm";
import { Card, mini, type WidgetProps } from "./Widgets";
import { ActionGrid, WidgetHost, type Action } from "./WidgetsMore";

/* ---------- Piezas comunes ---------- */

function Meter({ label, value, percent }: { label: string; value: string; percent: number }) {
  const color = percent >= 95 ? "bg-bad" : percent >= 85 ? "bg-warn" : "bg-action";
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-[12px] text-muted">
        <span className="truncate">{label}</span>
        <b className="shrink-0 font-semibold text-fg">{value}</b>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-line" role="meter" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <i className={`block h-full rounded-full ${color}`} style={{ width: `${Math.min(100, Math.max(2, percent))}%` }} />
      </div>
    </div>
  );
}

/** Lo que se ve mientras no hay datos del servidor: cargando, sin configurar o sin conexión. */
function ServerGate({ s, children }: { s: ServerState; children: (info: ServerInfo) => ReactNode }) {
  const setView = useHub((st) => st.setView);
  if (s.kind === "ready") return <>{children(s.info)}</>;
  if (s.kind === "loading")
    return (
      <p className="m-0 flex items-center gap-2 text-muted">
        <IconLoader2 size={14} className="animate-spin" /> Preguntando al servidor…
      </p>
    );
  if (s.kind === "nossh")
    return (
      <>
        <p className="m-0 text-muted">Conecta tu servidor en Ajustes para ver esto.</p>
        <button className="btn h-7 self-start" onClick={() => setView("settings")}>
          Ir a Ajustes
        </button>
      </>
    );
  return (
    <div className="flex flex-col items-start gap-1.5">
      <p className="m-0 flex items-start gap-2 text-muted">
        <IconAlertTriangle size={15} className="mt-0.5 shrink-0 text-warn" /> No hemos podido hablar con el servidor.
      </p>
      <button className="text-[12.5px] font-medium text-accent hover:underline" onClick={() => refreshServer()}>
        Reintentar
      </button>
    </div>
  );
}

const mainDisk = (info: ServerInfo) => info.disks.find((d) => d.mount === "/") ?? info.disks[0];
const memText = (info: ServerInfo) => `${bytes(info.memUsed)} de ${bytes(info.memTotal)}`;

/* ---------- W1 · Mi servidor ---------- */

export function ServerWidget({ size }: WidgetProps) {
  const s = useServer();
  const right =
    s.kind === "ready" ? (
      <>
        <span className="dot bg-ok" aria-hidden="true" />
        {size === "s" ? uptime(s.info.uptimeSec) : `Encendido · ${uptime(s.info.uptimeSec)}`}
      </>
    ) : undefined;

  return (
    <Card title="Mi servidor" right={right}>
      <ServerGate s={s}>
        {(info) => {
          const disk = mainDisk(info);
          const cpu = <Meter label="Procesador" value={info.cpu === null ? "—" : `${Math.round(info.cpu)} %`} percent={info.cpu ?? 0} />;
          const mem = <Meter label="Memoria" value={size === "s" ? `${pct(info.memUsed, info.memTotal)} %` : memText(info)} percent={pct(info.memUsed, info.memTotal)} />;
          const dsk = disk && <Meter label="Disco" value={size === "s" ? `${pct(disk.used, disk.size)} %` : `${bytes(disk.used)} de ${bytes(disk.size)}`} percent={pct(disk.used, disk.size)} />;
          const temp = info.temp !== null && (
            <div className="flex items-baseline justify-between gap-2 text-[12px] text-muted">
              <span>Temperatura</span>
              <b className={`font-semibold ${info.temp >= 80 ? "text-bad" : info.temp >= 70 ? "text-warn" : "text-fg"}`}>{Math.round(info.temp)} °C</b>
            </div>
          );
          if (size === "m")
            return (
              <div className="grid grid-cols-2 gap-x-5 gap-y-3">
                {cpu}
                {mem}
                {dsk}
                {temp || <span />}
              </div>
            );
          return (
            <>
              {cpu}
              {mem}
              {dsk}
              {size === "l" && temp}
              {size === "l" && info.rebootRequired && (
                <p className="m-0 flex items-start gap-1.5 text-[12.5px] text-warn">
                  <IconAlertTriangle size={14} className="mt-0.5 shrink-0" /> Pide reiniciarse para terminar una actualización.
                </p>
              )}
              {size === "l" && <span className="mt-auto text-[12px] text-faint">{info.host}</span>}
            </>
          );
        }}
      </ServerGate>
    </Card>
  );
}

/* ---------- W4 · Espacio ---------- */

export function StorageWidget({ size }: WidgetProps) {
  const s = useServer();
  const n = s.kind === "ready" ? s.info.disks.length : 0;
  return (
    <Card title="Espacio" right={n > 1 ? <span>{n} discos</span> : undefined}>
      <ServerGate s={s}>
        {(info) => {
          const shown = info.disks.slice(0, size === "l" ? 8 : size === "m" ? 4 : 2);
          const full = info.disks.filter((d) => pct(d.used, d.size) >= 90);
          return (
            <>
              <div className={`grid gap-x-5 gap-y-3 ${size === "m" ? "grid-cols-2" : "grid-cols-1"}`}>
                {shown.map((d) => (
                  <Meter
                    key={d.mount}
                    label={diskName(d.mount)}
                    value={size === "s" ? `${pct(d.used, d.size)} %` : `${bytes(d.used)} de ${bytes(d.size)}`}
                    percent={pct(d.used, d.size)}
                  />
                ))}
              </div>
              {size !== "s" && full.length > 0 && (
                <p className="m-0 text-[12.5px] text-warn">
                  {full.length === 1 ? `«${diskName(full[0].mount)}» está casi lleno.` : `${full.length} discos están casi llenos.`}
                </p>
              )}
              {info.disks.length === 0 && <p className="m-0 text-muted">No encontramos discos.</p>}
            </>
          );
        }}
      </ServerGate>
    </Card>
  );
}

/* ---------- W2 · Últimas 24 horas ---------- */

function useHistoryTick() {
  const [, setN] = useState(0);
  useEffect(() => {
    const f = () => setN((x) => x + 1);
    window.addEventListener("hub-history", f);
    window.addEventListener("storage", f);
    return () => {
      window.removeEventListener("hub-history", f);
      window.removeEventListener("storage", f);
    };
  }, []);
}

export function UptimeWidget({ size }: WidgetProps) {
  useHistoryTick();
  const apps = useHub((s) => s.apps);
  const hist = readHistory();
  const rows = apps
    .map((a) => ({ app: a, hours: lastHours(hist[String(a.id)]) }))
    .map((r) => ({ ...r, bad: r.hours.includes(2) }))
    // Las que han fallado, arriba.
    .sort((a, b) => Number(b.bad) - Number(a.bad));
  const good = rows.filter((r) => !r.bad).length;
  const shown = rows.slice(0, size === "l" ? 11 : 3);

  return (
    <Card title="Últimas 24 horas" right={apps.length > 0 ? <span>{`${good} de ${apps.length} bien`}</span> : undefined}>
      {apps.length === 0 ? (
        <p className="m-0 text-muted">Cuando tengas apps, aquí verás si han fallado en el último día.</p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            {shown.map(({ app, hours }) => (
              <div key={app.id} className="flex items-center gap-2.5">
                <span className={`shrink-0 truncate text-[12.5px] ${size === "s" ? "w-16" : "w-[104px]"}`} title={app.name}>
                  {app.name}
                </span>
                <div className="flex h-4 flex-1 gap-[2px]" aria-label={`${app.name}: ${hours.filter((h) => h === 2).length} horas con fallos`}>
                  {hours.map((h, i) => (
                    <i key={i} className={`flex-1 rounded-[2px] ${h === 2 ? "bg-bad" : h === 1 ? "bg-ok" : "bg-line"}`} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          {size !== "s" && <span className="mt-auto text-[12px] text-muted">Rojo: sin conexión en esa hora. Gris: el hub estaba cerrado.</span>}
        </>
      )}
    </Card>
  );
}

/* ---------- W5 · Novedades ---------- */

/** Se pregunta una vez por sesión si hay versión nueva del hub. */
let updateCache: Promise<UpdateInfo | null> | null = null;

/** «Exited (1) 3 hours ago» con un código que no es una parada normal (0, 137, 143). */
const crashed = (c: Container) => {
  const m = c.status.match(/^Exited \((\d+)\)/i);
  return !!m && !["0", "137", "143"].includes(m[1]);
};

function sinceText(ts: number): string {
  const d = new Date(ts * 1000);
  const today = new Date();
  const hm = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `desde las ${hm}`;
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `desde ayer a las ${hm}`;
  return `desde el ${d.toLocaleDateString("es-ES", { day: "numeric", month: "long" })}`;
}

interface News {
  key: string;
  bad?: boolean;
  text: ReactNode;
  action?: { label: string; run: () => void };
}

export function NewsWidget({ size }: WidgetProps) {
  useHistoryTick();
  const apps = useHub((s) => s.apps);
  const status = useHub((s) => s.status);
  const setView = useHub((s) => s.setView);
  const openApp = useHub((s) => s.openApp);
  const toast = useHub((s) => s.toast);
  const server = useServer();
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [containers, setContainers] = useState<Container[]>([]);

  useEffect(() => {
    updateCache ??= api.updateCheck().catch(() => null);
    updateCache.then(setUpdate);
    const load = () => api.dockerCached().then((c) => setContainers(c ?? [])).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  const run = async (what: () => Promise<unknown>, ok: string) => {
    try {
      await what();
      toast(ok);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  const items: News[] = [];
  const downSince = readDownSince();
  for (const a of apps) {
    const st = status[String(a.id)];
    if (!st || st.online) continue;
    const since = downSince[String(a.id)];
    items.push({
      key: `down-${a.id}`,
      bad: true,
      text: (
        <>
          <b className="font-semibold">{a.name}</b> no responde{since ? ` ${sinceText(since)}` : ""}
        </>
      ),
      action: a.container
        ? { label: "Reiniciar", run: () => run(() => api.dockerAction(a.container!, "restart"), `${a.name} se está reiniciando`) }
        : { label: "Abrir", run: () => openApp(a) },
    });
  }
  const downContainers = new Set(apps.filter((a) => a.container && status[String(a.id)]?.online === false).map((a) => a.container));
  for (const c of containers.filter((c) => crashed(c) && !downContainers.has(c.name))) {
    items.push({
      key: `crash-${c.name}`,
      bad: true,
      text: (
        <>
          <b className="font-semibold">{c.name}</b> se apagó por un error
        </>
      ),
      action: { label: "Encender", run: () => run(() => api.dockerAction(c.name, "start"), `${c.name} encendido`) },
    });
  }
  if (server.kind === "ready") {
    for (const d of server.info.disks.filter((d) => pct(d.used, d.size) >= 90)) {
      items.push({ key: `disk-${d.mount}`, bad: true, text: `«${diskName(d.mount)}» está al ${pct(d.used, d.size)} %` });
    }
    if (server.info.rebootRequired) {
      items.push({ key: "reboot", text: "El servidor pide reiniciarse para terminar una actualización", action: { label: "Reiniciar…", run: () => rebootServer(toast) } });
    }
  }
  const fresh = apps.filter((a) => a.isNew).length;
  if (fresh > 0) {
    items.push({ key: "new", text: fresh === 1 ? "Encontramos 1 app nueva" : `Encontramos ${fresh} apps nuevas`, action: { label: "Ver", run: () => setView("discovery") } });
  }
  if (update) {
    items.push({ key: "update", text: `Hay una versión nueva del hub (${update.version})`, action: { label: "Ver", run: () => setView("settings") } });
  }

  const max = size === "l" ? 8 : size === "m" ? 2 : 1;
  const more = items.length - max;

  return (
    <Card title="Novedades" right={items.length > 0 ? <span className="rounded-full bg-line px-1.5 font-semibold text-fg">{items.length}</span> : undefined}>
      {items.length === 0 ? (
        <div className="flex items-start gap-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ok/15 text-ok" aria-hidden="true">
            <IconCheck size={15} stroke={2.4} />
          </span>
          <p className="m-0 text-muted">{size === "s" ? "Nada nuevo." : "Nada nuevo. Aquí verás apps nuevas, actualizaciones y lo que falle."}</p>
        </div>
      ) : (
        <>
          {items.slice(0, max).map((n) => (
            <div key={n.key} className="flex min-h-7 items-center gap-2.5">
              <span className={`dot shrink-0 ${n.bad ? "bg-bad" : "bg-action"}`} aria-hidden="true" />
              <span className={`min-w-0 flex-1 leading-snug ${size === "s" ? "line-clamp-3 text-[12.5px]" : ""}`}>{n.text}</span>
              {n.action && size !== "s" && (
                <button className={mini} onClick={n.action.run}>
                  {n.action.label}
                </button>
              )}
            </div>
          ))}
          {more > 0 && <span className="text-[12px] text-muted">{more === 1 ? "y 1 más" : `y ${more} más`}</span>}
        </>
      )}
    </Card>
  );
}

/* ---------- W9 · Acciones del servidor ---------- */

async function rebootServer(toast: ReturnType<typeof useHub.getState>["toast"]) {
  const ok = await askConfirm({
    title: "¿Reiniciar el servidor?",
    message: "Todas tus apps dejarán de funcionar un par de minutos, hasta que vuelva a encenderse.",
    confirmLabel: "Reiniciar",
    danger: true,
  });
  if (!ok) return;
  try {
    await api.serverReboot();
    toast("El servidor se está reiniciando. Tardará un par de minutos.");
  } catch (e) {
    toast(errorText(e), "error");
  }
}

export function ServerActionsWidget({ size }: WidgetProps) {
  const host = useContext(WidgetHost);
  const setView = useHub((s) => s.setView);
  const openTerminal = useHub((s) => s.openTerminal);
  const toast = useHub((s) => s.toast);

  const actions: Action[] = [
    { key: "scan", label: "Buscar apps nuevas", short: "Buscar apps", hint: "Mira qué apps hay en el servidor y añade las nuevas", icon: (px) => <IconRadar size={px} stroke={1.8} />, run: host.scan },
    { key: "term", label: "Abrir terminal", short: "Terminal", hint: "Una consola conectada a tu servidor", icon: (px) => <IconTerminal2 size={px} stroke={1.8} />, run: () => openTerminal() },
    { key: "docker", label: "Contenedores", hint: "Encender, apagar y ver sus registros", icon: (px) => <IconBrandDocker size={px} stroke={1.8} />, run: () => setView("docker") },
    { key: "reboot", label: "Reiniciar servidor…", short: "Reiniciar…", hint: "Te pedimos confirmación antes", icon: (px) => <IconPower size={px} stroke={1.8} />, run: () => rebootServer(toast), danger: true },
  ];
  return <ActionGrid size={size} title="Acciones del servidor" actions={actions} />;
}
