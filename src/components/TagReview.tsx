import { useState } from "react";
import { IconArrowRight } from "@tabler/icons-react";
import { api, errorText, type AppEntry } from "../lib/api";
import { useHub } from "../lib/store";
import { suggestCategory, tagChoices } from "../lib/tags";
import { defaults } from "../lib/defaults";
import { Modal } from "./Modal";

/** Apps sin etiqueta para las que hay una sugerencia. */
export function untaggedWithSuggestion(apps: AppEntry[]): { app: AppEntry; tag: string }[] {
  return apps.flatMap((app) => {
    if (app.category.trim() && app.category !== defaults().category) return [];
    const tag = suggestCategory(app);
    return tag ? [{ app, tag }] : [];
  });
}

/** Revisar de golpe las etiquetas sugeridas para las apps que no tienen. */
export function TagReview({ onClose }: { onClose: () => void }) {
  const apps = useHub((s) => s.apps);
  const toast = useHub((s) => s.toast);
  const [rows] = useState(() => untaggedWithSuggestion(apps));
  const [picked, setPicked] = useState<Record<number, string>>(() => Object.fromEntries(rows.map((r) => [r.app.id, r.tag])));
  const [busy, setBusy] = useState(false);
  const choices = tagChoices(apps, rows.map((r) => r.tag));

  const apply = async () => {
    setBusy(true);
    try {
      const changes = rows.filter((r) => picked[r.app.id] && picked[r.app.id] !== r.app.category);
      for (const r of changes) await api.updateApp(r.app.id, { category: picked[r.app.id] });
      await useHub.getState().loadApps();
      toast(changes.length === 1 ? "Etiqueta puesta" : `${changes.length} etiquetas puestas`);
      onClose();
    } catch (e) {
      toast(errorText(e), "error");
      setBusy(false);
    }
  };

  return (
    <Modal title="Poner etiquetas" onClose={onClose} width={520}>
      <div className="flex flex-col gap-4">
        <p className="m-0 text-muted">Estas apps no tienen etiqueta. Te proponemos una por su nombre y su dirección; cámbiala si no encaja.</p>
        <div className="list">
          {rows.map(({ app }) => (
            <div key={app.id} className="list-row">
              <span className="min-w-0 flex-1 truncate font-medium">{app.name}</span>
              <span className="text-muted">{app.category || "Sin etiqueta"}</span>
              <IconArrowRight size={14} className="text-faint" aria-hidden="true" />
              <select
                className="field h-7 shrink-0" style={{ width: 168 }}
                value={picked[app.id] ?? ""}
                onChange={(e) => setPicked((p) => ({ ...p, [app.id]: e.target.value }))}
                aria-label={`Etiqueta de ${app.name}`}
              >
                <option value="">Dejar como está</option>
                {choices.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={onClose}>
            Ahora no
          </button>
          <button className="btn-primary" onClick={apply} disabled={busy}>
            {busy ? "Guardando…" : "Aplicar"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
