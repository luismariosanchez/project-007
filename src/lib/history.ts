import type { AppStatus } from "./api";

/**
 * Historial de las comprobaciones de las apps de las últimas 24 horas, por horas, guardado en este PC.
 * Solo hay datos de las horas en que el hub estaba abierto.
 */
const KEY = "homelab-hub.status-history";
const DOWN_KEY = "homelab-hub.down-since";
const HOURS = 24;

/** Por app y hora (segundos/3600): 1 = respondió siempre, 2 = falló al menos una vez. */
export type History = Record<string, Record<string, 1 | 2>>;

function read<T>(key: string): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "{}") as T) ?? ({} as T);
  } catch {
    return {} as T;
  }
}

export function readHistory(): History {
  return read<History>(KEY);
}

/** Desde cuándo (segundos) no responde cada app que está caída. */
export function readDownSince(): Record<string, number> {
  return read<Record<string, number>>(DOWN_KEY);
}

export function recordStatus(status: Record<string, AppStatus>) {
  const hist = readHistory();
  const down = readDownSince();
  const oldest = Math.floor(Date.now() / 3_600_000) - HOURS;
  for (const [id, s] of Object.entries(status)) {
    if (!s.checkedAt) continue;
    const hour = String(Math.floor(s.checkedAt / 3600));
    const row = (hist[id] ??= {});
    row[hour] = !s.online || row[hour] === 2 ? 2 : 1;
    if (!s.online) down[id] ??= s.checkedAt;
    else delete down[id];
  }
  for (const id of Object.keys(hist)) {
    for (const h of Object.keys(hist[id])) if (Number(h) < oldest) delete hist[id][h];
    if (!status[id] && Object.keys(hist[id]).length === 0) delete hist[id];
  }
  for (const id of Object.keys(down)) if (!status[id]) delete down[id];
  try {
    localStorage.setItem(KEY, JSON.stringify(hist));
    localStorage.setItem(DOWN_KEY, JSON.stringify(down));
  } catch {
    // Sin almacenamiento: no hay historial.
  }
  window.dispatchEvent(new Event("hub-history"));
}

/** Las 24 últimas horas de una app, de la más antigua a la actual: 1 bien, 2 con fallos, 0 sin datos. */
export function lastHours(row: Record<string, 1 | 2> | undefined): (0 | 1 | 2)[] {
  const now = Math.floor(Date.now() / 3_600_000);
  return Array.from({ length: HOURS }, (_, i) => row?.[String(now - HOURS + 1 + i)] ?? 0);
}
