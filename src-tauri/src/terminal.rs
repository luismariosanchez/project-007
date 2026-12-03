//! Terminales integradas: `ssh -tt servidor` o `docker exec -it` en un contenedor, sobre una
//! pseudoconsola (ConPTY en Windows). La salida viaja a xterm.js por un canal IPC.

use base64::Engine;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::{
    collections::HashMap,
    io::{Read, Write},
    sync::atomic::{AtomicU64, Ordering},
};
use parking_lot::Mutex;
use tauri::{ipc::Channel, AppHandle, Manager, State};

use crate::{discovery::docker, ssh, AppState};
use crate::error::{Error, Result};

#[derive(Serialize, Clone)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum TermEvent {
    /// Bytes de salida en base64 (pueden cortar un carácter UTF-8 por la mitad).
    Data { d: String },
    Exit { code: Option<u32> },
}

/// Distingue las sesiones si una apertura reemplaza otra con el mismo id.
static GEN: AtomicU64 = AtomicU64::new(0);

struct Session {
    gen: u64,
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

#[derive(Default)]
pub struct Terms(Mutex<HashMap<String, Session>>);

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 }
}

/// Abre una terminal en el servidor (o dentro de `container`).
#[tauri::command]
// Es un comando Tauri: los argumentos llegan sueltos desde el frontend (invoke("term_open", {...})).
#[allow(clippy::too_many_arguments)]
pub fn term_open(
    app: AppHandle,
    state: State<AppState>,
    terms: State<Terms>,
    id: String,
    container: Option<String>,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
    on_event: Channel<TermEvent>,
) -> Result<()> {
    let target = crate::commands::ssh_target(&state)?;
    if !ssh::valid_target(&target) {
        return Err(Error::validation(ssh::INVALID_TARGET));
    }
    let mut cmd = CommandBuilder::new("ssh");
    // Solicita una PTY remota aunque OpenSSH no detecte la pseudoconsola local.
    cmd.arg("-tt");
    cmd.args(ssh::base_args());
    cmd.arg(&target);
    if let Some(c) = container.as_deref().filter(|c| !c.is_empty()) {
        if !docker::valid_name(c) {
            return Err(Error::validation("Nombre de contenedor no válido"));
        }
        cmd.arg(format!(
            "docker exec -it {c} sh -c \"command -v bash >/dev/null 2>&1 && exec bash || exec sh\""
        ));
    } else if let Some(dir) = cwd.as_deref().filter(|d| !d.is_empty()) {
        // Una carpeta de la personal (p. ej. un proyecto): se entra en ella y se abre la shell de siempre.
        crate::files::check_rel(dir)?;
        cmd.arg(format!("cd \"$HOME\"/{} ; exec \"${{SHELL:-/bin/sh}}\" -l", crate::files::sq(dir)));
    }
    cmd.env("TERM", "xterm-256color");

    let pair = native_pty_system()
        .openpty(size(cols, rows))
        .map_err(|e| Error::Other(format!("No se pudo crear la terminal: {e}")))?;
    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| Error::Ssh(format!("No se pudo ejecutar ssh: {e}")))?;
    drop(pair.slave);
    // portable_pty devuelve anyhow::Error, que no tiene variante propia.
    let mut reader = pair.master.try_clone_reader().map_err(|e| Error::Other(e.to_string()))?;
    let writer = pair.master.take_writer().map_err(|e| Error::Other(e.to_string()))?;
    let killer = child.clone_killer();
    let gen = GEN.fetch_add(1, Ordering::SeqCst);

    if let Some(old) = terms.0.lock().insert(
        id.clone(),
        Session { gen, writer, master: pair.master, killer },
    ) {
        let mut k = old.killer;
        let _ = k.kill();
    }

    let out = on_event.clone();
    std::thread::spawn(move || {
        let mut buf = [0u8; 16 * 1024];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let d = base64::engine::general_purpose::STANDARD.encode(&buf[..n]);
                    if out.send(TermEvent::Data { d }).is_err() {
                        break;
                    }
                }
            }
        }
    });

    // Con ConPTY el lector no ve fin de fichero hasta que se suelta la pseudoconsola:
    // se espera al proceso y entonces se cierra la sesión.
    std::thread::spawn(move || {
        let code = child.wait().ok().map(|s| s.exit_code());
        let terms = app.state::<Terms>();
        let mut map = terms.0.lock();
        if map.get(&id).is_some_and(|s| s.gen == gen) {
            map.remove(&id);
        }
        drop(map);
        let _ = on_event.send(TermEvent::Exit { code });
    });
    Ok(())
}

#[tauri::command]
pub fn term_write(terms: State<Terms>, id: String, data: String) -> Result<()> {
    let mut map = terms.0.lock();
    let s = map.get_mut(&id).ok_or("La terminal está cerrada")?;
    s.writer.write_all(data.as_bytes())?;
    s.writer.flush().map_err(Error::from)
}

#[tauri::command]
pub fn term_resize(terms: State<Terms>, id: String, cols: u16, rows: u16) -> Result<()> {
    if let Some(s) = terms.0.lock().get(&id) {
        s.master.resize(size(cols, rows)).map_err(|e| Error::Other(e.to_string()))?;
    }
    Ok(())
}

#[tauri::command]
pub fn term_close(terms: State<Terms>, id: String) {
    if let Some(mut s) = terms.0.lock().remove(&id) {
        let _ = s.killer.kill();
    }
}
