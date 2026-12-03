import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  IconActivity,
  IconBell,
  IconBolt,
  IconBrandDocker,
  IconCalendarEvent,
  IconCheck,
  IconChevronDown,
  IconCircleCheck,
  IconDatabase,
  IconGripVertical,
  IconHistory,
  IconLayoutGrid,
  IconLink,
  IconListCheck,
  IconNote,
  IconPencil,
  IconPlus,
  IconPower,
  IconQrcode,
  IconUpload,
  IconServer,
  IconX,
} from "@tabler/icons-react";
import { useHub } from "../lib/store";
import { useStored } from "../lib/stored";
import { Modal } from "./Modal";
import { LinksWidget, RecentWidget, StatusWidget, TodayWidget, TodoWidget, type WidgetProps, type WidgetSize } from "./Widgets";
import { ActionsWidget, ContainersWidget, NotesWidget, QrWidget } from "./WidgetsMore";
import { NewsWidget, ServerActionsWidget, ServerWidget, StorageWidget, UptimeWidget } from "./WidgetsServer";
import { SendWidget } from "./WidgetsFiles";

/* ---------- Registro ---------- */

interface WidgetDef {
  id: string;
  label: string;
  hint: string;
  /** «all»: para cualquiera; «server»: para quien quiere mirar el servidor. */
  group: "all" | "server";
  icon: ReactNode;
  color: string;
  /** Tamaños en los que el widget se ve bien; el primero de `size` es el que toma al añadirlo. */
  sizes: WidgetSize[];
  size: WidgetSize;
  Component: ComponentType<WidgetProps>;
}

const I = { size: 19, stroke: 1.9 };

export const WIDGETS: WidgetDef[] = [
  { id: "status", label: "Todo en orden", hint: "Si tus apps funcionan y reiniciar la que falle", group: "all", icon: <IconCircleCheck {...I} />, color: "#2E8F55", sizes: ["s", "m", "l"], size: "m", Component: StatusWidget },
  { id: "today", label: "Hoy", hint: "Fecha, hora y el tiempo de tu ciudad", group: "all", icon: <IconCalendarEvent {...I} />, color: "#E07B1F", sizes: ["s", "m"], size: "s", Component: TodayWidget },
  { id: "recent", label: "Seguir donde lo dejaste", hint: "Las últimas apps que abriste", group: "all", icon: <IconHistory {...I} />, color: "#1F6FE0", sizes: ["s", "m", "l"], size: "s", Component: RecentWidget },
  { id: "todo", label: "Pendientes", hint: "Una lista de cosas por hacer", group: "all", icon: <IconListCheck {...I} />, color: "#7A4FD6", sizes: ["s", "m", "l"], size: "m", Component: TodoWidget },
  { id: "links", label: "Webs favoritas", hint: "Webs de internet a un clic", group: "all", icon: <IconLink {...I} />, color: "#D23C77", sizes: ["s", "m", "l"], size: "m", Component: LinksWidget },
  { id: "notes", label: "Notas", hint: "Un papel para apuntar lo que sea", group: "all", icon: <IconNote {...I} />, color: "#C99A06", sizes: ["s", "m", "l"], size: "s", Component: NotesWidget },
  { id: "actions", label: "Acciones rápidas", hint: "Añadir una web, buscar apps, comprobarlas…", group: "all", icon: <IconBolt {...I} />, color: "#0F8A8A", sizes: ["s", "m", "l"], size: "s", Component: ActionsWidget },
  { id: "qr", label: "Abrir en el móvil", hint: "Un código QR para abrir una app en el navegador del móvil", group: "all", icon: <IconQrcode {...I} />, color: "#3F4A5A", sizes: ["s", "m", "l"], size: "s", Component: QrWidget },
  { id: "send", label: "Enviar al servidor", hint: "Suelta fotos, vídeos o documentos y se guardan en tu servidor", group: "all", icon: <IconUpload {...I} />, color: "#1F6FE0", sizes: ["s", "m", "l"], size: "m", Component: SendWidget },
  { id: "news", label: "Novedades", hint: "Apps nuevas, actualizaciones y lo que falle, con su botón para arreglarlo", group: "server", icon: <IconBell {...I} />, color: "#1F6FE0", sizes: ["s", "m", "l"], size: "m", Component: NewsWidget },
  { id: "server", label: "Mi servidor", hint: "Procesador, memoria, disco y temperatura", group: "server", icon: <IconServer {...I} />, color: "#4B5563", sizes: ["s", "m", "l"], size: "m", Component: ServerWidget },
  { id: "uptime", label: "Últimas 24 horas", hint: "Si cada app ha fallado alguna hora del último día", group: "server", icon: <IconActivity {...I} />, color: "#2E8F55", sizes: ["s", "m", "l"], size: "m", Component: UptimeWidget },
  { id: "storage", label: "Espacio", hint: "Lo lleno que está cada disco del servidor", group: "server", icon: <IconDatabase {...I} />, color: "#C96A1E", sizes: ["s", "m", "l"], size: "m", Component: StorageWidget },
  { id: "containers", label: "Contenedores", hint: "Cuántos están encendidos y encender los apagados", group: "server", icon: <IconBrandDocker {...I} />, color: "#1D8FD8", sizes: ["m", "l"], size: "m", Component: ContainersWidget },
  { id: "serverActions", label: "Acciones del servidor", hint: "Buscar apps, abrir la terminal, reiniciar el servidor…", group: "server", icon: <IconPower {...I} />, color: "#B4383A", sizes: ["s", "m", "l"], size: "m", Component: ServerActionsWidget },
];

