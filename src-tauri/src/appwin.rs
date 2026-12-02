//! Cada app en su propia ventana, sin el hub alrededor.
//!
//! La ventana (`appwin-<clave>`) no tiene marco del sistema y lleva dos webviews hijos:
//! - `appbar-<clave>`: la barra de 40 px, que es la propia interfaz del hub (con IPC).
//! - `appweb-<clave>`: la web de la app, sin acceso al IPC (como las pestañas).
//!
//! La clave es el id de la app, o `u<n>` para direcciones sueltas. Al ser estable por app,
//! el plugin de estado de ventanas recuerda el tamaño y la posición de cada una.

use std::{
    collections::{HashMap, HashSet},
    sync::{
        atomic::{AtomicU32, Ordering},
        LazyLock,
    },
};

use parking_lot::Mutex;
use serde_json::json;
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder},
    window::WindowBuilder,
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, Window, WindowEvent,
};

use crate::defaults::UI_LABEL;
use crate::error::{Error, Result};
use crate::tabs::{KEYS_JS, KEY_SCHEME};

const WIN_PREFIX: &str = "appwin-";
const BAR_PREFIX: &str = "appbar-";
const WEB_PREFIX: &str = "appweb-";
/// Alto de la barra superior de la ventana (en píxeles lógicos).
const BAR_H: f64 = 40.0;

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WinInfo {
    app_id: Option<i64>,
    title: String,
    url: String,
}

/// Datos de cada ventana abierta, por clave. Los pide la barra al arrancar.
static WINDOWS: LazyLock<Mutex<HashMap<String, WinInfo>>> = LazyLock::new(Default::default);
static NEXT_URL_KEY: AtomicU32 = AtomicU32::new(1);

fn key_from(label: &str, prefix: &str) -> Result<String> {
    label
        .strip_prefix(prefix)
        .map(str::to_string)
        .ok_or_else(|| Error::validation("Ventana no válida"))
}

/// Ventanas cuya barra está desplegada (menú abierto): la barra, transparente, tapa toda la
/// ventana para que el menú pueda salir por encima de la web.
static EXPANDED: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default);

/// Coloca la barra arriba y la web debajo ocupando el resto de la ventana.
fn layout(app: &AppHandle, window: &Window, key: &str) {
    let Ok(size) = window.inner_size() else { return };
    let Ok(scale) = window.scale_factor() else { return };
    let size = size.to_logical::<f64>(scale);
    if let Some(bar) = app.get_webview(&format!("{BAR_PREFIX}{key}")) {
        let h = if EXPANDED.lock().contains(key) { size.height } else { BAR_H };
        let _ = bar.set_position(LogicalPosition::new(0.0, 0.0));
        let _ = bar.set_size(LogicalSize::new(size.width, h));
    }
    if let Some(web) = app.get_webview(&format!("{WEB_PREFIX}{key}")) {
        let _ = web.set_position(LogicalPosition::new(0.0, BAR_H));
        let _ = web.set_size(LogicalSize::new(size.width, (size.height - BAR_H).max(1.0)));
    }
}

