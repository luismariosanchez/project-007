import { useEffect, useMemo, useRef, useState } from "react";
import { IconLoader2, IconRefresh, IconSearch, IconUpload } from "@tabler/icons-react";
import { api, errorText, type AppEntry } from "../lib/api";
import { AppIcon, ICON_BGS, ICON_COLORS, SYMBOLS, hueFor } from "../lib/icons";
import { IMAGE_ACCEPT, readFile, toSquarePng } from "../lib/image";
import { useHub } from "../lib/store";
import { Modal } from "./Modal";

type Mode = "auto" | "symbol" | "image";
const MODES: { key: Mode; label: string }[] = [
  { key: "auto", label: "Automático" },
  { key: "symbol", label: "Símbolo" },
  { key: "image", label: "Imagen" },
];

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Color de la paleta más parecido al que la app ya tenía (para que el símbolo no cambie de color sin querer). */
function defaultColor(app: AppEntry): string {
  if (app.iconColor) return app.iconColor;
  const hue = hueFor(app.name);
  const byHue: Record<number, string> = { 210: "#1f6fe0", 265: "#7a4fd6", 330: "#d23c77", 0: "#d1263b", 25: "#c96a1e", 45: "#a87d00", 150: "#2e8f55", 120: "#2e8f55", 180: "#1b8c97", 290: "#7a4fd6" };
  return byHue[hue] ?? ICON_COLORS[0].hex;
}

