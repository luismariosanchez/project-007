#!/usr/bin/env bash
# deploy.sh — despliegue de los proyectos de sites.conf. Generado por Homelab Hub.
# Lo actualiza la app (la versión anterior queda en backups/). Tu configuración va en hub.conf.
#
#   ./deploy.sh            despliega los proyectos con commits nuevos (lo lanza el timer cada minuto)
#   ./deploy.sh NOMBRE     fuerza el despliegue de un proyecto
#
# sites.conf: nombre repo rama dominio puerto|static subcarpeta
#   - puerto: se construye una imagen Docker (Dockerfile del repo o dockerfiles/NOMBRE.Dockerfile)
#     y se arranca el contenedor site-NOMBRE en la red compartida; Caddy hace de proxy.
#   - static: se publica la subcarpeta (si hay package.json, antes se ejecuta npm run build).
#
# Cada publicación queda en history/NOMBRE.tsv (una línea por publicación) y su registro
# completo en history/NOMBRE/INICIO.log. Con .manual-NOMBRE el timer no publica ese proyecto
# (solo se publica a mano).
set -uo pipefail

# Metadatos de este script. hubctl lee DEPLOY_FEATURES directamente del archivo.
# shellcheck disable=SC2034
DEPLOY_VERSION=2
# shellcheck disable=SC2034
DEPLOY_FEATURES=history,auto,check

W="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$W" || exit 1
NETWORK=web
PROXY=hub-caddy
NODE_IMAGE=node:22-alpine
IMAGE_LABEL=homelab-hub=1   # Etiqueta de las imágenes site-* (para limpiar solo las nuestras).
HISTORY_KEEP=30             # Publicaciones que se guardan por proyecto.
CHECK_TIMEOUT=60            # Segundos que se espera a que la app responda tras arrancarla.
# shellcheck disable=SC1091
[[ -f hub.conf ]] && source ./hub.conf

ONLY=${1:-}
exec 9>.deploy.lock
if [[ -n $ONLY ]]; then flock 9; else flock -n 9 || exit 0; fi
trap 'rm -f .running-*' EXIT

log() { echo "[$1] ${*:2}"; }
FAILED=0
CHANGED_PROXY=0

# ---------- Pasos de una publicación ----------
# Pasos: pull (descargar), build (construir), start (arrancar/publicar), check (comprobar).
# La línea "[nombre] :: paso" la usa la app para pintar el progreso en directo.
STEPS=""; CUR_STEP=""; STEP_T0=0; FAIL_STEP=""; P_FAILED=0

step() { # step NOMBRE PASO ("" = cerrar el paso en curso)
  local now; now=$(date +%s)
  [[ -n $CUR_STEP ]] && STEPS+="${STEPS:+,}$CUR_STEP=$(( now - STEP_T0 ))"
  CUR_STEP=$2; STEP_T0=$now
  [[ -n $2 ]] && log "$1" ":: $2"
  return 0
}

fail() { # fail NOMBRE MOTIVO
  log "$1" "fallo ${*:2}"
  git -C "repos/$1" rev-parse --short HEAD 2>/dev/null > ".failed-$1" || touch ".failed-$1"
  FAILED=1; P_FAILED=1
  [[ -z $FAIL_STEP ]] && FAIL_STEP=${CUR_STEP:-pull}
  return 0
}

git_env() { # clave de despliegue propia del proyecto, si existe
  local k="$W/.deploy-keys/${1}_ed25519"
  if [[ -f $k ]]; then
    echo "GIT_SSH_COMMAND=ssh -F /dev/null -i $k -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new"
  else
    echo "GIT_TERMINAL_PROMPT=0"
  fi
}

# Trae los cambios. Devuelve 0 si hay que desplegar (clon nuevo, commits nuevos o forzado),
# 1 si no hay nada que hacer y 2 si falló la descarga. No toca variables: se ejecuta en $(…).
sync_repo() {
  local n=$1 repo=$2 branch=$3 force=$4 dir="repos/$1" env
  env=$(git_env "$n")
  if [[ ! -d $dir/.git ]]; then
    log "$n" "clonando $repo ($branch)…"
    env "$env" git clone -q --branch "$branch" "$repo" "$dir" 2>&1 || return 2
    return 0
  fi
  env "$env" git -C "$dir" fetch -q origin "$branch" 2>&1 || return 2
  local cur new
  cur=$(git -C "$dir" rev-parse HEAD)
  new=$(git -C "$dir" rev-parse "origin/$branch")
  if [[ $cur != "$new" ]]; then
    git -C "$dir" reset -q --hard "origin/$branch"
    log "$n" "commit nuevo $(git -C "$dir" log -1 --format='%h %s')"
    return 0
  fi
  [[ $force == 1 ]] && { log "$n" "sin cambios nuevos: se vuelve a publicar $(git -C "$dir" log -1 --format='%h %s')"; return 0; }
  return 1
}

