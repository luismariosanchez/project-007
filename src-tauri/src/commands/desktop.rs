//! Integración con el escritorio: inicio con Windows.

use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

use crate::error::{Error, Result};

/// Argumento con el que Windows arranca el hub al iniciar sesión.
pub const AUTOSTART_ARG: &str = "--minimized";

/// ¿Arranca el hub con Windows?
#[tauri::command]
pub fn autostart_get(app: AppHandle) -> Result<bool> {
    // El error del plugin de autostart no tiene variante propia: se pasa su mensaje.
    app.autolaunch().is_enabled().map_err(|e| Error::Other(e.to_string()))
}

#[tauri::command]
pub fn autostart_set(app: AppHandle, enabled: bool) -> Result<()> {
    let al = app.autolaunch();
    if enabled { al.enable() } else { al.disable() }.map_err(|e| Error::Other(format!("No se pudo cambiar el inicio con Windows: {e}")))
}
