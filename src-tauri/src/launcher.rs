//! Buscador global estilo Spotlight: una ventanita sin bordes que aparece con un atajo
//! de teclado desde cualquier sitio de Windows (aunque el hub esté oculto en la bandeja).

use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub const LABEL: &str = "launcher";
/// Ancho de la tarjeta (520) más el margen transparente para su sombra (12 por lado).
const WIDTH: f64 = 544.0;

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, ev| {
            if ev.state() == ShortcutState::Pressed {
                toggle(app);
            }
        })
        .build()
}

/// Registra el atajo global (vacío = desactivado).
pub fn apply_hotkey(app: &AppHandle, hotkey: &str) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let hk = hotkey.trim();
    if hk.is_empty() {
        return Ok(());
    }
    gs.register(hk)
        .map_err(|e| format!("No se pudo registrar el atajo «{hk}» (¿lo usa otra app?): {e}"))
}

/// Crea la ventana oculta al arrancar para que aparezca al instante.
pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let w = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::default())
        .title("Buscar en Homelab Hub")
        .inner_size(WIDTH, 72.0)
        .decorations(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        // Ventana transparente: la tarjeta redondeada y su sombra las pinta la interfaz.
        .transparent(true)
        .shadow(false)
        .visible(false)
        .focused(false)
        .build()?;
    let h = w.clone();
    w.on_window_event(move |e| {
        if let WindowEvent::Focused(false) = e {
            let _ = h.hide();
        }
    });
    Ok(())
}

pub fn toggle(app: &AppHandle) {
    let Some(w) = app.get_webview_window(LABEL) else { return };
    if w.is_visible().unwrap_or(false) {
        let _ = w.hide();
    } else {
        show(app);
    }
}

/// Muestra el buscador centrado en la pantalla donde está el ratón.
pub fn show(app: &AppHandle) {
    let Some(w) = app.get_webview_window(LABEL) else { return };
    let monitor = app
        .cursor_position()
        .ok()
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| w.primary_monitor().ok().flatten());
    if let Some(m) = monitor {
        let width = (WIDTH * m.scale_factor()) as i32;
        let x = m.position().x + (m.size().width as i32 - width) / 2;
        let y = m.position().y + (m.size().height as f64 * 0.2) as i32;
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    let _ = w.emit_to(LABEL, "launcher-show", ());
    let _ = w.show();
    let _ = w.set_focus();
    // Por si Windows no lo trae al frente a la primera (otra ventana "siempre encima" delante).
    let w2 = w.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(60)).await;
        let _ = w2.set_always_on_top(true);
        let _ = w2.set_focus();
    });
}

#[tauri::command]
pub fn launcher_hide(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.hide();
    }
}

/// La interfaz ajusta la altura de la ventana a la lista de resultados.
#[tauri::command]
pub fn launcher_resize(app: AppHandle, height: f64) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.set_size(LogicalSize::new(WIDTH, height.clamp(80.0, 600.0)));
    }
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    crate::show_main(&app);
}
