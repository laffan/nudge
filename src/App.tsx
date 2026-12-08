// The window: the document list on the left; then, for the open document,
// the source viewer (when a source is open), the conversation, and the
// document itself — each edge draggable. The list and the conversation
// each fold to a narrow rail. The app's own shortcuts are
// handled here; the document's live in its editor.
import { useEffect } from "react";
import { ChatPanel } from "./components/chat/ChatPanel";
import { CompareDialog } from "./components/compare/CompareDialog";
import { DocumentPane, activeEditor } from "./components/DocumentPane";
import { PdfViewer } from "./components/PdfViewer";
import { Resizer } from "./components/Resizer";
import { SettingsDialog } from "./components/settings/SettingsDialog";
import { Sidebar } from "./components/Sidebar";
import { ZoteroPicker } from "./components/ZoteroPicker";
import { ChatIcon, GearIcon, PlusIcon, SidebarIcon, Spinner } from "./components/Icons";
import { SHORTCUTS, bindingOf } from "./editor/shortcuts";
import { matchesDomEvent } from "./editor/shortcuts-core.js";
import { createDocument, lastDocId, openDocument, refreshDocList } from "./lib/documents";
import { loadSettings } from "./lib/settings";
import { useApp, usePrefs } from "./lib/store";
import { opensInZoteroHelper } from "./lib/zoteroHelper";

function runAppShortcut(id: string): void {
  const app = useApp.getState();
  const prefs = usePrefs.getState();
  switch (id) {
    case "newDoc":
      void createDocument();
      break;
    case "toggleSidebar":
      prefs.set("sidebarOpen", !prefs.sidebarOpen);
      break;
    case "toggleViewer": {
      // The column: a work from Zotero that opens in Zotero Helper isn't
      // brought into it.
      if (app.viewer) app.closeViewer();
      else {
        const first = app.current?.sources.find((s) => s.hasFile && !opensInZoteroHelper(s, app.settings));
        if (first) app.openViewer(first.id, 1);
      }
      break;
    }
    case "toggleChat":
      prefs.set("chatOpen", !prefs.chatOpen);
      break;
    case "focusChat":
      if (!prefs.chatOpen) prefs.set("chatOpen", true);
      setTimeout(() => document.getElementById("chat-composer")?.focus());
      break;
    case "focusDocument":
      activeEditor?.view.focus();
      break;
    case "attachZotero":
      if (app.current) app.setZoteroPicker(true);
      break;
    case "settings":
      app.openSettings("ai");
      break;
  }
}

/** Shortcuts whose second firing undoes the first. On the iPad a press
 *  can arrive twice, and a held key repeats; either left the sidebar where
 *  it started. So, as in Hush (window-shortcuts.js, installPanelToggleGuard),
 *  a repeat, or the same toggle again within 90 ms, is let go of. */
const TOGGLES = new Set(["toggleSidebar", "toggleViewer", "toggleChat"]);
const TOGGLE_ECHO_MS = 90;

