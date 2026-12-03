use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use std::path::Path;

use crate::{
    defaults,
    util::{now, origin_key},
};
use crate::error::{Error, Result};

/// Esquema inicial (migración 1). Usa `IF NOT EXISTS` para que las bases creadas antes de
/// que existieran las migraciones (`user_version = 0`) la den por aplicada sin perder nada.
pub(crate) const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS apps(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  origin TEXT NOT NULL,
  icon_key TEXT,
  icon_data TEXT,
  category TEXT NOT NULL DEFAULT 'Otros',
  source TEXT NOT NULL DEFAULT 'manual',
  host TEXT,
  port INTEGER,
  container TEXT,
  image TEXT,
  is_new INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS apps_origin ON apps(origin);
CREATE TABLE IF NOT EXISTS ignored(origin TEXT PRIMARY KEY, name TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
";

/// Migraciones en orden: la posición + 1 es el `user_version` que deja cada una.
/// Para cambiar el esquema se añade una al final (p. ej. `"ALTER TABLE apps ADD COLUMN x TEXT;"`);
/// nunca se edita una que ya se haya publicado.
const MIGRATIONS: &[&str] = &[
    SCHEMA,
    // 2: icono elegido por el usuario (modo, color del símbolo y fondo de la imagen).
    "ALTER TABLE apps ADD COLUMN icon_mode TEXT;
     ALTER TABLE apps ADD COLUMN icon_color TEXT;
     ALTER TABLE apps ADD COLUMN icon_bg TEXT;",
];

/// Tamaño máximo de una imagen de icono guardada (data URL).
pub const MAX_ICON_DATA: usize = 400_000;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppEntry {
    pub id: i64,
    pub name: String,
    pub url: String,
    pub origin: String,
    pub icon_key: Option<String>,
    pub icon_data: Option<String>,
    /// Cómo se dibuja el icono: `None` = automático (imagen de la web, símbolo o inicial),
    /// `"symbol"` = símbolo + color, `"image"` = imagen subida por el usuario.
    pub icon_mode: Option<String>,
    pub icon_color: Option<String>,
    /// Fondo de la imagen: `"white"`, `"dark"` o `"none"`.
    pub icon_bg: Option<String>,
    pub category: String,
    pub source: String,
    pub host: Option<String>,
    pub port: Option<i64>,
    pub container: Option<String>,
    pub image: Option<String>,
    pub is_new: bool,
    pub pinned: bool,
    pub sort: i64,
    pub created_at: i64,
}

/// Datos para crear una app (manual o descubierta).
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct NewApp {
    pub name: String,
    pub url: String,
    pub icon_key: Option<String>,
    pub icon_data: Option<String>,
    pub icon_mode: Option<String>,
    pub icon_color: Option<String>,
    pub icon_bg: Option<String>,
    pub category: String,
    pub source: String,
    pub host: Option<String>,
    pub port: Option<i64>,
    pub container: Option<String>,
    pub image: Option<String>,
    pub is_new: bool,
}

#[derive(Deserialize, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AppPatch {
    pub name: Option<String>,
    pub url: Option<String>,
    pub category: Option<String>,
    /// En los campos de icono, una cadena vacía borra el valor.
    pub icon_key: Option<String>,
    pub icon_data: Option<String>,
    pub icon_mode: Option<String>,
    pub icon_color: Option<String>,
    pub icon_bg: Option<String>,
    pub pinned: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Destino SSH del servidor, p. ej. `usuario@mi-servidor`.
    pub ssh_target: String,
    /// Host para construir las URLs de los contenedores (vacío = derivado del SSH/Tailscale).
    pub docker_url_host: String,
    pub auto_add: bool,
    pub notify: bool,
    pub scan_enabled: bool,
    pub scan_self: bool,
    /// Equipos a escanear (vacío = todos los del tailnet en línea).
    pub scan_hosts: Vec<String>,
    pub extra_ports: Vec<u16>,
    pub discovery_interval_min: u64,
    pub health_interval_sec: u64,
    /// Cada cuánto se consulta la lista de contenedores Docker.
    pub docker_interval_sec: u64,
    /// Carpeta de despliegue de proyectos en el servidor (sites.conf, deploy.sh, Caddy…).
    pub projects_dir: String,
    /// Atajo global que abre el buscador desde cualquier sitio (vacío = desactivado).
    pub global_hotkey: String,
    /// Avisar cuando una app deja de responder o un contenedor se cae.
    pub notify_down: bool,
    /// Avisar cuando termina un despliegue de un proyecto (bien o mal).
    pub notify_deploy: bool,
    /// Carpeta del servidor, relativa a la personal, donde se guarda lo que se envía.
    pub upload_dir: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            ssh_target: String::new(),
            docker_url_host: String::new(),
            projects_dir: defaults::PROJECTS_DIR.into(),
            auto_add: true,
            notify: true,
            scan_enabled: true,
            scan_self: false,
            scan_hosts: vec![],
            extra_ports: vec![],
            discovery_interval_min: defaults::DISCOVERY_INTERVAL_MIN,
            health_interval_sec: defaults::HEALTH_INTERVAL_SEC,
            docker_interval_sec: defaults::DOCKER_INTERVAL_SEC,
            global_hotkey: defaults::GLOBAL_HOTKEY.into(),
            notify_down: true,
            notify_deploy: true,
            upload_dir: defaults::UPLOAD_DIR.into(),
        }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Ignored {
    pub origin: String,
    pub name: Option<String>,
    pub created_at: i64,
}

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let mut c = Connection::open(path)?;
    c.execute_batch("PRAGMA journal_mode=WAL;")?;
    migrate(&mut c)?;
    Ok(c)
}