/// Abre la app en su ventana, o la trae al frente si ya estaba abierta.
#[tauri::command]
pub async fn app_window_open(app: AppHandle, app_id: Option<i64>, url: String, title: String) -> Result<()> {
    let key = match app_id {
        Some(id) => id.to_string(),
        None => format!("u{}", NEXT_URL_KEY.fetch_add(1, Ordering::Relaxed)),
    };
    let win_label = format!("{WIN_PREFIX}{key}");
    if let Some(w) = app.get_window(&win_label) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    let parsed = crate::util::web_url(&url)?;
    WINDOWS.lock().insert(key.clone(), WinInfo { app_id, title: title.clone(), url: url.clone() });

    let window = WindowBuilder::new(&app, &win_label)
        .title(&title)
        .inner_size(1200.0, 800.0)
        .min_inner_size(480.0, 320.0)
        .decorations(false)
        .shadow(true)
        .center()
        .build()?;

    let size = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
    let bar_label = format!("{BAR_PREFIX}{key}");
    let web_label = format!("{WEB_PREFIX}{key}");

    let (nav_app, nav_bar, nav_win) = (app.clone(), bar_label.clone(), win_label.clone());
    let (load_app, load_bar) = (app.clone(), bar_label.clone());
    let (title_app, title_bar) = (app.clone(), bar_label.clone());
    let new_app = app.clone();
    let web = WebviewBuilder::new(&web_label, WebviewUrl::External(parsed))
        .initialization_script(KEYS_JS)
        .on_navigation(move |u| {
            if u.scheme() == KEY_SCHEME {
                // Atajos pulsados dentro de la web.
                match u.host_str().unwrap_or_default() {
                    "close" => {
                        if let Some(w) = nav_app.get_window(&nav_win) {
                            let _ = w.close();
                        }
                    }
                    "palette" => {
                        crate::show_main(&nav_app);
                        crate::tabs::focus_ui(&nav_app);
                        let _ = nav_app.emit_to(UI_LABEL, "hub-cmd", json!({ "type": "palette" }));
                    }
                    "find" => {
                        let _ = nav_app.emit_to(nav_bar.as_str(), "appweb-find", ());
                    }
                    _ => {}
                }
                return false;
            }
            if u.scheme() == "file" {
                return false;
            }
            let _ = nav_app.emit_to(nav_bar.as_str(), "appweb-url", u.as_str());
            true
        })
        .on_page_load(move |_wv, payload| {
            let loading = matches!(payload.event(), PageLoadEvent::Started);
            let _ = load_app.emit_to(load_bar.as_str(), "appweb-loading", loading);
            if !loading {
                let _ = load_app.emit_to(load_bar.as_str(), "appweb-url", payload.url().as_str());
            }
        })
        .on_document_title_changed(move |_wv, t| {
            let _ = title_app.emit_to(title_bar.as_str(), "appweb-title", t);
        })
        .on_new_window(move |u, _features| {
            // Los enlaces que piden ventana nueva los abre el hub (en otra ventana o pestaña).
            if crate::util::is_web_scheme(u.scheme()) {
                let _ = new_app.emit_to(UI_LABEL, "tab-new-window", json!({ "url": u.as_str() }));
            }
            NewWindowResponse::Deny
        });
    let web = window.add_child(
        web,
        LogicalPosition::new(0.0, BAR_H),
        LogicalSize::new(size.width, (size.height - BAR_H).max(1.0)),
    )?;
    // La barra se añade después para quedar por encima de la web: así, transparente y
    // estirada, su menú puede salir por encima de la página.
    window.add_child(
        WebviewBuilder::new(&bar_label, WebviewUrl::default()).transparent(true),
        LogicalPosition::new(0.0, 0.0),
        LogicalSize::new(size.width, BAR_H),
    )?;
    let _ = web.set_focus();

    let (ev_app, ev_win, ev_key) = (app.clone(), window.clone(), key.clone());
    window.on_window_event(move |e| match e {
        WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => layout(&ev_app, &ev_win, &ev_key),
        WindowEvent::Destroyed => {
            WINDOWS.lock().remove(&ev_key);
            EXPANDED.lock().remove(&ev_key);
            let _ = ev_app.emit_to(UI_LABEL, "appwin-closed", json!({ "appId": app_id }));
        }
        _ => {}
    });
    // El plugin de estado puede haber cambiado el tamaño al crearla: recolocar.
    layout(&app, &window, &key);
    let _ = app.emit_to(UI_LABEL, "appwin-opened", json!({ "appId": app_id }));
    Ok(())
}

/// Lo que la barra necesita saber de su ventana (la pide al arrancar).
#[tauri::command]
pub fn app_window_info(label: String) -> Result<WinInfo> {
    let key = key_from(&label, BAR_PREFIX)?;
    WINDOWS
        .lock()
        .get(&key)
        .cloned()
        .ok_or_else(|| Error::Other("Ventana cerrada".into()))
}

/// Ids de las apps que tienen su ventana abierta.
#[tauri::command]
pub fn app_window_list() -> Vec<i64> {
    WINDOWS.lock().values().filter_map(|w| w.app_id).collect()
}

/// Despliega la barra sobre toda la ventana (menú abierto) o la devuelve a sus 40 px.
#[tauri::command]
pub async fn app_bar_expand(app: AppHandle, label: String, expanded: bool) -> Result<()> {
    let key = key_from(&label, BAR_PREFIX)?;
    let window = app
        .get_window(&format!("{WIN_PREFIX}{key}"))
        .ok_or_else(|| Error::Other("Ventana cerrada".into()))?;
    if expanded {
        EXPANDED.lock().insert(key.clone());
    } else {
        EXPANDED.lock().remove(&key);
        // Al cerrar el menú, el teclado vuelve a la web.
        if let Some(web) = app.get_webview(&format!("{WEB_PREFIX}{key}")) {
            let _ = web.set_focus();
        }
    }
    layout(&app, &window, &key);
    Ok(())
}

/// Zoom de la web de la ventana (1.0 = 100 %).
#[tauri::command]
pub async fn app_window_zoom(app: AppHandle, label: String, scale: f64) -> Result<()> {
    let key = key_from(&label, BAR_PREFIX)?;
    let web = app
        .get_webview(&format!("{WEB_PREFIX}{key}"))
        .ok_or_else(|| Error::Other("Ventana cerrada".into()))?;
    web.set_zoom(scale.clamp(0.3, 3.0)).map_err(Error::from)
}