function useAppShortcuts(): void {
  useEffect(() => {
    let lastToggle = { id: "", at: -Infinity };
    const onKey = (e: KeyboardEvent) => {
      if (useApp.getState().settingsTab === "shortcuts") return; // recording a binding
      const overrides = usePrefs.getState().shortcuts;
      for (const s of SHORTCUTS) {
        if (s.group !== "App") continue;
        const b = bindingOf(s.id, overrides);
        if (b && matchesDomEvent(e, b)) {
          e.preventDefault();
          if (TOGGLES.has(s.id)) {
            const now = performance.now();
            if (e.repeat || (lastToggle.id === s.id && now - lastToggle.at < TOGGLE_ECHO_MS)) return;
            lastToggle = { id: s.id, at: now };
          }
          runAppShortcut(s.id);
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function useTheme(): void {
  const theme = usePrefs((s) => s.theme);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
  }, [theme]);
}

function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** The conversation folded away: a narrow rail that opens it again, and
 *  shows when a reply or a review is on its way. */
function ChatRail() {
  const busy = useApp((s) => Boolean(s.streaming && s.streaming.docId === s.current?.id));
  const open = () => usePrefs.getState().set("chatOpen", true);
  return (
    <nav className="rail chat-rail">
      <button className="icon-btn" title="Show the conversation (⌘⇧K)" onClick={open}>
        <ChatIcon />
      </button>
      {busy && (
        <span className="chat-rail-busy" title="A reply is on its way">
          <Spinner size={12} />
        </span>
      )}
    </nav>
  );
}

function Welcome() {
  return (
    <div className="welcome">
      <h1>Nudge</h1>
      <p>
        A conversation that draws your document out of you. Say what you want to write; Nudge asks the questions; you
        keep the answers worth keeping.
      </p>
      <button className="btn primary" onClick={() => void createDocument()}>
        <PlusIcon size={15} /> New document
      </button>
    </div>
  );
}

export default function App() {
  const current = useApp((s) => Boolean(s.current));
  const viewerSource = useApp((s) => (s.viewer ? s.current?.sources.find((x) => x.id === s.viewer?.sourceId) : undefined));
  const settingsOpen = useApp((s) => Boolean(s.settingsTab));
  const picker = useApp((s) => s.zoteroPicker);
  const compare = useApp((s) => Boolean(s.compare && s.current));
  const prefs = usePrefs();
  useAppShortcuts();
  useTheme();

  useEffect(() => {
    void (async () => {
      await loadSettings();
      await refreshDocList();
      const docs = useApp.getState().docs;
      const last = lastDocId();
      const pick = docs.find((d) => d.id === last) ?? docs[0];
      if (pick) await openDocument(pick.id);
    })();
  }, []);

  const clampWidth = (w: number, min: number, max: number) => Math.min(max, Math.max(min, w));

  return (
    <div className="app">
      {prefs.sidebarOpen && (
        <>
          <div className="sidebar-wrap" style={{ width: prefs.sidebarWidth }}>
            <Sidebar />
          </div>
          <Resizer onDrag={(dx) => prefs.set("sidebarWidth", clampWidth(usePrefs.getState().sidebarWidth + dx, 180, 420))} />
          <div className="sidebar-scrim" onClick={() => prefs.set("sidebarOpen", false)} />
        </>
      )}
      {!prefs.sidebarOpen && (
        // With the list closed, a narrow rail keeps its toggle (and New and
        // Settings) in a place of their own, rather than over a column.
        <nav className="rail">
          <button className="icon-btn" title="Show the document list (⌘\)" onClick={() => prefs.set("sidebarOpen", true)}>
            <SidebarIcon />
          </button>
          <button className="icon-btn" title="New document (⌘N)" onClick={() => void createDocument()}>
            <PlusIcon />
          </button>
          <span className="rail-gap" />
          <button className="icon-btn" title="Settings (⌘,)" onClick={() => useApp.getState().openSettings("ai")}>
            <GearIcon size={18} />
          </button>
        </nav>
      )}
      <main className="main">
        {!current ? (
          <Welcome />
        ) : (
          <div className="columns">
            {viewerSource && (
              <>
                <div className="col-viewer" style={{ width: prefs.viewerWidth }}>
                  <PdfViewer source={viewerSource} />
                </div>
                <Resizer onDrag={(dx) => prefs.set("viewerWidth", clampWidth(usePrefs.getState().viewerWidth + dx, 280, 1000))} />
              </>
            )}
            <div className="split">
              {prefs.chatOpen ? (
                <>
                  <div className="col-chat" style={{ flexBasis: `${prefs.chatShare * 100}%` }}>
                    <ChatPanel />
                  </div>
                  <Resizer
                    onDrag={(dx) => {
                      const total = (document.querySelector(".split") as HTMLElement | null)?.clientWidth ?? 1000;
                      prefs.set("chatShare", clampWidth(usePrefs.getState().chatShare + dx / total, 0.25, 0.75));
                    }}
                  />
                </>
              ) : (
                <ChatRail />
              )}
              <div className="col-doc">
                <DocumentPane />
              </div>
            </div>
          </div>
        )}
      </main>
      {settingsOpen && <SettingsDialog />}
      {picker && <ZoteroPicker />}
      {compare && <CompareDialog />}
      <Toasts />
    </div>
  );
}
