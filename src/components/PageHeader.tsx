import type { ReactNode } from "react";
import { TopBarActions } from "./TopBar";

/** Cabecera común de las páginas: título y subtítulo; las acciones van a la barra superior. */
export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="min-w-0">
      <h1 className="page-title">{title}</h1>
      {subtitle && <div className="mt-1 text-muted">{subtitle}</div>}
      {children && <TopBarActions>{children}</TopBarActions>}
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
