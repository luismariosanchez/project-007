//! Docker en el servidor remoto vía SSH (sin exponer el socket de Docker en la red).

use regex::Regex;
use serde::Serialize;
use serde_json::Value;
use std::{collections::HashMap, sync::LazyLock};

use crate::util::hidden_cmd;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Container {
    pub id: String,
    pub name: String,
    pub image: String,
    pub status: String,
    pub state: String,
    pub ports: Vec<u16>,
    pub labels: HashMap<String, String>,
}

static TARGET_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_][A-Za-z0-9._@-]*$").unwrap());
static NAME_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9][A-Za-z0-9_.-]*$").unwrap());
/// `0.0.0.0:8080->80/tcp`, `192.168.1.10:8443-8446->8443-8446/tcp`, `[::]:9000->9000/tcp`
static PORT_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:\d+\.\d+\.\d+\.\d+|\[?::\]?):(\d+)(?:-(\d+))?->[\d-]+/tcp").unwrap()
});

/// Puertos del host publicados por un contenedor (expande rangos).
pub fn parse_ports(s: &str) -> Vec<u16> {
    let mut ports: Vec<u16> = PORT_RE
        .captures_iter(s)
        .flat_map(|c| {
            let a: u16 = c.get(1).and_then(|m| m.as_str().parse().ok()).unwrap_or(0);
            let b: u16 = c.get(2).and_then(|m| m.as_str().parse().ok()).unwrap_or(a);
            if a == 0 || b < a || b - a > 200 { a..=a } else { a..=b }
        })
        .filter(|p| *p != 0)
        .collect();
    ports.sort_unstable();
    ports.dedup();
    ports
}

/// Puertos TCP en escucha según `ss -Htln`, accesibles desde fuera (sin loopback ni scope de interfaz).
pub fn parse_listening(ss: &str) -> Vec<u16> {
    let mut ports: Vec<u16> = ss
        .lines()
        .filter_map(|l| l.split_whitespace().nth(3))
        .filter(|addr| !addr.contains('%') && !addr.starts_with("127.") && !addr.starts_with("[::1]"))
        .filter_map(|addr| addr.rsplit_once(':')?.1.parse::<u16>().ok())
        .filter(|p| *p != 22)
        .collect();
    ports.sort_unstable();
    ports.dedup();
    ports
}

pub fn valid_target(t: &str) -> bool {
    TARGET_RE.is_match(t)
}

pub fn valid_name(n: &str) -> bool {
    NAME_RE.is_match(n)
}

/// Comando `ssh` listo para lanzar `remote_cmd` en `target`.
pub fn ssh_command(target: &str, remote_cmd: &str) -> Result<tokio::process::Command, String> {
    if !valid_target(target) {
        return Err("Destino SSH no válido (usa usuario@host)".into());
    }
    let connect_timeout = format!("ConnectTimeout={}", crate::defaults::SSH_CONNECT_TIMEOUT_SEC);
    let mut c = hidden_cmd("ssh");
    c.args([
        "-o", "BatchMode=yes",
        "-o", &connect_timeout,
        "-o", "StrictHostKeyChecking=accept-new",
        target,
        remote_cmd,
    ]);
    Ok(c)
}

pub async fn ssh(target: &str, remote_cmd: &str) -> Result<String, String> {
    ssh_input(target, remote_cmd, None).await
}

