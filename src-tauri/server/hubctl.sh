#!/usr/bin/env bash
# hubctl — puente entre Homelab Hub y la carpeta de despliegue del servidor
# (sites.conf + deploy.sh + Caddy). Vive dentro de esa carpeta.
# Lo instala y actualiza la app automáticamente: los cambios a mano se sobrescriben.
# La configuración propia de cada servidor va en hub.conf.
# Salida pensada para máquinas: líneas con campos separados por tabuladores.
# Versión del formato de esa salida (línea V de `status`). Súbela solo si cambia el protocolo:
# para saber si hay que resubir el script, la app compara el SHA-256 del archivo.
HUBCTL_VERSION=4
set -uo pipefail

W="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$W" || { echo "ERR No existe $W" >&2; exit 1; }

ME="${USER:-$(id -un)}"
die() { echo "ERR $*" >&2; exit 1; }
warn() { echo "WARN $*"; }

# ---------- Configuración ----------
# Valores por defecto → los de un deploy.sh antiguo (IP= / TS=) → hub.conf.
TS=""                 # Nombre MagicDNS del servidor (p. ej. servidor.tailnet.ts.net). Vacío = sin Tailscale.
IP=""                 # IP de la LAN del servidor. Vacío = sin acceso por LAN.
PORT_BASE=8443        # Primer puerto que se asigna a los proyectos.
NETWORK=web           # Red de Docker compartida por Caddy y los contenedores site-*.
TIMER=web-deploy      # Unidades systemd --user: $TIMER.timer y $TIMER.service.
PROXY=hub-caddy       # Preferencia por servicio o contenedor, validada contra Compose.
if [[ -f deploy.sh ]]; then
  _ip=$(sed -n 's/^IP="\(.*\)"/\1/p' deploy.sh | head -1); [[ -n $_ip ]] && IP=$_ip
  _ts=$(sed -n 's/^TS="\(.*\)"/\1/p' deploy.sh | head -1); [[ -n $_ts ]] && TS=$_ts
fi
# shellcheck disable=SC1091
[[ -f hub.conf ]] && source ./hub.conf
HOST=${TS:-$IP}

valid_name() { [[ "${1:-}" =~ ^[a-z0-9][a-z0-9_]{0,40}$ ]] || die "Nombre de proyecto no válido: ${1:-}"; }
clean() { printf '%s' "${1:-}" | tr '\t\r\n' '   '; }
need_init() { [[ -f sites.conf && -f deploy.sh ]] || die "NOINIT No hay un entorno de despliegue en $W"; }

# Línea de sites.conf del proyecto (activa o pausada).
site_line() { grep -E "^(#pausado )?$1[[:space:]]" sites.conf | head -1; }

BACKUP_DIR=""
backup() {
  local d
  mkdir -p backups || die "No se pudo crear backups/"
  d=$(mktemp -d "backups/hub-$(date +%Y%m%d-%H%M%S).XXXXXXXX") || die "No se pudo preparar la copia"
  BACKUP_DIR=$d
  cp -a sites.conf "$d"/ || die "No se pudo guardar sites.conf"
  # Conservar solo las 20 copias más recientes de la app.
  # Los nombres no llevan espacios, así que ls es seguro aquí.
  # shellcheck disable=SC2012
  ls -1dt backups/hub-* 2>/dev/null | tail -n +21 | xargs -r rm -rf
}

config() { python3 ./hub-config.py "$1" "$PROXY" "$TS" "$IP" "$PORT_BASE" "${@:2}"; }

