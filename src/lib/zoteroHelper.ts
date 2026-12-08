// Opening a source: in the source viewer column beside the conversation,
// or — for a source from Zotero, when Settings → Zotero says so — in the
// Zotero Helper app (github.com/laffan/zotero-helper), on this Mac or
// iPad, at the cited page.
//
// The handover is a link, zoterohelper://open?item=…&att=…&page=…&quote=…,
// which brings Zotero Helper forward; it finds the entry in its own copy of
// the library (syncing first if the entry is new), downloads the PDF if it
// isn't on the device, opens it at the page and marks the quoted passage,
// searching outward from that page as the column does. `library` lets it
// say so when it reads a different Zotero library; `from` names Nudge in
// its log; `back` (nudgewriter://return, the scheme in Info.plist and
// Info.ios.plist) turns its back arrow into a way back to Nudge. If the
// PDF is already open in one of its windows, that window takes the link;
// if another PDF is open, it opens a new window. The other end of this
// contract is Zotero Helper's src/lib/linkTarget.ts.
//
// A PDF attached from Files has no Zotero entry, so it always opens in the
// column. With Zotero Helper chosen, a Zotero source whose PDF isn't stored
// here can still be opened: Zotero Helper fetches it.
import { toast, useApp } from "./store";
import { isTauri } from "./tauri";
import type { Settings, Source } from "./types";

const SCHEME = "zoterohelper";
/** Nudge's own link, which brings it forward: Zotero Helper's way back. */
const BACK = "nudgewriter://return";

/** Does `source` open in Zotero Helper rather than the column? */
export function opensInZoteroHelper(source: Source, settings: Settings | null = useApp.getState().settings): boolean {
  return settings?.zoteroOpenIn === "zoteroHelper" && source.kind === "zotero" && Boolean(source.zotero?.itemKey);
}

/** Can `source` be opened at all (a PDF here, or one Zotero Helper fetches)? */
export function canOpenSource(source: Source, settings: Settings | null = useApp.getState().settings): boolean {
  return source.hasFile || opensInZoteroHelper(source, settings);
}

/** The link that opens `source` in Zotero Helper, at `page` with `quote`
 *  marked; no page opens it where it was left. */
export function zoteroHelperUrl(source: Source, settings: Settings | null, page?: number, quote?: string): string | null {
  const z = source.zotero;
  if (!z?.itemKey) return null;
  const q = new URLSearchParams({ item: z.itemKey });
  if (z.attachmentKey) q.set("att", z.attachmentKey);
  if (page && page > 0) q.set("page", String(page));
  if (quote?.trim()) q.set("quote", quote.trim());
  if (settings?.zoteroLibraryId) {
    q.set("library", `${settings.zoteroLibraryType === "group" ? "groups" : "users"}/${settings.zoteroLibraryId}`);
  }
  q.set("from", "Nudge");
  q.set("back", BACK);
  return `${SCHEME}://open?${q.toString().replace(/\+/g, "%20")}`;
}

async function openUrl(url: string): Promise<void> {
  if (!isTauri) {
    window.open(url, "_blank");
    return;
  }
  const { openUrl: open } = await import("@tauri-apps/plugin-opener");
  await open(url);
}

/** Open `source` where Settings → Zotero says: at `page` (from 1), with
 *  `quote` found and marked. */
export function openSource(source: Source, page?: number, quote?: string): void {
  const app = useApp.getState();
  if (!opensInZoteroHelper(source, app.settings)) {
    app.openViewer(source.id, page ?? 1, quote);
    return;
  }
  const url = zoteroHelperUrl(source, app.settings, page, quote);
  if (!url) return;
  openUrl(url).catch((e) => toast(`Could not open Zotero Helper — is it installed on this device? (${e})`, "error"));
}
