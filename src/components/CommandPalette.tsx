import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IconCornerDownLeft, IconSearch } from "@tabler/icons-react";
import { api, errorText, type AppEntry, type AppStatus, type Container } from "../lib/api";
import { buildItems, type PaletteActions } from "../lib/commands";
import { AppIcon } from "../lib/icons";
import { useHub } from "../lib/store";

/** Contenedores conocidos (sin SSH: la lista que el hub ya vigila en segundo plano). */
export function useCachedContainers(reloadKey?: unknown) {
  const [list, setList] = useState<Container[] | null>(null);
  useEffect(() => {
    api.dockerCached().then(setList).catch(() => setList(null));
  }, [reloadKey]);
  return list;
}

/** Secciones de iconos que se ven con la búsqueda vacía (lanzador global). */
export interface GridSection {
  title: string;
  apps: AppEntry[];
}

const GRID_COLS = 5;

/**
 * Campo de búsqueda + resultados. Lo usan la paleta de la ventana (Ctrl K) y el lanzador global.
 * Con `grid`, la búsqueda vacía enseña una cuadrícula de apps en vez de la lista.
 */
export function PaletteBody({
  apps,
  containers,
  actions,
  onClose,
  resetKey,
  footerHint = "También puedes escribir una URL",
  placeholder = "Buscar una app, un contenedor o escribir una URL…",
  grid,
  status,
  onOpenApp,
  gridFooter,
}: {
  apps: AppEntry[];
  containers: Container[] | null;
  actions: PaletteActions;
  onClose: () => void;
  resetKey?: unknown;
  footerHint?: string;
  placeholder?: string;
  grid?: GridSection[];
  status?: Record<string, AppStatus>;
  /** Abre una app de la cuadrícula; `inBrowser` con Ctrl + Enter. */
  onOpenApp?: (a: AppEntry, inBrowser: boolean) => void;
  gridFooter?: ReactNode;
}) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const items = useMemo(() => buildItems(q, apps, containers, actions), [q, apps, containers, actions]);
  const gridMode = !!grid && !q.trim() && grid.some((s) => s.apps.length > 0);
  const flat = useMemo(() => (gridMode ? grid!.flatMap((s) => s.apps) : []), [gridMode, grid]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    setQ("");
    setSel(0);
    inputRef.current?.focus();
  }, [resetKey]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const runAt = (i: number) => {
    const it = items[i];
    if (!it) return;
    onClose();
    it.run();
  };
  const openTile = (a: AppEntry | undefined, inBrowser = false) => {
    if (!a) return;
    onClose();
    onOpenApp?.(a, inBrowser);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return onClose();
    if (gridMode) {
      const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: GRID_COLS, ArrowUp: -GRID_COLS }[e.key];
      if (move !== undefined) {
        e.preventDefault();
        setSel((s) => Math.min(flat.length - 1, Math.max(0, s + move)));
      } else if (e.key === "Enter") openTile(flat[sel], e.ctrlKey);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === "Enter") runAt(sel);
  };

  let offset = 0;

  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <IconSearch size={18} className="shrink-0 text-muted" />
        <input
          ref={inputRef}
          autoFocus
          className="h-[54px] min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-faint"
          placeholder={placeholder}
          aria-label={placeholder}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <span className="kbd">Esc</span>
      </div>

      {gridMode ? (
        <div ref={listRef} className="min-h-0 overflow-auto px-3 pb-2 pt-3.5">
          {grid!.map((section) => {
            if (section.apps.length === 0) return null;
            const start = offset;
            offset += section.apps.length;
            return (
              <section key={section.title} className="mb-2">
                <h2 className="section-title mb-1.5 ml-1.5 text-[12px]">{section.title}</h2>
                <div className="grid grid-cols-5 gap-x-1 gap-y-1.5">
                  {section.apps.map((a, j) => {
                    const i = start + j;
                    const down = status?.[String(a.id)] ? !status[String(a.id)].online : false;
                    return (
                      <button
                        key={a.id}
                        data-i={i}
                        onMouseMove={() => setSel(i)}
                        onClick={(e) => openTile(a, e.ctrlKey)}
                        aria-label={`${a.name}${down ? ", sin conexión" : ""}`}
                        className={`flex flex-col items-center gap-1.5 rounded-xl px-0.5 py-2 ${i === sel ? "bg-accent-soft" : ""}`}
                      >
                        <span className={down ? "opacity-45 grayscale" : ""}>
                          <AppIcon app={a} size={48} solid />
                        </span>
                        <span className="max-w-full truncate text-[11.5px] font-medium">{a.name}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div ref={listRef} className="min-h-0 overflow-auto p-1.5">
          {items.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-faint">Sin resultados</p>}
          {items.map((it, i) => (
            <button
              key={it.key}
              data-i={i}
              onMouseMove={() => setSel(i)}
              onClick={() => runAt(i)}
              className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-[13px] ${
                i === sel ? "bg-accent-soft text-fg" : "text-muted"
              }`}
            >
              {it.icon}
              <span className="truncate">{it.label}</span>
              {it.hint && <span className="ml-auto shrink-0 truncate text-[12px] text-faint">{it.hint}</span>}
              {i === sel && <IconCornerDownLeft size={14} className={`shrink-0 text-accent ${it.hint ? "" : "ml-auto"}`} />}
            </button>
          ))}
        </div>
      )}

      {gridMode && gridFooter ? (
        <div className="flex items-center gap-1 border-t border-line bg-panel px-2 py-1.5 text-[12px] text-muted">{gridFooter}</div>
      ) : (
        <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-faint">
          <span className="flex items-center gap-1">
            <span className="kbd">↑</span>
            <span className="kbd">↓</span> navegar
          </span>
          <span className="flex items-center gap-1">
            <span className="kbd">Enter</span> abrir
          </span>
          <span className="ml-auto">{footerHint}</span>
        </div>
      )}
    </>
  );
}

export function CommandPalette() {
  const apps = useHub((s) => s.apps);
  const containers = useCachedContainers();
  const close = () => useHub.getState().setPaletteOpen(false);

  const actions = useMemo<PaletteActions>(() => {
    const st = useHub.getState();
    return {
      openApp: st.openApp,
      openUrl: (u) => st.openUrl(u),
      view: st.setView,
      terminal: st.openTerminal,
      scan: () => {
        st.setView("discovery");
        api.runDiscovery().catch((e) => st.toast(errorText(e), "error"));
      },
      docker: (name, action) => {
        const verb = { restart: "Reiniciando", start: "Encendiendo", stop: "Apagando" }[action];
        st.toast(`${verb} ${name}…`);
        api
          .dockerAction(name, action)
          .then(() => st.toast(`${name}: hecho`))
          .catch((e) => st.toast(errorText(e), "error"));
      },
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in justify-center bg-black/45 px-6 pt-[12vh] backdrop-blur-[2px]" onMouseDown={close}>
      <div
        className="flex h-fit max-h-[60vh] w-full max-w-xl animate-pop-in flex-col overflow-hidden rounded-2xl bg-elevated shadow-pop"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <PaletteBody apps={apps} containers={containers} actions={actions} onClose={close} />
      </div>
    </div>
  );
}
