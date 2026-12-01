//! Vigilancia de contenedores Docker en segundo plano: caché para la bandeja y la paleta,
//! y avisos cuando un contenedor entra en bucle de reinicios o se cae con error.

use regex::Regex;
use serde_json::json;
use std::{
    collections::{HashMap, HashSet},
    sync::LazyLock,
    time::Duration,
};
use tauri::{AppHandle, Manager};

use crate::{db, defaults, discovery::docker, notify, tray, AppState};
use crate::error::Result;

static EXIT_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"Exited \((\d+)\)").unwrap());

/// Guarda la última lista de contenedores y refresca la bandeja.
pub fn store(app: &AppHandle, list: Option<Vec<docker::Container>>) {
    *app.state::<AppState>().containers.lock().unwrap() = list;
    tray::refresh(app);
}

/// Vuelve a leer los contenedores (p. ej. justo después de reiniciar uno).
pub async fn refresh_now(app: &AppHandle) -> Result<Vec<docker::Container>> {
    let target = crate::commands::ssh_target(&app.state::<AppState>())?;
    let list = docker::list(&target).await?;
    store(app, Some(list.clone()));
    Ok(list)
}

/// Acción sobre un contenedor lanzada desde la bandeja o el buscador global (sin ventana a la vista):
/// el resultado se cuenta con una notificación.
pub async fn container_action(app: &AppHandle, name: &str, action: &str) -> Result<String> {
    let target = crate::commands::ssh_target(&app.state::<AppState>())?;
    let r = docker::action(&target, name, action).await;
    let (done, verb) = match action {
        "restart" => ("reiniciado", "reiniciar"),
        "stop" => ("parado", "parar"),
        _ => ("iniciado", "iniciar"),
    };
    let view = Some(json!({ "type": "view", "view": "docker" }));
    match &r {
        Ok(_) => notify::send(app, format!("{name} {done}"), "Contenedor de Docker", view),
        Err(e) => notify::send(app, format!("No se pudo {verb} {name}"), e.to_string(), view),
    }
    let h = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(defaults::DOCKER_REFRESH_DELAY).await;
        let _ = refresh_now(&h).await;
    });
    r
}

pub async fn docker_loop(app: AppHandle) {
    let mut prev: HashMap<String, String> = HashMap::new();
    let mut restarting: HashSet<String> = HashSet::new();
    loop {
        let settings = {
            let st = app.state::<AppState>();
            let c = st.db.lock().unwrap();
            db::load_settings(&c)
        };
        if settings.ssh_target.trim().is_empty() {
            store(&app, None);
            prev.clear();
        } else if let Ok(list) = refresh_now(&app).await {
            if settings.notify_down {
                alerts(&app, &list, &prev, &mut restarting);
            }
            prev = list.iter().map(|c| (c.name.clone(), c.state.clone())).collect();
        }
        let secs = settings.docker_interval_sec.max(defaults::DOCKER_INTERVAL_SEC_MIN);
        tokio::time::sleep(Duration::from_secs(secs)).await;
    }
}

fn alerts(
    app: &AppHandle,
    list: &[docker::Container],
    prev: &HashMap<String, String>,
    restarting: &mut HashSet<String>,
) {
    let view = || Some(json!({ "type": "view", "view": "docker" }));
    for c in list {
        if c.state == "restarting" {
            if restarting.insert(c.name.clone()) {
                notify::send(app, format!("{} se reinicia en bucle", c.name), c.status.clone(), view());
            }
            continue;
        }
        restarting.remove(&c.name);
        // Se ha parado solo y con error (docker stop deja 0, 137 o 143).
        let was_running = prev.get(&c.name).is_some_and(|s| s == "running");
        if was_running && c.state == "exited" {
            let code: Option<u32> = EXIT_RE
                .captures(&c.status)
                .and_then(|m| m[1].parse().ok());
            if let Some(code) = code.filter(|c| ![0, 137, 143].contains(c)) {
                notify::send(
                    app,
                    format!("{} se ha parado", c.name),
                    format!("Salió con el código {code}. Pulsa para ver los contenedores."),
                    view(),
                );
            }
        }
    }
    restarting.retain(|n| list.iter().any(|c| &c.name == n));
}
