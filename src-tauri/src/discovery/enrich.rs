//! Catálogo de apps conocidas + extracción de título e icono de una página.

use base64::Engine;
use regex::Regex;
use std::sync::LazyLock;

use crate::util;

pub struct CatalogEntry {
    pub keys: &'static [&'static str],
    pub name: &'static str,
    pub icon: &'static str,
    pub category: &'static str,
    pub port: u16,
}

macro_rules! e {
    ($keys:expr, $name:expr, $icon:expr, $cat:expr, $port:expr) => {
        CatalogEntry { keys: $keys, name: $name, icon: $icon, category: $cat, port: $port }
    };
}

const MEDIA: &str = "Multimedia";
const DL: &str = "Descargas";
const ADMIN: &str = "Administración";
const HOME: &str = "Domótica";
const CLOUD: &str = "Nube y archivos";
const MON: &str = "Monitorización";
const NET: &str = "Red y seguridad";
const DEV: &str = "Desarrollo";
const AI: &str = "IA";

pub static CATALOG: &[CatalogEntry] = &[
    e!(&["jellyfin"], "Jellyfin", "movie", MEDIA, 8096),
    e!(&["plex"], "Plex", "movie", MEDIA, 32400),
    e!(&["emby"], "Emby", "movie", MEDIA, 8096),
    e!(&["jellyseerr"], "Jellyseerr", "movie", MEDIA, 5055),
    e!(&["overseerr"], "Overseerr", "movie", MEDIA, 5055),
    e!(&["immich"], "Immich", "photo", MEDIA, 2283),
    e!(&["photoprism"], "PhotoPrism", "photo", MEDIA, 2342),
    e!(&["navidrome"], "Navidrome", "music", MEDIA, 4533),
    e!(&["audiobookshelf"], "Audiobookshelf", "book", MEDIA, 13378),
    e!(&["kavita"], "Kavita", "book", MEDIA, 5000),
    e!(&["sonarr"], "Sonarr", "tv", DL, 8989),
    e!(&["radarr"], "Radarr", "movie", DL, 7878),
    e!(&["lidarr"], "Lidarr", "music", DL, 8686),
    e!(&["readarr"], "Readarr", "book", DL, 8787),
    e!(&["prowlarr"], "Prowlarr", "search", DL, 9696),
    e!(&["bazarr"], "Bazarr", "message", DL, 6767),
    e!(&["qbittorrent"], "qBittorrent", "download", DL, 8080),
    e!(&["transmission"], "Transmission", "download", DL, 9091),
    e!(&["sabnzbd"], "SABnzbd", "download", DL, 8080),
    e!(&["deluge"], "Deluge", "download", DL, 8112),
    e!(&["portainer"], "Portainer", "docker", ADMIN, 9443),
    e!(&["dockge"], "Dockge", "docker", ADMIN, 5001),
    e!(&["yacht"], "Yacht", "docker", ADMIN, 8000),
    e!(&["cockpit"], "Cockpit", "server", ADMIN, 9090),
    e!(&["webmin"], "Webmin", "server", ADMIN, 10000),
    e!(&["truenas"], "TrueNAS", "database", ADMIN, 443),
    e!(&["openmediavault"], "OpenMediaVault", "database", ADMIN, 80),
    e!(&["casaos"], "CasaOS", "server", ADMIN, 80),
    e!(&["homarr"], "Homarr", "layout", ADMIN, 7575),
    e!(&["homepage"], "Homepage", "layout", ADMIN, 3000),
    e!(&["dashy"], "Dashy", "layout", ADMIN, 4000),
    e!(&["homeassistant", "home-assistant", "home assistant"], "Home Assistant", "home", HOME, 8123),
    e!(&["node-red", "nodered"], "Node-RED", "automation", HOME, 1880),
    e!(&["zigbee2mqtt"], "Zigbee2MQTT", "automation", HOME, 8080),
    e!(&["esphome"], "ESPHome", "cpu", HOME, 6052),
    e!(&["nextcloud"], "Nextcloud", "cloud", CLOUD, 443),
    e!(&["filebrowser"], "File Browser", "folder", CLOUD, 8080),
    e!(&["syncthing"], "Syncthing", "refresh", CLOUD, 8384),
    e!(&["paperless"], "Paperless-ngx", "file", CLOUD, 8000),
    e!(&["vaultwarden", "bitwarden"], "Vaultwarden", "lock", NET, 80),
    e!(&["pihole", "pi-hole"], "Pi-hole", "shield", NET, 80),
    e!(&["adguard"], "AdGuard Home", "shield", NET, 3000),
    e!(&["nginx-proxy-manager", "nginx proxy manager"], "Nginx Proxy Manager", "network", NET, 81),
    e!(&["traefik"], "Traefik", "network", NET, 8080),
    e!(&["wireguard", "wg-easy"], "WireGuard", "lock", NET, 51821),
    e!(&["uptime-kuma", "uptime kuma"], "Uptime Kuma", "chart", MON, 3001),
    e!(&["grafana"], "Grafana", "chart", MON, 3000),
    e!(&["prometheus"], "Prometheus", "chart", MON, 9090),
    e!(&["netdata"], "Netdata", "chart", MON, 19999),
    e!(&["glances"], "Glances", "chart", MON, 61208),
    e!(&["dozzle"], "Dozzle", "terminal", MON, 8080),
    e!(&["speedtest"], "Speedtest Tracker", "chart", MON, 80),
    e!(&["beszel"], "Beszel", "chart", MON, 8090),
    e!(&["scrutiny"], "Scrutiny", "database", MON, 8080),
    e!(&["code-server", "openvscode"], "Code Server", "code", DEV, 8443),
    e!(&["gitea"], "Gitea", "code", DEV, 3000),
    e!(&["forgejo"], "Forgejo", "code", DEV, 3000),
    e!(&["n8n"], "n8n", "automation", DEV, 5678),
    e!(&["jenkins"], "Jenkins", "code", DEV, 8080),
    e!(&["open-webui", "open webui"], "Open WebUI", "brain", AI, 3000),
    e!(&["ollama"], "Ollama", "brain", AI, 11434),
    e!(&["comfyui"], "ComfyUI", "brain", AI, 8188),
];

