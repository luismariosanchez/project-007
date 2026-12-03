import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy } from "@dnd-kit/sortable";
import { IconLoader2, IconPlus, IconRadar, IconSparkles, IconTag, IconWorldWww, IconX } from "@tabler/icons-react";
import { api, errorText, type AppEntry } from "../lib/api";
import { useHub } from "../lib/store";
import { useStored } from "../lib/stored";
import { usedTags } from "../lib/tags";
import { defaults } from "../lib/defaults";
import { AppTile } from "../components/AppTile";
import { AppDialog } from "../components/AppDialog";
import { IconDialog } from "../components/IconDialog";
import { TagReview, untaggedWithSuggestion } from "../components/TagReview";
import { WidgetBoard } from "../components/WidgetBoard";
import { WidgetHost } from "../components/WidgetsMore";
import { EmptyState } from "../components/PageHeader";
import { TopBarActions } from "../components/TopBar";

/** Cierra un menú desplegable al pulsar fuera o Escape. */
function usePopover(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("mousedown", off);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", off);
      window.removeEventListener("keydown", esc);
    };
  }, [open, close]);
  return ref;
}

const POP = "absolute right-0 top-[calc(100%+6px)] z-40 flex animate-pop-in flex-col rounded-[12px] border border-line bg-elevated p-[5px] text-[13px] shadow-pop";
const POP_ITEM = "flex min-h-9 w-full items-center gap-2.5 rounded-[7px] px-2.5 text-left transition-colors hover:bg-hover";

