//! Notificaciones de Windows. Al pulsarlas se abre el hub y se ejecuta una acción en la interfaz
//! (evento `hub-cmd`, p. ej. `{"type":"openApp","id":3}` o `{"type":"view","view":"docker"}`).

use serde_json::Value;
use tauri::AppHandle;

pub fn send(app: &AppHandle, title: impl Into<String>, body: impl Into<String>, action: Option<Value>) {
    let (title, body) = (title.into(), body.into());
    let app = app.clone();
    // Mostrar la notificación puede tardar en Windows: que no frene a quien la lanza.
    tauri::async_runtime::spawn_blocking(move || show(&app, &title, &body, action));
}

#[cfg(windows)]
fn show(app: &AppHandle, title: &str, body: &str, action: Option<Value>) {
    use tauri_winrt_notification::{Duration, Toast};
    // Igual que el plugin de notificaciones: en desarrollo no hay acceso directo registrado con
    // nuestro AppUserModelID, así que se usa el de PowerShell.
    let id = if tauri::is_dev() {
        Toast::POWERSHELL_APP_ID.to_string()
    } else {
        app.config().identifier.clone()
    };
    let h = app.clone();
    let _ = Toast::new(&id)
        .title(title)
        .text1(body)
        .duration(Duration::Short)
        .on_activated(move |_| {
            match &action {
                Some(a) => crate::deeplink::send_cmd(&h, a.clone()),
                None => crate::show_main(&h),
            }
            Ok(())
        })
        .show();
}

#[cfg(not(windows))]
fn show(app: &AppHandle, title: &str, body: &str, _action: Option<Value>) {
    use tauri_plugin_notification::NotificationExt;
    let _ = app.notification().builder().title(title).body(body).show();
}
