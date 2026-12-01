import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { IconCornerDownLeft, IconLayoutGrid, IconSearch } from "@tabler/icons-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errorText, type AppEntry, type AppStatus, type Container } from "../lib/api";
import { buildItems, type PaletteActions } from "../lib/commands";
import { AppIcon } from "../lib/icons";
import { readRecent } from "../lib/recent";
import { useHub } from "../lib/store";

/** Contenedores conocidos (sin SSH: la lista que el hub ya vigila en segundo plano). */
export function useCachedContainers(reloadKey?: unknown) {
  const [list, setList] = useState<Container[] | null>(null);
  useEffect(() => {
    api.dockerCached().then(setList).catch(() => setList(null));
  }, [reloadKey]);
  return list;
}

/** Secciones de iconos que se ven con la búsqueda vacía. */
export interface GridSection {
  title: string;
  apps: AppEntry[];
}

/** Favoritas y apps usadas hace poco (lo que enseña el buscador antes de escribir). */
export function launcherSections(apps: AppEntry[], recent: number[]): GridSection[] {
  const favorites = apps.filter((a) => a.pinned).slice(0, 10);
  const byId = new Map(apps.map((a) => [a.id, a]));
  const recents = recent
    .map((id) => byId.get(id))
    .filter((a): a is AppEntry => !!a && !a.pinned)
    .slice(0, 5);
  if (favorites.length === 0 && recents.length === 0) return [{ title: "Apps", apps: apps.slice(0, 10) }];
  return [
    { title: "Favoritas", apps: favorites },
    { title: "Usadas hace poco", apps: recents },
  ];
}

const GRID_COLS = 5;

/**
 * Fondo de la selección que se desliza de un elemento a otro (en vez de saltar). Se coloca
 * sobre el elemento con `data-i={index}` dentro de `container`; con `index < 0` se desvanece.
 */
