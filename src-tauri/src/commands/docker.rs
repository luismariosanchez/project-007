//! Contenedores Docker del servidor.

use tauri::{AppHandle, State};

use super::ssh_target;
use crate::error::Result;
use crate::{discovery::docker, monitor, AppState};

#[tauri::command]
pub async fn docker_list(app: AppHandle) -> Result<Vec<docker::Container>> {
    monitor::refresh_now(&app).await
}

/// Última lista conocida sin conectar por SSH (para la paleta y el buscador).
#[tauri::command]
pub fn docker_cached(state: State<AppState>) -> Option<Vec<docker::Container>> {
    state.containers.lock().unwrap().clone()
}

/// `notify`: contar el resultado con una notificación (cuando la ventana no está a la vista).
#[tauri::command]
pub async fn docker_action(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    action: String,
    notify: Option<bool>,
) -> Result<String> {
    if notify == Some(true) {
        return monitor::container_action(&app, &name, &action).await;
    }
    let t = ssh_target(&state)?;
    let r = docker::action(&t, &name, &action).await;
    let h = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = monitor::refresh_now(&h).await;
    });
    r
}

#[tauri::command]
pub async fn docker_logs(state: State<'_, AppState>, name: String) -> Result<String> {
    let t = ssh_target(&state)?;
    docker::logs(&t, &name, 300).await
}

#[tauri::command]
pub async fn docker_stats(state: State<'_, AppState>, name: String) -> Result<docker::Stats> {
    let t = ssh_target(&state)?;
    docker::stats(&t, &name).await
}
