import { IconBrandDocker, IconCompass, IconFolder, IconHome, IconLayoutGridFilled, IconSettings, type Icon } from "@tabler/icons-react";
import { useHub, VIEW_LABELS, type View } from "../lib/store";

const ITEMS: { view: View; icon: Icon }[] = [
  { view: "home", icon: IconHome },
  { view: "projects", icon: IconFolder },
  { view: "discovery", icon: IconCompass },
  { view: "docker", icon: IconBrandDocker },
];

export function Sidebar() {
  const view = useHub((s) => s.view);
  const active = useHub((s) => s.active);
  const setView = useHub((s) => s.setView);
  const newCount = useHub((s) => s.apps.filter((a) => a.isNew).length);

  const item = (target: View, ItemIcon: Icon, badge = 0) => {
    const selected = active === "home" && view === target;
    const label = VIEW_LABELS[target];
    return (
      <button
        key={target}
        onClick={() => setView(target)}
        aria-current={selected ? "page" : undefined}
        className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] transition-colors ${
          selected ? "bg-accent-soft font-semibold text-accent" : "font-medium text-fg/85 hover:bg-hover hover:text-fg"
        }`}
      >
        <ItemIcon size={21} stroke={1.6} className="shrink-0" />
        <span className="flex-1">{label}</span>
        {badge > 0 && <span className="rounded-full bg-accent-soft px-1.5 text-xs font-semibold text-accent">{badge}</span>}
      </button>
    );
  };

  return (
    <aside className="flex w-[216px] shrink-0 flex-col gap-4 border-r border-line bg-panel px-2.5 pb-3">
      <div className="flex h-16 shrink-0 items-center gap-3 px-2">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] bg-action text-white shadow-card">
          <IconLayoutGridFilled size={20} aria-hidden="true" />
        </span>
        <span className="whitespace-nowrap font-display text-[17px] font-bold tracking-tight">Homelab Hub</span>
      </div>
      <nav aria-label="Navegación principal" className="flex min-h-0 flex-1 flex-col gap-1">
        {ITEMS.map(({ view, icon }) => item(view, icon, view === "discovery" ? newCount : 0))}
        <div className="flex-1" />
        {item("settings", IconSettings)}
      </nav>
    </aside>
  );
}
