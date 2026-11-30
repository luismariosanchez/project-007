import { create } from "zustand";
import { api, type AppEntry, type AppStatus, type Report } from "./api";

export type View = "home" | "projects" | "discovery" | "docker" | "settings";

export interface Tab {
  id: string;
  appId?: number;
  title: string;
  url: string;
  currentUrl: string;
}

interface Toast {
  id: number;
  text: string;
  kind: "info" | "error";
}

interface State {
  apps: AppEntry[];
  status: Record<string, AppStatus>;
  tabs: Tab[];
  active: string; // "home" o id de pestaña
  view: View;
  overlays: number;
  infoOpen: boolean;
  paletteOpen: boolean;
  discovering: boolean;
  report: Report | null;
  toasts: Toast[];
  /** Salida de despliegue por proyecto (se conserva aunque se cierre el diálogo). */
  projectLogs: Record<string, string[]>;
  /** Resultado del último despliegue por proyecto: true/false, o ausente si sigue en marcha. */
  projectDone: Record<string, boolean | undefined>;

  loadApps: () => Promise<void>;
  appendProjectLog: (name: string, line: string) => void;
  resetProjectLog: (name: string) => void;
  setProjectDone: (name: string, ok: boolean) => void;
  setStatus: (s: Record<string, AppStatus>) => void;
  setView: (v: View) => void;
  openApp: (a: AppEntry) => void;
  openUrl: (url: string, title?: string) => void;
  activate: (id: string) => void;
  closeTab: (id: string) => void;
  updateTab: (id: string, patch: Partial<Tab>) => void;
  pushOverlay: () => void;
  popOverlay: () => void;
  setInfoOpen: (v: boolean) => void;
  setPaletteOpen: (v: boolean) => void;
  setDiscovering: (v: boolean) => void;
  setReport: (r: Report | null) => void;
  toast: (text: string, kind?: Toast["kind"]) => void;
}

let tabCounter = 0;
let toastCounter = 0;

export const useHub = create<State>((set, get) => ({
  apps: [],
  status: {},
  tabs: [],
  active: "home",
  view: "home",
  overlays: 0,
  infoOpen: false,
  paletteOpen: false,
  discovering: false,
  report: null,
  toasts: [],
  projectLogs: {},
  projectDone: {},

  loadApps: async () => {
    const apps = await api.listApps();
    set({ apps });
  },
  appendProjectLog: (name, line) =>
    set((s) => ({ projectLogs: { ...s.projectLogs, [name]: [...(s.projectLogs[name] ?? []), line].slice(-3000) } })),
  resetProjectLog: (name) =>
    set((s) => ({ projectLogs: { ...s.projectLogs, [name]: [] }, projectDone: { ...s.projectDone, [name]: undefined } })),
  setProjectDone: (name, ok) => set((s) => ({ projectDone: { ...s.projectDone, [name]: ok } })),
  setStatus: (status) => set({ status }),
  setView: (view) => set({ view, active: "home" }),

  openApp: (a) => {
    const existing = get().tabs.find((t) => t.appId === a.id);
    if (existing) return set({ active: existing.id });
    const id = `tab-${++tabCounter}`;
    set((s) => ({
      tabs: [...s.tabs, { id, appId: a.id, title: a.name, url: a.url, currentUrl: a.url }],
      active: id,
    }));
  },
  openUrl: (url, title) => {
    const match = get().apps.find((a) => a.url === url);
    if (match) return get().openApp(match);
    const id = `tab-${++tabCounter}`;
    set((s) => ({
      tabs: [...s.tabs, { id, title: title ?? url, url, currentUrl: url }],
      active: id,
    }));
  },
  activate: (id) => set({ active: id }),
  closeTab: (id) => {
    const { tabs, active } = get();
    const idx = tabs.findIndex((t) => t.id === id);
    const rest = tabs.filter((t) => t.id !== id);
    let next = active;
    if (active === id) next = rest[idx - 1]?.id ?? rest[idx]?.id ?? "home";
    set({ tabs: rest, active: next });
    api.tabClose(id).catch(() => {});
  },
  updateTab: (id, patch) =>
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
  pushOverlay: () => set((s) => ({ overlays: s.overlays + 1 })),
  popOverlay: () => set((s) => ({ overlays: Math.max(0, s.overlays - 1) })),
  setInfoOpen: (infoOpen) => set({ infoOpen }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setDiscovering: (discovering) => set({ discovering }),
  setReport: (report) => set({ report }),
  toast: (text, kind = "info") => {
    const id = ++toastCounter;
    set((s) => ({ toasts: [...s.toasts, { id, text, kind }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 4500);
  },
}));
