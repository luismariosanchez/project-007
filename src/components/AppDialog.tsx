import { useState } from "react";
import { IconPlus, IconSparkles } from "@tabler/icons-react";
import { api, errorText, normalizeUrl, type AppEntry } from "../lib/api";
import { AppIcon } from "../lib/icons";
import { useHub } from "../lib/store";
import { isUntagged, suggestCategory, tagChoices } from "../lib/tags";
import { IconDialog } from "./IconDialog";
import { Modal } from "./Modal";

/** Alta manual o edición de una app: nombre, etiqueta y dirección (el icono va en su propio diálogo). */
export function AppDialog({ app, initialUrl, onClose }: { app?: AppEntry; initialUrl?: string; onClose: () => void }) {
  const apps = useHub((s) => s.apps);
  const toast = useHub((s) => s.toast);
  const live = useHub((s) => (app ? s.apps.find((a) => a.id === app.id) : undefined)) ?? app;
  const [name, setName] = useState(app?.name ?? "");
  const [url, setUrl] = useState(app?.url ?? initialUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [iconOpen, setIconOpen] = useState(false);
  const [newTag, setNewTag] = useState<string | null>(null);

  const suggested = suggestCategory({ name: name || app?.name || "", url, image: app?.image, container: app?.container });
  // Una app sin etiqueta propia arranca con la sugerida ya marcada (se ve antes de guardar).
  const [category, setCategory] = useState(app && !isUntagged(app) ? app.category : app ? (suggested ?? app.category) : "");
  const choices = tagChoices(
    apps.filter((a) => a.id !== app?.id),
    [suggested, category].filter((t): t is string => !!t),
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const u = normalizeUrl(url);
    if (!u) return setError("Escribe una dirección válida, p. ej. http://mi-servidor:8096");
    const tag = (newTag?.trim() || category || suggested || "").trim();
    setBusy(true);
    setError("");
    try {
      if (app) {
        await api.updateApp(app.id, { name: name.trim() || app.name, url: u, category: tag || app.category });
        toast("Cambios guardados");
      } else {
        await api.addApp({ name: name.trim(), url: u, category: tag });
        toast("App añadida");
      }
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const urlField = (
    <label className="flex flex-col gap-1">
      <span className="text-[13px] text-muted">Dirección</span>
      <input
        className="field"
        autoFocus={!app}
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setError("");
        }}
        placeholder="https://mi-servidor.tu-tailnet.ts.net:8096"
      />
    </label>
  );

  return (
    <>
      <Modal title={app ? "Editar app" : "Añadir app"} onClose={onClose} width={500}>
        <form onSubmit={submit} className="flex flex-col gap-4">
          {live && (
            <div className="flex items-center gap-3.5">
              <AppIcon app={live} size={52} solid />
              <div className="flex min-w-0 flex-col items-start">
                <span className="truncate text-[15px] font-semibold">{live.name}</span>
                <button type="button" className="text-[12.5px] font-medium text-accent hover:underline" onClick={() => setIconOpen(true)}>
                  Cambiar icono…
                </button>
              </div>
            </div>
          )}

          {!app && urlField}

          <label className="flex flex-col gap-1">
            <span className="text-[13px] text-muted">Nombre</span>
            <input
              className="field"
              autoFocus={!!app}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={app ? app.name : "Se detecta solo si lo dejas vacío"}
            />
          </label>

          <div className="flex flex-col gap-2">
            <span className="text-[13px] text-muted">Etiqueta</span>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Etiqueta">
              {choices.map((t) => {
                const on = newTag === null && t === category;
                return (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setCategory(t);
                      setNewTag(null);
                    }}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${
                      on ? "border-action bg-action text-white" : "border-line bg-card text-fg hover:bg-hover"
                    }`}
                  >
                    {t}
                    {t === suggested && (
                      <span className={`rounded px-1 text-[10.5px] font-semibold ${on ? "bg-white/25" : "bg-accent-soft text-accent"}`}>Sugerida</span>
                    )}
                  </button>
                );
              })}
              {newTag === null ? (
                <button
                  type="button"
                  onClick={() => setNewTag("")}
                  className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-line-strong px-3 text-[12.5px] font-medium text-muted hover:text-fg"
                >
                  <IconPlus size={13} stroke={2.2} />
                  Nueva
                </button>
              ) : (
                <input
                  className="field h-7 w-40 rounded-full text-[12.5px]"
                  autoFocus
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setNewTag(null))}
                  placeholder="Nombre de la etiqueta"
                  aria-label="Nueva etiqueta"
                />
              )}
            </div>
            {suggested && (
              <p className="m-0 flex items-start gap-2 rounded-[10px] bg-accent-soft px-3 py-2 text-[12.5px] text-fg">
                <IconSparkles size={15} className="mt-px shrink-0 text-accent" aria-hidden="true" />
                <span>
                  Sugerimos <span className="font-semibold">{suggested}</span> por el nombre y la dirección. Elige otra si no encaja.
                </span>
              </p>
            )}
          </div>

          {app && (
            <details className="text-muted">
              <summary className="cursor-pointer select-none text-[13px]">Dirección de la app</summary>
              <div className="mt-2">{urlField}</div>
            </details>
          )}

          {error && <p className="m-0 text-[13px] text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button className="btn-primary" disabled={busy}>
              {busy ? "Guardando…" : app ? "Guardar" : "Añadir"}
            </button>
          </div>
        </form>
      </Modal>
      {iconOpen && live && <IconDialog app={live} onClose={() => setIconOpen(false)} />}
    </>
  );
}
