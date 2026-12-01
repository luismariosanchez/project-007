//! Actualizaciones automáticas desde GitHub Releases (firmadas: el hub solo instala lo que
//! verifica con la clave pública de `tauri.conf.json`).

use serde::Serialize;
use serde_json::json;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

use crate::notify;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current: String,
    pub version: String,
    pub notes: Option<String>,
    pub date: Option<String>,
}

async fn find(app: &AppHandle) -> Result<Option<tauri_plugin_updater::Update>, String> {
    app.updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| format!("No se pudo buscar actualizaciones: {e}"))
}

/// Hay versión nueva? (None = estás al día).
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    Ok(find(&app).await?.map(|u| UpdateInfo {
        current: u.current_version.clone(),
        version: u.version.clone(),
        notes: u.body.clone(),
        date: u.date.map(|d| d.to_string()),
    }))
}

/// Descarga, verifica la firma, instala y reinicia. Emite `update-progress` {done, total}.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let update = find(&app).await?.ok_or("Ya tienes la última versión")?;
    let mut done = 0usize;
    let h = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                done += chunk;
                let _ = h.emit("update-progress", json!({ "done": done, "total": total }));
            },
            || {},
        )
        .await
        .map_err(|e| format!("No se pudo instalar la actualización: {e}"))?;
    app.restart();
}

/// Comprueba al poco de arrancar y luego cada 6 horas; avisa con una notificación.
pub async fn update_loop(app: AppHandle) {
    if tauri::is_dev() {
        return;
    }
    let mut announced = String::new();
    tokio::time::sleep(Duration::from_secs(30)).await;
    loop {
        if let Ok(Some(u)) = find(&app).await {
            if u.version != announced {
                announced = u.version.clone();
                notify::send(
                    &app,
                    format!("Homelab Hub {} disponible", u.version),
                    "Pulsa para ver la novedad e instalarla.",
                    Some(json!({ "type": "view", "view": "settings" })),
                );
            }
        }
        tokio::time::sleep(Duration::from_secs(6 * 3600)).await;
    }
}