/// Aplica las migraciones que falten, cada una en su transacción junto con su `user_version`.
fn migrate(c: &mut Connection) -> rusqlite::Result<()> {
    let current: usize = c.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(current) {
        let tx = c.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", i + 1)?;
        tx.commit()?;
    }
    Ok(())
}

fn row_to_app(r: &Row) -> rusqlite::Result<AppEntry> {
    Ok(AppEntry {
        id: r.get(0)?,
        name: r.get(1)?,
        url: r.get(2)?,
        origin: r.get(3)?,
        icon_key: r.get(4)?,
        icon_data: r.get(5)?,
        category: r.get(6)?,
        source: r.get(7)?,
        host: r.get(8)?,
        port: r.get(9)?,
        container: r.get(10)?,
        image: r.get(11)?,
        is_new: r.get::<_, i64>(12)? != 0,
        pinned: r.get::<_, i64>(13)? != 0,
        sort: r.get(14)?,
        created_at: r.get(15)?,
        icon_mode: r.get(16)?,
        icon_color: r.get(17)?,
        icon_bg: r.get(18)?,
    })
}

const COLS: &str = "id,name,url,origin,icon_key,icon_data,category,source,host,port,container,image,is_new,pinned,sort,created_at,icon_mode,icon_color,icon_bg";

pub fn list(c: &Connection) -> rusqlite::Result<Vec<AppEntry>> {
    let mut st = c.prepare(&format!("SELECT {COLS} FROM apps ORDER BY sort, id"))?;
    let rows = st.query_map([], row_to_app)?;
    rows.collect()
}

pub fn get(c: &Connection, id: i64) -> rusqlite::Result<Option<AppEntry>> {
    c.query_row(
        &format!("SELECT {COLS} FROM apps WHERE id=?1"),
        [id],
        row_to_app,
    )
    .optional()
}

pub fn insert(c: &Connection, a: &NewApp) -> Result<i64> {
    let origin = origin_key(&a.url).ok_or_else(|| Error::validation("URL no válida"))?;
    let category = if a.category.trim().is_empty() {
        defaults::CATEGORY.to_string()
    } else {
        a.category.trim().to_string()
    };
    let source = if a.source.is_empty() { "manual" } else { &a.source };
    let sort: i64 = c
        .query_row("SELECT COALESCE(MAX(sort),0)+1 FROM apps", [], |r| r.get(0))?;
    c.execute(
        "INSERT INTO apps(name,url,origin,icon_key,icon_data,category,source,host,port,container,image,is_new,pinned,sort,created_at,icon_mode,icon_color,icon_bg)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,0,?13,?14,?15,?16,?17)",
        params![
            a.name.trim(),
            a.url.trim(),
            origin,
            a.icon_key,
            a.icon_data,
            category,
            source,
            a.host,
            a.port,
            a.container,
            a.image,
            a.is_new as i64,
            sort,
            now(),
            a.icon_mode,
            a.icon_color,
            a.icon_bg
        ],
    )?;
    Ok(c.last_insert_rowid())
}

