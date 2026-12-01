# Homelab Hub

App de escritorio para Windows (Tauri 2 + React) que reúne las webs y apps de tu servidor en un solo sitio:

- **Pantalla de inicio** con tarjetas por categoría, estado en vivo (en línea / caída + latencia), favoritas y orden arrastrando.
- **Navegación interna en pestañas**: cada app se abre en un webview nativo (WebView2) dentro del hub, sin abrir el navegador. Las sesiones y cookies se guardan.
- **Alta automática**: busca servicios web en los equipos de tu tailnet (Tailscale) y en los contenedores Docker del servidor (por SSH) y los añade solos, con nombre, icono y categoría.
- **Docker**: lista de contenedores, reiniciar / parar / iniciar, logs y uso de CPU/RAM.
- **Proyectos**: despliega repos de GitHub en tu servidor (Docker o estático) detrás de Caddy con HTTPS, con redespliegue automático en cada commit. La app puede **preparar el servidor desde cero**.
- **Buscador global** (`Alt+Espacio`, configurable en Ajustes): abre apps, contenedores, terminales o URLs desde cualquier sitio de Windows, aunque el hub esté oculto.
- **Terminal integrada**: SSH al servidor o `docker exec` dentro de un contenedor, en una pestaña del hub.
- **Bandeja viva**: estado de tus apps favoritas y de las caídas, punto rojo en el icono si algo no responde, y acciones rápidas de Docker (reiniciar, parar, iniciar, terminal). Clic izquierdo = abrir el hub; cerrar la ventana la esconde en la bandeja.
- **Notificaciones de Windows** al detectar apps nuevas, cuando una app deja de responder (o vuelve), cuando un contenedor se reinicia en bucle o se cae con error, y al terminar un despliegue. Al pulsarlas se abre lo que toca.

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

El instalador va firmado para el actualizador, así que `tauri build` necesita tu clave. En PowerShell, antes de compilar:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = "$env:USERPROFILE\.tauri\homelab-hub.key"
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = Read-Host -AsSecureString | ConvertFrom-SecureString -AsPlainText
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

## Integración con Windows

- **Iniciar con Windows** (Ajustes → Escritorio): arranca escondido en la bandeja.
- **Una sola copia**: abrir el hub otra vez trae al frente la ventana que ya está abierta.
- **Recuerda el tamaño y la posición** de la ventana.
- **Barra de tareas**: insignia roja con el número de servicios caídos, barra de progreso durante los despliegues y Jump List (clic derecho en el icono) con buscar, terminal, Docker, proyectos y tus favoritas.
- **Enlaces `homelab://`** (para accesos directos, Stream Deck, el navegador…):

| Enlace | Qué hace |
|---|---|
| `homelab://open/Jellyfin` | Abre una app (por nombre, contenedor o id) |
| `homelab://search` | Buscador global |
| `homelab://terminal` · `homelab://terminal/jellyfin` | Terminal del servidor o de un contenedor |
| `homelab://docker` · `projects` · `settings`… | Ir a una página |
| `homelab://url?u=https://…` | Abrir una URL en una pestaña |

Los enlaces nunca reinician ni paran nada: cualquier web podría lanzarlos.

## Publicar una versión (y que se actualice sola)

El hub busca versiones nuevas en GitHub Releases al arrancar y cada 6 horas, te avisa con una notificación y se instala desde **Ajustes → Actualizaciones**. Solo instala lo que esté firmado con tu clave.

Una vez:

1. La clave privada está en `C:\Users\<tú>\.tauri\homelab-hub.key` (fuera del repo; **no la subas nunca**). Guarda también su contraseña: sin ellas no podrás publicar versiones que los hubs instalados acepten.
2. En GitHub → *Settings → Secrets and variables → Actions*, crea:
   - `TAURI_SIGNING_PRIVATE_KEY`: el contenido del archivo `.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: su contraseña

Cada versión:

1. Sube el número de versión en `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` y `package.json` (p. ej. `0.2.0`).
2. Haz commit, y luego crea y sube la etiqueta:

```powershell
git tag v0.2.0
git push origin main --tags
```

El flujo [release.yml](.github/workflows/release.yml) compila el instalador, lo firma y publica el Release con `latest.json`.

## Atajos

- `Alt Espacio` (global): buscador desde cualquier sitio
- `Ctrl K` / `Ctrl T`: buscar app, contenedor o abrir URL
- `Ctrl W`: cerrar pestaña · `Ctrl Tab` / `Ctrl Mayús Tab`: pestaña siguiente / anterior
- `Ctrl F`: buscar en la página · `Ctrl L`: barra de direcciones · `Ctrl +/-/0`: zoom

Funcionan también con el foco dentro de una web abierta. En una terminal, `Ctrl W/K/L/F` son de la shell: usa `Ctrl Mayús W/K`; copiar y pegar con `Ctrl Mayús C/V` (o `Ctrl C` con texto seleccionado).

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
