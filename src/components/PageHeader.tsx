import type { ReactNode } from "react";

/** Cabecera común de las páginas: título, subtítulo y acciones a la derecha. */
export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <div className="min-w-0 flex-1">
        <h1 className="page-title">{title}</h1>
        {subtitle && <div className="mt-1.5 text-[15px] text-muted">{subtitle}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

/** Estado vacío / de configuración centrado. */
export function EmptyState({
  icon,
  title,
  children,
  actions,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mx-auto mt-16 flex max-w-md animate-slide-up flex-col items-center gap-3 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-card text-accent shadow-card">{icon}</div>
      <h2 className="font-display text-[18px] font-semibold">{title}</h2>
      {children && <div className="text-[13px] leading-relaxed text-muted">{children}</div>}
      {actions && <div className="mt-2 flex gap-2">{actions}</div>}
    </div>
  );
}