const BY_ID = new Map(WIDGETS.map((w) => [w.id, w]));

const SIZE_LABEL: Record<WidgetSize, string> = { s: "Pequeño", m: "Mediano", l: "Grande" };
/** Columnas y filas que ocupa cada tamaño. */
const SPAN: Record<WidgetSize, [number, number]> = { s: [1, 1], m: [2, 1], l: [2, 2] };
const ROW_HEIGHT = 172;
const GAP = 16;

/* ---------- Disposición guardada ---------- */

export interface Placed {
  id: string;
  size: WidgetSize;
}

const LAYOUT_KEY = "homelab-hub.home-layout";
const DEFAULT_LAYOUT: Placed[] = ["status", "today", "recent", "send", "todo", "links"].map((id) => ({ id, size: BY_ID.get(id)!.size }));

/** La primera vez se respeta lo que se eligió con el selector antiguo (solo encendido/apagado). */
function initialLayout(): Placed[] {
  try {
    const old = JSON.parse(localStorage.getItem("homelab-hub.widgets") ?? "null");
    if (Array.isArray(old)) return old.filter((id) => BY_ID.has(id)).map((id) => ({ id, size: BY_ID.get(id)!.size }));
  } catch {
    // Valor roto: se usan los de siempre.
  }
  return DEFAULT_LAYOUT;
}

/** Limpia lo guardado: widgets que ya no existen, repetidos o con un tamaño que no admiten. */
function clean(raw: unknown): Placed[] {
  if (!Array.isArray(raw)) return DEFAULT_LAYOUT;
  const seen = new Set<string>();
  return raw.flatMap((it) => {
    const def = it && typeof it.id === "string" ? BY_ID.get(it.id) : undefined;
    if (!def || seen.has(def.id)) return [];
    seen.add(def.id);
    return [{ id: def.id, size: def.sizes.includes(it.size) ? (it.size as WidgetSize) : def.size }];
  });
}

/** Cuatro columnas si hay sitio; dos si la ventana es estrecha. */
function useColumns() {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(4);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setCols(e.contentRect.width >= 700 ? 4 : 2));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, cols] as const;
}

/* ---------- Tablero ---------- */

