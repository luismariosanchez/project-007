//! Descubrimiento automático: Docker (SSH) + escaneo de puertos de los equipos del tailnet.

pub mod docker;
pub mod enrich;
pub mod scanner;
pub mod tailscale;

use futures::StreamExt;
use serde::Serialize;
use serde_json::json;
use std::{collections::HashSet, sync::atomic::Ordering, time::Duration};
use tauri::{AppHandle, Emitter, Manager};

use crate::{
    db::{self, NewApp, Settings},
    defaults, health, notify,
    util::{self, origin_key, prettify},
    AppState,
};
use tailscale::Device;
use crate::error::Result;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub app: NewApp,
    /// new | existing | ignored | available
    pub state: String,
    pub device: String,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub started_at: i64,
    pub finished_at: i64,
    pub devices: Vec<Device>,
    pub containers: usize,
    pub scanned_hosts: Vec<String>,
    pub found: Vec<Found>,
    pub added: usize,
    pub errors: Vec<String>,
}

struct Candidate {
    app: NewApp,
    device: String,
    html: String,
}

fn host_port(url: &str) -> (Option<String>, Option<i64>) {
    match url::Url::parse(url) {
        Ok(u) => (
            u.host_str().map(|h| h.to_string()),
            u.port_or_known_default().map(|p| p as i64),
        ),
        Err(_) => (None, None),
    }
}

fn eq(a: &str, b: &str) -> bool {
    a.eq_ignore_ascii_case(b.trim())
}

/// Host con el que se construyen las URLs de los contenedores. Prioridad:
/// ajuste manual → equipo de Tailscale con el `hostname` remoto → host del destino SSH.
pub fn docker_url_host(s: &Settings, devices: &[Device], remote_hostname: &str) -> String {
    // Acepta "servidor.x.ts.net", "https://servidor.x.ts.net/" o con puerto: nos quedamos con el host.
    let manual = s.docker_url_host.trim();
    if !manual.is_empty() {
        let with_scheme = if manual.contains("://") { manual.to_string() } else { format!("http://{manual}") };
        if let Some(h) = url::Url::parse(&with_scheme).ok().and_then(|u| u.host_str().map(String::from)) {
            return h;
        }
    }
    let host = s
        .ssh_target
        .rsplit('@')
        .next()
        .unwrap_or("")
        .trim()
        .to_string();
    let ts = |name: &str| {
        devices
            .iter()
            .find(|d| (eq(&d.name, name) || d.ip == name) && !d.dns_name.is_empty())
            .map(|d| d.dns_name.clone())
    };
    ts(remote_hostname)
        .or_else(|| ts(&host))
        .unwrap_or(host)
}

/// "Manga Visor · Mis mangas" → "Manga Visor"
fn short_title(t: &str) -> String {
    let first = [" · ", " | ", " - ", " — ", " – "]
        .iter()
        .filter_map(|sep| t.split_once(sep).map(|(a, _)| a))
        .min_by_key(|a| a.len())
        .unwrap_or(t);
    first.trim().to_string()
}

fn scan_targets(s: &Settings, devices: &[Device]) -> Vec<scanner::Target> {
    let to_target = |d: &Device| scanner::Target {
        label: d.name.clone(),
        host: if d.dns_name.is_empty() { d.ip.clone() } else { d.dns_name.clone() },
        connect: if d.ip.is_empty() { d.dns_name.clone() } else { d.ip.clone() },
    };
    if !s.scan_hosts.is_empty() {
        return s
            .scan_hosts
            .iter()
            .filter(|h| !h.trim().is_empty())
            .map(|h| {
                devices
                    .iter()
                    .find(|d| eq(&d.name, h) || eq(&d.dns_name, h) || d.ip == h.trim())
                    .map(to_target)
                    .unwrap_or_else(|| scanner::Target {
                        label: h.trim().into(),
                        host: h.trim().into(),
                        connect: h.trim().into(),
                    })
            })
            .collect();
    }
    devices
        .iter()
        .filter(|d| d.online && (!d.is_self || s.scan_self))
        .filter(|d| !matches!(d.os.to_lowercase().as_str(), "ios" | "android" | "tvos"))
        .map(to_target)
        .collect()
}

