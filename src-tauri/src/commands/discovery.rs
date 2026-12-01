//! Descubrimiento de servicios en la red.

use std::sync::atomic::Ordering;
use tauri::{AppHandle, State};

use super::Res;
use crate::{
    discovery::{self, tailscale, Report},
    AppState,
};

#[tauri::command]
pub async fn run_discovery(app: AppHandle) -> Res<Report> {
    discovery::run(&app).await
}

#[tauri::command]
pub fn get_last_report(state: State<AppState>) -> Option<Report> {
    state.last_report.lock().unwrap().clone()
}

#[tauri::command]
pub fn is_discovering(state: State<AppState>) -> bool {
    state.discovering.load(Ordering::SeqCst)
}

#[tauri::command]
pub async fn tailscale_devices() -> Res<Vec<tailscale::Device>> {
    tailscale::devices().await
}
