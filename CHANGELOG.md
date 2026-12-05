# Changelog

Todos los cambios relevantes de Homelab Hub se anotan aquí.

El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa
[versionado semántico](https://semver.org/lang/es/). Cada PR añade su línea en **Unreleased**; al publicar
una versión, esa sección pasa a llamarse como la versión (ver [CONTRIBUTING.md](CONTRIBUTING.md)).

## [Unreleased]

### Añadido

- **Publicaciones de cada proyecto.** El detalle de un proyecto muestra la última publicación paso a paso (descargar,
  construir, arrancar y comprobar que responde), con lo que tardó cada paso, y la lista de publicaciones anteriores
  con su cambio. El servidor guarda cada publicación con su commit, también las que hace solo al subir cambios.
- **«Publicar solo al subir cambios».** Interruptor por proyecto: si lo apagas, solo se publica al pulsar «Publicar de nuevo».
- **Eliminar proyecto.** Quita la web del servidor (contenedor, Caddy, puerto, código e historial), guarda su Dockerfile
  y sus variables en una copia de seguridad, y quita de GitHub la clave de acceso que creó el hub. Opcionalmente borra sus datos.

### Cambiado

- El hub actualiza solo el `deploy.sh` del servidor si es uno que generó él y nadie lo ha tocado; si es propio, ofrece
  actualizarlo guardando una copia. Tras arrancar una app, ahora se comprueba que responde.
- Una publicación que falla ya no se reintenta cada minuto: se espera a un cambio nuevo o a que la publiques a mano.

## [0.4.0] - 2026-12-03

### Añadido

- **Explorador de Archivos.** En la nueva pestaña puedes recorrer las carpetas visibles de tu directorio personal
  del servidor, previsualizar fotos, arrastrar archivos para subirlos, descargarlos y organizar carpetas. La papelera
  permite deshacer el borrado, restaurar archivos y vaciarla.
- **Widget «Enviar al servidor».** Arrastra o elige fotos, vídeos y documentos para copiarlos al servidor. Puedes
  cambiar la carpeta de destino en Ajustes → Archivos y abrirla desde el widget al terminar. Si la conexión se
  interrumpe, el reintento envía los archivos pendientes.
- **Editor de proyectos.** Archivos reconoce proyectos y muestra su tipo y una vista previa del código. El editor
  abre proyectos y archivos de texto con árbol de archivos, pestañas y números de línea. Guarda con Ctrl+S, avisa
  de cambios pendientes al cerrar y detecta si el archivo cambió en el servidor. Puedes abrir una terminal en la
  carpeta del proyecto.
- **Widgets en Inicio.** Añade, mueve y cambia de tamaño widgets para notas, pendientes, webs favoritas,
  actividad reciente y accesos rápidos, entre otros. Puedes abrir una app en el navegador del móvil con su QR.
  Si conectas un servidor, también puedes ver su estado, el espacio disponible y los contenedores.
  La disposición se guarda entre sesiones.

### Cambiado

- **Inicio más compacto.** El lanzador se puede filtrar por etiquetas. Al añadir una app se sugieren etiquetas
  y puedes revisar las que faltan. Para cada app puedes usar su icono automático, elegir un símbolo con color
  o subir una imagen propia.

## [0.3.0] - 2026-12-02

### Añadido

- **Añadir a Apps desde Contenedores y Proyectos.** Al desplegar un contenedor con web aparece «Añadir a Apps»
  (detecta su nombre e icono, también si va detrás de Caddy) y, una vez dentro, «En Apps» y «Quitar de Apps».
  En el detalle de un proyecto, el interruptor «Mostrar en Apps».
- Avisos con botones: «Cambiar nombre o icono» y «Ver en Apps» al añadir; «Deshacer» al quitar. Una app quitada
  no vuelve a añadirse sola con la búsqueda automática.
- La pestaña Apps muestra un punto cuando hay una app recién añadida, y esta entra en la cuadrícula con una
  animación corta (desactivada si el sistema pide reducir el movimiento).

### Corregido

- Al conectar el servidor SSH (o cambiarlo) se buscan sus servicios al momento: las webs de sus contenedores
  aparecen solas en Apps sin tener que pulsar «Buscar servicios».

### Seguridad

- Las pestañas, las ventanas de app y las apps guardadas solo aceptan direcciones `http` y `https`: una web
  abierta en el hub ya no puede hacer que abra `file://` ni otros esquemas.

## [0.2.0] - 2026-12-01

### Añadido

- **Cada app se abre en su propia ventana**, con una barra fina (atrás, adelante, recargar, volver al hub,
  menú con búsqueda, copiar enlace, abrir en el navegador, zoom y favoritas). En Ajustes se puede volver a
  las pestañas dentro del hub.
- **Lanzador con iconos** (Alt+Espacio y Ctrl K): favoritas y apps usadas hace poco en cuadrícula, con
  Ctrl+Enter para abrir en el navegador.
- **Modo avanzado**: Proyectos y Contenedores quedan ocultos hasta activar *Mostrar Proyectos y
  Contenedores* en Ajustes.
- Ajuste propio *Avisar cuando termina un despliegue* (antes dependía del aviso de caídas).
- Ajuste del intervalo de consulta de Docker (por defecto 60 s, mínimo 15 s).
- Migraciones de la base de datos (`PRAGMA user_version`): las bases existentes se actualizan solas.
- Pipeline de CI en cada PR: tipos y build del frontend, clippy y tests del backend, shellcheck de los scripts.
- `npm run bump X.Y.Z` cambia la versión en todos los sitios de una vez.
- `CONTRIBUTING.md`, este `CHANGELOG.md`, licencia MIT y secciones de arquitectura y seguridad en el README.

### Cambiado

- **Rediseño de la interfaz**, más sencilla y compacta: una sola barra superior (sin barra lateral), letra
  Inter, paleta neutra con un acento azul y lenguaje sin tecnicismos. Inicio pasa a ser una cuadrícula de
  iconos sin categorías ni puertos; Ajustes, listas agrupadas que se guardan solas (lo técnico en
  *Avanzado*); Proyectos, tarjetas con vista de detalle; Contenedores, filas desplegables con estados en
  español.
- Un despliegue se marca como fallido por el código de salida de `deploy.sh`, no buscando textos en su
  salida (ahora también detecta cuando el contenedor no arranca).
- `hubctl` se resube al servidor cuando cambia su contenido (hash SHA-256), sin tener que subir un número.
- **`deploy.sh` solo limpia las imágenes del hub** (`docker image prune --filter label=homelab-hub=1`);
  antes borraba las imágenes huérfanas de todo el servidor.
  ⚠️ `deploy.sh` no se sobrescribe en servidores ya preparados: para tener este cambio, copia
  [`src-tauri/server/deploy.sh`](src-tauri/server/deploy.sh) a tu carpeta de despliegue o aplica a mano el
  `--label homelab-hub=1` del `docker build` y el filtro del `prune`.
- El diálogo de variables de entorno muestra la carpeta de despliegue configurada, no siempre `~/webserver`.
- La versión se lee de `package.json` (`tauri.conf.json` apunta a él) y el User-Agent la incluye.
- Refactor interno del backend: comandos en `commands/`, conexión SSH en `ssh.rs`, valores por defecto en
  `defaults.rs`, tipo de error propio, ajustes en caché y mutex que no se envenenan (un fallo en un hilo ya
  no cierra la app).

### Corregido

- El workflow de release ya no se puede lanzar a mano: solo publica etiquetas `vX.Y.Z`.
- Ruta de la clave de firma mal escrita en el README.

## [0.1.0] - 2026-12-01

Primera versión.

### Añadido

- Pantalla de inicio con tarjetas por categoría, estado en vivo, favoritas y orden arrastrando.
- Pestañas con webviews nativos (WebView2) para abrir las apps dentro del hub.
- Alta automática de servicios desde Tailscale, escaneo de equipos y contenedores Docker por SSH.
- Página de Docker: contenedores, acciones, logs y uso de CPU/RAM.
- Proyectos: despliegue de repos de GitHub detrás de Caddy, con preparación del servidor (`hubctl`).
- Buscador global (`Alt+Espacio`), terminal integrada, bandeja viva y notificaciones de Windows.
- Integración con Windows: inicio con el sistema, Jump List, insignia en la barra de tareas y enlaces `homelab://`.
- Actualizaciones automáticas firmadas desde GitHub Releases.

[Unreleased]: https://github.com/luismariosanchez/project-007/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/luismariosanchez/project-007/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/luismariosanchez/project-007/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/luismariosanchez/project-007/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/luismariosanchez/project-007/releases/tag/v0.1.0