export function WidgetBoard() {
  const toast = useHub((s) => s.toast);
  const initial = useMemo(initialLayout, []);
  const [raw, setRaw] = useStored<Placed[]>(LAYOUT_KEY, initial);
  const layout = clean(raw);
  const [editing, setEditing] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [gridRef, cols] = useColumns();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Escape sale del modo edición (si no hay un diálogo encima, que se cierra antes).
  useEffect(() => {
    if (!editing || gallery) return;
    // Si la tecla ya la usó un menú abierto (preventDefault), no se sale.
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && setEditing(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [editing, gallery]);

  const save = (next: Placed[]) => setRaw(next);

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = layout.findIndex((p) => p.id === e.active.id);
    const to = layout.findIndex((p) => p.id === e.over!.id);
    save(arrayMove(layout, from, to));
  };

  const resize = (id: string, size: WidgetSize) => save(layout.map((p) => (p.id === id ? { ...p, size } : p)));

  const remove = (id: string) => {
    const before = layout;
    save(layout.filter((p) => p.id !== id));
    toast(`Has quitado «${BY_ID.get(id)!.label}»`, "info", { actions: [{ label: "Deshacer", run: () => save(before) }] });
  };

  const toggle = (id: string) =>
    save(layout.some((p) => p.id === id) ? layout.filter((p) => p.id !== id) : [...layout, { id, size: BY_ID.get(id)!.size }]);

  return (
    <section className="mt-3 flex flex-col gap-3" aria-label="Widgets">
      <div className="flex min-h-7 items-center gap-2">
        <h2 className="m-0 ml-0.5 text-[15px] font-semibold">{editing ? "Editando el inicio" : "Resumen"}</h2>
        <div className="ml-auto flex items-center gap-2">
          <button className="btn h-7 text-[12.5px]" onClick={() => setGallery(true)}>
            <IconPlus size={14} stroke={2.2} />
            Añadir widget
          </button>
          {editing ? (
            <button className="btn-primary h-7 text-[12.5px]" onClick={() => setEditing(false)}>
              <IconCheck size={14} stroke={2.4} />
              Hecho
            </button>
          ) : (
            layout.length > 0 && (
              <button className="btn h-7 text-[12.5px]" onClick={() => setEditing(true)}>
                <IconPencil size={14} />
                Editar
              </button>
            )
          )}
        </div>
      </div>

      {editing && <p className="m-0 -mt-1 ml-0.5 text-[12.5px] text-muted">Arrastra los widgets para cambiar el orden. Arriba de cada uno eliges su tamaño o lo quitas.</p>}

      {layout.length === 0 && !editing ? (
        <button
          className="flex flex-col items-center gap-2 rounded-[18px] border-[1.5px] border-dashed border-line-strong px-4 py-8 text-center text-muted transition-colors hover:bg-hover hover:text-fg"
          onClick={() => setGallery(true)}
        >
          <IconLayoutGrid size={24} stroke={1.7} />
          <span className="font-medium text-fg">Llena este espacio con widgets</span>
          <span className="text-[12.5px]">El tiempo, tus pendientes, tus webs favoritas…</span>
        </button>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={layout.map((p) => p.id)} strategy={rectSortingStrategy}>
            <div
              ref={gridRef}
              className="grid"
              style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: ROW_HEIGHT, gridAutoFlow: "row dense", gap: GAP }}
            >
              {layout.map((p) => (
                <Slot key={p.id} item={p} editing={editing} cols={cols} onSize={(s) => resize(p.id, s)} onRemove={() => remove(p.id)} />
              ))}
              {editing && (
                <button
                  className="flex flex-col items-center justify-center gap-1.5 rounded-[18px] border-[1.5px] border-dashed border-line-strong text-[13px] font-medium text-muted transition-colors hover:bg-hover hover:text-fg"
                  onClick={() => setGallery(true)}
                >
                  <IconPlus size={20} stroke={2} />
                  Añadir widget
                </button>
              )}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {gallery && <Gallery layout={layout} onToggle={toggle} onReset={() => save(DEFAULT_LAYOUT)} onClose={() => setGallery(false)} />}
    </section>
  );
}

/* ---------- Una casilla del tablero ---------- */

function SizeGlyph({ size }: { size: WidgetSize }) {
  const [w, h] = SPAN[size];
  return (
    <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
      <rect x="0.75" y="0.75" width="14.5" height="12.5" rx="2.5" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />
      <rect x="2.5" y="2.5" width={w === 2 ? 11 : 5} height={h === 2 ? 9 : 4.5} rx="1.2" fill="currentColor" />
    </svg>
  );
}

/** Botón con el tamaño actual que abre un menú con los tamaños que admite el widget. */
function SizeMenu({ label, sizes, value, onChange }: { label: string; sizes: WidgetSize[]; value: WidgetSize; onChange: (s: WidgetSize) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", off);
    return () => window.removeEventListener("mousedown", off);
  }, [open]);

  return (
    <div
      className="relative"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          setOpen(false);
        }
      }}
    >
      <button
        className="flex h-7 items-center gap-1.5 rounded-[9px] bg-elevated px-2 text-[12px] font-medium shadow-pop transition-colors hover:bg-hover"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Tamaño de ${label}: ${SIZE_LABEL[value]}`}
      >
        <SizeGlyph size={value} />
        {SIZE_LABEL[value]}
        <IconChevronDown size={12} className="text-muted" />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-[calc(100%+4px)] z-30 flex w-[150px] animate-pop-in flex-col rounded-[10px] border border-line bg-elevated p-1 shadow-pop">
          {sizes.map((s) => (
            <button
              key={s}
              role="menuitemradio"
              aria-checked={s === value}
              className="flex h-8 items-center gap-2 rounded-[7px] px-2 text-left text-[12.5px] transition-colors hover:bg-hover"
              onClick={() => {
                onChange(s);
                setOpen(false);
              }}
            >
              <SizeGlyph size={s} />
              {SIZE_LABEL[s]}
              {s === value && <IconCheck size={13} stroke={2.4} className="ml-auto text-accent" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Slot({ item, editing, cols, onSize, onRemove }: { item: Placed; editing: boolean; cols: number; onSize: (s: WidgetSize) => void; onRemove: () => void }) {
  const def = BY_ID.get(item.id)!;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: !editing });
  const [w, h] = SPAN[item.size];
  const style: CSSProperties = {
    gridColumn: `span ${Math.min(w, cols)}`,
    gridRow: `span ${h}`,
    transform: CSS.Translate.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
  };

  return (
    <div ref={setNodeRef} style={style} className="relative min-h-0 min-w-0 focus-within:z-30">
      <div className={`h-full ${editing ? "pointer-events-none select-none opacity-55" : ""}`} inert={editing}>
        <def.Component size={item.size} />
      </div>
      {editing && (
        <div className={`absolute inset-0 rounded-[18px] ring-2 ${isDragging ? "shadow-pop ring-accent" : "ring-accent/45"}`}>
          {/* Superficie para arrastrar: todo el widget menos los controles de arriba. */}
          <div
            className="absolute inset-0 flex cursor-grab flex-col items-center justify-center gap-1 rounded-[18px] outline-none focus-visible:ring-3 focus-visible:ring-accent-soft active:cursor-grabbing"
            {...attributes}
            {...listeners}
            aria-label={`Mover ${def.label}`}
          >
            <span className="flex items-center gap-1 rounded-full bg-elevated px-3 py-1 text-[13px] font-semibold shadow-pop">
              <IconGripVertical size={14} className="text-muted" aria-hidden="true" />
              {def.label}
            </span>
          </div>
          <div className="absolute inset-x-2 top-2 flex items-center gap-1">
            {def.sizes.length > 1 && <SizeMenu label={def.label} sizes={def.sizes} value={item.size} onChange={onSize} />}
            <button
              className="ml-auto flex size-7 items-center justify-center rounded-full bg-elevated text-muted shadow-pop transition-colors hover:text-bad"
              onClick={onRemove}
              aria-label={`Quitar ${def.label}`}
              title="Quitar del inicio"
            >
              <IconX size={14} stroke={2.2} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Galería «Añadir widget» ---------- */

function Gallery({ layout, onToggle, onReset, onClose }: { layout: Placed[]; onToggle: (id: string) => void; onReset: () => void; onClose: () => void }) {
  const groups: { key: WidgetDef["group"]; title: string }[] = [
    { key: "all", title: "Para todos" },
    { key: "server", title: "Para quien quiere mirar el servidor" },
  ];
  const on = new Set(layout.map((p) => p.id));

  return (
    <Modal title="Añadir widget" onClose={onClose} width={560}>
      <div className="flex flex-col gap-4">
        <p className="m-0 text-muted">Marca los que quieras en tu inicio. Después puedes moverlos y elegir su tamaño con «Editar».</p>
        <div className="-mx-1 flex max-h-[min(60vh,520px)] flex-col gap-4 overflow-y-auto px-1">
          {groups.map((g) => (
            <div key={g.key} className="flex flex-col gap-1.5">
              <h3 className="m-0 ml-0.5 text-[12px] font-semibold text-muted">{g.title}</h3>
              {WIDGETS.filter((w) => w.group === g.key).map((w) => (
                <label key={w.id} className="flex cursor-pointer items-center gap-3 rounded-[14px] bg-hover px-3 py-2.5 transition-colors hover:bg-line/60">
                  <span className="flex size-[38px] shrink-0 items-center justify-center rounded-[10px] text-white" style={{ background: w.color }} aria-hidden="true">
                    {w.icon}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-semibold">{w.label}</span>
                    <span className="text-[12.5px] leading-snug text-muted">{w.hint}</span>
                  </span>
                  <input type="checkbox" className="switch" checked={on.has(w.id)} onChange={() => onToggle(w.id)} aria-label={`${w.label} en el inicio`} />
                </label>
              ))}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button className="text-[12.5px] text-muted hover:text-fg hover:underline" onClick={onReset}>
            Volver a los de siempre
          </button>
          <button className="btn-primary ml-auto" onClick={onClose}>
            Hecho
          </button>
        </div>
      </div>
    </Modal>
  );
}
