mod appwin;
mod commands;
mod db;
mod defaults;
mod deeplink;
mod discovery;
mod error;
mod files;
mod health;
mod launcher;
mod monitor;
mod notify;
mod projects;
mod ssh;
mod tabs;
mod terminal;
mod tray;
mod updater;
mod util;
mod winshell;

use parking_lot::{Mutex, RwLock};
use std::{
    collections::HashMap,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{App, AppHandle, Manager, WindowEvent};

use commands::desktop;
use db::Settings;
use discovery::{docker, Report};

// parking_lot: sus mutex no se envenenan, así que un pánico en un hilo no tumba la app
// (el perfil release usa `panic = "abort"`).
pub struct AppState {
    pub db: Mutex<rusqlite::Connection>,
    /// Copia en memoria de los ajustes: se leen en cada vuelta de los bucles y en cada comando.
    settings: RwLock<Settings>,
    pub status: Mutex<HashMap<i64, health::AppStatus>>,
    pub last_report: Mutex<Option<Report>>,
    pub discovering: AtomicBool,
    pub health_mem: Mutex<health::Memory>,
    /// Última lista de contenedores leída (None = sin SSH o aún sin leer).
    pub containers: Mutex<Option<Vec<docker::Container>>>,
}

impl AppState {
    /// Los ajustes actuales (copia).
    pub fn settings(&self) -> Settings {
        self.settings.read().clone()
    }

    /// Guarda los ajustes en la base de datos y actualiza la copia en memoria.
    pub fn save_settings(&self, s: Settings) -> error::Result<()> {
        db::save_settings(&self.db.lock(), &s)?;
        *self.settings.write() = s;
        Ok(())
    }

}

pub(crate) fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Solo se explica una vez por sesión que cerrar la ventana no cierra la app.
static HIDE_TIP_SHOWN: AtomicBool = AtomicBool::new(false);

/// Cerrar la ventana la esconde en la bandeja: el hub sigue vigilando y el atajo global sigue vivo.
fn setup_main_window(app: &App) {
    let Some(w) = app.get_window("main") else { return };
    let (win, h) = (w.clone(), app.handle().clone());
    w.on_window_event(move |e| {
        if let WindowEvent::CloseRequested { api, .. } = e {
            api.prevent_close();
            let _ = win.hide();
            if !HIDE_TIP_SHOWN.swap(true, Ordering::SeqCst) {
                let hk = h.state::<AppState>().settings().global_hotkey;
                let body = if hk.trim().is_empty() {
                    "Sigue vigilando tus servicios. Para salir, usa «Salir» en el icono de la bandeja.".to_string()
                } else {
                    format!("Sigue vigilando tus servicios. Pulsa {} para buscar, o «Salir» en la bandeja para cerrarlo.", hk.trim())
                };
                notify::send(&h, "Homelab Hub sigue en la bandeja", body, None);
            }
        }
    });
}

pub fn run() {
    use tauri_plugin_window_state::StateFlags;

    tauri::Builder::default()
        // Tiene que ir el primero: si el hub ya está abierto, la segunda copia le pasa sus
        // argumentos (p. ej. un enlace homelab:// de la Jump List) y se cierra.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if !deeplink::has_link(&argv) {
                show_main(app);
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // Visibilidad no: si se cerró escondido en la bandeja, que no vuelva a abrir oculto.
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .with_denylist(&[launcher::LABEL])
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![desktop::AUTOSTART_ARG]),
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(launcher::plugin())
        .manage(terminal::Terms::default())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = db::open(&dir.join("hub.db"))?;
            let settings = db::load_settings(&conn);
            app.manage(AppState {
                db: Mutex::new(conn),
                settings: RwLock::new(settings.clone()),
                status: Mutex::new(HashMap::new()),
                last_report: Mutex::new(None),
                discovering: AtomicBool::new(false),
                health_mem: Mutex::new(health::Memory::default()),
                containers: Mutex::new(None),
            });

            let args: Vec<String> = std::env::args().collect();
            let start_hidden = args.iter().any(|a| a == desktop::AUTOSTART_ARG) || deeplink::has_link(&args);
            tabs::create_main_window(app.handle(), !start_hidden)?;
            setup_main_window(app);
            launcher::create(app.handle())?;
            if let Err(e) = launcher::apply_hotkey(app.handle(), &settings.global_hotkey) {
                eprintln!("{e}");
            }
            tray::init(app.handle())?;

            deeplink::setup(app);

            tauri::async_runtime::spawn(health::health_loop(app.handle().clone()));
            tauri::async_runtime::spawn(discovery::discovery_loop(app.handle().clone()));
            tauri::async_runtime::spawn(monitor::docker_loop(app.handle().clone()));
            tauri::async_runtime::spawn(updater::update_loop(app.handle().clone()));
            Ok(())
        })
        .invoke_handler(commands::handler())
        .run(tauri::generate_context!())
        .expect("error al iniciar Homelab Hub");
}
