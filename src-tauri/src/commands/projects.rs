//! Proyectos desplegados en el servidor (hubctl / deploy.sh).

use tauri::{AppHandle, State};

use super::srv;
use crate::error::Result;
use crate::{defaults, discovery, projects, AppState};

#[tauri::command]
pub async fn projects_status(state: State<'_, AppState>) -> Result<projects::Status> {
    let t = srv(&state)?;
    projects::status(&t).await
}

#[tauri::command]
pub async fn project_template(state: State<'_, AppState>, name: String) -> Result<String> {
    let t = srv(&state)?;
    projects::template(&t, &name).await
}

#[tauri::command]
pub async fn github_repo_info(url: String) -> Result<projects::RepoInfo> {
    projects::repo_info(&url).await
}

#[tauri::command]
pub async fn project_create(app: AppHandle, state: State<'_, AppState>, request: projects::CreateRequest) -> Result<u16> {
    let t = srv(&state)?;
    projects::create(&app, &t, request).await
}

#[tauri::command]
pub async fn project_deploy(app: AppHandle, state: State<'_, AppState>, name: String) -> Result<bool> {
    let t = srv(&state)?;
    let ok = projects::deploy(&app, &t, &name).await?;
    if ok {
        // Que la web nueva aparezca sola en el inicio.
        let h = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(defaults::STARTUP_DELAY).await;
            let _ = discovery::run(&h).await;
        });
    }
    Ok(ok)
}

#[tauri::command]
pub async fn project_pause(state: State<'_, AppState>, name: String) -> Result<String> {
    let t = srv(&state)?;
    projects::pause(&t, &name).await
}

#[tauri::command]
pub async fn project_resume(state: State<'_, AppState>, name: String) -> Result<String> {
    let t = srv(&state)?;
    projects::resume(&t, &name).await
}

#[tauri::command]
pub async fn project_get_env(state: State<'_, AppState>, name: String) -> Result<String> {
    let t = srv(&state)?;
    projects::get_env(&t, &name).await
}

#[tauri::command]
pub async fn project_set_env(state: State<'_, AppState>, name: String, content: String) -> Result<String> {
    let t = srv(&state)?;
    projects::set_env(&t, &name, &content).await
}

#[tauri::command]
pub async fn project_timer_log(state: State<'_, AppState>) -> Result<String> {
    let t = srv(&state)?;
    projects::timer_log(&t).await
}

#[tauri::command]
pub async fn project_server_doctor(state: State<'_, AppState>) -> Result<String> {
    let t = srv(&state)?;
    projects::doctor(&t).await
}

/// Prepara el servidor para desplegar proyectos. `ts`/`ip` vacíos = autodetectar.
#[tauri::command]
pub async fn project_server_init(state: State<'_, AppState>, ts: String, ip: String) -> Result<String> {
    let t = srv(&state)?;
    projects::init(&t, ts.trim(), ip.trim()).await
}