/// Ejecuta por SSH enviando `input` por la entrada estándar.
pub async fn ssh_input(target: &str, remote_cmd: &str, input: Option<&[u8]>) -> Result<String, String> {
    use tokio::io::AsyncWriteExt;
    let mut cmd = ssh_command(target, remote_cmd)?;
    cmd.stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("No se pudo ejecutar ssh: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        if let Some(data) = input {
            stdin.write_all(data).await.map_err(|e| e.to_string())?;
        }
        drop(stdin);
    }
    let out = child
        .wait_with_output()
        .await
        .map_err(|e| format!("No se pudo ejecutar ssh: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() { "SSH falló".into() } else { err });
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

fn parse_labels(s: &str) -> HashMap<String, String> {
    s.split(',')
        .filter_map(|kv| {
            let (k, v) = kv.split_once('=')?;
            Some((k.trim().to_string(), v.trim().to_string()))
        })
        .collect()
}

fn parse_containers(out: &str) -> Vec<Container> {
    let mut list = vec![];
    for line in out.lines().filter(|l| l.trim_start().starts_with('{')) {
        let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
        let g = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
        list.push(Container {
            id: g("ID").chars().take(12).collect(),
            name: g("Names").split(',').next().unwrap_or("").to_string(),
            image: g("Image"),
            status: g("Status"),
            state: g("State"),
            ports: parse_ports(&g("Ports")),
            labels: parse_labels(&g("Labels")),
        });
    }
    list.sort_by(|a, b| a.name.cmp(&b.name));
    list
}

pub async fn list(target: &str) -> Result<Vec<Container>, String> {
    let out = ssh(target, "docker ps -a --no-trunc --format '{{json .}}'").await?;
    Ok(parse_containers(&out))
}

/// Una ruta de un proxy inverso: `host:puerto` → contenedor de destino.
#[derive(Clone, Debug, PartialEq)]
pub struct ProxyRoute {
    /// Host del sitio en minúsculas ("" = cualquier host en ese puerto).
    pub host: String,
    pub port: u16,
    pub upstream: String,
}

/// Lee las rutas `reverse_proxy` de un Caddyfile (bloques de sitio de primer nivel).
pub fn parse_caddyfile(text: &str) -> Vec<ProxyRoute> {
    let mut routes = vec![];
    let mut depth = 0i32;
    let mut sites: Vec<(String, u16)> = vec![];
    let mut upstream: Option<String> = None;
    for raw in text.lines() {
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        if depth == 0 && line.ends_with('{') {
            let header = line.trim_end_matches('{').trim();
            sites = header
                .split(|c: char| c == ',' || c.is_whitespace())
                .filter(|a| !a.is_empty() && !a.starts_with('('))
                .filter_map(parse_site_address)
                .collect();
            upstream = None;
        } else if depth >= 1 && upstream.is_none() {
            let mut words = line.split_whitespace();
            if words.next() == Some("reverse_proxy") {
                upstream = words
                    .find(|w| !w.starts_with('/') && !w.starts_with('@') && !w.starts_with('*') && *w != "{")
                    .map(|w| {
                        let w = w.split("://").last().unwrap_or(w);
                        w.split(':').next().unwrap_or(w).to_string()
                    });
            }
        }
        depth += line.matches('{').count() as i32 - line.matches('}').count() as i32;
        if depth == 0 && line.contains('}') {
            if let Some(u) = upstream.take() {
                routes.extend(sites.iter().map(|(h, p)| ProxyRoute { host: h.clone(), port: *p, upstream: u.clone() }));
            }
            sites.clear();
        }
    }
    routes
}

/// `servidor.x.ts.net:8444`, `:8080`, `http://app.lan`, `app.lan` → (host, puerto).
fn parse_site_address(a: &str) -> Option<(String, u16)> {
    let (scheme, rest) = match a.split_once("://") {
        Some((s, r)) => (s, r),
        None => ("https", a),
    };
    let rest = rest.split('/').next().unwrap_or(rest);
    let default = if scheme == "http" { 80 } else { 443 };
    let (host, port) = match rest.rsplit_once(':') {
        Some((h, p)) if !h.contains(']') || h.ends_with(']') => (h, p.parse().ok()?),
        _ => (rest, default),
    };
    Some((host.to_lowercase(), port))
}

/// Contenedor al que el proxy envía `host:port`.
pub fn route_container<'a>(routes: &'a [ProxyRoute], host: &str, port: u16) -> Option<&'a str> {
    let host = host.to_lowercase();
    routes
        .iter()
        .find(|r| r.port == port && r.host == host)
        .or_else(|| routes.iter().find(|r| r.port == port && r.host.is_empty()))
        .map(|r| r.upstream.as_str())
}

/// Lo que el descubrimiento necesita del servidor, en una sola conexión SSH.
pub struct ServerInfo {
    pub hostname: String,
    pub listening: Vec<u16>,
    pub containers: Vec<Container>,
    pub docker_error: Option<String>,
    pub proxy_routes: Vec<ProxyRoute>,
}

pub async fn server_info(target: &str) -> Result<ServerInfo, String> {
    let out = ssh(
        target,
        "hostname; echo '@@SS'; (ss -Htln 2>/dev/null || true); \
         echo '@@DOCKER'; docker ps -a --no-trunc --format '{{json .}}' 2>&1; \
         echo '@@CADDY'; for c in $(docker ps --format '{{.Names}}|{{.Image}}' 2>/dev/null | grep -i caddy | cut -d'|' -f1); do \
           docker exec \"$c\" sh -c 'cat /etc/caddy/Caddyfile /etc/caddy/*.extra 2>/dev/null'; echo; done",
    )
    .await?;
    let (host, rest) = out.split_once("@@SS").unwrap_or((&out, ""));
    let (ss, rest) = rest.split_once("@@DOCKER").unwrap_or((rest, ""));
    let (docker, caddy) = rest.split_once("@@CADDY").unwrap_or((rest, ""));
    let containers = parse_containers(docker);
    let docker_error = (containers.is_empty() && !docker.trim().is_empty())
        .then(|| docker.trim().lines().next().unwrap_or("").to_string());
    Ok(ServerInfo {
        hostname: host.trim().lines().last().unwrap_or("").trim().to_string(),
        listening: parse_listening(ss),
        containers,
        docker_error,
        proxy_routes: parse_caddyfile(caddy),
    })
}

