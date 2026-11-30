import { useEffect, useMemo, useState } from "react";
import { IconBrandDocker, IconCornerDownLeft, IconRadar, IconSearch, IconSettings, IconWorld, type Icon } from "@tabler/icons-react";
import { api, errorText, hostLabel, normalizeUrl } from "../lib/api";
import { AppIcon } from "../lib/icons";
import { useHub } from "../lib/store";

interface Item {
  key: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

const actionIcon = (I: Icon) => (
  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-hover text-muted">
    <I size={16} />
  </div>
);

export function CommandPalette() {
  const apps = useHub((s) => s.apps);
  const close = () => useHub.getState().setPaletteOpen(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);

  const items = useMemo<Item[]>(() => {
    const st = useHub.getState();
    const query = q.trim().toLowerCase();
    const list: Item[] = [];
    const url = normalizeUrl(q);
    if (url) {
      list.push({ key: "url", label: `Abrir ${url}`, icon: actionIcon(IconWorld), run: () => st.openUrl(url) });
    }
    for (const a of apps) {
      const hay = `${a.name} ${a.url} ${a.category} ${a.container ?? ""}`.toLowerCase();
      if (!query || hay.includes(query)) {
        list.push({
          key: `app-${a.id}`,
          label: a.name,
          hint: hostLabel(a.url),
          icon: <AppIcon app={a} size={28} />,
          run: () => st.openApp(a),
        });
      }
    }
    const actions: Item[] = [
      {
        key: "scan",
        label: "Buscar servicios ahora",
        icon: actionIcon(IconRadar),
        run: () => {
          st.setView("discovery");
          api.runDiscovery().catch((e) => st.toast(errorText(e), "error"));
        },
      },
      { key: "docker", label: "Ir a Docker", icon: actionIcon(IconBrandDocker), run: () => st.setView("docker") },
      { key: "settings", label: "Ir a Ajustes", icon: actionIcon(IconSettings), run: () => st.setView("settings") },
    ];
    list.push(...actions.filter((a) => !query || a.label.toLowerCase().includes(query)));
    return list.slice(0, 50);
  }, [q, apps]);

  useEffect(() => setSel(0), [q]);

  const runAt = (i: number) => {
    const it = items[i];
    if (!it) return;
    close();
    it.run();
  };

  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in justify-center bg-black/45 px-6 pt-[12vh] backdrop-blur-[2px]" onMouseDown={close}>
      <div
        className="flex h-fit max-h-[60vh] w-full max-w-xl animate-pop-in flex-col overflow-hidden rounded-2xl bg-elevated shadow-pop"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
        <IconSearch size={18} className="shrink-0 text-faint" />
        <input
          autoFocus
          className="h-13 min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-faint"
          placeholder="Buscar una app o escribir una URL…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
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
        <div className="overflow-auto p-1.5">
          {items.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-faint">Sin resultados</p>}
          {items.map((it, i) => (
            <button
              key={it.key}
              onMouseMove={() => setSel(i)}
              onClick={() => runAt(i)}
              className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-[13px] ${
                i === sel ? "bg-accent-soft text-fg" : "text-muted"
              }`}
            >
              {it.icon}
              <span className="truncate">{it.label}</span>
              {it.hint && <span className="ml-auto shrink-0 text-[12px] text-faint">{it.hint}</span>}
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
          <span className="ml-auto">También puedes escribir una URL</span>
        </div>
      </div>
    </div>
  );
}
