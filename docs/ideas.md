# Ideas propuestas

Ideas que están sobre la mesa pero todavía no se han planificado. El diseño de cada una está en el [canvas de diseño](https://claude.ai/artifact/PnLEoMxvbHJSQw87wTrNWo), en la fila «Inicio con widgets y etiquetas».

## Hacia dónde va la app

Homelab Hub tiene que ser **accesible para todo el mundo y útil en el día a día**. Las preguntas que guían cada idea:

- ¿Puede usarla alguien que no sabe qué es un servidor, un contenedor o un puerto?
- ¿Le sirve para algo concreto con lo que ya tiene (sus apps, sus archivos, su servidor)?

Lo técnico (contenedores, procesador, red…) sigue disponible, pero no sale por defecto.

## 1. Widgets que sacan datos de tus propias apps

**Idea:** cualquier app del servidor, sea un proyecto propio o una app instalada, puede ofrecer uno o varios widgets al inicio del hub. Por ejemplo, «3 capítulos nuevos», «Siguiente entrega: viernes» o «12 fotos subidas hoy».

Tiene que ser un sistema **común a todas las apps**, no código hecho a mano para cada proyecto.

Formas posibles, de más sencilla a más completa:

1. **Archivo de descripción en la app.** La app sirve un JSON en una ruta fija (por ejemplo `/.well-known/homelab-hub.json`) que describe sus widgets. Cada widget indica su título, su tipo, la dirección de donde sacar los datos y cada cuánto refrescar. El hub lo lee al detectar la app.
2. **Etiquetas de Docker.** Lo mismo, pero declarado en el `docker-compose` con etiquetas `hub.widget.*`, igual que ya existe `hub.category`. No hace falta tocar el código de la app.
3. **Plantillas para apps conocidas.** Para apps populares que no saben nada del hub (Jellyfin, Immich, Nextcloud…), el hub trae plantillas que usan su API pública.

Tipos de widget genéricos que el hub sabría dibujar con su propio estilo:

- **Número:** un dato grande con texto debajo.
- **Lista:** filas con texto y un botón que abre la app en una página concreta.
- **Progreso:** una barra con un valor y un máximo.
- **Galería:** miniaturas con enlace.

Reglas de seguridad:

- La app manda **solo datos**, nunca HTML ni código.
- El hub solo pide datos a la dirección de esa misma app.
- Los widgets solo leen, no cambian nada.

Los proyectos que el hub despliega podrían traer las etiquetas puestas desde la plantilla del proyecto.

### «Lo nuevo en tu servidor» (W11)

Encaja como caso particular de lo anterior o como widget propio del hub:

- El usuario asocia una carpeta del servidor a una app (por ejemplo, la carpeta de anime con AnimeLocal).
- El hub mira por SSH qué archivos han aparecido desde la última vez (`find -newer…`) y lo cuenta en lenguaje normal: «3 capítulos nuevos en AnimeLocal».
- Si la app ofrece su propio widget (forma 1 o 2), se usa ese, que sabe mejor qué es «nuevo».

## 2. Enviar al servidor (W12)

Widget donde se sueltan fotos, vídeos o documentos y se copian a una carpeta del servidor, «Compartido» por defecto y configurable.

- Usa la conexión SSH que el hub ya tiene: el hub llama al `ssh` del sistema, así que `scp` o `sftp` están disponibles.
- Muestra el progreso de la copia y avisa al terminar.

## 3. Explorador de archivos del servidor

Ver y manejar las carpetas del servidor desde la app, sin estar delante de la máquina:

- Navegar por carpetas y ver miniaturas de imágenes y vídeos.
- Subir archivos arrastrándolos y descargar archivos al ordenador.
- Crear carpetas, cambiar nombres y mover a una papelera antes de borrar del todo.

Por seguridad y para que sea sencillo, en el modo normal solo se ven las carpetas de usuario o las que se elijan en Ajustes, nunca las del sistema. El modo avanzado podría abrir el resto.

Técnicamente también va por SFTP sobre la conexión SSH existente.

«Enviar al servidor» (W12) sería la entrada rápida a este explorador.

## 4. Abrir en el móvil (W13)

Un código QR con la **dirección web** de una app. Al escanearlo, la web se abre en el navegador del móvil (Chrome, Safari…).

No hay app móvil de Homelab Hub, y el widget tiene que dejarlo claro. Fuera de casa, el móvil necesita Tailscale o el acceso que esté configurado.

## Descartadas

- **Red / tráfico (W6):** para un servidor de casa no aporta nada.
- **Lo que gasta el servidor (W17):** se quitó del catálogo.
