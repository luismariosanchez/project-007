import { useRef, useState } from "react";
import { IconAlertTriangle, IconCheck, IconDownload, IconFolder, IconUpload } from "@tabler/icons-react";
import { useHub } from "../lib/store";
import { droppedFiles, folderLabel, formatSize, hasFiles, join, openFiles, useSend } from "../lib/files";
import { Card, mini, type WidgetProps } from "./Widgets";

/* ---------- W12 · Enviar al servidor ---------- */

export function SendWidget({ size }: WidgetProps) {
  const s = useSend();
  const setView = useHub((st) => st.setView);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const small = size === "s";
  const pct = s.total ? Math.round((s.sent / s.total) * 100) : 0;
  const choose = () => input.current?.click();

  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (!hasFiles(e) || s.phase === "copying") return;
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e) || s.phase === "copying") return;
      e.preventDefault();
      setOver(false);
      s.pick(droppedFiles(e));
    },
  };

  const picker = (
    <input
      ref={input}
      type="file"
      multiple
      hidden
      onChange={(e) => {
        const list = Array.from(e.target.files ?? []);
        e.target.value = "";
        s.pick(list);
      }}
    />
  );

  if (s.phase === "picked") {
    const n = s.files.length;
    return (
      <div className="contents" {...dropProps}>
        <Card title="Enviar al servidor" right={`${n === 1 ? "1 archivo" : `${n} archivos`} · ${formatSize(s.total)}`}>
          {picker}
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {s.files.slice(0, small ? 3 : 8).map((f, i) => (
              <li key={i} className="max-w-full truncate rounded-lg bg-line/70 px-2.5 py-1 text-[12px]">
                {f.name}
              </li>
            ))}
            {s.files.length > (small ? 3 : 8) && <li className="px-1 py-1 text-[12px] text-muted">y {s.files.length - (small ? 3 : 8)} más</li>}
          </ul>
          <div className="flex min-w-0 items-center gap-2 rounded-[10px] bg-bg/50 px-2.5 py-2">
            <IconFolder size={15} className="shrink-0 text-accent" aria-hidden="true" />
            <span className="min-w-0 truncate">
              <span className="text-muted">Se guardan en </span>
              <strong className="font-semibold">{folderLabel(s.dir)}</strong>
            </span>
            {!small && (
              <button className="ml-auto shrink-0 rounded-md px-1.5 text-[12px] font-medium text-accent hover:bg-hover" onClick={() => setView("settings")}>
                Cambiar
              </button>
            )}
          </div>
          <div className="mt-auto flex justify-end gap-1.5">
            <button className="btn h-7 text-[12px]" onClick={s.reset}>
              Cancelar
            </button>
            <button className="btn-primary h-7 text-[12px]" onClick={s.start}>
              <IconUpload size={14} aria-hidden="true" />
              Enviar
            </button>
          </div>
        </Card>
      </div>
    );
  }

  if (s.phase === "copying") {
    return (
      <Card title={small ? "Enviando" : `Enviando a ${folderLabel(s.dir)}`} right={`${Math.min(s.doneCount + 1, s.files.length)} de ${s.files.length}`}>
        <div className="flex flex-col gap-1.5">
          <div className="flex justify-between gap-2 text-[12.5px]">
            <span>
              {formatSize(s.sent)} de {formatSize(s.total)}
            </span>
            <span className="text-muted">{pct} %</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progreso del envío">
            <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
          </div>
        </div>
        {!small && <span className="truncate text-[12.5px]">{s.current}</span>}
        <div className="mt-auto flex items-center gap-2">
          {!small && <span className="min-w-0 flex-1 text-[12px] text-muted">Puedes seguir usando el hub mientras tanto.</span>}
          <button className={mini} onClick={s.cancel}>
            Cancelar
          </button>
        </div>
      </Card>
    );
  }

  if (s.phase === "done") {
    const n = s.saved.length;
    return (
      <Card>
        <div className="flex flex-1 flex-col justify-center gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 animate-pop-in items-center justify-center rounded-full bg-ok/15 text-ok">
              <IconCheck size={22} stroke={2.4} aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col">
              <span className="text-[16px] font-bold">{n === 1 ? "1 archivo enviado" : `${n} archivos enviados`}</span>
              <span className="truncate text-[12px] text-muted">Están en {folderLabel(s.dir)}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              className="btn-primary h-7 text-[12px]"
              onClick={() => {
                const fresh = s.saved.map((x) => join(s.dir, x));
                s.reset();
                openFiles(s.dir, fresh);
              }}
            >
              Ver en Archivos
            </button>
            <button className="btn h-7 text-[12px]" onClick={s.reset}>
              Enviar más
            </button>
          </div>
        </div>
      </Card>
    );
  }

  if (s.phase === "error") {
    const left = s.files.length;
    return (
      <Card>
        <div className="flex flex-1 flex-col justify-center gap-3">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-warn/15 text-warn">
              <IconAlertTriangle size={20} aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[15px] font-bold">{s.saved.length ? `Se enviaron ${s.saved.length} de ${s.saved.length + left}` : "No se pudo enviar"}</span>
              <span className="line-clamp-3 select-text text-[12px] text-muted">{s.error}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button className="btn-primary h-7 text-[12px]" onClick={s.retry}>
              {left === 1 ? "Volver a intentarlo" : `Enviar los ${left} que faltan`}
            </button>
            <button className="btn h-7 text-[12px]" onClick={s.reset}>
              Cerrar
            </button>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card title="Enviar al servidor">
      {picker}
      <button
        className={`flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed p-3 text-center transition-colors ${
          over ? "border-solid border-accent bg-accent-soft text-accent" : "border-line-strong text-muted hover:border-accent hover:text-fg"
        }`}
        onClick={choose}
        {...dropProps}
      >
        {over ? <IconDownload size={26} aria-hidden="true" /> : <IconUpload size={24} aria-hidden="true" />}
        <span className="font-medium text-fg">{over ? "Suelta para enviarlos" : small ? "Suelta aquí archivos" : "Suelta aquí fotos, vídeos o documentos"}</span>
        {!small && !over && <span className="text-[12px]">o haz clic para elegirlos</span>}
      </button>
    </Card>
  );
}
