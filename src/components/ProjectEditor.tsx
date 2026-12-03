import { useEffect, useMemo, useRef, useState } from "react";
import {
  IconChevronLeft,
  IconChevronRight,
  IconCode,
  IconDeviceFloppy,
  IconFolder,
  IconFolderFilled,
  IconLoader2,
  IconLock,
  IconRefresh,
  IconTerminal2,
  IconX,
} from "@tabler/icons-react";
import { useHub } from "../lib/store";
import { baseName, folderLabel, parentOf, useFilesNav } from "../lib/files";
import { extTag, fullPath, isDirty, langOf, useEditor, type Doc } from "../lib/editor";
import type { TreeNode } from "../lib/api";

/**
 * Mini editor de un proyecto del servidor: árbol de archivos, pestañas y editor con números
 * de línea. No guarda solo: punto de «sin guardar», Guardar / Ctrl+S y aviso al cerrar o salir.
 */
export function ProjectEditor() {
  const project = useEditor((s) => s.project)!;
  const tabs = useEditor((s) => s.tabs);
  const active = useEditor((s) => s.active);
  const docs = useEditor((s) => s.docs);
  const ask = useEditor((s) => s.ask);
  const { save, leave, close, openFile } = useEditor.getState();
  const openTerminal = useHub((s) => s.openTerminal);
  const doc = active ? docs[active] : undefined;
  const name = project.single ? (active ? baseName(active) : "") : baseName(project.root) || "Tus carpetas";
  const back = project.single ? project.root : parentOf(project.root);

  // Ctrl+S guarda el archivo activo, esté donde esté el foco.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        const a = useEditor.getState().active;
        if (a) useEditor.getState().save(a);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const goBack = () => {
    useFilesNav.getState().setPath(back);
    leave();
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line pl-2 pr-3">
        <button className="btn border-transparent bg-transparent px-2 text-muted hover:text-fg" onClick={goBack}>
          <IconChevronLeft size={16} aria-hidden="true" />
          {folderLabel(back)}
        </button>
        <span className="text-faint" aria-hidden="true">/</span>
        <strong className="truncate text-[14px] font-semibold">{name}</strong>
        {!project.single && project.kind && (
          <span className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md bg-accent-soft px-2 text-[11.5px] font-semibold text-accent">
            <IconCode size={12} stroke={2.4} aria-hidden="true" />
            {project.kind}
          </span>
        )}
        <span className="flex-1" />
        {!project.single && (
          <button
            className="btn border-transparent bg-transparent text-muted hover:text-fg"
            onClick={() => {
              useFilesNav.getState().setPath(project.root);
              useEditor.getState().leave();
            }}
            title="Ver esta carpeta como en el explorador (para subir fotos, descargar…)"
          >
            <IconFolder size={15} aria-hidden="true" />
            Ver como carpeta
          </button>
        )}
        <button
          className="btn border-transparent bg-transparent text-muted hover:text-fg"
          onClick={() => openTerminal(undefined, project.root)}
          title="Abre una terminal del servidor ya dentro de esta carpeta"
        >
          <IconTerminal2 size={15} aria-hidden="true" />
          Terminal
        </button>
        <button className="btn-primary" onClick={() => active && save(active)} disabled={!isDirty(doc) || doc?.saving} title="Ctrl+S">
          {doc?.saving ? <IconLoader2 size={15} className="animate-spin" aria-hidden="true" /> : <IconDeviceFloppy size={15} aria-hidden="true" />}
          Guardar
        </button>
      </div>

      <div className="flex min-h-0 flex-1">
        {!project.single && <FileTree onOpen={openFile} />}

        <div className="flex min-w-0 flex-1 flex-col">
          {tabs.length > 0 && (
            <div className="flex h-[38px] shrink-0 items-stretch overflow-x-auto border-b border-line bg-panel" role="tablist" aria-label="Archivos abiertos">
              {tabs.map((p) => (
                <EditorTab key={p} path={p} doc={docs[p]} on={p === active} onSelect={() => openFile(p)} onClose={() => close(p)} />
              ))}
            </div>
          )}

          {active && doc ? (
            <CodeArea key={active} path={active} doc={doc} root={project.root} />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-panel text-center text-muted">
              <IconCode size={30} aria-hidden="true" />
              <span className="font-medium text-fg">Elige un archivo a la izquierda</span>
              <span>Los cambios no se guardan solos: pulsa Guardar o Ctrl+S.</span>
            </div>
          )}
        </div>
      </div>

      {ask && <AskDialog />}
    </div>
  );
}

