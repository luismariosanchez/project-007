import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, type AppStatus, type HubCmd, type Report } from "./lib/api";
import { useHub, type Shortcut } from "./lib/store";
import { TerminalLayer } from "./components/TerminalView";
import { TabStrip, TopBar, TopBarSlotProvider } from "./components/TopBar";
import { WebArea } from "./components/WebArea";
import { CommandPalette } from "./components/CommandPalette";
import { Toasts } from "./components/Toasts";
import { ConfirmHost } from "./components/Confirm";
import { AppDialog } from "./components/AppDialog";
import { Home } from "./pages/Home";
import { Projects } from "./pages/Projects";
import { Discovery } from "./pages/Discovery";
import { Docker } from "./pages/Docker";
import { Files } from "./pages/Files";
import { SettingsPage } from "./pages/Settings";

export default function App() {
  const active = useHub((s) => s.active);
  const view = useHub((s) => s.view);
  const paletteOpen = useHub((s) => s.paletteOpen);
  const editingApp = useHub((s) => s.editingApp);
  const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    const s = useHub.getState();
    s.loadApps();
    api.getStatus().then(s.setStatus);
    api.getLastReport().then(s.setReport);
    api.isDiscovering().then(s.setDiscovering);
    api.appWindowList().then(s.setOpenWindows).catch(() => {});

    const subs = [
      listen("apps-changed", () => useHub.getState().loadApps()),
      listen<Record<string, AppStatus>>("status", (e) => useHub.getState().setStatus(e.payload)),
      listen("discovery-started", () => useHub.getState().setDiscovering(true)),
      listen<Report>("discovery-done", (e) => {
        const st = useHub.getState();
        st.setDiscovering(false);
        st.setReport(e.payload);
        if (e.payload.added > 0) st.toast(`${e.payload.added} apps nuevas añadidas al inicio`);
      }),
      listen<{ label: string; url: string }>("tab-navigated", (e) =>
        useHub.getState().updateTab(e.payload.label, { currentUrl: e.payload.url }),
      ),
      listen<{ label: string; url: string }>("tab-loaded", (e) =>
        useHub.getState().updateTab(e.payload.label, { currentUrl: e.payload.url }),
      ),
      listen<{ label: string; title: string }>("tab-title", (e) => {
        const st = useHub.getState();
        const tab = st.tabs.find((t) => t.id === e.payload.label);
        // Las pestañas de apps conservan el nombre de la app; las sueltas usan el título de la página.
        if (tab && !tab.appId && e.payload.title) st.updateTab(tab.id, { title: e.payload.title });
      }),
      listen<{ url: string }>("tab-new-window", (e) => useHub.getState().openUrl(e.payload.url)),
      listen<{ appId: number | null }>("appwin-opened", (e) => {
        const st = useHub.getState();
        const id = e.payload.appId;
        if (id !== null && !st.openWindows.includes(id)) st.setOpenWindows([...st.openWindows, id]);
      }),
      listen<{ appId: number | null }>("appwin-closed", (e) => {
        const st = useHub.getState();
        st.setOpenWindows(st.openWindows.filter((id) => id !== e.payload.appId));
      }),
      listen<{ name: string; line: string }>("project-log", (e) =>
        useHub.getState().appendProjectLog(e.payload.name, e.payload.line),
      ),
      listen<{ name: string; ok: boolean }>("project-done", (e) => {
        const st = useHub.getState();
        st.setProjectDone(e.payload.name, e.payload.ok);
        st.toast(e.payload.ok ? `${e.payload.name} desplegado` : `Falló el despliegue de ${e.payload.name}`, e.payload.ok ? "info" : "error");
      }),
    ];

    // Atajos que llegan desde dentro de una web (script inyectado) o desde la bandeja / notificaciones / buscador global.
    subs.push(
      listen<{ key: Shortcut }>("hub-key", (e) => useHub.getState().runShortcut(e.payload.key)),
      listen<HubCmd>("hub-cmd", (e) => {
        useHub.getState().runCmd(e.payload);
      }),
    );

    // Con todo escuchando, recoger lo que llegó durante el arranque.
    Promise.all(subs)
      .then(() => api.uiReady())
      .then((cmds) => cmds.forEach((c) => useHub.getState().runCmd(c)))
      .catch(() => {});

    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.metaKey) return;
      const k = e.key.toLowerCase();
      // En una terminal, Ctrl W/K/L/F son de la shell: ahí los del hub van con Mayús.
      const inTerm = (e.target as HTMLElement | null)?.closest?.(".xterm");
      if (inTerm && !e.shiftKey && k !== "tab") return;
      let cmd: Shortcut | null = null;
      if (k === "k" || k === "t") cmd = "palette";
      else if (k === "w") cmd = "close";
      else if (k === "tab") cmd = e.shiftKey ? "prev" : "next";
      else if (k === "f") cmd = "find";
      else if (k === "l") cmd = "address";
      if (!cmd) return;
      e.preventDefault();
      useHub.getState().runShortcut(cmd);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      subs.forEach((p) => p.then((un) => un()));
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <TopBarSlotProvider value={actionsSlot}>
      <div className="flex h-full flex-col">
        <TopBar slotRef={setActionsSlot} />
        <TabStrip />
        <main className="relative min-h-0 flex-1">
          {active === "home" ? (
            <div key={view} className="absolute inset-0 animate-fade-in overflow-auto">
              {view === "home" && <Home />}
              {view === "files" && <Files />}
              {view === "projects" && <Projects />}
              {view === "discovery" && <Discovery />}
              {view === "docker" && <Docker />}
              {view === "settings" && <SettingsPage />}
            </div>
          ) : null}
          <WebArea />
          <TerminalLayer />
        </main>
        {paletteOpen && <CommandPalette />}
        <Toasts />
        <ConfirmHost />
        {editingApp && <AppDialog app={editingApp} onClose={() => useHub.getState().setEditingApp(null)} />}
      </div>
    </TopBarSlotProvider>
  );
}
