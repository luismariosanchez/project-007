#!/usr/bin/env python3
"""Read the effective Compose model and edit only Hub's entries in the source files."""

import copy
import fnmatch
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import shutil
import subprocess
import sys
import tempfile


COMPOSE = Path("docker-compose.yml")
MAIN = Path("Caddyfile")
EXTRA = Path("Caddyfile.extra")
SITES = Path("sites.conf")


def read(path):
    return path.read_bytes().decode("utf-8") if path.exists() else ""


def write(path, content):
    # Keep the inode of bind-mounted files so an existing Caddy sees edits on reload.
    path.write_bytes(content.encode("utf-8"))


def append(content, text):
    newline = "\r\n" if "\r\n" in content else "\n"
    if content and not content.endswith(newline * 2):
        content += newline if content.endswith(newline) else newline * 2
    return content + text.replace("\n", newline)


def compose():
    cmd = ["docker", "compose", "config", "--format", "json"]
    result = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if result.returncode:
        raise ValueError(f"Docker Compose no pudo leer la configuración\n{result.stderr.strip()}")
    return json.loads(result.stdout)


def mounted_by(volumes, source, target=None):
    """Container path of a local file, through the most specific effective bind."""
    for volume in sorted(volumes, key=lambda v: -len(v["target"])):
        dest = PurePosixPath(volume["target"])
        if target is not None and (target == dest or dest in target.parents):
            return (target if volume.get("type") == "bind"
                    and (Path(volume["source"]) / str(target.relative_to(dest))).resolve() == source else None)
        if target is None and volume.get("type") == "bind":
            parent = Path(volume["source"]).resolve()
            if source == parent or parent in source.parents:
                candidate = dest / source.relative_to(parent).as_posix()
                if mounted_by(volumes, source, candidate):
                    return candidate
    return None


def proxy(model, hint):
    candidates = []
    for service, config in model["services"].items():
        ids = (service, config.get("container_name") or "")
        image = config.get("image", "").rsplit("/", 1)[-1]
        command = (config.get("entrypoint") or []) + (config.get("command") or [])
        caddy = any("caddy" in value.lower() for value in (image, *ids))
        caddy = caddy or any(PurePosixPath(arg).name == "caddy" for arg in command)
        custom = None
        for i, arg in enumerate(command):
            if arg.startswith("--config="):
                custom = arg.split("=", 1)[1]
            elif arg == "--config" and i + 1 < len(command):
                custom = command[i + 1]
        volumes = config.get("volumes", [])
        if custom:
            target = PurePosixPath(config.get("working_dir") or "/") / custom
            path = mounted_by(volumes, MAIN.resolve(), target)
        else:
            path = mounted_by(volumes, MAIN.resolve(), PurePosixPath("/etc/caddy/Caddyfile"))
            path = path or mounted_by(volumes, MAIN.resolve())
        explicit = any(v.get("type") == "bind" and Path(v["source"]).resolve() == MAIN.resolve()
                       for v in volumes)
        if path and (caddy or path.parent == PurePosixPath("/etc/caddy") or explicit and hint in ids):
            candidates.append((service, config, path))
    if len(candidates) > 1:
        caddy = [item for item in candidates if "caddy" in item[1].get("image", "").rsplit("/", 1)[-1].lower()]
        candidates = caddy or candidates
    selected = [item for item in candidates if hint in (item[0], item[1].get("container_name"))]
    if len(selected) != 1:
        if len(candidates) != 1:
            names = ", ".join(item[0] for item in candidates) or "ninguno"
            raise ValueError(f"No se pudo identificar el servicio de Caddy que monta {MAIN} ({names}). Revisa PROXY y los volúmenes de Compose.")
        selected = candidates
    service, config, path = selected[0]
    if hint and hint not in (service, config.get("container_name")):
        print(f"AVISO PROXY={hint} no corresponde a Caddy; se usa {service} ({config.get('container_name', service)})", file=sys.stderr)
    if not MAIN.is_file():
        raise ValueError(f"Falta {MAIN}")
    return service, path