pub fn update(c: &Connection, id: i64, p: &AppPatch) -> Result<()> {
    if let Some(v) = &p.name {
        c.execute("UPDATE apps SET name=?1 WHERE id=?2", params![v.trim(), id])?;
    }
    if let Some(v) = &p.url {
        crate::util::web_url(v)?;
        let origin = origin_key(v).ok_or_else(|| Error::validation("URL no válida"))?;
        c.execute(
            "UPDATE apps SET url=?1, origin=?2 WHERE id=?3",
            params![v.trim(), origin, id],
        )?;
    }
    if let Some(v) = &p.category {
        c.execute("UPDATE apps SET category=?1 WHERE id=?2", params![v.trim(), id])?;
    }
    if let Some(v) = &p.icon_data {
        if v.len() > MAX_ICON_DATA {
            return Err(Error::validation("La imagen es demasiado grande"));
        }
        if !v.is_empty() && !v.starts_with("data:image/") {
            return Err(Error::validation("La imagen no es válida"));
        }
    }
    let icon_fields = [
        ("icon_key", &p.icon_key),
        ("icon_data", &p.icon_data),
        ("icon_mode", &p.icon_mode),
        ("icon_color", &p.icon_color),
        ("icon_bg", &p.icon_bg),
    ];
    for (col, v) in icon_fields {
        if let Some(v) = v {
            let v = Some(v.trim()).filter(|s| !s.is_empty());
            c.execute(&format!("UPDATE apps SET {col}=?1 WHERE id=?2"), params![v, id])?;
        }
    }
    if let Some(v) = p.pinned {
        c.execute("UPDATE apps SET pinned=?1 WHERE id=?2", params![v as i64, id])?;
    }
    Ok(())
}

/// Borra una app. Si vino del descubrimiento, se recuerda para no volver a añadirla.
pub fn delete(c: &Connection, id: i64) -> Result<()> {
    if let Some(a) = get(c, id)? {
        if a.source != "manual" {
            c.execute(
                "INSERT OR REPLACE INTO ignored(origin,name,created_at) VALUES(?1,?2,?3)",
                params![a.origin, a.name, now()],
            )?;
        }
        c.execute("DELETE FROM apps WHERE id=?1", [id])?;
    }
    Ok(())
}

pub fn reorder(c: &mut Connection, ids: &[i64]) -> Result<()> {
    let tx = c.transaction()?;
    for (i, id) in ids.iter().enumerate() {
        tx.execute("UPDATE apps SET sort=?1 WHERE id=?2", params![i as i64, id])?;
    }
    tx.commit().map_err(Error::from)
}

pub fn mark_seen(c: &Connection) -> Result<()> {
    c.execute("UPDATE apps SET is_new=0 WHERE is_new=1", [])
        .map(|_| ())
        .map_err(Error::from)
}

pub fn find_by_origin(c: &Connection, origin: &str) -> Option<AppEntry> {
    c.query_row(
        &format!("SELECT {COLS} FROM apps WHERE origin=?1 LIMIT 1"),
        [origin],
        row_to_app,
    )
    .optional()
    .ok()
    .flatten()
}

pub fn set_container(c: &Connection, id: i64, container: &str, image: &str) {
    let _ = c.execute(
        "UPDATE apps SET container=?1, image=?2 WHERE id=?3",
        params![container, image, id],
    );
}

pub fn is_ignored(c: &Connection, origin: &str) -> bool {
    c.query_row("SELECT 1 FROM ignored WHERE origin=?1", [origin], |_| Ok(()))
        .optional()
        .ok()
        .flatten()
        .is_some()
}

pub fn ignored_list(c: &Connection) -> rusqlite::Result<Vec<Ignored>> {
    let mut st = c.prepare("SELECT origin,name,created_at FROM ignored ORDER BY created_at DESC")?;
    let rows = st.query_map([], |r| {
        Ok(Ignored {
            origin: r.get(0)?,
            name: r.get(1)?,
            created_at: r.get(2)?,
        })
    })?;
    rows.collect()
}

pub fn unignore(c: &Connection, origin: &str) -> Result<()> {
    c.execute("DELETE FROM ignored WHERE origin=?1", [origin])
        .map(|_| ())
        .map_err(Error::from)
}

pub fn load_settings(c: &Connection) -> Settings {
    c.query_row("SELECT value FROM settings WHERE key='settings'", [], |r| {
        r.get::<_, String>(0)
    })
    .optional()
    .ok()
    .flatten()
    .and_then(|s| serde_json::from_str::<Settings>(&s).ok())
    .map(|mut s| {
        if s.projects_dir.trim().is_empty() {
            s.projects_dir = defaults::PROJECTS_DIR.into();
        }
        s
    })
    .unwrap_or_default()
}

