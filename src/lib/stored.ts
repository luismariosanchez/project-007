import { useCallback, useEffect, useState } from "react";

/**
 * Estado que se guarda en este PC (localStorage) y se mantiene igual entre ventanas del hub.
 * Si no hay almacenamiento, funciona igual pero se pierde al cerrar.
 */
export function useStored<T>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const read = useCallback((): T => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
    // `initial` es un valor por defecto: cambiarlo no debe releer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const [value, setValue] = useState<T>(read);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => e.key === key && setValue(read());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key, read]);

  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValue((prev) => {
        const v = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
        try {
          localStorage.setItem(key, JSON.stringify(v));
        } catch {
          // Sin almacenamiento: se queda solo en memoria.
        }
        return v;
      });
    },
    [key],
  );
  return [value, set];
}
