import { useEffect, useState } from "react";
import { IconChecklist, IconRocket, IconServer2 } from "@tabler/icons-react";
import { api, errorText } from "../lib/api";
import { useHub } from "../lib/store";

/**
 * Asistente para preparar un servidor nuevo: comprueba requisitos (hubctl doctor) y crea
 * la carpeta de despliegue con deploy.sh, Caddy y el timer de systemd (hubctl init).
 */
export function ServerSetup({ onReady }: { onReady: () => void }) {
  const setView = useHub((s) => s.setView);
  const toast = useHub((s) => s.toast);
  const [dir, setDir] = useState("");
  const [ts, setTs] = useState("");
  const [ip, setIp] = useState("");
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState<"doctor" | "init" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.getSettings().then((s) => setDir(s.projectsDir));
  }, []);

  const run = async (kind: "doctor" | "init") => {
    setBusy(kind);
    setError("");
    setOut(kind === "init" ? "Preparando el servidor (puede tardar si hay que descargar Caddy)…" : "Comprobando…");
    try {
      const text = kind === "doctor" ? await api.projectServerDoctor() : await api.projectServerInit(ts, ip);
      setOut(text.trim());
      if (kind === "init") {
        toast("Servidor preparado");
        onReady();
      }
    } catch (e) {
      setOut("");
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const line = (l: string, i: number) => {
    const cls = /^(FALTA|ERR)/.test(l) ? "text-bad" : l.startsWith("WARN") ? "text-warn" : /^(OK|✓|  ✓)/.test(l) ? "text-ok" : "";
    return (
      <div key={i} className={cls}>
        {l}
      </div>
    );
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5 px-8 py-7">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-card text-accent">
          <IconServer2 size={22} stroke={1.75} />
        </div>
        <div>
          <h1 className="page-title">Preparar el servidor</h1>
          <p className="text-[13px] text-muted">
            No hay un entorno de despliegue en <code className="kbd">{dir || "…"}</code>. La app puede crearlo por ti.
          </p>
        </div>
      </div>

      <section className="surface flex flex-col gap-3 p-5 text-[13px] leading-relaxed text-muted">
        <p>Se creará en el servidor, sin tocar nada que ya exista:</p>
        <ul className="list-disc pl-5">
          <li>
            <code>hub.conf</code> con tu nombre de Tailscale e IP de la LAN (editable).
          </li>
          <li>
            <code>sites.conf</code>, <code>deploy.sh</code> y las carpetas de repos, Dockerfiles y variables.
          </li>
          <li>Un Caddy en Docker que publica cada proyecto con HTTPS en su propio puerto.</li>
          <li>
            Un timer de systemd (<code>--user</code>) que despliega los commits nuevos cada minuto.
          </li>
        </ul>
        <p>
          Requisitos: Docker con <code>docker compose</code> usable sin sudo, <code>git</code> y systemd. Tailscale es opcional.
        </p>
        <div className="grid grid-cols-2 gap-3 pt-1">
          <label className="flex flex-col gap-1">
            <span className="font-medium text-fg">Nombre de Tailscale (opcional)</span>
            <input className="field" value={ts} onChange={(e) => setTs(e.target.value)} placeholder="Autodetectar" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-fg">IP de la LAN (opcional)</span>
            <input className="field" value={ip} onChange={(e) => setIp(e.target.value)} placeholder="Autodetectar" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button className="btn" onClick={() => run("doctor")} disabled={busy !== null}>
            <IconChecklist size={15} />
            {busy === "doctor" ? "Comprobando…" : "Comprobar requisitos"}
          </button>
          <button className="btn-primary" onClick={() => run("init")} disabled={busy !== null}>
            <IconRocket size={15} />
            {busy === "init" ? "Preparando…" : "Preparar servidor"}
          </button>
          <button className="btn ml-auto" onClick={() => setView("settings")}>
            Cambiar carpeta en Ajustes
          </button>
        </div>
      </section>

      {error && <p className="alert-bad select-text whitespace-pre-wrap">{error}</p>}
      {out && (
        <pre className="max-h-[50vh] select-text overflow-auto whitespace-pre-wrap rounded-md bg-panel p-3 font-mono text-[12px] leading-relaxed text-muted">
          {out.split("\n").map(line)}
        </pre>
      )}
    </div>
  );
}
