/** Tiempo transcurrido desde `ts` (segundos Unix): "hace 5 min", "hace 3 h"… Sin fecha = "". */
export function ago(ts: number | null | undefined): string {
  if (!ts) return "";
  const s = Math.max(0, Math.round(Date.now() / 1000 - ts));
  if (s < 60) return "hace unos segundos";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} d`;
}
