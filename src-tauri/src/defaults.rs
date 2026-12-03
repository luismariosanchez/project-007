//! Valores por defecto y constantes de la app, en un solo sitio.
//!
//! Lo que también necesita la interfaz se le pasa con el comando `get_defaults`.
//! Los scripts del servidor (`server/hubctl.sh`, `server/deploy.sh`) tienen sus propios valores
//! porque corren allí, pero deben coincidir con estos: lo comprueban los tests de abajo.

use serde::Serialize;
use std::time::Duration;

// ---------- Servidor de despliegue ----------

/// Carpeta de despliegue de proyectos en el servidor.
pub const PROJECTS_DIR: &str = "~/webserver";
/// Carpeta (dentro de la personal del servidor) donde va lo que se manda con «Enviar al servidor».
pub const UPLOAD_DIR: &str = "Compartido";
/// Unidades systemd --user del despliegue periódico (`$TIMER.timer` / `$TIMER.service`).
pub const TIMER_UNIT: &str = "web-deploy";
// Solo los usan los scripts del servidor; aquí están para comprobar que coinciden (tests).
#[cfg_attr(not(test), allow(dead_code))]
/// Contenedor de Caddy que hace de proxy.
pub const PROXY_CONTAINER: &str = "hub-caddy";
#[cfg_attr(not(test), allow(dead_code))]
/// Red de Docker compartida por Caddy y los contenedores `site-*`.
pub const DOCKER_NETWORK: &str = "web";
#[cfg_attr(not(test), allow(dead_code))]
/// Etiqueta de las imágenes que construye `deploy.sh` (el `prune` solo borra esas).
pub const IMAGE_LABEL: &str = "homelab-hub=1";
/// Nombre válido de proyecto (igual que `valid_name` en `hubctl.sh`).
pub const PROJECT_NAME_RE: &str = r"^[a-z0-9][a-z0-9_]{0,40}$";

// ---------- Apps e interfaz ----------

/// Categoría de las apps que no tienen otra.
pub const CATEGORY: &str = "Otros";
/// Atajo global del buscador.
pub const GLOBAL_HOTKEY: &str = "Alt+Space";
/// Etiqueta del webview de la interfaz principal.
pub const UI_LABEL: &str = "ui";

// ---------- Intervalos ----------

/// Descubrimiento automático (minutos) y mínimo permitido.
pub const DISCOVERY_INTERVAL_MIN: u64 = 10;
pub const DISCOVERY_INTERVAL_MIN_MIN: u64 = 1;
/// Comprobación de salud de las apps (segundos) y mínimo permitido.
pub const HEALTH_INTERVAL_SEC: u64 = 30;
pub const HEALTH_INTERVAL_SEC_MIN: u64 = 10;
/// Consulta de contenedores Docker (segundos) y mínimo permitido.
pub const DOCKER_INTERVAL_SEC: u64 = 60;
pub const DOCKER_INTERVAL_SEC_MIN: u64 = 15;
/// Espera tras una acción sobre un contenedor antes de volver a leer la lista.
pub const DOCKER_REFRESH_DELAY: Duration = Duration::from_secs(2);
/// Buscar actualizaciones: primera vez tras arrancar y luego periódicamente.
pub const UPDATE_FIRST_CHECK: Duration = Duration::from_secs(30);
pub const UPDATE_INTERVAL: Duration = Duration::from_secs(6 * 3600);
/// Retraso de las tareas de fondo al arrancar (descubrimiento inicial, etc.).
pub const STARTUP_DELAY: Duration = Duration::from_secs(3);

// ---------- Timeouts y límites ----------

/// `ConnectTimeout` de SSH (segundos).
pub const SSH_CONNECT_TIMEOUT_SEC: u64 = 8;
/// Timeout total de las peticiones HTTP a los servicios del homelab (segundos).
pub const HTTP_TIMEOUT_SEC: u64 = 5;
/// Timeout de la comprobación de salud (algo más holgado que el resto).
pub const HEALTH_HTTP_TIMEOUT_SEC: u64 = 6;
/// Timeout de conexión HTTP.
pub const HTTP_CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
/// Escaneo de puertos: espera por puerto y conexiones en paralelo.
pub const SCAN_PORT_TIMEOUT: Duration = Duration::from_millis(800);
pub const SCAN_CONCURRENCY: usize = 128;

