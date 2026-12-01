import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import App from "./App";
import { Launcher } from "./components/Launcher";
import { AppBar } from "./components/AppBar";
import { loadDefaults } from "./lib/defaults";
import { useHub } from "./lib/store";
import { applyTheme } from "./lib/theme";
import "@fontsource-variable/inter";
import "./index.css";

applyTheme(useHub.getState().theme);

// La misma interfaz sirve a la ventana principal, al buscador global y a la barra de las
// ventanas propias de cada app (webviews `appbar-…`).
const label = getCurrentWebview().label;
const isLauncher = label === "launcher";
const isAppBar = label.startsWith("appbar-");
if (isLauncher) document.documentElement.classList.add("launcher");
if (isAppBar) document.documentElement.classList.add("appbar");

loadDefaults().then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>{isLauncher ? <Launcher /> : isAppBar ? <AppBar /> : <App />}</StrictMode>,
  ),
);
