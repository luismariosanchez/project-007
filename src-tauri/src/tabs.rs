//! Pestañas web: cada pestaña es un webview nativo (WebView2) hijo de la ventana principal,
//! colocado encima del área de contenido que reserva la interfaz React.

use serde_json::json;
use tauri::{
    webview::{PageLoadEvent, WebviewBuilder},
    window::WindowBuilder,
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Webview, WebviewUrl,
};

pub const UI_LABEL: &str = "ui";
const TAB_PREFIX: &str = "tab-";

pub fn create_main_window(app: &AppHandle) -> tauri::Result<()> {
    let window = WindowBuilder::new(app, "main")
        .title("Homelab Hub")
        .inner_size(1280.0, 820.0)
        .min_inner_size(900.0, 600.0)
        .center()
        .build()?;
    let size = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
    window.add_child(
        WebviewBuilder::new(UI_LABEL, WebviewUrl::default()).auto_resize(),
        LogicalPosition::new(0.0, 0.0),
        size,
    )?;
    Ok(())
}

fn tab(app: &AppHandle, label: &str) -> Result<Webview, String> {
    app.get_webview(label)
        .ok_or_else(|| format!("La pestaña {label} no existe"))
}

fn check_label(label: &str) -> Result<(), String> {
    if label.starts_with(TAB_PREFIX)
        && label
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        Ok(())
    } else {
        Err("Etiqueta de pestaña no válida".into())
    }
}

fn hide_others(app: &AppHandle, except: Option<&str>) {
    for (label, wv) in app.webviews() {
        if label.starts_with(TAB_PREFIX) && Some(label.as_str()) != except {
            let _ = wv.hide();
        }
    }
}

#[derive(serde::Deserialize, Clone, Copy)]
pub struct Bounds {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Crea (o reutiliza) el webview de una pestaña y lo muestra en `bounds`.
#[tauri::command]
pub async fn tab_open(app: AppHandle, label: String, url: String, bounds: Bounds) -> Result<(), String> {
    check_label(&label)?;
    hide_others(&app, Some(&label));
    if let Some(wv) = app.get_webview(&label) {
        apply_bounds(&wv, bounds)?;
        wv.show().map_err(|e| e.to_string())?;
        let _ = wv.set_focus();
        return Ok(());
    }
    let parsed: url::Url = url.parse().map_err(|_| "URL no válida".to_string())?;
    let window = app.get_window("main").ok_or("Sin ventana principal")?;

    let nav_app = app.clone();
    let nav_label = label.clone();
    let load_app = app.clone();
    let title_app = app.clone();
    let new_app = app.clone();

    let builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed))
        .on_navigation(move |u| {
            let _ = nav_app.emit("tab-navigated", json!({ "label": nav_label, "url": u.as_str() }));
            true
        })
        .on_page_load(move |wv, payload| {
            if matches!(payload.event(), PageLoadEvent::Finished) {
                let _ = load_app.emit(
                    "tab-loaded",
                    json!({ "label": wv.label(), "url": payload.url().as_str() }),
                );
            }
        })
        .on_document_title_changed(move |wv, title| {
            let _ = title_app.emit("tab-title", json!({ "label": wv.label(), "title": title }));
        })
        .on_new_window(move |u, _features| {
            // Los enlaces que abren ventana nueva se abren como pestaña nueva del hub.
            let _ = new_app.emit("tab-new-window", json!({ "url": u.as_str() }));
            tauri::webview::NewWindowResponse::Deny
        });

    let wv = window
        .add_child(
            builder,
            LogicalPosition::new(bounds.x, bounds.y),
            LogicalSize::new(bounds.w.max(1.0), bounds.h.max(1.0)),
        )
        .map_err(|e| e.to_string())?;
    let _ = wv.set_focus();
    Ok(())
}

fn apply_bounds(wv: &Webview, b: Bounds) -> Result<(), String> {
    wv.set_position(LogicalPosition::new(b.x, b.y))
        .map_err(|e| e.to_string())?;
    wv.set_size(LogicalSize::new(b.w.max(1.0), b.h.max(1.0)))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn tab_set_bounds(app: AppHandle, label: String, bounds: Bounds) -> Result<(), String> {
    apply_bounds(&tab(&app, &label)?, bounds)
}

#[tauri::command]
pub async fn tab_hide_all(app: AppHandle) -> Result<(), String> {
    hide_others(&app, None);
    Ok(())
}

#[tauri::command]
pub async fn tab_close(app: AppHandle, label: String) -> Result<(), String> {
    if let Some(wv) = app.get_webview(&label) {
        wv.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn tab_navigate(app: AppHandle, label: String, url: String) -> Result<(), String> {
    let parsed: url::Url = url.parse().map_err(|_| "URL no válida".to_string())?;
    tab(&app, &label)?
        .navigate(parsed)
        .map_err(|e| e.to_string())
}

/// back | forward | reload
#[tauri::command]
pub async fn tab_nav(app: AppHandle, label: String, action: String) -> Result<(), String> {
    let js = match action.as_str() {
        "back" => "history.back()",
        "forward" => "history.forward()",
        "reload" => "location.reload()",
        _ => return Err("Acción no válida".into()),
    };
    tab(&app, &label)?.eval(js).map_err(|e| e.to_string())
}
