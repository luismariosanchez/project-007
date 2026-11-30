import { useEffect, useRef } from "react";
import { IconCheck, IconLoader2, IconX } from "@tabler/icons-react";
import { useHub } from "../lib/store";
import { Modal } from "./Modal";

/** Log en directo de un despliegue (eventos `project-log`). */
export function DeployLog({ name, height = "50vh" }: { name: string; height?: string }) {
  const lines = useHub((s) => s.projectLogs[name] ?? []);
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    ref.current?.scrollTo(0, ref.current.scrollHeight);
  }, [lines.length]);
  return (
    <pre
      ref={ref}
      style={{ height }}
      className="select-text overflow-auto whitespace-pre-wrap break-all rounded-md bg-panel p-3 font-mono text-[12px] leading-relaxed text-muted"
    >
      {lines.length ? lines.join("\n") : "Esperando salida…"}
    </pre>
  );
}

export function DeployStatus({ name }: { name: string }) {
  const done = useHub((s) => s.projectDone[name]);
  if (done === undefined)
    return (
      <span className="flex items-center gap-1.5 text-[13px] text-muted">
        <IconLoader2 size={15} className="animate-spin" /> Desplegando…
      </span>
    );
  return done ? (
    <span className="flex items-center gap-1.5 text-[13px] text-ok">
      <IconCheck size={15} /> Desplegado
    </span>
  ) : (
    <span className="flex items-center gap-1.5 text-[13px] text-bad">
      <IconX size={15} /> Falló
    </span>
  );
}

export function DeployLogDialog({ name, onClose }: { name: string; onClose: () => void }) {
  return (
    <Modal title={`Despliegue · ${name}`} onClose={onClose} width={900}>
      <div className="mb-2 flex justify-end">
        <DeployStatus name={name} />
      </div>
      <DeployLog name={name} height="60vh" />
    </Modal>
  );
}