// ---------- Programas externos en Windows ----------

// Nombre del programa (se busca en el PATH) y dónde suele instalarse, relativo a `%ProgramFiles%`.
pub const GH: &str = "gh";
pub const GH_INSTALL: &[&str] = &[r"GitHub CLI\gh.exe"];
pub const TAILSCALE: &str = "tailscale";
pub const TAILSCALE_INSTALL: &[&str] = &[r"Tailscale\tailscale.exe"];

/// Lo que la interfaz necesita conocer.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Defaults {
    pub projects_dir: &'static str,
    pub upload_dir: &'static str,
    pub timer_unit: &'static str,
    pub project_name_re: &'static str,
    pub category: &'static str,
    pub global_hotkey: &'static str,
    pub ui_label: &'static str,
    pub discovery_interval_min: u64,
    pub discovery_interval_min_min: u64,
    pub health_interval_sec: u64,
    pub health_interval_sec_min: u64,
    pub docker_interval_sec: u64,
    pub docker_interval_sec_min: u64,
}

#[tauri::command]
pub fn get_defaults() -> Defaults {
    Defaults {
        projects_dir: PROJECTS_DIR,
        upload_dir: UPLOAD_DIR,
        timer_unit: TIMER_UNIT,
        project_name_re: PROJECT_NAME_RE,
        category: CATEGORY,
        global_hotkey: GLOBAL_HOTKEY,
        ui_label: UI_LABEL,
        discovery_interval_min: DISCOVERY_INTERVAL_MIN,
        discovery_interval_min_min: DISCOVERY_INTERVAL_MIN_MIN,
        health_interval_sec: HEALTH_INTERVAL_SEC,
        health_interval_sec_min: HEALTH_INTERVAL_SEC_MIN,
        docker_interval_sec: DOCKER_INTERVAL_SEC,
        docker_interval_sec_min: DOCKER_INTERVAL_SEC_MIN,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HUBCTL: &str = include_str!("../server/hubctl.sh");
    const DEPLOY_SH: &str = include_str!("../server/deploy.sh");

    /// `VAR=valor` al principio de una línea (con o sin comentario detrás).
    fn assigns(script: &str, var: &str, value: &str) -> bool {
        script.lines().any(|l| {
            l.strip_prefix(&format!("{var}="))
                .and_then(|rest| rest.split_whitespace().next())
                == Some(value)
        })
    }

    #[test]
    fn hubctl_coincide_con_defaults() {
        assert!(assigns(HUBCTL, "TIMER", TIMER_UNIT), "TIMER en hubctl.sh");
        assert!(assigns(HUBCTL, "PROXY", PROXY_CONTAINER), "PROXY en hubctl.sh");
        assert!(assigns(HUBCTL, "NETWORK", DOCKER_NETWORK), "NETWORK en hubctl.sh");
        assert!(
            HUBCTL.contains(&format!("=~ {PROJECT_NAME_RE} ]]")),
            "valid_name en hubctl.sh"
        );
    }

    #[test]
    fn deploy_coincide_con_defaults() {
        assert!(assigns(DEPLOY_SH, "PROXY", PROXY_CONTAINER), "PROXY en deploy.sh");
        assert!(assigns(DEPLOY_SH, "NETWORK", DOCKER_NETWORK), "NETWORK en deploy.sh");
        assert!(assigns(DEPLOY_SH, "IMAGE_LABEL", IMAGE_LABEL), "IMAGE_LABEL en deploy.sh");
    }

    #[test]
    fn el_prune_solo_borra_imagenes_del_hub() {
        let prunes: Vec<&str> = DEPLOY_SH.lines().filter(|l| l.contains("image prune")).collect();
        assert!(!prunes.is_empty());
        for l in prunes {
            assert!(l.contains("--filter \"label=$IMAGE_LABEL\""), "prune sin filtro: {l}");
        }
        assert!(DEPLOY_SH.contains("docker build -q --label \"$IMAGE_LABEL\""));
    }

    #[test]
    fn la_categoria_por_defecto_esta_en_el_esquema() {
        assert!(crate::db::SCHEMA.contains(&format!("DEFAULT '{CATEGORY}'")));
    }
}
