import { useEffect, useRef, useState } from "react";
import { IconCheck, IconDownload, IconPlugConnected, IconUpload } from "@tabler/icons-react";
import { api, errorText, type Settings } from "../lib/api";
import { useHub } from "../lib/store";

export function SettingsPage() {
  const toast = useHub((s) => s.toast);
  const [s, setS] = useState<Settings | null>(null);
  const [hosts, setHosts] = useState("");
  const [ports, setPorts] = useState("");
  const [error, setError] = useState("");
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.getSettings().then((v) => {
      setS(v);
      setHosts(v.scanHosts.join(", "));
      setPorts(v.extraPorts.join(", "));
    });
  }, []);

  if (!s) return null;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });

  const build = (): Settings | null => {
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
      projectsDir: s.projectsDir.trim() || "~/webserver",
      scanHosts: hosts.split(/[\s,]+/).filter(Boolean),
      extraPorts: extra,
      discoveryIntervalMin: Math.max(1, Math.round(s.discoveryIntervalMin) || 10),
      healthIntervalSec: Math.max(10, Math.round(s.healthIntervalSec) || 30),
    };
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const v = build();
    if (!v) return;
    try {
      await api.saveSettings(v);
      setS(v);
      toast("Ajustes guardados");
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

  const toggle = (k: "autoAdd" | "notify" | "scanEnabled" | "scanSelf", label: string) => (
    <label className="-mx-2 flex cursor-pointer items-center justify-between gap-4 rounded-lg px-2 py-1.5 text-[13px] transition-colors hover:bg-hover/60">
      {label}
      <input type="checkbox" role="switch" className="switch" checked={s[k]} onChange={(e) => set(k, e.target.checked)} />
    </label>
  );

  return (
    <form onSubmit={save} className="mx-auto flex max-w-2xl flex-col gap-6 px-8 py-7">
      <h1 className="page-title">Ajustes</h1>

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
          <input className="field" value={s.projectsDir} onChange={(e) => set("projectsDir", e.target.value)} placeholder="~/webserver" />,
        )}
      </section>

      <section className="surface flex flex-col gap-4 p-5">
        <h2 className="section-title">Descubrimiento</h2>
        {toggle("autoAdd", "Añadir solas las apps nuevas a la pantalla de inicio")}
        {toggle("notify", "Avisar con una notificación de Windows")}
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
            <input className="field" type="number" min={1} value={s.discoveryIntervalMin} onChange={(e) => set("discoveryIntervalMin", Number(e.target.value))} />,
          )}
          {field(
            "Comprobar estado cada (s)",
            "Mínimo 10.",
            <input className="field" type="number" min={10} value={s.healthIntervalSec} onChange={(e) => set("healthIntervalSec", Number(e.target.value))} />,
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
