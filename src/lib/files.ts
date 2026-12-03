import type { DragEvent } from "react";
import { create } from "zustand";
import { api, errorText } from "./api";
import { defaults } from "./defaults";
import { useHub } from "./store";

/* ---------- Carpeta abierta en la pestaña Archivos ---------- */

/** "" = la carpeta personal; `null` = la papelera. */
export type FilesPlace = string | null;

interface FilesNav {
  path: FilesPlace;
  /** Archivos recién subidos (rutas completas): se marcan como «Nuevo» hasta cambiar de carpeta. */
  fresh: string[];
  /** Se incrementa cuando cambia algo en el servidor (subida, borrado…): la página vuelve a leer. */
  version: number;
  setPath: (p: FilesPlace) => void;
  bump: () => void;
}

export const useFilesNav = create<FilesNav>((set) => ({
  path: "",
  fresh: [],
  version: 0,
  setPath: (path) => set({ path, fresh: [] }),
  bump: () => set((s) => ({ version: s.version + 1 })),
}));

/** Va a la pestaña Archivos, a la carpeta `path`, marcando como nuevos `fresh`. */
export function openFiles(path: FilesPlace, fresh: string[] = []) {
  useFilesNav.setState((s) => ({ path, fresh, version: s.version + 1 }));
  useHub.getState().setView("files");
}

export const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
export const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
export const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

/** Nombre que se ve de una carpeta ("" = la personal). */
export const folderLabel = (p: string) => (p ? baseName(p) : "Tus carpetas");

/* ---------- Tipos de archivo y tamaños ---------- */

export type FileKind = "image" | "video" | "audio" | "pdf" | "text" | "archive" | "other";

const EXT: Record<string, FileKind> = {};
const add = (kind: FileKind, list: string) => list.split(" ").forEach((e) => (EXT[e] = kind));
add("image", "jpg jpeg png gif webp bmp avif heic svg");
add("video", "mp4 mkv mov webm avi m4v");
add("audio", "mp3 flac wav ogg m4a opus aac");
add("pdf", "pdf");
add("text", "txt md log csv json yml yaml ini conf");
add("archive", "zip rar 7z tar gz tgz xz");

export function kindOf(name: string): FileKind {
  const i = name.lastIndexOf(".");
  return i > 0 ? (EXT[name.slice(i + 1).toLowerCase()] ?? "other") : "other";
}

const MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp",
  avif: "image/avif", svg: "image/svg+xml", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4",
};
const mimeOf = (name: string) => MIME[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";

const CODE_EXT = new Set(
  "ts tsx js jsx mjs cjs css scss html htm vue svelte py go rs toml sh bash env sql php rb java kt c h cpp xml svg gitignore dockerignore lock".split(" "),
);

/** Archivos que se abren en el editor (texto o código de hasta 2 MB). */
export function isEditable(name: string, size: number): boolean {
  if (size > 2 * 1024 * 1024) return false;
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  return kindOf(name) === "text" || CODE_EXT.has(ext) || /^(dockerfile|makefile|readme|license|caddyfile)$/i.test(name);
}

/** Miniaturas que el sistema sabe dibujar en un `<img>` (HEIC no). */
export const canThumb = (name: string) => kindOf(name) === "image" && !/\.heic$/i.test(name);

/** 4,2 MB · 980 KB · 1,2 GB */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v.toLocaleString("es-ES", { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[u]}`;
}

/** Para un archivo del ordenador: el servidor no acepta nombres que empiecen por punto, con «/» ni caracteres raros. */
export function safeName(name: string): string {
  const clean = name
    .replace(/[\u0000-\u001f\u007f/\\]/g, "_")
    .trim()
    .replace(/^\.+/, "")
    .trim();
  return clean || "archivo";
}

/* ---------- Ver archivos del servidor (miniaturas y vista previa) ---------- */

const urls = new Map<string, Promise<string | null>>();
let running = 0;
const queue: (() => void)[] = [];

/** Pocas lecturas a la vez: cada una es una conexión SSH. */
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= 3) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

/** URL local (blob) con el contenido de un archivo del servidor, o null si no se puede (grande, sin conexión…). */
export function fileUrl(path: string, mtime: number): Promise<string | null> {
  const key = `${path}@${mtime}`;
  let p = urls.get(key);
  if (!p) {
    p = limited(() => api.filesRead(path))
      .then((buf) => URL.createObjectURL(new Blob([buf], { type: mimeOf(path) })))
      .catch(() => null);
    urls.set(key, p);
  }
  return p;
}

/* ---------- Enviar al servidor ---------- */

const CHUNK = 2 * 1024 * 1024;

export type SendPhase = "idle" | "picked" | "copying" | "done" | "error";

interface SendState {
  phase: SendPhase;
  files: File[];
  /** Carpeta de destino, relativa a la personal. */
  dir: string;
  total: number;
  sent: number;
  /** Archivo que se está enviando y cuántos van terminados. */
  current: string;
  doneCount: number;
  /** Nombres con los que quedaron en el servidor. */
  saved: string[];
  error: string;
  /** Elige los archivos (todavía no envía). Sin `dir`, van a la carpeta de los Ajustes. */
  pick: (files: File[], dir?: string) => Promise<void>;
  /** Envía lo elegido. */
  start: () => Promise<void>;
  /** Elige y envía directamente (desde la pestaña Archivos). */
  send: (files: File[], dir: string) => Promise<void>;
  cancel: () => void;
  reset: () => void;
  /** Vuelve a intentar con los que faltaron. */
  retry: () => Promise<void>;
}

let cancelled = false;
let currentId: string | null = null;

async function uploadDir(): Promise<string> {
  try {
    return (await api.getSettings()).uploadDir || defaults().uploadDir;
  } catch {
    return defaults().uploadDir;
  }
}

const sizeOf = (files: File[]) => files.reduce((n, f) => n + f.size, 0);

export const useSend = create<SendState>((set, get) => ({
  phase: "idle",
  files: [],
  dir: "",
  total: 0,
  sent: 0,
  current: "",
  doneCount: 0,
  saved: [],
  error: "",

  pick: async (files, dir) => {
    if (!files.length) return;
    if (get().phase === "copying") {
      useHub.getState().toast("Espera a que termine el envío que está en marcha", "error");
      return;
    }
    const to = dir ?? (await uploadDir());
    set({ phase: "picked", files, dir: to, total: sizeOf(files), sent: 0, doneCount: 0, saved: [], error: "", current: "" });
  },

  send: async (files, dir) => {
    await get().pick(files, dir);
    if (get().phase === "picked") await get().start();
  },

  start: async () => {
    const { files, dir } = get();
    if (!files.length) return;
    cancelled = false;
    set({ phase: "copying", sent: 0, doneCount: 0, saved: [], error: "", total: sizeOf(files) });
    const batch = Math.random().toString(36).slice(2, 10);
    const saved: string[] = [];
    let sentBefore = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const id = `${batch}-${i}`;
      currentId = id;
      set({ current: f.name });
      try {
        await api.filesUploadStart(id, dir, safeName(f.name));
        for (let off = 0; off < f.size; off += CHUNK) {
          if (cancelled) throw new Error("cancelado");
          const buf = await f.slice(off, off + CHUNK).arrayBuffer();
          await api.filesUploadChunk(id, buf);
          set({ sent: sentBefore + Math.min(f.size, off + CHUNK) });
        }
        if (cancelled) throw new Error("cancelado");
        saved.push(await api.filesUploadFinish(id));
        sentBefore += f.size;
        set({ doneCount: i + 1, saved: [...saved], sent: sentBefore });
      } catch (e) {
        api.filesUploadCancel(id).catch(() => {});
        currentId = null;
        if (cancelled) {
          set({ phase: "idle", files: [] });
          if (saved.length) useFilesNav.getState().bump();
          return;
        }
        // Lo que falta se puede volver a enviar.
        set({ phase: "error", error: errorText(e), files: files.slice(i), saved, doneCount: i });
        if (saved.length) useFilesNav.getState().bump();
        return;
      }
    }
    currentId = null;
    set({ phase: "done", current: "" });
    useFilesNav.getState().bump();
    const n = saved.length;
    const st = useHub.getState();
    const where = folderLabel(dir);
    const fresh = saved.map((s) => join(dir, s));
    const viewing = st.view === "files" && st.active === "home" && useFilesNav.getState().path === dir;
    if (viewing) {
      useFilesNav.setState({ fresh });
      set({ phase: "idle", files: [] });
      st.toast(n === 1 ? `«${saved[0]}» subido` : `${n} archivos subidos`);
    } else {
      st.toast(n === 1 ? `«${saved[0]}» enviado a ${where}` : `${n} archivos enviados a ${where}`, "info", {
        actions: [{ label: "Ver en Archivos", run: () => openFiles(dir, fresh) }],
      });
    }
  },

  cancel: () => {
    cancelled = true;
    if (currentId) api.filesUploadCancel(currentId).catch(() => {});
    if (get().phase !== "copying") set({ phase: "idle", files: [] });
  },

  reset: () => set({ phase: "idle", files: [], saved: [], error: "", sent: 0, total: 0, doneCount: 0 }),

  retry: async () => {
    set({ phase: "picked" });
    await get().start();
  },
}));

/** Los archivos que trae un arrastre desde el ordenador (las carpetas no se pueden subir todavía). */
export function droppedFiles(e: DragEvent): File[] {
  const items = Array.from(e.dataTransfer.items ?? []);
  const isDir = (i: DataTransferItem) => (i.webkitGetAsEntry?.() as FileSystemEntry | null)?.isDirectory;
  if (items.some(isDir)) useHub.getState().toast("Las carpetas no se pueden enviar todavía: suelta los archivos de dentro", "error");
  return items.filter((i) => i.kind === "file" && !isDir(i)).map((i) => i.getAsFile()).filter((f): f is File => !!f);
}

/** Si un arrastre lleva archivos del ordenador (no un widget o un icono de la propia app). */
export const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
