import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  IconArrowBackUp,
  IconChevronLeft,
  IconChevronRight,
  IconCode,
  IconDownload,
  IconEye,
  IconFile,
  IconFileText,
  IconFileZip,
  IconFolderFilled,
  IconFolderPlus,
  IconHome,
  IconLoader2,
  IconMusic,
  IconPencil,
  IconPhoto,
  IconPlayerPlayFilled,
  IconServerOff,
  IconTrash,
  IconUpload,
  IconX,
} from "@tabler/icons-react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { api, errorText, type FileEntry, type TrashItem } from "../lib/api";
import { useHub } from "../lib/store";
import { ago } from "../lib/format";
import {
  baseName,
  canThumb,
  droppedFiles,
  fileUrl,
  folderLabel,
  formatSize,
  hasFiles,
  isEditable,
  join,
  kindOf,
  parentOf,
  useFilesNav,
  useSend,
  type FileKind,
} from "../lib/files";
import { askConfirm } from "../components/Confirm";
import { EmptyState } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { TopBarActions } from "../components/TopBar";
import { ProjectEditor } from "../components/ProjectEditor";
import { useEditor } from "../lib/editor";

const KIND_ICON: Record<FileKind, typeof IconFile> = {
  image: IconPhoto,
  video: IconPlayerPlayFilled,
  audio: IconMusic,
  pdf: IconFileText,
  text: IconFileText,
  archive: IconFileZip,
  other: IconFile,
};

/** Descarga y avisa con un botón para abrir la carpeta Descargas. */
async function download(paths: string[]) {
  const st = useHub.getState();
  st.toast(paths.length === 1 ? `Descargando «${baseName(paths[0])}»…` : `Descargando ${paths.length} archivos…`, "info", { duration: 2500 });
  try {
    const saved = await api.filesDownload(paths);
    st.toast(saved.length === 1 ? `«${baseName(paths[0])}» está en Descargas` : `${saved.length} archivos en Descargas`, "info", {
      actions: [{ label: "Mostrar", run: () => revealItemInDir(saved[0]).catch(() => {}) }],
    });
  } catch (e) {
    st.toast(errorText(e), "error");
  }
}