function SelectionHighlight({ container, index, deps }: { container: RefObject<HTMLDivElement | null>; index: number; deps: unknown }) {
  const [box, setBox] = useState({ x: 0, y: 0, w: 0, h: 0, on: false, animate: false });
  useLayoutEffect(() => {
    const el = index >= 0 ? container.current?.querySelector<HTMLElement>(`[data-i="${index}"]`) : null;
    setBox((prev) =>
      el
        ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, on: true, animate: prev.on }
        : { ...prev, on: false, animate: true },
    );
  }, [index, deps]);
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute left-0 top-0 rounded-xl bg-accent-soft ${
        box.animate ? "transition-[transform,width,height,opacity] duration-150 ease-out" : "transition-opacity duration-150"
      }`}
      style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h, opacity: box.on ? 1 : 0 }}
    />
  );
}

/**
 * Buscador: campo de búsqueda + resultados. Es el mismo en el hub (Ctrl K) y en el lanzador
 * global (Alt+Espacio). Sin escribir nada enseña la cuadrícula de favoritas y recientes.
 */
export function PaletteBody({
  apps,
  containers,
  actions,
  onClose,
  resetKey,
  grid,
  status,
  onOpenApp,
  onAllApps,
}: {
  apps: AppEntry[];
  containers: Container[] | null;
  actions: PaletteActions;
  onClose: () => void;
  resetKey?: unknown;
  grid: GridSection[];
  status?: Record<string, AppStatus>;
  /** Abre una app de la cuadrícula; `inBrowser` con Ctrl + Enter o Ctrl + clic. */
  onOpenApp: (a: AppEntry, inBrowser: boolean) => void;
  onAllApps: () => void;
}) {
  const [q, setQ] = useState("");
  // -1 = nada marcado: la marca solo aparece al pasar el ratón o usar las flechas.
  const [sel, setSel] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const items = useMemo(() => buildItems(q, apps, containers, actions), [q, apps, containers, actions]);
  const gridMode = !q.trim() && grid.some((s) => s.apps.length > 0);
  const flat = useMemo(() => grid.flatMap((s) => s.apps), [grid]);

  // Al escribir se marca el primer resultado (Enter lo abre); con la búsqueda vacía, nada.
  useEffect(() => setSel(q.trim() ? 0 : -1), [q]);
  useEffect(() => {
    setQ("");
    setSel(-1);
    inputRef.current?.focus();
  }, [resetKey]);
  useEffect(() => {
    if (sel >= 0) listRef.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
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
    onOpenApp(a, inBrowser);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return onClose();
    if (gridMode) {
      const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: GRID_COLS, ArrowUp: -GRID_COLS }[e.key];
      if (move !== undefined) {
        e.preventDefault();
        setSel((s) => (s < 0 ? 0 : Math.min(flat.length - 1, Math.max(0, s + move))));
      } else if (e.key === "Enter") openTile(flat[Math.max(0, sel)], e.ctrlKey);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === "Enter") runAt(Math.max(0, sel));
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
          placeholder="Buscar una app o escribir una URL"
          aria-label="Buscar una app o escribir una URL"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <span className="kbd">Esc</span>
      </div>

      <div
        ref={listRef}
        className={`relative min-h-0 overflow-auto ${gridMode ? "px-3 pb-2 pt-3.5" : "p-1.5"}`}
        onMouseLeave={() => gridMode && setSel(-1)}
      >
        <SelectionHighlight container={listRef} index={sel} deps={`${gridMode}-${q}-${flat.length}-${items.length}`} />
        {gridMode ? (
          grid.map((section) => {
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
                        tabIndex={-1}
                        onMouseEnter={() => setSel(i)}
                        onClick={(e) => openTile(a, e.ctrlKey)}
                        aria-label={`${a.name}${down ? ", sin conexión" : ""}`}
                        className="group relative flex flex-col items-center gap-1.5 rounded-xl px-0.5 py-2 outline-none"
                      >
                        <span className={`transition-transform duration-150 group-active:scale-90 ${down ? "opacity-45 grayscale" : ""}`}>
                          <AppIcon app={a} size={48} solid />
                        </span>
                        <span className="max-w-full truncate text-[11.5px] font-medium">{a.name}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })
        ) : (
          <>
            {items.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-faint">Sin resultados</p>}
            {items.map((it, i) => (
              <button
                key={it.key}
                data-i={i}
                tabIndex={-1}
                onMouseEnter={() => setSel(i)}
                onClick={() => runAt(i)}
                className={`relative flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-[13px] outline-none transition-colors ${
                  i === sel ? "text-fg" : "text-muted"
                }`}
              >
                {it.icon}
                <span className="truncate">{it.label}</span>
                {it.hint && <span className="ml-auto shrink-0 truncate text-[12px] text-faint">{it.hint}</span>}
                {i === sel && <IconCornerDownLeft size={14} className={`shrink-0 text-accent ${it.hint ? "" : "ml-auto"}`} />}
              </button>
            ))}
          </>
        )}
      </div>

      <div className="flex items-center gap-1 border-t border-line bg-panel px-2 py-1.5 text-[12px] text-muted">
        <button
          className="flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 font-medium text-fg hover:bg-hover"
          onClick={() => {
            onClose();
            onAllApps();
          }}
        >
          <IconLayoutGrid size={15} className="text-muted" />
          Todas las apps
        </button>
        <span className="ml-auto pr-2">
          {gridMode ? (
            <>
              <span className="kbd">↵</span> abrir · <span className="kbd">Ctrl ↵</span> en el navegador
            </>
          ) : (
            <>
              <span className="kbd">↑</span> <span className="kbd">↓</span> elegir · <span className="kbd">↵</span> abrir
            </>
          )}
        </span>
      </div>
    </>
  );
}

/** Buscador dentro del hub (Ctrl K o la barra superior): el mismo que el lanzador global. */
export function CommandPalette() {
  const apps = useHub((s) => s.apps);
  const status = useHub((s) => s.status);
  const containers = useCachedContainers();
  const close = () => useHub.getState().setPaletteOpen(false);
  const grid = useMemo(() => launcherSections(apps, readRecent()), [apps]);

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
    <div className="fixed inset-0 z-50 flex animate-fade-in justify-center bg-black/30 px-6 pt-[12vh]" onMouseDown={close}>
      <div
        role="dialog"
        aria-label="Buscar"
        className="flex h-fit max-h-[70vh] w-full max-w-[520px] animate-pop-in flex-col overflow-hidden rounded-2xl border border-line bg-elevated shadow-pop"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <PaletteBody
          apps={apps}
          containers={containers}
          actions={actions}
          onClose={close}
          grid={grid}
          status={status}
          onOpenApp={(a, inBrowser) => (inBrowser ? openUrl(a.url).catch(() => {}) : useHub.getState().openApp(a))}
          onAllApps={() => useHub.getState().setView("home")}
        />
      </div>
    </div>
  );
}
