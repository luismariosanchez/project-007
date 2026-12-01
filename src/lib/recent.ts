/** Apps abiertas hace poco (las enseña el lanzador). Se guarda solo en este PC. */
const KEY = "homelab-hub.recent";
const MAX = 10;

export function readRecent(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((n): n is number => typeof n === "number") : [];
  } catch {
    return [];
  }
}

export function pushRecent(id: number) {
  try {
    localStorage.setItem(KEY, JSON.stringify([id, ...readRecent().filter((n) => n !== id)].slice(0, MAX)));
  } catch {
    // Sin almacenamiento no hay "recientes"; el resto funciona igual.
  }
}
