import { useEffect, useState } from "react";
import { IconAlertTriangle, IconDeviceDesktop, IconRadar, IconRestore } from "@tabler/icons-react";
import { api, errorText, hostLabel, type Found, type Ignored } from "../lib/api";
import { AppIcon } from "../lib/icons";
import { useHub } from "../lib/store";
import { PageHeader } from "../components/PageHeader";

const STATE: Record<Found["state"], { label: string; cls: string }> = {
  new: { label: "Añadida", cls: "bg-accent-soft text-accent" },
  existing: { label: "Ya en inicio", cls: "bg-hover text-muted" },
  ignored: { label: "Ignorada", cls: "bg-hover text-faint" },
  available: { label: "Disponible", cls: "bg-ok/15 text-ok" },
};

function ago(ts: number) {
  const s = Math.max(0, Math.round(Date.now() / 1000 - ts));
  if (s < 60) return "hace unos segundos";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  return `hace ${Math.round(s / 3600)} h`;
}

export function Discovery() {
  const report = useHub((s) => s.report);
  const discovering = useHub((s) => s.discovering);
  const toast = useHub((s) => s.toast);
  const [ignored, setIgnored] = useState<Ignored[]>([]);

  const loadIgnored = () => api.listIgnored().then(setIgnored).catch(() => {});
  useEffect(() => {
    loadIgnored();
  }, [report]);

  const scan = () => api.runDiscovery().catch((e) => toast(errorText(e), "error"));

  const add = async (f: Found) => {
    try {
      await api.addApp({ ...f.app });
      toast(`${f.app.name} añadida`);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  const restore = async (origin: string) => {
    await api.unignore(origin);
    loadIgnored();
    toast("Restaurada: se añadirá en la próxima búsqueda");
  };

  const found = [...(report?.found ?? [])].sort((a, b) => {
    const order = { new: 0, available: 1, existing: 2, ignored: 3 };
    return order[a.state] - order[b.state] || a.app.name.localeCompare(b.app.name);
  });

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-8 py-7">
      <PageHeader
        title="Descubrimiento"
        subtitle={
          report
            ? `Última búsqueda ${ago(report.finishedAt)} · ${report.devices.length} equipos · ${report.containers} contenedores · ${report.found.length} servicios web`
            : "Aún no se ha hecho ninguna búsqueda."
        }
      >
        <button className="btn-primary" onClick={scan} disabled={discovering}>
          <IconRadar size={15} className={discovering ? "animate-spin" : ""} />
          {discovering ? "Buscando…" : "Buscar ahora"}
        </button>
      </PageHeader>

      {report && report.errors.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-xl border border-warn/30 bg-warn/10 px-3.5 py-2.5 text-[13px] text-warn">
          {report.errors.map((e, i) => (
            <div key={i} className="flex gap-2">
              <IconAlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span className="select-text">{e}</span>
            </div>
          ))}
        </div>
      )}

      {report && report.devices.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="section-title">Equipos en tu tailnet</h2>
          <div className="flex flex-wrap gap-2">
            {report.devices.map((d) => (
              <div
                key={d.name + d.ip}
                className={`flex items-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-[13px] shadow-card ${d.online ? "" : "opacity-50"}`}
                title={`${d.dnsName} · ${d.ip}`}
              >
                <IconDeviceDesktop size={16} className="text-muted" />
                <span>{d.name}</span>
                <span className="text-[12px] text-faint">{d.os}</span>
                {d.isSelf && <span className="text-[11px] text-faint">(este PC)</span>}
                {report.scannedHosts.includes(d.name) && <span className="h-1.5 w-1.5 rounded-full bg-accent" title="Escaneado" />}
                <span className={`h-2 w-2 rounded-full ${d.online ? "bg-ok" : "bg-faint"}`} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="section-title">Servicios web encontrados</h2>
        {found.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-faint">
            {discovering ? "Buscando servicios…" : "No hay resultados todavía."}
          </p>
        ) : (
          <div className="list">
            {found.map((f) => (
              <div key={f.app.url} className="flex items-center gap-3 list-row">
                <AppIcon
                  app={{ name: f.app.name, iconData: f.app.iconData ?? null, iconKey: f.app.iconKey ?? null, category: f.app.category ?? "" }}
                  size={28}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{f.app.name}</div>
                  <div className="truncate text-[12px] text-faint">
                    {f.app.url} · {f.app.source === "docker" ? `Docker (${f.app.container})` : `escaneo en ${f.device}`}
                  </div>
                </div>
                <span className={`chip ${STATE[f.state].cls}`}>{STATE[f.state].label}</span>
                {f.state === "available" && (
                  <button className="btn" onClick={() => add(f)}>
                    Añadir
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {ignored.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="section-title">Ignoradas (no se vuelven a añadir solas)</h2>
          <div className="list">
            {ignored.map((i) => (
              <div key={i.origin} className="flex items-center gap-3 list-row text-[13px]">
                <span className="flex-1 truncate">
                  {i.name ?? hostLabel(`http://${i.origin}`)} <span className="text-faint">· {i.origin}</span>
                </span>
                <button className="btn" onClick={() => restore(i.origin)}>
                  <IconRestore size={14} />
                  Restaurar
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
