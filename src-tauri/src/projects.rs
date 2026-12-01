//! Proyectos desplegados en la carpeta de despliegue del servidor (sites.conf + deploy.sh)
//! a través de `hubctl`. La carpeta se configura en Ajustes y se puede preparar desde la app.

use base64::Engine;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    sync::{LazyLock, Mutex},
};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, BufReader};

use crate::{
    defaults,
    ssh,
    util::{find_exe, hidden_cmd},
};

const HUBCTL: &str = include_str!("../server/hubctl.sh");
const DEPLOY_SH: &str = include_str!("../server/deploy.sh");
/// Prefijo de error que indica que el servidor aún no tiene el entorno de despliegue.
pub const NOT_READY: &str = "SERVIDOR_SIN_PREPARAR";

/// Servidor y carpeta de despliegue.
#[derive(Clone, Debug)]
pub struct Srv {
    pub target: String,
    pub dir: String,
}

impl Srv {
    fn hubctl(&self) -> String {
        format!("{}/hubctl", self.dir.trim_end_matches('/'))
    }
    fn key(&self) -> String {
        format!("{}:{}", self.target, self.dir)
    }
}

static DIR_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(~|~/[A-Za-z0-9._/-]+|/[A-Za-z0-9._/-]+)$").unwrap());

/// Carpeta remota segura para usar sin comillas (se necesita la expansión de `~`).
pub fn valid_dir(d: &str) -> bool {
    DIR_RE.is_match(d) && !d.split('/').any(|p| p == "..")
}

static NAME_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(defaults::PROJECT_NAME_RE).unwrap());
/// Destinos SSH en los que ya se comprobó la versión de hubctl en esta sesión.
static INSTALLED: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(|| Mutex::new(HashSet::new()));
/// Proyectos con un despliegue en marcha.
static DEPLOYING: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(|| Mutex::new(HashSet::new()));
/// Serializa la comprobación/instalación de hubctl para no subirlo dos veces a la vez.
static ENSURE_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

use crate::error::{Error, Result};

fn script() -> String {
    HUBCTL.replace("\r\n", "\n")
}

fn deploy_script() -> String {
    DEPLOY_SH.replace("\r\n", "\n")
}

/// Caracteres del SHA-256 (en hex) que se comparan para saber si hubctl está al día.
const HASH_LEN: usize = 16;

/// Huella de hubctl tal como se sube (finales de línea `\n`): cualquier cambio en el script
/// hace que se vuelva a subir, sin tener que subir ningún número a mano.
static SCRIPT_HASH: LazyLock<String> = LazyLock::new(|| short_sha256(script().as_bytes()));

