import { useEffect, useRef, useState } from "react";
import { IconCheck, IconDeviceDesktop, IconDownload, IconMoon, IconPlugConnected, IconRefresh, IconSun, IconUpload } from "@tabler/icons-react";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { api, errorText, type Settings, type UpdateInfo } from "../lib/api";
import { defaults } from "../lib/defaults";
import { useHub } from "../lib/store";

const THEMES = [
  { value: "light", label: "Claro", icon: IconSun },
  { value: "dark", label: "Oscuro", icon: IconMoon },
  { value: "system", label: "Sistema", icon: IconDeviceDesktop },
] as const;

export function SettingsPage() {
  const theme = useHub((s) => s.theme);
  const setTheme = useHub((s) => s.setTheme);
  const advanced = useHub((s) => s.advanced);
  const setAdvanced = useHub((s) => s.setAdvanced);

  return (
    <div className="mx-auto flex max-w-[640px] flex-col gap-5 px-6 py-6">
      <h1 className="page-title">Ajustes</h1>
      <section className="surface flex flex-wrap items-center justify-between gap-3 p-5">
        <h2 id="appearance-title" className="section-title">Apariencia</h2>
        <fieldset aria-labelledby="appearance-title" className="grid grid-cols-3 gap-0.5 rounded-xl bg-hover p-1">
          {THEMES.map(({ value, label, icon: ThemeIcon }) => (
            <label key={value} className="cursor-pointer">
              <input type="radio" name="theme" value={value} className="peer sr-only" checked={theme === value} onChange={() => setTheme(value)} />
              <span className="flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium text-muted transition-colors peer-checked:bg-card peer-checked:text-accent peer-checked:shadow-card peer-focus-visible:ring-2 peer-focus-visible:ring-accent">
                <ThemeIcon size={15} stroke={1.75} aria-hidden="true" />
                {label}
              </span>
            </label>
          ))}
        </fieldset>
      </section>
      <section className="surface flex items-center justify-between gap-4 p-5">
        <label htmlFor="advanced-mode" className="flex flex-col gap-0.5">
          <span className="font-medium">Mostrar Proyectos y Contenedores</span>
          <span className="text-[12px] text-muted">Para gestionar Docker y publicar webs desde GitHub. Aparecen en la barra superior.</span>
        </label>
        <input
          id="advanced-mode"
          type="checkbox"
          role="switch"
          className="switch"
          checked={advanced}
          onChange={(e) => setAdvanced(e.target.checked)}
        />
      </section>
      <ServerSettings />
      <UpdatesSection />
    </div>
  );
}

/** Versión instalada y actualizaciones (firmadas, desde GitHub Releases). */
function UpdatesSection() {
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

  return (
    <section className="surface flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="section-title">Actualizaciones</h2>
          <p className="text-[12px] text-faint">Versión instalada: {version || "…"}. El hub busca versiones nuevas solo y te avisa.</p>
        </div>
        <button type="button" className="btn" onClick={check} disabled={state.k === "checking" || state.k === "installing"}>
          <IconRefresh size={15} className={state.k === "checking" ? "animate-spin" : ""} />
          Buscar actualizaciones
        </button>
      </div>
      {state.k === "latest" && <p className="text-[13px] text-ok">Tienes la última versión.</p>}
      {state.k === "error" && <p className="select-text text-[13px] text-bad">{state.text}</p>}
      {state.k === "available" && (
        <div className="flex flex-col gap-2 rounded-lg bg-accent-soft p-3">
          <p className="text-[13px] font-medium">Homelab Hub {state.info.version} disponible</p>
          {state.info.notes && <p className="select-text whitespace-pre-wrap text-[12px] text-muted">{state.info.notes}</p>}
          <div>
            <button type="button" className="btn-primary" onClick={install}>
              Instalar y reiniciar
            </button>
          </div>
        </div>
      )}
      {state.k === "installing" && (
        <p className="text-[13px] text-muted">Descargando e instalando{state.pct !== null ? `… ${state.pct} %` : "…"} El hub se reiniciará solo.</p>
      )}
    </section>
  );
}

