import type { AppEntry } from "./api";
import { categoryOrder } from "./icons";
import { defaults } from "./defaults";

/**
 * Palabras que delatan la etiqueta de una app. Se buscan en el nombre, la dirección y la imagen de Docker,
 * así que sirven también para apps propias que el catálogo de apps conocidas no reconoce.
 */
const RULES: [string, string[]][] = [
  ["Lectura", ["manga", "comic", "cómic", "kavita", "komga", "calibre", "libro", "book", "reader", "lector", "visor", "audiobookshelf"]],
  ["Descargas", ["descarg", "download", "torrent", "qbit", "transmission", "sonarr", "radarr", "prowlarr", "yt-dl", "ytdl", "yt-dlp", "sabnzbd", "nzb"]],
  ["Multimedia", ["anime", "jellyfin", "plex", "emby", "video", "vídeo", "movie", "pelicula", "película", "serie", "tv", "stream", "music", "música", "musica", "navidrome", "photo", "foto", "immich"]],
  ["Estudios", ["master", "máster", "curso", "estudio", "uni", "apuntes", "learn", "school", "clase", "tfm", "tfg", "oposicion"]],
  ["Nube y archivos", ["nextcloud", "cloud", "drive", "files", "archivos", "syncthing", "filebrowser", "seafile"]],
  ["Domótica", ["home assistant", "homeassistant", "hass", "domot", "zigbee", "mqtt", "node-red"]],
  ["Monitorización", ["beszel", "uptime", "grafana", "prometheus", "netdata", "monitor", "stats", "status", "glances"]],
  ["Administración", ["homarr", "dashboard", "portainer", "admin", "panel", "dockge", "heimdall", "homepage"]],
  ["Red y seguridad", ["pihole", "pi-hole", "adguard", "vaultwarden", "bitwarden", "wireguard", "proxy", "nginx", "traefik", "authelia"]],
  ["Desarrollo", ["gitea", "forgejo", "gitlab", "git", "code", "jenkins", "dev"]],
  ["IA", ["ollama", "openwebui", "open-webui", "llm", "comfy", "stable-diffusion", "ai"]],
];

function words(app: Pick<AppEntry, "name" | "url"> & Partial<Pick<AppEntry, "image" | "container">>): string {
  let host = "";
  try {
    const u = new URL(app.url);
    host = `${u.hostname} ${u.pathname}`;
  } catch {
    host = app.url;
  }
  return ` ${app.name} ${host} ${app.image ?? ""} ${app.container ?? ""} `.toLowerCase();
}

/** Etiqueta que encaja con la app, o null si no hay pistas. */
export function suggestCategory(app: Pick<AppEntry, "name" | "url"> & Partial<Pick<AppEntry, "image" | "container">>): string | null {
  // El nombre manda: «AnimeLocal» es Multimedia aunque su dirección diga otra cosa.
  return match(` ${app.name.toLowerCase()} `) ?? match(words(app));
}

function match(hay: string): string | null {
  for (const [cat, keys] of RULES) {
    // Las claves cortas («tv», «ai», «uni», «dev») solo cuentan como palabra suelta, no dentro de otra.
    if (keys.some((k) => (k.length <= 3 ? new RegExp(`[^a-z0-9]${k}[^a-z0-9]`).test(hay) : hay.includes(k)))) return cat;
  }
  return null;
}

/** La app tiene la etiqueta por defecto («Otros») o ninguna. */
export const isUntagged = (a: Pick<AppEntry, "category">) => !a.category.trim() || a.category === defaults().category;

/** Etiquetas para elegir: las que ya se usan primero, luego las habituales. */
export function tagChoices(apps: Pick<AppEntry, "category">[], extra: string[] = []): string[] {
  const used = apps.map((a) => a.category).filter((c) => c.trim());
  const all = [...extra, ...used, ...categoryOrder()];
  return Array.from(new Set(all.filter(Boolean)));
}

/** Etiquetas en uso con cuántas apps tiene cada una (para los filtros del inicio). */
export function usedTags(apps: Pick<AppEntry, "category">[]): { tag: string; count: number }[] {
  const order = categoryOrder();
  const counts = new Map<string, number>();
  for (const a of apps) {
    const c = a.category.trim() || defaults().category;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const rank = (t: string) => (order.indexOf(t) < 0 ? order.length - 1.5 : order.indexOf(t));
  return [...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => rank(a.tag) - rank(b.tag));
}