fn short_sha256(data: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(data)
        .iter()
        .take(HASH_LEN / 2)
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

pub fn valid_name(n: &str) -> Result<()> {
    if NAME_RE.is_match(n) {
        Ok(())
    } else {
        Err(Error::validation("Nombre no válido: usa minúsculas, números y _"))
    }
}

/// Quita el prefijo `ERR ` con el que hubctl marca sus errores.
fn clean_err(e: Error) -> Error {
    match e {
        Error::Ssh(msg) => Error::Ssh(
            msg.lines()
                .map(|l| l.strip_prefix("ERR ").unwrap_or(l))
                .collect::<Vec<_>>()
                .join("\n"),
        ),
        e => e,
    }
}

/// Sube hubctl a la carpeta (creándola si hace falta).
async fn upload(srv: &Srv) -> Result<()> {
    let r = srv.hubctl();
    ssh::ssh_input(
        &srv.target,
        // Temporal único por proceso: dos subidas a la vez no se pisan.
        &format!("mkdir -p {d} && t={r}.tmp.$$ && cat > \"$t\" && chmod 755 \"$t\" && mv -f \"$t\" {r}", d = srv.dir),
        Some(script().as_bytes()),
    )
    .await
    .map(|_| ())
}

/// Instala o actualiza hubctl en el servidor si su versión no coincide.
async fn ensure(srv: &Srv) -> Result<()> {
    if INSTALLED.lock().unwrap().contains(&srv.key()) {
        return Ok(());
    }
    let _guard = ENSURE_LOCK.lock().await;
    // Otra llamada pudo instalarlo mientras esperábamos.
    if INSTALLED.lock().unwrap().contains(&srv.key()) {
        return Ok(());
    }
    let d = &srv.dir;
    let r = srv.hubctl();
    let remote = ssh::ssh(
        &srv.target,
        &format!(
            "test -f {d}/sites.conf -a -f {d}/deploy.sh || echo NOINIT; sha256sum {r} 2>/dev/null | cut -c1-{HASH_LEN}; true"
        ),
    )
    .await?;
    if remote.contains("NOINIT") {
        return Err(Error::NotReady(format!("no hay un entorno de despliegue en {d}")));
    }
    if remote.trim() != *SCRIPT_HASH {
        upload(srv).await?;
    }
    INSTALLED.lock().unwrap().insert(srv.key());
    Ok(())
}

async fn hubctl(srv: &Srv, args: &[&str], input: Option<&[u8]>) -> Result<String> {
    ensure(srv).await?;
    let cmd = std::iter::once(srv.hubctl())
        .chain(args.iter().map(|a| quote(a)))
        .collect::<Vec<_>>()
        .join(" ");
    ssh::ssh_input(&srv.target, &cmd, input).await.map_err(clean_err)
}

/// Comprueba los requisitos del servidor (docker, git, systemd, Tailscale…) sin cambiar nada más
/// que subir hubctl a la carpeta.
pub async fn doctor(srv: &Srv) -> Result<String> {
    upload(srv).await?;
    // doctor sale con 1 si falta algo: queremos el informe igualmente.
    ssh::ssh(&srv.target, &format!("{} doctor 2>&1; true", srv.hubctl())).await
}

/// Prepara la carpeta de despliegue en un servidor nuevo (idempotente: no pisa lo que ya existe).
/// `ts` / `ip` vacíos = detectarlos en el servidor.
pub async fn init(srv: &Srv, ts: &str, ip: &str) -> Result<String> {
    let ok_host = |s: &str| s.chars().all(|c| c.is_ascii_alphanumeric() || ".-:".contains(c));
    if !ok_host(ts) || !ok_host(ip) {
        return Err(Error::validation("Host no válido"));
    }
    upload(srv).await?;
    INSTALLED.lock().unwrap().remove(&srv.key());
    let cmd = format!("{} init {} {} 2>&1", srv.hubctl(), quote(ts), quote(ip));
    ssh::ssh_input(&srv.target, &cmd, Some(deploy_script().as_bytes()))
        .await
        .map_err(clean_err)
}

// ---------- Estado ----------

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub name: String,
    pub repo: String,
    pub branch: String,
    /// Puerto interno del contenedor o "static".
    pub mode: String,
    pub sub: String,
    pub paused: bool,
    pub commit: String,
    pub committed_at: Option<i64>,
    pub subject: String,
    pub failed: bool,
    /// running | exited | none | static …
    pub state: String,
    pub ts_port: Option<u16>,
    pub url: Option<String>,
    pub has_env: bool,
    pub has_key: bool,
    pub has_dockerfile: bool,
    pub deploying: bool,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub ts_host: String,
    pub lan_ip: String,
    /// `hostname` del servidor.
    pub hostname: String,
    /// Nombre de las unidades systemd del despliegue automático.
    pub timer_unit: String,
    /// Carpeta de despliegue (la de Ajustes).
    pub dir: String,
    pub next_port: u16,
    pub timer: String,
    pub templates: Vec<String>,
    pub projects: Vec<Project>,
}

