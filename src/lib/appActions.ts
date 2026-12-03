import { api, errorText, type AppEntry, type NewApp } from "./api";
import { useHub } from "./store";

/** Lo justo para volver a crear una app quitada (Deshacer) sin pedir otra vez la página. */
function toNewApp(a: AppEntry): NewApp {
  return {
    name: a.name,
    url: a.url,
    iconKey: a.iconKey,
    iconData: a.iconData,
    iconMode: a.iconMode,
    iconColor: a.iconColor,
    iconBg: a.iconBg,
    category: a.category,
    source: a.source,
    host: a.host,
    port: a.port,
    container: a.container,
    image: a.image,
  };
}

/** Aviso tras poner una app en Apps, con atajos para cambiarle el nombre o ir a verla. */
export function announceAdded(app: AppEntry) {
  const { toast, markJustAdded, setEditingApp, setView } = useHub.getState();
  markJustAdded(app.id);
  toast(`${app.name} está ahora en Apps`, "info", {
    actions: [
      { label: "Cambiar nombre o icono", run: () => setEditingApp(app) },
      { label: "Ver en Apps", run: () => setView("home") },
    ],
  });
}

/** Pone en Apps una app conocida (p. ej. la web de un proyecto) y lo avisa. */
export async function addKnownApp(newApp: NewApp): Promise<AppEntry | null> {
  try {
    const app = await api.restoreApp(newApp);
    // Que el interruptor o el botón cambien ya, sin esperar al evento de recarga.
    await useHub.getState().loadApps();
    announceAdded(app);
    return app;
  } catch (e) {
    useHub.getState().toast(errorText(e), "error");
    return null;
  }
}

/** Quita una app de Apps (la búsqueda automática ya no la vuelve a añadir) con opción de deshacer. */
export async function removeFromApps(app: AppEntry, text = `${app.name} quitada de Apps. No se volverá a añadir sola.`) {
  const { toast } = useHub.getState();
  try {
    await api.deleteApp(app.id);
    await useHub.getState().loadApps();
  } catch (e) {
    toast(errorText(e), "error");
    return;
  }
  toast(text, "info", {
    actions: [
      {
        label: "Deshacer",
        run: () => {
          api.restoreApp(toNewApp(app)).catch((e) => toast(errorText(e), "error"));
        },
      },
    ],
  });
}