/// Configuración exportable: ajustes + apps (para copiarla a otro PC o compartirla).
#[derive(Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ConfigExport {
    pub version: u32,
    pub settings: Settings,
    pub apps: Vec<NewApp>,
}

pub fn export_config(c: &Connection, settings: Settings) -> Result<ConfigExport> {
    let apps = list(c)?;
    Ok(ConfigExport {
        version: 1,
        settings,
        apps: apps
            .into_iter()
            .map(|a| NewApp {
                name: a.name,
                url: a.url,
                icon_key: a.icon_key,
                icon_data: a.icon_data,
                icon_mode: a.icon_mode,
                icon_color: a.icon_color,
                icon_bg: a.icon_bg,
                category: a.category,
                source: a.source,
                host: a.host,
                port: a.port,
                container: a.container,
                image: a.image,
                is_new: false,
            })
            .collect(),
    })
}

/// Añade las apps cuyo origen aún no exista (los ajustes los guarda `AppState::save_settings`).
/// Devuelve cuántas apps se añadieron.
pub fn import_config(c: &Connection, cfg: &ConfigExport) -> Result<usize> {
    let mut added = 0;
    for a in &cfg.apps {
        let Some(origin) = origin_key(&a.url) else { continue };
        if find_by_origin(c, &origin).is_none() {
            insert(c, a)?;
            added += 1;
        }
    }
    Ok(added)
}

pub fn save_settings(c: &Connection, s: &Settings) -> Result<()> {
    let v = serde_json::to_string(s)?;
    c.execute(
        "INSERT OR REPLACE INTO settings(key,value) VALUES('settings',?1)",
        [v],
    )
    .map(|_| ())
    .map_err(Error::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user_version(c: &Connection) -> usize {
        c.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap()
    }

    fn tables(c: &Connection) -> Vec<String> {
        let mut st = c.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").unwrap();
        st.query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).filter(|t: &String| !t.starts_with("sqlite_")).collect()
    }

    #[test]
    fn new_database_gets_every_migration() {
        let mut c = Connection::open_in_memory().unwrap();
        migrate(&mut c).unwrap();
        assert_eq!(user_version(&c), MIGRATIONS.len());
        assert_eq!(tables(&c), ["apps", "ignored", "settings"]);
        // Volver a abrir no repite nada.
        migrate(&mut c).unwrap();
        assert_eq!(user_version(&c), MIGRATIONS.len());
    }

    #[test]
    fn icon_choice_is_saved_and_cleared() {
        let mut c = Connection::open_in_memory().unwrap();
        migrate(&mut c).unwrap();
        let id = insert(&c, &NewApp { name: "A".into(), url: "http://a:1".into(), ..Default::default() }).unwrap();
        let set = AppPatch {
            icon_mode: Some("symbol".into()),
            icon_key: Some("book".into()),
            icon_color: Some("#1f6fe0".into()),
            ..Default::default()
        };
        update(&c, id, &set).unwrap();
        let a = get(&c, id).unwrap().unwrap();
        assert_eq!((a.icon_mode.as_deref(), a.icon_key.as_deref(), a.icon_color.as_deref()), (Some("symbol"), Some("book"), Some("#1f6fe0")));
        // Cadena vacía = borrar; lo que no viene en el parche no cambia.
        update(&c, id, &AppPatch { icon_mode: Some(String::new()), ..Default::default() }).unwrap();
        let a = get(&c, id).unwrap().unwrap();
        assert_eq!((a.icon_mode, a.icon_key.as_deref()), (None, Some("book")));
        // Solo se aceptan imágenes en data URL.
        assert!(update(&c, id, &AppPatch { icon_data: Some("http://x/y.png".into()), ..Default::default() }).is_err());
    }

    #[test]
    fn existing_database_keeps_its_data() {
        // Base creada por una versión sin migraciones: tablas hechas y user_version = 0.
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute("INSERT INTO ignored(origin,name,created_at) VALUES('http://a:1','A',1)", []).unwrap();
        assert_eq!(user_version(&c), 0);
        migrate(&mut c).unwrap();
        assert_eq!(user_version(&c), MIGRATIONS.len());
        assert_eq!(ignored_list(&c).unwrap().len(), 1);
    }
}
