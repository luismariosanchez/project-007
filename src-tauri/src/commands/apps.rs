//! Apps del inicio y su estado de salud.

use std::collections::HashMap;
use tauri::{AppHandle, Emitter, State};

use crate::error::{Error, Result};
use crate::{
    db::{self, AppEntry, AppPatch, Ignored, NewApp},
    defaults,
    discovery::{self, enrich},
    health::{self, AppStatus},
    util, AppState,
};

#[tauri::command]
pub fn list_apps(state: State<AppState>) -> Result<Vec<AppEntry>> {
    db::list(&state.db.lock()).map_err(Error::from)
}

#[tauri::command]
pub async fn add_app(app: AppHandle, state: State<'_, AppState>, mut new_app: NewApp) -> Result<i64> {
    let url = util::web_url(&new_app.url)?;
    new_app.source = "manual".into();
    new_app.host = url.host_str().map(String::from);
    new_app.port = url.port_or_known_default().map(i64::from);
    complete(&mut new_app).await;
    let id = db::insert(&state.db.lock(), &new_app)?;
    let _ = app.emit("apps-changed", ());
    let h = app.clone();
    tauri::async_runtime::spawn(async move { health::check_all(&h).await });
    Ok(id)
}

/// Añade a Apps la web de un contenedor del servidor (botón «Añadir a Apps» de Contenedores).
#[tauri::command]
pub async fn add_container_app(app: AppHandle, state: State<'_, AppState>, name: String) -> Result<AppEntry> {
    let new_app = discovery::container_app(&app, &name).await?;
    save_to_apps(&app, &state, new_app)
}

/// Pone en Apps una app ya conocida: la web de un proyecto o una que se acaba de quitar (Deshacer).
/// Rellena el nombre y el icono que falten.
#[tauri::command]
pub async fn restore_app(app: AppHandle, state: State<'_, AppState>, mut new_app: NewApp) -> Result<AppEntry> {
    let url = util::web_url(&new_app.url)?;
    new_app.host = new_app.host.or_else(|| url.host_str().map(String::from));
    new_app.port = new_app.port.or_else(|| url.port_or_known_default().map(i64::from));
    if new_app.name.trim().is_empty() || (new_app.icon_data.is_none() && new_app.icon_key.is_none()) {
        complete(&mut new_app).await;
    }
    save_to_apps(&app, &state, new_app)
}

/// Guarda la app (o devuelve la que ya hay con la misma dirección) y deja de ignorar su dirección,
/// para que una app quitada antes se pueda volver a poner.
fn save_to_apps(app: &AppHandle, state: &State<'_, AppState>, new_app: NewApp) -> Result<AppEntry> {
    let origin = util::origin_key(&new_app.url).ok_or_else(|| Error::validation("URL no válida"))?;
    let entry = {
        let conn = state.db.lock();
        db::unignore(&conn, &origin)?;
        let id = match db::find_by_origin(&conn, &origin) {
            Some(e) => e.id,
            None => db::insert(&conn, &new_app)?,
        };
        db::get(&conn, id)?.ok_or_else(|| Error::from("No se pudo guardar la app"))?
    };
    let _ = app.emit("apps-changed", ());
    let h = app.clone();
    tauri::async_runtime::spawn(async move { health::check_all(&h).await });
    Ok(entry)
}

/// Completa nombre, icono y categoría a partir de la página.
async fn complete(new_app: &mut NewApp) {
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
}

#[tauri::command]
pub fn update_app(app: AppHandle, state: State<AppState>, id: i64, patch: AppPatch) -> Result<()> {
    db::update(&state.db.lock(), id, &patch)?;
    let _ = app.emit("apps-changed", ());
    Ok(())
}

/// «Volver a buscar» el icono de la propia web: deja el icono en automático con lo que encuentre.
#[tauri::command]
pub async fn refresh_icon(app: AppHandle, state: State<'_, AppState>, id: i64) -> Result<bool> {
    let url = db::get(&state.db.lock(), id)?
        .ok_or_else(|| Error::validation("La app ya no existe"))?
        .url;
    let client = util::http_client(defaults::HTTP_TIMEOUT_SEC);
    let html = match client.get(url.trim()).send().await {
        Ok(resp) => resp.text().await.unwrap_or_default(),
        Err(_) => String::new(),
    };
    let icon = enrich::fetch_icon(&client, url.trim(), &html).await;
    let found = icon.is_some();
    let patch = AppPatch {
        icon_data: Some(icon.unwrap_or_default()),
        icon_mode: Some(String::new()),
        ..Default::default()
    };
    db::update(&state.db.lock(), id, &patch)?;
    let _ = app.emit("apps-changed", ());
    Ok(found)
}

/// Descarga una imagen pegada como dirección y la devuelve como data URL (la interfaz la recorta).
#[tauri::command]
pub async fn fetch_image(url: String) -> Result<String> {
    use base64::Engine;
    let u = util::web_url(&url)?;
    let resp = util::http_client(defaults::HTTP_TIMEOUT_SEC)
        .get(u)
        .send()
        .await
        .map_err(|_| Error::validation("No se pudo descargar la imagen"))?;
    if !resp.status().is_success() {
        return Err(Error::validation("No se pudo descargar la imagen"));
    }
    let ct = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_string();
    if !ct.starts_with("image/") {
        return Err(Error::validation("Esa dirección no es una imagen"));
    }
    let bytes = resp.bytes().await.map_err(|_| Error::validation("No se pudo descargar la imagen"))?;
    if bytes.len() > 5_000_000 {
        return Err(Error::validation("La imagen pesa más de 5 MB"));
    }
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{ct};base64,{b64}"))
}

#[tauri::command]
pub fn delete_app(app: AppHandle, state: State<AppState>, id: i64) -> Result<()> {
    db::delete(&state.db.lock(), id)?;
    let _ = app.emit("apps-changed", ());
    Ok(())
}

#[tauri::command]
pub fn reorder_apps(state: State<AppState>, ids: Vec<i64>) -> Result<()> {
    db::reorder(&mut state.db.lock(), &ids)
}

#[tauri::command]
pub fn mark_seen(app: AppHandle, state: State<AppState>) -> Result<()> {
    db::mark_seen(&state.db.lock())?;
    let _ = app.emit("apps-changed", ());
    Ok(())
}

#[tauri::command]
pub fn list_ignored(state: State<AppState>) -> Result<Vec<Ignored>> {
    db::ignored_list(&state.db.lock()).map_err(Error::from)
}

#[tauri::command]
pub fn unignore(state: State<AppState>, origin: String) -> Result<()> {
    db::unignore(&state.db.lock(), &origin)
}

#[tauri::command]
pub fn get_status(state: State<AppState>) -> HashMap<i64, AppStatus> {
    state.status.lock().clone()
}

#[tauri::command]
pub async fn refresh_status(app: AppHandle) -> Result<()> {
    health::check_all(&app).await;
    Ok(())
}