pub fn parse_status(out: &str) -> Status {
    let mut s = Status::default();
    let deploying = DEPLOYING.lock().unwrap().clone();
    for line in out.lines() {
        let f: Vec<&str> = line.split('\t').map(str::trim).collect();
        match f.first().copied() {
            Some("H") if f.len() >= 3 => {
                s.ts_host = f[1].into();
                s.lan_ip = f[2].into();
            }
            Some("S") if f.len() >= 2 => s.hostname = f[1].into(),
            Some("N") if f.len() >= 2 => s.next_port = f[1].parse().unwrap_or(0),
            Some("D") if f.len() >= 2 => {
                s.timer = f[1].into();
                s.timer_unit = f.get(2).copied().unwrap_or("").to_string();
            }
            Some("T") if f.len() >= 2 => s.templates.push(f[1].into()),
            // P nombre repo rama modo sub pausado commit fecha asunto fallo estado puerto_ts env clave dockerfile
            Some("P") if f.len() >= 16 => {
                let ts_port = f[12].parse::<u16>().ok();
                s.projects.push(Project {
                    name: f[1].into(),
                    repo: f[2].into(),
                    branch: f[3].into(),
                    mode: f[4].into(),
                    sub: f[5].into(),
                    paused: f[6] == "1",
                    commit: f[7].into(),
                    committed_at: f[8].parse().ok(),
                    subject: f[9].into(),
                    failed: f[10] == "1",
                    state: f[11].into(),
                    ts_port,
                    url: None,
                    has_env: f[13] == "1",
                    has_key: f[14] == "1",
                    has_dockerfile: f[15] == "1",
                    deploying: deploying.contains(f[1]),
                });
            }
            _ => {}
        }
    }
    if s.timer_unit.is_empty() {
        s.timer_unit = defaults::TIMER_UNIT.into();
    }
    // URL pública: Tailscale si está configurado; si no, la IP de la LAN.
    let host = if s.ts_host.is_empty() { s.lan_ip.clone() } else { s.ts_host.clone() };
    for p in &mut s.projects {
        p.url = p.ts_port.filter(|_| !host.is_empty()).map(|port| format!("https://{host}:{port}/"));
    }
    s
}

pub async fn status(srv: &Srv) -> Result<Status> {
    let mut s = parse_status(&hubctl(srv, &["status"], None).await?);
    s.dir = srv.dir.clone();
    Ok(s)
}

pub async fn template(srv: &Srv, name: &str) -> Result<String> {
    valid_name(name)?;
    hubctl(srv, &["template", name], None).await
}

pub async fn pause(srv: &Srv, name: &str) -> Result<String> {
    valid_name(name)?;
    hubctl(srv, &["pause", name], None).await
}

pub async fn resume(srv: &Srv, name: &str) -> Result<String> {
    valid_name(name)?;
    hubctl(srv, &["resume", name], None).await
}

pub async fn get_env(srv: &Srv, name: &str) -> Result<String> {
    valid_name(name)?;
    hubctl(srv, &["get-env", name], None).await
}

pub async fn set_env(srv: &Srv, name: &str, content: &str) -> Result<String> {
    valid_name(name)?;
    let mut c = content.replace("\r\n", "\n");
    if !c.ends_with('\n') {
        c.push('\n');
    }
    hubctl(srv, &["put-env", name], Some(c.as_bytes())).await
}

pub async fn timer_log(srv: &Srv) -> Result<String> {
    hubctl(srv, &["timer-log", "120"], None).await
}

// ---------- GitHub (con `gh` del PC) ----------

async fn gh(args: &[&str]) -> Result<String> {
    let out = hidden_cmd(&find_exe(defaults::GH, defaults::GH_INSTALL))
        .args(args)
        .output()
        .await
        .map_err(|_| Error::Other("No encuentro GitHub CLI (gh). Instálalo e inicia sesión con `gh auth login`.".into()))?;
    if !out.status.success() {
        return Err(Error::Other(String::from_utf8_lossy(&out.stderr).trim().to_string()));
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

static REPO_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?:https?://github\.com/|git@github\.com:|ssh://git@github\.com/)?([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$").unwrap()
});