def field_edit(text, service, field, entry, owner=None):
    """Edit a block-style YAML list; verify the result with Compose before committing."""
    lines = text.splitlines(keepends=True)
    newline = "\r\n" if "\r\n" in text else "\n"

    def key(line, name):
        return re.match(rf"^( *)(?:{re.escape(name)}|'{re.escape(name)}'|\"{re.escape(name)}\") *: *([^\r\n]*)", line)

    def scope(start, end):
        for i in range(start, end):
            line = lines[i]
            if line.strip() and not line.lstrip().startswith("#"):
                yield i, len(line) - len(line.lstrip(" "))

    def end_of(start, end, indent):
        return next((i for i, n in scope(start + 1, end) if n <= indent), end)

    def child(start, end, name):
        entries = list(scope(start, end))
        indent = min((n for _, n in entries), default=0)
        return next((i for i, n in entries if n == indent and key(lines[i], name)), None)

    services = child(0, len(lines), "services")
    if services is not None:
        end = end_of(services, len(lines), 0)
        start = child(services + 1, end, service)
        if start is not None and re.fullmatch(r"(?:#.*)?", key(lines[start], service)[2]):
            indent = key(lines[start], service)[1]
            end = end_of(start, end, len(indent))
            block = child(start + 1, end, field)
            if block is None and entry is not None:
                # Insert after the service header, within its mapping.
                indent = " " * min((n for _, n in scope(start + 1, end)), default=len(indent) + 2)
                lines[start + 1:start + 1] = [f"{indent}{field}:{newline}", f"{indent}  - {entry}{newline}"]
                return "".join(lines)
            if block is None:
                return text
            indent, value = key(lines[block], field).groups()
            empty = re.fullmatch(r"\[\s*\]\s*(#.*)?", value.strip())
            if empty and entry is not None:
                comment = f"  {empty[1]}" if empty[1] else ""
                lines[block:block + 1] = [f"{indent}{field}:{comment}{newline}", f"{indent}  - {entry}{newline}"]
                return "".join(lines)
            if entry is None and (empty or not any(
                line.rstrip().endswith(f" # hubctl:{owner}") for line in lines[block + 1:end]
            )):
                return text
            if not value.strip() or value.lstrip().startswith("#"):
                # YAML also permits sequence items at the key's own indentation.
                end = next((i for i, n in scope(block + 1, end)
                            if n < len(indent) or n == len(indent) and not lines[i].lstrip().startswith("- ")), end)
                items = [(i, n) for i, n in scope(block + 1, end) if lines[i].lstrip().startswith("- ")]
                item_indent = min((n for _, n in items), default=len(indent) + 2)
                items = [i for i, n in items if n == item_indent]
                if entry is not None:
                    lines[block + 1:block + 1] = [f"{' ' * item_indent}- {entry}{newline}"]
                else:
                    marker = f"# hubctl:{owner}"
                    owned = [i for i in items if lines[i].rstrip().endswith(" " + marker)]
                    if owned and len(owned) == len(items):
                        comment = f"  {value.strip()}" if value.strip() else ""
                        lines[block] = f"{indent}{field}: []{comment}{newline}"
                    for i in reversed(owned):
                        del lines[i]
                return "".join(lines)
    raise ValueError(f"No se puede editar services.{service}.{field} en {COMPOSE}. Usa una lista YAML en bloque en ese servicio.")


# Braces are Caddyfile tokens when separated by whitespace. Placeholders such as
# {path}, quoted values, comments and nested blocks need to be kept as-is.
TOKEN = re.compile(r'"(?:\\.|[^"\\])*"|`[^`]*`|#[^\n]*|[^\s]+')


def caddy_lines(text):
    heredoc = None
    for i, line in enumerate(text.splitlines()):
        if heredoc:
            if line.strip() == heredoc:
                heredoc = None
            continue
        tokens = [t for t in TOKEN.findall(line) if not t.startswith("#")]
        if tokens and tokens[-1].startswith("<<"):
            heredoc = tokens[-1][2:]
        yield i, tokens


def caddy_blocks(text):
    depth, start, addresses, directives = 0, 0, [], []
    for i, tokens in caddy_lines(text):
        if not tokens:
            continue
        if not depth and tokens[0] != "import":
            if not addresses:
                start = i
            addresses.extend(tokens[:-1] if tokens[-1] == "{" else tokens)
            if tokens[-1] == "{":
                directives = []
            elif not tokens[-1].endswith(","):
                addresses = []
        elif depth and tokens[0] != "}":
            directives.append((depth, tokens))
        depth += tokens.count("{") - tokens.count("}")
        if not depth and addresses and tokens[-1] == "}":
            yield start, i + 1, [a.rstrip(",").strip('"') for a in addresses], directives
            addresses = []


def routes(text):
    for start, end, addresses, directives in caddy_blocks(text):
        names = set()
        for _, tokens in directives:
            if tokens[0] == "reverse_proxy":
                names.update(match[1] for token in tokens[1:]
                             if (match := re.fullmatch(r"(?:https?://)?site-([a-z0-9_]+):\d+", token)))
            if tokens[0] == "root" and tokens[-1].startswith("/srv/"):
                names.add(tokens[-1][5:])
        if names:
            yield start, end, addresses, directives, names


def address_port(address, hosts=None):
    match = re.fullmatch(r"(?:https?://)?(.*):(\d+)", address)
    if match and (hosts is None or match[1].strip("[]").lower() in hosts):
        return int(match[2])
    return None


