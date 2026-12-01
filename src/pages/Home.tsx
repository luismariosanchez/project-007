import { useMemo, useState } from "react";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { IconLoader2, IconPlus, IconRadar, IconSearch, IconSparkles, IconStar, IconX } from "@tabler/icons-react";
import { api, errorText, type AppEntry } from "../lib/api";
import { categoryOrder } from "../lib/icons";
import { useHub } from "../lib/store";
import { AppRow } from "../components/AppRow";
import { AppDialog } from "../components/AppDialog";
import { EmptyState, PageHeader } from "../components/PageHeader";

function greeting() {
  const h = new Date().getHours();
  if (h < 6) return "Buenas noches";
  if (h < 13) return "Buenos días";
  if (h < 21) return "Buenas tardes";
  return "Buenas noches";
}

export function Home() {
  const apps = useHub((s) => s.apps);
  const status = useHub((s) => s.status);
  const discovering = useHub((s) => s.discovering);
  const toast = useHub((s) => s.toast);
  const setView = useHub((s) => s.setView);
  const [filter, setFilter] = useState("");
  const [dialog, setDialog] = useState<{ app?: AppEntry } | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const q = filter.trim().toLowerCase();
  const visible = q ? apps.filter((a) => `${a.name} ${a.url} ${a.category}`.toLowerCase().includes(q)) : apps;
  const newApps = apps.filter((a) => a.isNew);
  const online = apps.filter((a) => status[String(a.id)]?.online).length;
  const down = apps.filter((a) => status[String(a.id)] && !status[String(a.id)].online).length;

  const sections = useMemo(() => {
    const out: { title: string; items: AppEntry[]; star?: boolean }[] = [];
    const pinned = visible.filter((a) => a.pinned);
    if (pinned.length) out.push({ title: "Favoritas", items: pinned, star: true });
    const cats = Array.from(new Set(visible.filter((a) => !a.pinned).map((a) => a.category)));
    cats.sort((a, b) => {
      const order = categoryOrder();
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia < 0 ? 98 : ia) - (ib < 0 ? 98 : ib) || a.localeCompare(b);
    });
    for (const c of cats) out.push({ title: c, items: visible.filter((a) => !a.pinned && a.category === c) });
    return out;
  }, [visible]);

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = apps.findIndex((a) => a.id === e.active.id);
    const to = apps.findIndex((a) => a.id === e.over!.id);
    const next = arrayMove(apps, from, to);
    useHub.setState({ apps: next });
    api.reorderApps(next.map((a) => a.id)).catch((err) => toast(errorText(err), "error"));
  };

  const scan = () => api.runDiscovery().catch((e) => toast(errorText(e), "error"));

  const subtitle =
    apps.length === 0 ? (
      "Todas las webs y apps de tu servidor en un solo sitio."
    ) : (
      <span className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
        <span>
          {apps.length} {apps.length === 1 ? "app" : "apps"}
        </span>
        <span className="h-4 w-px bg-line-strong" aria-hidden="true" />
        <span className="flex items-center gap-2">
          <span className="dot bg-ok" />
          {online} en línea
        </span>
        {down > 0 && (
          <>
            <span className="h-4 w-px bg-line-strong" aria-hidden="true" />
            <span className="flex items-center gap-2">
              <span className="dot bg-bad" />
              {down} {down === 1 ? "caída" : "caídas"}
            </span>
          </>
        )}
      </span>
    );

  return (
    <div className="mx-auto flex max-w-[1040px] flex-col gap-6 px-8 py-6">
      <PageHeader title={greeting()} subtitle={subtitle}>
        {apps.length > 0 && (
          <>
            <button className="btn" onClick={scan} disabled={discovering}>
              {discovering ? <IconLoader2 size={14} className="animate-spin" /> : <IconSearch size={14} />}
              {discovering ? "Buscando…" : "Buscar servicios"}
            </button>
            <button className="btn-primary" onClick={() => setDialog({})}>
              <IconPlus size={14} stroke={2.25} />
              Añadir app
            </button>
          </>
        )}
      </PageHeader>

      {apps.length > 0 && (
        <div className="flex h-12 items-center gap-2.5 rounded-xl border border-line-strong bg-card px-4 shadow-card transition-[border-color,box-shadow] focus-within:border-accent focus-within:ring-3 focus-within:ring-accent-soft">
          <IconSearch size={19} className="text-faint" />
          <input
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-faint"
            aria-label="Filtrar apps por nombre, dirección o categoría"
            placeholder="Filtrar apps…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setFilter("")}
          />
          {filter && (
            <button className="icon-btn h-6 w-6" onClick={() => setFilter("")} aria-label="Limpiar filtro">
              <IconX size={14} />
            </button>
          )}
        </div>
      )}

      {newApps.length > 0 && (
        <div className="flex animate-slide-up items-center gap-3 rounded-xl border border-accent/30 bg-accent-soft px-3.5 py-2.5 text-[13px]">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-card text-accent">
            <IconSparkles size={17} />
          </div>
          <span className="flex-1 text-fg">
            {newApps.length === 1 ? "1 app nueva detectada: " : `${newApps.length} apps nuevas detectadas: `}
            <span className="font-semibold">{newApps.slice(0, 4).map((a) => a.name).join(", ")}</span>
            {newApps.length > 4 && ` y ${newApps.length - 4} más`}
          </span>
          <button className="btn border-transparent bg-transparent font-semibold text-accent hover:bg-card" onClick={() => setView("discovery")}>
            Ver
          </button>
          <button className="btn" onClick={() => api.markSeen()}>
            Marcar como vistas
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
          Busca servicios en tu tailnet y en Docker para que aparezcan solos, o añade una app a mano.
        </EmptyState>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          {sections.map((s) => (
            <section key={s.title} className="flex flex-col gap-3">
              <h2 className="section-title px-1">
                {s.star && <IconStar size={14} stroke={2} className="text-amber-500" aria-hidden="true" />}
                {s.title}
              </h2>
              <SortableContext items={s.items.map((a) => a.id)} strategy={verticalListSortingStrategy}>
                <div className="surface">
                  {s.items.map((a) => (
                    <AppRow key={a.id} app={a} onEdit={(app) => setDialog({ app })} />
                  ))}
                </div>
              </SortableContext>
            </section>
          ))}
          {sections.length === 0 && (
            <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-faint">
              Ninguna app coincide con «{filter}».
            </p>
          )}
        </DndContext>
      )}

      {dialog && <AppDialog app={dialog.app} onClose={() => setDialog(null)} />}
    </div>
  );
}