/// Extrae `dueño/repo` de un enlace de GitHub.
pub fn parse_repo(input: &str) -> Option<(String, String)> {
    let s = input.trim();
    let s = s.split(['?', '#']).next().unwrap_or(s);
    // https://github.com/o/r/tree/main → o/r
    let s = match s.find("github.com/") {
        Some(i) => {
            let rest: Vec<&str> = s[i + 11..].split('/').collect();
            if rest.len() >= 2 { format!("https://github.com/{}/{}", rest[0], rest[1]) } else { s.to_string() }
        }
        None => s.to_string(),
    };
    let c = REPO_RE.captures(&s)?;
    Some((c[1].to_string(), c[2].to_string()))
}

pub fn suggest_name(repo: &str) -> String {
    let mut n: String = repo
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    n = n.trim_matches('_').to_string();
    if n.is_empty() || !n.chars().next().unwrap().is_ascii_alphanumeric() {
        n = format!("app_{n}");
    }
    n.chars().take(40).collect()
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    pub full_name: String,
    pub ssh_url: String,
    pub default_branch: String,
    pub private: bool,
    pub description: String,
    pub has_dockerfile: bool,
    pub framework: String,
    pub suggested_name: String,
}

async fn gh_file(full: &str, path: &str, branch: &str) -> Option<String> {
    let out = gh(&["api", &format!("repos/{full}/contents/{path}?ref={branch}"), "--jq", ".content"])
        .await
        .ok()?;
    let b64: String = out.chars().filter(|c| !c.is_whitespace()).collect();
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).ok()?;
    String::from_utf8(bytes).ok()
}

fn detect_framework(pkg: Option<&str>, has_index_html: bool) -> String {
    let Some(pkg) = pkg else {
        return if has_index_html { "Estático".into() } else { "Desconocido".into() };
    };
    let v: Value = serde_json::from_str(pkg).unwrap_or(Value::Null);
    let has = |dep: &str| {
        ["dependencies", "devDependencies"]
            .iter()
            .any(|k| v.get(k).and_then(|d| d.get(dep)).is_some())
    };
    let workspace = v.get("workspaces").is_some();
    let name = if has("next") {
        "Next.js"
    } else if has("@sveltejs/kit") {
        "SvelteKit"
    } else if has("astro") {
        "Astro"
    } else if has("vite") {
        "Vite"
    } else if has("express") || has("fastify") || has("hono") {
        "Node (servidor)"
    } else {
        "Node"
    };
    if workspace { format!("{name} · monorepo") } else { name.into() }
}

pub async fn repo_info(url: &str) -> Result<RepoInfo> {
    let (owner, repo) = parse_repo(url).ok_or("No reconozco ese enlace de GitHub")?;
    let full = format!("{owner}/{repo}");
    let v: Value = serde_json::from_str(
        &gh(&["repo", "view", &full, "--json", "nameWithOwner,isPrivate,defaultBranchRef,sshUrl,description"]).await?,
    )?;
    let full = v["nameWithOwner"].as_str().unwrap_or(&full).to_string();
    let branch = v["defaultBranchRef"]["name"].as_str().unwrap_or("main").to_string();
    let (dockerfile, pkg, index) = tokio::join!(
        gh_file(&full, "Dockerfile", &branch),
        gh_file(&full, "package.json", &branch),
        gh_file(&full, "index.html", &branch),
    );
    Ok(RepoInfo {
        ssh_url: v["sshUrl"].as_str().map(String::from).unwrap_or_else(|| format!("git@github.com:{full}.git")),
        private: v["isPrivate"].as_bool().unwrap_or(false),
        description: v["description"].as_str().unwrap_or("").to_string(),
        has_dockerfile: dockerfile.is_some(),
        framework: detect_framework(pkg.as_deref(), index.is_some()),
        suggested_name: suggest_name(full.split('/').nth(1).unwrap_or(&repo)),
        default_branch: branch,
        full_name: full,
    })
}

// ---------- Crear y desplegar ----------

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CreateRequest {
    pub name: String,
    pub full_name: String,
    pub ssh_url: String,
    pub branch: String,
    /// Puerto interno; `None` = sitio estático.
    pub port: Option<u16>,
    pub sub: Option<String>,
    /// Dockerfile a guardar en dockerfiles/ (si el repo no trae el suyo).
    pub dockerfile: Option<String>,
    pub template: Option<String>,
    pub env: Option<String>,
    pub deploy_key: bool,
}

