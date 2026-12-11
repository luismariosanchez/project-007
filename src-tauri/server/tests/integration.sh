#!/usr/bin/env bash
# Uses real Git and the Compose parser. All Docker runtime calls and systemd are faked.
set -euo pipefail
export LC_ALL=C.UTF-8 PYTHONUTF8=1

source_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
REAL_GIT=$(command -v git)
REAL_DOCKER=$(command -v docker)
export REAL_GIT REAL_DOCKER
"$REAL_DOCKER" compose version
work=$(mktemp -d)
trap 'cd /; rm -rf "$work"' EXIT
cd "$work"
mkdir -p bin history backups dockerfiles repos
cp "$source_dir/deploy.sh" deploy.sh
cp "$source_dir/hubctl.sh" hubctl
cp "$source_dir/hub-config.py" hub-config.py
chmod +x deploy.sh hubctl

cat > bin/git <<'EOF'
#!/usr/bin/env bash
if [[ -f dns-failure && ( " $* " == *" fetch "* || " $* " == *" ls-remote "* ) ]]; then
  echo "ssh: Could not resolve hostname github.com: Temporary failure in name resolution" >&2
  exit 128
fi
exec "$REAL_GIT" "$@"
EOF
cat > bin/docker <<'EOF'
#!/usr/bin/env bash
if [[ $* == "compose config --format json" ]]; then exec "$REAL_DOCKER" "$@"; fi
echo "$*" >> docker.calls
case "$*" in
  'compose up -d --no-deps gateway'|'compose up -d --no-deps caddy')
    if [[ -f compose-failure ]]; then echo "port is already allocated" >&2; exit 1; fi ;;
  'compose exec -T gateway caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile'|\
  'compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile')
    if [[ -f reload-failure ]]; then echo 'Caddy admin API refused the connection' >&2; exit 1; fi ;;
  'compose exec -T gateway wget '*)
    if [[ -f check-failure ]]; then echo 'wget: connection refused' >&2; exit 1; fi
    echo '  HTTP/1.1 404 Not Found' >&2; exit 1 ;;
  'compose exec -T caddy test -r /srv/fresh/index.html') test -r sites/fresh/index.html ;;
  'info'|'compose version'|'network inspect web') ;;
  'inspect '*site-*)
    if [[ $* == *State.Status* ]]; then echo running; fi ;;
  'build '*)
    if [[ -f build-failure ]]; then echo 'Dockerfile: unknown instruction' >&2; exit 1; fi ;;
  'run '*|'rm '*|'image prune '*|'rmi '*|'logs '*) ;;
  *) echo "Unexpected Docker call: $*" >&2; exit 1 ;;
