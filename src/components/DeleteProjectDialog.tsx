import { useState } from "react";
import { IconAlertTriangle } from "@tabler/icons-react";
import { api, errorText, type Project } from "../lib/api";
import { Modal } from "./Modal";

/** Confirma y elimina un proyecto del servidor. */
export function DeleteProjectDialog({
  project: p,
  onClose,
  onDeleted,
}: {
  project: Project;
  onClose: () => void;
  onDeleted: (output: string) => void;
}) {
  const isStatic = p.mode === "static";
  const [typed, setTyped] = useState("");
  const [deleteData, setDeleteData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      onDeleted(await api.projectRemove(p.name, deleteData));
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Modal title={`Eliminar ${p.name}`} onClose={busy ? () => {} : onClose}>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-bad/12 text-bad">
          <IconAlertTriangle size={18} />
        </span>
        <div className="min-w-0 text-[13px] leading-relaxed">
          <p>
            La web dejará de funcionar y se borrará del servidor: {isStatic ? "sus archivos publicados" : "su contenedor, su imagen"}, el código descargado y
            el historial de publicaciones. Tu repositorio de GitHub no se toca.
          </p>
          <p className="mt-1.5 text-muted">
            {p.hasKey && "La clave de acceso que se creó en GitHub para este proyecto también se quita. "}
            {!isStatic && "Su Dockerfile y sus variables de entorno se guardan en una copia de seguridad en el servidor."}
          </p>
        </div>
      </div>

      {!isStatic && (
        <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-[11px] border border-line px-3.5 py-2.5">
          <input type="checkbox" className="mt-0.5" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} disabled={busy} />
          <span>
            Borrar también sus datos guardados
            <span className="block text-[12px] text-muted">Lo que la app guardaba en el servidor (volumen site-{p.name}-data). No se puede deshacer.</span>
          </span>
        </label>
      )}

      <label className="mt-4 block text-[13px]">
        Escribe <span className="font-mono font-semibold">{p.name}</span> para confirmar
        <input
          className="field mt-1.5 font-mono"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && typed === p.name && !busy && run()}
          disabled={busy}
          autoFocus
          spellCheck={false}
        />
      </label>

      {error && <p className="alert-bad mt-3">{error}</p>}

      <div className="mt-5 flex justify-end gap-2">
        <button className="btn" onClick={onClose} disabled={busy}>
          Cancelar
        </button>
        <button className="btn-primary !bg-bad" onClick={run} disabled={busy || typed !== p.name}>
          {busy ? "Eliminando…" : "Eliminar proyecto"}
        </button>
      </div>
    </Modal>
  );
}
