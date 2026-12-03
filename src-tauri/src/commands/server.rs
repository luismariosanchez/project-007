//! Estado del propio servidor (procesador, memoria, discos…) y su reinicio, por SSH.

use serde::Serialize;
use tauri::State;

use super::ssh_target;
use crate::error::{Error, Result};
use crate::{ssh, AppState};

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Disk {
    pub mount: String,
    pub size: u64,
    pub used: u64,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    pub host: String,
    pub uptime_sec: u64,
    /// Uso del procesador en % (medido durante medio segundo).
    pub cpu: Option<f64>,
    pub mem_total: u64,
    pub mem_used: u64,
    /// Temperatura más alta que dé el sistema, en °C.
    pub temp: Option<f64>,
    pub disks: Vec<Disk>,
    /// El sistema pide reiniciarse para terminar una actualización.
    pub reboot_required: bool,
}

/// Se manda por la entrada estándar a `sh -s`: funciona aunque el usuario use otra shell.
const SCRIPT: &str = r#"
printf 'HOST %s\n' "$(hostname)"
printf 'UP %s\n' "$(cut -d' ' -f1 /proc/uptime)"
printf 'CPU1 %s\n' "$(head -n1 /proc/stat)"
sleep 0.5
printf 'CPU2 %s\n' "$(head -n1 /proc/stat)"
grep -E '^(MemTotal|MemAvailable):' /proc/meminfo
for z in /sys/class/thermal/thermal_zone*/temp; do [ -r "$z" ] && printf 'TEMP %s\n' "$(cat "$z")"; done
[ -f /var/run/reboot-required ] && echo REBOOT
echo DF
df -P -B1 -x tmpfs -x devtmpfs -x overlay -x squashfs -x efivarfs -x nsfs 2>/dev/null | tail -n +2
"#;

/// Puntos de montaje que no son «discos» para una persona (arranque, sistema, Docker…).
fn hidden_mount(m: &str) -> bool {
    ["/boot", "/run", "/snap", "/sys", "/dev", "/proc", "/var/lib/docker", "/var/snap"]
        .iter()
        .any(|p| m == *p || m.starts_with(&format!("{p}/")))
}

/// (ocupado, total) de una línea `cpu  user nice system idle iowait irq softirq steal`.
fn cpu_times(line: &str) -> Option<(u64, u64)> {
    let v: Vec<u64> = line.split_whitespace().skip(1).take(8).filter_map(|x| x.parse().ok()).collect();
    if v.len() < 4 {
        return None;
    }
    let total: u64 = v.iter().sum();
    let idle = v[3] + v.get(4).copied().unwrap_or(0);
    Some((total - idle, total))
}

pub fn parse(out: &str) -> ServerInfo {
    let mut info = ServerInfo::default();
    let (mut c1, mut c2) = (None, None);
    let (mut mem_total, mut mem_avail) = (0u64, 0u64);
    let mut in_df = false;
    let mut seen_fs = std::collections::HashSet::new();
    for line in out.lines() {
        let line = line.trim();
        if in_df {
            // Sistema  Tamaño  Usado  Libre  Uso%  Montado-en
            let f: Vec<&str> = line.split_whitespace().collect();
            if f.len() < 6 {
                continue;
            }
            let mount = f[5..].join(" ");
            if hidden_mount(&mount) || !seen_fs.insert(f[0].to_string()) {
                continue;
            }
            if let (Ok(size), Ok(used)) = (f[1].parse::<u64>(), f[2].parse::<u64>()) {
                if size > 0 {
                    info.disks.push(Disk { mount, size, used });
                }
            }
            continue;
        }
        let (key, rest) = line.split_once(' ').unwrap_or((line, ""));
        match key {
            "HOST" => info.host = rest.trim().to_string(),
            "UP" => info.uptime_sec = rest.split_whitespace().next().unwrap_or("").parse::<f64>().map(|s| s as u64).unwrap_or(0),
            "CPU1" => c1 = cpu_times(rest),
            "CPU2" => c2 = cpu_times(rest),
            "MemTotal:" => mem_total = rest.split_whitespace().next().and_then(|x| x.parse().ok()).unwrap_or(0) * 1024,
            "MemAvailable:" => mem_avail = rest.split_whitespace().next().and_then(|x| x.parse().ok()).unwrap_or(0) * 1024,
            "TEMP" => {
                if let Ok(m) = rest.trim().parse::<f64>() {
                    let c = m / 1000.0;
                    // Algunas zonas dan valores sin sentido (0 o negativos): se ignoran.
                    if c > 1.0 && c < 130.0 {
                        info.temp = Some(info.temp.map_or(c, |t: f64| t.max(c)));
                    }
                }
            }
            "REBOOT" => info.reboot_required = true,
            "DF" => in_df = true,
            _ => {}
        }
    }
    if let (Some((b1, t1)), Some((b2, t2))) = (c1, c2) {
        if t2 > t1 {
            info.cpu = Some(((b2.saturating_sub(b1)) as f64 / (t2 - t1) as f64 * 100.0).clamp(0.0, 100.0));
        }
    }
    info.mem_total = mem_total;
    info.mem_used = mem_total.saturating_sub(mem_avail);
    // El sistema primero; el resto, del más grande al más pequeño.
    info.disks.sort_by(|a, b| (b.mount == "/").cmp(&(a.mount == "/")).then(b.size.cmp(&a.size)));
    info
}

