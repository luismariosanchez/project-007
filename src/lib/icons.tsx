import { useEffect, useState } from "react";
import {
  IconBarbell,
  IconBook,
  IconBooks,
  IconBrain,
  IconBrandDocker,
  IconBrush,
  IconCalendar,
  IconCamera,
  IconChartBar,
  IconChartLine,
  IconChefHat,
  IconCloud,
  IconCode,
  IconCpu,
  IconDatabase,
  IconDeviceGamepad2,
  IconDeviceTv,
  IconDownload,
  IconFileText,
  IconFolder,
  IconHeadphones,
  IconHeart,
  IconHome2,
  IconLayoutDashboard,
  IconLock,
  IconMail,
  IconMap2,
  IconMessage,
  IconMovie,
  IconMusic,
  IconNetwork,
  IconNews,
  IconNotebook,
  IconPaw,
  IconPhoto,
  IconPlant2,
  IconPlayerPlay,
  IconRefresh,
  IconRobot,
  IconSchool,
  IconSearch,
  IconServer,
  IconShield,
  IconShoppingCart,
  IconTerminal2,
  IconWallet,
  IconWorld,
  type Icon,
} from "@tabler/icons-react";
import type { AppEntry } from "./api";
import { defaults } from "./defaults";

/** Símbolos que se pueden elegir como icono. `words` sirve para el buscador del selector. */
export const SYMBOLS: { key: string; label: string; words: string; icon: Icon }[] = [
  { key: "book", label: "Libro", words: "libro lectura manga comic leer", icon: IconBook },
  { key: "books", label: "Biblioteca", words: "biblioteca libros estanteria", icon: IconBooks },
  { key: "play", label: "Reproducir", words: "reproducir video anime serie play", icon: IconPlayerPlay },
  { key: "movie", label: "Película", words: "pelicula cine film video", icon: IconMovie },
  { key: "tv", label: "Televisión", words: "television tv serie", icon: IconDeviceTv },
  { key: "music", label: "Música", words: "musica cancion audio", icon: IconMusic },
  { key: "headphones", label: "Auriculares", words: "auriculares podcast audio", icon: IconHeadphones },
  { key: "photo", label: "Fotos", words: "fotos imagen galeria", icon: IconPhoto },
  { key: "camera", label: "Cámara", words: "camara foto vigilancia", icon: IconCamera },
  { key: "game", label: "Juegos", words: "juegos mando consola game", icon: IconDeviceGamepad2 },
  { key: "download", label: "Descargas", words: "descargas bajar download", icon: IconDownload },
  { key: "home", label: "Casa", words: "casa hogar domotica inicio", icon: IconHome2 },
  { key: "cloud", label: "Nube", words: "nube archivos drive", icon: IconCloud },
  { key: "folder", label: "Carpeta", words: "carpeta archivos", icon: IconFolder },
  { key: "file", label: "Documento", words: "documento texto papel", icon: IconFileText },
  { key: "school", label: "Estudios", words: "estudios master curso universidad clase", icon: IconSchool },
  { key: "notebook", label: "Apuntes", words: "apuntes notas cuaderno", icon: IconNotebook },
  { key: "calendar", label: "Calendario", words: "calendario agenda fecha", icon: IconCalendar },
  { key: "mail", label: "Correo", words: "correo email mensaje", icon: IconMail },
  { key: "message", label: "Chat", words: "chat mensajes conversacion", icon: IconMessage },
  { key: "news", label: "Noticias", words: "noticias periodico rss", icon: IconNews },
  { key: "world", label: "Web", words: "web internet mundo", icon: IconWorld },
  { key: "map", label: "Mapa", words: "mapa viaje rutas", icon: IconMap2 },
  { key: "cart", label: "Compras", words: "compras tienda carrito", icon: IconShoppingCart },
  { key: "wallet", label: "Dinero", words: "dinero cuentas gastos cartera", icon: IconWallet },
  { key: "chef", label: "Cocina", words: "cocina recetas comida", icon: IconChefHat },
  { key: "plant", label: "Plantas", words: "plantas jardin", icon: IconPlant2 },
  { key: "paw", label: "Mascotas", words: "mascotas perro gato", icon: IconPaw },
  { key: "gym", label: "Deporte", words: "deporte gimnasio ejercicio", icon: IconBarbell },
  { key: "heart", label: "Salud", words: "salud corazon favorito", icon: IconHeart },
  { key: "brush", label: "Dibujo", words: "dibujo arte diseno pintar", icon: IconBrush },
  { key: "chart", label: "Gráfica", words: "grafica estadisticas monitor", icon: IconChartLine },
  { key: "bars", label: "Barras", words: "barras estadisticas", icon: IconChartBar },
  { key: "shield", label: "Seguridad", words: "seguridad escudo proteccion", icon: IconShield },
  { key: "lock", label: "Contraseñas", words: "contrasenas candado claves", icon: IconLock },
  { key: "server", label: "Servidor", words: "servidor maquina", icon: IconServer },
  { key: "code", label: "Código", words: "codigo programar desarrollo", icon: IconCode },
  { key: "terminal", label: "Terminal", words: "terminal consola", icon: IconTerminal2 },
  { key: "brain", label: "IA", words: "ia inteligencia artificial cerebro", icon: IconBrain },
];

