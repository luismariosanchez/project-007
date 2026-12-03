import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconAdjustmentsHorizontal, IconLayoutGridFilled, IconLoader2, IconSearch, IconX } from "@tabler/icons-react";
import { AppIcon } from "../lib/icons";
import { useHub, VIEW_LABELS, type View } from "../lib/store";

const SlotContext = createContext<HTMLElement | null>(null);

/** Hueco de la barra superior donde cada página pone sus acciones. */
export const TopBarSlotProvider = SlotContext.Provider;

/** Lleva sus hijos a la derecha de la barra superior (acciones de la página visible). */
export function TopBarActions({ children }: { children: ReactNode }) {
  const slot = useContext(SlotContext);
  return slot ? createPortal(children, slot) : null;
}

/** Pestañas para todos; las de servidor solo salen con «Herramientas de servidor». */
const SECTIONS: View[] = ["home", "files"];
const SERVER_SECTIONS: View[] = ["projects", "docker"];

/** Barra superior única: logo, secciones, buscador, acciones de la página y ajustes. */
export function TopBar({ slotRef }: { slotRef: (el: HTMLDivElement | null) => void }) {
  const view = useHub((s) => s.view);
  const active = useHub((s) => s.active);
  const advanced = useHub((s) => s.advanced);
  const discovering = useHub((s) => s.discovering);
  const setView = useHub((s) => s.setView);
  const setPaletteOpen = useHub((s) => s.setPaletteOpen);
  const hasJustAdded = useHub((s) => s.justAdded.length > 0);
  const onPage = (v: View) => active === "home" && view === v;

  return (
    <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-line bg-bg px-4">
      <button className="flex shrink-0 items-center gap-2 rounded-lg pr-1 font-semibold" onClick={() => setView("home")}>
        <span className="flex size-6 items-center justify-center rounded-[7px] bg-action text-white">
          <IconLayoutGridFilled size={14} aria-hidden="true" />
        </span>
        Homelab Hub
      </button>

      <nav aria-label="Secciones" className="segmented ml-2">
        {SECTIONS.map((v) => (
          <button key={v} className="relative" onClick={() => setView(v)} aria-current={onPage(v) ? "page" : undefined}>
            {VIEW_LABELS[v]}
            {v === "home" && hasJustAdded && !onPage("home") && (
              <span className="absolute right-1 top-1 size-[7px] animate-dot-in rounded-full bg-accent ring-2 ring-hover" role="img" aria-label="Apps añadidas" />
            )}
          </button>
        ))}
        {advanced && (
          <>
            <span className="mx-0.5 my-1.5 w-px bg-line-strong" aria-hidden="true" />
            {SERVER_SECTIONS.map((v) => (
              <button key={v} onClick={() => setView(v)} aria-current={onPage(v) ? "page" : undefined}>
                {VIEW_LABELS[v]}
              </button>
            ))}
          </>
        )}
      </nav>

      <button
        className="mx-auto flex h-8 min-w-0 max-w-[360px] flex-1 items-center gap-2 overflow-hidden whitespace-nowrap rounded-[9px] bg-hover pl-[11px] pr-2 text-muted transition-colors hover:text-fg"
        onClick={() => setPaletteOpen(true)}
      >
        <IconSearch size={15} className="shrink-0" />
        <span className="truncate">Buscar una app o escribir una URL</span>
        <span className="kbd ml-auto">Ctrl K</span>
      </button>

      {discovering && (
        <span className="flex shrink-0 items-center gap-1.5 text-[12px] text-muted" role="status">
          <IconLoader2 size={14} className="animate-spin" aria-hidden="true" />
          Buscando…
        </span>
      )}
      <div ref={slotRef} className="flex shrink-0 items-center gap-1.5" />
      <button
        className={`icon-btn ${onPage("settings") ? "bg-hover text-fg" : ""}`}
        onClick={() => setView("settings")}
        aria-label="Ajustes"
        aria-pressed={onPage("settings")}
        title="Ajustes"
      >
        <IconAdjustmentsHorizontal size={18} stroke={1.75} />
      </button>
    </header>
  );
}

/** Pestañas abiertas (solo si hay alguna): vuelta a la página y una pastilla por web o terminal. */
export function TabStrip() {
  const tabs = useHub((s) => s.tabs);
  const active = useHub((s) => s.active);
  const view = useHub((s) => s.view);
  const apps = useHub((s) => s.apps);
  const activate = useHub((s) => s.activate);
  const closeTab = useHub((s) => s.closeTab);
  if (tabs.length === 0) return null;

  const pill = (on: boolean) =>
    `group flex h-7 min-w-0 cursor-default items-center gap-2 rounded-[7px] px-2.5 font-medium transition-colors ${
      on ? "bg-hover text-fg" : "text-muted hover:bg-hover/60 hover:text-fg"
    }`;

  return (
    <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line bg-panel px-3">
      <button className={`${pill(active === "home")} shrink-0`} onClick={() => activate("home")} aria-pressed={active === "home"}>
        {VIEW_LABELS[view]}
      </button>
      <div className="mx-1 h-4 w-px shrink-0 bg-line" />
      <div className="flex min-w-0 items-center gap-1 overflow-hidden">
        {tabs.map((t) => {
          const app = apps.find((a) => a.id === t.appId);
          return (
            <div
              key={t.id}
              className={`${pill(active === t.id)} max-w-48 shrink animate-fade-in`}
              onClick={() => activate(t.id)}
              onAuxClick={(e) => e.button === 1 && closeTab(t.id)}
              title={t.currentUrl}
            >
              <AppIcon
                app={app ?? { name: t.title, iconData: null, iconKey: t.kind === "term" ? "terminal" : null, category: "" }}
                size={16}
              />
              <span className="truncate">{t.title}</span>
              <button
                className={`rounded p-0.5 text-faint hover:bg-line hover:text-fg group-hover:opacity-100 ${active === t.id ? "opacity-100" : "opacity-0"}`}
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(t.id);
                }}
                aria-label={`Cerrar ${t.title}`}
              >
                <IconX size={12} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
