//! Ajustes y exportar/importar la configuración.

use tauri::{AppHandle, Emitter, State};

use crate::error::{Error, Result};
use crate::{
    db::{self, Settings},
    defaults, launcher, projects, ssh, tray, AppState,
};

#[tauri::command]
pub fn get_settings(state: State<AppState>) -> Settings {
    db::load_settings(&state.db.lock().unwrap())
}

/// Devuelve un aviso (no un error) si el atajo global no se pudo registrar: lo demás se guarda igual.
#[tauri::command]
pub fn save_settings(app: AppHandle, state: State<AppState>, mut settings: Settings) -> Result<Option<String>> {
    validate_settings(&mut settings)?;
    db::save_settings(&state.db.lock().unwrap(), &settings)?;
    tray::refresh(&app);
    Ok(launcher::apply_hotkey(&app, &settings.global_hotkey).err())
}

fn validate_settings(s: &mut Settings) -> Result<()> {
    s.ssh_target = s.ssh_target.trim().to_string();
    if !s.ssh_target.is_empty() && !ssh::valid_target(&s.ssh_target) {
        return Err(Error::validation(ssh::INVALID_TARGET));
    }
    s.projects_dir = s.projects_dir.trim().trim_end_matches('/').to_string();
    if s.projects_dir.is_empty() {
        s.projects_dir = defaults::PROJECTS_DIR.into();
    }
    if !projects::valid_dir(&s.projects_dir) {
        return Err(Error::Validation(format!(
            "Carpeta de proyectos no válida: usa una ruta como {} o /opt/hub (sin espacios)",
            defaults::PROJECTS_DIR
        )));
    }
    Ok(())
}

#[tauri::command]
pub fn export_config(state: State<AppState>) -> Result<String> {
    let cfg = db::export_config(&state.db.lock().unwrap())?;
    serde_json::to_string_pretty(&cfg).map_err(Error::from)
}

/// Importa un JSON exportado. Devuelve cuántas apps nuevas se añadieron.
#[tauri::command]
pub fn import_config(app: AppHandle, state: State<AppState>, json: String, with_settings: bool) -> Result<usize> {
    let mut cfg: db::ConfigExport =
        serde_json::from_str(&json).map_err(|e| format!("El archivo no es una configuración válida: {e}"))?;
    validate_settings(&mut cfg.settings)?;
    let n = db::import_config(&state.db.lock().unwrap(), &cfg, with_settings)?;
    let _ = app.emit("apps-changed", ());
    Ok(n)
}