def next_port(base, texts, model=None):
    ports = {port for text in texts for _, _, addresses, _ in caddy_blocks(text)
             for a in addresses if (port := address_port(a)) and port >= base}
    published = set()
    if model:
        for service in model["services"].values():
            for binding in service.get("ports", []):
                port = str(binding.get("published", ""))
                if re.fullmatch(r"\d+(?:-\d+)?", port):
                    first, _, last = port.partition("-")
                    published.update(range(int(first), int(last or first) + 1))
    port = base
    while port in ports or port in published:
        port += 1
    if not 1 <= port <= 65535:
        raise ValueError("No queda un puerto disponible para el proyecto")
    return port


def imported(text, config, target):
    depth, count = 0, 0
    for _, tokens in caddy_lines(text):
        if len(tokens) >= 2 and tokens[0] == "import":
            pattern = config.parent / tokens[1].strip('"')
            if fnmatch.fnmatchcase(str(target), posixpath.normpath(str(pattern))):
                if depth or len(tokens) != 2:
                    raise ValueError(f"{EXTRA} debe importarse a nivel de sitio en {MAIN}")
                count += 1
        depth += tokens.count("{") - tokens.count("}")
    if count > 1:
        raise ValueError(f"{MAIN} importa {EXTRA} más de una vez")
    return count == 1


def without_route(text, name, hosts, extra):
    lines = text.splitlines(keepends=True)
    for start, end, addresses, directives, names in reversed(list(routes(text))):
        owned = extra and start > 0 and lines[start - 1].strip() == f"# hubctl:{name}"
        # A legacy generated route has only Hub's directives at its own site address.
        generated = names == {name} and all(address_port(a, hosts) for a in addresses) and all(
            (depth == 1 and (t[0] == "reverse_proxy" and len(t) == 2 and t[1].startswith(f"site-{name}:")
                            or t in (["root", "*", f"/srv/{name}"], ["encode", "gzip"],
                                     ["try_files", "{path}", "/index.html"], ["file_server"],
                                     ["tls", "internal"], ["tls", "{"])))
            or (depth == 2 and t == ["get_certificate", "tailscale"])
            for depth, t in directives
        )
        if owned or generated:
            del lines[start - 1 if owned else start:end]
    return "".join(lines)


def restore(backup):
    for path in (MAIN, EXTRA, COMPOSE, SITES):
        saved = backup / path
        if saved.is_file():
            shutil.copyfile(saved, path)
        elif path == EXTRA:
            path.unlink(missing_ok=True)


def apply_changes(files, baseline, service, volumes, ports):
    changed = {path: text for path, text in files.items() if not path.exists() or read(path) != text}
    if not changed:
        return ""
    Path("backups").mkdir(exist_ok=True)
    backup = Path(tempfile.mkdtemp(prefix="config-", dir="backups"))
    for path in (MAIN, EXTRA, COMPOSE, SITES):
        if path.exists():
            shutil.copy2(path, backup / path)
    try:
        for path, text in changed.items():
            write(path, text)
        if COMPOSE in changed:
            actual = compose()
            before, after = copy.deepcopy(baseline), copy.deepcopy(actual)
            for field, expected in (("volumes", volumes), ("ports", ports)):
                before["services"][service].pop(field, None)
                values = after["services"][service].pop(field, [])
                if sorted(json.dumps(v, sort_keys=True) for v in values) != sorted(json.dumps(v, sort_keys=True) for v in expected):
                    raise ValueError(f"Compose no aplicó los cambios previstos en {service}.{field}")
            if before != after:
                raise ValueError("El cambio también afectaría a otros ajustes de Compose")
    except (OSError, ValueError):
        restore(backup)
        raise
    return str(backup)