/// Busca en el catálogo por imagen Docker, nombre de contenedor o título de página.
pub fn match_catalog(texts: &[&str]) -> Option<&'static CatalogEntry> {
    let hay = texts.join(" ").to_lowercase();
    CATALOG
        .iter()
        .find(|c| c.keys.iter().any(|k| hay.contains(k)))
}

/// `true` si `key` aparece en `hay` como palabra completa (evita "plex" dentro de "complex").
fn contains_word(hay: &str, key: &str) -> bool {
    let is_word = |c: char| c.is_ascii_alphanumeric();
    hay.match_indices(key).any(|(i, _)| {
        let before = hay[..i].chars().next_back();
        let after = hay[i + key.len()..].chars().next();
        !before.is_some_and(is_word) && !after.is_some_and(is_word)
    })
}

/// Reconoce la app por la cabecera HTML (scripts, estilos, metadatos) cuando el título no basta.
pub fn match_head(html: &str) -> Option<&'static CatalogEntry> {
    let end = html.to_lowercase().find("</head>").unwrap_or(html.len()).min(8000);
    let head = html.chars().take(end).collect::<String>().to_lowercase();
    CATALOG
        .iter()
        .find(|c| c.keys.iter().any(|k| contains_word(&head, k)))
}

/// Títulos que no sirven como nombre de app.
pub fn is_generic_title(t: &str) -> bool {
    let t = t.trim().trim_end_matches('.').trim_end_matches('…').to_lowercase();
    t.is_empty()
        || matches!(
            t.as_str(),
            "loading" | "index" | "home" | "login" | "log in" | "sign in" | "welcome" | "dashboard" | "redirecting" | "untitled"
        )
}

static TITLE_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<title[^>]*>(.*?)</title>").unwrap());
static LINK_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<link\b[^>]*>").unwrap());
static REL_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?is)\brel\s*=\s*["']([^"']+)["']"#).unwrap());
static HREF_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?is)\bhref\s*=\s*["']([^"']+)["']"#).unwrap());

fn decode_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
}

pub fn extract_title(html: &str) -> Option<String> {
    let t = TITLE_RE.captures(html)?.get(1)?.as_str();
    let t = decode_entities(t.split_whitespace().collect::<Vec<_>>().join(" ").trim());
    if t.is_empty() {
        None
    } else {
        Some(t.chars().take(60).collect())
    }
}

/// Hrefs de iconos declarados, del más al menos preferido.
fn icon_hrefs(html: &str) -> Vec<String> {
    let mut scored: Vec<(u8, String)> = vec![];
    for tag in LINK_RE.find_iter(html) {
        let tag = tag.as_str();
        let rel = REL_RE
            .captures(tag)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_lowercase())
            .unwrap_or_default();
        if !rel.contains("icon") {
            continue;
        }
        if let Some(href) = HREF_RE.captures(tag).and_then(|c| c.get(1)) {
            let score = if rel.contains("apple-touch") { 0 } else if tag.contains(".svg") { 1 } else { 2 };
            scored.push((score, decode_entities(href.as_str())));
        }
    }
    scored.sort_by_key(|s| s.0);
    scored.into_iter().map(|s| s.1).collect()
}

/// Descarga el icono de la página como data URL.
pub async fn fetch_icon(client: &reqwest::Client, page_url: &str, html: &str) -> Option<String> {
    let base = url::Url::parse(page_url).ok()?;
    let mut candidates: Vec<url::Url> = icon_hrefs(html)
        .iter()
        .filter_map(|h| base.join(h).ok())
        .collect();
    if let Ok(f) = base.join("/favicon.ico") {
        candidates.push(f);
    }
    for u in candidates.into_iter().take(4) {
        let Ok(resp) = client.get(u.clone()).send().await else { continue };
        if !resp.status().is_success() {
            continue;
        }
        let ct = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .to_string();
        let path = u.path().to_lowercase();
        let ct = if ct.starts_with("image/") {
            ct
        } else if path.ends_with(".ico") {
            "image/x-icon".into()
        } else if path.ends_with(".png") {
            "image/png".into()
        } else if path.ends_with(".svg") {
            "image/svg+xml".into()
        } else {
            continue;
        };
        let Ok(bytes) = resp.bytes().await else { continue };
        if bytes.is_empty() || bytes.len() > 300_000 {
            continue;
        }
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        return Some(format!("data:{ct};base64,{b64}"));
    }
    None
}