# Espera a que el contenedor esté en marcha y conteste por HTTP (cualquier respuesta vale).
check_container() {
  local n=$1 port=$2 i st
  local proxy_ok=0
  [[ $(docker inspect -f '{{.State.Running}}' "$PROXY" 2>/dev/null) == true ]] && proxy_ok=1
  for (( i = 0; i < CHECK_TIMEOUT; i += 3 )); do
    st=$(docker inspect -f '{{.State.Status}}' "site-$n" 2>/dev/null)
    case $st in
      running)
        if [[ $proxy_ok == 0 ]]; then
          (( i >= 6 )) && return 0   # Sin Caddy para preguntar: basta con que siga en marcha.
        elif docker exec "$PROXY" wget -q -S -O /dev/null -T 3 "http://site-$n:$port/" 2>&1 | grep -q 'HTTP/'; then
          return 0
        fi ;;
      exited | dead | "") break ;;
    esac
    sleep 3
  done
  log "$n" "la app no responde en el puerto $port. Últimas líneas de su registro:"
  docker logs --tail 20 "site-$n" 2>&1 | sed 's/^/    /'
  return 1
}

deploy_container() {
  local n=$1 sub=$2 port=$3 ctx="repos/$1/$2" df extra=""
  step "$n" build
  if [[ -f dockerfiles/$n.Dockerfile ]]; then df="dockerfiles/$n.Dockerfile"; else df="$ctx/Dockerfile"; fi
  [[ -f $df ]] || { log "$n" "no hay Dockerfile"; fail "$n" build; return; }
  log "$n" "construyendo imagen site-$n…"
  DOCKER_BUILDKIT=1 docker build -q --label "$IMAGE_LABEL" -t "site-$n" -f "$df" "$ctx" 2>&1 || { fail "$n" build; return; }
  step "$n" start
  [[ -f dockerfiles/$n.args ]] && extra=$(cat "dockerfiles/$n.args")
  docker rm -f "site-$n" >/dev/null 2>&1
  # shellcheck disable=SC2086
  docker run -d --name "site-$n" --network "$NETWORK" --restart unless-stopped $extra "site-$n" >/dev/null 2>&1 \
    || { fail "$n" arranque; return; }
  # Solo las imágenes huérfanas construidas por el hub, no las del resto del servidor.
  docker image prune -f --filter "label=$IMAGE_LABEL" >/dev/null 2>&1
  step "$n" check
  check_container "$n" "$port" || { fail "$n" "no responde"; return; }
  rm -f ".failed-$n"
  log "$n" "en marcha"
}

deploy_static() {
  local n=$1 sub=$2 dir="repos/$1"
  if [[ -f $dir/package.json && $sub != "." ]]; then
    step "$n" build
    log "$n" "npm run build…"
    docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$W/$dir:/app" -w /app "$NODE_IMAGE" \
      sh -c "(npm ci || npm install) && npm run build" 2>&1 | tail -20
    [[ ${PIPESTATUS[0]} == 0 ]] || { fail "$n" build; return; }
  fi
  step "$n" start
  [[ -d $dir/$sub ]] || { log "$n" "no existe la carpeta $sub"; fail "$n" build; return; }
  if ! { rm -rf "sites/.$n.tmp" && mkdir -p sites && cp -a "$dir/$sub/." "sites/.$n.tmp" \
    && rm -rf "sites/$n" && mv "sites/.$n.tmp" "sites/$n"; }; then
    fail "$n" publicar; return
  fi
  rm -rf "sites/$n/.git"
  step "$n" check
  [[ -f sites/$n/index.html ]] || { log "$n" "no hay index.html en $sub"; fail "$n" "sin index.html"; return; }
  rm -f ".failed-$n"
  log "$n" "publicado"
}