/// Apps web de un contenedor. Una app conocida (o con labels) da una sola tarjeta;
/// un contenedor desconocido con varios puertos web (p. ej. un proxy como Caddy) da una por puerto,
/// enlazada al contenedor cuyo nombre aparece en el título de la página.
async fn docker_candidates(
    client: &reqwest::Client,
    host: &str,
    c: &docker::Container,
    all: &[docker::Container],
    routes: &[docker::ProxyRoute],
) -> Vec<Candidate> {
    let labels = &c.labels;
    if labels.get("hub.hide").map(|v| v == "true").unwrap_or(false) {
        return vec![];
    }
    let image_cat = enrich::match_catalog(&[&c.image, &c.name]);
    let single = image_cat.is_some() || labels.contains_key("hub.port") || labels.contains_key("hub.name");

    let mut pages: Vec<enrich::WebInfo> = vec![];
    if let Some(u) = labels.get("hub.url") {
        let html = match client.get(u).send().await {
            Ok(r) => r.text().await.unwrap_or_default(),
            Err(_) => String::new(),
        };
        pages.push(enrich::WebInfo { url: u.clone(), title: enrich::extract_title(&html), html });
    } else {
        let mut ports = c.ports.clone();
        if let Some(p) = labels.get("hub.port").and_then(|p| p.parse::<u16>().ok()) {
            ports = vec![p];
        } else if let Some(pos) = image_cat.and_then(|k| ports.iter().position(|p| *p == k.port)) {
            let p = ports.remove(pos);
            ports.insert(0, p);
        }
        for p in ports {
            if let Some(w) = enrich::probe_web(client, host, p).await {
                pages.push(w);
                if single {
                    break;
                }
            }
        }
    }

    pages
        .into_iter()
        .map(|w| {
            let title = w.title.clone().filter(|t| !enrich::is_generic_title(t));
            let cat = image_cat.or_else(|| {
                title
                    .as_deref()
                    .and_then(|t| enrich::match_catalog(&[t]))
                    .or_else(|| enrich::match_head(&w.html))
            });
            let (h, p) = host_port(&w.url);
            // Detrás de un proxy, la web pertenece a otro contenedor: primero según la
            // configuración del proxy (Caddyfile), si no, por el título de la página.
            let owner = if single {
                c
            } else {
                h.as_deref()
                    .zip(p)
                    .and_then(|(hh, pp)| docker::route_container(routes, hh, pp as u16))
                    .and_then(|name| all.iter().find(|x| x.name == name))
                    .or_else(|| title.as_deref().and_then(|t| docker::container_for_title(t, all)))
                    .unwrap_or(c)
            };
            let name = labels
                .get("hub.name")
                .cloned()
                .or(cat.map(|k| k.name.to_string()))
                .or(title.as_deref().map(short_title))
                .unwrap_or_else(|| {
                    if single { prettify(&owner.name) } else { format!("{} :{}", prettify(&owner.name), p.unwrap_or(0)) }
                });
            Candidate {
                app: NewApp {
                    name,
                    url: w.url,
                    icon_key: labels.get("hub.icon").cloned().or(cat.map(|k| k.icon.to_string())),
                    icon_data: None,
                    category: labels
                        .get("hub.category")
                        .cloned()
                        .or(cat.map(|k| k.category.to_string()))
                        .unwrap_or_else(|| defaults::CATEGORY.into()),
                    source: "docker".into(),
                    host: h,
                    port: p,
                    container: Some(owner.name.clone()),
                    image: Some(owner.image.clone()),
                    is_new: false,
                    ..Default::default()
                },
                device: host.to_string(),
                html: w.html,
            }
        })
        .collect()
}

fn scan_candidate(t: &scanner::Target, port: u16, w: enrich::WebInfo) -> Candidate {
    let title = w.title.clone().filter(|t| !enrich::is_generic_title(t));
    let cat = enrich::match_catalog(&[title.as_deref().unwrap_or("")]).or_else(|| enrich::match_head(&w.html));
    let (h, p) = host_port(&w.url);
    Candidate {
        app: NewApp {
            name: cat
                .map(|k| k.name.to_string())
                .or(title.as_deref().map(short_title))
                .unwrap_or_else(|| format!("{} :{port}", t.label)),
            url: w.url,
            icon_key: cat.map(|k| k.icon.to_string()),
            icon_data: None,
            category: cat.map(|k| k.category.to_string()).unwrap_or_else(|| defaults::CATEGORY.into()),
            source: "scan".into(),
            host: h,
            port: p,
            container: None,
            image: None,
            is_new: false,
            ..Default::default()
        },
        device: t.label.clone(),
        html: w.html,
    }
}