export function Files() {
  const path = useFilesNav((s) => s.path);
  const fresh = useFilesNav((s) => s.fresh);
  const version = useFilesNav((s) => s.version);
  const setPath = useFilesNav((s) => s.setPath);
  const bump = useFilesNav((s) => s.bump);
  const toast = useHub((s) => s.toast);
  const setView = useHub((s) => s.setView);
  const send = useSend();
  const editing = useEditor((s) => s.project !== null);

  const [entries, setEntries] = useState<FileEntry[] | null>(null);
  const [places, setPlaces] = useState<string[]>([]);
  const [trashCount, setTrashCount] = useState(0);
  const [error, setError] = useState("");
  const [noServer, setNoServer] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [naming, setNaming] = useState<{ mode: "folder" } | { mode: "rename"; name: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const inTrash = path === null;
  const dir = path ?? "";

  const load = useCallback(async () => {
    if (path === null) return;
    setLoading(true);
    try {
      const l = await api.filesList(path);
      setEntries(l.entries);
      setTrashCount(l.trash);
      setError("");
      if (path === "") setPlaces(l.entries.filter((e) => e.dir).map((e) => e.name));
    } catch (e) {
      const msg = errorText(e);
      setNoServer(/Configura el acceso SSH/.test(msg));
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    load();
  }, [load, version]);

  // Las carpetas de primer nivel se usan como accesos directos.
  useEffect(() => {
    if (path === "") return;
    api.filesList("").then((l) => {
      setPlaces(l.entries.filter((e) => e.dir).map((e) => e.name));
      setTrashCount(l.trash);
    }).catch(() => {});
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setSel([]);
    setPreview(null);
  }, [path]);

  const files = useMemo(() => (entries ?? []).filter((e) => !e.dir), [entries]);
  const selEntries = (entries ?? []).filter((e) => sel.includes(e.name));
  const selFiles = selEntries.filter((e) => !e.dir);

  const toggle = (name: string) => setSel((s) => (s.includes(name) ? s.filter((x) => x !== name) : [...s, name]));

  const trash = async (names: string[]) => {
    try {
      const ids = await api.filesTrash(names.map((n) => join(dir, n)));
      setSel([]);
      setPreview(null);
      bump();
      toast(names.length === 1 ? `«${names[0]}» está en la papelera` : `${names.length} elementos en la papelera`, "info", {
        actions: [
          {
            label: "Deshacer",
            run: async () => {
              try {
                for (const id of ids) await api.filesRestore(id);
              } catch (e) {
                toast(errorText(e), "error");
              }
              bump();
            },
          },
        ],
      });
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("input, textarea")) return;
    if (e.key === "Escape") setSel([]);
    if (e.key === "Delete" && sel.length) trash(sel);
  };

  const onDrop = (e: DragEvent) => {
    if (!hasFiles(e) || inTrash) return;
    e.preventDefault();
    setDragging(false);
    const list = droppedFiles(e);
    if (list.length) send.send(list, dir);
  };

  if (editing) return <ProjectEditor />;

  const openEntry = (e: FileEntry) => {
    const p = join(dir, e.name);
    if (e.dir && e.project) useEditor.getState().openProject({ root: p, kind: e.project.kind });
    else if (e.dir) setPath(p);
    else if (isEditable(e.name, e.size)) useEditor.getState().openProject({ root: p, kind: "", single: true });
    else setPreview(e.name);
  };

  if (noServer) {
    return (
      <EmptyState
        icon={<IconServerOff size={26} />}
        title="Conecta tu servidor"
        actions={
          <button className="btn-primary" onClick={() => setView("settings")}>
            Ir a Ajustes
          </button>
        }
      >
        Para ver tus archivos, el hub necesita entrar en tu servidor. Se configura una vez en Ajustes › Servidor.
      </EmptyState>
    );
  }

  const crumbs = dir ? dir.split("/") : [];
  const sending = send.phase === "copying";
  const pct = send.total ? Math.round((send.sent / send.total) * 100) : 0;

  return (
    <div
      className="relative min-h-full outline-none"
      tabIndex={-1}
      onKeyDown={onKey}
      onDragOver={(e) => {
        if (!hasFiles(e) || inTrash) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      {!inTrash && (
        <TopBarActions>
          <button className="btn" onClick={() => setNaming({ mode: "folder" })}>
            <IconFolderPlus size={15} aria-hidden="true" />
            Nueva carpeta
          </button>
          <button className="btn-primary" onClick={() => input.current?.click()} disabled={sending}>
            <IconUpload size={15} aria-hidden="true" />
            Subir
          </button>
        </TopBarActions>
      )}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (list.length) send.send(list, dir);
        }}
      />

      <div className="mx-auto flex max-w-[1040px] flex-col gap-4 px-8 pb-28 pt-5">
        <nav className="flex flex-wrap gap-2" aria-label="Lugares">
          <Place on={path === ""} onClick={() => setPath("")}>
            <IconHome size={14} aria-hidden="true" />
            Tus carpetas
          </Place>
          {places.slice(0, 8).map((p) => (
            <Place key={p} on={dir === p || dir.startsWith(`${p}/`)} onClick={() => setPath(p)}>
              {p}
            </Place>
          ))}
          <Place on={inTrash} onClick={() => setPath(null)} muted>
            <IconTrash size={14} aria-hidden="true" />
            Papelera{trashCount ? ` · ${trashCount}` : ""}
          </Place>
        </nav>

        {inTrash ? (
          <TrashView onChange={bump} />
        ) : (
          <>
            <div className="flex min-h-8 items-center gap-2">
              <nav className="flex min-w-0 flex-wrap items-center gap-1 text-[15px]" aria-label="Ruta">
                {crumbs.length === 0 ? (
                  <span className="px-1 font-semibold">Tus carpetas</span>
                ) : (
                  <>
                    <button className="rounded-md px-1 text-muted hover:bg-hover hover:text-fg" onClick={() => setPath("")}>
                      Tus carpetas
                    </button>
                    {crumbs.map((c, i) => {
                      const last = i === crumbs.length - 1;
                      return (
                        <span key={i} className="flex items-center gap-1">
                          <span className="text-faint" aria-hidden="true">›</span>
                          {last ? (
                            <span className="px-1 font-semibold">{c}</span>
                          ) : (
                            <button className="rounded-md px-1 text-muted hover:bg-hover hover:text-fg" onClick={() => setPath(crumbs.slice(0, i + 1).join("/"))}>
                              {c}
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </>
                )}
              </nav>
              {loading && <IconLoader2 size={15} className="animate-spin text-muted" aria-label="Cargando" />}
              {entries && <span className="ml-auto shrink-0 text-[12px] text-muted">{entries.length === 1 ? "1 elemento" : `${entries.length} elementos`}</span>}
            </div>

            {sending && (
              <div className="flex items-center gap-3 rounded-xl bg-hover px-3.5 py-2.5" role="status">
                <IconUpload size={16} className="shrink-0 text-accent" aria-hidden="true" />
                <span className="min-w-0 truncate">
                  Subiendo {send.doneCount + 1} de {send.files.length} a {folderLabel(send.dir)} · {send.current}
                </span>
                <div className="h-1.5 w-40 shrink-0 overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
                </div>
                <span className="w-9 shrink-0 text-right text-[12px] text-muted">{pct} %</span>
                <button className="btn h-7 px-2 text-[12px]" onClick={send.cancel}>
                  Cancelar
                </button>
              </div>
            )}

            {error && !entries && (
              <p className="alert-bad" role="alert">
                {error}
              </p>
            )}
            {error && entries && path !== "" && (
              <p className="alert-bad flex items-center gap-2" role="alert">
                {error}
                <button className="btn ml-auto h-7" onClick={() => setPath(parentOf(dir))}>
                  Volver
                </button>
              </p>
            )}

            {entries && entries.length === 0 && !error && (
              <div className="flex flex-col items-center gap-2 rounded-2xl border-[1.5px] border-dashed border-line-strong py-16 text-center text-muted">
                <IconUpload size={26} aria-hidden="true" />
                <span className="font-medium text-fg">Esta carpeta está vacía</span>
                <span>Arrastra aquí fotos, vídeos o documentos para subirlos</span>
              </div>
            )}

            {entries && entries.length > 0 && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3.5">
                {entries.map((e) => (
                  <FileTile
                    key={e.name}
                    entry={e}
                    path={join(dir, e.name)}
                    selected={sel.includes(e.name)}
                    isNew={fresh.includes(join(dir, e.name))}
                    onOpen={() => openEntry(e)}
                    onToggle={() => toggle(e.name)}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {dragging && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 top-14 z-30 flex animate-fade-in items-center justify-center bg-accent/10 p-6">
          <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-accent bg-elevated px-10 py-8 text-center shadow-pop">
            <IconUpload size={28} className="text-accent" aria-hidden="true" />
            <span className="text-[15px] font-semibold">Suelta para subir a {folderLabel(dir)}</span>
          </div>
        </div>
      )}

      {sel.length > 0 && !preview && (
        <div
          className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 animate-slide-up items-center gap-1 whitespace-nowrap rounded-[14px] bg-elevated py-1.5 pl-4 pr-1.5 shadow-pop"
          role="toolbar"
          aria-label="Lo seleccionado"
        >
          <span className="mr-2 font-semibold">{sel.length === 1 ? "1 seleccionado" : `${sel.length} seleccionados`}</span>
          {sel.length === 1 && selFiles.length === 1 && (
            <button className="btn border-transparent" onClick={() => openEntry(selFiles[0])}>
              {isEditable(selFiles[0].name, selFiles[0].size) ? <IconPencil size={15} aria-hidden="true" /> : <IconEye size={15} aria-hidden="true" />}
              {isEditable(selFiles[0].name, selFiles[0].size) ? "Editar" : "Ver"}
            </button>
          )}
          {sel.length === 1 && selEntries[0]?.project && (
            <button className="btn border-transparent" onClick={() => setPath(join(dir, sel[0]))}>
              <IconFolderFilled size={15} aria-hidden="true" />
              Abrir como carpeta
            </button>
          )}
          {selFiles.length > 0 && (
            <button className="btn border-transparent" onClick={() => download(selFiles.map((e) => join(dir, e.name)))}>
              <IconDownload size={15} aria-hidden="true" />
              Descargar
            </button>
          )}
          {sel.length === 1 && (
            <button className="btn border-transparent" onClick={() => setNaming({ mode: "rename", name: sel[0] })}>
              <IconPencil size={15} aria-hidden="true" />
              Cambiar nombre
            </button>
          )}
          <button className="btn border-transparent text-bad" onClick={() => trash(sel)}>
            <IconTrash size={15} aria-hidden="true" />
            A la papelera
          </button>
          <button className="icon-btn" onClick={() => setSel([])} aria-label="Quitar la selección">
            <IconX size={15} />
          </button>
        </div>
      )}

      {preview && (
        <Preview
          files={files}
          dir={dir}
          name={preview}
          onMove={(n) => {
            setPreview(n);
            setSel([n]);
          }}
          onClose={() => setPreview(null)}
          onTrash={(n) => trash([n])}
        />
      )}

      {naming && (
        <NameDialog
          title={naming.mode === "folder" ? "Nueva carpeta" : "Cambiar nombre"}
          initial={naming.mode === "rename" ? naming.name : ""}
          action={naming.mode === "folder" ? "Crear" : "Guardar"}
          onClose={() => setNaming(null)}
          onSubmit={async (name) => {
            if (naming.mode === "folder") await api.filesMkdir(dir, name);
            else await api.filesRename(join(dir, naming.name), name);
            setSel([]);
            bump();
          }}
        />
      )}
    </div>
  );
}

function Place({ on, muted, onClick, children }: { on: boolean; muted?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      className={`inline-flex h-[34px] items-center gap-1.5 rounded-full px-3 font-medium transition-colors ${
        on ? "bg-accent-soft text-accent" : `bg-hover hover:bg-line ${muted ? "text-muted" : ""}`
      }`}
      onClick={onClick}
      aria-current={on ? "page" : undefined}
    >
      {children}
    </button>
  );
}

/** Miniatura de una imagen del servidor (se pide al verse en pantalla). */
function Thumb({ path, mtime, name }: { path: string; mtime: number; name: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let alive = true;
    const io = new IntersectionObserver((list) => {
      if (!list.some((x) => x.isIntersecting)) return;
      io.disconnect();
      fileUrl(path, mtime).then((u) => alive && setUrl(u));
    });
    io.observe(el);
    return () => {
      alive = false;
      io.disconnect();
    };
  }, [path, mtime]);
  const Icon = KIND_ICON[kindOf(name)];
  return (
    <div ref={ref} className="flex size-full items-center justify-center">
      {url ? <img src={url} alt="" className="size-full animate-fade-in object-cover" draggable={false} /> : <Icon size={30} className="text-faint" aria-hidden="true" />}
    </div>
  );
}

function FileTile({
  entry,
  path,
  selected,
  isNew,
  onOpen,
  onToggle,
}: {
  entry: FileEntry;
  path: string;
  selected: boolean;
  isNew: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const kind = kindOf(entry.name);
  const Icon = KIND_ICON[kind];
  return (
    <div
      className={`group relative flex min-w-0 flex-col gap-1.5 rounded-[14px] p-2 transition-colors ${
        selected ? "bg-accent-soft ring-2 ring-accent" : "hover:bg-hover"
      }`}
    >
      <button
        className="flex flex-col gap-1.5 text-left"
        onClick={entry.dir ? onOpen : onToggle}
        onDoubleClick={entry.dir ? undefined : onOpen}
        aria-pressed={entry.dir ? undefined : selected}
        title={entry.project ? `Abrir el proyecto ${entry.name}` : entry.dir ? `Abrir ${entry.name}` : `${entry.name} · doble clic para abrirlo`}
      >
        <span
          className={`relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-[10px] ${
            entry.project ? "bg-panel ring-1 ring-line ring-inset" : entry.dir ? "bg-hover group-hover:bg-line/60" : "bg-hover"
          }`}
        >
          {entry.project ? (
            <>
              <span className="absolute inset-0 overflow-hidden whitespace-pre px-3 pb-9 pt-3 font-mono text-[9.5px] leading-[1.45] text-muted" aria-hidden="true">
                {entry.project.snippet || "…"}
              </span>
              <span className="absolute bottom-2 left-2 flex h-[22px] max-w-[calc(100%-16px)] items-center gap-1 rounded-md bg-black/75 px-1.5 text-[11px] font-semibold text-white">
                <IconCode size={12} stroke={2.4} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{entry.project.kind}</span>
              </span>
            </>
          ) : entry.dir ? (
            <IconFolderFilled size={46} className="text-accent/80" aria-hidden="true" />
          ) : canThumb(entry.name) ? (
            <Thumb path={path} mtime={entry.mtime} name={entry.name} />
          ) : (
            <Icon size={30} className={kind === "video" ? "text-fg/70" : "text-faint"} aria-hidden="true" />
          )}
        </span>
        <span className="truncate font-medium">{entry.name}</span>
        <span className="text-[12px] text-muted">{entry.project ? `Proyecto · ${ago(entry.mtime)}` : entry.dir ? ago(entry.mtime).replace(/^hace/, "Cambiada hace") : `${formatSize(entry.size)} · ${ago(entry.mtime)}`}</span>
      </button>
      <button
        className={`absolute left-3.5 top-3.5 flex size-5 items-center justify-center rounded-full border-[1.5px] transition-opacity ${
          selected ? "border-accent bg-accent text-white opacity-100" : "border-white/80 bg-black/30 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        }`}
        onClick={onToggle}
        aria-label={selected ? `Quitar ${entry.name} de la selección` : `Seleccionar ${entry.name}`}
        aria-pressed={selected}
      >
        {selected && (
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        )}
      </button>
      {isNew && <span className="absolute right-3.5 top-3.5 rounded-[5px] bg-accent px-1.5 py-px text-[10.5px] font-bold text-white">Nuevo</span>}
    </div>
  );
}

/** Vista grande de un archivo, con flechas para pasar al anterior o al siguiente de la carpeta. */
function Preview({
  files,
  dir,
  name,
  onMove,
  onClose,
  onTrash,
}: {
  files: FileEntry[];
  dir: string;
  name: string;
  onMove: (name: string) => void;
  onClose: () => void;
  onTrash: (name: string) => void;
}) {
  const i = files.findIndex((f) => f.name === name);
  const f = files[i];
  const kind = f ? kindOf(f.name) : "other";
  const viewable = f && (canThumb(f.name) || kind === "video") && f.size <= 30 * 1024 * 1024;
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const pushOverlay = useHub((s) => s.pushOverlay);
  const popOverlay = useHub((s) => s.popOverlay);

  useEffect(() => {
    pushOverlay();
    return () => popOverlay();
  }, [pushOverlay, popOverlay]);

  useEffect(() => {
    setUrl(undefined);
    if (!f || !viewable) return;
    let alive = true;
    fileUrl(join(dir, f.name), f.mtime).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [f, dir, viewable]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && i > 0) onMove(files[i - 1].name);
      if (e.key === "ArrowRight" && i < files.length - 1) onMove(files[i + 1].name);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [i, files, onMove, onClose]);

  if (!f) return null;
  const Icon = KIND_ICON[kind];
  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in flex-col bg-black/90 text-white" role="dialog" aria-modal="true" aria-label={f.name}>
      <div className="flex items-center gap-3 px-5 py-3.5">
        <span className="truncate font-semibold">{f.name}</span>
        <span className="shrink-0 text-white/65">
          {formatSize(f.size)} · {i + 1} de {files.length}
        </span>
        <button className="btn ml-auto border-white/15 bg-white/10 text-white hover:bg-white/20" onClick={() => download([join(dir, f.name)])}>
          <IconDownload size={15} aria-hidden="true" />
          Descargar
        </button>
        <button className="btn border-white/15 bg-white/10 text-white hover:bg-white/20" onClick={() => onTrash(f.name)}>
          <IconTrash size={15} aria-hidden="true" />
          A la papelera
        </button>
        <button className="icon-btn text-white/80 hover:bg-white/15 hover:text-white" onClick={onClose} aria-label="Cerrar">
          <IconX size={18} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center gap-4 px-5 pb-7">
        <NavBtn label="Anterior" disabled={i <= 0} onClick={() => onMove(files[i - 1].name)}>
          <IconChevronLeft size={20} />
        </NavBtn>
        <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center self-stretch">
          {viewable && url === undefined && <IconLoader2 size={28} className="animate-spin text-white/60" aria-label="Cargando" />}
          {viewable && url && kind === "video" && <video src={url} controls autoPlay className="max-h-full max-w-full rounded-lg" />}
          {viewable && url && kind !== "video" && <img src={url} alt={f.name} className="max-h-full max-w-full rounded-lg object-contain" />}
          {(!viewable || url === null) && (
            <div className="flex flex-col items-center gap-3 text-center text-white/75">
              <Icon size={54} aria-hidden="true" />
              <span>{kind === "video" ? "Este vídeo es grande para verlo aquí." : "Este archivo no se puede ver dentro del hub."}</span>
              <button className="btn-primary" onClick={() => download([join(dir, f.name)])}>
                <IconDownload size={15} aria-hidden="true" />
                Descargarlo
              </button>
            </div>
          )}
        </div>
        <NavBtn label="Siguiente" disabled={i >= files.length - 1} onClick={() => onMove(files[i + 1].name)}>
          <IconChevronRight size={20} />
        </NavBtn>
      </div>
    </div>
  );
}

function NavBtn({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/10 transition-colors hover:bg-white/20 disabled:opacity-30"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
    >
      {children}
    </button>
  );
}

function NameDialog({
  title,
  initial,
  action,
  onClose,
  onSubmit,
}: {
  title: string;
  initial: string;
  action: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    // Al renombrar, seleccionar el nombre sin la extensión.
    const dot = initial.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial]);
  const submit = async () => {
    const n = name.trim();
    if (!n || n === initial) return onClose();
    setBusy(true);
    try {
      await onSubmit(n);
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose} width={400}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor="file-name" className="text-[12px] text-muted">
          Nombre
        </label>
        <input id="file-name" ref={ref} className="field h-9" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} />
        {error && (
          <p className="alert-bad" role="alert">
            {error}
          </p>
        )}
        <div className="mt-1 flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>
            {busy && <IconLoader2 size={14} className="animate-spin" aria-hidden="true" />}
            {action}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function TrashView({ onChange }: { onChange: () => void }) {
  const toast = useHub((s) => s.toast);
  const version = useFilesNav((s) => s.version);
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api.filesTrashList().then(setItems, (e) => setError(errorText(e)));
  }, [version]);

  const act = async (id: string, fn: () => Promise<void>, done: string) => {
    setBusy(id);
    try {
      await fn();
      toast(done);
      onChange();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="flex min-h-8 items-center gap-2">
        <h1 className="m-0 px-1 text-[15px] font-semibold">Papelera</h1>
        <span className="text-[12px] text-muted">Lo que borras se queda aquí hasta que la vacíes.</span>
        {items && items.length > 0 && (
          <button
            className="btn ml-auto text-bad"
            disabled={busy !== null}
            onClick={async () => {
              const ok = await askConfirm({
                title: "¿Vaciar la papelera?",
                message: `Se borrarán del todo ${items.length === 1 ? "1 elemento" : `${items.length} elementos`} del servidor. No se puede deshacer.`,
                confirmLabel: "Vaciar papelera",
                danger: true,
              });
              if (ok) act("all", api.filesEmptyTrash, "Papelera vacía");
            }}
          >
            <IconTrash size={15} aria-hidden="true" />
            Vaciar papelera
          </button>
        )}
      </div>
      {error && (
        <p className="alert-bad" role="alert">
          {error}
        </p>
      )}
      {items && items.length === 0 && (
        <div className="rounded-2xl border-[1.5px] border-dashed border-line-strong py-16 text-center text-muted">La papelera está vacía.</div>
      )}
      {items && items.length > 0 && (
        <div className="list">
          {items.map((t) => {
            const Icon = t.dir ? IconFolderFilled : KIND_ICON[kindOf(t.name)];
            return (
              <div key={t.id} className="list-row">
                <Icon size={20} className={t.dir ? "shrink-0 text-accent/80" : "shrink-0 text-muted"} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{t.name}</div>
                  <div className="truncate text-[12px] text-muted">
                    Estaba en {folderLabel(parentOf(t.origin))} · borrado {ago(t.deleted)}
                    {!t.dir && ` · ${formatSize(t.size)}`}
                  </div>
                </div>
                <button className="btn" disabled={busy !== null} onClick={() => act(t.id, () => api.filesRestore(t.id), `«${t.name}» ha vuelto a su sitio`)}>
                  {busy === t.id ? <IconLoader2 size={14} className="animate-spin" aria-hidden="true" /> : <IconArrowBackUp size={15} aria-hidden="true" />}
                  Restaurar
                </button>
                <button
                  className="btn text-bad"
                  disabled={busy !== null}
                  onClick={async () => {
                    const ok = await askConfirm({
                      title: `¿Borrar «${t.name}» del todo?`,
                      message: "Se borrará del servidor y no se podrá recuperar.",
                      confirmLabel: "Borrar del todo",
                      danger: true,
                    });
                    if (ok) act(t.id, () => api.filesDelete([t.id]), `«${t.name}» borrado del todo`);
                  }}
                >
                  Borrar del todo
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
