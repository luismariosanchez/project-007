//! Archivos del servidor: explorar, subir, descargar y papelera (por SSH).

use std::{
    collections::HashMap,
    path::Path,
    process::Stdio,
    sync::{Arc, LazyLock},
};

use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Manager, State,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::{Child, ChildStdin},
};

use super::ssh_target;
use crate::error::{Error, Result};
use crate::files::{self, Listing, TextFile, TrashItem, Tree};
use crate::{ssh, AppState};

/// Ejecuta un script de `files` con sus argumentos y devuelve la salida tal cual.
async fn run(state: &AppState, body: &str, args: &[&str]) -> Result<Vec<u8>> {
    let t = ssh_target(state)?;
    let (cmd, script) = files::script(body, args);
    ssh::ssh_bytes(&t, &cmd, Some(script.as_bytes())).await
}

#[tauri::command]
pub async fn files_list(state: State<'_, AppState>, path: String) -> Result<Listing> {
    files::check_rel(&path)?;
    Ok(files::parse_list(&run(&state, files::LIST, &[&path]).await?))
}

#[tauri::command]
pub async fn files_mkdir(state: State<'_, AppState>, path: String, name: String) -> Result<()> {
    files::check_rel(&path)?;
    files::check_name(&name)?;
    run(&state, files::MKDIR, &[&path, &name]).await.map(|_| ())
}

#[tauri::command]
pub async fn files_rename(state: State<'_, AppState>, path: String, name: String) -> Result<()> {
    files::check_rel(&path)?;
    files::check_name(&name)?;
    if path.is_empty() {
        return Err(Error::validation("No se puede cambiar el nombre de tu carpeta personal"));
    }
    run(&state, files::RENAME, &[&path, &name]).await.map(|_| ())
}

/// Mueve a la papelera. Devuelve los ids de lo movido (para poder deshacerlo).
#[tauri::command]
pub async fn files_trash(state: State<'_, AppState>, paths: Vec<String>) -> Result<Vec<String>> {
    if paths.is_empty() || paths.iter().any(|p| p.is_empty() || !files::valid_rel(p)) {
        return Err(Error::validation("Ruta no válida"));
    }
    let args: Vec<&str> = paths.iter().map(String::as_str).collect();
    let out = run(&state, files::TRASH, &args).await?;
    Ok(String::from_utf8_lossy(&out).lines().filter(|l| files::valid_trash_id(l)).map(String::from).collect())
}

#[tauri::command]
pub async fn files_trash_list(state: State<'_, AppState>) -> Result<Vec<TrashItem>> {
    Ok(files::parse_trash(&run(&state, files::TRASH_LIST, &[]).await?))
}

#[tauri::command]
pub async fn files_restore(state: State<'_, AppState>, id: String) -> Result<()> {
    if !files::valid_trash_id(&id) {
        return Err(Error::validation("Elemento de la papelera no válido"));
    }
    run(&state, files::RESTORE, &[&id]).await.map(|_| ())
}

#[tauri::command]
pub async fn files_delete(state: State<'_, AppState>, ids: Vec<String>) -> Result<()> {
    if ids.is_empty() || !ids.iter().all(|i| files::valid_trash_id(i)) {
        return Err(Error::validation("Elemento de la papelera no válido"));
    }
    let args: Vec<&str> = ids.iter().map(String::as_str).collect();
    run(&state, files::DELETE, &args).await.map(|_| ())
}

#[tauri::command]
pub async fn files_empty_trash(state: State<'_, AppState>) -> Result<()> {
    run(&state, files::EMPTY_TRASH, &[]).await.map(|_| ())
}

/// Contenido de un archivo pequeño (miniaturas y vista previa). Llega a la interfaz como
/// `ArrayBuffer`, sin pasar por JSON.
#[tauri::command]
pub async fn files_read(state: State<'_, AppState>, path: String) -> Result<Response> {
    files::check_rel(&path)?;
    let max = files::MAX_PREVIEW_BYTES.to_string();
    Ok(Response::new(run(&state, files::READ, &[&path, &max]).await?))
}

/* ---------- Editor de proyectos ---------- */

/// Archivos y carpetas de un proyecto (sin lo oculto ni `node_modules`, `dist`…).
#[tauri::command]
pub async fn files_tree(state: State<'_, AppState>, path: String) -> Result<Tree> {
    files::check_rel(&path)?;
    Ok(files::parse_tree(&run(&state, files::TREE, &[&path]).await?))
}

/// Abre un archivo en el editor: su texto (o nada, si no es texto) y su huella.
#[tauri::command]
pub async fn files_open_text(state: State<'_, AppState>, path: String) -> Result<TextFile> {
    files::check_rel(&path)?;
    let max = files::MAX_EDIT_BYTES.to_string();
    Ok(files::text_file(run(&state, files::READ, &[&path, &max]).await?))
}

/// Guarda un archivo de texto. Con `expected` (la huella que dio `files_open_text`), se niega
/// si alguien lo cambió en el servidor mientras tanto; sin ella, lo sobrescribe. Devuelve la
/// huella nueva.
#[tauri::command]
pub async fn files_save_text(state: State<'_, AppState>, path: String, text: String, expected: Option<String>) -> Result<String> {
    files::check_rel(&path)?;
    if path.is_empty() {
        return Err(Error::validation("Ruta no válida"));
    }
    let expected = expected.unwrap_or_default();
    if !expected.is_empty() && (expected.len() != 64 || !expected.chars().all(|c| c.is_ascii_hexdigit())) {
        return Err(Error::validation("Huella no válida"));
    }
    let t = ssh_target(&state)?;
    match ssh::ssh_bytes(&t, &files::save_cmd(&path, &expected), Some(text.as_bytes())).await {
        Ok(_) => Ok(files::hash(text.as_bytes())),
        Err(Error::Ssh(m)) if m.trim_end().ends_with("CAMBIADO") => {
            Err(Error::Other(format!("{}: alguien cambió este archivo en el servidor desde que lo abriste", files::CHANGED)))
        }
        Err(e) => Err(e),
    }
}

