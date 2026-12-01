# Contribuir a Homelab Hub

## Requisitos de desarrollo

- Windows 10/11 (la app usa WebView2 y código específico de Windows).
- Node 20+ (la CI usa Node 22).
- Rust con rustup, toolchain `stable-msvc`, y Visual Studio Build Tools con la carga de trabajo de C++.
- Para probar Docker y Proyectos: un servidor Linux con acceso SSH sin contraseña (ver el [README](README.md#requisitos)).
- Opcional: [`shellcheck`](https://www.shellcheck.net/) para los scripts del servidor.

## Comandos

```powershell
npm install
npm run tauri dev       # la app en modo desarrollo (recarga la interfaz al guardar)
npm run tauri build     # instalador (necesita la clave de firma, ver más abajo)
```

Comprobaciones (las mismas que la CI):

```powershell
npx tsc -b --noEmit
cd src-tauri; cargo clippy --all-targets -- -D warnings; cargo test --lib; cd ..
shellcheck src-tauri/server/*.sh
```

Pruebas contra un servidor real (solo lectura, ignoradas por defecto):

```powershell
$env:HUB_TEST_TARGET="usuario@mi-servidor"; cargo test --lib projects::live -- --ignored --nocapture
```

Dónde está cada cosa:

- `src/` — interfaz React: `pages/` (Inicio, Descubrimiento, Docker, Proyectos, Ajustes), `components/`
  (pestañas, diálogos, buscador, terminal) y `lib/` (llamadas al backend, estado, iconos).
- `src-tauri/src/` — backend Rust:
  - `lib.rs` (estado global y arranque) y `commands/` (los comandos que llama la interfaz).
  - `db.rs` (SQLite, ajustes y migraciones), `defaults.rs` (valores por defecto), `error.rs`.
  - `tabs.rs` (webviews de las pestañas), `launcher.rs` (buscador global), `tray.rs`, `winshell.rs`,
    `deeplink.rs` (`homelab://`), `notify.rs`, `updater.rs`.
  - `health.rs` (estado de las apps), `monitor.rs` (vigilancia de Docker), `discovery/` (Tailscale,
    escaneo, Docker, catálogo de apps).
  - `ssh.rs` (conexión al servidor), `projects.rs` (Proyectos vía `hubctl`), `terminal.rs`.
- `src-tauri/server/` — scripts que se instalan en el servidor (`hubctl.sh`, `deploy.sh`).

Si cambias la base de datos, añade una migración al final de `MIGRATIONS` en `db.rs`; nunca edites una
que ya se haya publicado. Si cambias `hubctl.sh`, se resube solo a los servidores (se compara su hash).
`deploy.sh`, en cambio, **no** se sobrescribe en servidores ya preparados: anótalo en el CHANGELOG.

## Ramas y pull requests

- Nunca se trabaja en `main`. Cada tema va en su rama, creada desde `main` actualizado:

  ```powershell
  git switch main
  git pull
  git switch -c fix/mi-arreglo
  ```

- Nombres: `<tipo>/<tema>` con `tipo` ∈ `fix`, `feat`, `ci`, `refactor`, `chore`, `docs`.
- **Una rama = un PR = un tema**, para poder revisarlo y revertirlo por separado.
- Commits pequeños y con un solo propósito, en español y en imperativo (`Quitar workflow_dispatch del release`).
  Los cambios de formato automático van en un commit aparte que solo formatea.
- Antes de abrir el PR: `git fetch` y `git rebase origin/main` si `main` avanzó, y las comprobaciones de arriba en verde.
- Añade una línea en la sección **Unreleased** de [CHANGELOG.md](CHANGELOG.md) si el cambio lo nota quien usa la app.
- Si el cambio se ve en la app, pruébalo con `npm run tauri dev`. Si toca `hubctl.sh` o `deploy.sh`,
  pruébalo contra un servidor de pruebas.
- La CI ([ci.yml](.github/workflows/ci.yml)) debe estar en verde. Tras mergear, borra la rama.

## Publicar una versión

El hub busca versiones nuevas en GitHub Releases al arrancar y cada 6 horas, avisa con una notificación y se
instala desde **Ajustes → Actualizaciones**. Solo instala lo que esté firmado con la clave del proyecto.

### Una vez: clave de firma y secretos

1. Genera la clave (si no la tienes): `npm run tauri signer generate -- -w "$env:USERPROFILE\.tauri\homelab-hub.key"`.
   Queda en `C:\Users\<tú>\.tauri\homelab-hub.key` (fuera del repo; **no la subas nunca**). Guarda también su
   contraseña: sin ellas no podrás publicar versiones que los hubs instalados acepten.
   La clave pública va en `plugins.updater.pubkey` de `src-tauri/tauri.conf.json`.
2. En GitHub → *Settings → Secrets and variables → Actions*, crea:
   - `TAURI_SIGNING_PRIVATE_KEY`: el contenido del archivo `.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: su contraseña

Para compilar el instalador firmado en local, antes de `npm run tauri build`:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = "$env:USERPROFILE\.tauri\homelab-hub.key"
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = Read-Host -AsSecureString | ConvertFrom-SecureString -AsPlainText
```

### Cada versión

La versión vive en `package.json`; `src-tauri/tauri.conf.json` la lee de ahí y el script la copia a
`src-tauri/Cargo.toml` y `Cargo.lock`.

1. En una rama, sube la versión y actualiza el changelog:

   ```powershell
   npm run bump 0.2.0
   ```

   En [CHANGELOG.md](CHANGELOG.md), renombra `Unreleased` a `[0.2.0] - AAAA-MM-DD`, deja un `Unreleased` vacío
   encima y actualiza los enlaces del final. Commit (`Versión 0.2.0`), PR y merge.
2. Desde `main` actualizado, crea y sube la etiqueta:

   ```powershell
   git switch main
   git pull
   git tag v0.2.0
   git push origin v0.2.0
   ```

El flujo [release.yml](.github/workflows/release.yml) compila el instalador, lo firma y publica el Release
con `latest.json`, que es lo que consultan los hubs instalados. Solo se dispara con etiquetas `vX.Y.Z`.
