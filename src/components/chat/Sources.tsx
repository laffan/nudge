// The sources attached to a document: chips under the conversation's head
// (a press opens the source — in the viewer, or in Zotero Helper when
// Settings → Zotero says so for works from Zotero; × detaches), the attach
// menu (a PDF from Files, a folder, or works from Zotero), and the drop zone
// the goal screen uses. A folder's chip opens a list of the files the guide
// has open, each of which can be put away (lib/folders.ts).
import { useRef, useState } from "react";
import { pickFolder, unloadFolderFile } from "../../lib/folders";
import { addPdfFiles, removeSource } from "../../lib/sources";
import { useApp } from "../../lib/store";
import type { Source } from "../../lib/types";
import { canOpenSource, openSource, opensInZoteroHelper } from "../../lib/zoteroHelper";
import { BookIcon, CloseIcon, FolderIcon, PaperclipIcon, PdfIcon, Spinner } from "../Icons";

/** A folder's chip: its name and how many of its files the guide has
 *  open; pressed, the list of those, each with a way to put it away. */
function FolderChip({ source, n }: { source: Source; n: number }) {
  const [open, setOpen] = useState(false);
  const folder = source.folder!;
  const loaded = folder.loaded;
  const where = folder.path || "held in this browser session";
  return (
    <span className="source-chip folder-chip" title={`${source.title}\n${folder.files} files · ${where}`}>
      <button className="source-open" onClick={() => setOpen((o) => !o)} title="The files the guide has open">
        <span className="source-n">{n}</span>
        <FolderIcon size={13} />
        <span className="source-title">{source.title}</span>
        <span className="source-notes" title={`${loaded.length} of ${folder.files} files open`}>
          {loaded.length}/{folder.files}
        </span>
      </button>
      <button className="source-x" title="Detach" onClick={() => void removeSource(source.id)}>
        <CloseIcon size={11} />
      </button>
      {open && (
        <>
          <div className="menu-scrim" onClick={() => setOpen(false)} />
          <div className="menu folder-menu">
            <div className="menu-head">
              {loaded.length ? `Open in the conversation (${loaded.length})` : "No files open. Ask the guide about the folder's files and it opens the ones you mean."}
            </div>
            {loaded.map((p) => (
              <div key={p} className="folder-file">
                <span title={p}>{p}</span>
                <button className="icon-btn" title="Put away" onClick={() => unloadFolderFile(source.id, p)}>
                  <CloseIcon size={11} />
                </button>
              </div>
            ))}
            {loaded.length > 1 && (
              <button className="folder-clear" onClick={() => unloadFolderFile(source.id)}>
                Put all away
              </button>
            )}
          </div>
        </>
      )}
    </span>
  );
}

export function SourceChip({ source, n }: { source: Source; n: number }) {
  if (source.kind === "folder" && source.folder) return <FolderChip source={source} n={n} />;
  return <FileChip source={source} n={n} />;
}

function FileChip({ source, n }: { source: Source; n: number }) {
  const settings = useApp((s) => s.settings);
  const viewing = useApp((s) => s.viewer?.sourceId === source.id);
  const inHelper = opensInZoteroHelper(source, settings);
  const canOpen = canOpenSource(source, settings);
  const notes = source.annotations?.length ?? 0;
  const detail = [
    source.authors,
    source.year,
    source.pageCount ? `${source.pageCount} pages` : "",
    notes ? `${notes} Zotero annotation${notes === 1 ? "" : "s"}` : "",
    source.status === "error" ? source.error : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span className={`source-chip ${source.status}${viewing ? " viewing" : ""}`} title={`${source.title}\n${detail}`}>
      <button
        className="source-open"
        disabled={!canOpen}
        onClick={() => openSource(source, inHelper ? undefined : 1)}
        title={inHelper ? "Open in Zotero Helper" : source.hasFile ? "Open beside the conversation" : "No PDF to show"}
      >
        <span className="source-n">{n}</span>
        {source.status === "reading" ? <Spinner size={11} /> : source.kind === "zotero" ? <BookIcon size={13} /> : <PdfIcon size={13} />}
        <span className="source-title">{source.title}</span>
        {notes > 0 && <span className="source-notes">{notes}</span>}
      </button>
      <button className="source-x" title="Detach" onClick={() => void removeSource(source.id)}>
        <CloseIcon size={11} />
      </button>
    </span>
  );
}

/** A hidden file input, opened from a button: the Files picker on iPad. */
export function usePdfPicker(): [JSX.Element, () => void] {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref}
      type="file"
      accept="application/pdf,.pdf"
      multiple
      hidden
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (files.length) void addPdfFiles(files);
      }}
    />
  );
  return [input, () => ref.current?.click()];
}

export function AttachMenu() {
  const [open, setOpen] = useState(false);
  const [input, pick] = usePdfPicker();
  const zoteroReady = useApp((s) => Boolean(s.settings?.zoteroApiKey && s.settings?.zoteroLibraryId));
  const setPicker = useApp((s) => s.setZoteroPicker);
  const openSettings = useApp((s) => s.openSettings);
  return (
    <div className="attach-menu">
      {input}
      <button className="icon-btn" title="Attach a source" onClick={() => setOpen((o) => !o)}>
        <PaperclipIcon />
      </button>
      {open && (
        <>
          <div className="menu-scrim" onClick={() => setOpen(false)} />
          <div className="menu">
            <button
              onClick={() => {
                setOpen(false);
                pick();
              }}
            >
              <PdfIcon size={15} /> PDF from Files…
            </button>
            <button
              onClick={() => {
                setOpen(false);
                void pickFolder();
              }}
            >
              <FolderIcon size={15} /> Folder…
            </button>
            <button
              onClick={() => {
                setOpen(false);
                if (zoteroReady) setPicker(true);
                else openSettings("zotero");
              }}
            >
              <BookIcon size={15} /> From Zotero…{!zoteroReady && <span className="menu-note">set up first</span>}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function DropZone() {
  const [over, setOver] = useState(false);
  const [input, pick] = usePdfPicker();
  const zoteroReady = useApp((s) => Boolean(s.settings?.zoteroApiKey && s.settings?.zoteroLibraryId));
  const setPicker = useApp((s) => s.setZoteroPicker);
  const openSettings = useApp((s) => s.openSettings);
  return (
    <div
      className={`drop-zone${over ? " over" : ""}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) void addPdfFiles(files);
      }}
    >
      {input}
      <PdfIcon size={22} />
      <div>
        Drop PDFs here, <button className="link" onClick={pick}>choose from Files</button>,{" "}
        <button className="link" onClick={() => void pickFolder()}>
          attach a folder
        </button>
        , or{" "}
        <button className="link" onClick={() => (zoteroReady ? setPicker(true) : openSettings("zotero"))}>
          add from Zotero
        </button>
        .
      </div>
    </div>
  );
}