/** Cambiar el icono de una app: el de su web, un símbolo con color o una imagen propia. */
export function IconDialog({ app, onClose }: { app: AppEntry; onClose: () => void }) {
  const toast = useHub((s) => s.toast);
  const live = useHub((s) => s.apps.find((a) => a.id === app.id)) ?? app;
  const [mode, setMode] = useState<Mode>(app.iconMode ?? "auto");
  const [symbol, setSymbol] = useState(app.iconKey && SYMBOLS.some((s) => s.key === app.iconKey) ? app.iconKey : "world");
  const [color, setColor] = useState(defaultColor(app));
  const [image, setImage] = useState<string | null>(app.iconMode === "image" ? app.iconData : null);
  const [bg, setBg] = useState(app.iconBg ?? "white");
  const [query, setQuery] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState<"" | "refresh" | "link" | "save">("");
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const symbols = useMemo(() => {
    const q = fold(query.trim());
    return q ? SYMBOLS.filter((s) => fold(`${s.label} ${s.words}`).includes(q)) : SYMBOLS;
  }, [query]);

  // Lo que se ve en «Automático»: el icono de la web si lo hay; una imagen subida no cuenta.
  const autoData = live.iconMode === "image" ? null : live.iconData;
  // Una imagen guardada que no se puede dibujar cuenta como «no encontrada».
  const [autoBroken, setAutoBroken] = useState(false);
  useEffect(() => {
    setAutoBroken(false);
    if (!autoData) return;
    const img = new Image();
    img.onerror = () => setAutoBroken(true);
    img.src = autoData;
  }, [autoData]);

  const preview = {
    name: app.name,
    category: app.category,
    ...(mode === "symbol"
      ? { iconMode: "symbol" as const, iconKey: symbol, iconColor: color, iconData: null }
      : mode === "image"
        ? { iconMode: "image" as const, iconKey: null, iconData: image, iconBg: bg }
        : { iconMode: null, iconKey: live.iconMode === "symbol" ? null : live.iconKey, iconData: autoData }),
  };

  const applyImage = async (src: string) => {
    setError("");
    try {
      setImage(await toSquarePng(src));
      setMode("image");
    } catch (e) {
      setError(errorText(e));
    }
  };

  const applyFile = async (file: File | undefined | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/") && !file.name.toLowerCase().endsWith(".ico")) {
      setError("Elige una imagen: PNG, JPG, SVG, WebP o ICO.");
      return;
    }
    applyImage(await readFile(file));
  };

  // Pegar una imagen copiada (Ctrl V) también vale.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (file) {
        e.preventDefault();
        applyFile(file);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const fromLink = async () => {
    if (!link.trim()) return;
    setBusy("link");
    setError("");
    try {
      await applyImage(await api.fetchImage(link.trim()));
      setLink("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  };

  const refresh = async () => {
    setBusy("refresh");
    try {
      const found = await api.refreshIcon(app.id);
      await useHub.getState().loadApps();
      toast(found ? "Icono actualizado desde la web" : "La web no tiene icono; se usa la inicial");
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    if (mode === "image" && !image) {
      setError("Elige una imagen o cambia a otro tipo de icono.");
      return;
    }
    setBusy("save");
    try {
      if (mode === "symbol") {
        await api.updateApp(app.id, { iconMode: "symbol", iconKey: symbol, iconColor: color });
      } else if (mode === "image") {
        await api.updateApp(app.id, { iconMode: "image", iconData: image!, iconBg: bg });
      } else if (live.iconMode === "image") {
        // La imagen subida ocupaba el sitio del icono de la web: se vuelve a buscar.
        await api.refreshIcon(app.id);
      } else {
        await api.updateApp(app.id, { iconMode: "", iconColor: "" });
      }
      await useHub.getState().loadApps();
      toast("Icono cambiado");
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy("");
    }
  };

  return (
    <Modal title="Cambiar icono" onClose={onClose} width={540}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <AppIcon app={preview} size={88} solid />
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-[17px] font-semibold tracking-[-0.015em]">{app.name}</span>
            <span className="text-muted">Así se verá en tus apps y en la barra de tareas.</span>
          </div>
        </div>

        <div className="segmented w-full" role="tablist" aria-label="Tipo de icono">
          {MODES.map((m) => (
            <button key={m.key} role="tab" aria-selected={mode === m.key} aria-pressed={mode === m.key} className="flex-1 justify-center" onClick={() => setMode(m.key)}>
              {m.label}
            </button>
          ))}
        </div>

        <div className="min-h-[264px]">
          {mode === "auto" && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3 rounded-xl bg-hover p-2.5 pl-3">
                <AppIcon app={{ ...preview, iconMode: null }} size={40} solid />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">Icono de la propia web</span>
                  <span className="text-[12px] text-muted">
                    {autoData && !autoBroken
                      ? "Lo hemos sacado de la web de la app."
                      : autoData
                        ? "El de la web no se puede mostrar, así que usamos la inicial."
                        : "No hemos encontrado uno, así que usamos la inicial."}
                  </span>
                </div>
                <button className="btn" onClick={refresh} disabled={!!busy}>
                  {busy === "refresh" ? <IconLoader2 size={14} className="animate-spin" /> : <IconRefresh size={14} />}
                  Volver a buscar
                </button>
              </div>
              <p className="m-0 text-muted">
                Si el icono sale roto o en blanco, elige un <span className="font-semibold text-fg">Símbolo</span> o sube tu propia{" "}
                <span className="font-semibold text-fg">Imagen</span>.
              </p>
            </div>
          )}

          {mode === "symbol" && (
            <div className="flex flex-col gap-3">
              <label className="relative">
                <IconSearch size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" aria-hidden="true" />
                <input
                  className="field"
                  style={{ paddingLeft: 32 }}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar símbolo: libro, película, descarga…"
                  aria-label="Buscar símbolo"
                />
              </label>
              <div className="grid max-h-[136px] grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-1.5 overflow-y-auto pr-0.5">
                {symbols.map((s) => {
                  const I = s.icon;
                  const on = s.key === symbol;
                  return (
                    <button
                      key={s.key}
                      title={s.label}
                      aria-label={s.label}
                      aria-pressed={on}
                      onClick={() => setSymbol(s.key)}
                      className={`flex h-11 items-center justify-center rounded-[10px] transition-colors ${
                        on ? "bg-action text-white ring-2 ring-accent/60" : "bg-hover text-fg hover:bg-line"
                      }`}
                    >
                      <I size={22} stroke={1.8} />
                    </button>
                  );
                })}
                {symbols.length === 0 && <p className="col-span-full py-3 text-center text-muted">Ningún símbolo con ese nombre.</p>}
              </div>
              <h3 className="m-0 text-[12px] font-semibold text-muted">Color</h3>
              <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Color">
                {ICON_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    role="radio"
                    aria-checked={color === c.hex}
                    aria-label={c.label}
                    title={c.label}
                    onClick={() => setColor(c.hex)}
                    className="size-7 rounded-full transition-shadow"
                    style={{
                      background: c.hex,
                      boxShadow: color === c.hex ? "0 0 0 2px var(--elevated), 0 0 0 4px var(--fg)" : "inset 0 0 0 1px #ffffff22",
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {mode === "image" && (
            <div className="flex flex-col gap-3">
              <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => applyFile(e.target.files?.[0])} />
              {image ? (
                <div className="flex items-center gap-3 rounded-xl bg-hover p-2 pl-2.5">
                  <img src={image} alt="" className="size-10 rounded-lg object-contain" />
                  <span className="flex-1 font-medium">Imagen lista</span>
                  <button className="btn border-transparent bg-transparent text-muted" onClick={() => setImage(null)}>
                    Quitar
                  </button>
                  <button className="btn" onClick={() => fileRef.current?.click()}>
                    Cambiar…
                  </button>
                </div>
              ) : (
                <div
                  className={`flex min-h-[120px] flex-col items-center justify-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed p-4 text-center text-muted transition-colors ${
                    dragging ? "border-accent bg-accent-soft" : "border-line-strong"
                  }`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    applyFile(e.dataTransfer.files[0]);
                  }}
                >
                  <IconUpload size={24} stroke={1.8} aria-hidden="true" />
                  <span className="font-medium text-fg">Arrastra una imagen aquí o pégala</span>
                  <button className="btn mt-1" onClick={() => fileRef.current?.click()}>
                    Elegir archivo…
                  </button>
                  <span className="text-[12px]">PNG, JPG, SVG, WebP o ICO · se ajusta a un cuadrado</span>
                </div>
              )}
              <form
                className="flex flex-col gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  fromLink();
                }}
              >
                <span className="text-[12px] font-semibold text-muted">O pega la dirección de una imagen</span>
                <div className="flex gap-2">
                  <input className="field" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…/logo.png" aria-label="Dirección de la imagen" />
                  <button className="btn" disabled={!link.trim() || !!busy}>
                    {busy === "link" ? <IconLoader2 size={14} className="animate-spin" /> : null}
                    Usar
                  </button>
                </div>
              </form>
              <div className="flex items-center gap-3">
                <span className="text-[12px] font-semibold text-muted">Fondo</span>
                <div className="segmented segmented-sm" role="radiogroup" aria-label="Fondo del icono">
                  {ICON_BGS.map((b) => (
                    <button key={b.key} role="radio" aria-checked={bg === b.key} aria-pressed={bg === b.key} onClick={() => setBg(b.key)}>
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {error && <p className="m-0 text-[13px] text-bad">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={save} disabled={!!busy}>
            {busy === "save" ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
