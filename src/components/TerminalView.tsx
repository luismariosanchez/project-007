import { useEffect, useRef, useState } from "react";
import { Channel } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { IconRefresh } from "@tabler/icons-react";
import { api, errorText, type TermEvent } from "../lib/api";
import { useHub, type Tab } from "../lib/store";

let connectionCounter = 0;

function decode(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Color ya resuelto de una variable CSS (las del tema usan light-dark(), que xterm no entiende). */
function cssVar(name: string): string {
  const el = document.createElement("span");
  el.style.color = `var(${name})`;
  el.style.display = "none";
  document.body.appendChild(el);
  const c = getComputedStyle(el).color;
  el.remove();
  return c;
}

function themeFromCss() {
  return {
    background: cssVar("--panel") || "#111",
    foreground: cssVar("--fg") || "#eee",
    cursor: cssVar("--accent") || "#4f8cff",
    selectionBackground: "#4f8cff55",
  };
}

/** Una terminal SSH (al servidor o dentro de un contenedor) que vive mientras la pestaña esté abierta. */
function TerminalPane({ tab, visible }: { tab: Tab; visible: boolean }) {
  const { id: tabId, container = null, cwd = null } = tab;
  const boxRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const [ended, setEnded] = useState<string | null>(null);
  const [session, setSession] = useState(0);
  const theme = useHub((s) => s.theme);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const term = new Terminal({
      fontFamily: "'Cascadia Mono', 'Cascadia Code', Consolas, monospace",
      fontSize: 13,
      cursorBlink: true,
      scrollback: 5000,
      allowProposedApi: false,
      theme: themeFromCss(),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box);
    termRef.current = term;
    fitRef.current = fit;
    try {
      fit.fit();
    } catch {
      // La pestaña puede estar oculta al abrirse.
    }

    // Ctrl+Shift+C / Ctrl+Shift+V copian y pegan; Ctrl+C con texto seleccionado copia.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      const k = e.key.toLowerCase();
      if (e.ctrlKey && (k === "c" || k === "insert") && (e.shiftKey || term.hasSelection())) {
        if (term.hasSelection()) navigator.clipboard.writeText(term.getSelection()).catch(() => {});
        term.clearSelection();
        return false;
      }
      if (e.ctrlKey && e.shiftKey && k === "v") {
        navigator.clipboard.readText().then((t) => term.paste(t)).catch(() => {});
        return false;
      }
      // Atajos del hub (Ctrl+Mayús+K/W/T, Ctrl+Tab): no se mandan a la shell.
      if (e.ctrlKey && (k === "tab" || (e.shiftKey && ["k", "w", "t"].includes(k)))) return false;
      return true;
    });

    // Los comandos IPC pendientes de un intento solo afectan a su propia conexión.
    const id = `${tabId}-${++connectionCounter}`;
    let alive = true;
    let opened = false;
    setEnded(null);
    term.writeln(`\x1b[2mConectando ${container ? `con el contenedor ${container}` : "con el servidor"}…\x1b[0m`);
    // StrictMode puede desmontar el efecto inicial antes de que arranque la conexión.
    const opening = Promise.resolve().then(async () => {
      if (!alive) return;
      const channel = new Channel<TermEvent>((ev) => {
        if (!alive) return;
        if (ev.t === "data") term.write(decode(ev.d));
        else {
          const code = ev.code ?? 0;
          setEnded(code === 0 ? "Sesión terminada" : `La sesión terminó con el código ${code}`);
          term.write("\r\n\x1b[2m[sesión terminada]\x1b[0m\r\n");
        }
      });
      const { cols, rows } = term;
      await api.termOpen(id, container, cwd, cols, rows, channel);
      opened = true;
      if (alive && (cols !== term.cols || rows !== term.rows)) {
        api.termResize(id, term.cols, term.rows).catch(() => {});
      }
    }).catch((e) => {
      if (!alive) return;
      const message = errorText(e);
      setEnded(message);
      term.writeln(`\r\n\x1b[31m${message}\x1b[0m`);
    });
    const onData = term.onData((data) => {
      if (opened) api.termWrite(id, data).catch(() => {});
    });
    const onResize = term.onResize(({ cols, rows }) => {
      if (opened) api.termResize(id, cols, rows).catch(() => {});
    });
    const ro = new ResizeObserver(() => {
      if (box.offsetWidth > 0) {
        try {
          fit.fit();
        } catch {
          /* oculta */
        }
      }
    });
    ro.observe(box);

    return () => {
      alive = false;
      ro.disconnect();
      onData.dispose();
      onResize.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      // Si la pestaña se cerró durante termOpen, espera a que exista la sesión para cerrarla.
      opening.then(() => {
        if (opened) return api.termClose(id);
      }).catch(() => {});
    };
  }, [tabId, container, cwd, session]);

  // Tema claro/oscuro.
  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = themeFromCss();
  }, [theme]);

  useEffect(() => {
    if (!visible) return;
    const frame = requestAnimationFrame(() => {
      try {
        fitRef.current?.fit();
      } catch {
        /* nada */
      }
      termRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, session]);

  return (
    <div className={`absolute inset-0 flex flex-col bg-panel ${visible ? "" : "invisible"}`}>
      {ended && (
        <div className="flex shrink-0 items-center gap-3 border-b border-line bg-bg px-4 py-2 text-[13px] text-muted">
          <span className="truncate">{ended}</span>
          <button className="btn ml-auto" onClick={() => setSession((n) => n + 1)}>
            <IconRefresh size={15} />
            Reconectar
          </button>
        </div>
      )}
      <div ref={boxRef} className="min-h-0 flex-1 px-3 py-2" />
    </div>
  );
}

/** Todas las terminales abiertas; se mantienen montadas para no perder la sesión al cambiar de pestaña. */
export function TerminalLayer() {
  const tabs = useHub((s) => s.tabs);
  const active = useHub((s) => s.active);
  const terms = tabs.filter((t) => t.kind === "term");
  if (terms.length === 0) return null;
  const anyActive = terms.some((t) => t.id === active);
  return (
    <div className={`absolute inset-0 ${anyActive ? "" : "pointer-events-none invisible"}`}>
      {terms.map((t) => (
        <TerminalPane key={t.id} tab={t} visible={t.id === active} />
      ))}
    </div>
  );
}
