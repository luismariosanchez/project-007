import {
  IconBrandDocker,
  IconFolders,
  IconHome2,
  IconPlayerPlay,
  IconPlayerStop,
  IconRadar,
  IconRotateClockwise,
  IconSettings,
  IconTerminal2,
  IconWorld,
  type Icon,
} from "@tabler/icons-react";
import { hostLabel, normalizeUrl, type AppEntry, type Container } from "./api";
import { AppIcon } from "./icons";
import type { View } from "./store";

export interface PaletteItem {
  key: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

/** Lo que hace cada elección; cambia entre la paleta de la ventana y el buscador global. */
export interface PaletteActions {
  openApp: (a: AppEntry) => void;
  openUrl: (url: string) => void;
  view: (v: View) => void;
  terminal: (container?: string) => void;
  scan: () => void;
  docker: (name: string, action: "restart" | "start" | "stop") => void;
}

export const actionIcon = (I: Icon) => (
  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-hover text-muted">
    <I size={16} />
  </div>
);

/** Todas las palabras de la búsqueda aparecen en el texto. */
const matches = (query: string, hay: string) => query.split(/\s+/).every((w) => hay.includes(w));

export function buildItems(q: string, apps: AppEntry[], containers: Container[] | null, act: PaletteActions): PaletteItem[] {
  const query = q.trim().toLowerCase();
  const list: PaletteItem[] = [];

  const url = normalizeUrl(q);
  if (url) list.push({ key: "url", label: `Abrir ${url}`, icon: actionIcon(IconWorld), run: () => act.openUrl(url) });

  for (const a of apps) {
    const hay = `${a.name} ${a.url} ${a.category} ${a.container ?? ""}`.toLowerCase();
    if (!query || matches(query, hay)) {
      list.push({ key: `app-${a.id}`, label: a.name, hint: hostLabel(a.url), icon: <AppIcon app={a} size={28} />, run: () => act.openApp(a) });
    }
  }

  const actions: (PaletteItem & { words?: string })[] = [
    { key: "term", label: "Terminal del servidor", words: "ssh consola shell", icon: actionIcon(IconTerminal2), run: () => act.terminal() },
    { key: "scan", label: "Buscar servicios ahora", words: "descubrir escanear", icon: actionIcon(IconRadar), run: act.scan },
    { key: "v-home", label: "Ir a Apps", icon: actionIcon(IconHome2), run: () => act.view("home") },
    { key: "v-projects", label: "Ir a Proyectos", words: "deploy desplegar", icon: actionIcon(IconFolders), run: () => act.view("projects") },
    { key: "v-docker", label: "Ir a Contenedores", words: "docker", icon: actionIcon(IconBrandDocker), run: () => act.view("docker") },
    { key: "v-settings", label: "Ir a Ajustes", words: "configuración opciones", icon: actionIcon(IconSettings), run: () => act.view("settings") },
  ];
  list.push(...actions.filter((a) => !query || matches(query, `${a.label} ${a.words ?? ""}`.toLowerCase())));

  // Acciones de contenedores: solo al escribir, para no llenar la lista.
  if (query && containers) {
    for (const c of containers) {
      const on = c.state === "running" || c.state === "restarting";
      const ops: [string, string, Icon, () => void][] = on
        ? [
            ["restart", `Reiniciar ${c.name}`, IconRotateClockwise, () => act.docker(c.name, "restart")],
            ["term", `Terminal en ${c.name}`, IconTerminal2, () => act.terminal(c.name)],
            ["stop", `Apagar ${c.name}`, IconPlayerStop, () => act.docker(c.name, "stop")],
          ]
        : [["start", `Encender ${c.name}`, IconPlayerPlay, () => act.docker(c.name, "start")]];
      for (const [k, label, I, run] of ops) {
        if (matches(query, `${label} contenedor docker ${c.image}`.toLowerCase())) {
          list.push({ key: `dk-${k}-${c.name}`, label, hint: c.status, icon: actionIcon(I), run });
        }
      }
    }
  }
  return list.slice(0, 50);
}
