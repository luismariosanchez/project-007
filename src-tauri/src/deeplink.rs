//! Enlaces `homelab://` (desde la Jump List, accesos directos, el navegador, Stream Deck…):
//!
//! - `homelab://open/<id o nombre>`: abre una app del inicio
//! - `homelab://search`: buscador global
//! - `homelab://terminal[/<contenedor>]`: terminal del servidor o de un contenedor
//! - `homelab://home|projects|discovery|docker|settings`: ir a una página
//! - `homelab://url?u=<https://…>`: abrir una URL en una pestaña
//!
//! A propósito no hay acciones que cambien nada (reiniciar, parar…): cualquier web podría lanzarlas.

use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use tauri::{AppHandle, Emitter, Manager};
use url::Url;

use crate::{db, defaults::UI_LABEL, launcher, AppState};

pub const SCHEME: &str = "homelab";

/// Atiende los enlaces que llegan con el hub abierto y los que lo arrancaron.
/// En el instalador se registra el esquema; en desarrollo, aquí.
pub fn setup(app: &tauri::App) {
    use tauri_plugin_deep_link::DeepLinkExt;

    let dl = app.deep_link();
    #[cfg(windows)]
    if let Err(e) = dl.register_all() {
        eprintln!("No se pudo registrar homelab://: {e}");
    }
    let h = app.handle().clone();
    dl.on_open_url(move |ev| {
        for u in ev.urls() {
            handle(&h, &u);
        }
    });
    if let Ok(Some(urls)) = dl.get_current() {
        for u in urls {
            handle(app.handle(), &u);
        }
    }
}

/// La interfaz aún no escucha: las órdenes esperan aquí hasta que llame a `ui_ready`.
static UI_READY: AtomicBool = AtomicBool::new(false);
static PENDING: Mutex<Vec<Value>> = Mutex::new(Vec::new());

/// Trae el hub al frente y pide a la interfaz que haga algo (evento `hub-cmd`).
pub fn send_cmd(app: &AppHandle, cmd: Value) {
    crate::show_main(app);
    if UI_READY.load(Ordering::SeqCst) {
        let _ = app.emit_to(UI_LABEL, "hub-cmd", cmd);
    } else {
        PENDING.lock().unwrap().push(cmd);
    }
}

/// La interfaz ya está escuchando: devuelve lo que llegó antes.
#[tauri::command]
pub fn ui_ready() -> Vec<Value> {
    UI_READY.store(true, Ordering::SeqCst);
    std::mem::take(&mut *PENDING.lock().unwrap())
}

fn decode(s: &str) -> String {
    url::form_urlencoded::parse(format!("x={s}").as_bytes())
        .next()
        .map(|(_, v)| v.into_owned())
        .unwrap_or_default()
}

pub fn handle(app: &AppHandle, url: &Url) {
    if url.scheme() != SCHEME {
        return;
    }
    let action = url.host_str().unwrap_or_default().to_lowercase();
    let arg = decode(url.path().trim_matches('/'));
    match action.as_str() {
        "search" => launcher::show(app),
        "open" => {
            let apps = {
                let st = app.state::<AppState>();
                let c = st.db.lock().unwrap();
                db::list(&c).unwrap_or_default()
            };
            let wanted = arg.to_lowercase();
            let found = apps.iter().find(|a| a.id.to_string() == arg).or_else(|| {
                apps.iter().find(|a| {
                    a.name.to_lowercase() == wanted || a.container.as_deref().is_some_and(|c| c.eq_ignore_ascii_case(&arg))
                })
            });
            match found {
                Some(a) => send_cmd(app, json!({ "type": "openApp", "id": a.id })),
                None => send_cmd(app, json!({ "type": "palette" })),
            }
        }
        "terminal" if arg.is_empty() => send_cmd(app, json!({ "type": "terminal" })),
        "terminal" => send_cmd(app, json!({ "type": "terminal", "container": arg })),
        "home" | "projects" | "discovery" | "docker" | "settings" => {
            send_cmd(app, json!({ "type": "view", "view": action }))
        }
        "url" => {
            let target = url
                .query_pairs()
                .find(|(k, _)| k == "u")
                .and_then(|(_, v)| Url::parse(&v).ok())
                .filter(|u| matches!(u.scheme(), "http" | "https"));
            match target {
                Some(u) => send_cmd(app, json!({ "type": "openUrl", "url": u.as_str() })),
                None => crate::show_main(app),
            }
        }
        _ => crate::show_main(app),
    }
}

/// Algún argumento de la línea de órdenes es un enlace `homelab://`.
pub fn has_link(args: &[String]) -> bool {
    args.iter().any(|a| a.to_lowercase().starts_with("homelab:"))
}
