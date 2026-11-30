# Homelab Hub

App de escritorio para Windows (Tauri 2 + React) que reúne las webs y apps de tu servidor en un solo sitio:

- **Pantalla de inicio** con tarjetas por categoría, estado en vivo (en línea / caída + latencia), favoritas y orden arrastrando.
- **Navegación interna en pestañas**: cada app se abre en un webview nativo (WebView2) dentro del hub, sin abrir el navegador. Las sesiones y cookies se guardan.
- **Alta automática**: busca servicios web en los equipos de tu tailnet (Tailscale) y en los contenedores Docker del servidor (por SSH) y los añade solos, con nombre, icono y categoría.
- **Docker**: lista de contenedores, reiniciar / parar / iniciar, logs y uso de CPU/RAM.
- **Proyectos**: despliega repos de GitHub en tu servidor (Docker o estático) detrás de Caddy con HTTPS, con redespliegue automático en cada commit. La app puede **preparar el servidor desde cero**.
- Icono en la bandeja del sistema y notificaciones de Windows al detectar apps nuevas.

Nada está ligado a un servidor concreto: todo se configura desde **Ajustes** y se guarda en `%APPDATA%\com.homelab.hub\hub.db`.

## Requisitos

**En el PC (Windows)**

- Para compilar: Node 20+, Rust (rustup, toolchain `stable-msvc`) y Visual Studio Build Tools con C++.
- OpenSSH (viene con Windows 10/11) y acceso SSH **sin contraseña** al servidor.
- Opcional: Tailscale (descubrir equipos y usar nombres `*.ts.net`), [GitHub CLI](https://cli.github.com/) con `gh auth login` (crear proyectos desde repos).

**En el servidor (Linux)** — solo para Docker y Proyectos

- Docker con el plugin `docker compose`, usable sin `sudo` (`sudo usermod -aG docker $USER`).
- `git` y systemd (para el despliegue automático).
- Opcional: Tailscale con HTTPS activado en la consola (certificados para `*.ts.net`).

## Puesta en marcha

```powershell
npm install
npm run tauri dev      # desarrollo
npm run tauri build    # instalador .msi / .exe en src-tauri/target/release/bundle
```

1. **SSH sin contraseña** (una vez):

   ```powershell
   ssh-keygen -t ed25519
   type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh usuario@mi-servidor "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"
   ```

   O activa Tailscale SSH en el servidor: `sudo tailscale up --ssh`.

2. En **Ajustes** pon el destino SSH (`usuario@mi-servidor` o `usuario@192.168.1.10`) y pulsa *Probar conexión*.
3. Opcional: ajusta el descubrimiento (equipos, puertos extra, intervalos).
4. Para desplegar proyectos, abre **Proyectos**. Si el servidor no tiene aún el entorno de despliegue, la app ofrece
   *Comprobar requisitos* y *Preparar servidor* (ver abajo).

### Ajustes

| Ajuste | Para qué |
|---|---|
| Destino SSH | `usuario@host` del servidor con Docker. Vacío = sin Docker ni Proyectos. |
| Host para las URLs de los contenedores | Vacío = se deduce (nombre de Tailscale del servidor o host del SSH). |
| Carpeta de despliegue | Carpeta del servidor para Proyectos. Por defecto `~/webserver`. |
| Descubrimiento | Escaneo de Tailscale, equipos, puertos extra, intervalos y notificaciones. |

En *Copia de la configuración* puedes **exportar** tus ajustes y apps a un JSON e **importarlo** en otro PC
(las apps que ya existan no se duplican).

## Proyectos: cómo funciona el servidor

La app habla con el servidor mediante `hubctl` (en [`src-tauri/server/hubctl.sh`](src-tauri/server/hubctl.sh)), que se
instala y actualiza solo dentro de la carpeta de despliegue. *Preparar servidor* ejecuta `hubctl init`, que crea
(sin sobrescribir nada que ya exista):

```
~/webserver/
├── hub.conf            # configuración de este servidor (editable)
├── sites.conf          # un proyecto por línea: nombre repo rama dominio puerto|static subcarpeta
├── deploy.sh           # despliegue (src-tauri/server/deploy.sh); lo lanza el timer cada minuto
├── docker-compose.yml  # Caddy, con los puertos publicados por proyecto
├── Caddyfile           # importa Caddyfile.extra
├── Caddyfile.extra     # un bloque por proyecto y puerto (Tailscale y/o LAN)
├── dockerfiles/        # Dockerfiles propios y argumentos de `docker run` (NOMBRE.args)
├── env/                # variables de entorno (600)
├── .deploy-keys/       # claves de solo lectura por repo
├── repos/  sites/  backups/
└── ~/.config/systemd/user/web-deploy.{service,timer}
```

`hub.conf`:

| Variable | Por defecto | Significado |
|---|---|---|
| `TS` | autodetectado | Nombre MagicDNS del servidor. Vacío = sin Tailscale. |
| `IP` | autodetectado | IP de la LAN. Vacío = sin acceso por LAN. |
| `PORT_BASE` | `8443` | Primer puerto que se asigna a un proyecto. |
| `NETWORK` | `web` | Red Docker compartida por Caddy y los contenedores `site-*`. |
| `TIMER` | `web-deploy` | Nombre de las unidades systemd `--user`. |
| `PROXY` | `hub-caddy` | Contenedor de Caddy que se recarga tras desplegar. |

Cada proyecto se publica en `https://<TS o IP>:<puerto>/`. Con `tls internal` (LAN) el navegador avisará del
certificado autofirmado; con Tailscale el certificado es válido.

**¿Ya tienes tu propio `deploy.sh`?** Apunta *Carpeta de despliegue* a esa carpeta. `hubctl` lee `IP="…"` y `TS="…"`
de tu `deploy.sh` si no hay `hub.conf`, y solo necesita que exista `sites.conf` con el formato de arriba.
Para que el timer funcione sin sesión abierta: `sudo loginctl enable-linger $USER`.

## Personalizar contenedores con labels

| Label | Efecto |
|---|---|
| `hub.name=Mi Jellyfin` | Nombre de la tarjeta |
| `hub.category=Multimedia` | Categoría |
| `hub.icon=movie` | Icono (movie, photo, music, download, docker, home, chart, code, brain…) |
| `hub.port=8096` | Qué puerto publicado es la web |
| `hub.url=https://jellyfin.midominio.com` | URL explícita (p. ej. detrás de un proxy inverso) |
| `hub.hide=true` | No añadirlo nunca |

## Atajos

- `Ctrl K`: buscar app o abrir URL
- `Ctrl W`: cerrar pestaña · `Ctrl Tab`: siguiente pestaña

> Los atajos funcionan cuando el foco está en la interfaz del hub (no dentro de una web abierta).

## Desarrollo

- `src/` — interfaz React (páginas, pestañas, paleta de comandos).
- `src-tauri/src/` — backend Rust: `db.rs` (SQLite y ajustes), `tabs.rs` (webviews), `health.rs` (estado),
  `projects.rs` (Proyectos vía `hubctl`), `discovery/` (Tailscale, escaneo, Docker, catálogo de apps).
- `src-tauri/server/` — scripts que se instalan en el servidor (`hubctl.sh`, `deploy.sh`).

```powershell
cd src-tauri; cargo test --lib
```

Pruebas contra un servidor real (solo lectura, ignoradas por defecto):

```powershell
$env:HUB_TEST_TARGET="usuario@mi-servidor"; cargo test --lib projects::live -- --ignored --nocapture
```
