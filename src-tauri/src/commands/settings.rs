//! Ajustes y exportar/importar la configuración.

use tauri::{AppHandle, Emitter, State};

use crate::error::{Error, Result};
use crate::{
    db::{self, Settings},
    defaults, discovery, files, launcher, projects, ssh, tray, AppState,
};

#[tauri::command]
pub fn get_settings(state: State<AppState>) -> Settings {
    state.settings()
}

/// Devuelve un aviso (no un error) si el atajo global no se pudo registrar: lo demás se guarda igual.
#[tauri::command]
pub fn save_settings(app: AppHandle, state: State<AppState>, mut settings: Settings) -> Result<Option<String>> {
    validate_settings(&mut settings)?;
    let hotkey = settings.global_hotkey.clone();
    let prev = state.settings();
    // Al conectar (o cambiar) el servidor, buscar ya sus apps en vez de esperar a la siguiente pasada.
    let server_changed = !settings.ssh_target.is_empty()
        && (prev.ssh_target != settings.ssh_target || prev.docker_url_host.trim() != settings.docker_url_host.trim());
    state.save_settings(settings)?;
    tray::refresh(&app);
    if server_changed {
        discovery::run_soon(app.clone());
    }
    Ok(launcher::apply_hotkey(&app, &hotkey).err())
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
    s.upload_dir = s.upload_dir.trim().trim_matches('/').to_string();
    if s.upload_dir.is_empty() {
        s.upload_dir = defaults::UPLOAD_DIR.into();
    }
    if !files::valid_rel(&s.upload_dir) {
        return Err(Error::validation(
            "Carpeta para lo que envías no válida: escribe una carpeta de tu usuario, como Compartido o Fotos/Móvil",
        ));
    }
    Ok(())
}

#[tauri::command]
pub fn export_config(state: State<AppState>) -> Result<String> {
    let cfg = db::export_config(&state.db.lock(), state.settings())?;
    serde_json::to_string_pretty(&cfg).map_err(Error::from)
}

/// Importa un JSON exportado. Devuelve cuántas apps nuevas se añadieron.
#[tauri::command]
pub fn import_config(app: AppHandle, state: State<AppState>, json: String, with_settings: bool) -> Result<usize> {
    let mut cfg: db::ConfigExport =
        serde_json::from_str(&json).map_err(|e| format!("El archivo no es una configuración válida: {e}"))?;
    validate_settings(&mut cfg.settings)?;
    // Primero los ajustes (base de datos y caché) y luego las apps, como antes.
    if with_settings {
        state.save_settings(cfg.settings.clone())?;
    }
    let n = db::import_config(&state.db.lock(), &cfg)?;
    let _ = app.emit("apps-changed", ());
    Ok(n)
}