# Guarda la publicación en el historial y recorta lo antiguo.
record() { # record NOMBRE INICIO DISPARADOR
  local n=$1 t0=$2 trigger=$3 h="history/$1.tsv" commit subject ok=1
  [[ $P_FAILED == 1 ]] && ok=0
  commit=$(git -C "repos/$n" rev-parse --short HEAD 2>/dev/null)
  subject=$(git -C "repos/$n" log -1 --format=%s 2>/dev/null | head -1 | tr '\t\r' '  ')
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$t0" "$(( $(date +%s) - t0 ))" "$ok" "$commit" "$subject" \
    "$trigger" "$FAIL_STEP" "$STEPS" >> "$h"
  if (( $(wc -l < "$h") > HISTORY_KEEP )); then
    tail -n "$HISTORY_KEEP" "$h" > "$h.tmp" && mv "$h.tmp" "$h"
  fi
  # Registros completos: los mismos que líneas del historial.
  # Los nombres son números (segundos Unix), así que ls es seguro aquí.
  # shellcheck disable=SC2012
  ls -1 "history/$n" 2>/dev/null | sort -n | head -n "-$HISTORY_KEEP" | sed "s|^|history/$n/|" | xargs -r rm -f
}

deploy_project() { # NOMBRE REPO RAMA MODO SUB FORZAR
  local n=$1 repo=$2 branch=$3 mode=$4 sub=$5 force=$6 t0 out rc trigger=auto
  [[ -n $ONLY ]] && trigger=manual
  STEPS=""; CUR_STEP=""; FAIL_STEP=""; P_FAILED=0
  t0=$(date +%s)
  [[ -n $ONLY ]] && log "$n" ":: pull"
  CUR_STEP=pull; STEP_T0=$t0
  out=$(sync_repo "$n" "$repo" "$branch" "$force"); rc=$?
  [[ $rc == 1 ]] && return
  if [[ $rc == 2 && -z $ONLY ]]; then
    # Fallo de red o de acceso en una comprobación automática: no se apunta en el historial
    # (se repetiría cada minuto); el proyecto queda marcado con error.
    [[ -n $out ]] && echo "$out"
    fail "$n" "descarga"
    return
  fi
  mkdir -p "history/$n"
  echo "$t0" > ".running-$n"
  {
    [[ -n $out ]] && echo "$out"
    if [[ $rc == 2 ]]; then
      fail "$n" "descarga"
    elif [[ $mode == static ]]; then
      deploy_static "$n" "$sub"
    else
      deploy_container "$n" "$sub" "$mode"
    fi
    step "$n" ""
  } > >(tee "history/$n/$t0.log") 2>&1
  record "$n" "$t0" "$trigger"
  rm -f ".running-$n"
  CHANGED_PROXY=1
}

while read -r name repo branch _domain mode sub; do
  [[ -z ${name:-} || $name == \#* ]] && continue
  [[ -n $ONLY && $name != "$ONLY" ]] && continue
  # Publicación solo a mano: el timer no lo toca.
  [[ -z $ONLY && -f .manual-$name ]] && continue
  force=0; [[ -n $ONLY ]] && force=1
  # Contenedor que falta (p. ej. borrado a mano): redesplegar. Si la última vez falló, se espera
  # a un commit nuevo o a que se publique a mano (para no reintentarlo cada minuto).
  [[ $mode != static && ! -f .failed-$name ]] && ! docker inspect "site-$name" >/dev/null 2>&1 && force=1
  deploy_project "$name" "$repo" "$branch" "$mode" "${sub:-.}" "$force"
done < sites.conf

if [[ -n $ONLY ]] && ! grep -qE "^${ONLY}[[:space:]]" sites.conf; then
  echo "No existe $ONLY en sites.conf (¿pausado?)"; exit 1
fi

# Caddy: aplicar puertos nuevos de docker-compose.yml y recargar Caddyfile.extra.
if [[ $CHANGED_PROXY == 1 ]] && grep -qE '"[0-9.]+:[0-9]+:[0-9]+"' docker-compose.yml; then
  docker compose up -d 2>&1 | grep -v -E 'Running|up-to-date' || true
  docker exec "$PROXY" caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 \
    || docker restart "$PROXY" >/dev/null 2>&1
fi

exit $FAILED