function EditorTab({ path, doc, on, onSelect, onClose }: { path: string; doc?: Doc; on: boolean; onSelect: () => void; onClose: () => void }) {
  const dirty = isDirty(doc);
  const name = baseName(path);
  return (
    <div
      className={`group flex shrink-0 items-center gap-1.5 border-r border-line pl-3 pr-1.5 text-[12.5px] ${
        on ? "bg-bg text-fg shadow-[inset_0_2px_0_var(--accent)]" : "text-muted hover:text-fg"
      }`}
      role="tab"
      aria-selected={on}
      title={path}
    >
      <button className="h-full whitespace-nowrap" onClick={onSelect} onAuxClick={(e) => e.button === 1 && onClose()}>
        {name}
      </button>
      <button
        className="flex size-5 items-center justify-center rounded-[5px] hover:bg-hover"
        onClick={onClose}
        aria-label={dirty ? `Cerrar ${name} (sin guardar)` : `Cerrar ${name}`}
      >
        {dirty ? (
          <>
            <span className="size-2 rounded-full bg-fg group-hover:hidden" aria-hidden="true" />
            <IconX size={12} stroke={2.4} className="hidden group-hover:block" aria-hidden="true" />
          </>
        ) : (
          <IconX size={12} stroke={2.4} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

/** Árbol del proyecto: carpetas plegables; un punto naranja en lo que está sin guardar. */
function FileTree({ onOpen }: { onOpen: (path: string) => void }) {
  const tree = useEditor((s) => s.tree);
  const truncated = useEditor((s) => s.truncated);
  const error = useEditor((s) => s.treeError);
  const expanded = useEditor((s) => s.expanded);
  const docs = useEditor((s) => s.docs);
  const active = useEditor((s) => s.active);
  const { toggleDir, loadTree } = useEditor.getState();

  const visible = useMemo(() => {
    if (!tree) return [];
    return tree.filter((n) => {
      const parts = n.path.split("/");
      for (let i = 1; i < parts.length; i++) if (!expanded[parts.slice(0, i).join("/")]) return false;
      return true;
    });
  }, [tree, expanded]);

  return (
    <nav className="flex w-[232px] shrink-0 flex-col overflow-auto border-r border-line bg-panel px-1.5 py-2" aria-label="Archivos del proyecto">
      {!tree && !error && (
        <div className="flex items-center gap-2 px-2 py-1.5 text-muted">
          <IconLoader2 size={14} className="animate-spin" aria-hidden="true" />
          Cargando…
        </div>
      )}
      {error && (
        <div className="flex flex-col gap-2 px-2 py-1.5 text-[12.5px] text-bad">
          {error}
          <button className="btn h-7 self-start" onClick={loadTree}>
            <IconRefresh size={14} aria-hidden="true" />
            Reintentar
          </button>
        </div>
      )}
      {tree && tree.length === 0 && <div className="px-2 py-1.5 text-muted">Esta carpeta está vacía.</div>}
      {visible.map((n) => (
        <TreeRow key={n.path} node={n} open={!!expanded[n.path]} on={n.path === active} dirty={isDirty(docs[n.path])} onClick={() => (n.dir ? toggleDir(n.path) : onOpen(n.path))} />
      ))}
      {truncated && <div className="px-2 py-1.5 text-[12px] text-muted">Hay más archivos de los que se muestran.</div>}
    </nav>
  );
}

function TreeRow({ node, open, on, dirty, onClick }: { node: TreeNode; open: boolean; on: boolean; dirty: boolean; onClick: () => void }) {
  const depth = node.path.split("/").length - 1;
  const name = baseName(node.path);
  const [tag, color] = extTag(node.path);
  return (
    <button
      className={`flex h-7 w-full shrink-0 items-center gap-1.5 rounded-[7px] pr-1.5 text-left text-[12.5px] whitespace-nowrap ${
        on ? "bg-accent-soft text-fg" : "text-muted hover:bg-hover hover:text-fg"
      }`}
      style={{ paddingLeft: 8 + depth * 14 }}
      onClick={onClick}
      aria-expanded={node.dir ? open : undefined}
      title={node.path}
    >
      {node.dir ? (
        <>
          <IconChevronRight size={12} stroke={2.4} className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
          <IconFolderFilled size={15} className="shrink-0 text-accent/80" aria-hidden="true" />
        </>
      ) : (
        <span className="w-[30px] shrink-0 text-center font-mono text-[9px] font-bold" style={{ color }} aria-hidden="true">
          {tag}
        </span>
      )}
      <span className="min-w-0 truncate">{name}</span>
      {dirty && <span className="ml-auto size-[7px] shrink-0 rounded-full bg-warn" aria-label="Sin guardar" />}
    </button>
  );
}

/** Editor de texto con números de línea. Tab inserta dos espacios. */
function CodeArea({ path, doc, root }: { path: string; doc: Doc; root: string }) {
  const edit = useEditor((s) => s.edit);
  const ta = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ line: 1, col: 1 });
  const lines = useMemo(() => {
    let n = 1;
    for (let i = 0; i < doc.draft.length; i++) if (doc.draft.charCodeAt(i) === 10) n++;
    return n;
  }, [doc.draft]);
  const numbers = useMemo(() => Array.from({ length: lines }, (_, i) => i + 1).join("\n"), [lines]);
  const dirty = isDirty(doc);

  useEffect(() => {
    if (!doc.loading && !doc.locked) ta.current?.focus();
  }, [doc.loading, doc.locked]);

  const where = () => {
    const el = ta.current;
    if (!el) return;
    const before = el.value.slice(0, el.selectionStart);
    const line = before.split("\n").length;
    setPos({ line, col: el.selectionStart - before.lastIndexOf("\n") });
  };

  if (doc.loading) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 bg-bg text-muted">
        <IconLoader2 size={18} className="animate-spin" aria-hidden="true" />
        Abriendo {baseName(path)}…
      </div>
    );
  }

  if (doc.locked) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-bg px-8 text-center text-muted">
        <IconLock size={26} aria-hidden="true" />
        <span className="font-medium text-fg">{baseName(path)}</span>
        <span>{doc.locked}</span>
        <button className="btn mt-1" onClick={() => useEditor.getState().reload(path)}>
          <IconRefresh size={14} aria-hidden="true" />
          Volver a intentarlo
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="relative flex min-h-0 flex-1 bg-bg font-mono text-[12.5px] leading-5">
        <div className="shrink-0 overflow-hidden select-none" aria-hidden="true">
          <div ref={gutter} className="whitespace-pre py-3 pl-4 pr-3 text-right text-faint/70">
            {numbers}
          </div>
        </div>
        <textarea
          ref={ta}
          className="min-w-0 flex-1 resize-none bg-transparent py-3 pl-1 pr-4 font-mono text-[12.5px] leading-5 text-fg outline-none [tab-size:2]"
          value={doc.draft}
          onChange={(e) => edit(path, e.target.value)}
          onScroll={(e) => {
            if (gutter.current) gutter.current.style.transform = `translateY(${-e.currentTarget.scrollTop}px)`;
          }}
          onSelect={where}
          onKeyDown={(e) => {
            if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
              e.preventDefault();
              // insertText conserva el deshacer (Ctrl+Z).
              if (!document.execCommand("insertText", false, "  ")) {
                const el = e.currentTarget;
                el.setRangeText("  ", el.selectionStart, el.selectionEnd, "end");
                edit(path, el.value);
              }
            }
          }}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          aria-label={`Contenido de ${fullPath(root, path)}`}
        />
      </div>
      <div className="flex h-[26px] shrink-0 items-center gap-3.5 border-t border-line bg-panel px-3 text-[11.5px] text-muted">
        <span>
          Línea {pos.line}, columna {pos.col}
        </span>
        <span>{lines === 1 ? "1 línea" : `${lines.toLocaleString("es-ES")} líneas`}</span>
        <span>{langOf(path)}</span>
        <span className={`ml-auto ${dirty ? "font-medium text-warn" : ""}`}>{doc.saving ? "Guardando…" : dirty ? "● Sin guardar" : "Guardado"}</span>
      </div>
    </>
  );
}

