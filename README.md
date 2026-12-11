# Homelab Hub

[![CI](https://github.com/luismariosanchez/project-007/actions/workflows/ci.yml/badge.svg)](https://github.com/luismariosanchez/project-007/actions/workflows/ci.yml)
[![Última versión](https://img.shields.io/github/v/release/luismariosanchez/project-007?label=versi%C3%B3n)](https://github.com/luismariosanchez/project-007/releases/latest)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)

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

El instalador va firmado para el actualizador, así que `tauri build` necesita la clave de firma: cómo
configurarla (y cómo publicar versiones) está en [CONTRIBUTING.md](CONTRIBUTING.md#publicar-una-versión).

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
├── hub-config.py       # lectura y migración de la configuración de Caddy y Compose
├── docker-compose.yml  # Caddy, con los puertos publicados por proyecto
├── Caddyfile           # configuración principal, rutas existentes e import de Caddyfile.extra
├── Caddyfile.extra     # rutas que añade Hub (Tailscale y/o LAN)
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
| `PROXY` | `hub-caddy` | Servicio o contenedor preferido si hay varios candidatos. Hub verifica en Compose qué servicio monta el Caddyfile. |

Cada proyecto se publica en `https://<TS o IP>:<puerto>/`. Con `tls internal` (LAN) el navegador avisará del
certificado autofirmado; con Tailscale el certificado es válido.

### Actualizar un servidor existente

El servidor necesita Python 3.8 o posterior y el plugin de Docker Compose con `docker compose config --format json`. Al abrir
Proyectos, Hub instala los componentes de servidor y actualiza las versiones conocidas de `deploy.sh`.
Si tu script es propio o lo editaste, usa **Actualizar deploy.sh** en el detalle de un proyecto para sustituirlo.
`hubctl` conserva la configuración de `hub.conf` y crea ese archivo con los valores del script anterior si falta.

La actualización añade, cuando hacen falta, el montaje y la importación de `Caddyfile.extra`. La configuración
anterior queda en `backups/config-*` y el script anterior en `backups/deploy.sh-*`. Los bloques de sitio existentes
siguen en su archivo. Hub detecta las rutas de proyectos en ambos archivos y registra los enlaces de puerto que
crea, de modo que al eliminar un proyecto pueda liberar sus puertos sin tocar los de otros servicios. Los enlaces
antiguos que carecen de esa marca se conservan. Si la ubicación del servicio es ambigua, ajusta `PROXY`; si
Compose distribuye su definición entre archivos o usa una lista en línea, configura el montaje manualmente en
el servicio correcto o pasa las entradas que Hub necesite editar a listas YAML en bloque.

La migración prepara los archivos sin tocar los contenedores. El siguiente despliegue o eliminación de proyecto
aplica Compose al servicio de Caddy y recarga su configuración. Para aplicar únicamente ese cambio en una
ventana de mantenimiento, ejecuta `./hubctl proxy-info` desde la carpeta de despliegue y usa el servicio y la ruta
que indica con `docker compose up -d --no-deps SERVICIO` y
`docker compose exec -T SERVICIO caddy reload --config RUTA --adapter caddyfile`.

El panel muestra por separado los errores de Git, los fallos de publicación y el estado de la aplicación.
Una consulta correcta retira el aviso de Git aunque el repositorio siga en el mismo commit. Hub archiva una
marca antigua en `backups/repo-*` cuando el historial confirma una publicación correcta para ese commit.
Las marcas sin evidencia suficiente quedan como errores antiguos de origen desconocido para su revisión.

Para que el timer funcione sin sesión abierta, ejecuta `sudo loginctl enable-linger $USER`.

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

## Actualizaciones

El hub busca versiones nuevas en GitHub Releases al arrancar y cada 6 horas, te avisa con una notificación y se
instala desde **Ajustes → Actualizaciones**. Solo instala versiones firmadas con la clave del proyecto. Lo que
cambia en cada versión está en el [CHANGELOG](CHANGELOG.md); cómo publicar una, en
[CONTRIBUTING.md](CONTRIBUTING.md#publicar-una-versión).

## Atajos

- `Alt Espacio` (global): buscador desde cualquier sitio
- `Ctrl K` / `Ctrl T`: buscar app, contenedor o abrir URL
- `Ctrl W`: cerrar pestaña · `Ctrl Tab` / `Ctrl Mayús Tab`: pestaña siguiente / anterior
- `Ctrl F`: buscar en la página · `Ctrl L`: barra de direcciones · `Ctrl +/-/0`: zoom

Funcionan también con el foco dentro de una web abierta. En una terminal, `Ctrl W/K/L/F` son de la shell: usa `Ctrl Mayús W/K`; copiar y pegar con `Ctrl Mayús C/V` (o `Ctrl C` con texto seleccionado).

## Arquitectura

```mermaid
flowchart LR
    subgraph PC["PC con Windows: Homelab Hub"]
        UI["Interfaz React<br/>(webview «ui»)"]
        L["Buscador global<br/>(ventana «launcher»)"]
        T["Pestañas web<br/>(un WebView2 por app)"]
        R["Backend Rust<br/>comandos Tauri, bucles de salud,<br/>descubrimiento, Docker y actualizaciones,<br/>SQLite (hub.db)"]
        W["Windows<br/>bandeja, notificaciones, Jump List,<br/>enlaces homelab://"]
    end
    subgraph S["Servidor Linux"]
        H["hubctl.sh / deploy.sh"]
        D["Docker, Caddy,<br/>timer systemd --user"]
    end
    Apps["Apps del homelab<br/>(HTTP/HTTPS)"]

    UI <-- "IPC (comandos y eventos)" --> R
    L <-- "IPC" --> R
    T -. "solo atajos vía hubkey://<br/>(sin IPC)" .-> R
    R <--> W
    R -- "SSH" --> H
    R -- "SSH: docker ps / logs / stats" --> D
    H --> D
    R -- "sondeo de salud y escaneo" --> Apps
    T -- "navegación normal" --> Apps
```

- **Interfaz** (`src/`): React + Zustand en el webview `ui`. Pide todo al backend con comandos Tauri y recibe
  eventos (estado de las apps, progreso de despliegues, órdenes de la bandeja o de `homelab://`). El buscador
  global es otra ventana (`launcher`) con la misma interfaz.
- **Pestañas**: cada app abierta es un webview nativo hijo de la ventana principal, colocado sobre el hueco
  que deja la interfaz. No tienen acceso al IPC: un script inyectado avisa de los atajos de teclado navegando
  a `hubkey://<atajo>`, y el backend cancela esa navegación y ejecuta el atajo.
- **Backend** (`src-tauri/src/`): Rust con Tauri 2. Guarda apps y ajustes en SQLite y lanza bucles en segundo
  plano: salud de las apps, descubrimiento (Tailscale, escaneo de puertos, Docker), vigilancia de contenedores
  y búsqueda de actualizaciones.
- **Servidor**: todo pasa por `ssh` (el OpenSSH de Windows). Para Docker se ejecutan órdenes `docker`
  directamente; para Proyectos, el hub instala y llama a `hubctl`, que gestiona `sites.conf`, Caddy y el timer
  de systemd que lanza `deploy.sh` cada minuto.

Estructura del código, comandos de desarrollo y cómo colaborar: [CONTRIBUTING.md](CONTRIBUTING.md).

## Seguridad

Decisiones que asume la app y por qué:

- **Certificados autofirmados aceptados al sondear servicios.** El cliente HTTP con el que se comprueba el
  estado de las apps y se descubren servicios usa `danger_accept_invalid_certs`: en un homelab lo normal son
  los certificados autofirmados o el `tls internal` de Caddy. Afecta solo a esas comprobaciones (estado,
  título e icono), no a las pestañas: WebView2 valida los certificados como un navegador normal.
- **Primera clave SSH de confianza (TOFU).** Las conexiones usan `StrictHostKeyChecking=accept-new`: la
  primera vez se acepta la clave del servidor sin preguntar y, si después cambia, la conexión falla. Si te
  preocupa, conéctate una vez a mano con `ssh` y comprueba la huella antes de usar el hub.
- **Sin contraseñas.** El hub no guarda credenciales: usa tu clave SSH con `BatchMode=yes` (nunca pide
  contraseña). Tus ajustes y apps están en `%APPDATA%\com.homelab.hub\hub.db`.
- **Sin CSP en la interfaz** (`"csp": null` en `tauri.conf.json`). La interfaz solo carga su propio código
  empaquetado, pero una CSP estricta sería una defensa más; está pendiente.
- **Las webs de las pestañas no tienen acceso al IPC de Tauri**, así que una app del homelab comprometida no
  puede ejecutar órdenes en tu PC ni en el servidor a través del hub.
- **Los enlaces `homelab://` no modifican nada**: solo abren cosas. Cualquier web podría lanzarlos, así que no
  hay enlaces para reiniciar, parar o desplegar.
- **Los proyectos ejecutan el código de sus repos en el servidor.** Desplegar un repo construye su Dockerfile
  y lo arranca en tu servidor, y el timer redespliega cada commit nuevo: despliega solo repos en los que
  confíes. Las claves de despliegue son de solo lectura y las variables de entorno se guardan con permisos `600`.
- **Actualizaciones firmadas.** El actualizador solo instala paquetes firmados con la clave privada del
  proyecto (la pública está en `tauri.conf.json`).

## Hacer un fork

Si vas a publicar tu propia versión, cambia en `src-tauri/tauri.conf.json`:

- `plugins.updater.endpoints`: la URL del `latest.json` de **tus** Releases
  (`https://github.com/<tú>/<repo>/releases/latest/download/latest.json`). Si no, tus instalaciones buscarán
  actualizaciones en este repo.
- `plugins.updater.pubkey`: la clave pública de **tu** clave de firma (cómo generarla, en
  [CONTRIBUTING.md](CONTRIBUTING.md#publicar-una-versión)). Con la de este repo, tus versiones no se instalarían.
- Opcional: `identifier` (`com.homelab.hub`) y `productName`, para no compartir la carpeta de datos con esta
  app si tienes las dos instaladas.

Y cambia también los enlaces de los badges del principio de este README.

## Licencia

[MIT](LICENSE)
