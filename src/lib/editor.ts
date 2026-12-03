import { create } from "zustand";
import { api, errorText, isChanged, type TreeNode } from "./api";
import { baseName, join } from "./files";
import { useHub } from "./store";

/* ---------- Editor de proyectos (Archivos v2) ---------- */

/** Un archivo abierto en una pestaña del editor. */
export interface Doc {
  /** Lo que hay en el servidor (según la última lectura o guardado). */
  saved: string;
  /** Lo que se está escribiendo. */
  draft: string;
  /** Huella de `saved`: al guardar se comprueba que el servidor no ha cambiado. */
  hash: string;
  loading: boolean;
  /** Si no se puede editar: el motivo («No es un archivo de texto»…). */
  locked?: string;
  saving?: boolean;
}

/** Proyecto abierto: su carpeta (relativa a la personal), nombre y etiqueta. */
export interface OpenProject {
  root: string;
  kind: string;
  /** Un archivo suelto (un .txt): sin árbol, solo ese archivo. */
  single?: boolean;
}

/** Pregunta pendiente: «¿Guardar los cambios?» al cerrar una pestaña o salir. */
export type Ask = { kind: "close"; path: string } | { kind: "leave" } | { kind: "conflict"; path: string };

interface EditorState {
  project: OpenProject | null;
  tree: TreeNode[] | null;
  truncated: boolean;
  treeError: string;
  /** Carpetas del árbol abiertas. */
  expanded: Record<string, boolean>;
  docs: Record<string, Doc>;
  /** Pestañas abiertas (rutas relativas al proyecto) y la activa. */
  tabs: string[];
  active: string | null;
  ask: Ask | null;

  openProject: (p: OpenProject) => void;
  loadTree: () => Promise<void>;
  toggleDir: (path: string) => void;
  openFile: (path: string) => Promise<void>;
  edit: (path: string, text: string) => void;
  /** Guarda. Con `force`, aunque alguien lo haya cambiado en el servidor. Devuelve si quedó guardado. */
  save: (path: string, force?: boolean) => Promise<boolean>;
  /** Recarga desde el servidor (pierde lo no guardado). */
  reload: (path: string) => Promise<void>;
  /** Cierra la pestaña; si tiene cambios, pregunta antes. */
  close: (path: string) => void;
  /** Sale del proyecto; si hay cambios, pregunta antes. */
  leave: () => void;
  setAsk: (a: Ask | null) => void;
  /** Respuesta a la pregunta pendiente. */
  answer: (choice: "save" | "discard" | "cancel") => Promise<void>;
  /** Cierra sin preguntar. */
  forceClose: (path: string) => void;
  forceLeave: () => void;
}

export const isDirty = (d: Doc | undefined) => !!d && !d.loading && !d.locked && d.draft !== d.saved;

/** Ruta completa (relativa a la carpeta personal) de un archivo del proyecto. */
export const fullPath = (root: string, rel: string) => join(root, rel);

const toast = (msg: string, kind: "info" | "error" = "info") => useHub.getState().toast(msg, kind);

