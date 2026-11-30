use serde::Serialize;
use std::{collections::HashMap, time::{Duration, Instant}};
use tauri::{AppHandle, Emitter, Manager};

use crate::{db, util, AppState};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppStatus {
    pub online: bool,
    pub latency_ms: Option<u64>,
    pub code: Option<u16>,
    pub checked_at: i64,
}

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
    let client = util::http_client(6);
    let results = futures::future::join_all(apps.into_iter().map(|a| {
        let client = client.clone();
        async move { (a.id, probe(&client, &a.url).await) }
    }))
    .await;
    let map: HashMap<i64, AppStatus> = results.into_iter().collect();
    {
        let st = app.state::<AppState>();
        *st.status.lock().unwrap() = map.clone();
    }
    let _ = app.emit("status", map);
}

pub async fn health_loop(app: AppHandle) {
    loop {
        check_all(&app).await;
        let secs = {
            let st = app.state::<AppState>();
            let c = st.db.lock().unwrap();
            db::load_settings(&c).health_interval_sec.max(10)
        };
        tokio::time::sleep(Duration::from_secs(secs)).await;
    }
}
