//! Error único del backend. Los comandos Tauri lo devuelven tal cual: se serializa como el
//! texto del mensaje, que es lo que la interfaz muestra al usuario.

use serde::{Serialize, Serializer};

use crate::projects::NOT_READY;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Db(#[from] rusqlite::Error),
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("{0}")]
    Http(#[from] reqwest::Error),
    #[error("{0}")]
    Json(#[from] serde_json::Error),
    #[error("{0}")]
    Tauri(#[from] tauri::Error),
    #[error("{0}")]
    Updater(#[from] tauri_plugin_updater::Error),
    /// Fallo al conectar o ejecutar algo por SSH (el mensaje suele ser el stderr remoto).
    #[error("{0}")]
    Ssh(String),
    /// Datos que manda la interfaz que no son válidos.
    #[error("{0}")]
    Validation(String),
    /// El servidor no tiene el entorno de despliegue. La interfaz lo detecta por el prefijo.
    #[error("{NOT_READY}: {0}")]
    NotReady(String),
    #[error("{0}")]
    Other(String),
}

pub type Result<T, E = Error> = std::result::Result<T, E>;

impl Error {
    pub fn validation(msg: impl Into<String>) -> Self {
        Self::Validation(msg.into())
    }
}

impl From<String> for Error {
    fn from(s: String) -> Self {
        Self::Other(s)
    }
}

impl From<&str> for Error {
    fn from(s: &str) -> Self {
        Self::Other(s.into())
    }
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_as_message() {
        let e = Error::NotReady("no hay un entorno de despliegue en ~/webserver".into());
        assert_eq!(
            serde_json::to_string(&e).unwrap(),
            format!("\"{NOT_READY}: no hay un entorno de despliegue en ~/webserver\"")
        );
        assert_eq!(serde_json::to_string(&Error::from("SSH falló")).unwrap(), "\"SSH falló\"");
    }
}
