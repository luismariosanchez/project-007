import { IconHome, IconLoader2, IconPlus, IconSearch, IconX } from "@tabler/icons-react";
import { AppIcon } from "../lib/icons";
import { useHub } from "../lib/store";

export function TabBar() {
  const tabs = useHub((s) => s.tabs);
  const active = useHub((s) => s.active);
  const apps = useHub((s) => s.apps);
  const activate = useHub((s) => s.activate);
  const closeTab = useHub((s) => s.closeTab);
  const setPaletteOpen = useHub((s) => s.setPaletteOpen);
  const discovering = useHub((s) => s.discovering);

  const tabClass = (on: boolean) =>
    `group relative flex h-8 min-w-0 cursor-default items-center gap-2 rounded-lg px-2.5 text-[13px] transition-colors ${
      on ? "bg-card text-fg shadow-card ring-1 ring-line" : "text-muted hover:bg-hover hover:text-fg"
    }`;

  return (
    <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line bg-panel px-2">
      <div className="flex h-8 w-10 shrink-0 items-center justify-center" aria-hidden>
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-linear-to-br from-accent to-[color-mix(in_srgb,var(--accent)_55%,#a855f7)] text-[13px] font-bold text-white shadow-card">
          H
        </div>
      </div>
      <button className={tabClass(active === "home")} onClick={() => activate("home")}>
        <IconHome size={16} />
        Inicio
      </button>
      {tabs.length > 0 && <div className="mx-0.5 h-5 w-px shrink-0 bg-line" />}
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {tabs.map((t) => {
          const app = apps.find((a) => a.id === t.appId);
          return (
            <div
              key={t.id}
              className={`${tabClass(active === t.id)} max-w-52 shrink animate-fade-in`}
              onClick={() => activate(t.id)}
              onAuxClick={(e) => e.button === 1 && closeTab(t.id)}
              title={t.currentUrl}
            >
              {app ? (
                <AppIcon app={app} size={18} />
              ) : (
                <AppIcon app={{ name: t.title, iconData: null, iconKey: null, category: "" }} size={18} />
              )}
              <span className="truncate">{t.title}</span>
              <button
                className={`ml-0.5 rounded p-0.5 text-faint hover:bg-hover hover:text-fg group-hover:opacity-100 ${
                  active === t.id ? "opacity-100" : "opacity-0"
                }`}
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(t.id);
                }}
                aria-label="Cerrar pestaña"
              >
                <IconX size={13} />
              </button>
            </div>
          );
        })}
        <button className="icon-btn shrink-0" onClick={() => setPaletteOpen(true)} aria-label="Nueva pestaña" title="Nueva pestaña (Ctrl K)">
          <IconPlus size={16} />
        </button>
      </div>
      {discovering && (
        <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] text-accent">
          <IconLoader2 size={13} className="animate-spin" />
          Buscando servicios…
        </span>
      )}
      <button
        className="flex h-8 w-60 shrink-0 items-center gap-2 rounded-lg border border-line bg-card px-2.5 text-[13px] text-faint transition-colors hover:border-line-strong hover:text-muted"
        onClick={() => setPaletteOpen(true)}
      >
        <IconSearch size={15} />
        Buscar o escribir URL
        <span className="kbd ml-auto">Ctrl K</span>
      </button>
    </div>
  );
}