export const useEditor = create<EditorState>((set, get) => ({
  project: null,
  tree: null,
  truncated: false,
  treeError: "",
  expanded: {},
  docs: {},
  tabs: [],
  active: null,
  ask: null,

  openProject: (p) => {
    const cur = get().project;
    if (cur && cur.root === p.root && !!cur.single === !!p.single) return;
    if (p.single) {
      // Un archivo suelto: la «raíz» es su carpeta y solo se abre ese archivo.
      const dir = p.root.includes("/") ? p.root.slice(0, p.root.lastIndexOf("/")) : "";
      const name = baseName(p.root);
      set({ project: { root: dir, kind: p.kind, single: true }, tree: null, treeError: "", expanded: {}, docs: {}, tabs: [], active: null, ask: null });
      get().openFile(name);
      return;
    }
    set({ project: p, tree: null, treeError: "", truncated: false, expanded: {}, docs: {}, tabs: [], active: null, ask: null });
    get().loadTree();
  },

  loadTree: async () => {
    const p = get().project;
    if (!p || p.single) return;
    try {
      const t = await api.filesTree(p.root);
      if (get().project !== p) return;
      set({ tree: t.nodes, truncated: t.truncated, treeError: "" });
      // Abre el README o un archivo principal para no empezar con el editor vacío.
      if (!get().tabs.length) {
        const first = ["README.md", "readme.md", "package.json", "index.html", "main.py", "Dockerfile"].find((f) => t.nodes.some((n) => n.path === f && !n.dir));
        if (first) get().openFile(first);
      }
    } catch (e) {
      if (get().project === p) set({ treeError: errorText(e) });
    }
  },

  toggleDir: (path) => set((s) => ({ expanded: { ...s.expanded, [path]: !s.expanded[path] } })),

  openFile: async (path) => {
    const s = get();
    const p = s.project;
    if (!p) return;
    set({ tabs: s.tabs.includes(path) ? s.tabs : [...s.tabs, path], active: path });
    if (s.docs[path]) return;
    set((st) => ({ docs: { ...st.docs, [path]: { saved: "", draft: "", hash: "", loading: true } } }));
    try {
      const f = await api.filesOpenText(fullPath(p.root, path));
      if (get().project !== p) return;
      const locked = f.text === null ? "No es un archivo de texto: no se puede editar aquí." : undefined;
      const text = f.text ?? "";
      set((st) => ({ docs: { ...st.docs, [path]: { saved: text, draft: text, hash: f.hash, loading: false, locked } } }));
    } catch (e) {
      if (get().project !== p) return;
      set((st) => ({ docs: { ...st.docs, [path]: { saved: "", draft: "", hash: "", loading: false, locked: errorText(e) } } }));
    }
  },

  edit: (path, text) =>
    set((s) => {
      const d = s.docs[path];
      if (!d || d.loading || d.locked) return {};
      return { docs: { ...s.docs, [path]: { ...d, draft: text } } };
    }),

  save: async (path, force = false) => {
    const p = get().project;
    const d = get().docs[path];
    if (!p || !d || d.loading || d.locked || d.saving) return false;
    if (!isDirty(d) && !force) return true;
    const text = d.draft;
    const upd = (patch: Partial<Doc>) => set((s) => (s.docs[path] ? { docs: { ...s.docs, [path]: { ...s.docs[path], ...patch } } } : {}));
    upd({ saving: true });
    try {
      const hash = await api.filesSaveText(fullPath(p.root, path), text, force ? null : d.hash);
      upd({ saving: false, saved: text, hash });
      toast(`Guardado: ${baseName(path)}`);
      return true;
    } catch (e) {
      upd({ saving: false });
      if (isChanged(e)) set({ ask: { kind: "conflict", path } });
      else toast(errorText(e), "error");
      return false;
    }
  },

  reload: async (path) => {
    set((s) => {
      const docs = { ...s.docs };
      delete docs[path];
      return { docs };
    });
    await get().openFile(path);
  },

  close: (path) => {
    if (isDirty(get().docs[path])) set({ ask: { kind: "close", path } });
    else get().forceClose(path);
  },

  forceClose: (path) =>
    set((s) => {
      const tabs = s.tabs.filter((t) => t !== path);
      const i = s.tabs.indexOf(path);
      const docs = { ...s.docs };
      delete docs[path];
      const active = s.active === path ? (tabs[Math.min(i, tabs.length - 1)] ?? null) : s.active;
      return { tabs, docs, active, ask: null };
    }),

  leave: () => {
    if (Object.values(get().docs).some(isDirty)) set({ ask: { kind: "leave" } });
    else get().forceLeave();
  },

  forceLeave: () => set({ project: null, tree: null, docs: {}, tabs: [], active: null, ask: null, expanded: {} }),

  setAsk: (ask) => set({ ask }),

  answer: async (choice) => {
    const ask = get().ask;
    if (!ask) return;
    if (choice === "cancel") return set({ ask: null });
    if (ask.kind === "conflict") {
      // «save» = guardar igualmente (pisa lo del servidor); «discard» = cargar lo del servidor.
      set({ ask: null });
      if (choice === "save") await get().save(ask.path, true);
      else await get().reload(ask.path);
      return;
    }
    const paths = ask.kind === "close" ? [ask.path] : Object.keys(get().docs).filter((p) => isDirty(get().docs[p]));
    if (choice === "save") {
      set({ ask: null });
      for (const p of paths) {
        // Si uno no se guarda (conflicto o error), no se cierra nada.
        if (!(await get().save(p))) return;
      }
    }
    if (ask.kind === "close") get().forceClose(ask.path);
    else get().forceLeave();
  },
}));

/** Si hay algo sin guardar en el editor. */
export const editorHasUnsaved = () => Object.values(useEditor.getState().docs).some(isDirty);

/** Lenguaje que se muestra en la barra de estado. */
export function langOf(path: string): string {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  const map: Record<string, string> = {
    ts: "TypeScript", tsx: "TypeScript React", js: "JavaScript", jsx: "JavaScript React", mjs: "JavaScript", cjs: "JavaScript",
    json: "JSON", md: "Markdown", css: "CSS", scss: "SCSS", html: "HTML", vue: "Vue", svelte: "Svelte", py: "Python",
    go: "Go", rs: "Rust", toml: "TOML", yml: "YAML", yaml: "YAML", sh: "Shell", sql: "SQL", php: "PHP", rb: "Ruby",
    java: "Java", kt: "Kotlin", c: "C", h: "C", cpp: "C++", svg: "SVG", xml: "XML", txt: "Texto",
  };
  if (/^dockerfile$/i.test(baseName(path))) return "Dockerfile";
  return map[ext] ?? "Texto";
}

/** Etiqueta corta y color del tipo de archivo, para el árbol. */
export function extTag(path: string): [string, string] {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  const m: Record<string, [string, string]> = {
    ts: ["TS", "#3f8fd8"], tsx: ["TSX", "#3f8fd8"], js: ["JS", "#c9a400"], jsx: ["JSX", "#c9a400"], mjs: ["JS", "#c9a400"],
    css: ["CSS", "#a066d3"], scss: ["CSS", "#a066d3"], json: ["{}", "#d99a1e"], md: ["MD", "#8e8e96"], html: ["<>", "#e0683a"],
    svg: ["SVG", "#d99a1e"], py: ["PY", "#3f8fd8"], go: ["GO", "#2aa8c4"], rs: ["RS", "#d0703a"], yml: ["YML", "#c2477a"],
    yaml: ["YML", "#c2477a"], toml: ["TML", "#8e8e96"], sh: ["SH", "#3aa676"], vue: ["VUE", "#3aa676"],
  };
  if (/^dockerfile$/i.test(baseName(path))) return ["DK", "#2a8fd8"];
  return m[ext] ?? ["·", "#8e8e96"];
}
