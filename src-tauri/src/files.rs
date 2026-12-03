//! Archivos del servidor: rutas permitidas, scripts remotos y lectura de sus respuestas.
//!
//! Todo va por el `ssh` del sistema. La interfaz solo manda rutas relativas a la carpeta
//! personal del usuario en el servidor; se comprueban aquí (sin `..` ni elementos ocultos)
//! y otra vez allí con `realpath`, para que un enlace simbólico no lleve fuera de ella.

use serde::Serialize;

use crate::error::{Error, Result};

/// Tamaño máximo de un archivo para verlo dentro del hub (miniaturas y vista previa).
pub const MAX_PREVIEW_BYTES: u64 = 30 * 1024 * 1024;

/// Tamaño máximo de un archivo para abrirlo en el editor.
pub const MAX_EDIT_BYTES: u64 = 2 * 1024 * 1024;

/// Elementos como mucho en el árbol de un proyecto.
pub const MAX_TREE: usize = 5000;

/// Prefijo del error cuando el archivo cambió en el servidor desde que se abrió (la interfaz lo detecta).
pub const CHANGED: &str = "CAMBIADO_EN_EL_SERVIDOR";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub dir: bool,
    pub size: u64,
    /// Última modificación (segundos desde 1970).
    pub mtime: i64,
    /// Si la carpeta parece un proyecto de código.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<Project>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    /// Etiqueta corta: «Web · Vite + React», «API · Node», «Python»…
    pub kind: String,
    /// Unas líneas de un archivo principal, para la miniatura.
    pub snippet: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TreeNode {
    /// Ruta relativa a la carpeta del proyecto.
    pub path: String,
    pub dir: bool,
    pub size: u64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Tree {
    pub nodes: Vec<TreeNode>,
    /// Había más elementos de los que se muestran.
    pub truncated: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    /// `None` si no es texto (no se puede editar).
    pub text: Option<String>,
    /// Huella (SHA-256) de lo leído: al guardar se comprueba que en el servidor sigue igual.
    pub hash: String,
    pub size: u64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Listing {
    pub entries: Vec<Entry>,
    /// Elementos que hay en la papelera.
    pub trash: u32,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    pub id: String,
    /// Dónde estaba (ruta relativa).
    pub origin: String,
    pub name: String,
    pub dir: bool,
    pub size: u64,
    /// Cuándo se borró (segundos desde 1970).
    pub deleted: i64,
}

/// Texto entre comillas simples para el shell remoto.
pub fn sq(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

fn bad_char(c: char) -> bool {
    c.is_control() || c == '\\'
}

/// Nombre de un archivo o carpeta: sin barras, sin caracteres de control y sin empezar por
/// punto (los ocultos no se muestran y así nadie toca la papelera por su nombre).
pub fn valid_name(n: &str) -> bool {
    !n.is_empty()
        && n.len() <= 255
        && !n.starts_with('.')
        && !n.contains('/')
        && !n.chars().any(bad_char)
        && n.trim() == n
}

/// Ruta relativa a la carpeta personal: `""` (la propia carpeta) o nombres válidos separados por `/`.
pub fn valid_rel(p: &str) -> bool {
    p.is_empty() || (p.len() <= 4096 && p.split('/').all(valid_name))
}

pub fn check_rel(p: &str) -> Result<()> {
    if valid_rel(p) {
        Ok(())
    } else {
        Err(Error::validation("Ruta no válida"))
    }
}

pub fn check_name(n: &str) -> Result<()> {
    if valid_name(n) {
        Ok(())
    } else {
        Err(Error::validation("Nombre no válido: no puede estar vacío, empezar por punto ni llevar «/»"))
    }
}

/// Id de un elemento de la papelera (lo pone el propio script: solo cifras).
pub fn valid_trash_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 40 && id.chars().all(|c| c.is_ascii_digit())
}

/// Cabecera de todos los scripts: la carpeta personal real y `res`, que convierte una ruta
/// relativa en absoluta y se niega si queda fuera de esa carpeta.
const PRELUDE: &str = r#"set -e
base=$(cd ~ && pwd -P)
T="$base/.papelera-hub"
res() {
  p=$(realpath -m -- "$base/$1") || exit 3
  case "$p" in
    "$base"|"$base"/*) printf '%s' "$p" ;;
    *) echo "Esa ruta está fuera de tus carpetas" >&2; exit 3 ;;
  esac
}
"#;

/// Script para `sh -s` (se manda por la entrada estándar) y la orden que lo lanza con `args`.
pub fn script(body: &str, args: &[&str]) -> (String, String) {
    let mut cmd = String::from("sh -s --");
    for a in args {
        cmd.push(' ');
        cmd.push_str(&sq(a));
    }
    (cmd, format!("{PRELUDE}{body}"))
}

pub const LIST: &str = r#"d=$(res "$1")
[ -d "$d" ] || { echo "Esa carpeta ya no existe" >&2; exit 4; }
n=0
[ -d "$T" ] && n=$(find "$T" -mindepth 1 -maxdepth 1 -type d | wc -l)
printf 'TRASH %s\n' "$n"
find "$d" -mindepth 1 -maxdepth 1 ! -name '.*' -printf '%Y\t%s\t%T@\t%f\0'
# Carpetas que parecen proyectos: «P\tnombre\tmarcas\tlíneas de muestra».
for e in "$d"/*/; do
  [ -d "$e" ] || continue
  m=""
  for f in package.json Dockerfile docker-compose.yml docker-compose.yaml compose.yml compose.yaml pyproject.toml requirements.txt go.mod Cargo.toml index.html .git; do
    [ -e "$e$f" ] && m="$m $f"
  done
  [ -n "$m" ] || continue
  if [ -f "${e}package.json" ]; then
    m="$m $(grep -Eo '"(vite|next|react|vue|svelte|astro|nuxt|express|fastify|@nestjs/core|hono|koa)"' "${e}package.json" 2>/dev/null | tr -d '"' | sort -u | tr '\n' ' ')"
  fi
  sn=""
  for f in src/App.tsx src/App.jsx src/App.vue src/main.tsx src/main.ts src/main.js src/index.ts src/index.js index.js server.js app.py main.py src/main.rs main.go index.html README.md; do
    if [ -f "$e$f" ]; then sn=$(grep -v '^[[:space:]]*$' "$e$f" 2>/dev/null | head -n 5 | cut -c1-60 | tr '\t' ' '); break; fi
  done
  printf 'P\t%s\t%s\t%s\0' "$(basename -- "$e")" "$m" "$sn"
done
"#;

pub const MKDIR: &str = r#"d=$(res "$1")
[ -e "$d/$2" ] && { echo "Ya hay algo con ese nombre" >&2; exit 5; }
mkdir -p -- "$d/$2"
"#;

pub const RENAME: &str = r#"p=$(res "$1")
[ "$p" = "$base" ] && exit 3
n="$(dirname -- "$p")/$2"
[ -e "$n" ] && { echo "Ya hay algo con ese nombre" >&2; exit 5; }
mv -- "$p" "$n"
"#;

pub const TRASH: &str = r#"mkdir -p "$T"
i=0
for r in "$@"; do
  p=$(res "$r")
  [ "$p" = "$base" ] && continue
  [ -e "$p" ] || [ -L "$p" ] || continue
  i=$((i+1))
  id="$(date +%s)$(printf '%06d' "$i")$$"
  mkdir "$T/$id"
  mv -- "$p" "$T/$id/"
  printf '%s' "$r" > "$T/$id/.origen"
  printf '%s\n' "$id"
done
"#;

pub const TRASH_LIST: &str = r#"[ -d "$T" ] || exit 0
for e in "$T"/*/; do
  [ -d "$e" ] || continue
  id=$(basename -- "$e")
  o=$(cat -- "$e/.origen" 2>/dev/null || true)
  f=$(find "$e" -mindepth 1 -maxdepth 1 ! -name .origen -printf '%Y\t%s\t%f' -quit)
  if [ -n "$f" ]; then printf '%s\t%s\t%s\0' "$id" "$o" "$f"; fi
done
"#;

pub const RESTORE: &str = r#"e="$T/$1"
[ -d "$e" ] || { echo "Ya no está en la papelera" >&2; exit 4; }
o=$(cat -- "$e/.origen")
f=$(find "$e" -mindepth 1 -maxdepth 1 ! -name .origen -print -quit)
dest=$(res "$o")
[ -e "$dest" ] && { echo "Ya hay algo con ese nombre donde estaba" >&2; exit 5; }
mkdir -p -- "$(dirname -- "$dest")"
mv -- "$f" "$dest"
rm -rf -- "$e"
"#;

pub const DELETE: &str = r#"for i in "$@"; do rm -rf -- "${T:?}/$i"; done
"#;

pub const EMPTY_TRASH: &str = r#"rm -rf -- "${T:?}"
"#;

/// Escribe en la salida el archivo si cabe en `$2` bytes.
pub const READ: &str = r#"p=$(res "$1")
[ -f "$p" ] || { echo "Solo se pueden abrir archivos" >&2; exit 4; }
s=$(stat -c %s -- "$p")
[ "$s" -le "$2" ] || { echo "Es demasiado grande para verlo aquí: descárgalo" >&2; exit 6; }
cat -- "$p"
"#;

/// Árbol de un proyecto, sin lo oculto ni carpetas generadas: `tipo\ttamaño\truta` separados por NUL.
pub const TREE: &str = r#"d=$(res "$1")
[ -d "$d" ] || { echo "Esa carpeta ya no existe" >&2; exit 4; }
cd "$d"
find . -mindepth 1 \( -name '.*' -o -name node_modules -o -name dist -o -name target -o -name __pycache__ -o -name venv \) -prune -o -printf '%Y\t%s\t%P\0'
"#;

pub const DOWNLOAD: &str = r#"p=$(res "$1")
[ -f "$p" ] || { echo "Por ahora solo se pueden descargar archivos, no carpetas" >&2; exit 4; }
cat -- "$p"
"#;

/// Subida: aquí la entrada estándar son los datos del archivo, así que el script va en la
/// propia orden (`sh -c`), en una línea. Elige un nombre libre («foto (2).jpg»), escribe en un
/// temporal oculto que se borra si se corta la conexión y al final lo renombra. Imprime el
/// nombre con el que quedó.
pub fn upload_cmd(dir: &str, name: &str) -> String {
    let body = concat!(
        "set -e; base=$(cd ~ && pwd -P); ",
        "d=$(realpath -m -- \"$base/$1\"); ",
        "case \"$d\" in \"$base\"|\"$base\"/*) ;; *) echo 'Esa ruta está fuera de tus carpetas' >&2; exit 3;; esac; ",
        "mkdir -p -- \"$d\"; n=\"$2\"; b=\"${n%.*}\"; x=''; ",
        "case \"$n\" in ?*.*) x=\".${n##*.}\";; *) b=\"$n\";; esac; ",
        "f=\"$n\"; i=2; while [ -e \"$d/$f\" ]; do f=\"$b ($i)$x\"; i=$((i+1)); done; ",
        "t=\"$d/.$f.hub-part\"; trap 'rm -f -- \"$t\"' HUP INT TERM PIPE; ",
        "cat > \"$t\"; mv -- \"$t\" \"$d/$f\"; printf '%s' \"$f\""
    );
    format!("sh -c {} hub {} {}", sq(body), sq(dir), sq(name))
}

/// Guardar un archivo de texto: la entrada estándar es el contenido nuevo. Si `$2` no está
/// vacío, antes comprueba que el archivo del servidor sigue teniendo esa huella (que nadie lo
/// cambió desde que se abrió). Escribe en un temporal junto al archivo, le copia los permisos
/// y lo pone en su sitio de una vez, para no dejarlo a medias si se corta la conexión.
pub fn save_cmd(path: &str, expected: &str) -> String {
    let body = concat!(
        "set -e; base=$(cd ~ && pwd -P); ",
        "p=$(realpath -m -- \"$base/$1\"); ",
        "case \"$p\" in \"$base\"/*) ;; *) echo 'Esa ruta está fuera de tus carpetas' >&2; exit 3;; esac; ",
        "d=$(dirname -- \"$p\"); n=$(basename -- \"$p\"); ",
        "[ -d \"$d\" ] || { echo 'Esa carpeta ya no existe' >&2; exit 4; }; ",
        "if [ -e \"$p\" ]; then [ -f \"$p\" ] || { echo 'Solo se pueden guardar archivos' >&2; exit 4; }; ",
        "if [ -n \"$2\" ]; then h=$(sha256sum < \"$p\" | cut -c1-64); ",
        "[ \"$h\" = \"$2\" ] || { echo 'CAMBIADO' >&2; exit 7; }; fi; fi; ",
        "t=\"$d/.$n.hub-save\"; trap 'rm -f -- \"$t\"' HUP INT TERM PIPE; ",
        "if ! cat > \"$t\"; then rm -f -- \"$t\"; exit 1; fi; ",
        "if [ -e \"$p\" ]; then chmod --reference=\"$p\" -- \"$t\" 2>/dev/null || true; fi; ",
        "mv -f -- \"$t\" \"$p\""
    );
    format!("sh -c {} hub {} {}", sq(body), sq(path), sq(expected))
}

/// Huella SHA-256 en hexadecimal (la misma que da `sha256sum` en el servidor).
pub fn hash(data: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(data).iter().map(|b| format!("{b:02x}")).collect()
}

/// Lo leído del servidor para el editor: texto si es UTF-8 y sin bytes nulos.
pub fn text_file(data: Vec<u8>) -> TextFile {
    let hash = hash(&data);
    let size = data.len() as u64;
    let text = if data.contains(&0) { None } else { String::from_utf8(data).ok() };
    TextFile { text, hash, size }
}

/// Etiqueta de un proyecto según sus archivos y las dependencias de su package.json.
pub fn project_kind(marks: &str) -> String {
    let has = |m: &str| marks.split_whitespace().any(|x| x == m);
    let any = |ms: &[&str]| ms.iter().any(|m| has(m));
    for (dep, label) in [("next", "Web · Next.js"), ("astro", "Web · Astro"), ("nuxt", "Web · Nuxt")] {
        if has(dep) {
            return label.into();
        }
    }
    let ui = [("react", "React"), ("vue", "Vue"), ("svelte", "Svelte")].into_iter().find(|(d, _)| has(d)).map(|(_, l)| l);
    if has("vite") {
        return ui.map_or("Web · Vite".into(), |u| format!("Web · Vite + {u}"));
    }
    if let Some(u) = ui {
        return format!("Web · {u}");
    }
    if any(&["express", "fastify", "@nestjs/core", "hono", "koa"]) {
        return "API · Node".into();
    }
    let by_file = [
        (&["package.json"][..], "Node"),
        (&["pyproject.toml", "requirements.txt"][..], "Python"),
        (&["go.mod"][..], "Go"),
        (&["Cargo.toml"][..], "Rust"),
        (&["docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"][..], "Docker Compose"),
        (&["Dockerfile"][..], "Docker"),
        (&["index.html"][..], "Web"),
    ];
    by_file.iter().find(|(fs, _)| any(fs)).map_or("Código", |(_, l)| l).into()
}

/// Salida de `TREE`, ordenada como un explorador: cada carpeta seguida de su contenido,
/// carpetas antes que archivos y por nombre.
pub fn parse_tree(out: &[u8]) -> Tree {
    let text = String::from_utf8_lossy(out);
    let mut nodes: Vec<TreeNode> = text
        .split('\0')
        .filter_map(|rec| {
            let mut it = rec.splitn(3, '\t');
            let (ty, size, path) = (it.next()?, it.next()?, it.next()?);
            if path.is_empty() || !valid_rel(path) {
                return None;
            }
            Some(TreeNode { path: path.to_string(), dir: ty == "d", size: size.parse().unwrap_or(0) })
        })
        .collect();
    let dirs: std::collections::HashSet<String> = nodes.iter().filter(|n| n.dir).map(|n| n.path.clone()).collect();
    nodes.sort_by_cached_key(|n| {
        let parts: Vec<&str> = n.path.split('/').collect();
        (0..parts.len())
            .map(|i| (!dirs.contains(&parts[..=i].join("/")), parts[i].to_lowercase()))
            .collect::<Vec<_>>()
    });
    let truncated = nodes.len() > MAX_TREE;
    nodes.truncate(MAX_TREE);
    Tree { nodes, truncated }
}

fn parse_time(s: &str) -> i64 {
    s.split('.').next().and_then(|x| x.parse().ok()).unwrap_or(0)
}

/// Salida de `LIST`: una línea `TRASH n` y registros `tipo\ttamaño\tfecha\tnombre` separados por NUL.
pub fn parse_list(out: &[u8]) -> Listing {
    let text = String::from_utf8_lossy(out);
    let (head, rest) = text.split_once('\n').unwrap_or((&text, ""));
    let trash = head.strip_prefix("TRASH ").and_then(|n| n.trim().parse().ok()).unwrap_or(0);
    let mut projects = std::collections::HashMap::new();
    let mut entries: Vec<Entry> = rest
        .split('\0')
        .filter_map(|rec| {
            if let Some(p) = rec.strip_prefix("P\t") {
                let mut it = p.splitn(3, '\t');
                let (name, marks) = (it.next()?, it.next()?);
                let snippet = it.next().unwrap_or("").trim_end().to_string();
                projects.insert(name.to_string(), Project { kind: project_kind(marks), snippet });
                return None;
            }
            let mut it = rec.splitn(4, '\t');
            let (ty, size, time, name) = (it.next()?, it.next()?, it.next()?, it.next()?);
            if name.is_empty() {
                return None;
            }
            let (dir, size, mtime) = (ty == "d", size.parse().unwrap_or(0), parse_time(time));
            Some(Entry { name: name.to_string(), dir, size, mtime, project: None })
        })
        .collect();
    for e in entries.iter_mut().filter(|e| e.dir) {
        e.project = projects.remove(&e.name);
    }
    // Carpetas primero; dentro de cada grupo, por nombre sin distinguir mayúsculas.
    entries.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Listing { entries, trash }
}

/// Salida de `TRASH_LIST`: `id\torigen\ttipo\ttamaño\tnombre` separados por NUL. Lo último borrado, primero.
pub fn parse_trash(out: &[u8]) -> Vec<TrashItem> {
    let text = String::from_utf8_lossy(out);
    let mut items: Vec<TrashItem> = text
        .split('\0')
        .filter_map(|rec| {
            let mut it = rec.splitn(5, '\t');
            let (id, origin, ty, size, name) = (it.next()?, it.next()?, it.next()?, it.next()?, it.next()?);
            if !valid_trash_id(id) || name.is_empty() {
                return None;
            }
            Some(TrashItem {
                id: id.to_string(),
                origin: origin.to_string(),
                name: name.to_string(),
                dir: ty == "d",
                size: size.parse().unwrap_or(0),
                deleted: id.get(..10).and_then(|s| s.parse().ok()).unwrap_or(0),
            })
        })
        .collect();
    items.sort_by(|a, b| b.id.cmp(&a.id));
    items
}

/// Nombre libre en una carpeta local: «foto.jpg», «foto (2).jpg»…
pub fn free_local_name(dir: &std::path::Path, name: &str) -> std::path::PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    (2..)
        .map(|i| dir.join(format!("{stem} ({i}){ext}")))
        .find(|p| !p.exists())
        .expect("siempre hay un nombre libre")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_paths() {
        for ok in ["Compartido", "Fotos de hoy", "IMG_2041.jpg", "año 2026", "a'b"] {
            assert!(valid_name(ok), "{ok}");
        }
        for bad in ["", ".", "..", ".papelera-hub", "a/b", "a\nb", " espacio", "a\\b"] {
            assert!(!valid_name(bad), "{bad:?}");
        }
        for ok in ["", "Compartido", "Compartido/Fotos de hoy"] {
            assert!(valid_rel(ok), "{ok}");
        }
        for bad in ["/etc", "..", "Compartido/..", "Compartido//x", "Compartido/", ".papelera-hub/1", "/"] {
            assert!(!valid_rel(bad), "{bad:?}");
        }
    }

    #[test]
    fn quoting() {
        assert_eq!(sq("a b"), "'a b'");
        assert_eq!(sq("it's"), r"'it'\''s'");
        let (cmd, body) = script(LIST, &["Fotos de hoy"]);
        assert_eq!(cmd, "sh -s -- 'Fotos de hoy'");
        assert!(body.starts_with("set -e"));
        assert!(upload_cmd("Compartido", "foto's.jpg").ends_with(r"hub 'Compartido' 'foto'\''s.jpg'"));
    }

    #[test]
    fn listing() {
        let out = b"TRASH 3\nf\t4200\t1764770000.5\tIMG 1.jpg\0d\t4096\t1764760000.0\tFotos\0f\t10\t1764000000.0\tb.txt\0";
        let l = parse_list(out);
        assert_eq!(l.trash, 3);
        assert_eq!(l.entries.len(), 3);
        assert_eq!(l.entries[0], Entry { name: "Fotos".into(), dir: true, size: 4096, mtime: 1764760000, project: None });
        assert_eq!(l.entries[1].name, "b.txt");
        assert_eq!(l.entries[2].mtime, 1764770000);
        assert_eq!(parse_list(b"TRASH 0\n"), Listing { entries: vec![], trash: 0 });
    }

    #[test]
    fn projects_in_listing() {
        let out = b"TRASH 0\nd\t4096\t1.0\tweb\0d\t4096\t1.0\tFotos\0P\tweb\t package.json .git react vite \timport x\nexport y\n\0";
        let l = parse_list(out);
        assert_eq!(l.entries.len(), 2);
        assert_eq!(l.entries[0].name, "Fotos");
        assert_eq!(l.entries[0].project, None);
        let p = l.entries[1].project.as_ref().unwrap();
        assert_eq!(p.kind, "Web · Vite + React");
        assert_eq!(p.snippet, "import x\nexport y");
    }

    #[test]
    fn kinds() {
        assert_eq!(project_kind(" package.json next react"), "Web · Next.js");
        assert_eq!(project_kind(" package.json vite"), "Web · Vite");
        assert_eq!(project_kind(" package.json express"), "API · Node");
        assert_eq!(project_kind(" package.json"), "Node");
        assert_eq!(project_kind(" Dockerfile requirements.txt"), "Python");
        assert_eq!(project_kind(" compose.yml"), "Docker Compose");
        assert_eq!(project_kind(" .git"), "Código");
    }

    #[test]
    fn tree() {
        let out = b"f\t10\tsrc/b.ts\0d\t4096\tsrc\0f\t5\tREADME.md\0d\t4096\tsrc/ui\0f\t1\tsrc/ui/x.tsx\0f\t1\tsrc/A.ts\0f\t1\t.env\0d\t4096\tpublic\0";
        let t = parse_tree(out);
        let paths: Vec<_> = t.nodes.iter().map(|n| n.path.as_str()).collect();
        assert_eq!(paths, ["public", "src", "src/ui", "src/ui/x.tsx", "src/A.ts", "src/b.ts", "README.md"]);
        assert!(!t.truncated);
    }

    #[test]
    fn text_and_save() {
        let f = text_file(b"hola\n".to_vec());
        assert_eq!(f.text.as_deref(), Some("hola\n"));
        assert_eq!(f.size, 5);
        assert_eq!(f.hash, hash(b"hola\n"));
        assert_eq!(f.hash.len(), 64);
        assert_eq!(hash(b""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        assert_eq!(text_file(vec![b'a', 0, b'b']).text, None);
        assert_eq!(text_file(vec![0xff, 0xfe]).text, None);
        assert!(save_cmd("web/src/a b.ts", "abc").ends_with("hub 'web/src/a b.ts' 'abc'"));
    }

    #[test]
    fn trash_listing() {
        let out = b"1764770000000001123\tCompartido/a.jpg\tf\t42\ta.jpg\0bad\tx\tf\t1\tx\x001764770100000001124\tDocs\td\t4096\tDocs\0";
        let items = parse_trash(out);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].name, "Docs");
        assert!(items[0].dir);
        assert_eq!(items[1].origin, "Compartido/a.jpg");
        assert_eq!(items[1].deleted, 1764770000);
    }

    #[test]
    fn local_names() {
        let dir = std::env::temp_dir().join(format!("hub-files-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.jpg"), b"x").unwrap();
        std::fs::write(dir.join("a (2).jpg"), b"x").unwrap();
        assert_eq!(free_local_name(&dir, "a.jpg"), dir.join("a (3).jpg"));
        assert_eq!(free_local_name(&dir, "b"), dir.join("b"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
