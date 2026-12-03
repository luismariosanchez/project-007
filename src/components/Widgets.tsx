import { useEffect, useState, type ReactNode } from "react";
import {
  IconAlertTriangle,
  IconCheck,
  IconCloud,
  IconCloudFog,
  IconCloudRain,
  IconCloudStorm,
  IconLoader2,
  IconPlus,
  IconRefresh,
  IconSnowflake,
  IconSun,
  IconX,
} from "@tabler/icons-react";
import { api, errorText, normalizeUrl } from "../lib/api";
import { ago } from "../lib/format";
import { AppIcon, hueFor } from "../lib/icons";
import { readRecentEntries, type RecentEntry } from "../lib/recent";
import { useHub } from "../lib/store";
import { useStored } from "../lib/stored";

/* ---------- Marco común ---------- */

/** Tamaño de un widget en la cuadrícula del inicio: pequeño (1 columna), mediano (2) o grande (2×2). */
export type WidgetSize = "s" | "m" | "l";

export interface WidgetProps {
  size: WidgetSize;
}

/** Marco de todos los widgets: ocupa su casilla entera y, si el contenido no cabe, se desplaza por dentro. */
export function Card({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col gap-2.5 overflow-hidden rounded-[18px] bg-hover p-4" aria-label={title}>
      {title && (
        <header className="flex min-h-6 shrink-0 items-center gap-2">
          <h3 className="m-0 truncate text-[14px] font-semibold">{title}</h3>
          {right && <div className="ml-auto flex shrink-0 items-center gap-1.5 text-[12px] text-muted">{right}</div>}
        </header>
      )}
      <div className="-m-1 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-1">{children}</div>
    </section>
  );
}

export const mini = "btn ml-auto h-7 border-transparent bg-line/70 px-2.5 text-[12px] hover:bg-line";
export const cardIconBtn = "icon-btn size-7 hover:bg-line/60";

/* ---------- W10 · Todo en orden ---------- */

