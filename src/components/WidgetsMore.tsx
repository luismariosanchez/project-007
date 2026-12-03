import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  IconAlertTriangle,
  IconCheck,
  IconHeartbeat,
  IconLoader2,
  IconPlayerPlayFilled,
  IconRadar,
  IconRefresh,
  IconRotate,
  IconSettings,
  IconWorldWww,
} from "@tabler/icons-react";
import qrcode from "qrcode-generator";
import { api, errorText, type Container } from "../lib/api";
import { AppIcon } from "../lib/icons";
import { useHub } from "../lib/store";
import { useStored } from "../lib/stored";
import { askConfirm } from "./Confirm";
import { Card, cardIconBtn, mini, type WidgetProps } from "./Widgets";

/** Lo que algunos widgets piden al inicio (abrir el diálogo de añadir, buscar apps…). */
export const WidgetHost = createContext<{ addWeb: () => void; scan: () => void }>({ addWeb: () => {}, scan: () => {} });

/* ---------- W8 · Notas ---------- */

export function NotesWidget({ size }: WidgetProps) {
  const [text, setText] = useStored<string>("homelab-hub.notes", "");
  return (
    <Card title="Notas">
      <textarea
        className="min-h-0 w-full flex-1 resize-none rounded-[10px] border-0 bg-bg px-3 py-2 leading-[1.55] text-fg outline-none placeholder:text-faint focus:ring-3 focus:ring-accent-soft"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={size === "s" ? "Escribe aquí…" : "La lista de la compra, una idea, un teléfono… Se guarda sola en este PC."}
        aria-label="Notas"
        spellCheck
      />
    </Card>
  );
}

/* ---------- W9 · Acciones rápidas ---------- */

export interface Action {
  key: string;
  label: string;
  /** Texto corto para el tamaño pequeño. */
  short?: string;
  hint: string;
  icon: (px: number) => ReactNode;
  run: () => void;
  /** Acción delicada (p. ej. reiniciar el servidor): en rojo. */
  danger?: boolean;
}

