import { useEffect, useRef, useState } from "react";
import { Channel } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { IconRefresh } from "@tabler/icons-react";
import { api, errorText, type TermEvent } from "../lib/api";
import { useHub, type Tab } from "../lib/store";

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

    const id = tab.id;
    let alive = true;
    const channel = new Channel<TermEvent>();
    channel.onmessage = (ev) => {
      if (!alive) return;
      if (ev.t === "data") term.write(decode(ev.d));
      else {
        const code = ev.code ?? 0;
        setEnded(code === 0 ? "Sesión terminada" : `La sesión terminó con el código ${code}`);
        term.write("\r\n\x1b[2m[sesión terminada]\x1b[0m\r\n");
      }
    };
    setEnded(null);
    term.writeln(`\x1b[2mConectando ${tab.container ? `con el contenedor ${tab.container}` : "con el servidor"}…\x1b[0m`);
    api.termOpen(id, tab.container ?? null, term.cols, term.rows, channel).catch((e) => {
      setEnded(errorText(e));
      term.writeln(`\r\n\x1b[31m${errorText(e)}\x1b[0m`);
    });
    const onData = term.onData((d) => api.termWrite(id, d).catch(() => {}));
    const onResize = term.onResize(({ cols, rows }) => api.termResize(id, cols, rows).catch(() => {}));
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
      api.termClose(id).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id, session]);

  // Tema claro/oscuro.
  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = themeFromCss();
  }, [theme]);

  useEffect(() => {
    if (!visible) return;
    requestAnimationFrame(() => {
      try {
        fitRef.current?.fit();
      } catch {
        /* nada */
      }
      termRef.current?.focus();
    });
  }, [visible]);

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