def manage(action, hint, ts, ip, base, *args):
    model = compose()
    service, config = proxy(model, hint)
    service_config = model["services"][service]
    volumes = list(service_config.get("volumes", []))
    ports = list(service_config.get("ports", []))
    main, extra, source = map(read, (MAIN, EXTRA, COMPOSE))
    target = config.with_name(EXTRA.name)
    if not mounted_by(volumes, EXTRA.resolve(), target):
        if any(v["target"] == str(target) for v in volumes):
            raise ValueError(f"{target} ya está montado desde otro origen en {service}")
        # Compose versions serialize short-syntax bind defaults differently.
        # The file is created by apply_changes, so use a bind without create_host_path.
        mount = {"type": "bind", "source": f"./{EXTRA}", "target": str(target), "read_only": True}
        source = field_edit(source, service, "volumes", json.dumps(mount))
        volumes.append({**mount, "source": str(EXTRA.resolve())})
    if not imported(main, config, target):
        inline = {a.lower() for _, _, addresses, _ in caddy_blocks(main) for a in addresses}
        duplicates = inline & {a.lower() for _, _, addresses, _ in caddy_blocks(extra) for a in addresses}
        if duplicates:
            raise ValueError(f"Hay direcciones en {MAIN} y {EXTRA}: {', '.join(sorted(duplicates))}. Conserva un solo bloque por dirección.")
        main = append(main, f"import {json.dumps(target.name)}\n")

    sites, port = read(SITES), None
    if action == "add":
        name, repo, branch, mode, sub = args
        if any(line.split()[:1] == [name] or line.split()[:2] == ["#pausado", name] for line in sites.splitlines()):
            raise ValueError(f"Ya existe un proyecto llamado {name}")
        port = next_port(int(base), (main, extra), model)
        # Keep the bind addresses of comparable Caddy ports already in this installation.
        hub_ports = {address_port(a) for text in (main, extra)
                     for _, _, addresses, _, _ in routes(text) for a in addresses}
        templates = [p for p in ports if str(p.get("published")) == str(p.get("target"))
                     and p.get("protocol", "tcp") == "tcp" and p["target"] in hub_ports]
        template_port = max((p["target"] for p in templates), default=None)
        addresses = dict.fromkeys(p.get("host_ip", "") for p in templates if p["target"] == template_port)
        if not addresses:
            addresses = {"0.0.0.0": None}
        if service_config.get("network_mode") != "host":
            for host in addresses:
                binding = f"{host}:{port}:{port}" if host else f"{port}:{port}"
                if ":" in host:
                    binding = f"[{host}]:{port}:{port}"
                source = field_edit(source, service, "ports", json.dumps(binding) + f"  # hubctl:{name}")
                ports.append({"mode": "ingress", "target": port, "published": str(port), "protocol": "tcp",
                              **({"host_ip": host} if host else {})})
        sites = append(sites, f"{name}  {repo}  {branch}  {name}.lan  {mode}  {sub}\n")
        body = (f"\troot * /srv/{name}\n\tencode gzip\n\ttry_files {{path}} /index.html\n\tfile_server"
                if mode == "static" else f"\treverse_proxy site-{name}:{mode}")
        for host, tls in ((ts, "tls {\n\t\tget_certificate tailscale\n\t}"), (ip, "tls internal")):
            if host:
                address = f"[{host}]" if ":" in host else host
                extra = append(extra, f"# hubctl:{name}\n{address}:{port} {{\n\t{tls}\n{body}\n}}\n")
    elif action == "remove":
        name = args[0]
        hosts = {h.lower() for h in (ts, ip) if h}
        main, extra = without_route(main, name, hosts, False), without_route(extra, name, hosts, True)
        # Remove only bindings explicitly recorded as belonging to this project by Hub.
        updated = field_edit(source, service, "ports", None, name)
        removed = set(source.splitlines()) - set(updated.splitlines())
        owned = {((m[1] or "").strip("[]"), m[2], int(m[3])) for line in removed
                 if (m := re.search(r'"(?:(.*):)?(\d+):(\d+)"\s+# hubctl:', line))}
        ports = [p for p in ports if p.get("protocol", "tcp") != "tcp"
                 or (p.get("host_ip", ""), str(p.get("published")), p["target"]) not in owned]
        source = updated
        sites = "".join(line for line in sites.splitlines(keepends=True)
                        if line.split()[:1] != [name] and line.split()[:2] != ["#pausado", name])

    files = {MAIN: main, EXTRA: extra, COMPOSE: source, SITES: sites}
    backup = apply_changes(files, model, service, volumes, ports)
    if action == "add":
        print(port)
    elif action == "remove":
        print(f"{service}\t{config}\t{backup}")
    else:
        if backup:
            print(f"Configuración de Caddy guardada; copia en {backup}", file=sys.stderr)
        print(f"{service}\t{config}")


def main():
    action, *args = sys.argv[1:]
    if action == "routes":
        ts, ip, base = args
        texts = [read(MAIN), read(EXTRA)]
        try:
            model = compose() if COMPOSE.exists() else None
        except (OSError, ValueError):
            # Project status can still be read while Compose is unavailable.
            model = None
        print(f"N\t{next_port(int(base), texts, model)}")
        for host in dict.fromkeys(h for h in (ts, ip) if h):
            for text in texts:
                for _, _, addresses, _, names in routes(text):
                    for port in dict.fromkeys(address_port(a, {host.lower()}) for a in addresses):
                        if port:
                            for name in sorted(names):
                                print(f"P\t{name}\t{port}\t{host}")
    elif action == "restore":
        restore(Path(args[0]))
    else:
        manage(action, *args)


if __name__ == "__main__":
    sys.stdout.reconfigure(newline="\n")
    try:
        main()
    except (OSError, ValueError, KeyError) as error:
        sys.exit(f"ERR {error}")
