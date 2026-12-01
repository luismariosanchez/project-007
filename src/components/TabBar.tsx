import { IconLoader2, IconPlus, IconSearch, IconX } from "@tabler/icons-react";
import { AppIcon } from "../lib/icons";
import { useHub, VIEW_LABELS } from "../lib/store";

export function TabBar() {
  const tabs = useHub((s) => s.tabs);
  const active = useHub((s) => s.active);
  const view = useHub((s) => s.view);
  const apps = useHub((s) => s.apps);
  const activate = useHub((s) => s.activate);
  const closeTab = useHub((s) => s.closeTab);
  const setPaletteOpen = useHub((s) => s.setPaletteOpen);
  const discovering = useHub((s) => s.discovering);

  // La pestaña activa lleva un subrayado pegado al borde inferior de la barra.
  const tabClass = (on: boolean) =>
    `group relative flex h-9 min-w-0 cursor-default items-center gap-2 rounded-lg px-3.5 text-[14px] transition-colors after:pointer-events-none after:absolute after:-inset-x-1 after:-bottom-[13px] after:h-0.5 after:rounded-full ${
      on ? "bg-accent-soft font-semibold text-accent after:bg-accent" : "font-medium text-muted hover:bg-hover hover:text-fg after:bg-transparent"
    }`;

  return (
    <div className="flex h-16 shrink-0 items-center gap-1.5 border-b border-line bg-panel/70 px-4">
      <button className={`${tabClass(active === "home")} shrink-0`} onClick={() => activate("home")} aria-pressed={active === "home"}>
        {VIEW_LABELS[view]}
      </button>
      {tabs.length > 0 && <div className="mx-0.5 h-5 w-px shrink-0 bg-line" />}
      <div className="flex min-w-0 items-center gap-1 self-stretch overflow-hidden">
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
                <AppIcon app={{ name: t.title, iconData: null, iconKey: t.kind === "term" ? "terminal" : null, category: "" }} size={18} />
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
      </div>
      <button className="icon-btn mr-auto h-9 w-9" onClick={() => setPaletteOpen(true)} aria-label="Nueva pestaña" title="Nueva pestaña (Ctrl K)">
        <IconPlus size={19} stroke={1.75} />
      </button>
      {discovering && (
        <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] text-accent">
          <IconLoader2 size={13} className="animate-spin" />
          Buscando servicios…
        </span>
      )}
      <button
        className="flex h-10 w-72 shrink-0 items-center gap-2.5 rounded-xl border border-line-strong bg-card px-3 text-[14px] text-muted transition-colors hover:border-faint hover:text-fg"
        onClick={() => setPaletteOpen(true)}
      >
        <IconSearch size={17} />
        Buscar o escribir URL
        <span className="kbd ml-auto">Ctrl K</span>
      </button>
    </div>
  );
}
