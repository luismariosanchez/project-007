/** Apps abiertas hace poco (las enseñan el lanzador y el widget «Seguir donde lo dejaste»). Se guarda solo en este PC. */
const KEY = "homelab-hub.recent";
const MAX = 10;

export interface RecentEntry {
  id: number;
  /** Segundos Unix de la última vez que se abrió (0 si viene de una versión que no lo guardaba). */
  at: number;
}

export function readRecentEntries(): RecentEntry[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(v)) return [];
    return v.flatMap((e): RecentEntry[] => {
      if (typeof e === "number") return [{ id: e, at: 0 }];
      if (e && typeof e.id === "number") return [{ id: e.id, at: typeof e.at === "number" ? e.at : 0 }];
      return [];
    });
  } catch {
    return [];
  }
}

export function readRecent(): number[] {
  return readRecentEntries().map((e) => e.id);
}

export function pushRecent(id: number) {
  try {
    const next = [{ id, at: Math.floor(Date.now() / 1000) }, ...readRecentEntries().filter((e) => e.id !== id)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(next));
    window.dispatchEvent(new Event("hub-recent"));
  } catch {
    // Sin almacenamiento no hay "recientes"; el resto funciona igual.
  }
}
