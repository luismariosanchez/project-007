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
import { defaults } from "./defaults";

const ICONS: Record<string, Icon> = {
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

/** Orden de categorías en la pantalla de inicio; la categoría por defecto va la última. */
const CATEGORY_ORDER = [
  "Multimedia",
  "Descargas",
  "Nube y archivos",
  "Domótica",
  "Administración",
  "Monitorización",
  "Red y seguridad",
  "Desarrollo",
  "IA",
];

export const categoryOrder = () => [...CATEGORY_ORDER, defaults().category];

const HUES = [210, 265, 330, 25, 45, 150, 180, 290, 0, 120];

function hueFor(text: string): number {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

export function AppIcon({ app, size = 36 }: { app: Pick<AppEntry, "name" | "iconData" | "iconKey" | "category">; size?: number }) {
  // Cada app tiene su propio color (derivado del nombre) para distinguirlas dentro de una misma categoría.
  const hue = hueFor(app.name);
  const radius = size >= 40 ? "rounded-xl" : "rounded-lg";
  const style = {
    width: size,
    height: size,
    background: `light-dark(hsl(${hue} 76% 90%), hsl(${hue} 37% 26%))`,
    color: `light-dark(hsl(${hue} 68% 34%), hsl(${hue} 78% 78%))`,
  };
  if (app.iconData) {
    return (
      <div className={`flex shrink-0 items-center justify-center bg-white/90 ${radius}`} style={{ width: size, height: size }}>
        <img src={app.iconData} alt="" className="rounded" style={{ width: size * 0.7, height: size * 0.7 }} draggable={false} />
      </div>
    );
  }
  const I = app.iconKey ? ICONS[app.iconKey] : undefined;
  return (
    <div className={`flex shrink-0 items-center justify-center font-medium ${radius}`} style={style}>
      {I ? <I size={size * 0.52} stroke={1.75} /> : <span style={{ fontSize: size * 0.42 }}>{app.name.slice(0, 1).toUpperCase()}</span>}
    </div>
  );
}