/** Iniciar con Windows: lo guarda el propio sistema (no va con el resto de ajustes). */
function AutostartToggle() {
  const toast = useHub((s) => s.toast);
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    api.autostartGet().then(setOn).catch(() => setOn(false));
  }, []);
  return (
    <label className="-mx-2 flex cursor-pointer items-center justify-between gap-4 rounded-lg px-2 py-1.5 text-[13px] transition-colors hover:bg-hover/60">
      <span>
        Iniciar con Windows <span className="text-faint">(escondido en la bandeja)</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        disabled={on === null}
        checked={!!on}
        onChange={async (e) => {
          const v = e.target.checked;
          try {
            await api.autostartSet(v);
            setOn(v);
            toast(v ? "El hub se abrirá al iniciar sesión" : "El hub ya no se abrirá al iniciar sesión");
          } catch (err) {
            toast(errorText(err), "error");
          }
        }}
      />
    </label>
  );
}

function ServerSettings() {
  const toast = useHub((s) => s.toast);
  const [s, setS] = useState<Settings | null>(null);
  const [hosts, setHosts] = useState("");
  const [ports, setPorts] = useState("");
  const [error, setError] = useState("");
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
  }, []);

  if (!s) return error ? <p className="alert-bad" role="alert">{error}</p> : null;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });

  const build = (): Settings | null => {
    const d = defaults();
    const extra = ports
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (extra.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) {
      setError("Los puertos extra deben ser números entre 1 y 65535");
      return null;
    }
    return {
      ...s,
      sshTarget: s.sshTarget.trim(),
      dockerUrlHost: s.dockerUrlHost.trim(),
      projectsDir: s.projectsDir.trim() || defaults().projectsDir,
      scanHosts: hosts.split(/[\s,]+/).filter(Boolean),
      extraPorts: extra,
      discoveryIntervalMin: Math.max(d.discoveryIntervalMinMin, Math.round(s.discoveryIntervalMin) || d.discoveryIntervalMin),
      healthIntervalSec: Math.max(d.healthIntervalSecMin, Math.round(s.healthIntervalSec) || d.healthIntervalSec),
      dockerIntervalSec: Math.max(d.dockerIntervalSecMin, Math.round(s.dockerIntervalSec) || d.dockerIntervalSec),
    };
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const v = build();
    if (!v) return;
    try {
      const warning = await api.saveSettings(v);
      setS(v);
      if (warning) toast(warning, "error");
      else toast("Ajustes guardados");
    } catch (err) {
      setError(errorText(err));
    }
  };

  const testSsh = async () => {
    const v = build();
    if (!v) return;
    setTesting(true);
    setTest(null);
    try {
      await api.saveSettings(v);
      const list = await api.dockerList();
      setTest({ ok: true, text: `Conectado: ${list.length} contenedores encontrados` });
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
      const withSettings = confirm("¿Sustituir también los ajustes (SSH, descubrimiento…) por los del archivo?\n\nCancelar = importar solo las apps.");
      const n = await api.importConfig(json, withSettings);
      if (withSettings) {
        const v = await api.getSettings();
        setS(v);
        setHosts(v.scanHosts.join(", "));
        setPorts(v.extraPorts.join(", "));
      }
      toast(`Configuración importada · ${n} apps nuevas`);
    } catch (err) {
      toast(errorText(err), "error");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const field = (label: string, hint: string, input: React.ReactNode) => (
    <label className="flex flex-col gap-1">
      <span className="text-[13px] font-medium">{label}</span>
      {input}
      <span className="text-[12px] text-faint">{hint}</span>
    </label>
  );

  const toggle = (k: "autoAdd" | "notify" | "scanEnabled" | "scanSelf" | "notifyDown" | "notifyDeploy", label: string) => (
    <label className="-mx-2 flex cursor-pointer items-center justify-between gap-4 rounded-lg px-2 py-1.5 text-[13px] transition-colors hover:bg-hover/60">
      {label}
      <input type="checkbox" role="switch" className="switch" checked={s[k]} onChange={(e) => set(k, e.target.checked)} />
    </label>
  );

  return (
    <form onSubmit={save} className="flex flex-col gap-6">
      <section className="surface flex flex-col gap-4 p-5">
        <h2 className="section-title">Docker por SSH</h2>
        {field(
          "Destino SSH",
          "Usuario y equipo del servidor, p. ej. usuario@mi-servidor (o usuario@192.168.1.10). Necesita clave SSH sin contraseña (o Tailscale SSH) y que el usuario pueda usar docker.",
          <input className="field" value={s.sshTarget} onChange={(e) => set("sshTarget", e.target.value)} placeholder="usuario@mi-servidor" />,
        )}
        {field(
          "Host para las URLs de los contenedores",
          "Vacío = se deduce del destino SSH usando el nombre de Tailscale (p. ej. mi-servidor.tu-tailnet.ts.net).",
          <input className="field" value={s.dockerUrlHost} onChange={(e) => set("dockerUrlHost", e.target.value)} placeholder="mi-servidor.tu-tailnet.ts.net" />,
        )}
        {field(
          "Consultar contenedores cada (s)",
          `Para la bandeja, el buscador y los avisos de caídas. Mínimo ${defaults().dockerIntervalSecMin}.`,
          <input className="field" type="number" min={defaults().dockerIntervalSecMin} value={s.dockerIntervalSec} onChange={(e) => set("dockerIntervalSec", Number(e.target.value))} />,
        )}
        <div className="flex items-center gap-3">
          <button type="button" className="btn" onClick={testSsh} disabled={testing || !s.sshTarget.trim()}>
            <IconPlugConnected size={15} />
            {testing ? "Probando…" : "Probar conexión"}
          </button>
          {test && <span className={`select-text text-[13px] ${test.ok ? "text-ok" : "text-bad"}`}>{test.text}</span>}
        </div>
      </section>

      <section className="surface flex flex-col gap-4 p-5">
        <h2 className="section-title">Proyectos</h2>
        {field(
          "Carpeta de despliegue en el servidor",
          "Donde viven sites.conf, deploy.sh y Caddy. Si no existe, la página Proyectos te ofrece prepararla automáticamente.",
          <input className="field" value={s.projectsDir} onChange={(e) => set("projectsDir", e.target.value)} placeholder={defaults().projectsDir} />,
        )}
      </section>

      <section className="surface flex flex-col gap-4 p-5">
        <h2 className="section-title">Escritorio</h2>
        {field(
          "Atajo global del buscador",
          "Abre el buscador desde cualquier sitio de Windows, aunque el hub esté en la bandeja. Ejemplos: Alt+Space, Ctrl+Shift+Space, Super+J. Vacío = desactivado.",
          <input className="field" value={s.globalHotkey} onChange={(e) => set("globalHotkey", e.target.value)} placeholder={defaults().globalHotkey} spellCheck={false} />,
        )}
        <AutostartToggle />
        {toggle("notifyDown", "Avisar si una app deja de responder o un contenedor se cae")}
        {toggle("notifyDeploy", "Avisar cuando termina un despliegue (si el hub no está en primer plano)")}
      </section>

      <section className="surface flex flex-col gap-4 p-5">
        <h2 className="section-title">Descubrimiento</h2>
        {toggle("autoAdd", "Añadir solas las apps nuevas a la pantalla de inicio")}
        {toggle("notify", "Avisar con una notificación de Windows de las apps nuevas")}
        {toggle("scanEnabled", "Escanear puertos de los equipos de Tailscale")}
        {toggle("scanSelf", "Incluir este PC en el escaneo")}
        {field(
          "Equipos a escanear",
          "Separados por comas. Vacío = todos los equipos en línea del tailnet (excepto móviles).",
          <input className="field" value={hosts} onChange={(e) => setHosts(e.target.value)} placeholder="mi-servidor" />,
        )}
        {field(
          "Puertos extra",
          "Además de los habituales de homelab (80, 443, 8080, 8096, 9443…).",
          <input className="field" value={ports} onChange={(e) => setPorts(e.target.value)} placeholder="8765, 9999" />,
        )}
        <div className="grid grid-cols-2 gap-4">
          {field(
            "Buscar cada (min)",
            "Mínimo 1.",
            <input className="field" type="number" min={defaults().discoveryIntervalMinMin} value={s.discoveryIntervalMin} onChange={(e) => set("discoveryIntervalMin", Number(e.target.value))} />,
          )}
          {field(
            "Comprobar estado cada (s)",
            "Mínimo 10.",
            <input className="field" type="number" min={defaults().healthIntervalSecMin} value={s.healthIntervalSec} onChange={(e) => set("healthIntervalSec", Number(e.target.value))} />,
          )}
        </div>
      </section>

      <section className="surface flex flex-col gap-3 p-5">
        <h2 className="section-title">Copia de la configuración</h2>
        <p className="text-[12px] text-faint">Exporta tus ajustes y apps a un archivo JSON para llevarlos a otro PC o compartir una configuración base.</p>
        <div className="flex gap-2">
          <button type="button" className="btn" onClick={exportConfig}>
            <IconDownload size={15} />
            Exportar
          </button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            <IconUpload size={15} />
            Importar…
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => importConfig(e.target.files?.[0])} />
        </div>
      </section>

      {error && <p className="text-[13px] text-bad">{error}</p>}
      <div className="flex justify-end">
        <button className="btn-primary">
          <IconCheck size={15} />
          Guardar
        </button>
      </div>
    </form>
  );
}