export function Home() {
  const apps = useHub((s) => s.apps);
  const discovering = useHub((s) => s.discovering);
  const toast = useHub((s) => s.toast);
  const setView = useHub((s) => s.setView);
  const [dialog, setDialog] = useState<{ app?: AppEntry } | null>(null);
  const [iconFor, setIconFor] = useState<AppEntry | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [filter, setFilter] = useStored<string>("homelab-hub.home-filter", "");
  const [tagHintOff, setTagHintOff] = useStored<boolean>("homelab-hub.tag-hint-dismissed", false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const addRef = usePopover(addOpen, () => setAddOpen(false));

  const newApps = apps.filter((a) => a.isNew);
  const justAdded = useHub((s) => s.justAdded.length > 0);
  const tags = usedTags(apps);
  const showFilters = tags.length >= 2;
  const active = showFilters && tags.some((t) => t.tag === filter) ? filter : "";
  const visible = active ? apps.filter((a) => (a.category.trim() || defaults().category) === active) : apps;
  // Favoritas primero; el resto en el orden que haya puesto el usuario.
  const ordered = [...visible.filter((a) => a.pinned), ...visible.filter((a) => !a.pinned)];
  const toTag = untaggedWithSuggestion(apps);

  // Las apps recién puestas a mano se animan al verlas; luego dejan de contar como novedad.
  useEffect(() => {
    if (!justAdded) return;
    const t = setTimeout(() => useHub.getState().clearJustAdded(), 3000);
    return () => clearTimeout(t);
  }, [justAdded]);

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = apps.findIndex((a) => a.id === e.active.id);
    const to = apps.findIndex((a) => a.id === e.over!.id);
    const next = arrayMove(apps, from, to);
    useHub.setState({ apps: next });
    api.reorderApps(next.map((a) => a.id)).catch((err) => toast(errorText(err), "error"));
  };

  const scan = useCallback(() => {
    setAddOpen(false);
    api.runDiscovery().catch((e) => useHub.getState().toast(errorText(e), "error"));
  }, []);

  const host = useMemo(() => ({ addWeb: () => setDialog({}), scan }), []);

  return (
    <div className="mx-auto flex max-w-[1040px] flex-col gap-5 px-8 pb-10 pt-6">
      <h1 className="sr-only">Inicio</h1>
      <TopBarActions>
        <div className="relative" ref={addRef}>
          <button className="btn-primary" onClick={() => setAddOpen((v) => !v)} aria-expanded={addOpen} aria-haspopup="menu">
            {discovering ? <IconLoader2 size={14} className="animate-spin" /> : <IconPlus size={14} stroke={2.25} />}
            {discovering ? "Buscando…" : "Añadir"}
          </button>
          {addOpen && (
            <div className={`${POP} w-[250px]`} role="menu">
              <button
                role="menuitem"
                className={POP_ITEM}
                onClick={() => {
                  setAddOpen(false);
                  setDialog({});
                }}
              >
                <IconWorldWww size={16} className="text-muted" />
                Añadir una web…
              </button>
              <button role="menuitem" className={POP_ITEM} onClick={scan} disabled={discovering}>
                <IconRadar size={16} className="text-muted" />
                Buscar apps en el servidor
              </button>
            </div>
          )}
        </div>
      </TopBarActions>

      {newApps.length > 0 && (
        <div className="flex min-h-10 animate-slide-up items-center gap-2.5 rounded-[11px] bg-accent-soft py-1 pl-3.5 pr-1.5">
          <IconSparkles size={16} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="flex-1">
            Hemos encontrado{" "}
            <span className="font-semibold">{newApps.length === 1 ? "1 app nueva" : `${newApps.length} apps nuevas`}</span> en tu servidor.
          </span>
          <button className="btn border-transparent bg-transparent font-semibold text-accent hover:bg-card" onClick={() => setView("discovery")}>
            Ver
          </button>
          <button className="icon-btn" onClick={() => api.markSeen()} aria-label="Descartar aviso" title="Marcar como vistas">
            <IconX size={14} />
          </button>
        </div>
      )}

      {toTag.length > 0 && !tagHintOff && (
        <div className="flex min-h-10 items-center gap-2.5 rounded-[11px] bg-hover py-1 pl-3.5 pr-1.5">
          <IconTag size={16} className="shrink-0 text-muted" aria-hidden="true" />
          <span className="flex-1">
            {toTag.length === 1 ? "1 app no tiene etiqueta" : `${toTag.length} apps no tienen etiqueta`}. Te proponemos una para cada una.
          </span>
          <button className="btn border-transparent bg-transparent font-semibold text-accent hover:bg-card" onClick={() => setReviewing(true)}>
            Revisar
          </button>
          <button className="icon-btn" onClick={() => setTagHintOff(true)} aria-label="Descartar aviso de etiquetas">
            <IconX size={14} />
          </button>
        </div>
      )}

      {apps.length === 0 ? (
        <EmptyState
          icon={<IconRadar size={28} stroke={1.75} />}
          title="Tu hub está vacío"
          actions={
            <>
              <button className="btn-primary" onClick={scan} disabled={discovering}>
                <IconRadar size={15} className={discovering ? "animate-spin" : ""} />
                {discovering ? "Buscando…" : "Buscar ahora"}
              </button>
              <button className="btn" onClick={() => setDialog({})}>
                <IconPlus size={15} />
                Añadir app
              </button>
            </>
          }
        >
          Buscamos las apps de tu servidor para que aparezcan solas, o puedes añadir una a mano.
        </EmptyState>
      ) : (
        <section className="flex flex-col gap-2.5" aria-label="Tus apps">
          {showFilters && (
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filtrar por etiqueta">
              {[{ tag: "", count: apps.length }, ...tags].map((t) => {
                const on = t.tag === active;
                return (
                  <button
                    key={t.tag || "__all"}
                    role="tab"
                    aria-selected={on}
                    onClick={() => setFilter(t.tag)}
                    className={`inline-flex h-[30px] items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors ${
                      on ? "bg-fg text-bg" : "bg-hover text-muted hover:text-fg"
                    }`}
                  >
                    {t.tag || "Todas"}
                    <span className="text-[11px] opacity-70">{t.count}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="rounded-[18px] bg-hover p-2">
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={ordered.map((a) => a.id)} strategy={rectSortingStrategy}>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-1">
                  {ordered.map((a) => (
                    <AppTile key={a.id} app={a} onEdit={(app) => setDialog({ app })} onIcon={setIconFor} />
                  ))}
                  <button
                    className="flex flex-col items-center gap-1.5 rounded-[14px] px-1 pb-1.5 pt-2 text-[12px] font-medium text-muted transition-colors hover:bg-line/60 hover:text-fg"
                    onClick={() => setDialog({})}
                  >
                    <span className="flex size-[52px] items-center justify-center rounded-[13px] border-[1.5px] border-dashed border-line-strong">
                      <IconPlus size={20} stroke={2} />
                    </span>
                    Añadir
                  </button>
                </div>
              </SortableContext>
            </DndContext>
          </div>
        </section>
      )}

      <WidgetHost.Provider value={host}>
        <WidgetBoard />
      </WidgetHost.Provider>

      {dialog && <AppDialog app={dialog.app} onClose={() => setDialog(null)} />}
      {iconFor && <IconDialog app={iconFor} onClose={() => setIconFor(null)} />}
      {reviewing && <TagReview onClose={() => setReviewing(false)} />}
    </div>
  );
}
