use futures::StreamExt;
use tokio::net::TcpStream;

/// Puertos donde suelen escuchar apps web de homelab.
pub const COMMON_PORTS: &[u16] = &[
    80, 81, 443, 1880, 2283, 2342, 3000, 3001, 3002, 4000, 4533, 5000, 5001, 5055, 5678, 6052,
    6767, 7474, 7575, 7878, 8000, 8001, 8008, 8080, 8081, 8082, 8083, 8085, 8086, 8088, 8090,
    8096, 8112, 8123, 8181, 8188, 8200, 8384, 8443, 8686, 8787, 8888, 8920, 8989, 9000, 9001,
    9090, 9091, 9117, 9443, 9696, 9925, 10000, 11434, 13378, 19999, 32400, 51821, 61208,
];

pub struct Target {
    /// Nombre para mostrar (equipo).
    pub label: String,
    /// Host usado para construir la URL (p. ej. `servidor.tailnet.ts.net`).
    pub host: String,
    /// Dirección a la que conectar (IP de Tailscale si se conoce).
    pub connect: String,
}

/// Devuelve los pares (índice de destino, puerto) con el puerto TCP abierto.
pub async fn open_ports(targets: &[Target], ports: &[u16]) -> Vec<(usize, u16)> {
    let mut jobs: Vec<(usize, String, u16)> = Vec::with_capacity(targets.len() * ports.len());
    for (i, t) in targets.iter().enumerate() {
        for p in ports {
            jobs.push((i, t.connect.clone(), *p));
        }
    }
    futures::stream::iter(jobs)
        .map(|(i, host, port)| async move {
            let ok = tokio::time::timeout(
                crate::defaults::SCAN_PORT_TIMEOUT,
                TcpStream::connect((host.as_str(), port)),
            )
            .await
            .map(|r| r.is_ok())
            .unwrap_or(false);
            ok.then_some((i, port))
        })
        .buffer_unordered(crate::defaults::SCAN_CONCURRENCY)
        .collect::<Vec<Option<(usize, u16)>>>()
        .await
        .into_iter()
        .flatten()
        .collect()
}