/** Iconos que pone el catálogo de apps conocidas (además de los símbolos de arriba). */
const LEGACY: Record<string, Icon> = {
  search: IconSearch,
  docker: IconBrandDocker,
  database: IconDatabase,
  layout: IconLayoutDashboard,
  automation: IconRobot,
  cpu: IconCpu,
  refresh: IconRefresh,
  network: IconNetwork,
};

const ICONS: Record<string, Icon> = { ...LEGACY, ...Object.fromEntries(SYMBOLS.map((s) => [s.key, s.icon])) };

/** Colores para el fondo de un símbolo. */
export const ICON_COLORS: { hex: string; label: string }[] = [
  { hex: "#1f6fe0", label: "Azul" },
  { hex: "#7a4fd6", label: "Morado" },
  { hex: "#d23c77", label: "Rosa" },
  { hex: "#d1263b", label: "Rojo" },
  { hex: "#c96a1e", label: "Naranja" },
  { hex: "#a87d00", label: "Mostaza" },
  { hex: "#2e8f55", label: "Verde" },
  { hex: "#1b8c97", label: "Turquesa" },
  { hex: "#4b5563", label: "Gris" },
];

/** Fondo detrás de una imagen subida. */
export const ICON_BGS = [
  { key: "white", label: "Blanco", css: "#ffffff" },
  { key: "dark", label: "Oscuro", css: "#2c2c30" },
  { key: "none", label: "Sin fondo", css: "transparent" },
] as const;

/** Orden de categorías en la pantalla de inicio; la categoría por defecto va la última. */
const CATEGORY_ORDER = [
  "Multimedia",
  "Lectura",
  "Descargas",
  "Nube y archivos",
  "Estudios",
  "Domótica",
  "Administración",
  "Monitorización",
  "Red y seguridad",
  "Desarrollo",
  "IA",
];

export const categoryOrder = () => [...CATEGORY_ORDER, defaults().category];

const HUES = [210, 265, 330, 25, 45, 150, 180, 290, 0, 120];

export function hueFor(text: string): number {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

type IconApp = Pick<AppEntry, "name" | "iconData" | "iconKey" | "category"> &
  Partial<Pick<AppEntry, "iconMode" | "iconColor" | "iconBg">>;

export function AppIcon({
  app,
  size = 36,
  solid = false,
}: {
  app: IconApp;
  size?: number;
  /** Icono de lanzador: fondo de color lleno y letra blanca, esquinas tipo iOS. */
  solid?: boolean;
}) {
  // Una imagen que no carga (rota o en un formato raro) cae a la inicial en vez de dejar un hueco.
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [app.iconData]);

  // Cada app tiene su propio color (derivado del nombre) para distinguirlas entre sí.
  const hue = hueFor(app.name);
  const mode = app.iconMode ?? null;
  const data = !broken && mode !== "symbol" ? app.iconData : null;
  const key = mode === "image" ? null : app.iconKey;
  const I = key ? ICONS[key] : undefined;
  const letter = app.name.slice(0, 1).toUpperCase();
  const img = data ? <img src={data} alt="" draggable={false} onError={() => setBroken(true)} /> : null;

  if (solid) {
    const box = {
      width: size,
      height: size,
      borderRadius: size * 0.25,
      boxShadow: "0 1px 2px #0000001f, inset 0 0 0 1px #0000000d",
    };
    if (img) {
      const bg = ICON_BGS.find((b) => b.key === app.iconBg)?.css ?? "#ffffff";
      // Una imagen subida a mano ocupa todo el icono; el favicon de una web va con margen.
      const fill = mode === "image" ? 0.86 : 0.66;
      return (
        <div className="flex shrink-0 items-center justify-center overflow-hidden" style={{ ...box, background: bg }}>
          <img src={data!} alt="" style={{ width: size * fill, height: size * fill, objectFit: "contain" }} draggable={false} onError={() => setBroken(true)} />
        </div>
      );
    }
    const color = mode === "symbol" && app.iconColor ? app.iconColor : `hsl(${hue} 62% 47%)`;
    return (
      <div className="flex shrink-0 items-center justify-center font-bold text-white" style={{ ...box, background: color }}>
        {I ? <I size={size * 0.5} stroke={1.9} /> : <span style={{ fontSize: size * 0.42 }}>{letter}</span>}
      </div>
    );
  }
  const radius = size >= 40 ? "rounded-xl" : "rounded-lg";
  if (img) {
    return (
      <div className={`flex shrink-0 items-center justify-center bg-white/90 ${radius}`} style={{ width: size, height: size }}>
        <img src={data!} alt="" className="rounded" style={{ width: size * 0.7, height: size * 0.7, objectFit: "contain" }} draggable={false} onError={() => setBroken(true)} />
      </div>
    );
  }
  const style =
    mode === "symbol" && app.iconColor
      ? { width: size, height: size, background: app.iconColor, color: "#fff" }
      : {
          width: size,
          height: size,
          background: `light-dark(hsl(${hue} 76% 90%), hsl(${hue} 37% 26%))`,
          color: `light-dark(hsl(${hue} 68% 34%), hsl(${hue} 78% 78%))`,
        };
  return (
    <div className={`flex shrink-0 items-center justify-center font-medium ${radius}`} style={style}>
      {I ? <I size={size * 0.52} stroke={1.75} /> : <span style={{ fontSize: size * 0.42 }}>{letter}</span>}
    </div>
  );
}
