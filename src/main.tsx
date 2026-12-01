import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import App from "./App";
import { Launcher } from "./components/Launcher";
import { loadDefaults } from "./lib/defaults";
import { useHub } from "./lib/store";
import { applyTheme } from "./lib/theme";
import "./index.css";

applyTheme(useHub.getState().theme);

// La misma interfaz sirve a la ventana principal y al buscador global.
const isLauncher = getCurrentWebview().label === "launcher";
if (isLauncher) document.documentElement.classList.add("launcher");

loadDefaults().then(() =>
  createRoot(document.getElementById("root")!).render(<StrictMode>{isLauncher ? <Launcher /> : <App />}</StrictMode>),
);