export function StatusWidget({ size }: WidgetProps) {
  const apps = useHub((s) => s.apps);
  const status = useHub((s) => s.status);
  const openApp = useHub((s) => s.openApp);
  const toast = useHub((s) => s.toast);
  const [busy, setBusy] = useState<string>("");

  const checked = apps.filter((a) => status[String(a.id)]);
  const down = checked.filter((a) => !status[String(a.id)].online);
  const last = Math.max(0, ...checked.map((a) => status[String(a.id)].checkedAt));

  const recheck = async () => {
    setBusy("check");
    try {
      await api.refreshStatus();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy("");
    }
  };

  const restart = async (container: string, name: string) => {
    setBusy(container);
    try {
      await api.dockerAction(container, "restart");
      toast(`${name} se está reiniciando`);
      setTimeout(() => api.refreshStatus().catch(() => {}), 8000);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy("");
    }
  };

  let icon: ReactNode;
  let title: string;
  let text: string;
  if (apps.length === 0) {
    icon = <IconCheck size={22} stroke={2.2} />;
    title = "Aún no hay apps";
    text = "Cuando añadas una, aquí verás si funciona.";
  } else if (checked.length === 0) {
    icon = <IconLoader2 size={22} className="animate-spin" />;
    title = "Comprobando…";
    text = "Estamos mirando si tus apps responden.";
  } else if (down.length === 0) {
    icon = <IconCheck size={22} stroke={2.2} />;
    title = "Todo funciona";
    text = `${apps.length === 1 ? "Tu app responde" : `Tus ${apps.length} apps responden`}. Revisado ${ago(last)}.`;
  } else {
    icon = <IconAlertTriangle size={22} stroke={2} />;
    title = down.length === checked.length ? "Ninguna app responde" : down.length === 1 ? "Una app no responde" : `${down.length} apps no responden`;
    text = down.length === checked.length ? "Puede que el servidor esté apagado o sin conexión." : `El resto funciona. Revisado ${ago(last)}.`;
  }
  const ok = apps.length > 0 && checked.length > 0 && down.length === 0;
  // En pequeño no caben filas: se nombran las que fallan. En mediano, una fila; en grande, varias.
  const rows = size === "l" ? 6 : size === "m" ? 1 : 0;
  if (size === "s" && down.length > 0 && down.length < checked.length) text = down.map((a) => a.name).join(", ");
  // En grande también se ven las que funcionan, debajo de las que fallan.
  const listed = size === "l" ? [...down, ...checked.filter((a) => status[String(a.id)].online)] : down;
  const more = listed.length - rows;

  return (
    <Card>
      <div className="flex items-center gap-3">
        <span
          className={`flex shrink-0 items-center justify-center rounded-full ${size === "s" ? "size-9" : "size-10"} ${
            down.length ? "bg-warn/15 text-warn" : ok ? "bg-ok/15 text-ok" : "bg-line text-muted"
          }`}
          aria-hidden="true"
        >
          {icon}
        </span>
        <span className={`min-w-0 font-bold leading-tight tracking-[-0.02em] ${size === "s" ? "text-[16px]" : "text-[19px]"}`}>{title}</span>
        {apps.length > 0 && (
          <button className={`${cardIconBtn} ml-auto`} onClick={recheck} disabled={!!busy} aria-label="Comprobar ahora" title="Comprobar ahora">
            <IconRefresh size={15} className={busy === "check" ? "animate-spin" : ""} />
          </button>
        )}
      </div>
      <p className={`m-0 text-muted ${size === "s" ? "line-clamp-2 text-[12.5px]" : ""}`}>{text}</p>
      {listed.slice(0, rows).map((a) => (
        <div key={a.id} className="flex min-h-7 items-center gap-2.5">
          <span className={`dot ${status[String(a.id)].online ? "bg-ok" : "bg-bad"}`} aria-hidden="true" />
          <span className="min-w-0 truncate font-medium">{a.name}</span>
          {status[String(a.id)].online ? (
            <span className="ml-auto text-[12px] text-muted">Funciona</span>
          ) : a.container ? (
            <button className={mini} onClick={() => restart(a.container!, a.name)} disabled={!!busy}>
              {busy === a.container ? <IconLoader2 size={13} className="animate-spin" /> : null}
              Reiniciar
            </button>
          ) : (
            <button className={mini} onClick={() => openApp(a)}>
              Abrir
            </button>
          )}
        </div>
      ))}
      {rows > 0 && more > 0 && <span className="text-[12px] text-muted">y {more === 1 ? "1 más" : `${more} más`}</span>}
    </Card>
  );
}

/* ---------- W3 · Seguir donde lo dejaste ---------- */

export function RecentWidget({ size }: WidgetProps) {
  const apps = useHub((s) => s.apps);
  const openApp = useHub((s) => s.openApp);
  const [entries, setEntries] = useState<RecentEntry[]>(readRecentEntries);
  const [, tick] = useState(0);

  useEffect(() => {
    const reload = () => setEntries(readRecentEntries());
    const t = setInterval(() => tick((n) => n + 1), 60_000);
    window.addEventListener("hub-recent", reload);
    window.addEventListener("storage", reload);
    window.addEventListener("focus", reload);
    return () => {
      clearInterval(t);
      window.removeEventListener("hub-recent", reload);
      window.removeEventListener("storage", reload);
      window.removeEventListener("focus", reload);
    };
  }, []);

  const list = entries
    .map((e) => ({ e, app: apps.find((a) => a.id === e.id) }))
    .filter((x) => x.app)
    .slice(0, size === "l" ? 7 : size === "m" ? 4 : 2);

  return (
    <Card title="Seguir donde lo dejaste">
      {list.length === 0 ? (
        <p className="m-0 text-muted">Aquí saldrán las últimas apps que abras.</p>
      ) : size === "m" ? (
        // Mediano: en fila, como iconos grandes.
        <div className="grid flex-1 grid-cols-4 gap-1">
          {list.map(({ e, app }) => (
            <button
              key={app!.id}
              className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-[12px] px-1 py-1.5 transition-colors hover:bg-line/60"
              onClick={() => openApp(app!)}
            >
              <AppIcon app={app!} size={40} solid />
              <span className="max-w-full truncate text-[12.5px] font-medium">{app!.name}</span>
              {e.at > 0 && <span className="text-[11px] text-muted">{ago(e.at)}</span>}
            </button>
          ))}
        </div>
      ) : (
        list.map(({ e, app }) => (
          <button
            key={app!.id}
            className="-mx-1 flex items-center gap-2.5 rounded-[10px] px-1 py-0.5 text-left transition-colors hover:bg-line/60"
            onClick={() => openApp(app!)}
          >
            <AppIcon app={app!} size={size === "s" ? 30 : 34} solid />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{app!.name}</span>
              {e.at > 0 && <span className="text-[12px] text-muted">{ago(e.at)}</span>}
            </span>
            {size === "l" && <span className={`${mini} pointer-events-none`}>Abrir</span>}
          </button>
        ))
      )}
    </Card>
  );
}

