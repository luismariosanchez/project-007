import { useEffect, useState } from "react";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy } from "@dnd-kit/sortable";
import { IconLoader2, IconPlus, IconRadar, IconSearch, IconSparkles, IconX } from "@tabler/icons-react";
import { api, errorText, type AppEntry } from "../lib/api";
import { useHub } from "../lib/store";
import { AppTile } from "../components/AppTile";
import { AppDialog } from "../components/AppDialog";
import { EmptyState } from "../components/PageHeader";
import { TopBarActions } from "../components/TopBar";

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-x-2 gap-y-3";

export function Home() {
  const apps = useHub((s) => s.apps);
  const discovering = useHub((s) => s.discovering);
  const toast = useHub((s) => s.toast);
  const setView = useHub((s) => s.setView);
  const [dialog, setDialog] = useState<{ app?: AppEntry } | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const favorites = apps.filter((a) => a.pinned);
  const rest = apps.filter((a) => !a.pinned);
  const newApps = apps.filter((a) => a.isNew);
  const justAdded = useHub((s) => s.justAdded.length > 0);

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

  const scan = () => api.runDiscovery().catch((e) => toast(errorText(e), "error"));
  const edit = (app: AppEntry) => setDialog({ app });

  const grid = (items: AppEntry[]) => (
    <SortableContext items={items.map((a) => a.id)} strategy={rectSortingStrategy}>
      <div className={GRID}>
        {items.map((a) => (
          <AppTile key={a.id} app={a} onEdit={edit} />
        ))}
      </div>
    </SortableContext>
  );

  return (
    <div className="mx-auto flex max-w-[1040px] flex-col gap-7 px-8 py-6">
      <h1 className="sr-only">Apps</h1>
      <TopBarActions>
        <button className="btn" onClick={scan} disabled={discovering}>
          {discovering ? <IconLoader2 size={14} className="animate-spin" /> : <IconSearch size={14} />}
          {discovering ? "Buscando…" : "Buscar servicios"}
        </button>
        <button className="btn-primary" onClick={() => setDialog({})}>
          <IconPlus size={14} stroke={2.25} />
          Añadir
        </button>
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
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          {favorites.length > 0 && (
            <section>
              <h2 className="section-title mb-3 ml-1">Favoritas</h2>
              <div className="rounded-[18px] bg-hover/70 p-2">{grid(favorites)}</div>
            </section>
          )}
          {rest.length > 0 && (
            <section>
              <h2 className="section-title mb-3 ml-1">{favorites.length > 0 ? "Todas las apps" : "Apps"}</h2>
              {grid(rest)}
            </section>
          )}
        </DndContext>
      )}

      {dialog && <AppDialog app={dialog.app} onClose={() => setDialog(null)} />}
    </div>
  );
}