/// Busca el contenedor cuyo nombre aparece en el título de la página
/// (p. ej. `site-manga_visor` ↔ "Manga Visor · Mis mangas").
pub fn container_for_title<'a>(title: &str, list: &'a [Container]) -> Option<&'a Container> {
    let norm = |s: &str| {
        s.to_lowercase()
            .chars()
            .map(|c| if c.is_alphanumeric() { c } else { ' ' })
            .collect::<String>()
    };
    let t = format!(" {} ", norm(title).split_whitespace().collect::<Vec<_>>().join(" "));
    list.iter()
        .filter_map(|c| {
            let tokens: Vec<String> = norm(&c.name)
                .split_whitespace()
                .filter(|w| !matches!(*w, "site" | "web" | "app" | "srv" | "docker") && w.len() > 1)
                .map(String::from)
                .collect();
            let ok = !tokens.is_empty() && tokens.iter().all(|w| t.contains(&format!(" {w} ")));
            ok.then_some((tokens.len(), c))
        })
        .max_by_key(|(n, _)| *n)
        .map(|(_, c)| c)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn port_ranges() {
        let s = "192.168.1.10:80->80/tcp, 100.64.0.1:443->443/tcp, 192.168.1.10:8443-8446->8443-8446/tcp, 443/udp, 2019/tcp";
        assert_eq!(parse_ports(s), vec![80, 443, 8443, 8444, 8445, 8446]);
        assert_eq!(parse_ports("0.0.0.0:8096->8096/tcp, :::8096->8096/tcp"), vec![8096]);
    }

    #[test]
    fn listening_ports() {
        let ss = "LISTEN 0 4096 100.64.0.1:8444 0.0.0.0:*\nLISTEN 0 128 0.0.0.0:22 0.0.0.0:*\nLISTEN 0 4096 *:9090 *:*\nLISTEN 0 4096 100.64.0.1%tailscale0:48926 0.0.0.0:*\nLISTEN 0 4096 127.0.0.1:5432 0.0.0.0:*";
        assert_eq!(parse_listening(ss), vec![8444, 9090]);
    }

    #[test]
    fn caddyfile_routes() {
        let cf = "{\n\tdefault_sni 192.168.1.10\n}\nmanga.lan {\n\ttls internal\n\treverse_proxy site-manga_visor:3000\n}\n\
servidor.tailnet.ts.net {\n\ttls {\n\t\tget_certificate tailscale\n\t}\n\treverse_proxy homarr:7575\n}\n\
servidor.tailnet.ts.net:8445 {\n\ttls {\n\t\tget_certificate tailscale\n\t}\n\treverse_proxy site-anime_visor:3000\n}\n\
:9000, http://other.lan {\n\treverse_proxy /api/* http://api:8080\n}\n";
        let r = parse_caddyfile(cf);
        let h = "servidor.tailnet.ts.net";
        assert_eq!(route_container(&r, h, 443), Some("homarr"));
        assert_eq!(route_container(&r, "SERVIDOR.tailnet.ts.net", 8445), Some("site-anime_visor"));
        assert_eq!(route_container(&r, "manga.lan", 443), Some("site-manga_visor"));
        assert_eq!(route_container(&r, h, 9000), Some("api"));
        assert_eq!(route_container(&r, "other.lan", 80), Some("api"));
        assert_eq!(route_container(&r, h, 8446), None);
    }

    #[test]
    fn title_to_container() {
        let mk = |n: &str| Container { id: n.into(), name: n.into(), image: String::new(), status: String::new(), state: "running".into(), ports: vec![], labels: HashMap::new() };
        let list = vec![mk("site-manga_visor"), mk("site-anime_visor"), mk("web-caddy")];
        assert_eq!(container_for_title("Manga Visor · Mis mangas", &list).map(|c| c.name.as_str()), Some("site-manga_visor"));
        assert!(container_for_title("Homarr", &list).is_none());
    }
}

pub async fn action(target: &str, name: &str, action: &str) -> Result<String, String> {
    if !valid_name(name) {
        return Err("Nombre de contenedor no válido".into());
    }
    let cmd = match action {
        "restart" | "start" | "stop" => format!("docker {action} {name}"),
        _ => return Err("Acción no válida".into()),
    };
    ssh(target, &cmd).await
}

pub async fn logs(target: &str, name: &str, tail: u32) -> Result<String, String> {
    if !valid_name(name) {
        return Err("Nombre de contenedor no válido".into());
    }
    ssh(target, &format!("docker logs --tail {} {name} 2>&1", tail.min(2000))).await
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub cpu: String,
    pub mem: String,
    pub mem_perc: String,
    pub net: String,
    pub status: String,
}

pub async fn stats(target: &str, name: &str) -> Result<Stats, String> {
    if !valid_name(name) {
        return Err("Nombre de contenedor no válido".into());
    }
    let out = ssh(
        target,
        &format!(
            "docker stats --no-stream --format '{{{{json .}}}}' {name}; docker ps -a --filter name=^{name}$ --format '{{{{.Status}}}}'"
        ),
    )
    .await?;
    let mut lines = out.lines();
    let v: Value = lines
        .next()
        .and_then(|l| serde_json::from_str(l).ok())
        .unwrap_or(Value::Null);
    let g = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("-").to_string();
    Ok(Stats {
        cpu: g("CPUPerc"),
        mem: g("MemUsage"),
        mem_perc: g("MemPerc"),
        net: g("NetIO"),
        status: lines.next().unwrap_or("").trim().to_string(),
    })
}
