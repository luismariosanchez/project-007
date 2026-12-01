import { useEffect, useState } from "react";
import { IconLock } from "@tabler/icons-react";
import { api, errorText } from "../lib/api";
import { useHub } from "../lib/store";
import { Modal } from "./Modal";

const LINE_RE = /^\s*(#.*)?$|^\s*[A-Za-z_][A-Za-z0-9_]*=.*$/;

export function EnvDialog({
  name,
  dir,
  onClose,
  onSaved,
}: {
  name: string;
  /** Carpeta de despliegue en el servidor (projects::Status.dir). */
  dir: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useHub((s) => s.toast);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.projectGetEnv(name).then(setText).catch((e) => setError(errorText(e)));
  }, [name]);

  const save = async () => {
    if (text === null) return;
    const bad = text.split("\n").findIndex((l) => !LINE_RE.test(l));
    if (bad >= 0) return setError(`Línea ${bad + 1}: usa el formato NOMBRE=valor`);
    setBusy(true);
    setError("");
    try {
      const out = await api.projectSetEnv(name, text);
      toast(out.includes("recreado") ? "Variables guardadas y contenedor reiniciado" : "Variables guardadas");
      onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Variables · ${name}`} onClose={onClose} width={640}>
      <p className="mb-3 flex items-start gap-2 text-[12px] text-faint">
        <IconLock size={15} className="mt-0.5 shrink-0" />
        Se guardan solo en el servidor, en {`${dir}/env/${name}.env`} con permisos 600, y se pasan al contenedor con --env-file.
        Al guardar, el contenedor se recrea para aplicarlas.
      </p>
      <textarea
        className="h-64 w-full resize-y select-text rounded-md border border-line bg-panel p-3 font-mono text-[12px] text-fg outline-none focus:border-accent"
        value={text ?? "Cargando…"}
        disabled={text === null}
        onChange={(e) => {
          setText(e.target.value);
          setError("");
        }}
        placeholder={"API_KEY=...\nDATABASE_URL=..."}
        spellCheck={false}
      />
      {error && <p className="mt-2 text-[13px] text-bad">{error}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <button className="btn" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn-primary" onClick={save} disabled={busy || text === null}>
          {busy ? "Guardando…" : "Guardar"}
        </button>
      </div>
    </Modal>
  );
}
