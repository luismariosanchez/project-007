#!/usr/bin/env bash
# deploy.sh — despliegue de los proyectos de sites.conf. Generado por Homelab Hub (hubctl init);
# puedes editarlo: la app no lo vuelve a sobrescribir.
#
#   ./deploy.sh            despliega los proyectos con commits nuevos (lo lanza el timer cada minuto)
#   ./deploy.sh NOMBRE     fuerza el despliegue de un proyecto
#
# sites.conf: nombre repo rama dominio puerto|static subcarpeta
#   - puerto: se construye una imagen Docker (Dockerfile del repo o dockerfiles/NOMBRE.Dockerfile)
#     y se arranca el contenedor site-NOMBRE en la red compartida; Caddy hace de proxy.
#   - static: se publica la subcarpeta (si hay package.json, antes se ejecuta npm run build).
set -uo pipefail

W="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$W" || exit 1
NETWORK=web
PROXY=hub-caddy
NODE_IMAGE=node:22-alpine
IMAGE_LABEL=homelab-hub=1   # Etiqueta de las imágenes site-* (para limpiar solo las nuestras).
# shellcheck disable=SC1091
[[ -f hub.conf ]] && source ./hub.conf

ONLY=${1:-}
exec 9>.deploy.lock
if [[ -n $ONLY ]]; then flock 9; else flock -n 9 || exit 0; fi

log() { echo "[$1] ${*:2}"; }
fail() { log "$1" "fallo ${*:2}"; touch ".failed-$1"; FAILED=1; }
FAILED=0
CHANGED_PROXY=0

git_env() { # clave de despliegue propia del proyecto, si existe
  local k="$W/.deploy-keys/${1}_ed25519"
  if [[ -f $k ]]; then
    echo "GIT_SSH_COMMAND=ssh -F /dev/null -i $k -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new"
  else
    echo "GIT_TERMINAL_PROMPT=0"
  fi
}

# Devuelve 0 si hay que desplegar (clon nuevo, commits nuevos o forzado).
sync_repo() {
  local n=$1 repo=$2 branch=$3 force=$4 dir="repos/$1" env
  env=$(git_env "$n")
  if [[ ! -d $dir/.git ]]; then
    log "$n" "clonando $repo ($branch)…"
    env "$env" git clone -q --branch "$branch" "$repo" "$dir" 2>&1 || { fail "$n" clone; return 1; }
    return 0
  fi
  env "$env" git -C "$dir" fetch -q origin "$branch" 2>&1 || { fail "$n" fetch; return 1; }
  local cur new
  cur=$(git -C "$dir" rev-parse HEAD)
  new=$(git -C "$dir" rev-parse "origin/$branch")
  if [[ $cur != "$new" ]]; then
    git -C "$dir" reset -q --hard "origin/$branch"
    log "$n" "commit nuevo $(git -C "$dir" log -1 --format='%h %s')"
    return 0
  fi
  [[ $force == 1 || -f .failed-$n ]] && return 0
  return 1
}

deploy_container() {
  local n=$1 sub=$2 ctx="repos/$1/$2" df extra=""
  if [[ -f dockerfiles/$n.Dockerfile ]]; then df="dockerfiles/$n.Dockerfile"; else df="$ctx/Dockerfile"; fi
  [[ -f $df ]] || { log "$n" "no hay Dockerfile"; fail "$n" build; return; }
  log "$n" "construyendo imagen site-$n…"
  DOCKER_BUILDKIT=1 docker build -q --label "$IMAGE_LABEL" -t "site-$n" -f "$df" "$ctx" 2>&1 || { fail "$n" build; return; }
  [[ -f dockerfiles/$n.args ]] && extra=$(cat "dockerfiles/$n.args")
  docker rm -f "site-$n" >/dev/null 2>&1
  # shellcheck disable=SC2086
  docker run -d --name "site-$n" --network "$NETWORK" --restart unless-stopped $extra "site-$n" >/dev/null 2>&1 \
    || { fail "$n" arranque; return; }
  # Solo las imágenes huérfanas construidas por el hub, no las del resto del servidor.
  docker image prune -f --filter "label=$IMAGE_LABEL" >/dev/null 2>&1
  rm -f ".failed-$n"
  log "$n" "en marcha"
}

deploy_static() {
  local n=$1 sub=$2 dir="repos/$1"
  if [[ -f $dir/package.json && $sub != "." ]]; then
    log "$n" "npm run build…"
    docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$W/$dir:/app" -w /app "$NODE_IMAGE" \
      sh -c "(npm ci || npm install) && npm run build" 2>&1 | tail -20
    [[ ${PIPESTATUS[0]} == 0 ]] || { fail "$n" build; return; }
  fi
  [[ -d $dir/$sub ]] || { log "$n" "no existe la carpeta $sub"; fail "$n" build; return; }
  if ! { rm -rf "sites/.$n.tmp" && mkdir -p sites && cp -a "$dir/$sub/." "sites/.$n.tmp" \
    && rm -rf "sites/$n" && mv "sites/.$n.tmp" "sites/$n"; }; then
    fail "$n" build; return
  fi
  rm -rf "sites/$n/.git"
  rm -f ".failed-$n"
  log "$n" "publicado"
}

while read -r name repo branch _domain mode sub; do
  [[ -z ${name:-} || $name == \#* ]] && continue
  [[ -n $ONLY && $name != "$ONLY" ]] && continue
  force=0; [[ -n $ONLY ]] && force=1
  # Contenedor que falta (p. ej. borrado a mano): redesplegar.
  [[ $mode != static ]] && ! docker inspect "site-$name" >/dev/null 2>&1 && force=1
  sync_repo "$name" "$repo" "$branch" "$force" || continue
  if [[ $mode == static ]]; then deploy_static "$name" "${sub:-.}"; else deploy_container "$name" "${sub:-.}"; fi
  CHANGED_PROXY=1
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