esac
EOF
cat > bin/systemctl <<'EOF'
#!/usr/bin/env bash
exit 1
EOF
cp bin/systemctl bin/tailscale
chmod +x bin/*
export PATH="$PWD/bin:$PATH"

assert_has() { grep -qF -- "$2" "$1" || { echo "Missing '$2' in $1" >&2; cat "$1" >&2; exit 1; }; }
assert_status() {
  ./hubctl status > status.tsv
  awk -F '\t' -v project="$1" -v failed="$2" -v git_error="$3" -v step="$4" '
    $1 == "P" && $2 == project {
      ok = ($11 == failed && $12 == "running" && ($19 != "") == git_error && $20 == step)
    }
    END { exit !ok }
  ' status.tsv || { cat status.tsv >&2; exit 1; }
}
expect_fail() {
  if "$@" > output 2>&1; then echo "Unexpected success: $*" >&2; cat output >&2; exit 1; fi
}

expect_success() {
  if ! "$@" > output 2>&1; then
    echo "Unexpected failure: $*" >&2
    cat output >&2
    exit 1
  fi
}

git init -q -b main upstream
printf 'FROM scratch\n' > upstream/Dockerfile
printf '<p>Ejemplo</p>\n' > upstream/index.html
git -C upstream add Dockerfile index.html
git -C upstream -c user.email=test@example.com -c user.name=Test commit -qm fixture
for project in demo legacy broken ambiguous; do git clone -q --branch main ./upstream "repos/$project"; done

cat > hub.conf <<'EOF'
IP=192.168.1.10
PROXY=hub-caddy
CHECK_TIMEOUT=3
EOF
cat > docker-compose.yml <<'EOF'
services:
  other:
    image: nginx
    ports:
      - "8444:80"
      - "127.0.0.1:8443:8443"
  gateway:
    image: caddy:2
    container_name: web-caddy
    ports:
      - "192.168.1.10:8443:8443"
    volumes:
      - type: bind
        source: ./Caddyfile
        target: /etc/caddy/Caddyfile
        read_only: true
      - ./certs:/certs:ro
      - caddy-data:/data
volumes:
  caddy-data:
EOF
cat > Caddyfile <<'EOF'
{
  default_sni 192.168.1.10
}

192.168.1.10:8443 {
  tls internal
  reverse_proxy site-demo:3000
}

manual.test {
  tls /certs/manual.pem /certs/manual.key
  handle {
    respond "{manual}"
  }
}
EOF
cat > Caddyfile.extra <<'EOF'
# Esta ruta se conserva aunque no figure en sites.conf.
other.test {
  reverse_proxy other:80
}
EOF
for project in demo legacy broken ambiguous; do
  printf '%s ./upstream main %s.lan 3000 .\n' "$project" "$project"
done > sites.conf

# Simula la instalación anterior para comprobar actualización y copias.
cp Caddyfile original.main
cp Caddyfile.extra original.extra
cp docker-compose.yml original.compose
cp deploy.sh current-deploy
printf '#!/usr/bin/env bash\n# deploy anterior\n' > deploy.sh
expect_success ./hubctl update-deploy < current-deploy
cmp deploy.sh current-deploy
assert_has output "se usa gateway (web-caddy)"
assert_has docker-compose.yml '"source": "./Caddyfile.extra", "target": "/etc/caddy/Caddyfile.extra", "read_only": true'
assert_has Caddyfile 'import "Caddyfile.extra"'
assert_has Caddyfile 'tls /certs/manual.pem /certs/manual.key'
cmp Caddyfile.extra original.extra
copies=(backups/config-*)
[[ ${#copies[@]} == 1 ]]
cmp "${copies[0]}/Caddyfile" original.main
cmp "${copies[0]}/docker-compose.yml" original.compose
backup_count=$(find backups -mindepth 1 -maxdepth 1 | wc -l)
./hubctl update-deploy < current-deploy
[[ $(find backups -mindepth 1 -maxdepth 1 | wc -l) == "$backup_count" && ! -f docker.calls ]]

# Una consulta fallida no cambia disponibilidad, ni el historial, ni la marca de build.
for project in demo legacy broken ambiguous; do
  commit=$(git -C "repos/$project" rev-parse --short HEAD)
  printf '100\t1\t1\t%s\tfixture\tauto\t\tpull=0,start=0,check=0\n' "$commit" > "history/$project.tsv"
done
commit=$(git -C repos/demo rev-parse --short HEAD)
printf '%s\n' "$commit" > .failed-legacy
printf '101\t1\t0\t%s\tfixture\tmanual\tpull\tpull=1\n' "$commit" >> history/legacy.tsv
printf '%s\n' "$commit" > .failed-broken
printf '101\t1\t0\t%s\tfixture\tauto\tbuild\tpull=0,build=1\n' "$commit" >> history/broken.tsv
touch .failed-ambiguous
rm history/ambiguous.tsv
cp history/demo.tsv original.history
touch dns-failure
expect_fail ./deploy.sh
assert_has output 'Could not resolve hostname github.com'
[[ -f .repo-error-demo && ! -f .failed-demo ]]
assert_status demo 0 1 ""
assert_status broken 1 1 build
rm dns-failure docker.calls
./deploy.sh
[[ ! -f .repo-error-demo && ! -f .repo-error-broken && ! -f .failed-legacy ]]
[[ -f .failed-broken && -f .failed-ambiguous ]]
[[ -n $(find backups -name .failed-legacy -print) ]]
cmp original.history history/demo.tsv
if grep -qE '^(build|run|compose up|compose exec)' docker.calls; then
  echo "Recovery must not deploy or reload an unchanged app" >&2; exit 1
fi
assert_status demo 0 0 ""
assert_status broken 1 0 build
assert_status ambiguous 0 0 legacy
assert_has status.tsv $'running\t8443\t'
assert_has status.tsv 'history,auto,check,repo_status'

# Los fallos actuales tienen paso y motivo, y Git nunca los sobrescribe.
touch build-failure
expect_fail ./hubctl deploy demo
assert_has output '!! build Docker no pudo construir la imagen'
cp .failed-demo saved-failure
touch dns-failure
expect_fail ./hubctl deploy demo
assert_has output '!! pull No se pudo consultar Git'
cmp saved-failure .failed-demo
touch .manual-demo
rm dns-failure build-failure
./deploy.sh
cmp saved-failure .failed-demo
assert_status demo 1 0 build
rm .manual-demo

touch compose-failure
expect_fail ./hubctl deploy demo
assert_has output '!! compose'
assert_has output 'port is already allocated'
assert_status demo 1 0 compose
rm compose-failure
touch reload-failure
expect_fail ./hubctl deploy demo
assert_has output '!! proxy'
assert_has output 'Caddy admin API refused the connection'
assert_has history/demo.tsv $'\tproxy\t'
assert_status demo 1 0 proxy
rm reload-failure
touch check-failure
expect_fail ./hubctl deploy demo
assert_has output '!! check'
assert_has output 'wget: connection refused'
assert_status demo 1 0 check
rm check-failure
./hubctl deploy demo
assert_has docker.calls 'compose up -d --no-deps gateway'
assert_has docker.calls 'compose exec -T gateway wget'
assert_status demo 0 0 ""
if grep -qE '^restart|^compose up -d$' docker.calls; then exit 1; fi

# Alta y baja usan el servicio real. El puerto ocupado por otro servicio se salta.
expect_success ./hubctl add new https://github.com/example/new.git main static .
assert_has output $'OK\t8445'
assert_has Caddyfile.extra 'root * /srv/new'
assert_has docker-compose.yml '"192.168.1.10:8445:8445"  # hubctl:new'
touch reload-failure
expect_fail ./hubctl remove new
assert_has output 'Caddy no pudo recargar'
assert_has sites.conf 'new  https://'
assert_has Caddyfile.extra 'root * /srv/new'
rm reload-failure
./hubctl remove new
if grep -q 'hubctl:new' docker-compose.yml || grep -q 'root \* /srv/new' Caddyfile.extra; then exit 1; fi
assert_has docker-compose.yml '"127.0.0.1:8443:8443"'
assert_has docker-compose.yml '"192.168.1.10:8443:8443"'
assert_has Caddyfile 'reverse_proxy site-demo:3000'
assert_has Caddyfile 'tls /certs/manual.pem /certs/manual.key'
assert_has Caddyfile.extra 'reverse_proxy other:80'

./hubctl remove demo
if grep -q 'site-demo:3000' Caddyfile; then exit 1; fi
assert_has docker-compose.yml '"192.168.1.10:8443:8443"'
assert_has Caddyfile 'tls /certs/manual.pem /certs/manual.key'

# Montaje por directorio, import absoluto y ausencia de container_name.
mkdir variant
(
  cd variant
  cp ../hub-config.py ../hubctl ../hub.conf ../original.extra .
  cp original.extra Caddyfile.extra
  cat > docker-compose.yml <<'EOF'
services:
  front:
    image: caddy:2
    volumes: [".:/etc/caddy:ro"]
    ports: ["80:80"]
EOF
  printf 'import /etc/caddy/Caddyfile.extra\n' > Caddyfile
  touch sites.conf
  cp docker-compose.yml variant.compose
  expect_success ./hubctl proxy-info
  assert_has output $'front\t/etc/caddy/Caddyfile'
  cmp docker-compose.yml variant.compose
  [[ ! -d backups ]]

  # Dos bloques para la misma dirección requieren resolver el conflicto antes de importar.
  cp Caddyfile.extra Caddyfile
  expect_fail ./hubctl proxy-info
  assert_has output 'other.test'
  cmp Caddyfile Caddyfile.extra
  cmp docker-compose.yml variant.compose
)

# Instalación nueva con home temporal y ningún contenedor en marcha.
mkdir fresh
(
  cd fresh
  cp ../hub-config.py ../hubctl ../current-deploy .
  export HOME="$PWD/test-home"
  ./hubctl init "" 192.168.1.10 < current-deploy
  assert_has Caddyfile 'import "Caddyfile.extra"'
  assert_has docker-compose.yml './Caddyfile.extra:/etc/caddy/Caddyfile.extra:ro'
  assert_has docker-compose.yml 'ports: []'
  expect_success ./hubctl add fresh https://github.com/example/fresh.git main static .
  assert_has output $'OK\t8443'
  assert_has Caddyfile.extra 'root * /srv/fresh'
  if grep -qE '^compose (up|exec)|^restart' docker.calls; then exit 1; fi
  git clone -q --branch main ../upstream repos/fresh
  ./hubctl deploy fresh
  assert_has docker.calls 'compose exec -T caddy test -r /srv/fresh/index.html'
  assert_has history/fresh.tsv $'\t1\t'
)

echo "OK: recuperación Git, historial, fallos de publicación y migración Caddy"
