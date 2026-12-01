use serde::Serialize;
use serde_json::Value;

use crate::{
    defaults,
    util::{find_exe, hidden_cmd},
};
use crate::error::{Error, Result};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub name: String,
    pub dns_name: String,
    pub ip: String,
    pub os: String,
    pub online: bool,
    pub is_self: bool,
}

fn parse_node(v: &Value, is_self: bool) -> Option<Device> {
    let name = v.get("HostName")?.as_str()?.to_string();
    let dns_name = v
        .get("DNSName")
        .and_then(|d| d.as_str())
        .unwrap_or("")
        .trim_end_matches('.')
        .to_string();
    let ip = v
        .get("TailscaleIPs")
        .and_then(|a| a.as_array())
        .and_then(|a| a.iter().filter_map(|x| x.as_str()).find(|s| s.contains('.')))
        .unwrap_or("")
        .to_string();
    Some(Device {
        name,
        dns_name,
        ip,
        os: v.get("OS").and_then(|o| o.as_str()).unwrap_or("").to_string(),
        online: is_self || v.get("Online").and_then(|o| o.as_bool()).unwrap_or(false),
        is_self,
    })
}

/// Equipos del tailnet según `tailscale status --json`.
pub async fn devices() -> Result<Vec<Device>> {
    let out = hidden_cmd(&find_exe(defaults::TAILSCALE, defaults::TAILSCALE_INSTALL))
        .args(["status", "--json"])
        .output()
        .await
        .map_err(|e| format!("No se pudo ejecutar tailscale: {e}"))?;
    if !out.status.success() {
        return Err(Error::Other(format!(
            "tailscale status falló: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        )));
    }
    let v: Value = serde_json::from_slice(&out.stdout)?;
    let mut list = vec![];
    if let Some(s) = v.get("Self").and_then(|s| parse_node(s, true)) {
        list.push(s);
    }
    if let Some(peers) = v.get("Peer").and_then(|p| p.as_object()) {
        list.extend(peers.values().filter_map(|p| parse_node(p, false)));
    }
    list.sort_by(|a, b| (!a.online, &a.name).cmp(&(!b.online, &b.name)));
    Ok(list)
}
