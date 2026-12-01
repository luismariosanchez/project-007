import { useState } from "react";
import { api, errorText, normalizeUrl, type AppEntry } from "../lib/api";
import { defaults } from "../lib/defaults";
import { categoryOrder } from "../lib/icons";
import { useHub } from "../lib/store";
import { Modal } from "./Modal";

/** Alta manual o edición de una app. */
export function AppDialog({ app, initialUrl, onClose }: { app?: AppEntry; initialUrl?: string; onClose: () => void }) {
  const apps = useHub((s) => s.apps);
  const toast = useHub((s) => s.toast);
  const [name, setName] = useState(app?.name ?? "");
  const [url, setUrl] = useState(app?.url ?? initialUrl ?? "");
  const [category, setCategory] = useState(app?.category ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const categories = Array.from(new Set([...categoryOrder(), ...apps.map((a) => a.category)]));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const u = normalizeUrl(url);
    if (!u) return setError("Escribe una URL válida, p. ej. http://mi-servidor:8096");
    setBusy(true);
    setError("");
    try {
      if (app) {
        await api.updateApp(app.id, { name: name.trim() || app.name, url: u, category });
        toast("Cambios guardados");
      } else {
        await api.addApp({ name: name.trim(), url: u, category });
        toast("App añadida");
      }
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={app ? "Editar app" : "Añadir app"} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] text-muted">URL</span>
          <input
            className="field"
            autoFocus
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setError("");
            }}
            placeholder="https://mi-servidor.tu-tailnet.ts.net:8096"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] text-muted">Nombre</span>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Se detecta solo si lo dejas vacío" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] text-muted">Categoría</span>
          <input className="field" list="cats" value={category} onChange={(e) => setCategory(e.target.value)} placeholder={defaults().category} />
          <datalist id="cats">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        {error && <p className="text-[13px] text-bad">{error}</p>}
        <div className="mt-1 flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={busy}>
            {busy ? "Guardando…" : app ? "Guardar" : "Añadir"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