fn log(app: &AppHandle, name: &str, line: impl Into<String>) {
    let _ = app.emit("project-log", json!({ "name": name, "line": line.into() }));
}

/// Prepara el proyecto en el servidor (sin desplegar). Devuelve el puerto de Tailscale asignado.
pub async fn create(app: &AppHandle, srv: &Srv, r: CreateRequest) -> Result<u16> {
    valid_name(&r.name)?;
    let n = r.name.as_str();
    let st = status(srv).await?;
    if st.projects.iter().any(|p| p.name == n) {
        return Err(Error::validation(format!("Ya existe un proyecto llamado {n}")));
    }

    if r.deploy_key {
        log(app, n, "▸ Creando clave de despliegue en el servidor…");
        let pubkey = hubctl(srv, &["genkey", n], None).await?;
        log(app, n, format!("▸ Registrando la clave (solo lectura) en GitHub para {}…", r.full_name));
        match gh(&[
            "api", "-X", "POST", &format!("repos/{}/keys", r.full_name),
            "-f", &format!("title={} · {n} (Homelab Hub)", if st.hostname.is_empty() { "servidor" } else { &st.hostname }),
            "-f", &format!("key={}", pubkey.trim()),
            "-F", "read_only=true",
        ])
        .await
        {
            Ok(_) => log(app, n, "  ✓ Clave registrada"),
            Err(e) if e.to_string().contains("already in use") => log(app, n, "  ✓ La clave ya estaba registrada"),
            Err(e) => return Err(Error::Other(format!("GitHub rechazó la clave: {e}"))),
        }
    }

    log(app, n, "▸ Comprobando que el servidor puede leer el repositorio…");
    hubctl(srv, &["check", n, &r.ssh_url], None).await?;
    log(app, n, "  ✓ Acceso correcto");

    if let Some(df) = r.dockerfile.as_deref().filter(|d| !d.trim().is_empty()) {
        log(app, n, "▸ Guardando Dockerfile en dockerfiles/…");
        let tpl = r.template.clone().unwrap_or_default();
        if !tpl.is_empty() {
            valid_name(&tpl)?;
        }
        hubctl(srv, &["put-dockerfile", n, &tpl], Some(df.replace("\r\n", "\n").as_bytes())).await?;
    }
    if let Some(env) = r.env.as_deref().filter(|e| !e.trim().is_empty()) {
        log(app, n, "▸ Guardando variables en env/ (permisos 600)…");
        set_env(srv, n, env).await?;
    }

    log(app, n, "▸ Añadiendo a sites.conf, Caddy y docker-compose (con copia de seguridad)…");
    let mode = r.port.map(|p| p.to_string()).unwrap_or_else(|| "static".into());
    let sub = r.sub.clone().filter(|s| !s.trim().is_empty()).unwrap_or_else(|| ".".into());
    let out = hubctl(srv, &["add", n, &r.ssh_url, &r.branch, &mode, &sub], None).await?;
    let port = out
        .lines()
        .find_map(|l| l.strip_prefix("OK\t"))
        .and_then(|p| p.trim().parse().ok())
        .ok_or_else(|| format!("Respuesta inesperada: {out}"))?;
    log(app, n, format!("  ✓ Puerto asignado: {port}"));
    Ok(port)
}

/// Barra de progreso animada en el icono de la barra de tareas mientras hay despliegues.
fn taskbar_progress(app: &AppHandle, busy: bool) {
    use tauri::window::{ProgressBarState, ProgressBarStatus};
    if let Some(w) = app.get_window("main") {
        let status = if busy { ProgressBarStatus::Indeterminate } else { ProgressBarStatus::None };
        let _ = w.set_progress_bar(ProgressBarState { status: Some(status), progress: None });
    }
}

