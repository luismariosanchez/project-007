use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Cliente HTTP para sondear servicios del homelab (acepta certificados autofirmados).
pub fn http_client(timeout_secs: u64) -> reqwest::Client {
    reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_secs(timeout_secs))
        .connect_timeout(crate::defaults::HTTP_CONNECT_TIMEOUT)
        .redirect(reqwest::redirect::Policy::limited(5))
        .user_agent(concat!("HomelabHub/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("cliente http")
}

/// Esquemas que el hub abre en sus pestañas y ventanas.
pub fn is_web_scheme(scheme: &str) -> bool {
    matches!(scheme, "http" | "https")
}

/// URL de una web (`http`/`https`). Lo demás (`file:`, `javascript:`, esquemas de otros
/// programas…) se rechaza: una página abierta en el hub no debe poder abrir archivos locales.
pub fn web_url(s: &str) -> crate::error::Result<url::Url> {
    url::Url::parse(s.trim())
        .ok()
        .filter(|u| is_web_scheme(u.scheme()))
        .ok_or_else(|| crate::error::Error::validation("URL no válida (usa http:// o https://)"))
}

/// Comando externo sin ventana de consola.
pub fn hidden_cmd(program: &str) -> tokio::process::Command {
    let mut c = tokio::process::Command::new(program);
    #[cfg(windows)]
    c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    c.kill_on_drop(true);
    c
}

/// Ruta de un programa externo: en Windows, la primera de `install` que exista dentro de
/// `%ProgramFiles%` (o `C:\Program Files` si la variable no está); si no, `name` tal cual
/// para que se busque en el `PATH`.
pub fn find_exe(name: &str, install: &[&str]) -> String {
    if cfg!(windows) {
        let base = std::env::var_os("ProgramFiles")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| r"C:\Program Files".into());
        if let Some(p) = install.iter().map(|rel| base.join(rel)).find(|p| p.is_file()) {
            return p.to_string_lossy().into_owned();
        }
    }
    name.to_string()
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
        .split(['-', '_', '.'])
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

#[cfg(test)]
mod tests {
    #[test]
    fn solo_webs() {
        for ok in ["http://srv:8080/", " https://app.lan/x "] {
            assert!(super::web_url(ok).is_ok(), "{ok}");
        }
        for bad in ["file:///C:/Windows/win.ini", "javascript:alert(1)", "ms-settings:", "srv:8080", ""] {
            assert!(super::web_url(bad).is_err(), "{bad}");
        }
    }
}
