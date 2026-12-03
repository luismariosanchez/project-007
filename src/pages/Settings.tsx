import { useEffect, useRef, useState } from "react";
import {
  IconAppWindow,
  IconBell,
  IconChevronDown,
  IconDownload,
  IconEyeOff,
  IconFolder,
  IconMoon,
  IconPower,
  IconRefresh,
  IconSearch,
  IconServer,
  IconSparkles,
  IconTerminal2,
  IconRocket,
} from "@tabler/icons-react";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { api, errorText, type Settings, type UpdateInfo } from "../lib/api";
import { defaults } from "../lib/defaults";
import { useHub } from "../lib/store";
import { askConfirm } from "../components/Confirm";
import { Group, LinkRow, Row, RowIcon, Switch } from "../components/Grouped";

const THEMES = [
  { value: "system", label: "Automático" },
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
] as const;

export function SettingsPage() {
  const toast = useHub((s) => s.toast);
  const theme = useHub((s) => s.theme);
  const setTheme = useHub((s) => s.setTheme);
  const advanced = useHub((s) => s.advanced);
  const setAdvanced = useHub((s) => s.setAdvanced);
  const setView = useHub((s) => s.setView);
  const openMode = useHub((s) => s.openMode);
  const setOpenMode = useHub((s) => s.setOpenMode);

  const [s, setS] = useState<Settings | null>(null);
  const [hosts, setHosts] = useState("");
  const [ports, setPorts] = useState("");
  const [error, setError] = useState("");
  const [hidden, setHidden] = useState<number | null>(null);
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [editServer, setEditServer] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.getSettings()
      .then((v) => {
        setS(v);
        setHosts(v.scanHosts.join(", "));
        setPorts(v.extraPorts.join(", "));
      })
      .catch((e) => setError(errorText(e)));
    api.listIgnored().then((l) => setHidden(l.length)).catch(() => setHidden(null));
    api.autostartGet().then(setAutostart).catch(() => setAutostart(false));
  }, []);

  if (!s) {
    return (
      <div className="min-h-full bg-panel">
        <div className="mx-auto max-w-[640px] px-6 py-6">{error && <p className="alert-bad" role="alert">{error}</p>}</div>
      </div>
    );
  }

  /** Normaliza y valida; null si algo no es válido (el error queda en pantalla). */
  const normalize = (v: Settings): Settings | null => {
    const d = defaults();
    const extra = ports.split(/[\s,]+/).filter(Boolean).map(Number);
    if (extra.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) {
      setError("Los puertos extra deben ser números entre 1 y 65535.");
      return null;
    }
    setError("");
    return {
      ...v,
      sshTarget: v.sshTarget.trim(),
      dockerUrlHost: v.dockerUrlHost.trim(),
      projectsDir: v.projectsDir.trim() || d.projectsDir,
      uploadDir: v.uploadDir.trim().replace(/^\/+|\/+$/g, "") || d.uploadDir,
      globalHotkey: v.globalHotkey.trim(),
      scanHosts: hosts.split(/[\s,]+/).filter(Boolean),
      extraPorts: extra,
      discoveryIntervalMin: Math.max(d.discoveryIntervalMinMin, Math.round(v.discoveryIntervalMin) || d.discoveryIntervalMin),
      healthIntervalSec: Math.max(d.healthIntervalSecMin, Math.round(v.healthIntervalSec) || d.healthIntervalSec),
      dockerIntervalSec: Math.max(d.dockerIntervalSecMin, Math.round(v.dockerIntervalSec) || d.dockerIntervalSec),
    };
  };

  /** Los ajustes se guardan solos: los interruptores al cambiar y los campos al salir de ellos. */
  const persist = async (next: Settings) => {
    const v = normalize(next);
    if (!v) return false;
    setS(v);
    try {
      const warning = await api.saveSettings(v);
      if (warning) toast(warning, "error");
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  const toggle = <K extends "autoAdd" | "notify" | "scanEnabled" | "scanSelf" | "notifyDown" | "notifyDeploy">(k: K) => (v: boolean) =>
    persist({ ...s, [k]: v });
  const edit = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const saveOnBlur = { onBlur: () => persist(s), onKeyDown: (e: React.KeyboardEvent) => e.key === "Enter" && (e.target as HTMLElement).blur() };

  const testServer = async () => {
    setTesting(true);
    setTest(null);
    try {
      if (!(await persist(s))) return;
      const list = await api.dockerList();
      setTest({ ok: true, text: `Conectado · ${list.length} contenedores` });
      setEditServer(false);
      // Que sus webs aparezcan solas en Apps sin tener que pulsar "Buscar servicios".
      // Si ya hay una búsqueda en marcha (la lanza el guardado al cambiar de servidor), no pasa nada.
      api.runDiscovery().catch(() => {});
    } catch (err) {
      setTest({ ok: false, text: errorText(err) });
    } finally {
      setTesting(false);
    }
  };

  const exportConfig = async () => {
    try {
      const json = await api.exportConfig();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      a.download = "homelab-hub-config.json";
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      toast(errorText(err), "error");
    }
  };

  const importConfig = async (file: File | undefined) => {
    if (!file) return;
    try {
      const json = await file.text();
      const withSettings = await askConfirm({
        title: "¿Sustituir también los ajustes?",
        message: "Puedes reemplazar los ajustes actuales (servidor, búsqueda…) por los del archivo, o importar solo las apps.",
        confirmLabel: "Sustituir ajustes",
        cancelLabel: "Solo las apps",
      });
      if (withSettings === null) return;
      const n = await api.importConfig(json, withSettings);
      if (withSettings) {
        const v = await api.getSettings();
        setS(v);
        setHosts(v.scanHosts.join(", "));
        setPorts(v.extraPorts.join(", "));
      }
      toast(`Configuración cargada · ${n} apps nuevas`);
    } catch (err) {
      toast(errorText(err), "error");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const numberField = (id: string, k: "discoveryIntervalMin" | "healthIntervalSec" | "dockerIntervalSec", min: number, unit: string) => (
    <span className="flex items-center gap-1.5 text-muted">
      <input
        id={id}
        className="field max-w-20 text-right"
        type="number"
        min={min}
        value={s[k]}
        onChange={(e) => edit(k, Number(e.target.value))}
        {...saveOnBlur}
      />
      {unit}
    </span>
  );

  const d = defaults();

  return (
    <div className="min-h-full bg-panel">
      <div className="mx-auto flex max-w-[640px] flex-col gap-6 px-6 pb-12 pt-6">
        <h1 className="page-title ml-3.5">Ajustes</h1>
        {error && (
          <p className="alert-bad" role="alert">
            {error}
          </p>
        )}

        <Group title="General">
          <Row icon={<RowIcon icon={IconPower} color="#8e8e93" />} label="Abrir al encender el PC" sub="Se queda escondido junto al reloj" htmlFor="autostart">
            <Switch
              id="autostart"
              checked={!!autostart}
              disabled={autostart === null}
              onChange={async (v) => {
                try {
                  await api.autostartSet(v);
                  setAutostart(v);
                } catch (err) {
                  toast(errorText(err), "error");
                }
              }}
            />
          </Row>
          <Row icon={<RowIcon icon={IconSearch} color="#0a66d9" />} label="Atajo para abrir el buscador" htmlFor="hotkey">
            <input
              id="hotkey"
              className="field max-w-40 text-center"
              value={s.globalHotkey}
              onChange={(e) => edit("globalHotkey", e.target.value)}
              placeholder="Desactivado"
              spellCheck={false}
              {...saveOnBlur}
            />
          </Row>
          <Row icon={<RowIcon icon={IconMoon} color="#5856d6" />} label="Tema">
            <div className="segmented segmented-sm" role="group" aria-label="Tema">
              {THEMES.map((t) => (
                <button key={t.value} type="button" aria-pressed={theme === t.value} onClick={() => setTheme(t.value)}>
                  {t.label}
                </button>
              ))}
            </div>
          </Row>
        </Group>

        <Group title="Apps">
          <Row icon={<RowIcon icon={IconAppWindow} color="#2e9e5b" />} label="Abrir las apps en">
            <div className="segmented segmented-sm" role="group" aria-label="Dónde abrir las apps">
              <button type="button" aria-pressed={openMode === "window"} onClick={() => setOpenMode("window")}>
                Su propia ventana
              </button>
              <button type="button" aria-pressed={openMode === "tab"} onClick={() => setOpenMode("tab")}>
                Pestañas
              </button>
            </div>
          </Row>
          <Row icon={<RowIcon icon={IconSparkles} color="#ff9500" />} label="Añadir solas las apps nuevas que encuentre" htmlFor="autoAdd">
            <Switch id="autoAdd" checked={s.autoAdd} onChange={toggle("autoAdd")} />
          </Row>
          <LinkRow icon={<RowIcon icon={IconEyeOff} color="#8e8e93" />} label="Apps ocultas" value={hidden ?? ""} onClick={() => setView("discovery")} />
        </Group>

        <Group title="Avisos">
          <Row icon={<RowIcon icon={IconBell} color="#ff3b30" />} label="Avisarme si una app deja de funcionar" htmlFor="notifyDown">
            <Switch id="notifyDown" checked={s.notifyDown} onChange={toggle("notifyDown")} />
          </Row>
          <Row icon={<RowIcon icon={IconSparkles} color="#ff9500" />} label="Avisarme cuando aparezcan apps nuevas" htmlFor="notify">
            <Switch id="notify" checked={s.notify} onChange={toggle("notify")} />
          </Row>
          {advanced && (
            <Row icon={<RowIcon icon={IconRocket} color="#0a66d9" />} label="Avisarme al terminar de publicar un proyecto" htmlFor="notifyDeploy">
              <Switch id="notifyDeploy" checked={s.notifyDeploy} onChange={toggle("notifyDeploy")} />
            </Row>
          )}
        </Group>

        <Group
          title="Servidor"
          footer={
            test ? (
              <span className={`select-text ${test.ok ? "text-ok" : "text-bad"}`}>{test.text}</span>
            ) : (
              "El hub se conecta a tu servidor por SSH a través de Tailscale."
            )
          }
        >
          <Row
            icon={<RowIcon icon={IconServer} color="#30c25a" />}
            label={s.sshTarget || "Sin configurar"}
            sub={s.sshTarget ? "Usuario y equipo del servidor" : "Indica a qué servidor conectarte"}
          >
            <button type="button" className="btn" onClick={testServer} disabled={testing || !s.sshTarget.trim()}>
              {testing ? "Probando…" : "Probar"}
            </button>
            <button type="button" className="btn" onClick={() => setEditServer(!editServer)} aria-expanded={editServer}>
              Cambiar…
            </button>
          </Row>
          {editServer && (
            <Row label="Usuario y equipo" sub="Por ejemplo usuario@mi-servidor" htmlFor="sshTarget">
              <input
                id="sshTarget"
                className="field max-w-56"
                value={s.sshTarget}
                onChange={(e) => edit("sshTarget", e.target.value)}
                placeholder="usuario@mi-servidor"
                autoFocus
                spellCheck={false}
                {...saveOnBlur}
              />
            </Row>
          )}
        </Group>

        <Group title="Archivos" footer="Es una carpeta dentro de la tuya en el servidor. Si no existe, se crea al enviar algo.">
          <Row icon={<RowIcon icon={IconFolder} color="#0a66d9" />} label="Carpeta para lo que envías" sub="Donde se guarda lo que sueltas en «Enviar al servidor»" htmlFor="uploadDir">
            <input
              id="uploadDir"
              className="field max-w-48"
              value={s.uploadDir}
              onChange={(e) => edit("uploadDir", e.target.value)}
              placeholder={defaults().uploadDir}
              spellCheck={false}
              {...saveOnBlur}
            />
          </Row>
        </Group>

        <Group title="Herramientas de servidor" footer="Para gestionar Docker y publicar webs desde GitHub. Al activarlo aparecen Proyectos y Contenedores en la barra superior.">
          <Row icon={<RowIcon icon={IconTerminal2} color="#3d4a5c" />} label="Mostrar Proyectos y Contenedores" htmlFor="advanced">
            <Switch id="advanced" checked={advanced} onChange={setAdvanced} />
          </Row>
        </Group>

        <Group title="Copia de seguridad y versión">
          <Row icon={<RowIcon icon={IconDownload} color="#0a66d9" />} label="Guardar o cargar mi configuración" sub="Tus apps y ajustes en un archivo">
            <button type="button" className="btn" onClick={exportConfig}>
              Exportar…
            </button>
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
              Importar…
            </button>
            <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => importConfig(e.target.files?.[0])} />
          </Row>
          <UpdatesRow />
        </Group>

        <details className="group/adv">
          <summary className="section-title mb-1.5 ml-3.5 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
            <IconChevronDown size={13} stroke={2.4} className="-rotate-90 transition-transform group-open/adv:rotate-0" aria-hidden="true" />
            Avanzado
          </summary>
          <div className="divide-y divide-line overflow-hidden rounded-[11px] border border-line bg-card">
            <Row label="Dirección para abrir apps de Docker" sub="Vacío = se deduce del servidor" htmlFor="dockerUrlHost">
              <input
                id="dockerUrlHost"
                className="field max-w-56"
                value={s.dockerUrlHost}
                onChange={(e) => edit("dockerUrlHost", e.target.value)}
                placeholder="mi-servidor.tu-red.ts.net"
                spellCheck={false}
                {...saveOnBlur}
              />
            </Row>
            <Row label="Carpeta de proyectos en el servidor" htmlFor="projectsDir">
              <input
                id="projectsDir"
                className="field max-w-56"
                value={s.projectsDir}
                onChange={(e) => edit("projectsDir", e.target.value)}
                placeholder={d.projectsDir}
                spellCheck={false}
                {...saveOnBlur}
              />
            </Row>
            <Row label="Buscar apps en otros equipos de la red" htmlFor="scanEnabled">
              <Switch id="scanEnabled" checked={s.scanEnabled} onChange={toggle("scanEnabled")} />
            </Row>
            <Row label="Buscar también en este PC" htmlFor="scanSelf">
              <Switch id="scanSelf" checked={s.scanSelf} onChange={toggle("scanSelf")} />
            </Row>
            <Row label="Equipos donde buscar" sub="Vacío = todos los de tu red" htmlFor="scanHosts">
              <input
                id="scanHosts"
                className="field max-w-56"
                value={hosts}
                onChange={(e) => setHosts(e.target.value)}
                placeholder="Todos"
                spellCheck={false}
                {...saveOnBlur}
              />
            </Row>
            <Row label="Puertos extra a revisar" sub="Separados por comas" htmlFor="extraPorts">
              <input
                id="extraPorts"
                className="field max-w-56"
                value={ports}
                onChange={(e) => setPorts(e.target.value)}
                placeholder="8765, 9999"
                spellCheck={false}
                {...saveOnBlur}
              />
            </Row>
            <Row label="Buscar apps nuevas cada" htmlFor="discoveryIntervalMin">
              {numberField("discoveryIntervalMin", "discoveryIntervalMin", d.discoveryIntervalMinMin, "min")}
            </Row>
            <Row label="Comprobar si las apps funcionan cada" htmlFor="healthIntervalSec">
              {numberField("healthIntervalSec", "healthIntervalSec", d.healthIntervalSecMin, "s")}
            </Row>
            <Row label="Actualizar la lista de contenedores cada" htmlFor="dockerIntervalSec">
              {numberField("dockerIntervalSec", "dockerIntervalSec", d.dockerIntervalSecMin, "s")}
            </Row>
          </div>
          <p className="mx-3.5 mt-1.5 text-[12px] text-muted">Normalmente no hace falta tocar nada de aquí.</p>
        </details>
      </div>
    </div>
  );
}

/** Versión instalada y actualizaciones (firmadas, desde GitHub Releases). */
function UpdatesRow() {
  const [version, setVersion] = useState("");
  const [state, setState] = useState<
    | { k: "idle" }
    | { k: "checking" }
    | { k: "latest" }
    | { k: "available"; info: UpdateInfo }
    | { k: "installing"; pct: number | null }
    | { k: "error"; text: string }
  >({ k: "idle" });

  useEffect(() => {
    getVersion().then(setVersion).catch(() => {});
    const un = listen<{ done: number; total: number | null }>("update-progress", (e) =>
      setState({ k: "installing", pct: e.payload.total ? Math.round((e.payload.done / e.payload.total) * 100) : null }),
    );
    return () => {
      un.then((f) => f());
    };
  }, []);

  const check = async () => {
    setState({ k: "checking" });
    try {
      const info = await api.updateCheck();
      setState(info ? { k: "available", info } : { k: "latest" });
    } catch (e) {
      setState({ k: "error", text: errorText(e) });
    }
  };

  const install = async () => {
    setState({ k: "installing", pct: null });
    try {
      await api.updateInstall();
    } catch (e) {
      setState({ k: "error", text: errorText(e) });
    }
  };

  const sub = {
    idle: "Se buscan versiones nuevas solas",
    checking: "Buscando…",
    latest: "Estás al día",
    available: state.k === "available" ? `Hay una versión nueva: ${state.info.version}` : "",
    installing: state.k === "installing" ? `Instalando${state.pct !== null ? ` · ${state.pct} %` : "…"} Se reiniciará sola` : "",
    error: state.k === "error" ? state.text : "",
  }[state.k];

  return (
    <Row
      icon={<RowIcon icon={IconRefresh} color="#8e8e93" />}
      label={`Versión ${version || "…"}`}
      sub={<span className={state.k === "error" ? "select-text text-bad" : state.k === "available" ? "text-accent" : ""}>{sub}</span>}
    >
      {state.k === "available" ? (
        <button type="button" className="btn-primary" onClick={install}>
          Instalar y reiniciar
        </button>
      ) : (
        <button type="button" className="btn" onClick={check} disabled={state.k === "checking" || state.k === "installing"}>
          Buscar actualizaciones
        </button>
      )}
    </Row>
  );
}