#[tauri::command]
pub async fn server_info(state: State<'_, AppState>) -> Result<ServerInfo> {
    let t = ssh_target(&state)?;
    let out = ssh::ssh_input(&t, "sh -s", Some(SCRIPT.as_bytes())).await?;
    Ok(parse(&out))
}

/// Reinicia el servidor. Solo funciona si el usuario puede usar `sudo` sin contraseña;
/// si no, se le dice que lo haga desde la terminal.
#[tauri::command]
pub async fn server_reboot(state: State<'_, AppState>) -> Result<()> {
    let t = ssh_target(&state)?;
    let check = ssh::ssh(&t, "sudo -n true >/dev/null 2>&1 && echo OK || echo NOPASS").await?;
    if check.trim() != "OK" {
        return Err(Error::validation(
            "El servidor pide la contraseña para reiniciarse. Ábrelo en la terminal y escribe: sudo reboot",
        ));
    }
    // En segundo plano y con un segundo de margen, para que la conexión se cierre bien antes.
    ssh::ssh(&t, "nohup sh -c 'sleep 1; sudo -n systemctl reboot || sudo -n reboot' >/dev/null 2>&1 &").await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn script_has_unix_newlines() {
        // El repo usa CRLF: un retorno de carro en el guion rompería `sh`.
        assert!(!SCRIPT.contains('\r'));
    }

    #[test]
    fn parses_server_output() {
        let out = "HOST nas\nUP 1036800.55 2000.1\nCPU1 cpu  100 0 100 800 0 0 0 0 0 0\nCPU2 cpu  150 0 150 900 0 0 0 0 0 0\n\
MemTotal:       16000000 kB\nMemAvailable:   11000000 kB\nTEMP 48000\nTEMP 0\nTEMP 51500\nREBOOT\nDF\n\
/dev/sda2 1000000000 612000000 388000000 62% /\n/dev/sda1 500000000 1000 499000000 1% /boot/efi\n\
/dev/sdb1 4000000000000 3400000000000 600000000000 86% /mnt/Películas y series\n/dev/sda2 1000000000 612000000 388000000 62% /var/lib/docker/x\n";
        let i = parse(out);
        assert_eq!(i.host, "nas");
        assert_eq!(i.uptime_sec, 1036800);
        assert_eq!(i.cpu.map(|c| c.round()), Some(50.0));
        assert_eq!(i.mem_total, 16000000 * 1024);
        assert_eq!(i.mem_used, 5000000 * 1024);
        assert_eq!(i.temp, Some(51.5));
        assert!(i.reboot_required);
        assert_eq!(i.disks.iter().map(|d| d.mount.as_str()).collect::<Vec<_>>(), vec!["/", "/mnt/Películas y series"]);
    }
}
