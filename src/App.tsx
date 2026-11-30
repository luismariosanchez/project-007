import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, type AppStatus, type Report } from "./lib/api";
import { useHub } from "./lib/store";
import { TabBar } from "./components/TabBar";
import { Sidebar } from "./components/Sidebar";
import { WebArea } from "./components/WebArea";
import { CommandPalette } from "./components/CommandPalette";
import { Toasts } from "./components/Toasts";
import { Home } from "./pages/Home";
import { Projects } from "./pages/Projects";
import { Discovery } from "./pages/Discovery";
import { Docker } from "./pages/Docker";
import { SettingsPage } from "./pages/Settings";

export default function App() {
  const active = useHub((s) => s.active);
  const view = useHub((s) => s.view);
  const paletteOpen = useHub((s) => s.paletteOpen);

  useEffect(() => {
    const s = useHub.getState();
    s.loadApps();
    api.getStatus().then(s.setStatus);
    api.getLastReport().then(s.setReport);
    api.isDiscovering().then(s.setDiscovering);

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
      listen<{ name: string; line: string }>("project-log", (e) =>
        useHub.getState().appendProjectLog(e.payload.name, e.payload.line),
      ),
      listen<{ name: string; ok: boolean }>("project-done", (e) => {
        const st = useHub.getState();
        st.setProjectDone(e.payload.name, e.payload.ok);
        st.toast(e.payload.ok ? `${e.payload.name} desplegado` : `Falló el despliegue de ${e.payload.name}`, e.payload.ok ? "info" : "error");
      }),
    ];

    const onKey = (e: KeyboardEvent) => {
      const st = useHub.getState();
      if (e.ctrlKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        st.setPaletteOpen(!st.paletteOpen);
      } else if (e.ctrlKey && e.key.toLowerCase() === "w" && st.active !== "home") {
        e.preventDefault();
        st.closeTab(st.active);
      } else if (e.ctrlKey && e.key === "Tab") {
        e.preventDefault();
        const ids = ["home", ...st.tabs.map((t) => t.id)];
        const i = ids.indexOf(st.active);
        st.activate(ids[(i + (e.shiftKey ? -1 : 1) + ids.length) % ids.length]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      subs.forEach((p) => p.then((un) => un()));
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div className="flex h-full flex-col">
      <TabBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="relative min-w-0 flex-1">
          {active === "home" ? (
            <div key={view} className="absolute inset-0 animate-fade-in overflow-auto">
              {view === "home" && <Home />}
              {view === "projects" && <Projects />}
              {view === "discovery" && <Discovery />}
              {view === "docker" && <Docker />}
              {view === "settings" && <SettingsPage />}
            </div>
          ) : null}
          <WebArea />
        </main>
      </div>
      {paletteOpen && <CommandPalette />}
      <Toasts />
    </div>
  );
}