async fn run_inner(app: &AppHandle) -> Report {
    let settings = app.state::<AppState>().settings();
    let mut r = Report { started_at: util::now(), ..Default::default() };
    let client = util::http_client(defaults::HTTP_TIMEOUT_SEC);

    let devices = match tailscale::devices().await {
        Ok(d) => d,
        Err(e) => {
            r.errors.push(format!("Tailscale: {e}"));
            vec![]
        }
    };
    r.devices = devices.clone();
    let mut cands: Vec<Candidate> = vec![];

    // 1. Servidor por SSH: contenedores Docker + puertos en escucha
    let target = settings.ssh_target.trim();
    // (host de Tailscale del servidor, puertos en escucha) para añadirlos al escaneo.
    let mut server_ports: Option<(String, Vec<u16>)> = None;
    if !target.is_empty() {
        match docker::server_info(target).await {
            Ok(info) => {
                let host = docker_url_host(&settings, &devices, &info.hostname);
                server_ports = Some((host.clone(), info.listening.clone()));
                if let Some(e) = info.docker_error {
                    r.errors.push(format!("Docker: {e}"));
                }
                r.containers = info.containers.len();
                let all = std::sync::Arc::new(info.containers);
                let routes = std::sync::Arc::new(info.proxy_routes);
                let running: Vec<docker::Container> =
                    all.iter().filter(|c| c.state == "running").cloned().collect();
                let results: Vec<Vec<Candidate>> = futures::stream::iter(running)
                    .map(|c| {
                        let client = client.clone();
                        let host = host.clone();
                        let all = all.clone();
                        let routes = routes.clone();
                        async move { docker_candidates(&client, &host, &c, &all, &routes).await }
                    })
                    .buffer_unordered(16)
                    .collect()
                    .await;
                cands.extend(results.into_iter().flatten());
            }
            Err(e) => r.errors.push(format!("SSH ({target}): {e}")),
        }
    }

    // 2. Escaneo de puertos
    if settings.scan_enabled {
        let mut targets = scan_targets(&settings, &devices);
        let mut ports = scanner::COMMON_PORTS.to_vec();
        ports.extend(settings.extra_ports.iter().copied());
        // Los puertos que el servidor tiene realmente abiertos (aunque no sean típicos, como 8444).
        if let Some((host, listening)) = &server_ports {
            ports.extend(listening.iter().copied());
            if !targets.iter().any(|t| t.host.eq_ignore_ascii_case(host)) {
                let ip = devices.iter().find(|d| d.dns_name.eq_ignore_ascii_case(host)).map(|d| d.ip.clone());
                targets.push(scanner::Target {
                    label: host.split('.').next().unwrap_or(host).to_string(),
                    host: host.clone(),
                    connect: ip.filter(|i| !i.is_empty()).unwrap_or_else(|| host.clone()),
                });
            }
        }
        r.scanned_hosts = targets.iter().map(|t| t.label.clone()).collect();
        ports.sort_unstable();
        ports.dedup();
        let covered: HashSet<String> =
            cands.iter().filter_map(|c| origin_key(&c.app.url)).collect();
        let open: Vec<(usize, u16)> = scanner::open_ports(&targets, &ports)
            .await
            .into_iter()
            .filter(|(i, p)| !covered.contains(&format!("{}:{p}", targets[*i].host.to_lowercase())))
            .collect();
        let targets = std::sync::Arc::new(targets);
        let results: Vec<Option<Candidate>> = futures::stream::iter(open)
            .map(|(i, p)| {
                let client = client.clone();
                let targets = targets.clone();
                async move {
                    let t = &targets[i];
                    enrich::probe_web(&client, &t.host, p)
                        .await
                        .map(|w| scan_candidate(t, p, w))
                }
            })
            .buffer_unordered(32)
            .collect()
            .await;
        cands.extend(results.into_iter().flatten());
    }

    // 3. Fusionar con la base de datos
    let mut seen = HashSet::new();
    let mut added_names = vec![];
    for mut c in cands {
        let Some(origin) = origin_key(&c.app.url) else { continue };
        if !seen.insert(origin.clone()) {
            continue;
        }
        let (existing, ignored) = {
            let st = app.state::<AppState>();
            let conn = st.db.lock();
            (db::find_by_origin(&conn, &origin), db::is_ignored(&conn, &origin))
        };
        let state = if let Some(e) = existing {
            if let (Some(cn), Some(img)) = (&c.app.container, &c.app.image) {
                if e.container.as_deref() != Some(cn.as_str()) {
                    let st = app.state::<AppState>();
                    let conn = st.db.lock();
                    db::set_container(&conn, e.id, cn, img);
                }
            }
            "existing"
        } else if ignored {
            "ignored"
        } else {
            c.app.icon_data = enrich::fetch_icon(&client, &c.app.url, &c.html).await;
            if settings.auto_add {
                c.app.is_new = true;
                let st = app.state::<AppState>();
                let conn = st.db.lock();
                match db::insert(&conn, &c.app) {
                    Ok(_) => {
                        added_names.push(c.app.name.clone());
                        "new"
                    }
                    Err(e) => {
                        r.errors.push(format!("{}: {e}", c.app.name));
                        "available"
                    }
                }
            } else {
                "available"
            }
        };
        r.found.push(Found { app: c.app, state: state.into(), device: c.device });
    }
    r.added = added_names.len();

    if !added_names.is_empty() && settings.notify {
        let body = if added_names.len() > 4 {
            format!("{} y {} más", added_names[..4].join(", "), added_names.len() - 4)
        } else {
            added_names.join(", ")
        };
        let title = format!("{} apps nuevas en tu servidor", added_names.len());
        notify::send(app, title, body, Some(json!({ "type": "view", "view": "home" })));
    }
    r.finished_at = util::now();
    r
}

