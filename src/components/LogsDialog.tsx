import { useEffect, useRef, useState } from "react";
import { IconRefresh } from "@tabler/icons-react";
import { api, errorText } from "../lib/api";
import { Modal } from "./Modal";

export function LogsDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const [text, setText] = useState("Cargando…");
  const preRef = useRef<HTMLPreElement>(null);

  const load = () => {
    api
      .dockerLogs(name)
      .then((t) => setText(t || "(sin logs)"))
      .catch((e) => setText(errorText(e)));
  };
  useEffect(load, [name]);
  useEffect(() => {
    preRef.current?.scrollTo(0, preRef.current.scrollHeight);
  }, [text]);

  return (
    <Modal title={`Logs · ${name}`} onClose={onClose} width={900}>
      <div className="mb-2 flex justify-end">
        <button className="btn" onClick={load}>
          <IconRefresh size={14} />
          Actualizar
        </button>
      </div>
      <pre
        ref={preRef}
        className="h-[60vh] select-text overflow-auto whitespace-pre-wrap break-all rounded-md bg-panel p-3 font-mono text-[12px] leading-relaxed text-muted"
      >
        {text}
      </pre>
    </Modal>
  );
}
