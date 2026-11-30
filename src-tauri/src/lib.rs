mod db;
mod discovery;
mod health;
mod projects;
mod tabs;
mod util;

use std::{
    collections::HashMap,
    sync::{atomic::AtomicBool, Mutex},
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, State,
};

use db::{AppEntry, AppPatch, Ignored, NewApp, Settings};
use discovery::{docker, enrich, tailscale, Report};
use health::AppStatus;

pub struct AppState {
    pub db: Mutex<rusqlite::Connection>,
    pub status: Mutex<HashMap<i64, AppStatus>>,
    pub last_report: Mutex<Option<Report>>,
    pub discovering: AtomicBool,
}

type Res<T> = Result<T, String>;

fn ssh_target(state: &AppState) -> Res<String> {
    let s = db::load_settings(&state.db.lock().unwrap());
    let t = s.ssh_target.trim().to_string();
    if t.is_empty() {
        Err("Configura el acceso SSH al servidor en Ajustes".into())
    } else {
        Ok(t)
    }
}

/// Servidor + carpeta de despliegue de proyectos según los ajustes.
fn srv(state: &AppState) -> Res<projects::Srv> {
    let target = ssh_target(state)?;
    let s = db::load_settings(&state.db.lock().unwrap());
    Ok(projects::Srv { target, dir: s.projects_dir.trim().to_string() })
}

// ---------- Apps ----------

#[tauri::command]
fn list_apps(state: State<AppState>) -> Res<Vec<AppEntry>> {
    db::list(&state.db.lock().unwrap()).map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_app(app: AppHandle, state: State<'_, AppState>, mut new_app: NewApp) -> Res<i64> {
    url::Url::parse(new_app.url.trim()).map_err(|_| "URL no válida".to_string())?;
    new_app.source = "manual".into();
    let (h, p) = match url::Url::parse(new_app.url.trim()) {
        Ok(u) => (u.host_str().map(String::from), u.port_or_known_default().map(i64::from)),
        Err(_) => (None, None),
    };
    new_app.host = h;
    new_app.port = p;
    // Completar nombre/icono a partir de la página.
    let client = util::http_client(5);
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
fn update_app(app: AppHandle, state: State<AppState>, id: i64, patch: AppPatch) -> Res<()> {
    db::update(&state.db.lock().unwrap(), id, &patch)?;
    let _ = app.emit("apps-changed", ());
    Ok(())
}

#[tauri::command]
fn delete_app(app: AppHandle, state: State<AppState>, id: i64) -> Res<()> {
    db::delete(&state.db.lock().unwrap(), id)?;
    let _ = app.emit("apps-changed", ());
    Ok(())
}

#[tauri::command]
fn reorder_apps(state: State<AppState>, ids: Vec<i64>) -> Res<()> {
    db::reorder(&mut state.db.lock().unwrap(), &ids)
}

#[tauri::command]
fn mark_seen(app: AppHandle, state: State<AppState>) -> Res<()> {
    db::mark_seen(&state.db.lock().unwrap())?;
    let _ = app.emit("apps-changed", ());
    Ok(())
}

#[tauri::command]
fn list_ignored(state: State<AppState>) -> Res<Vec<Ignored>> {
    db::ignored_list(&state.db.lock().unwrap()).map_err(|e| e.to_string())
}

#[tauri::command]
fn unignore(state: State<AppState>, origin: String) -> Res<()> {
    db::unignore(&state.db.lock().unwrap(), &origin)
}

// ---------- Ajustes y estado ----------

#[tauri::command]
fn get_settings(state: State<AppState>) -> Settings {
    db::load_settings(&state.db.lock().unwrap())
}

#[tauri::command]
fn save_settings(state: State<AppState>, mut settings: Settings) -> Res<()> {
    validate_settings(&mut settings)?;
    db::save_settings(&state.db.lock().unwrap(), &settings)
}

fn validate_settings(s: &mut Settings) -> Res<()> {
    s.ssh_target = s.ssh_target.trim().to_string();
    if !s.ssh_target.is_empty() && !docker::valid_target(&s.ssh_target) {
        return Err("Destino SSH no válido (usa usuario@host)".into());
    }
    s.projects_dir = s.projects_dir.trim().trim_end_matches('/').to_string();
    if s.projects_dir.is_empty() {
        s.projects_dir = db::DEFAULT_PROJECTS_DIR.into();
    }
    if !projects::valid_dir(&s.projects_dir) {
        return Err("Carpeta de proyectos no válida: usa una ruta como ~/webserver o /opt/hub (sin espacios)".into());
    }
    Ok(())
}

#[tauri::command]
fn export_config(state: State<AppState>) -> Res<String> {
    let cfg = db::export_config(&state.db.lock().unwrap())?;
    serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())
}

/// Importa un JSON exportado. Devuelve cuántas apps nuevas se añadieron.
#[tauri::command]
fn import_config(app: AppHandle, state: State<AppState>, json: String, with_settings: bool) -> Res<usize> {
    let mut cfg: db::ConfigExport =
        serde_json::from_str(&json).map_err(|e| format!("El archivo no es una configuración válida: {e}"))?;
    validate_settings(&mut cfg.settings)?;
    let n = db::import_config(&state.db.lock().unwrap(), &cfg, with_settings)?;
    let _ = app.emit("apps-changed", ());
    Ok(n)
}

#[tauri::command]
fn get_status(state: State<AppState>) -> HashMap<i64, AppStatus> {
    state.status.lock().unwrap().clone()
}

#[tauri::command]
async fn refresh_status(app: AppHandle) -> Res<()> {
    health::check_all(&app).await;
    Ok(())
}

// ---------- Descubrimiento ----------

#[tauri::command]
async fn run_discovery(app: AppHandle) -> Res<Report> {
    discovery::run(&app).await
}

#[tauri::command]
fn get_last_report(state: State<AppState>) -> Option<Report> {
    state.last_report.lock().unwrap().clone()
}

#[tauri::command]
fn is_discovering(state: State<AppState>) -> bool {
    state.discovering.load(std::sync::atomic::Ordering::SeqCst)
}

#[tauri::command]
async fn tailscale_devices() -> Res<Vec<tailscale::Device>> {
    tailscale::devices().await
}

// ---------- Docker ----------

#[tauri::command]
async fn docker_list(state: State<'_, AppState>) -> Res<Vec<docker::Container>> {
    let t = ssh_target(&state)?;
    docker::list(&t).await
}

#[tauri::command]
async fn docker_action(state: State<'_, AppState>, name: String, action: String) -> Res<String> {
    let t = ssh_target(&state)?;
    docker::action(&t, &name, &action).await
}

#[tauri::command]
async fn docker_logs(state: State<'_, AppState>, name: String) -> Res<String> {
    let t = ssh_target(&state)?;
    docker::logs(&t, &name, 300).await
}

#[tauri::command]
async fn docker_stats(state: State<'_, AppState>, name: String) -> Res<docker::Stats> {
    let t = ssh_target(&state)?;
    docker::stats(&t, &name).await
}

// ---------- Proyectos (deploy.sh) ----------

#[tauri::command]
async fn projects_status(state: State<'_, AppState>) -> Res<projects::Status> {
    let t = srv(&state)?;
    projects::status(&t).await
}

#[tauri::command]
async fn project_template(state: State<'_, AppState>, name: String) -> Res<String> {
    let t = srv(&state)?;
    projects::template(&t, &name).await
}

#[tauri::command]
async fn github_repo_info(url: String) -> Res<projects::RepoInfo> {
    projects::repo_info(&url).await
}

#[tauri::command]
async fn project_create(app: AppHandle, state: State<'_, AppState>, request: projects::CreateRequest) -> Res<u16> {
    let t = srv(&state)?;
    projects::create(&app, &t, request).await
}

#[tauri::command]
async fn project_deploy(app: AppHandle, state: State<'_, AppState>, name: String) -> Res<bool> {
    let t = srv(&state)?;
    let ok = projects::deploy(&app, &t, &name).await?;
    if ok {
        // Que la web nueva aparezca sola en el inicio.
        let h = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            let _ = discovery::run(&h).await;
        });
    }
    Ok(ok)
}

