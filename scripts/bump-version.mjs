// Cambia la versión de la app en todos los sitios de una vez:
//   npm run bump 0.2.0
// - package.json y package-lock.json (vía `npm version`). tauri.conf.json lee la versión de package.json.
// - src-tauri/Cargo.toml y src-tauri/Cargo.lock (vía `cargo update -p homelab-hub`).
// No hace commit ni crea la etiqueta: eso se hace a mano después (ver CONTRIBUTING.md).
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const version = process.argv[2];

if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("Uso: npm run bump <X.Y.Z>   (p. ej. npm run bump 0.2.0)");
  process.exit(1);
}

const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: "inherit" });

// package.json + package-lock.json
run(`npm version ${version} --no-git-tag-version --allow-same-version`);

// Cargo.toml: solo la primera línea `version = "…"`, que es la de [package].
const cargoToml = join(root, "src-tauri", "Cargo.toml");
const toml = readFileSync(cargoToml, "utf8");
const updated = toml.replace(/^version = "[^"]*"/m, `version = "${version}"`);
if (updated === toml && !toml.includes(`version = "${version}"`)) {
  console.error("No se encontró la línea `version = \"…\"` en src-tauri/Cargo.toml");
  process.exit(1);
}
writeFileSync(cargoToml, updated);

// Cargo.lock
run("cargo update -p homelab-hub --offline", join(root, "src-tauri"));

console.log(`\nVersión ${version} aplicada. Revisa el diff, actualiza CHANGELOG.md y haz commit:`);
console.log(`  git commit -am "Versión ${version}"`);
console.log(`  git tag v${version}`);
console.log(`  git push origin main --tags`);
