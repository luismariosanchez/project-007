//! Conexión SSH con el servidor: validación del destino, opciones comunes y ejecución de
//! comandos remotos. Lo usan Docker, los proyectos, el monitor y las terminales integradas.

use regex::Regex;
use std::sync::LazyLock;

use crate::util::hidden_cmd;
use crate::error::{Error, Result};

static TARGET_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_][A-Za-z0-9._@-]*$").unwrap());

/// Mensaje de error cuando el destino SSH no tiene el formato esperado.
pub const INVALID_TARGET: &str = "Destino SSH no válido (usa usuario@host)";

/// `usuario@host` o `host`, sin espacios ni caracteres que `ssh` pueda tomar como opciones.
pub fn valid_target(t: &str) -> bool {
    TARGET_RE.is_match(t)
}

/// Opciones comunes a todas las conexiones (comandos y terminales interactivas).
pub fn base_args() -> Vec<String> {
    vec![
        "-o".into(),
        format!("ConnectTimeout={}", crate::defaults::SSH_CONNECT_TIMEOUT_SEC),
        "-o".into(),
        "StrictHostKeyChecking=accept-new".into(),
    ]
}

/// Comando `ssh` listo para lanzar `remote_cmd` en `target` sin interacción (`BatchMode`).
pub fn ssh_command(target: &str, remote_cmd: &str) -> Result<tokio::process::Command> {
    if !valid_target(target) {
        return Err(Error::validation(INVALID_TARGET));
    }
    let mut c = hidden_cmd("ssh");
    c.args(["-o", "BatchMode=yes"]).args(base_args()).args([target, remote_cmd]);
    Ok(c)
}

pub async fn ssh(target: &str, remote_cmd: &str) -> Result<String> {
    ssh_input(target, remote_cmd, None).await
}

/// Ejecuta por SSH enviando `input` por la entrada estándar.
pub async fn ssh_input(target: &str, remote_cmd: &str, input: Option<&[u8]>) -> Result<String> {
    let out = ssh_bytes(target, remote_cmd, input).await?;
    Ok(String::from_utf8_lossy(&out).to_string())
}

/// Como `ssh_input`, pero devuelve la salida tal cual (para archivos que no son texto).
pub async fn ssh_bytes(target: &str, remote_cmd: &str, input: Option<&[u8]>) -> Result<Vec<u8>> {
    use tokio::io::AsyncWriteExt;
    let mut cmd = ssh_command(target, remote_cmd)?;
    cmd.stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| Error::Ssh(format!("No se pudo ejecutar ssh: {e}")))?;
    if let Some(mut stdin) = child.stdin.take() {
        if let Some(data) = input {
            stdin.write_all(data).await?;
        }
        drop(stdin);
    }
    let out = child
        .wait_with_output()
        .await
        .map_err(|e| Error::Ssh(format!("No se pudo ejecutar ssh: {e}")))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(Error::Ssh(if err.is_empty() { "SSH falló".into() } else { err }));
    }
    Ok(out.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn targets() {
        for ok in ["servidor", "usuario@servidor", "u@192.168.1.10", "u@srv.tailnet.ts.net"] {
            assert!(valid_target(ok), "{ok}");
        }
        for bad in ["", "-oProxyCommand=x", "u@srv;rm", "u@srv x", "@srv"] {
            assert!(!valid_target(bad), "{bad}");
        }
    }

    #[test]
    fn command_args() {
        let c = ssh_command("u@srv", "true").unwrap();
        let args: Vec<_> = c.as_std().get_args().map(|a| a.to_string_lossy().into_owned()).collect();
        let timeout = format!("ConnectTimeout={}", crate::defaults::SSH_CONNECT_TIMEOUT_SEC);
        assert_eq!(
            args,
            ["-o", "BatchMode=yes", "-o", &timeout, "-o", "StrictHostKeyChecking=accept-new", "u@srv", "true"]
        );
        assert!(ssh_command("-oX", "true").is_err());
    }
}
