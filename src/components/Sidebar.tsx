import { IconBrandDocker, IconLayoutGrid, IconRadar, IconRocket, IconSettings, type Icon } from "@tabler/icons-react";
import { useHub, type View } from "../lib/store";

const ITEMS: { view: View; icon: Icon; label: string }[] = [
  { view: "home", icon: IconLayoutGrid, label: "Inicio" },
  { view: "projects", icon: IconRocket, label: "Proyectos" },
  { view: "discovery", icon: IconRadar, label: "Descubrimiento" },
  { view: "docker", icon: IconBrandDocker, label: "Docker" },
];

export function Sidebar() {
  const view = useHub((s) => s.view);
  const active = useHub((s) => s.active);
  const setView = useHub((s) => s.setView);
  const newCount = useHub((s) => s.apps.filter((a) => a.isNew).length);

  const item = (v: View, I: Icon, label: string, badge = 0) => {
    const on = active === "home" && view === v;
    return (
      <button
        key={v}
        onClick={() => setView(v)}
        aria-label={label}
        aria-current={on ? "page" : undefined}
        className={`group relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
          on ? "bg-accent-soft text-accent" : "text-muted hover:bg-hover hover:text-fg"
        }`}
      >
        {/* Indicador de sección activa */}
        <span
          className={`absolute -left-2 top-1/2 w-[3px] -translate-y-1/2 rounded-r-full bg-accent transition-all ${on ? "h-5" : "h-0"}`}
        />
        <I size={20} stroke={on ? 2 : 1.75} />
        {badge > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white ring-2 ring-panel">
            {badge}
          </span>
        )}
        {/* Tooltip */}
        <span className="pointer-events-none absolute left-full z-50 ml-3 whitespace-nowrap rounded-md bg-elevated px-2 py-1 text-[12px] text-fg opacity-0 shadow-pop transition-opacity delay-0 group-hover:opacity-100 group-hover:delay-300">
          {label}
        </span>
      </button>
    );
  };

  return (
    <nav className="flex w-14 shrink-0 flex-col items-center gap-1.5 border-r border-line bg-panel py-2.5">
      {ITEMS.map((i) => item(i.view, i.icon, i.label, i.view === "discovery" ? newCount : 0))}
      <div className="flex-1" />
      {item("settings", IconSettings, "Ajustes")}
    </nav>
  );
}
