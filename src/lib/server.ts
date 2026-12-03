import { useSyncExternalStore } from "react";
import { api, errorText, type ServerInfo } from "./api";

/**
 * Estado del servidor compartido por todos los widgets que lo usan: una sola consulta por SSH
 * cada minuto mientras haya alguno en pantalla.
 */
export type ServerState =
  | { kind: "loading" }
  | { kind: "nossh" }
  | { kind: "error"; message: string }
  | { kind: "ready"; info: ServerInfo; at: number };

let state: ServerState = { kind: "loading" };
let inflight: Promise<void> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const subs = new Set<() => void>();

const emit = () => subs.forEach((f) => f());

export function refreshServer(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const s = await api.getSettings();
      if (!s.sshTarget.trim()) state = { kind: "nossh" };
      else state = { kind: "ready", info: await api.serverInfo(), at: Date.now() };
    } catch (e) {
      // Si ya había datos, se quedan los últimos en vez de borrarlo todo por un fallo puntual.
      if (state.kind !== "ready") state = { kind: "error", message: errorText(e) };
    } finally {
      inflight = null;
      emit();
    }
  })();
  return inflight;
}

function subscribe(f: () => void) {
  subs.add(f);
  if (subs.size === 1) {
    refreshServer();
    timer = setInterval(refreshServer, 60_000);
  }
  return () => {
    subs.delete(f);
    if (subs.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function useServer(): ServerState {
  return useSyncExternalStore(subscribe, () => state);
}

/* ---------- Formatos ---------- */

const GB = 1024 ** 3;

/** 612 GB, 1,5 TB, 512 MB… */
export function bytes(n: number): string {
  const fmt = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: v < 10 ? 1 : 0 });
  if (n >= 1024 * GB) return `${fmt(n / (1024 * GB))} TB`;
  if (n >= GB) return `${fmt(n / GB)} GB`;
  return `${fmt(n / 1024 ** 2)} MB`;
}

/** «12 días», «5 h», «20 min». */
export function uptime(sec: number): string {
  if (sec >= 86400) {
    const d = Math.floor(sec / 86400);
    return d === 1 ? "1 día" : `${d} días`;
  }
  if (sec >= 3600) return `${Math.floor(sec / 3600)} h`;
  return `${Math.max(1, Math.floor(sec / 60))} min`;
}

/** Nombre de un disco para una persona: «/» es el sistema; el resto, el nombre de su carpeta. */
export function diskName(mount: string): string {
  if (mount === "/") return "Sistema";
  const last = mount.split("/").filter(Boolean).pop() ?? mount;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

export const pct = (used: number, total: number) => (total > 0 ? Math.round((used / total) * 100) : 0);
