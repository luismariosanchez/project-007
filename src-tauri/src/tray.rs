//! Icono de la bandeja "vivo": estado de las apps, contenedores con acciones rápidas
//! y un punto rojo en el icono cuando algo no responde.

use serde_json::json;
use std::sync::Mutex;
use tauri::{
    image::Image,
    menu::{IconMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Wry,
};

use crate::{db, discovery, launcher, monitor, winshell, AppState};

const ID: &str = "tray";
const MAX_APPS: usize = 12;
const MAX_CONTAINERS: usize = 30;

/// Firma del último menú construido: no se reconstruye si nada ha cambiado.
static LAST: Mutex<String> = Mutex::new(String::new());

pub fn init(app: &AppHandle) -> tauri::Result<()> {
    let mut tray = TrayIconBuilder::with_id(ID)
        .tooltip("Homelab Hub")
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                crate::show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    app.on_menu_event(|app, e| on_menu(app, e.id.as_ref()));
    refresh(app);
    Ok(())
}

use crate::deeplink::send_cmd;

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "show" => crate::show_main(app),
        "launcher" => launcher::show(app),
        "scan" => {
            let h = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = discovery::run(&h).await;
            });
        }
        "docker" => send_cmd(app, json!({ "type": "view", "view": "docker" })),
        "server-term" => send_cmd(app, json!({ "type": "terminal" })),
        "quit" => app.exit(0),
        _ => {
            if let Some(n) = id.strip_prefix("app:").and_then(|n| n.parse::<i64>().ok()) {
                send_cmd(app, json!({ "type": "openApp", "id": n }));
            } else if let Some(name) = id.strip_prefix("term:") {
                send_cmd(app, json!({ "type": "terminal", "container": name }));
            } else if let Some(rest) = id.strip_prefix("dk:") {
                if let Some((action, name)) = rest.split_once(':') {
                    let (h, action, name) = (app.clone(), action.to_string(), name.to_string());
                    tauri::async_runtime::spawn(async move {
                        let _ = monitor::container_action(&h, &name, &action).await;
                    });
                }
            }
        }
    }
}

/// Círculo de color de 16×16 para los elementos del menú.
fn dot(rgb: [u8; 3]) -> Image<'static> {
    const S: usize = 16;
    let mut px = vec![0u8; S * S * 4];
    for y in 0..S {
        for x in 0..S {
            let (dx, dy) = (x as f32 - 7.5, y as f32 - 7.5);
            let a = (5.0 - (dx * dx + dy * dy).sqrt()).clamp(0.0, 1.0);
            let i = (y * S + x) * 4;
            px[i..i + 4].copy_from_slice(&[rgb[0], rgb[1], rgb[2], (a * 255.0) as u8]);
        }
    }
    Image::new_owned(px, S as u32, S as u32)
}

const GREEN: [u8; 3] = [34, 197, 94];
const RED: [u8; 3] = [239, 68, 68];
const GRAY: [u8; 3] = [148, 163, 184];
const AMBER: [u8; 3] = [245, 158, 11];

