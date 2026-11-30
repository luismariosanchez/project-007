import {
  IconBook,
  IconBrain,
  IconBrandDocker,
  IconChartLine,
  IconCloud,
  IconCode,
  IconCpu,
  IconDatabase,
  IconDeviceTv,
  IconDownload,
  IconFileText,
  IconFolder,
  IconHome2,
  IconLayoutDashboard,
  IconLock,
  IconMessage,
  IconMovie,
  IconMusic,
  IconNetwork,
  IconPhoto,
  IconRefresh,
  IconRobot,
  IconSearch,
  IconServer,
  IconShield,
  IconTerminal2,
  type Icon,
} from "@tabler/icons-react";
import type { AppEntry } from "./api";

export const ICONS: Record<string, Icon> = {
  movie: IconMovie,
  photo: IconPhoto,
  music: IconMusic,
  book: IconBook,
  tv: IconDeviceTv,
  search: IconSearch,
  message: IconMessage,
  download: IconDownload,
  docker: IconBrandDocker,
  server: IconServer,
  database: IconDatabase,
  layout: IconLayoutDashboard,
  home: IconHome2,
  automation: IconRobot,
  cpu: IconCpu,
  cloud: IconCloud,
  folder: IconFolder,
  refresh: IconRefresh,
  file: IconFileText,
  lock: IconLock,
  shield: IconShield,
  network: IconNetwork,
  chart: IconChartLine,
  terminal: IconTerminal2,
  code: IconCode,
  brain: IconBrain,
};

/** Orden por defecto de categorías en la pantalla de inicio. */
export const CATEGORY_ORDER = [
  "Multimedia",
  "Descargas",
  "Nube y archivos",
  "Domótica",
  "Administración",
  "Monitorización",
  "Red y seguridad",
  "Desarrollo",
  "IA",
  "Otros",
];

const HUES = [210, 265, 330, 25, 45, 150, 180, 290, 0, 120];

export function hueFor(text: string): number {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

export function AppIcon({ app, size = 36 }: { app: Pick<AppEntry, "name" | "iconData" | "iconKey" | "category">; size?: number }) {
  const hue = hueFor(app.category || app.name);
  const style = {
    width: size,
    height: size,
    background: `hsl(${hue} 70% 55% / 0.16)`,
    color: `hsl(${hue} 70% 62%)`,
  };
  if (app.iconData) {
    return (
      <div className="flex shrink-0 items-center justify-center rounded-lg bg-white/90" style={{ width: size, height: size }}>
        <img src={app.iconData} alt="" className="rounded" style={{ width: size * 0.7, height: size * 0.7 }} draggable={false} />
      </div>
    );
  }
  const I = app.iconKey ? ICONS[app.iconKey] : undefined;
  return (
    <div className="flex shrink-0 items-center justify-center rounded-lg font-medium" style={style}>
      {I ? <I size={size * 0.55} stroke={1.75} /> : <span style={{ fontSize: size * 0.42 }}>{app.name.slice(0, 1).toUpperCase()}</span>}
    </div>
  );
}
