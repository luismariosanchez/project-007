import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type Theme = "light" | "dark" | "system";

const STORAGE_KEY = "homelab-hub.theme";

export function readTheme(): Theme {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === "light" || value === "dark") return value;
  } catch {
    // La aplicación puede seguir el sistema si el almacenamiento no está disponible.
  }
  return "system";
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  if (isTauri()) {
    getCurrentWindow().setTheme(theme === "system" ? null : theme).catch((error) => {
      console.warn("No se pudo cambiar el tema de la ventana", error);
    });
  }
}

export function writeTheme(theme: Theme) {
  applyTheme(theme);
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch (error) {
    console.warn("No se pudo guardar el tema", error);
  }
}
