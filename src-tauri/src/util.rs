use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Cliente HTTP para sondear servicios del homelab (acepta certificados autofirmados).
pub fn http_client(timeout_secs: u64) -> reqwest::Client {
    reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_secs(timeout_secs))
        .connect_timeout(Duration::from_secs(3))
        .redirect(reqwest::redirect::Policy::limited(5))
        .user_agent("HomelabHub/0.1")
        .build()
        .expect("cliente http")
}

/// Comando externo sin ventana de consola.
pub fn hidden_cmd(program: &str) -> tokio::process::Command {
    let mut c = tokio::process::Command::new(program);
    #[cfg(windows)]
    c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    c.kill_on_drop(true);
    c
}

/// Clave de deduplicación: `host:puerto` (sin esquema ni ruta).
pub fn origin_key(url: &str) -> Option<String> {
    let u = url::Url::parse(url).ok()?;
    Some(format!(
        "{}:{}",
        u.host_str()?.to_lowercase(),
        u.port_or_known_default()?
    ))
}

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Construye una URL omitiendo el puerto por defecto del esquema.
pub fn make_url(scheme: &str, host: &str, port: u16) -> String {
    let default = matches!((scheme, port), ("http", 80) | ("https", 443));
    if default {
        format!("{scheme}://{host}/")
    } else {
        format!("{scheme}://{host}:{port}/")
    }
}

/// Convierte `jellyfin_server-1` en `Jellyfin Server 1`.
pub fn prettify(name: &str) -> String {
    name.trim_start_matches('/')
        .split(|c: char| c == '-' || c == '_' || c == '.')
        .filter(|s| !s.is_empty())
        .map(|w| {
            let mut ch = w.chars();
            match ch.next() {
                Some(f) => f.to_uppercase().collect::<String>() + ch.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}