/// Lanza `deploy.sh <nombre>` y retransmite su salida en eventos `project-log`.
pub async fn deploy(app: &AppHandle, srv: &Srv, name: &str) -> Result<bool> {
    valid_name(name)?;
    if !DEPLOYING.lock().unwrap().insert(name.to_string()) {
        return Err("Ya hay un despliegue de este proyecto en marcha".into());
    }
    taskbar_progress(app, true);
    let result = deploy_inner(app, srv, name).await;
    DEPLOYING.lock().unwrap().remove(name);
    taskbar_progress(app, !DEPLOYING.lock().unwrap().is_empty());
    let ok = matches!(result, Ok(true));
    let _ = app.emit("project-done", json!({ "name": name, "ok": ok }));
    // Si estás en otra cosa, que te enteres igual.
    let focused = app
        .get_window("main")
        .and_then(|w| Some(w.is_visible().ok()? && w.is_focused().ok()?))
        .unwrap_or(false);
    // Un despliegue no es una caída: tiene su propio ajuste, no `notify_down`.
    let enabled = crate::db::load_settings(&app.state::<crate::AppState>().db.lock().unwrap()).notify_deploy;
    if !focused && enabled {
        let (title, body) = if ok {
            (format!("{name} desplegado"), "El despliegue ha terminado bien.".to_string())
        } else {
            (
                format!("Falló el despliegue de {name}"),
                result.as_ref().err().map(|e| e.to_string()).unwrap_or_else(|| "Pulsa para ver el registro.".into()),
            )
        };
        crate::notify::send(app, title, body, Some(json!({ "type": "view", "view": "projects" })));
    }
    result
}

