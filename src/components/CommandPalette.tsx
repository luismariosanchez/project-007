import { useEffect, useMemo, useRef, useState } from "react";
import { IconCornerDownLeft, IconSearch } from "@tabler/icons-react";
import { api, errorText, type AppEntry, type Container } from "../lib/api";
import { buildItems, type PaletteActions } from "../lib/commands";
import { useHub } from "../lib/store";

/** Contenedores conocidos (sin SSH: la lista que el hub ya vigila en segundo plano). */
export function useCachedContainers(reloadKey?: unknown) {
  const [list, setList] = useState<Container[] | null>(null);
  useEffect(() => {
    api.dockerCached().then(setList).catch(() => setList(null));
  }, [reloadKey]);
  return list;
}

/**
 * Campo de búsqueda + resultados. Lo usan la paleta de la ventana (Ctrl K) y el buscador global.
 */
export function PaletteBody({
  apps,
  containers,
  actions,
  onClose,
  resetKey,
  footerHint = "También puedes escribir una URL",
}: {
  apps: AppEntry[];
  containers: Container[] | null;
  actions: PaletteActions;
  onClose: () => void;
  resetKey?: unknown;
  footerHint?: string;
}) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const items = useMemo(() => buildItems(q, apps, containers, actions), [q, apps, containers, actions]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    setQ("");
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

  return (
    <>
      <div className="flex items-center gap-3 border-b border-line px-4">
        <IconSearch size={18} className="shrink-0 text-faint" />
        <input
          ref={inputRef}
          autoFocus
          className="h-13 min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-faint"
          placeholder="Buscar una app, un contenedor o escribir una URL…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") {
              e.preventDefault();
              setSel((s) => Math.min(s + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSel((s) => Math.max(s - 1, 0));
            } else if (e.key === "Enter") runAt(sel);
          }}
        />
        <span className="kbd">Esc</span>
      </div>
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
        const verb = { restart: "Reiniciando", start: "Iniciando", stop: "Parando" }[action];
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
