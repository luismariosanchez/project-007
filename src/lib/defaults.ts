import { invoke } from "@tauri-apps/api/core";

/** Valores por defecto de la app. Viven en `src-tauri/src/defaults.rs`; aquí solo se leen. */
export interface Defaults {
  projectsDir: string;
  uploadDir: string;
  timerUnit: string;
  projectNameRe: string;
  category: string;
  globalHotkey: string;
  uiLabel: string;
  discoveryIntervalMin: number;
  discoveryIntervalMinMin: number;
  healthIntervalSec: number;
  healthIntervalSecMin: number;
  dockerIntervalSec: number;
  dockerIntervalSecMin: number;
}

let loaded: Defaults | null = null;

/** Se llama una vez en `main.tsx` antes de pintar la interfaz. */
export async function loadDefaults(): Promise<void> {
  loaded = await invoke<Defaults>("get_defaults");
}

export function defaults(): Defaults {
  if (!loaded) throw new Error("Valores por defecto sin cargar: llama a loadDefaults() antes de pintar");
  return loaded;
}
