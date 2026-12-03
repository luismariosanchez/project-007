//! Pestañas web: cada pestaña es un webview nativo (WebView2) hijo de la ventana principal,
//! colocado encima del área de contenido que reserva la interfaz React.

use serde_json::json;
use tauri::{
    webview::{PageLoadEvent, WebviewBuilder},
    window::WindowBuilder,
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Webview, WebviewUrl,
};

use crate::defaults::UI_LABEL;
use crate::error::{Error, Result};

const TAB_PREFIX: &str = "tab-";

/// Esquema falso con el que las webs avisan al hub de un atajo de teclado: el script inyectado
/// navega a `hubkey://<atajo>` y `on_navigation` cancela esa navegación. Así las webs no
/// necesitan acceso al IPC de Tauri (que les daría poder sobre el servidor).
pub(crate) const KEY_SCHEME: &str = "hubkey";
pub(crate) const KEYS_JS: &str = r#"(() => {
  if (window.top !== window || window.__hubKeys) return;
  window.__hubKeys = true;
  window.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    let cmd = null;
    if (k === 'k' || k === 't') cmd = 'palette';
    else if (k === 'w') cmd = 'close';
    else if (k === 'tab') cmd = e.shiftKey ? 'prev' : 'next';
    else if (k === 'f' && !e.shiftKey) cmd = 'find';
    else if (k === 'l') cmd = 'address';
    if (!cmd) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    try { location.href = 'hubkey://' + cmd; } catch (_) {}
  }, true);
})();"#;

/// Lleva el foco del teclado a la interfaz del hub (fuera del hilo del webview que lo pide).
pub(crate) fn focus_ui(app: &AppHandle) {
    let h = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Some(ui) = h.get_webview(UI_LABEL) {
            let _ = ui.set_focus();
        }
    });
}

#[tauri::command]
pub fn ui_focus(app: AppHandle) {
    focus_ui(&app);
}

/// Busca texto en la página (`window.find`); `back` busca hacia atrás. Texto vacío = quitar selección.
#[tauri::command]
pub async fn tab_find(app: AppHandle, label: String, text: String, back: bool) -> Result<()> {
    let js = if text.is_empty() {
        "window.getSelection && window.getSelection().removeAllRanges()".to_string()
    } else {
        let q = serde_json::to_string(&text)?;
        format!("window.find({q}, false, {back}, true, false, false, false)")
    };
    tab(&app, &label)?.eval(&js).map_err(Error::from)
}

/// `visible = false` al arrancar con Windows: el hub empieza escondido en la bandeja.
pub fn create_main_window(app: &AppHandle, visible: bool) -> tauri::Result<()> {
    let window = WindowBuilder::new(app, "main")
        .title("Homelab Hub")
        .inner_size(1280.0, 820.0)
        .min_inner_size(900.0, 600.0)
        .center()
        .visible(visible)
        .build()?;
    let size = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
    window.add_child(
        // Sin el manejador nativo de arrastre, la interfaz recibe los archivos que se sueltan
        // (p. ej. una imagen en «Cambiar icono»).
        WebviewBuilder::new(UI_LABEL, WebviewUrl::default())
            .auto_resize()
            .disable_drag_drop_handler(),
        LogicalPosition::new(0.0, 0.0),
        size,
    )?;
    Ok(())
}

fn tab(app: &AppHandle, label: &str) -> Result<Webview> {
    app.get_webview(label)
        .ok_or_else(|| Error::Other(format!("La pestaña {label} no existe")))
}

fn check_label(label: &str) -> Result<()> {
    if label.starts_with(TAB_PREFIX)
        && label
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        Ok(())
    } else {
        Err(Error::validation("Etiqueta de pestaña no válida"))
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
pub async fn tab_open(app: AppHandle, label: String, url: String, bounds: Bounds) -> Result<()> {
    check_label(&label)?;
    hide_others(&app, Some(&label));
    if let Some(wv) = app.get_webview(&label) {
        apply_bounds(&wv, bounds)?;
        wv.show()?;
        let _ = wv.set_focus();
        return Ok(());
    }
    let parsed = crate::util::web_url(&url)?;
    let window = app.get_window("main").ok_or("Sin ventana principal")?;

    let nav_app = app.clone();
    let nav_label = label.clone();
    let load_app = app.clone();
    let title_app = app.clone();
    let new_app = app.clone();

    let builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed))
        .initialization_script(KEYS_JS)
        .on_navigation(move |u| {
            if u.scheme() == KEY_SCHEME {
                // Atajo pulsado dentro de la web: lo ejecuta la interfaz del hub.
                let key = u.host_str().unwrap_or_default().to_string();
                if matches!(key.as_str(), "palette" | "find" | "address") {
                    focus_ui(&nav_app);
                }
                let _ = nav_app.emit_to(UI_LABEL, "hub-key", json!({ "label": nav_label, "key": key }));
                return false;
            }
            if u.scheme() == "file" {
                return false;
            }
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
            if crate::util::is_web_scheme(u.scheme()) {
                let _ = new_app.emit("tab-new-window", json!({ "url": u.as_str() }));
            }
            tauri::webview::NewWindowResponse::Deny
        });

    let wv = window
        .add_child(
            builder,
            LogicalPosition::new(bounds.x, bounds.y),
            LogicalSize::new(bounds.w.max(1.0), bounds.h.max(1.0)),
        )?;
    let _ = wv.set_focus();
    Ok(())
}

fn apply_bounds(wv: &Webview, b: Bounds) -> Result<()> {
    wv.set_position(LogicalPosition::new(b.x, b.y))?;
    wv.set_size(LogicalSize::new(b.w.max(1.0), b.h.max(1.0)))
        .map_err(Error::from)
}

#[tauri::command]
pub async fn tab_set_bounds(app: AppHandle, label: String, bounds: Bounds) -> Result<()> {
    apply_bounds(&tab(&app, &label)?, bounds)
}

#[tauri::command]
pub async fn tab_hide_all(app: AppHandle) -> Result<()> {
    hide_others(&app, None);
    Ok(())
}

#[tauri::command]
pub async fn tab_close(app: AppHandle, label: String) -> Result<()> {
    if let Some(wv) = app.get_webview(&label) {
        wv.close()?;
    }
    Ok(())
}

#[tauri::command]
pub async fn tab_navigate(app: AppHandle, label: String, url: String) -> Result<()> {
    let parsed = crate::util::web_url(&url)?;
    tab(&app, &label)?
        .navigate(parsed)
        .map_err(Error::from)
}

/// back | forward | reload
#[tauri::command]
pub async fn tab_nav(app: AppHandle, label: String, action: String) -> Result<()> {
    let js = match action.as_str() {
        "back" => "history.back()",
        "forward" => "history.forward()",
        "reload" => "location.reload()",
        _ => return Err(Error::validation("Acción no válida")),
    };
    tab(&app, &label)?.eval(js).map_err(Error::from)
}