/// Icono de la app con un punto rojo en la esquina inferior derecha.
fn alert_icon(base: &Image<'_>) -> Image<'static> {
    let (w, h) = (base.width() as usize, base.height() as usize);
    let mut px = base.rgba().to_vec();
    let r = w.min(h) as f32 * 0.24;
    let (cx, cy) = (w as f32 - r - 0.5, h as f32 - r - 0.5);
    for y in 0..h {
        for x in 0..w {
            let d = ((x as f32 - cx).powi(2) + (y as f32 - cy).powi(2)).sqrt();
            let i = (y * w + x) * 4;
            if d <= r {
                let a = (r - d).clamp(0.0, 1.0);
                for (k, c) in RED.iter().enumerate() {
                    px[i + k] = (*c as f32 * a + px[i + k] as f32 * (1.0 - a)) as u8;
                }
                px[i + 3] = 255;
            } else if d <= r + w as f32 * 0.06 {
                // Aro transparente para separar el punto del icono.
                px[i + 3] = 0;
            }
        }
    }
    Image::new_owned(px, w as u32, h as u32)
}

/// Reconstruye el menú, el icono y el texto de la bandeja con el estado actual.
pub fn refresh(app: &AppHandle) {
    if let Err(e) = try_refresh(app) {
        eprintln!("bandeja: {e}");
    }
}

fn try_refresh(app: &AppHandle) -> tauri::Result<()> {
    let st = app.state::<AppState>();
    let (apps, settings) = {
        let c = st.db.lock().unwrap();
        (db::list(&c).unwrap_or_default(), db::load_settings(&c))
    };
    let status = st.status.lock().unwrap().clone();
    let containers = st.containers.lock().unwrap().clone();
    let ssh = !settings.ssh_target.trim().is_empty();

    let checked = apps.iter().filter(|a| status.contains_key(&a.id)).count();
    let down: Vec<_> = apps.iter().filter(|a| status.get(&a.id).is_some_and(|s| !s.online)).collect();

    // Favoritas y las que no responden; si no hay ninguna, las primeras.
    let mut shown: Vec<_> = apps
        .iter()
        .filter(|a| a.pinned || status.get(&a.id).is_some_and(|s| !s.online))
        .collect();
    if shown.is_empty() {
        shown = apps.iter().take(8).collect();
    }
    shown.truncate(MAX_APPS);

    let app_line = |a: &db::AppEntry| match status.get(&a.id) {
        Some(s) if s.online => (format!("{}\t{} ms", a.name, s.latency_ms.unwrap_or(0)), GREEN),
        Some(_) => (format!("{}\tsin respuesta", a.name), RED),
        None => (a.name.clone(), GRAY),
    };
    let ctr_line = |c: &docker::Container| {
        let (mark, color) = match c.state.as_str() {
            "running" => ("▶", GREEN),
            "restarting" => ("⟳", AMBER),
            _ => ("■", GRAY),
        };
        (format!("{mark}  {}", c.name), c.state.clone(), color)
    };

    let header = if apps.is_empty() {
        "Aún no hay apps".to_string()
    } else if checked == 0 {
        "Comprobando estado…".to_string()
    } else if down.is_empty() {
        format!("Todo en línea ({})", apps.len())
    } else {
        format!("{} de {} sin responder", down.len(), apps.len())
    };

    // Barra de tareas: insignia con las caídas y Jump List con las favoritas.
    winshell::set_badge(app, down.len());
    let item = |title: &str, link: &str| winshell::JumpItem { title: title.into(), link: link.into() };
    winshell::update_jump_list(
        vec![
            item("Buscar…", "homelab://search"),
            item("Terminal del servidor", "homelab://terminal"),
            item("Contenedores Docker", "homelab://docker"),
            item("Proyectos", "homelab://projects"),
        ],
        apps.iter()
            .filter(|a| a.pinned)
            .take(10)
            .map(|a| item(&a.name, &format!("homelab://open/{}", a.id)))
            .collect(),
    );

    // Firma para no rehacer el menú si se ve igual.
    let mut sig = format!("{header}|{}|{ssh}|", settings.global_hotkey);
    for a in &shown {
        let (t, c) = app_line(a);
        sig += &format!("{}:{t}:{c:?};", a.id);
    }
    if let Some(list) = &containers {
        for c in list.iter().take(MAX_CONTAINERS) {
            sig += &format!("{:?};", ctr_line(c));
        }
    }
    {
        let mut last = LAST.lock().unwrap();
        if *last == sig {
            return Ok(());
        }
        *last = sig;
    }

    let mut items: Vec<Box<dyn IsMenuItem<Wry>>> = vec![];
    items.push(Box::new(MenuItem::with_id(app, "show", "Abrir Homelab Hub", true, None::<&str>)?));
    let search = if settings.global_hotkey.trim().is_empty() {
        "Buscar…".to_string()
    } else {
        format!("Buscar…\t{}", settings.global_hotkey.trim())
    };
    items.push(Box::new(MenuItem::with_id(app, "launcher", search, true, None::<&str>)?));
    items.push(Box::new(PredefinedMenuItem::separator(app)?));
    items.push(Box::new(MenuItem::with_id(app, "header", &header, false, None::<&str>)?));
    for a in &shown {
        let (text, color) = app_line(a);
        items.push(Box::new(IconMenuItem::with_id(app, format!("app:{}", a.id), text, true, Some(dot(color)), None::<&str>)?));
    }
    items.push(Box::new(PredefinedMenuItem::separator(app)?));

    // Submenú de Docker.
    let docker_menu = if !ssh {
        Submenu::with_items(app, "Docker", true, &[&MenuItem::with_id(app, "docker", "Configurar SSH en Ajustes…", true, None::<&str>)?])?
    } else {
        let mut sub: Vec<Box<dyn IsMenuItem<Wry>>> = vec![];
        match &containers {
            None => sub.push(Box::new(MenuItem::with_id(app, "loading", "Cargando…", false, None::<&str>)?)),
            Some(list) => {
                for c in list.iter().take(MAX_CONTAINERS) {
                    let (text, state, _) = ctr_line(c);
                    let n = &c.name;
                    let mut acts: Vec<MenuItem<Wry>> = vec![];
                    if state == "running" || state == "restarting" {
                        acts.push(MenuItem::with_id(app, format!("dk:restart:{n}"), "Reiniciar", true, None::<&str>)?);
                        acts.push(MenuItem::with_id(app, format!("dk:stop:{n}"), "Parar", true, None::<&str>)?);
                        acts.push(MenuItem::with_id(app, format!("term:{n}"), "Abrir terminal", state == "running", None::<&str>)?);
                    } else {
                        acts.push(MenuItem::with_id(app, format!("dk:start:{n}"), "Iniciar", true, None::<&str>)?);
                    }
                    let refs: Vec<&dyn IsMenuItem<Wry>> = acts.iter().map(|m| m as &dyn IsMenuItem<Wry>).collect();
                    sub.push(Box::new(Submenu::with_items(app, text, true, &refs)?));
                }
                if list.is_empty() {
                    sub.push(Box::new(MenuItem::with_id(app, "none", "Sin contenedores", false, None::<&str>)?));
                }
            }
        }
        sub.push(Box::new(PredefinedMenuItem::separator(app)?));
        sub.push(Box::new(MenuItem::with_id(app, "server-term", "Terminal del servidor", true, None::<&str>)?));
        sub.push(Box::new(MenuItem::with_id(app, "docker", "Abrir la página de Docker", true, None::<&str>)?));
        let refs: Vec<&dyn IsMenuItem<Wry>> = sub.iter().map(|b| b.as_ref()).collect();
        let running = containers.as_ref().map(|l| l.iter().filter(|c| c.state == "running").count());
        let title = match (&containers, running) {
            (Some(l), Some(r)) => format!("Docker ({r}/{})", l.len()),
            _ => "Docker".into(),
        };
        Submenu::with_items(app, title, true, &refs)?
    };
    items.push(Box::new(docker_menu));
    items.push(Box::new(MenuItem::with_id(app, "scan", "Buscar servicios ahora", true, None::<&str>)?));
    items.push(Box::new(PredefinedMenuItem::separator(app)?));
    items.push(Box::new(MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?));

    let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|b| b.as_ref()).collect();
    let menu = Menu::with_items(app, &refs)?;

    if let Some(tray) = app.tray_by_id(ID) {
        tray.set_menu(Some(menu))?;
        let mut tip = format!("Homelab Hub · {header}");
        if let Some(l) = &containers {
            tip += &format!(" · {} contenedores", l.len());
        }
        tray.set_tooltip(Some(tip))?;
        if let Some(base) = app.default_window_icon() {
            let icon = if down.is_empty() { base.clone().to_owned() } else { alert_icon(base) };
            tray.set_icon(Some(icon))?;
        }
    }
    Ok(())
}

use crate::discovery::docker;
