//! Apps del inicio y su estado de salud.

use std::collections::HashMap;
use tauri::{AppHandle, Emitter, State};

use super::Res;
use crate::{
    db::{self, AppEntry, AppPatch, Ignored, NewApp},
    defaults,
    discovery::enrich,
    health::{self, AppStatus},
    util, AppState,
};

#[tauri::command]
pub fn list_apps(state: State<AppState>) -> Res<Vec<AppEntry>> {
    db::list(&state.db.lock().unwrap()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn add_app(app: AppHandle, state: State<'_, AppState>, mut new_app: NewApp) -> Res<i64> {
    let url = url::Url::parse(new_app.url.trim()).map_err(|_| "URL no válida".to_string())?;
    new_app.source = "manual".into();
    new_app.host = url.host_str().map(String::from);
    new_app.port = url.port_or_known_default().map(i64::from);
    // Completar nombre/icono a partir de la página.
    let client = util::http_client(defaults::HTTP_TIMEOUT_SEC);
    if let Ok(resp) = client.get(new_app.url.trim()).send().await {
        let html = resp.text().await.unwrap_or_default();
        let title = enrich::extract_title(&html);
        let cat = enrich::match_catalog(&[title.as_deref().unwrap_or(""), &new_app.name]);
        if new_app.name.trim().is_empty() {
            new_app.name = cat
                .map(|c| c.name.to_string())
                .or(title)
                .unwrap_or_else(|| new_app.host.clone().unwrap_or_default());
        }
        if new_app.icon_key.is_none() {
            new_app.icon_key = cat.map(|c| c.icon.to_string());
        }
        if new_app.category.trim().is_empty() {
            new_app.category = cat.map(|c| c.category.to_string()).unwrap_or_default();
        }
        if new_app.icon_data.is_none() {
            new_app.icon_data = enrich::fetch_icon(&client, new_app.url.trim(), &html).await;
        }
    }
    if new_app.name.trim().is_empty() {
        new_app.name = new_app.host.clone().unwrap_or_else(|| "App".into());
    }
    let id = db::insert(&state.db.lock().unwrap(), &new_app)?;
    let _ = app.emit("apps-changed", ());
    let h = app.clone();
    tauri::async_runtime::spawn(async move { health::check_all(&h).await });
    Ok(id)
}

#[tauri::command]
pub fn update_app(app: AppHandle, state: State<AppState>, id: i64, patch: AppPatch) -> Res<()> {
    db::update(&state.db.lock().unwrap(), id, &patch)?;
    let _ = app.emit("apps-changed", ());
    Ok(())
}

#[tauri::command]
pub fn delete_app(app: AppHandle, state: State<AppState>, id: i64) -> Res<()> {
    db::delete(&state.db.lock().unwrap(), id)?;
    let _ = app.emit("apps-changed", ());
    Ok(())
}

#[tauri::command]
pub fn reorder_apps(state: State<AppState>, ids: Vec<i64>) -> Res<()> {
    db::reorder(&mut state.db.lock().unwrap(), &ids)
}

#[tauri::command]
pub fn mark_seen(app: AppHandle, state: State<AppState>) -> Res<()> {
    db::mark_seen(&state.db.lock().unwrap())?;
    let _ = app.emit("apps-changed", ());
    Ok(())
}

#[tauri::command]
pub fn list_ignored(state: State<AppState>) -> Res<Vec<Ignored>> {
    db::ignored_list(&state.db.lock().unwrap()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn unignore(state: State<AppState>, origin: String) -> Res<()> {
    db::unignore(&state.db.lock().unwrap(), &origin)
}

#[tauri::command]
pub fn get_status(state: State<AppState>) -> HashMap<i64, AppStatus> {
    state.status.lock().unwrap().clone()
}

#[tauri::command]
pub async fn refresh_status(app: AppHandle) -> Res<()> {
    health::check_all(&app).await;
    Ok(())
}
