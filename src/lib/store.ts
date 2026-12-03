import { create } from "zustand";
import { api, errorText, type AppEntry, type AppStatus, type HubCmd, type Report } from "./api";
import { readTheme, writeTheme, type Theme } from "./theme";
import { pushRecent } from "./recent";
import { recordStatus } from "./history";

export const VIEW_LABELS = {
  home: "Apps",
  files: "Archivos",
  projects: "Proyectos",
  discovery: "Descubrimiento",
  docker: "Contenedores",
  settings: "Ajustes",
};

const ADVANCED_KEY = "homelab-hub.advanced";

/** Modo avanzado: muestra Proyectos y Contenedores en la barra superior. */
function readAdvanced(): boolean {
  try {
    return localStorage.getItem(ADVANCED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeAdvanced(on: boolean) {
  try {
    localStorage.setItem(ADVANCED_KEY, on ? "1" : "0");
  } catch (error) {
    console.warn("No se pudo guardar el modo avanzado", error);
  }
}

/** Dónde se abren las apps: cada una en su ventana (por defecto) o en pestañas del hub. */
export type OpenMode = "window" | "tab";
const OPEN_MODE_KEY = "homelab-hub.open-mode";

export function readOpenMode(): OpenMode {
  try {
    return localStorage.getItem(OPEN_MODE_KEY) === "tab" ? "tab" : "window";
  } catch {
    return "window";
  }
}

function writeOpenMode(mode: OpenMode) {
  try {
    localStorage.setItem(OPEN_MODE_KEY, mode);
  } catch (error) {
    console.warn("No se pudo guardar dónde abrir las apps", error);
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export type View = keyof typeof VIEW_LABELS;

export interface Tab {
  id: string;
  appId?: number;
  title: string;
  url: string;
  currentUrl: string;
  /** "term" = terminal SSH (sin webview); por defecto, web. */
  kind?: "web" | "term";
  /** Contenedor de la terminal (vacío = el propio servidor). */
  container?: string;
  /** Carpeta del servidor (relativa a la personal) donde empieza la terminal. */
  cwd?: string;
}

/** Atajos que funcionan igual desde la interfaz y desde dentro de una web. */
export type Shortcut = "palette" | "close" | "next" | "prev" | "find" | "address";

export interface ToastAction {
  label: string;
  run: () => void;
}

interface ToastOptions {
  /** Botones del aviso (p. ej. «Deshacer»). Pulsar uno cierra el aviso. */
  actions?: ToastAction[];
  /** Milisegundos que se queda a la vista. */
  duration?: number;
}

interface Toast extends ToastOptions {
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
  theme: Theme;
  advanced: boolean;
  openMode: OpenMode;
  /** Ids de las apps que tienen su propia ventana abierta. */
  openWindows: number[];
  overlays: number;
  infoOpen: boolean;
  paletteOpen: boolean;
  /** Barra de búsqueda en la página de la pestaña activa. */
  findOpen: boolean;
  /** Se incrementa para pedir el foco en la barra de búsqueda (Ctrl F con la barra ya abierta). */
  findFocus: number;
  /** Se incrementa para pedir el foco en la barra de direcciones (Ctrl L). */
  addressFocus: number;
  discovering: boolean;
  report: Report | null;
  toasts: Toast[];
  /** Apps que el usuario acaba de poner en Apps: punto en la pestaña Apps y animación al verlas. */
  justAdded: number[];
  /** App cuyo nombre o icono se está cambiando desde fuera del inicio (p. ej. desde un aviso). */
  editingApp: AppEntry | null;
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
  setTheme: (theme: Theme) => void;
  setAdvanced: (on: boolean) => void;
  setOpenMode: (mode: OpenMode) => void;
  setOpenWindows: (ids: number[]) => void;
  openApp: (a: AppEntry) => void;
  openUrl: (url: string, title?: string) => void;
  /** Abre en una pestaña del hub, sea cual sea el modo de apertura. */
  openTab: (url: string, title: string, appId?: number) => void;
  activate: (id: string) => void;
  closeTab: (id: string) => void;
  updateTab: (id: string, patch: Partial<Tab>) => void;
  pushOverlay: () => void;
  popOverlay: () => void;
  setInfoOpen: (v: boolean) => void;
  setPaletteOpen: (v: boolean) => void;
  setFindOpen: (v: boolean) => void;
  openTerminal: (container?: string, cwd?: string) => void;
  runShortcut: (key: Shortcut) => void;
  runCmd: (cmd: HubCmd) => Promise<void>;
  setDiscovering: (v: boolean) => void;
  setReport: (r: Report | null) => void;
  toast: (text: string, kind?: Toast["kind"], opts?: ToastOptions) => void;
  dismissToast: (id: number) => void;
  markJustAdded: (id: number) => void;
  clearJustAdded: () => void;
  setEditingApp: (app: AppEntry | null) => void;
}

let tabCounter = 0;
let toastCounter = 0;

export const useHub = create<State>((set, get) => ({
  apps: [],
  status: {},
  tabs: [],
  active: "home",
  view: "home",
  theme: readTheme(),
  advanced: readAdvanced(),
  openMode: readOpenMode(),
  openWindows: [],
  overlays: 0,
  infoOpen: false,
  paletteOpen: false,
  findOpen: false,
  findFocus: 0,
  addressFocus: 0,
  discovering: false,
  report: null,
  toasts: [],
  justAdded: [],
  editingApp: null,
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
  setStatus: (status) => {
    recordStatus(status);
    set({ status });
  },
  setView: (view) => set({ view, active: "home" }),
  setTheme: (theme) => {
    writeTheme(theme);
    set({ theme });
  },
  setAdvanced: (advanced) => {
    writeAdvanced(advanced);
    set({ advanced });
  },
  setOpenMode: (openMode) => {
    writeOpenMode(openMode);
    set({ openMode });
  },
  setOpenWindows: (openWindows) => set({ openWindows }),

  openApp: (a) => {
    pushRecent(a.id);
    if (get().openMode === "window") {
      api.appWindowOpen(a.id, a.url, a.name).catch((e) => get().toast(errorText(e), "error"));
      return;
    }
    get().openTab(a.url, a.name, a.id);
  },
  openUrl: (url, title) => {
    const match = get().apps.find((a) => a.url === url);
    if (match) return get().openApp(match);
    if (get().openMode === "window") {
      api.appWindowOpen(null, url, title ?? hostOf(url)).catch((e) => get().toast(errorText(e), "error"));
      return;
    }
    get().openTab(url, title ?? url);
  },
  openTab: (url, title, appId) => {
    const existing = appId !== undefined ? get().tabs.find((t) => t.appId === appId) : undefined;
    if (existing) return set({ active: existing.id });
    const id = `tab-${++tabCounter}`;
    set((s) => ({
      tabs: [...s.tabs, { id, appId, title, url, currentUrl: url }],
      active: id,
    }));
  },
  activate: (id) => set({ active: id, findOpen: false }),
  openTerminal: (container, cwd) => {
    const id = `tab-term-${++tabCounter}`;
    const where = container || (cwd ? cwd.slice(cwd.lastIndexOf("/") + 1) : "");
    const title = where ? `${where} · terminal` : "Servidor · terminal";
    set((s) => ({ tabs: [...s.tabs, { id, title, url: "", currentUrl: "", kind: "term", container, cwd }], active: id }));
  },
  runShortcut: (key) => {
    const st = get();
    const tab = st.tabs.find((t) => t.id === st.active);
    const web = tab && tab.kind !== "term";
    switch (key) {
      case "palette":
        return st.setPaletteOpen(!st.paletteOpen);
      case "close":
        if (st.active !== "home") st.closeTab(st.active);
        return;
      case "next":
      case "prev": {
        const ids = ["home", ...st.tabs.map((t) => t.id)];
        const i = ids.indexOf(st.active);
        return st.activate(ids[(i + (key === "prev" ? -1 : 1) + ids.length) % ids.length]);
      }
      case "find":
        if (web) set((s) => ({ findOpen: true, findFocus: s.findFocus + 1 }));
        return;
      case "address":
        if (web) set((s) => ({ addressFocus: s.addressFocus + 1 }));
        return;
    }
  },
  runCmd: async (cmd) => {
    const st = get();
    st.setPaletteOpen(false);
    switch (cmd.type) {
      case "openApp": {
        let app = st.apps.find((a) => a.id === cmd.id);
        if (!app) {
          await st.loadApps();
          app = get().apps.find((a) => a.id === cmd.id);
        }
        if (app) st.openApp(app);
        return;
      }
      case "openUrl":
        return st.openUrl(cmd.url);
      case "openTab":
        // Desde la ventana propia de una app: pasarla a una pestaña del hub.
        return st.openTab(cmd.url, cmd.title, cmd.appId ?? undefined);
      case "view":
        return st.setView(cmd.view);
      case "terminal":
        return st.openTerminal(cmd.container);
      case "palette":
        return st.setPaletteOpen(true);
    }
  },
  closeTab: (id) => {
    const { tabs, active } = get();
    const idx = tabs.findIndex((t) => t.id === id);
    const rest = tabs.filter((t) => t.id !== id);
    let next = active;
    if (active === id) next = rest[idx - 1]?.id ?? rest[idx]?.id ?? "home";
    const closing = tabs.find((t) => t.id === id);
    set({ tabs: rest, active: next });
    if (closing?.kind === "term") api.termClose(id).catch(() => {});
    else api.tabClose(id).catch(() => {});
  },
  updateTab: (id, patch) =>
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
  pushOverlay: () => set((s) => ({ overlays: s.overlays + 1 })),
  popOverlay: () => set((s) => ({ overlays: Math.max(0, s.overlays - 1) })),
  setInfoOpen: (infoOpen) => set({ infoOpen }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setFindOpen: (findOpen) => set({ findOpen }),
  setDiscovering: (discovering) => set({ discovering }),
  setReport: (report) => set({ report }),
  toast: (text, kind = "info", opts = {}) => {
    const id = ++toastCounter;
    set((s) => ({ toasts: [...s.toasts, { id, text, kind, ...opts }] }));
    setTimeout(() => get().dismissToast(id), opts.duration ?? (opts.actions?.length ? 6000 : 4500));
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  markJustAdded: (id) => set((s) => ({ justAdded: s.justAdded.includes(id) ? s.justAdded : [...s.justAdded, id] })),
  clearJustAdded: () => set({ justAdded: [] }),
  setEditingApp: (editingApp) => set({ editingApp }),
}));