#[tauri::command]
async fn project_pause(state: State<'_, AppState>, name: String) -> Res<String> {
    let t = srv(&state)?;
    projects::pause(&t, &name).await
}

#[tauri::command]
async fn project_resume(state: State<'_, AppState>, name: String) -> Res<String> {
    let t = srv(&state)?;
    projects::resume(&t, &name).await
}

#[tauri::command]
async fn project_get_env(state: State<'_, AppState>, name: String) -> Res<String> {
    let t = srv(&state)?;
    projects::get_env(&t, &name).await
}

#[tauri::command]
async fn project_set_env(state: State<'_, AppState>, name: String, content: String) -> Res<String> {
    let t = srv(&state)?;
    projects::set_env(&t, &name, &content).await
}

#[tauri::command]
async fn project_timer_log(state: State<'_, AppState>) -> Res<String> {
    let t = srv(&state)?;
    projects::timer_log(&t).await
}

#[tauri::command]
async fn project_server_doctor(state: State<'_, AppState>) -> Res<String> {
    let t = srv(&state)?;
    projects::doctor(&t).await
}

/// Prepara el servidor para desplegar proyectos. `ts`/`ip` vacíos = autodetectar.
#[tauri::command]
async fn project_server_init(state: State<'_, AppState>, ts: String, ip: String) -> Res<String> {
    let t = srv(&state)?;
    projects::init(&t, ts.trim(), ip.trim()).await
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = db::open(&dir.join("hub.db"))?;
            app.manage(AppState {
                db: Mutex::new(conn),
                status: Mutex::new(HashMap::new()),
                last_report: Mutex::new(None),
                discovering: AtomicBool::new(false),
            });

            tabs::create_main_window(app.handle())?;

            let show = MenuItem::with_id(app, "show", "Mostrar Homelab Hub", true, None::<&str>)?;
            let scan = MenuItem::with_id(app, "scan", "Buscar servicios ahora", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &scan, &quit])?;
            let mut tray = TrayIconBuilder::with_id("tray")
                .tooltip("Homelab Hub")
                .menu(&menu)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "show" => show_main(app),
                    "scan" => {
                        let h = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = discovery::run(&h).await;
                        });
                    }
                    "quit" => app.exit(0),
                    _ => {}
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            tauri::async_runtime::spawn(health::health_loop(app.handle().clone()));
            tauri::async_runtime::spawn(discovery::discovery_loop(app.handle().clone()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_apps,
            add_app,
            update_app,
            delete_app,
            reorder_apps,
            mark_seen,
            list_ignored,
            unignore,
            get_settings,
            save_settings,
            get_status,
            refresh_status,
            run_discovery,
            get_last_report,
            is_discovering,
            tailscale_devices,
            docker_list,
            docker_action,
            docker_logs,
            docker_stats,
            projects_status,
            project_template,
            github_repo_info,
            project_create,
            project_deploy,
            project_pause,
            project_resume,
            project_get_env,
            project_set_env,
            project_timer_log,
            project_server_doctor,
            project_server_init,
            export_config,
            import_config,
            tabs::tab_open,
            tabs::tab_set_bounds,
            tabs::tab_hide_all,
            tabs::tab_close,
            tabs::tab_navigate,
            tabs::tab_nav,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Homelab Hub");
}