/** Botones de acción adaptados al tamaño: 2×2 en pequeño, rejilla en mediano y lista con explicación en grande. */
export function ActionGrid({ size, title, actions }: { size: WidgetProps["size"]; title: string; actions: Action[] }) {
  const tone = (a: Action) => (a.danger ? "text-bad" : "text-accent");
  if (size === "s") {
    return (
      <Card>
        <div className="grid flex-1 grid-cols-2 gap-1.5" role="group" aria-label={title}>
          {actions.slice(0, 4).map((a) => (
            <button
              key={a.key}
              className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-[12px] bg-line/40 px-1 text-[12px] font-medium transition-colors hover:bg-line/80 ${a.danger ? "text-bad" : ""}`}
              onClick={a.run}
              title={a.hint}
            >
              <span className={tone(a)}>{a.icon(20)}</span>
              <span className="max-w-full truncate">{a.short ?? a.label}</span>
            </button>
          ))}
        </div>
      </Card>
    );
  }
  return (
    <Card title={title}>
      <div className={`grid gap-1.5 ${size === "m" ? "flex-1 grid-cols-2" : "auto-rows-min grid-cols-1"}`}>
        {actions.slice(0, size === "m" ? 4 : undefined).map((a) => (
          <button
            key={a.key}
            className={`flex min-h-11 min-w-0 items-center gap-2.5 rounded-[11px] bg-line/40 px-3 py-1.5 text-left transition-colors hover:bg-line/80 ${a.danger ? "text-bad" : ""}`}
            onClick={a.run}
            title={size === "m" ? a.hint : undefined}
          >
            <span className={`shrink-0 ${tone(a)}`}>{a.icon(18)}</span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-[13px] font-medium">{a.label}</span>
              {size === "l" && <span className="text-[12px] leading-snug text-muted">{a.hint}</span>}
            </span>
          </button>
        ))}
      </div>
    </Card>
  );
}

export function ActionsWidget({ size }: WidgetProps) {
  const host = useContext(WidgetHost);
  const setView = useHub((s) => s.setView);
  const toast = useHub((s) => s.toast);
  const [checking, setChecking] = useState(false);

  const actions: Action[] = [
    { key: "web", label: "Añadir web", hint: "Pon una dirección y aparece en tus apps", icon: (px) => <IconWorldWww size={px} stroke={1.8} />, run: host.addWeb },
    { key: "scan", label: "Buscar apps", hint: "Mira si hay apps nuevas en tu servidor", icon: (px) => <IconRadar size={px} stroke={1.8} />, run: host.scan },
    {
      key: "check",
      label: "Comprobar",
      hint: "Mira ahora mismo si todas tus apps responden",
      icon: (px) => (checking ? <IconLoader2 size={px} className="animate-spin" /> : <IconHeartbeat size={px} stroke={1.8} />),
      run: async () => {
        setChecking(true);
        try {
          await api.refreshStatus();
          toast("Apps comprobadas");
        } catch (e) {
          toast(errorText(e), "error");
        } finally {
          setChecking(false);
        }
      },
    },
    { key: "settings", label: "Ajustes", hint: "Servidor, aspecto y avisos", icon: (px) => <IconSettings size={px} stroke={1.8} />, run: () => setView("settings") },
  ];
  return <ActionGrid size={size} title="Acciones rápidas" actions={actions} />;
}

/* ---------- W7 · Contenedores ---------- */

type DockerState = "loading" | "ready" | "nossh" | "error";

export function ContainersWidget({ size }: WidgetProps) {
  const setView = useHub((s) => s.setView);
  const toast = useHub((s) => s.toast);
  const [list, setList] = useState<Container[] | null>(null);
  const [state, setState] = useState<DockerState>("loading");
  const [busy, setBusy] = useState("");

  const load = useCallback(async (fresh: boolean) => {
    try {
      const s = await api.getSettings();
      if (!s.sshTarget.trim()) return setState("nossh");
      // Lo último que vio la vigilancia de fondo; si no hay nada, se pregunta al servidor.
      const cached = fresh ? null : await api.dockerCached();
      setList(cached ?? (await api.dockerList()));
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    load(false);
    const t = setInterval(() => load(false), 60_000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (c: Container, a: "start" | "restart") => {
    if (a === "restart" && !(await askConfirm({ title: `¿Reiniciar ${c.name}?`, message: "Dejará de funcionar unos segundos.", confirmLabel: "Reiniciar" }))) return;
    setBusy(c.name);
    try {
      await api.dockerAction(c.name, a);
      toast(a === "start" ? `${c.name} encendido` : `${c.name} reiniciado`);
      await load(true);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy("");
    }
  };

  const running = list?.filter((c) => c.state === "running") ?? [];
  const stopped = list?.filter((c) => c.state !== "running") ?? [];
  // Primero los apagados, que son los que suelen pedir algo.
  const rows = [...stopped, ...running].slice(0, size === "l" ? 8 : 2);

  const right =
    state === "ready" ? (
      <>
        <button className={cardIconBtn} onClick={() => load(true)} aria-label="Actualizar" title="Actualizar">
          <IconRefresh size={14} />
        </button>
        <button className="text-accent hover:underline" onClick={() => setView("docker")}>
          Ver todos
        </button>
      </>
    ) : undefined;

  return (
    <Card title="Contenedores" right={right}>
      {state === "loading" && (
        <p className="m-0 flex items-center gap-2 text-muted">
          <IconLoader2 size={14} className="animate-spin" /> Preguntando al servidor…
        </p>
      )}
      {state === "nossh" && (
        <>
          <p className="m-0 text-muted">Conecta tu servidor en Ajustes para ver sus contenedores.</p>
          <button className="btn h-7 self-start" onClick={() => setView("settings")}>
            Ir a Ajustes
          </button>
        </>
      )}
      {state === "error" && (
        <p className="m-0 flex items-center gap-2 text-muted">
          <IconAlertTriangle size={15} className="text-warn" /> No hemos podido hablar con el servidor.
          <button className="text-accent hover:underline" onClick={() => load(true)}>
            Reintentar
          </button>
        </p>
      )}
      {state === "ready" && list && (
        <>
          <div className="flex items-baseline gap-5 leading-none">
            <span>
              <span className="text-[24px] font-bold tracking-[-0.02em]">{running.length}</span> <span className="text-[12px] text-muted">{running.length === 1 ? "encendido" : "encendidos"}</span>
            </span>
            <span>
              <span className={`text-[24px] font-bold tracking-[-0.02em] ${stopped.length ? "text-fg" : "text-muted"}`}>{stopped.length}</span>{" "}
              <span className="text-[12px] text-muted">{stopped.length === 1 ? "apagado" : "apagados"}</span>
            </span>
          </div>
          <div className="flex flex-col gap-1">
            {rows.map((c) => {
              const on = c.state === "running";
              return (
                <div key={c.id} className="flex min-h-7 items-center gap-2.5">
                  <span className={`dot ${on ? "bg-ok" : "bg-faint"}`} aria-hidden="true" />
                  <span className="min-w-0 truncate font-medium">{c.name}</span>
                  <span className="shrink-0 text-[12px] text-muted">{on ? "Encendido" : "Apagado"}</span>
                  {on ? (
                    size === "l" && (
                      <button className={`${cardIconBtn} ml-auto`} onClick={() => act(c, "restart")} disabled={!!busy} aria-label={`Reiniciar ${c.name}`} title="Reiniciar">
                        {busy === c.name ? <IconLoader2 size={14} className="animate-spin" /> : <IconRotate size={14} />}
                      </button>
                    )
                  ) : (
                    <button className={mini} onClick={() => act(c, "start")} disabled={!!busy}>
                      {busy === c.name ? <IconLoader2 size={13} className="animate-spin" /> : <IconPlayerPlayFilled size={11} />}
                      Encender
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </Card>
  );
}

/* ---------- W13 · Abrir en el móvil (QR) ---------- */

// Las direcciones pueden llevar tildes: se codifican en UTF-8.
qrcode.stringToBytes = (s: string) => Array.from(new TextEncoder().encode(s));

function QrCode({ text, px }: { text: string; px: number }) {
  const { d, n } = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { d, n };
  }, [text]);
  return (
    <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} width={px} height={px} className="shrink-0 rounded-[10px] bg-white" shapeRendering="crispEdges" role="img" aria-label={`Código QR de ${text}`}>
      <path d={d} fill="#000" />
    </svg>
  );
}

/** Direcciones que solo funcionan en este PC: el móvil no llegaría. */
function onlyHere(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === "localhost" || h.startsWith("127.") || h === "[::1]" || h.endsWith(".localhost");
  } catch {
    return false;
  }
}

export function QrWidget({ size }: WidgetProps) {
  const apps = useHub((s) => s.apps);
  const [appId, setAppId] = useStored<number | null>("homelab-hub.qr-app", null);
  const [picking, setPicking] = useState(false);
  const app = apps.find((a) => a.id === appId) ?? apps[0];

  if (!app) {
    return (
      <Card title="Ábrelo en el móvil">
        <p className="m-0 text-muted">Cuando tengas apps, aquí verás un código para abrirlas en el navegador del móvil.</p>
      </Card>
    );
  }

  const right = (
    <button className="font-medium text-accent hover:underline" onClick={() => setPicking((v) => !v)} aria-expanded={picking}>
      {picking ? "Cancelar" : size === "s" ? "Elegir" : "Elegir otra web"}
    </button>
  );

  // Elegir la web: la lista ocupa el sitio del código hasta que se elige una.
  if (picking) {
    return (
      <Card title="Ábrelo en el móvil" right={right}>
        <div className="flex flex-col gap-0.5" role="listbox" aria-label="Web que quieres abrir en el móvil">
          {apps.map((a) => (
            <button
              key={a.id}
              role="option"
              aria-selected={a.id === app.id}
              className="flex min-h-8 items-center gap-2.5 rounded-[9px] px-1.5 text-left transition-colors hover:bg-line/60"
              onClick={() => {
                setAppId(a.id);
                setPicking(false);
              }}
            >
              <AppIcon app={a} size={22} solid />
              <span className="min-w-0 flex-1 truncate">{a.name}</span>
              {a.id === app.id && <IconCheck size={14} stroke={2.4} className="text-accent" />}
            </button>
          ))}
        </div>
      </Card>
    );
  }

  const text = (
    <span className="leading-snug">
      Escanéalo con la cámara y <b className="font-semibold">{app.name}</b> se abrirá en el navegador del móvil (Chrome, Safari…).
    </span>
  );
  const note = onlyHere(app.url) ? (
    <span className="flex items-start gap-1.5 text-[12px] leading-snug text-warn">
      <IconAlertTriangle size={14} className="mt-px shrink-0" /> Esta dirección solo funciona en este PC: el móvil no podrá abrirla.
    </span>
  ) : (
    <span className="text-[12px] leading-snug text-muted">Es la versión web: no hace falta instalar nada en el móvil. Fuera de casa, el móvil necesita Tailscale.</span>
  );

  if (size === "s") {
    return (
      <Card title="Ábrelo en el móvil" right={right}>
        <div className="flex flex-1 flex-col items-center justify-center gap-1" title="Escanéalo con la cámara del móvil: se abre en su navegador">
          <QrCode text={app.url} px={78} />
          <span className="max-w-full truncate text-[12px] text-muted">{app.name}</span>
        </div>
      </Card>
    );
  }

  if (size === "m") {
    return (
      <Card title="Ábrelo en el móvil" right={right}>
        <div className="flex flex-1 items-center gap-4">
          <QrCode text={app.url} px={100} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            {text}
            {note}
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card title="Ábrelo en el móvil" right={right}>
      <div className="flex flex-1 items-center justify-center">
        <QrCode text={app.url} px={196} />
      </div>
      {text}
      {note}
    </Card>
  );
}