async fn deploy_inner(app: &AppHandle, srv: &Srv, name: &str) -> Result<bool> {
    ensure(srv).await?;
    log(app, name, "▸ Pausando el timer y ejecutando deploy.sh…");
    let mut cmd = ssh::ssh_command(&srv.target, &format!("{} deploy {} 2>&1", srv.hubctl(), quote(name)))?;
    cmd.stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
    let mut child = cmd.spawn()?;
    let stdout = child.stdout.take().ok_or("sin salida")?;
    let mut lines = BufReader::new(stdout).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        log(app, name, line);
    }
    // deploy.sh termina con `exit $FAILED` (clone, fetch, build o arranque) y hubctl lo propaga.
    let status = child.wait().await?;
    let ok = status.success();
    log(app, name, if ok { "✓ Despliegue terminado".to_string() } else { "✗ El despliegue falló".to_string() });
    Ok(ok)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repo_links() {
        let want = Some(("octocat".to_string(), "hello-world".to_string()));
        assert_eq!(parse_repo("https://github.com/octocat/hello-world"), want);
        assert_eq!(parse_repo("https://github.com/octocat/hello-world.git"), want);
        assert_eq!(parse_repo("git@github.com:octocat/hello-world.git"), want);
        assert_eq!(parse_repo("https://github.com/octocat/hello-world/tree/main/src"), want);
        assert_eq!(parse_repo("octocat/hello-world"), want);
        assert_eq!(parse_repo("hola que tal"), None);
    }

    #[test]
    fn names() {
        assert_eq!(suggest_name("hello-world"), "hello_world");
        assert_eq!(suggest_name("Manga.Visor"), "manga_visor");
        assert!(valid_name("a;rm").is_err());
    }

    #[test]
    fn status_parsing() {
        let out = "V\t2\nH\tservidor.x.ts.net\t192.168.1.10\nS\tservidor\nN\t8447\nD\tactive\tmi-timer\nT\tanime_visor\n\
P\tmanga_visor\tgit@github.com:u/manga_visor.git\tmain\t3000\t.\t0\tfc304de\t1794907035\tQuitar algo (#14) \t0\trunning\t8444\t0\t0\t1\n\
P\tdemo\tgit@github.com:u/demo.git\tmain\t3000\t.\t1\t\t\t \t0\tnone\t\t1\t0\t1\n";
        let s = parse_status(out);
        assert_eq!(s.next_port, 8447);
        assert_eq!(s.templates, vec!["anime_visor"]);
        assert_eq!(s.projects.len(), 2);
        assert_eq!(s.projects[0].url.as_deref(), Some("https://servidor.x.ts.net:8444/"));
        assert_eq!(s.projects[0].subject, "Quitar algo (#14)");
        assert!(s.projects[1].paused && s.projects[1].has_env && s.projects[1].url.is_none());
        assert_eq!(s.hostname, "servidor");
        assert_eq!(s.timer_unit, "mi-timer");
    }

    #[test]
    fn status_legacy_and_lan_only() {
        // hubctl v1 (sin S ni nombre de timer) y servidor sin Tailscale.
        let out = "H\t\t192.168.1.10\nD\tactive\n\
P\tweb\tgit@github.com:u/web.git\tmain\tstatic\tdist\t0\t\t\t \t0\tstatic\t8443\t0\t0\t0\n";
        let s = parse_status(out);
        assert_eq!(s.projects[0].url.as_deref(), Some("https://192.168.1.10:8443/"));
        assert_eq!(s.timer_unit, defaults::TIMER_UNIT);
    }

    #[test]
    fn dirs() {
        assert!(valid_dir(defaults::PROJECTS_DIR) && valid_dir("/opt/hub") && valid_dir("~"));
        for bad in ["", "~/a b", "~/a;rm -rf /", "$HOME/x", "~/../etc", "carpeta", "~/x`id`"] {
            assert!(!valid_dir(bad), "{bad}");
        }
    }

    #[test]
    fn script_hash() {
        // Igual que `sha256sum archivo | cut -c1-16` en el servidor.
        assert_eq!(short_sha256(b"abc"), "ba7816bf8f01cfea");
        assert_eq!(SCRIPT_HASH.len(), HASH_LEN);
        // Se hashea lo que se sube: sin `\r`, aunque el checkout de Windows use CRLF.
        assert!(!script().contains('\r'));
        assert_eq!(*SCRIPT_HASH, short_sha256(script().as_bytes()));
    }

    #[test]
    fn frameworks() {
        assert_eq!(detect_framework(Some(r#"{"devDependencies":{"vite":"5"}}"#), false), "Vite");
        assert_eq!(detect_framework(Some(r#"{"dependencies":{"next":"15"}}"#), false), "Next.js");
        assert_eq!(detect_framework(None, true), "Estático");
    }
}

#[cfg(test)]
mod live {
    /// Solo lectura contra un servidor real:
    /// `$env:HUB_TEST_TARGET="usuario@servidor"; cargo test --lib projects::live -- --ignored --nocapture`
    /// Opcional: `HUB_TEST_DIR` (por defecto `defaults::PROJECTS_DIR`) y `HUB_TEST_REPO` para probar `gh`.
    #[tokio::test]
    #[ignore]
    async fn read_only_against_server() {
        let srv = super::Srv {
            target: std::env::var("HUB_TEST_TARGET").expect("define HUB_TEST_TARGET=usuario@servidor"),
            dir: std::env::var("HUB_TEST_DIR").unwrap_or_else(|_| crate::defaults::PROJECTS_DIR.into()),
        };
        let t = &srv;
        let s = super::status(t).await.expect("status");
        println!("LIVE host={} next_port={} timer={} templates={:?}", s.hostname, s.next_port, s.timer, s.templates);
        for p in &s.projects {
            println!("LIVE {} state={} commit={} url={:?} env={} key={} df={}", p.name, p.state, p.commit, p.url, p.has_env, p.has_key, p.has_dockerfile);
        }
        if let Some(first) = s.templates.first() {
            let tpl = super::template(t, first).await.expect("template");
            println!("LIVE template lines={}", tpl.lines().count());
        }
        if let Ok(repo) = std::env::var("HUB_TEST_REPO") {
            let info = super::repo_info(&repo).await.expect("gh");
            println!("LIVE repo {:?}", info);
        }
        let log = super::timer_log(t).await.expect("timer log");
        println!("LIVE timer log last: {:?}", log.lines().last());
    }
}