/** «¿Guardar los cambios?» al cerrar o salir, y el aviso de «cambiado en el servidor». */
function AskDialog() {
  const ask = useEditor((s) => s.ask)!;
  const docs = useEditor((s) => s.docs);
  const answer = useEditor((s) => s.answer);
  const push = useHub((s) => s.pushOverlay);
  const pop = useHub((s) => s.popOverlay);
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    push();
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        answer("cancel");
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      pop();
    };
  }, [push, pop, answer]);

  const unsaved = Object.keys(docs).filter((p) => isDirty(docs[p]));
  let title: string;
  let message: string;
  let discard = "No guardar";
  let saveLabel = "Guardar";
  if (ask.kind === "conflict") {
    title = `«${baseName(ask.path)}» ha cambiado en el servidor`;
    message = "Alguien (u otro programa) lo modificó desde que lo abriste. Si guardas, tu versión sustituye a la del servidor.";
    discard = "Cargar la del servidor";
    saveLabel = "Guardar la mía";
  } else if (ask.kind === "close") {
    title = `¿Guardar los cambios en «${baseName(ask.path)}»?`;
    message = "Si no los guardas, se pierden. El archivo del servidor no cambia hasta que pulses Guardar.";
  } else {
    title = unsaved.length === 1 ? `¿Guardar los cambios en «${baseName(unsaved[0])}» antes de salir?` : `¿Guardar los cambios en ${unsaved.length} archivos antes de salir?`;
    message = "Si no los guardas, se pierden. Los archivos del servidor no cambian hasta que pulses Guardar.";
  }

  return (
    <div className="fixed inset-0 z-[70] flex animate-fade-in items-center justify-center bg-black/55 p-6 backdrop-blur-[2px]" onMouseDown={() => answer("cancel")}>
      <div
        className="w-full max-w-[420px] animate-pop-in rounded-2xl bg-elevated p-5 shadow-pop"
        onMouseDown={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ask-title"
        aria-describedby="ask-msg"
      >
        <h2 id="ask-title" className="font-display text-[15px] font-semibold leading-snug">
          {title}
        </h2>
        <p id="ask-msg" className="mt-1.5 text-[13px] leading-relaxed text-muted">
          {message}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn" onClick={() => answer("cancel")}>
            Cancelar
          </button>
          <button className={ask.kind === "conflict" ? "btn" : "btn text-bad"} onClick={() => answer("discard")}>
            {discard}
          </button>
          <button ref={okRef} className="btn-primary" onClick={() => answer("save")}>
            {saveLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