/// Descarga archivos a la carpeta Descargas del ordenador. Devuelve dónde quedó cada uno.
#[tauri::command]
pub async fn files_download(app: AppHandle, state: State<'_, AppState>, paths: Vec<String>) -> Result<Vec<String>> {
    if paths.is_empty() || paths.iter().any(|p| p.is_empty() || !files::valid_rel(p)) {
        return Err(Error::validation("Ruta no válida"));
    }
    let t = ssh_target(&state)?;
    let dir = app.path().download_dir()?;
    tokio::fs::create_dir_all(&dir).await?;
    let mut saved = Vec::new();
    for p in &paths {
        let name = p.rsplit('/').next().unwrap_or(p);
        let dest = files::free_local_name(&dir, name);
        download_one(&t, p, &dest).await?;
        saved.push(dest.to_string_lossy().into_owned());
    }
    Ok(saved)
}

async fn download_one(target: &str, rel: &str, dest: &Path) -> Result<()> {
    let (cmd, script) = files::script(files::DOWNLOAD, &[rel]);
    let mut c = ssh::ssh_command(target, &cmd)?;
    c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| Error::Ssh(format!("No se pudo ejecutar ssh: {e}")))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(script.as_bytes()).await?;
    }
    let mut stdout = child.stdout.take().ok_or("ssh sin salida")?;
    let mut stderr = child.stderr.take().ok_or("ssh sin salida de errores")?;
    let mut file = tokio::fs::File::create(dest).await?;
    let mut err = Vec::new();
    let (copied, _) = tokio::join!(tokio::io::copy(&mut stdout, &mut file), stderr.read_to_end(&mut err));
    let status = child.wait().await?;
    let flushed = file.flush().await;
    drop(file);
    if copied.is_err() || flushed.is_err() || !status.success() {
        let _ = tokio::fs::remove_file(dest).await;
        let msg = String::from_utf8_lossy(&err).trim().to_string();
        return Err(Error::Ssh(if msg.is_empty() { "No se pudo descargar".into() } else { msg }));
    }
    Ok(())
}

/* ---------- Subidas por trozos ---------- */

/// Una subida en marcha: un `ssh` cuya entrada estándar va recibiendo el archivo.
struct Upload {
    child: Option<Child>,
    stdin: Option<ChildStdin>,
}

type Uploads = parking_lot::Mutex<HashMap<String, Arc<tokio::sync::Mutex<Upload>>>>;
static UPLOADS: LazyLock<Uploads> = LazyLock::new(Default::default);

fn valid_upload_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn upload(id: &str) -> Result<Arc<tokio::sync::Mutex<Upload>>> {
    UPLOADS.lock().get(id).cloned().ok_or_else(|| Error::validation("Esa subida ya no está en marcha"))
}

/// Empieza a subir un archivo a la carpeta `dir`. Los datos llegan después con `files_upload_chunk`.
#[tauri::command]
pub async fn files_upload_start(state: State<'_, AppState>, id: String, dir: String, name: String) -> Result<()> {
    if !valid_upload_id(&id) {
        return Err(Error::validation("Subida no válida"));
    }
    files::check_rel(&dir)?;
    files::check_name(&name)?;
    let t = ssh_target(&state)?;
    let mut c = ssh::ssh_command(&t, &files::upload_cmd(&dir, &name))?;
    c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| Error::Ssh(format!("No se pudo ejecutar ssh: {e}")))?;
    let stdin = child.stdin.take();
    let up = Upload { child: Some(child), stdin };
    UPLOADS.lock().insert(id, Arc::new(tokio::sync::Mutex::new(up)));
    Ok(())
}

/// Un trozo del archivo: el cuerpo de la petición son los bytes y la cabecera `x-upload-id`, la subida.
#[tauri::command]
pub async fn files_upload_chunk(request: Request<'_>) -> Result<()> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err(Error::validation("Faltan los datos del archivo"));
    };
    let id = request
        .headers()
        .get("x-upload-id")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| Error::validation("Subida no válida"))?
        .to_string();
    let data = data.clone();
    let up = upload(&id)?;
    let mut up = up.lock().await;
    let stdin = up.stdin.as_mut().ok_or("La subida ya terminó")?;
    if stdin.write_all(&data).await.is_err() {
        return Err(Error::Ssh("Se cortó la conexión con el servidor".into()));
    }
    Ok(())
}

/// Termina la subida y devuelve el nombre con el que quedó (puede ser «foto (2).jpg»).
#[tauri::command]
pub async fn files_upload_finish(id: String) -> Result<String> {
    let up = upload(&id)?;
    UPLOADS.lock().remove(&id);
    let mut up = up.lock().await;
    if let Some(mut stdin) = up.stdin.take() {
        let _ = stdin.shutdown().await;
    }
    let child = up.child.take().ok_or("La subida ya terminó")?;
    let out = child.wait_with_output().await?;
    if !out.status.success() {
        let msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(Error::Ssh(if msg.is_empty() { "No se pudo guardar el archivo en el servidor".into() } else { msg }));
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// Corta la subida. En el servidor se borra el archivo a medias.
#[tauri::command]
pub async fn files_upload_cancel(id: String) -> Result<()> {
    let Some(up) = UPLOADS.lock().remove(&id) else { return Ok(()) };
    let mut up = up.lock().await;
    up.stdin.take();
    if let Some(mut child) = up.child.take() {
        let _ = child.kill().await;
    }
    Ok(())
}
