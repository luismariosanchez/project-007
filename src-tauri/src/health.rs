use serde::Serialize;
use serde_json::json;
use std::{
    collections::{HashMap, HashSet},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};

use crate::{db, defaults, notify, tray, util, AppState};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppStatus {
    pub online: bool,
    pub latency_ms: Option<u64>,
    pub code: Option<u16>,
    pub checked_at: i64,
}

/// Memoria entre comprobaciones para avisar solo de cambios reales.
#[derive(Default)]
pub struct Memory {
    /// Fallos seguidos por app.
    fails: HashMap<i64, u32>,
    /// Apps que han respondido alguna vez en esta sesión (las que están muertas de siempre no avisan).
    seen_up: HashSet<i64>,
    /// Apps de las que ya se avisó que estaban caídas.
    alerted: HashSet<i64>,
}

/// Fallos seguidos antes de avisar (evita falsas alarmas por un corte puntual).
const FAILS_TO_ALERT: u32 = 2;

async fn probe(client: &reqwest::Client, url: &str) -> AppStatus {
    let t = Instant::now();
    match client.get(url).send().await {
        Ok(r) => AppStatus {
            online: true,
            latency_ms: Some(t.elapsed().as_millis() as u64),
            code: Some(r.status().as_u16()),
            checked_at: util::now(),
        },
        Err(_) => AppStatus { online: false, latency_ms: None, code: None, checked_at: util::now() },
    }
}

pub async fn check_all(app: &AppHandle) {
    let apps = {
        let st = app.state::<AppState>();
        let c = st.db.lock().unwrap();
        db::list(&c).unwrap_or_default()
    };
    let client = util::http_client(defaults::HEALTH_HTTP_TIMEOUT_SEC);
    let results = futures::future::join_all(apps.iter().map(|a| {
        let client = client.clone();
        async move { (a.id, probe(&client, &a.url).await) }
    }))
    .await;
    let map: HashMap<i64, AppStatus> = results.into_iter().collect();
    {
        let st = app.state::<AppState>();
        *st.status.lock().unwrap() = map.clone();
    }
    let _ = app.emit("status", &map);
    alert_changes(app, &apps, &map);
    tray::refresh(app);
}

fn alert_changes(app: &AppHandle, apps: &[db::AppEntry], map: &HashMap<i64, AppStatus>) {
    let st = app.state::<AppState>();
    let enabled = db::load_settings(&st.db.lock().unwrap()).notify_down;
    let (mut down, mut back) = (vec![], vec![]);
    {
        let mut m = st.health_mem.lock().unwrap();
        for a in apps {
            let Some(s) = map.get(&a.id) else { continue };
            if s.online {
                m.fails.remove(&a.id);
                m.seen_up.insert(a.id);
                if m.alerted.remove(&a.id) {
                    back.push(a);
                }
            } else {
                let f = m.fails.entry(a.id).or_insert(0);
                *f += 1;
                if *f >= FAILS_TO_ALERT && m.seen_up.contains(&a.id) && m.alerted.insert(a.id) {
                    down.push(a);
                }
            }
        }
    }
    if !enabled {
        return;
    }
    let names = |l: &[&db::AppEntry]| l.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", ");
    match down.as_slice() {
        [] => {}
        [a] => notify::send(
            app,
            format!("{} no responde", a.name),
            "Pulsa para abrirla en el hub.",
            Some(json!({ "type": "openApp", "id": a.id })),
        ),
        many => notify::send(
            app,
            format!("{} servicios no responden", many.len()),
            names(many),
            Some(json!({ "type": "view", "view": "home" })),
        ),
    }
    match back.as_slice() {
        [] => {}
        [a] => notify::send(
            app,
            format!("{} vuelve a estar en línea", a.name),
            "Pulsa para abrirla.",
            Some(json!({ "type": "openApp", "id": a.id })),
        ),
        many => notify::send(app, format!("{} servicios vuelven a estar en línea", many.len()), names(many), None),
    }
}

pub async fn health_loop(app: AppHandle) {
    loop {
        check_all(&app).await;
        let secs = {
            let st = app.state::<AppState>();
            let c = st.db.lock().unwrap();
            db::load_settings(&c).health_interval_sec.max(defaults::HEALTH_INTERVAL_SEC_MIN)
        };
        tokio::time::sleep(Duration::from_secs(secs)).await;
    }
}