# Los scripts antiguos escribían el mismo hash para Git y para los fallos de
# publicación. Solo se puede recuperar si hay constancia de un éxito para ese
# hash y ninguna publicación posterior contradictoria. Las consultas manuales
# fallidas también se guardaban en el historial, pero no son una publicación.
legacy_failure() {
  local n=$1 mark last
  [[ -f .failed-$n ]] || return 0
  mark=$(cat ".failed-$n")
  [[ $mark != *$'\t'* ]] || return 0
  last=$(awk -F '\t' 'NF >= 7 && $7 != "pull" { ok=$3; sha=$4; step=$7 }
                         END { if (ok != "") printf "%s\t%s\t%s", ok, sha, step }' "history/$n.tsv" 2>/dev/null)
  local ok sha step
  IFS=$'\t' read -r ok sha step <<<"$last"
  if [[ -n $mark && $mark == "$sha" ]]; then
    if [[ $ok == 1 ]]; then echo pull
    elif [[ $ok == 0 && -n $step ]]; then echo "$step"
    else echo legacy; fi
  else echo legacy; fi
}

# Si el timer de despliegue está corriendo, esperar; pausarlo mientras dura "$@".
with_timer_paused() {
  local was_active=0
  systemctl --user is-active -q "$TIMER.timer" && was_active=1
  systemctl --user stop "$TIMER.timer" 2>/dev/null
  local i=0
  while systemctl --user is-active -q "$TIMER.service" && (( i < 600 )); do sleep 1; i=$((i + 1)); done
  [[ $was_active == 1 ]] && trap 'systemctl --user start "$TIMER.timer" 2>/dev/null' EXIT
  "$@"
}

container_run() { # recrea el contenedor con la imagen ya construida (p. ej. tras cambiar variables)
  local n=$1 extra=""
  docker image inspect "site-$n" >/dev/null 2>&1 || return 1
  [[ -f dockerfiles/$n.args ]] && extra=$(cat "dockerfiles/$n.args")
  docker rm -f "site-$n" >/dev/null 2>&1
  # shellcheck disable=SC2086
  docker run -d --name "site-$n" --network "$NETWORK" --restart unless-stopped $extra "site-$n" >/dev/null
}

cmd_status() {
  need_init
  local routes
  routes=$(python3 ./hub-config.py routes "$TS" "$IP" "$PORT_BASE") || return 1
  echo -e "V\t$HUBCTL_VERSION"
  echo -e "H\t$TS\t$IP"
  echo -e "S\t$(hostname)"
  printf '%s\n' "$routes" | awk -F '\t' '$1 == "N"'
  echo -e "D\t$(systemctl --user is-active "$TIMER.timer" 2>/dev/null)\t$TIMER"
  echo -e "F\t$(sed -n 's/^DEPLOY_FEATURES=\([a-z_,]*\).*/\1/p' deploy.sh | head -1)"
  # ¿Hay un deploy.sh en marcha? (si nadie tiene el cerrojo, los .running-* son restos)
  local busy=0
  [[ -f .deploy.lock ]] && ! flock -n .deploy.lock true 2>/dev/null && busy=1
  for f in dockerfiles/*.Dockerfile; do [[ -f $f ]] && echo -e "T\t$(basename "$f" .Dockerfile)"; done
  local paused name repo branch _domain mode sub
  while read -r first rest; do
    [[ -z "${first:-}" ]] && continue
    paused=0
    if [[ "$first" == "#pausado" ]]; then paused=1; read -r first rest <<<"$rest"
    elif [[ "$first" == \#* ]]; then continue; fi
    name=$first
    read -r repo branch _domain mode sub <<<"$rest"
    local dir="repos/$name" commit="" when="" subject="" failed=0 state="none" port="" host=""
    local marker failure_step="" failure_reason="" repo_error=""
    if [[ -d $dir/.git ]]; then
      commit=$(git -C "$dir" log -1 --format=%h 2>/dev/null)
      when=$(git -C "$dir" log -1 --format=%ct 2>/dev/null)
      subject=$(git -C "$dir" log -1 --format=%s 2>/dev/null)
    fi
    if [[ -f .failed-$name ]]; then
      marker=$(cat ".failed-$name" 2>/dev/null)
      if [[ $marker == *$'\t'* ]]; then
        marker=${marker#*$'\t'}
        failure_step=${marker%%$'\t'*}
        failure_reason=${marker#*$'\t'}
      else
        failure_step=$(legacy_failure "$name")
      fi
      case "$failure_step" in
        pull) repo_error="Queda pendiente comprobar el acceso a Git"; failure_step="" ;;
        "" | legacy) ;;
        *) failed=1 ;;
      esac
    fi
    [[ -f .repo-error-$name ]] && repo_error=$(cat ".repo-error-$name" 2>/dev/null)
    if [[ "$mode" == "static" ]]; then [[ -f sites/$name/index.html ]] && state="static"
    else state=$(docker inspect -f '{{.State.Status}}' "site-$name" 2>/dev/null | head -1); state=${state:-none}; fi
    local has_env=0 has_key=0 has_df=0 auto=1 running=0
    [[ -f .manual-$name ]] && auto=0
    [[ $busy == 1 && -f .running-$name ]] && running=1
    [[ -f env/$name.env ]] && has_env=1
    [[ -f .deploy-keys/${name}_ed25519 ]] && has_key=1
    [[ -f $dir/Dockerfile || -f dockerfiles/$name.Dockerfile ]] && has_df=1
    IFS=$'\t' read -r port host < <(awk -F '\t' -v n="$name" '$1 == "P" && $2 == n {print $3 "\t" $4; exit}' <<<"$routes")
    printf 'P\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
      "$name" "$repo" "$branch" "$mode" "${sub:-.}" "$paused" "$commit" "$when" "$(clean "$subject")" \
      "$failed" "$state" "$port" "$has_env" "$has_key" "$has_df" "$auto" "$running" \
      "$(clean "$repo_error")" "$failure_step" "$(clean "$failure_reason")" "$host"
  done < sites.conf
}

cmd_template() { valid_name "$1"; cat "dockerfiles/$1.Dockerfile" 2>/dev/null || die "No existe la plantilla $1"; }

cmd_genkey() {
  valid_name "$1"
  mkdir -p .deploy-keys && chmod 700 .deploy-keys
  local k=".deploy-keys/${1}_ed25519"
  [[ -f $k ]] || ssh-keygen -q -t ed25519 -N "" -C "homelab-hub-$1" -f "$k" || die "No se pudo crear la clave"
  chmod 600 "$k"
  cat "$k.pub"
}

# Comprueba que el servidor puede leer el repo (con la clave del proyecto si existe).
cmd_check() {
  valid_name "$1"
  local k="$W/.deploy-keys/${1}_ed25519" output git_cmd=(env GIT_TERMINAL_PROMPT=0)
  [[ -f $k ]] && git_cmd+=("GIT_SSH_COMMAND=ssh -F /dev/null -i $k -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15")
  if output=$("${git_cmd[@]}" git ls-remote --heads "$2" 2>&1 >/dev/null); then echo "OK"
  else die "No se pudo consultar el repositorio${output:+ · $output}"; fi
}

cmd_put_dockerfile() { # stdin = contenido; $2 = plantilla de la que copiar el .dockerignore
  valid_name "$1"
  mkdir -p dockerfiles
  cat > "dockerfiles/$1.Dockerfile"
  if [[ -n "${2:-}" && -f "dockerfiles/$2.Dockerfile.dockerignore" ]]; then
    cp "dockerfiles/$2.Dockerfile.dockerignore" "dockerfiles/$1.Dockerfile.dockerignore"
  fi
  [[ -f dockerfiles/$1.args ]] || echo "-v site-$1-data:/app/data" > "dockerfiles/$1.args"
  echo "OK"
}

cmd_get_env() { valid_name "$1"; cat "env/$1.env" 2>/dev/null || true; }

cmd_put_env() { # stdin = contenido del .env
  valid_name "$1"
  mkdir -p env dockerfiles && chmod 700 env
  (umask 077; cat > "env/$1.env")
  local line="--env-file $W/env/$1.env"
  touch "dockerfiles/$1.args"
  if ! grep -qF -- "$line" "dockerfiles/$1.args"; then
    local cur; cur=$(tr -d '\n' < "dockerfiles/$1.args")
    echo "${cur:+$cur }$line" > "dockerfiles/$1.args"
  fi
  grep -qxF "env/" .gitignore 2>/dev/null || echo "env/" >> .gitignore
  # Aplicar ya si el contenedor existe.
  if docker inspect "site-$1" >/dev/null 2>&1; then container_run "$1" && echo "OK recreado" || echo "OK"; else echo "OK"; fi
}

cmd_add() { # NOMBRE REPO RAMA PUERTO|static [SUBCARPETA]
  need_init
  local n=$1 repo=$2 branch=$3 mode=$4 sub=${5:-.}
  valid_name "$n"
  [[ "$repo" =~ ^(git@|https://)[^[:space:]]+$ ]] || die "Repo no válido"
  [[ "$branch" =~ ^[A-Za-z0-9._/-]+$ ]] || die "Rama no válida"
  [[ "$mode" == "static" || "$mode" =~ ^[0-9]{1,5}$ ]] || die "Puerto no válido"
  [[ "$sub" =~ ^[A-Za-z0-9._/-]+$ ]] || die "Subcarpeta no válida"
  [[ -n $HOST ]] || die "Configura TS o IP en $W/hub.conf"
  exec 8>.deploy.lock; flock 8 || die "No se pudo bloquear el despliegue"
  local port
  port=$(config add "$n" "$repo" "$branch" "$mode" "$sub") || return 1
  printf 'OK\t%s\n' "$port"
}

cmd_deploy() { need_init; valid_name "$1"; [[ -n "$(site_line "$1")" ]] || die "No existe $1"; with_timer_paused ./deploy.sh "$1" 2>&1; }

cmd_pause() {
  need_init; valid_name "$1"
  local l; l=$(site_line "$1"); [[ -n "$l" ]] || die "No existe $1"
  if [[ "$l" != "#pausado "* ]]; then backup; sed -i -E "s/^($1[[:space:]])/#pausado \1/" sites.conf; fi
  docker stop "site-$1" >/dev/null 2>&1
  echo "OK"
}

cmd_resume() {
  need_init; valid_name "$1"
  local l; l=$(site_line "$1"); [[ -n "$l" ]] || die "No existe $1"
  if [[ "$l" == "#pausado "* ]]; then backup; sed -i -E "s/^#pausado ($1[[:space:]])/\1/" sites.conf; fi
  if docker start "site-$1" >/dev/null 2>&1; then
    echo "OK"
  else
    local output
    if output=$(cmd_deploy "$1"); then printf '%s\n' "$output"
    else printf '%s\n' "$output" >&2; return 1; fi
  fi
}

cmd_timer_log() { journalctl --user -u "$TIMER.service" -n "${1:-80}" --no-pager -o short-iso 2>&1; }

# Historial de publicaciones (lo escribe deploy.sh). Una línea por publicación, la última al final:
# inicio duración ok commit asunto disparador paso_fallido pasos(clave=segundos,…)
cmd_history() {
  valid_name "$1"; [[ "${2:-}" =~ ^[0-9]{1,3}$ ]] || die "Número no válido"
  tail -n "$2" "history/$1.tsv" 2>/dev/null || true
}

cmd_history_log() {
  valid_name "$1"; [[ "${2:-}" =~ ^[0-9]{1,12}$ ]] || die "Publicación no válida"
  cat "history/$1/$2.log" 2>/dev/null || die "Ya no se guarda el registro de esa publicación"
}

# 1 = el timer publica cada commit nuevo; 0 = solo se publica a mano.
cmd_set_auto() {
  need_init; valid_name "$1"; [[ -n "$(site_line "$1")" ]] || die "No existe $1"
  case "${2:-}" in
    1) rm -f ".manual-$1" ;;
    0) touch ".manual-$1" ;;
    *) die "Valor no válido" ;;
  esac
  echo "OK"
}

# Elimina un proyecto: lo quita de sites.conf, Caddy y docker-compose, borra su contenedor, imagen,
# código, historial y publicación. Su Dockerfile y sus variables se mueven a la copia de seguridad.
# $2 = 1 para borrar también el volumen de datos (site-NOMBRE-data).
cmd_remove() {
  need_init; valid_name "$1"
  [[ -n "$(site_line "$1")" ]] || die "No existe $1"
  [[ "${2:-0}" =~ ^[01]$ ]] || die "Valor no válido"
  with_timer_paused remove_project "$1" "${2:-0}"
}

remove_project() {
  local n=$1 data=$2 info service config_path failure=""
  exec 8>.deploy.lock; flock 8 || die "No se pudo bloquear el despliegue"
  [[ -n "$(site_line "$n")" ]] || die "No existe $n"
  info=$(config remove "$n") || return 1
  IFS=$'\t' read -r service config_path BACKUP_DIR <<<"$info"
  if ! docker compose up -d --no-deps "$service" >&2; then
    failure="Docker Compose no pudo aplicar los cambios de $service"
  elif ! docker compose exec -T "$service" caddy reload --config "$config_path" --adapter caddyfile >&2; then
    failure="Caddy no pudo recargar $config_path"
  fi
  if [[ -n $failure ]]; then
    python3 ./hub-config.py restore "$BACKUP_DIR" || die "$failure. También falló la restauración de $BACKUP_DIR"
    if ! { docker compose up -d --no-deps "$service" &&
           docker compose exec -T "$service" caddy reload --config "$config_path" --adapter caddyfile; } >&2; then
      die "$failure. Se restauraron los archivos de $BACKUP_DIR, pero no se pudieron reaplicar"
    fi
    die "$failure. Se reaplicó la configuración de $BACKUP_DIR"
  fi
  echo "▸ Quitado de sites.conf y de Caddy (copia en $BACKUP_DIR)"

  docker rm -f "site-$n" >/dev/null 2>&1 && echo "▸ Contenedor site-$n borrado"
  docker rmi -f "site-$n" >/dev/null 2>&1 && echo "▸ Imagen site-$n borrada"
  if [[ $data == 1 ]] && docker volume inspect "site-$n-data" >/dev/null 2>&1; then
    docker volume rm "site-$n-data" >/dev/null 2>&1 && echo "▸ Datos guardados (volumen site-$n-data) borrados"
  fi
  local f moved=0
  for f in "dockerfiles/$n.Dockerfile" "dockerfiles/$n.Dockerfile.dockerignore" "dockerfiles/$n.args" "env/$n.env"; do
    [[ -f $f ]] || continue
    mkdir -p "$BACKUP_DIR/${f%/*}" && mv "$f" "$BACKUP_DIR/$f" && moved=1
  done
  [[ -d $BACKUP_DIR/env ]] && chmod 700 "$BACKUP_DIR/env"
  [[ $moved == 1 ]] && echo "▸ Dockerfile y variables guardados en $BACKUP_DIR"
  rm -rf "repos/$n" "sites/$n" "history/$n" "history/$n.tsv" ".failed-$n" ".repo-error-$n" ".manual-$n" ".running-$n" \
    ".deploy-keys/${n}_ed25519" ".deploy-keys/${n}_ed25519.pub"

  echo "OK"
}

# Sustituye deploy.sh por el que envía la app (stdin), con copia del anterior en backups/.
# Si no hay hub.conf (deploy.sh antiguo con su configuración dentro), antes se crea con ella.
cmd_update_deploy() {
  need_init
  local src; src=$(cat)
  [[ $src == "#!/usr/bin/env bash"* ]] || die "deploy.sh no válido"
  bash -n <<<"$src" || die "deploy.sh contiene errores de sintaxis"
  exec 8>.deploy.lock; flock 8 || die "No se pudo bloquear el despliegue"
  if [[ ! -f hub.conf ]]; then
    local v
    v=$(sed -nE 's/^NETWORK="?([A-Za-z0-9_.-]+).*/\1/p' deploy.sh | head -1); [[ -n $v ]] && NETWORK=$v
    v=$(sed -nE 's/^PROXY="?([A-Za-z0-9_.-]+).*/\1/p' deploy.sh | head -1); [[ -n $v ]] && PROXY=$v
  fi
  config proxy >/dev/null || return 1
  if [[ ! -f hub.conf ]]; then write_hub_conf "$TS" "$IP" >/dev/null || die "No se pudo crear hub.conf"; fi
  if cmp -s deploy.sh <(printf '%s\n' "$src"); then echo "OK"; return; fi
  mkdir -p backups || die "No se pudo crear backups/"
  local b tmp
  b=$(mktemp "backups/deploy.sh-$(date +%Y%m%d-%H%M%S).XXXXXXXX") || die "No se pudo preparar la copia de deploy.sh"
  cp -p deploy.sh "$b" || die "No se pudo copiar deploy.sh"
  tmp=$(mktemp ./deploy.sh.XXXXXXXX) || die "No se pudo preparar deploy.sh"
  if ! { printf '%s\n' "$src" > "$tmp" && chmod 755 "$tmp" && mv -f "$tmp" deploy.sh; }; then
    rm -f "$tmp"
    die "No se pudo escribir deploy.sh"
  fi
  local l
  if [[ -f .gitignore ]]; then
    for l in "history/" ".running-*" ".repo-error-*"; do grep -qxF "$l" .gitignore || echo "$l" >> .gitignore; done
  fi
  printf 'OK\t%s\n' "$b"
}

# ---------- Preparar un servidor nuevo ----------

detect_ts() {
  command -v tailscale >/dev/null 2>&1 || return 0
  tailscale status --json 2>/dev/null | grep -m1 '"DNSName"' | sed -E 's/.*"DNSName": *"([^"]*)".*/\1/; s/\.$//'
}
detect_ip() {
  ip -4 route get 1.1.1.1 2>/dev/null | sed -nE 's/.* src ([0-9.]+).*/\1/p' | head -1
}

# Comprueba requisitos. Sin argumentos solo informa.
cmd_doctor() {
  local bad=0
  for t in docker git ssh-keygen systemctl flock python3; do
    if command -v "$t" >/dev/null 2>&1; then echo "OK $t"; else echo "FALTA $t"; bad=1; fi
  done
  if command -v python3 >/dev/null 2>&1 && ! python3 -c 'import sys; sys.exit(sys.version_info < (3, 8))'; then
    echo "FALTA Python 3.8 o posterior"
    bad=1
  fi
  if docker info >/dev/null 2>&1; then echo "OK docker sin sudo"
  else echo "FALTA permisos de docker (sudo usermod -aG docker $ME y vuelve a entrar)"; bad=1; fi
  if docker compose version >/dev/null 2>&1; then echo "OK docker compose"; else echo "FALTA docker compose (plugin v2)"; bad=1; fi
  if systemctl --user is-system-running >/dev/null 2>&1 || systemctl --user list-units >/dev/null 2>&1; then echo "OK systemd --user"
  else warn "systemd --user no disponible: el despliegue automático no funcionará"; fi
  if [[ "$(loginctl show-user "$ME" -p Linger --value 2>/dev/null)" != "yes" ]]; then
    warn "Linger desactivado: el timer solo corre con sesión abierta. Arréglalo con: sudo loginctl enable-linger $ME"
  fi
  local ts; ts=$(detect_ts)
  if [[ -n $ts ]]; then echo "OK tailscale $ts"; else warn "Tailscale no detectado: solo habrá acceso por la LAN"; fi
  return $bad
}

write_if_missing() { # RUTA (contenido por stdin)
  if [[ -e $1 ]]; then
    cat >/dev/null
    echo "  = $1 ya existe, no se toca"
  else
    cat > "$1" || return 1
    echo "  + $1"
  fi
}

write_hub_conf() { # TS IP
  write_if_missing hub.conf <<EOF
# Configuración de Homelab Hub para este servidor. Puedes editarla.
TS="$1"          # Nombre MagicDNS (vacío = sin Tailscale)
IP="$2"          # IP de la LAN (vacío = sin acceso por LAN)
PORT_BASE=$PORT_BASE    # Primer puerto para proyectos
NETWORK=$NETWORK          # Red de Docker compartida
TIMER=$TIMER     # Unidades systemd --user del despliegue automático
PROXY=$PROXY    # Servicio o contenedor de Caddy preferido
EOF
}

# stdin = deploy.sh genérico que envía la app. TS/IP opcionales (si no, se detectan).
cmd_init() {
  local deploy_src; deploy_src=$(cat)
  [[ $deploy_src == "#!/usr/bin/env bash"* ]] || die "deploy.sh no válido"
  bash -n <<<"$deploy_src" || die "deploy.sh contiene errores de sintaxis"
  exec 8>.deploy.lock; flock 8 || die "No se pudo bloquear el despliegue"
  echo "▸ Comprobando requisitos…"
  local requirements
  requirements=$(cmd_doctor) || die "$requirements"
  printf '%s\n' "$requirements"

  echo "▸ Configuración (hub.conf)…"
  local ts=${1:-} ip=${2:-}
  [[ -z $ts ]] && ts=${TS:-$(detect_ts)}
  [[ -z $ip ]] && ip=${IP:-$(detect_ip)}
  [[ -n $ts || -n $ip ]] || die "No pude detectar ni Tailscale ni la IP de la LAN"
  write_hub_conf "$ts" "$ip" || die "No se pudo crear hub.conf"
  # shellcheck disable=SC1091
  source ./hub.conf; HOST=${TS:-$IP}

  echo "▸ Estructura de carpetas…"
  mkdir -p repos dockerfiles sites backups env .deploy-keys history
  chmod 700 env .deploy-keys
  write_if_missing sites.conf <<'EOF'
# nombre  repo  rama  dominio  puerto|static  subcarpeta
# Las líneas que empiezan por "#pausado " están pausadas. Lo gestiona Homelab Hub.
EOF
  [[ -e Caddyfile.extra ]] || { : > Caddyfile.extra; echo "  + Caddyfile.extra"; }
  write_if_missing .gitignore <<'EOF'
env/
.deploy-keys/
repos/
sites/
backups/
.failed-*
.repo-error-*
.running-*
history/
.deploy.lock
EOF
  if [[ -e deploy.sh ]]; then echo "  = deploy.sh ya existe, no se toca"
  else printf '%s\n' "$deploy_src" > deploy.sh; chmod 755 deploy.sh; echo "  + deploy.sh"; fi

  {
    echo "{"
    [[ -n $IP ]] && echo "	default_sni $IP"
    echo "}"
    echo ""
    echo 'import "Caddyfile.extra"'
  } | write_if_missing Caddyfile

  {
    cat <<EOF
# Generado por Homelab Hub. Puedes editarlo: hubctl solo añade puertos bajo la marca hubctl-ports.
services:
  caddy:
    image: caddy:2
    container_name: $PROXY
    restart: unless-stopped
    networks: [$NETWORK]
    ports: []  # hubctl-ports
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - ./Caddyfile.extra:/etc/caddy/Caddyfile.extra:ro
      - ./sites:/srv:ro
      - caddy_data:/data
      - caddy_config:/config
EOF
    [[ -n $TS ]] && echo "      - /var/run/tailscale:/var/run/tailscale"
    cat <<EOF
networks:
  $NETWORK:
    external: true
volumes:
  caddy_data:
  caddy_config:
EOF
  } | write_if_missing docker-compose.yml

  config proxy >/dev/null || return 1

  echo "▸ Red de Docker \"$NETWORK\"…"
  docker network inspect "$NETWORK" >/dev/null 2>&1 || docker network create "$NETWORK" >/dev/null || die "No se pudo crear la red $NETWORK"
  echo "  ✓ lista"

  echo "▸ Despliegue automático (systemd --user: $TIMER.timer)…"
  local ud="$HOME/.config/systemd/user"
  mkdir -p "$ud"
  write_if_missing "$ud/$TIMER.service" <<EOF
[Unit]
Description=Homelab Hub: despliega los proyectos de $W

[Service]
Type=oneshot
WorkingDirectory=$W
ExecStart=$W/deploy.sh
EOF
  write_if_missing "$ud/$TIMER.timer" <<EOF
[Unit]
Description=Homelab Hub: busca commits nuevos cada minuto

[Timer]
OnBootSec=1min
OnUnitActiveSec=1min

[Install]
WantedBy=timers.target
EOF
  if systemctl --user daemon-reload 2>/dev/null && systemctl --user enable --now "$TIMER.timer" >/dev/null 2>&1; then
    echo "  ✓ $TIMER.timer activo"
  else
    warn "No pude activar $TIMER.timer; hazlo a mano: systemctl --user enable --now $TIMER.timer"
  fi

  echo "✓ Servidor preparado en $W"
  [[ -n $TS ]] && echo "  Tailscale: https://$TS:<puerto> (activa HTTPS en la consola de Tailscale para los certificados)"
  [[ -n $IP ]] && echo "  LAN:       https://$IP:<puerto> (certificado interno de Caddy)"
  echo "OK"
}

case "${1:-}" in
  version) echo "$HUBCTL_VERSION" ;;
  status) cmd_status ;;
  template) cmd_template "${2:-}" ;;
  genkey) cmd_genkey "${2:-}" ;;
  check) cmd_check "${2:-}" "${3:-}" ;;
  put-dockerfile) cmd_put_dockerfile "${2:-}" "${3:-}" ;;
  get-env) cmd_get_env "${2:-}" ;;
  put-env) cmd_put_env "${2:-}" ;;
  add) shift; cmd_add "$@" ;;
  deploy) cmd_deploy "${2:-}" ;;
  pause) cmd_pause "${2:-}" ;;
  resume) cmd_resume "${2:-}" ;;
  timer-log) cmd_timer_log "${2:-80}" ;;
  history) cmd_history "${2:-}" "${3:-30}" ;;
  history-log) cmd_history_log "${2:-}" "${3:-}" ;;
  set-auto) cmd_set_auto "${2:-}" "${3:-}" ;;
  remove) cmd_remove "${2:-}" "${3:-0}" ;;
  update-deploy) cmd_update_deploy ;;
  proxy-info) config proxy ;;
  legacy-failure) valid_name "${2:-}"; legacy_failure "$2" ;;
  doctor) cmd_doctor ;;
  init) cmd_init "${2:-}" "${3:-}" ;;
  *) die "Uso: hubctl status|template|genkey|check|put-dockerfile|get-env|put-env|add|deploy|pause|resume|timer-log|history|history-log|set-auto|remove|update-deploy|doctor|init" ;;
esac
