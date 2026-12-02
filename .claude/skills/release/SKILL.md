---
name: release
description: Publica una versión nueva de Homelab Hub - sube la versión (npm run bump), cierra el CHANGELOG, abre el PR "Versión X.Y.Z" y, ya mergeado, crea y sube la etiqueta vX.Y.Z que dispara release.yml. Úsala cuando pidan sacar, desplegar o publicar una versión, subir la versión o crear el tag de release.
argument-hint: "[X.Y.Z | major | minor | patch] (por defecto: minor)"
---

# Publicar una versión de Homelab Hub

Sigue el proceso de [CONTRIBUTING.md](../../../CONTRIBUTING.md#publicar-una-versión). La etiqueta `vX.Y.Z`
dispara [release.yml](../../../.github/workflows/release.yml), que compila, firma y publica el Release con
`latest.json`: **en cuanto existe, los hubs instalados se actualizan a ella**. Por eso hay dos pausas
obligatorias en las que se pregunta al usuario (merge y tag).

## 1. Calcular la versión

- Versión actual: `"version"` de `package.json`; última etiqueta: `git tag --sort=-v:refname | head -1`.
  Deben coincidir (si no, para y pregunta).
- Argumento: `X.Y.Z` explícita, o `major` / `minor` / `patch` sobre la actual. Sin argumento: `minor`
  (mientras sea `0.x`, "la versión 3" significa `0.3.0`).
- La nueva debe ser mayor que la última etiqueta y no existir ya (`git ls-remote --tags origin vX.Y.Z`).

## 2. Comprobaciones previas

- Árbol limpio (`git status --porcelain` vacío). Si no, para y pregunta.
- `git switch main; git pull` (no se trabaja en `main`, solo se parte de ahí).
- La sección `## [Unreleased]` de `CHANGELOG.md` tiene contenido. Si está vacía, para: no hay nada que publicar.
- Compara `git log --oneline vANTERIOR..origin/main` con lo anotado en Unreleased y avisa de los PR que
  el usuario notaría y no aparecen (no los añadas sin preguntar).
- CI de `main` en verde: `gh run list --branch main --workflow ci.yml -L 1`.

## 3. Rama y subida de versión

```powershell
git switch -c chore/version-X.Y.Z
npm run bump X.Y.Z
```

`npm run bump` cambia `package.json`, `package-lock.json`, `src-tauri/Cargo.toml` y `src-tauri/Cargo.lock`.
Comprueba con `git diff --stat` que son exactamente esos cuatro (más el CHANGELOG después).

## 4. CHANGELOG.md

- Renombra `## [Unreleased]` a `## [X.Y.Z] - AAAA-MM-DD` (fecha de hoy) y deja encima un `## [Unreleased]`
  vacío (solo el título, separado por una línea en blanco).
- Enlaces del final:
  ```
  [Unreleased]: https://github.com/luismariosanchez/project-007/compare/vX.Y.Z...HEAD
  [X.Y.Z]: https://github.com/luismariosanchez/project-007/compare/vANTERIOR...vX.Y.Z
  ```
  (la línea de `[X.Y.Z]` va justo debajo de `[Unreleased]`, las demás se quedan como están).

## 5. Verificar, commit y PR

- `npx tsc -b --noEmit` y `cd src-tauri; cargo check; cd ..` (el lock debe quedar coherente).
- Commit `Versión X.Y.Z` con cuerpo breve: "Sube la versión a X.Y.Z en package.json, package-lock.json,
  Cargo.toml y Cargo.lock (npm run bump) y cierra la sección X.Y.Z del CHANGELOG."
- `git push -u origin chore/version-X.Y.Z` y `gh pr create --base main --title "Versión X.Y.Z"` con la
  sección del CHANGELOG de esta versión como cuerpo.
- **Pausa 1:** da el enlace del PR y pregunta si se mergea. No mergees sin un sí explícito. Con el sí y la
  CI en verde: `gh pr merge --squash --delete-branch`.

## 6. Etiqueta (dispara el Release)

- **Pausa 2:** confirma con el usuario antes de subir la etiqueta: publica la versión a todos los hubs.
- ```powershell
  git switch main
  git pull
  ```
- Comprueba que `package.json` de `main` dice `X.Y.Z` y que el último commit es el del PR de versión.
- ```powershell
  git tag -a vX.Y.Z -m "Versión X.Y.Z"
  git push origin vX.Y.Z
  ```
- Nunca muevas ni borres una etiqueta ya subida: si algo salió mal, se publica `X.Y.(Z+1)`.

## 7. Seguir el Release

- `gh run list --workflow release.yml -L 1` y `gh run watch <id>` en segundo plano (tarda varios minutos).
- Al terminar: `gh release view vX.Y.Z` debe tener el instalador `.exe`/`.msi`, sus `.sig` y `latest.json`.
- Si falla, lee el log (`gh run view <id> --log-failed`) y explica la causa. Fallos típicos: faltan los
  secretos `TAURI_SIGNING_PRIVATE_KEY` / `_PASSWORD`, o la versión de `tauri.conf.json` no coincide.

## Resumen final

Versión publicada, enlace al PR, enlace al Release y lo que falte (p. ej. Release aún compilando).