pub struct WebInfo {
    pub url: String,
    pub title: Option<String>,
    pub html: String,
}

/// Comprueba si `host:port` sirve una web y devuelve URL, título y HTML.
pub async fn probe_web(client: &reqwest::Client, host: &str, port: u16) -> Option<WebInfo> {
    let tls_first = matches!(port, 443 | 8443 | 9443 | 5001 | 8920 | 10000);
    let schemes = if tls_first { ["https", "http"] } else { ["http", "https"] };
    // Respuesta HTTP dudosa (400 o redirección a HTTPS): se guarda por si HTTPS tampoco funciona.
    let mut fallback: Option<WebInfo> = None;
    for scheme in schemes {
        let url = util::make_url(scheme, host, port);
        let Ok(resp) = client.get(&url).send().await else { continue };
        let st = resp.status();
        let final_url = resp.url().to_string();
        let html = resp.text().await.unwrap_or_default();
        let html: String = html.chars().take(200_000).collect();
        // Mantener la URL base si la redirección cambia de host (p. ej. a un login externo).
        let url = match (url::Url::parse(&url), url::Url::parse(&final_url)) {
            (Ok(a), Ok(b)) if a.host_str() == b.host_str() && a.port_or_known_default() == b.port_or_known_default() => {
                let port_part = b.port().map(|p| format!(":{p}")).unwrap_or_default();
                format!("{}://{}{}/", b.scheme(), b.host_str().unwrap_or(host), port_part)
            }
            _ => url,
        };
        let info = WebInfo { url, title: extract_title(&html), html };
        // Puertos que solo hablan HTTPS suelen contestar 400 o redirigir cuando se les habla en HTTP.
        if scheme == "http" && (st.as_u16() == 400 || st.is_redirection()) {
            fallback.get_or_insert(info);
            continue;
        }
        return Some(info);
    }
    fallback
}

#[cfg(test)]
mod tests {
    use super::*;

    const COCKPIT: &str = r#"<!DOCTYPE html><html><head><title>Loading...</title>
<script>var environment = {"is_cockpit_client":false,"hostname":"servidor"};</script>
<script type="text/javascript" src="cockpit/static/login.js"></script></head><body>Plex complex</body></html>"#;

    #[test]
    fn generic_titles() {
        assert!(is_generic_title("Loading..."));
        assert!(is_generic_title(" Login "));
        assert!(!is_generic_title("Beszel"));
    }

    #[test]
    fn detects_cockpit_from_head() {
        assert_eq!(extract_title(COCKPIT).as_deref(), Some("Loading..."));
        assert_eq!(match_head(COCKPIT).map(|c| c.name), Some("Cockpit"));
    }

    #[test]
    fn word_boundaries() {
        assert!(contains_word("hola plex adios", "plex"));
        assert!(!contains_word("a complex thing", "plex"));
        assert!(contains_word("src=\"cockpit/static\"", "cockpit"));
    }

    #[test]
    fn catalog_by_image_and_title() {
        assert_eq!(match_catalog(&["lscr.io/linuxserver/jellyfin:latest"]).map(|c| c.name), Some("Jellyfin"));
        assert_eq!(match_catalog(&["Beszel"]).map(|c| c.name), Some("Beszel"));
        assert_eq!(match_catalog(&["ghcr.io/home-assistant/home-assistant"]).map(|c| c.category), Some("Domótica"));
    }

    #[test]
    fn icon_links_preferred_order() {
        let html = r#"<link rel="icon" href="/favicon.png"><link rel="apple-touch-icon" href="/apple.png">"#;
        assert_eq!(icon_hrefs(html), vec!["/apple.png", "/favicon.png"]);
    }
}

#[cfg(test)]
mod live {
    /// Prueba manual contra el servidor real: `cargo test --lib live -- --ignored --nocapture`
    #[tokio::test]
    #[ignore]
    async fn probe_cockpit() {
        let c = crate::util::http_client(crate::defaults::HTTP_TIMEOUT_SEC);
        // `$env:HUB_TEST_HOST="servidor.tailnet.ts.net"` (equipo con Cockpit en el 9090)
        let host = std::env::var("HUB_TEST_HOST").expect("define HUB_TEST_HOST");
        let w = super::probe_web(&c, &host, 9090).await.expect("sin respuesta");
        println!("url={} title={:?} head_match={:?}", w.url, w.title, super::match_head(&w.html).map(|c| c.name));
    }
}