/// La web de un contenedor, con su nombre e icono, para añadirla a Apps a mano.
/// Si el contenedor no publica la web él mismo (p. ej. va detrás de Caddy), se busca
/// entre las webs del resto de contenedores la que le pertenece.
pub async fn container_app(app: &AppHandle, name: &str) -> Result<NewApp> {
    let settings = app.state::<AppState>().settings();
    let target = settings.ssh_target.trim().to_string();
    if target.is_empty() {
        return Err("Indica en Ajustes a qué servidor conectarte".into());
    }
    let devices = tailscale::devices().await.unwrap_or_default();
    let info = docker::server_info(&target).await?;
    let host = docker_url_host(&settings, &devices, &info.hostname);
    let client = util::http_client(defaults::HTTP_TIMEOUT_SEC);
    let all = std::sync::Arc::new(info.containers);
    let routes = std::sync::Arc::new(info.proxy_routes);
    let mine = |c: &Candidate| c.app.container.as_deref() == Some(name);

    let c = all
        .iter()
        .find(|c| c.name == name)
        .ok_or_else(|| format!("No existe el contenedor {name}"))?;
    let mut cands: Vec<Candidate> = docker_candidates(&client, &host, c, &all, &routes)
        .await
        .into_iter()
        .filter(|x| mine(x))
        .collect();
    if cands.is_empty() {
        let others: Vec<docker::Container> =
            all.iter().filter(|o| o.state == "running" && o.name != name).cloned().collect();
        let results: Vec<Vec<Candidate>> = futures::stream::iter(others)
            .map(|o| {
                let client = client.clone();
                let host = host.clone();
                let all = all.clone();
                let routes = routes.clone();
                async move { docker_candidates(&client, &host, &o, &all, &routes).await }
            })
            .buffer_unordered(16)
            .collect()
            .await;
        cands = results.into_iter().flatten().filter(|x| mine(x)).collect();
    }
    let mut cand = cands
        .into_iter()
        .next()
        .ok_or_else(|| format!("No hemos encontrado ninguna web en {name}"))?;
    cand.app.icon_data = enrich::fetch_icon(&client, &cand.app.url, &cand.html).await;
    Ok(cand.app)
}

/// Ejecuta un descubrimiento completo (si no hay otro en marcha).
pub async fn run(app: &AppHandle) -> Result<Report> {
    {
        let st = app.state::<AppState>();
        if st.discovering.swap(true, Ordering::SeqCst) {
            return Err("Ya hay una búsqueda en marcha".into());
        }
    }
    let _ = app.emit("discovery-started", ());
    let report = run_inner(app).await;
    {
        let st = app.state::<AppState>();
        st.discovering.store(false, Ordering::SeqCst);
        *st.last_report.lock() = Some(report.clone());
    }
    let _ = app.emit("discovery-done", &report);
    if report.added > 0 {
        let _ = app.emit("apps-changed", ());
        health::check_all(app).await;
    }
    Ok(report)
}

/// Lanza una búsqueda en segundo plano; si ya hay una en marcha (quizá con los ajustes
/// anteriores), espera a que termine y busca de nuevo.
pub fn run_soon(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        while app.state::<AppState>().discovering.load(Ordering::SeqCst) {
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        let _ = run(&app).await;
    });
}

pub async fn discovery_loop(app: AppHandle) {
    tokio::time::sleep(defaults::STARTUP_DELAY).await;
    loop {
        let _ = run(&app).await;
        let mins = app.state::<AppState>().settings().discovery_interval_min.max(defaults::DISCOVERY_INTERVAL_MIN_MIN);
        tokio::time::sleep(Duration::from_secs(mins * 60)).await;
    }
}