/* ---------- W16 · Hoy (reloj y tiempo) ---------- */

interface City {
  name: string;
  lat: number;
  lon: number;
}

interface Weather {
  temp: number;
  code: number;
  at: number;
}

/** Códigos del tiempo de Open-Meteo (WMO) en palabras normales. */
function describe(code: number): { text: string; icon: ReactNode } {
  const s = { size: 30, stroke: 1.8 };
  if (code === 0) return { text: "Despejado", icon: <IconSun {...s} className="text-warn" /> };
  if (code <= 3) return { text: code === 1 ? "Casi despejado" : "Nublado", icon: <IconCloud {...s} className="text-muted" /> };
  if (code <= 48) return { text: "Niebla", icon: <IconCloudFog {...s} className="text-muted" /> };
  if (code <= 67 || (code >= 80 && code <= 82)) return { text: "Lluvia", icon: <IconCloudRain {...s} className="text-accent" /> };
  if (code <= 77 || code === 85 || code === 86) return { text: "Nieve", icon: <IconSnowflake {...s} className="text-accent" /> };
  return { text: "Tormenta", icon: <IconCloudStorm {...s} className="text-warn" /> };
}

const WEATHER_TTL = 30 * 60;

export function TodayWidget({ size }: WidgetProps) {
  const [now, setNow] = useState(() => new Date());
  const [city, setCity] = useStored<City | null>("homelab-hub.weather-city", null);
  const [weather, setWeather] = useStored<Weather | null>("homelab-hub.weather", null);
  const [asking, setAsking] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  // El tiempo se pide como mucho cada media hora; sin internet se queda el último que hubo.
  useEffect(() => {
    if (!city) return;
    const load = async () => {
      if (weather && Date.now() / 1000 - weather.at < WEATHER_TTL) return;
      try {
        const r = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&current=temperature_2m,weather_code&timezone=auto`,
        );
        const j = await r.json();
        setWeather({ temp: j.current.temperature_2m, code: j.current.weather_code, at: Math.floor(Date.now() / 1000) });
      } catch {
        // Sin conexión: no se enseña nada nuevo.
      }
    };
    load();
    const t = setInterval(load, 5 * 60_000);
    return () => clearInterval(t);
  }, [city, weather, setWeather]);

  const findCity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&format=json&name=${encodeURIComponent(query.trim())}`);
      const j = await r.json();
      const hit = j.results?.[0];
      if (!hit) {
        setError("No encontramos esa ciudad.");
        return;
      }
      setWeather(null);
      setCity({ name: hit.name, lat: hit.latitude, lon: hit.longitude });
      setAsking(false);
      setQuery("");
    } catch {
      setError("Sin conexión a internet.");
    } finally {
      setBusy(false);
    }
  };

  const date = now.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
  const time = now.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const w = weather ? describe(weather.code) : null;
  const wide = size !== "s";

  const clock = (
    <div className="flex flex-col">
      <span className="truncate text-[12.5px] text-muted first-letter:uppercase">{date}</span>
      <span className={`font-bold leading-[1.1] tracking-[-0.03em] tabular-nums ${wide ? "text-[52px]" : "text-[36px]"}`}>{time}</span>
    </div>
  );

  const weatherBox =
    city && !asking ? (
      <div className={`flex items-center gap-3 ${wide ? "" : "mt-auto"}`}>
        {w ? w.icon : <IconCloud size={30} stroke={1.8} className="text-faint" />}
        <div className="flex min-w-0 flex-col">
          <span className={`font-semibold ${wide ? "text-[26px] leading-tight" : "text-[18px]"}`}>{weather ? `${Math.round(weather.temp)}°` : "—"}</span>
          <span className="truncate text-[12px] text-muted">
            {w ? w.text : "Sin datos del tiempo"} · {city.name}
          </span>
        </div>
        <button className="ml-auto shrink-0 text-[12px] text-muted hover:text-fg" onClick={() => setAsking(true)}>
          Cambiar
        </button>
      </div>
    ) : (
      <form className={`flex flex-col gap-1.5 ${wide ? "" : "mt-auto"}`} onSubmit={findCity}>
        <span className="text-[12.5px] text-muted">{wide ? "Escribe tu ciudad para ver el tiempo" : "Tu ciudad, para el tiempo"}</span>
        <div className="flex gap-2">
          <input className="field" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ciudad" aria-label="Ciudad" autoFocus={asking} />
          <button className="btn" disabled={busy || !query.trim()}>
            {busy ? <IconLoader2 size={14} className="animate-spin" /> : "Usar"}
          </button>
        </div>
        {error && <span className="text-[12px] text-bad">{error}</span>}
      </form>
    );

  return (
    <Card>
      {wide ? (
        <div className="grid flex-1 grid-cols-2 items-center gap-4">
          {clock}
          {weatherBox}
        </div>
      ) : (
        <>
          {clock}
          {weatherBox}
        </>
      )}
    </Card>
  );
}

/* ---------- W15 · Pendientes ---------- */

interface Todo {
  id: number;
  text: string;
  done: boolean;
}

export function TodoWidget({ size }: WidgetProps) {
  const [todos, setTodos] = useStored<Todo[]>("homelab-hub.todos", []);
  const [text, setText] = useState("");
  const done = todos.filter((t) => t.done).length;

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setTodos((prev) => [...prev, { id: Date.now(), text: t, done: false }]);
    setText("");
  };

  return (
    <Card
      title="Pendientes"
      right={
        todos.length > 0 && (
          <>
            <span>
              {done} de {todos.length}
            </span>
            {done > 0 && size !== "s" && (
              <button className="text-accent hover:underline" onClick={() => setTodos((prev) => prev.filter((t) => !t.done))}>
                Borrar hechas
              </button>
            )}
          </>
        )
      }
    >
      {todos.length === 0 && size !== "s" && <p className="m-0 text-muted">Apunta lo que tengas que hacer y márcalo cuando esté hecho.</p>}
      <ul className="m-0 flex min-h-0 flex-1 list-none flex-col gap-0.5 overflow-y-auto p-0">
        {todos.map((t) => (
          <li key={t.id} className="group flex items-center gap-2.5 rounded-lg py-1">
            <button
              role="checkbox"
              aria-checked={t.done}
              aria-label={t.text}
              onClick={() => setTodos((prev) => prev.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))}
              className={`flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.6px] transition-colors ${
                t.done ? "border-ok bg-ok text-[#0e0e10]" : "border-line-strong hover:border-faint"
              }`}
            >
              {t.done && <IconCheck size={11} stroke={3.2} />}
            </button>
            <span className={`min-w-0 flex-1 break-words ${t.done ? "text-muted line-through" : ""}`}>{t.text}</span>
            <button
              className="icon-btn size-6 opacity-0 focus:opacity-100 group-hover:opacity-100"
              onClick={() => setTodos((prev) => prev.filter((x) => x.id !== t.id))}
              aria-label={`Borrar «${t.text}»`}
            >
              <IconX size={13} />
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="shrink-0">
        <input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Añadir algo pendiente…" aria-label="Nuevo pendiente" />
      </form>
    </Card>
  );
}

/* ---------- W14 · Webs favoritas ---------- */

interface Link {
  id: number;
  name: string;
  url: string;
}

/** Cuadrado de color con la inicial: igual en todas las webs y no depende de que la web tenga icono. */
function LinkIcon({ link }: { link: Link }) {
  const hue = hueFor(link.name);
  return (
    <span className="flex size-[34px] items-center justify-center rounded-[9px] text-[14px] font-bold text-white" style={{ background: `hsl(${hue} 62% 47%)` }} aria-hidden="true">
      {link.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function LinksWidget({ size }: WidgetProps) {
  const [links, setLinks] = useStored<Link[]>("homelab-hub.links", []);
  const openUrl = useHub((s) => s.openUrl);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const u = normalizeUrl(url);
    if (!u) return setError("Escribe una dirección válida, p. ej. gmail.com");
    let label = name.trim();
    if (!label) {
      const host = new URL(u).hostname.replace(/^www\./, "");
      label = host.charAt(0).toUpperCase() + host.slice(1).split(".")[0];
    }
    setLinks((prev) => [...prev, { id: Date.now(), name: label, url: u }]);
    setName("");
    setUrl("");
    setError("");
    setAdding(false);
  };

  return (
    <Card
      title="Webs favoritas"
      right={
        !adding && (
          <button className="inline-flex items-center gap-1 text-accent hover:underline" onClick={() => setAdding(true)}>
            <IconPlus size={13} stroke={2.2} />
            Añadir
          </button>
        )
      }
    >
      {links.length === 0 && !adding && (
        <p className="m-0 text-muted">{size === "s" ? "Tus webs de siempre, a un clic." : "Tus webs de siempre (correo, banco, la uni…) a un clic. Se abren en su propia ventana."}</p>
      )}
      {links.length > 0 && !(adding && size === "s") && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1">
          {links.map((l) => (
            <div key={l.id} className="group relative">
              <button
                className="flex w-full flex-col items-center gap-1.5 rounded-[10px] px-1 py-1.5 text-[12px] transition-colors hover:bg-line/60"
                onClick={() => openUrl(l.url, l.name)}
                title={l.url}
              >
                <LinkIcon link={l} />
                <span className="max-w-full truncate">{l.name}</span>
              </button>
              <button
                className="absolute -right-0.5 -top-0.5 flex size-5 items-center justify-center rounded-full bg-elevated text-muted opacity-0 shadow-pop hover:text-fg focus:opacity-100 group-hover:opacity-100"
                onClick={() => setLinks((prev) => prev.filter((x) => x.id !== l.id))}
                aria-label={`Quitar ${l.name}`}
              >
                <IconX size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
      {!adding && links.length > 0 && (size === "l" || (size === "m" && links.length <= 6)) && (
        <span className="mt-auto truncate text-[12px] text-muted">
          {size === "l" ? "Webs de internet que no están en tu servidor. Se abren en su ventana, como las apps." : "Webs de internet: se abren en su ventana, como las apps."}
        </span>
      )}
      {adding && (
        <form onSubmit={add} className="flex flex-col gap-2">
          <input className="field" autoFocus value={url} onChange={(e) => (setUrl(e.target.value), setError(""))} placeholder="Dirección: gmail.com" aria-label="Dirección de la web" />
          {size !== "s" && <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre (opcional)" aria-label="Nombre de la web" />}
          {error && <span className="text-[12px] text-bad">{error}</span>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn h-7" onClick={() => (setAdding(false), setError(""))}>
              Cancelar
            </button>
            <button className="btn-primary h-7">Añadir</button>
          </div>
        </form>
      )}
    </Card>
  );
}
