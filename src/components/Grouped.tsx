import type { ReactNode } from "react";
import { IconChevronRight, type Icon } from "@tabler/icons-react";

/* Piezas de lista agrupada (estilo iOS) que comparten Ajustes, Proyectos y Contenedores. */

export function Group({ title, footer, children }: { title?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <section>
      {title && <h2 className="section-title mb-1.5 ml-3.5">{title}</h2>}
      <div className="divide-y divide-line overflow-hidden rounded-[11px] border border-line bg-card">{children}</div>
      {footer && <div className="mx-3.5 mt-1.5 text-[12px] leading-snug text-muted">{footer}</div>}
    </section>
  );
}

export function RowIcon({ icon: I, color }: { icon: Icon; color: string }) {
  return (
    <span className="flex size-[26px] shrink-0 items-center justify-center rounded-[7px] text-white" style={{ background: color }} aria-hidden="true">
      <I size={15} stroke={2} />
    </span>
  );
}

export function Row({
  icon,
  label,
  sub,
  htmlFor,
  children,
}: {
  icon?: ReactNode;
  label: ReactNode;
  sub?: ReactNode;
  htmlFor?: string;
  children?: ReactNode;
}) {
  const text = (
    <>
      <span className="block">{label}</span>
      {sub && <span className="block text-[12px] text-muted">{sub}</span>}
    </>
  );
  return (
    <div className="flex min-h-11 w-full items-center gap-3 px-3.5 py-1.5">
      {icon}
      {htmlFor ? (
        <label htmlFor={htmlFor} className="min-w-0 flex-1 cursor-pointer">
          {text}
        </label>
      ) : (
        <div className="min-w-0 flex-1">{text}</div>
      )}
      {children}
    </div>
  );
}

/** Fila pulsable con flecha a la derecha (abre otra pantalla o diálogo). */
export function LinkRow({
  label,
  value,
  icon,
  onClick,
  disabled,
  danger,
}: {
  label: ReactNode;
  value?: ReactNode;
  icon?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      className={`flex w-full text-left transition-colors enabled:hover:bg-hover/60 disabled:opacity-45 ${danger ? "text-bad" : ""}`}
      onClick={onClick}
      disabled={disabled}
    >
      <Row icon={icon} label={label}>
        {value !== undefined && <span className="truncate text-muted">{value}</span>}
        <IconChevronRight size={15} className="shrink-0 text-faint" aria-hidden="true" />
      </Row>
    </button>
  );
}

export function Switch({ id, checked, onChange, disabled }: { id: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <input
      id={id}
      type="checkbox"
      role="switch"
      className="switch"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

/** Etiqueta de estado con punto (Funcionando, Publicando, Error…). */
export type Tone = "ok" | "busy" | "bad" | "warn" | "off";

const TONES: Record<Tone, string> = {
  ok: "bg-ok/12 text-ok",
  busy: "bg-accent-soft text-accent",
  bad: "bg-bad/12 text-bad",
  warn: "bg-warn/12 text-warn",
  off: "bg-hover text-muted",
};

export function StatusChip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${TONES[tone]}`}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {children}
    </span>
  );
}
