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
DEPLOY_VERSION=3
# shellcheck disable=SC2034
DEPLOY_FEATURES=history,auto,check,repo_status

W="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$W" || exit 1
NETWORK=web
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

# ---------- Pasos de una publicación ----------
# Pasos: pull, build, start, compose, proxy y check.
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
  local n=$1 reason=$2 commit
  reason=${reason//$'\t'/ }
  reason=${reason//$'\r'/ }
  reason=${reason//$'\n'/ }
  log "$n" "!! $CUR_STEP $reason"
  if [[ $CUR_STEP == pull ]]; then
    printf '%s\n' "$reason" > ".repo-error-$n.tmp" && mv -f ".repo-error-$n.tmp" ".repo-error-$n"
  else
    commit=$(git -C "repos/$n" rev-parse --short HEAD 2>/dev/null)
    printf '%s\t%s\t%s\n' "$commit" "$CUR_STEP" "$reason" > ".failed-$n.tmp" && mv -f ".failed-$n.tmp" ".failed-$n"
  fi
  FAILED=1; P_FAILED=1
  FAIL_STEP=$CUR_STEP
  return 0
}

run_step() { # NOMBRE DESCRIPCIÓN COMANDO...
  local n=$1 description=$2 output
  shift 2
  if ! output=$("$@" 2>&1); then
    [[ -n $output ]] && printf '%s\n' "$output"
    fail "$n" "$description${output:+ · ${output##*$'\n'}}"
    return 1
  fi
  [[ -n $output ]] && printf '%s\n' "$output"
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
  cur=$(git -C "$dir" rev-parse HEAD 2>&1) || { echo "$cur"; return 2; }
  new=$(git -C "$dir" rev-parse FETCH_HEAD 2>&1) || { echo "$new"; return 2; }
  if [[ $cur != "$new" ]]; then
    git -C "$dir" reset -q --hard "$new" 2>&1 || return 2
    log "$n" "commit nuevo $(git -C "$dir" log -1 --format='%h %s')"
    return 0
  fi
  [[ $force == 1 ]] && { log "$n" "sin cambios nuevos: se vuelve a publicar $(git -C "$dir" log -1 --format='%h %s')"; return 0; }
  return 1
}

# Espera a que el contenedor esté en marcha y conteste por HTTP (cualquier respuesta vale).
check_container() {
  local n=$1 port=$2 service=$3 i st output=""
  for (( i = 0; i < CHECK_TIMEOUT; i += 3 )); do
    st=$(docker inspect -f '{{.State.Status}}' "site-$n" 2>/dev/null)
    case $st in
      running)
        output=$(docker compose exec -T "$service" wget -S -O /dev/null -T 3 "http://site-$n:$port/" 2>&1)
        [[ $output == *HTTP/* ]] && return 0 ;;
      exited | dead | "") break ;;
    esac
    sleep 3
  done
  [[ -n $output ]] && printf '%s\n' "$output"
  log "$n" "Últimas líneas del registro de site-$n"
  docker logs --tail 20 "site-$n" 2>&1 | sed 's/^/    /'
  fail "$n" "La app no responde en el puerto $port${output:+ · ${output##*$'\n'}}"
  return 1
}

deploy_container() {
  local n=$1 sub=$2 port=$3 ctx="repos/$1/$2" df extra=""
  step "$n" build
  if [[ -f dockerfiles/$n.Dockerfile ]]; then df="dockerfiles/$n.Dockerfile"; else df="$ctx/Dockerfile"; fi
  [[ -f $df ]] || { fail "$n" "No hay Dockerfile en $df"; return 1; }
  log "$n" "construyendo imagen site-$n…"
  DOCKER_BUILDKIT=1 run_step "$n" "Docker no pudo construir la imagen" docker build -q --label "$IMAGE_LABEL" -t "site-$n" -f "$df" "$ctx" || return 1
  step "$n" start
  [[ -f dockerfiles/$n.args ]] && extra=$(cat "dockerfiles/$n.args")
  docker rm -f "site-$n" >/dev/null 2>&1
  # shellcheck disable=SC2086
  run_step "$n" "Docker no pudo arrancar el contenedor" docker run -d --name "site-$n" --network "$NETWORK" --restart unless-stopped $extra "site-$n" || return 1
  # Solo las imágenes huérfanas construidas por el hub, no las del resto del servidor.
  docker image prune -f --filter "label=$IMAGE_LABEL" >/dev/null 2>&1
  return 0
}

deploy_static() {
  local n=$1 sub=$2 dir="repos/$1"
  if [[ -f $dir/package.json && $sub != "." ]]; then
    step "$n" build
    log "$n" "npm run build…"
    docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$W/$dir:/app" -w /app "$NODE_IMAGE" \
      sh -c "(npm ci || npm install) && npm run build" 2>&1 | tail -20
    [[ ${PIPESTATUS[0]} == 0 ]] || { fail "$n" "Falló npm run build (ver registro)"; return 1; }
  fi
  step "$n" start
  [[ -d $dir/$sub ]] || { fail "$n" "No existe la carpeta $sub"; return 1; }
  [[ -f $dir/$sub/index.html ]] || { step "$n" check; fail "$n" "No hay index.html en $sub"; return 1; }
  if ! { rm -rf "sites/.$n.tmp" && mkdir -p sites && cp -a "$dir/$sub/." "sites/.$n.tmp" \
    && rm -rf "sites/$n" && mv "sites/.$n.tmp" "sites/$n"; }; then
    fail "$n" "No se pudieron copiar los archivos a sites/$n"; return 1
  fi
  rm -rf "sites/$n/.git"
}

publish() { # NOMBRE MODO SUBCARPETA
  local n=$1 mode=$2 sub=$3 info service config
  if [[ $mode == static ]]; then deploy_static "$n" "$sub" || return 1
  else deploy_container "$n" "$sub" "$mode" || return 1; fi

  step "$n" compose
  if ! info=$(./hubctl proxy-info 2>&1); then
    [[ -n $info ]] && printf '%s\n' "$info"
    fail "$n" "No se pudo resolver el proxy de Compose${info:+ · ${info##*$'\n'}}"
    return 1
  fi
  [[ $info == *$'\n'* ]] && printf '%s\n' "${info%$'\n'*}"
  IFS=$'\t' read -r service config <<<"${info##*$'\n'}"
  run_step "$n" "Docker Compose no pudo arrancar $service" docker compose up -d --no-deps "$service" || return 1
  step "$n" proxy
  run_step "$n" "Caddy no pudo recargar $config" docker compose exec -T "$service" caddy reload --config "$config" --adapter caddyfile || return 1
  step "$n" check
  if [[ $mode == static ]]; then
    run_step "$n" "Caddy no puede leer /srv/$n/index.html" docker compose exec -T "$service" test -r "/srv/$n/index.html" || return 1
  else check_container "$n" "$mode" "$service" || return 1; fi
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

legacy_repo_failure() {
  [[ -f .failed-$1 && $(./hubctl legacy-failure "$1") == pull ]]
}

recover_repo() {
  local n=$1 archive
  if legacy_repo_failure "$n"; then
    mkdir -p backups && archive=$(mktemp -d "backups/repo-$n.XXXXXXXX") && mv ".failed-$n" "$archive/" \
      && log "$n" "marca antigua de Git archivada en $archive"
  fi
  if [[ -f .repo-error-$n ]]; then
    rm -f ".repo-error-$n"
    log "$n" "acceso a Git recuperado"
  fi
}

check_manual_repo() {
  local n=$1 repo=$2 branch=$3 out
  [[ -f .repo-error-$n ]] || legacy_repo_failure "$n" || return 0
  CUR_STEP=pull
  if out=$(env "$(git_env "$n")" git ls-remote --exit-code "$repo" "refs/heads/$branch" 2>&1); then
    recover_repo "$n"
  else
    [[ -n $out ]] && printf '%s\n' "$out"
    fail "$n" "No se pudo consultar la rama $branch${out:+ · ${out##*$'\n'}}"
  fi
}

deploy_project() { # NOMBRE REPO RAMA MODO SUB FORZAR
  local n=$1 repo=$2 branch=$3 mode=$4 sub=$5 force=$6 t0 out rc trigger=auto
  [[ -n $ONLY ]] && trigger=manual
  STEPS=""; CUR_STEP=""; FAIL_STEP=""; P_FAILED=0
  t0=$(date +%s)
  [[ -n $ONLY ]] && log "$n" ":: pull"
  CUR_STEP=pull; STEP_T0=$t0
  out=$(sync_repo "$n" "$repo" "$branch" "$force"); rc=$?
  if [[ $rc != 2 ]]; then
    recover_repo "$n"
    [[ $rc == 1 ]] && return
  fi
  if [[ $rc == 2 && -z $ONLY ]]; then
    # Las consultas automáticas quedan en el journal sin ocupar el historial de publicaciones.
    [[ -n $out ]] && echo "$out"
    fail "$n" "No se pudo consultar Git${out:+ · ${out##*$'\n'}}"
    return
  fi
  mkdir -p "history/$n" || { fail "$n" "No se pudo crear el directorio de historial"; return; }
  while [[ -e history/$n/$t0.log ]]; do sleep 1; t0=$(date +%s); done
  echo "$t0" > ".running-$n"
  {
    [[ -n $out ]] && echo "$out"
    if [[ $rc == 2 ]]; then
      fail "$n" "No se pudo consultar Git${out:+ · ${out##*$'\n'}}"
    else
      publish "$n" "$mode" "$sub"
    fi
    step "$n" ""
  } > >(tee "history/$n/$t0.log" 9>&-) 2>&1
  wait "$!"
  record "$n" "$t0" "$trigger"
  rm -f ".running-$n"
}

while read -r name repo branch _domain mode sub; do
  [[ -z ${name:-} || $name == \#* ]] && continue
  [[ -n $ONLY && $name != "$ONLY" ]] && continue
  # En modo manual, solo se vuelve a consultar Git si hubo un error conocido.
  if [[ -z $ONLY && -f .manual-$name ]]; then
    check_manual_repo "$name" "$repo" "$branch"
    continue
  fi
  force=0; [[ -n $ONLY ]] && force=1
  # Contenedor que falta (p. ej. borrado a mano): redesplegar. Si la última vez falló, se espera
  # a un commit nuevo o a que se publique a mano (para no reintentarlo cada minuto).
  [[ $mode != static && ! -f .failed-$name ]] && ! docker inspect "site-$name" >/dev/null 2>&1 && force=1
  deploy_project "$name" "$repo" "$branch" "$mode" "${sub:-.}" "$force"
done < sites.conf

if [[ -n $ONLY ]] && ! grep -qE "^${ONLY}[[:space:]]" sites.conf; then
  echo "No existe $ONLY en sites.conf (¿pausado?)"; exit 1
fi

exit $FAILED
