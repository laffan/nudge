# Nudge: technical guide

This guide is for contributors and coding agents: how the app is put together, and
the rules for changing it. [README.md](README.md) covers what the app does and how
to build it.

## Rules

These are the same rules as Hush and Zotero Helper:

1. **700 lines at most per code file.** When a file approaches the limit, split it
   along feature lines.
2. **Split by feature, not by size.** Add a new feature as a sibling module rather
   than growing an existing file. No `utils` junk drawer.
3. **Open each module with a comment** that says what it is for and why it works the
   way it does. Comments explain intent; they don't restate the code.
4. **Keep this document current** in the same change as the code.
5. **Colours come from `src/styles/tokens.css`,** so both appearances follow them.

## Stack

- Tauri 2.
- Frontend: React 18, TypeScript, Vite, zustand.
- Document editor: CodeMirror 6.
- PDFs: pdf.js 6.
- Rust core: reqwest (rustls with webpki roots, as Zotero Helper uses, because iOS
  has no enumerable trust store) and llama.cpp through `llama-cpp-2`, with Metal on
  macOS and iOS.

## Source map

```
src/
  App.tsx            the window: list | [viewer] | conversation | document; app shortcuts
  main.tsx
  components/
    Sidebar.tsx      the document list (Hush's files panel): each row the
                     document's name, its goal beneath, then its date. With the
                     list closed, App.tsx shows a narrow rail (toggle, New,
                     Settings) in its place
    chat/ChatPanel   goal screen (name, goal, sources), goal card, review bar,
                     conversation (the guide's replies hidden or not), composer,
                     and under it what the document has
                     cost by service. The name and the goal are separate;
                     documents that earlier versions named after their goal show
                     as Untitled (`shownTitle` in lib/documents.ts)
    chat/HistoryMarks
                     the column down the conversation's left: a rule per
                     section, widening (and pushing the conversation over)
                     into a list of their names; Hide replies
    chat/ReviewBar   the review bar under the goal: the latest review, its
                     points (Work on this, Item complete, Stop working), the
                     earlier reviews with their times
    chat/MessageBubble
                     a message: yours draggable (grip, or a selection inside it) and
                     "Add to document" ("Add selection to document" while words
                     in it are selected: ChatPanel's `useMessageSelection` watches
                     `selectionchange`, and the button takes the selection on
                     pointerdown, before the press can clear it); the guide's as
                     Markdown (`ReplyMarkdown`, also used by the review bar),
                     citations as pills, references to the document as links
                     into it, its questions underlined (lib/ai/questions.ts).
                     The guide's and the reviewer's text can't be selected or
                     dragged (`user-select: none` in chat.css)
    chat/Sources     source chips, the attach menu, the goal screen's drop zone
    ReviewButton     Review, with its menu (include the attached PDFs or not)
    DocumentPane     the editor's column: title, word count, copy / export, and
                     Review last; Suggest placement's requests and document
                     references carried out
    PdfViewer        the source viewer: lazy pages, text layer, Zotero highlights,
                     a citation's passage found and marked
    ZoteroPicker     collections + search, tick works, attach
    settings/        SettingsDialog (tabs: Offline model and Zotero edit a draft
                     saved with Save; the rest apply as they change), AiSettings
                     (after Snorkle's: Authentication, Uses, Usage),
                     OfflineSettings, ZoteroSettings, AppearanceSettings,
                     EditorSettings, ChatSettings, ShortcutSettings
  editor/
    editor.ts        the CodeMirror setup; snippet drops; word count; export
    shortcuts.ts     every shortcut: id, default binding (Hush's), command
    modes.ts         focus mode and typewriter mode
    placement.ts     Suggest placement: the sentence a message would follow, and
                     its brief light; where quoted words are (`findInDocument`)
    *.js             ported unchanged from Hush (same author): sentence-core,
                     sentence-navigator, sentence-delete, sentence-parenthetical,
                     word-shift, formatting, move-line, join-lines,
                     markdown-extensions, wrap-on-selection,
                     select-instance-highlight, shortcuts-core (Hush's
                     shortcuts.js). Hush's cards and Desk Ratchet are stubbed out
                     where those files touched them.
  lib/
    types.ts         shared shapes: a document is goal + messages + reviews +
                     content + sources, and the review point being worked on
    store.ts         useApp (what's open and happening, down to whether the
                     guide's replies are hidden), usePrefs (this device, persisted)
    tauri.ts         invoke / invokeStreaming: Tauri inside the app,
                     browserBackend.ts in a plain browser
    documents.ts     create / open / save (coalesced) / delete / rename
    settings.ts      load / save the Rust-side settings; each use's service and
                     model (`choiceFor`, with settings from before uses read in);
                     is a use ready (`readyFor`)?
    sources.ts       attach PDFs and Zotero works; their text, page by page
    zoteroHelper.ts  opening a source: in the viewer column, or a work from
                     Zotero in Zotero Helper (a zoterohelper:// link)
    zotero.ts        Zotero items → titles, creators, annotations, notes
    pdf/             pdfjs.ts (loader, assets), text.ts (extraction with page markers),
                     pdfQuote.ts + pdfHighlight.ts (Zotero Helper's quote finder,
                     unchanged)
    ai/              prompts.ts (the guide's instructions), context.ts (building a
                     request), retrieval.ts (BM25 passages for the on-device model),
                     chat.ts (turns and reviews, streaming, offline fallback),
                     reviews.ts (a review's points and titles, its time),
                     usage.ts (the usage log, by model and by day; a document's
                     cost by service), citations.ts (Zotero Helper's parser,
                     and references to the document), models.ts (online
                     catalog and prices),
                     localModels.ts (the offline catalog and why), questions.ts
                     (the sentences of a reply that ask something, underlined),
                     topics.ts (each reply's topic tag; the conversation's
                     sections, for the history marks)
src-tauri/src/
  lib.rs             every command; the opt-in smoke test of the on-device path
  ios.rs             iPad only: the status bar hidden (tao's view controller); the
                     hardware keyboard handed to the page (after Hush)
  state.rs           data dir, HTTP client, settings, stop flags, the local engine
  settings.rs        keys, Zotero library, uses, the on-device model (settings.json);
                     the keys never go back to the frontend (`without_keys`)
  usage.rs           the AI usage log (usage.json)
  storage.rs         documents/<id>.json + index.json; sources/<id>.pdf + .text.json
  zotero.rs          Web API v3, read-only: verify, collections, search, children,
                     annotations, file
  downloads.rs       GGUF downloads: streamed, resumable (.part + Range), with progress
  ai/mod.rs          ChatRequest → provider → ChatEvent stream (status, delta, done)
  ai/anthropic.rs    Messages API, streamed; cached system block; effort; fallbacks
  ai/openai.rs       Chat Completions, streamed
  ai/sse.rs          Server-Sent Events reader
  ai/models.rs       each provider's list of models (Zotero Helper's)
  ai/local.rs        the llama.cpp worker thread, prompt formats, think-tag filter
```

## A turn, end to end

1. `lib/ai/chat.ts` decides who answers. It uses the service and model of the use
   (Chat for a turn, Review for a review; Settings → AI → Uses). It switches to the
   default on-device model when the browser reports no network and fallback is on. It also
   falls back to the on-device model when an online request fails with the `OFFLINE:`
   marker that `src-tauri/src/ai/` puts on connection errors.
2. `lib/ai/context.ts` builds the request:
   - **The system prompt is stable.** It holds the guide's instructions
     (`prompts.ts`), the citation rules (when there is source text), the goal, and
     the sources. Online, each source goes in whole (up to 150K characters, 400K in
     all), after its Zotero annotations and notes, with `[[page N]]` markers.
     Anthropic caches this block, and OpenAI caches a stable prefix on its own.
   - **The volatile part rides on the writer's latest message.** It is the document
     as it stands (`<document>…</document>`), the review point being worked on
     (`<working_on>…</working_on>`, when there is one) and, on the device, the
     passages retrieved for this turn. Keeping it out of the system prompt keeps
     the cached prefix intact.
   - **On the device, the whole request is fitted to the context window** at about
     3.6 characters per token, leaving room for the reply. The budget goes to the
     instructions and goal, then annotations (15%), the document (22%), passages
     (up to 30%), and then as much of the conversation as fits, newest first.
3. `invokeStreaming("ai_chat")` passes a Tauri `Channel`. Rust streams `status`
   ("Thinking…", "Loading the on-device model…"), `delta` and `done` (usage, model,
   stop reason) events, and the reply grows in `useApp.streaming`.
4. On `done`, the reply is appended to the document it was asked in, even if
   another document is open by then. Its cost is added to the document's total and
   the request to the usage log.

A **review** is the same path with the Review use. `buildReview` gives the reviewer
(`REVIEWER` in prompts.ts) the goal, the sources and the document, not the
conversation. With **Include attached PDFs** off in the Review button's menu
(`NudgeDoc.reviewSources`), the sources, their citation rules and the on-device
passages are left out, and the reviewer is told why (`SOURCES_LEFT_OUT`); the review
records it (`Review.withSources`, set only when there were sources to leave out). It streams into the review bar and is kept in `NudgeDoc.reviews`, not
among the messages. In the guide's history each review is placed by its time among
the messages and passed on as something the writer shared (`REVIEW_SHARED`, role
user), so the guide doesn't take the advice as its own. Its instructions tell it to
leave the choosing of points to the writer. Documents from before reviews had a list
of their own have their review messages moved there when opened (`migrate` in
lib/documents.ts).

## The review bar

`components/chat/ReviewBar.tsx`, attached under the goal.

- **The points.** The reviewer is asked for a numbered list, each point opening
  with a bold title. `lib/ai/reviews.ts` splits a review into its opening
  sentences, its points and anything after them, and takes each point's title from
  its bold opening (or its first eight words). A bulleted list is accepted when there
  is no numbered one; a review with neither shows as plain Markdown.
- **Positions.** A point is known by its position in the list: `Review.done` lists
  the completed ones, and `NudgeDoc.working` (`{ reviewId, item }`) is the one being
  worked on. Both are saved with the document.
- **Two tiers of folding.** The review opens and closes as a whole. Work on this
  narrows the bar to that one point, with Item complete and Stop working, and the
  point folds on its own to a line ("Working on: Evidence"). Item complete adds the
  point to `done` (greyed, with Reopen); Stop working leaves it as it was. Both clear
  `working` and return the bar to the whole review. The fold states are the
  component's own; a document opens with the review folded, and a new review opens
  it.
- **Earlier reviews.** Only the latest is worked from. A new review clears `working`.
  The earlier ones are listed with their times (`reviewWhen`: "Today, 2:14 pm") and
  open to be read, with their completed points marked.

## The history marks

`components/chat/HistoryMarks.tsx`, down the left of the conversation.

- **Sections and their names.** The guide opens each reply with a topic tag,
  `[[topic:Audience]]`, of one to three words (GUIDE in prompts.ts). It costs a few
  tokens of the reply and no request of its own, and it works the same on the
  device. The name comes from the model that asked the question. The tag stays in
  the stored reply, so the guide sees its own earlier tags and keeps to the form.
  `stripTopic` (lib/ai/topics.ts) takes the tag out wherever a reply is shown or
  copied, including while a reply streams in. `sectionsOf` starts a section at each
  reply and puts the writer's answers in it. Neighbouring sections with the same
  name are merged into one.
- **Without a tag.** Some replies have none: those from before tags, or from a
  model that left the tag off. Their sections are named without a model. The name
  is the word, or the pair of neighbouring words, that scores highest across three
  parts: the reply's questions (weighted most), the rest of the reply, and the
  writer's answers. Each word counts once per part and is weighted by how rare it is
  in the conversation (TF-IDF over the sections). A pair that recurs scores more.
- **The strip.** It is a column of its own in `.chat-body`, 22 px wide (26 px on
  touch screens), beside `.chat-scroll`. Opened, it widens to 200 px (at most 45%
  of the conversation's width) over 0.22 s, pushing the conversation to the right.
  The labels and the toggle fade in a beat after it starts, and fade out at once on
  closing.
  - **Holding the place.** The conversation rewraps as it narrows or widens. So
    that the reader doesn't lose their place, `holdPlace` notes the first message
    that starts in view (or, failing that, the one across the top) and its
    distance from the top, or that the reader was at the end. For 300 ms after
    each change, every frame scrolls back there. Hide replies uses the same
    function.
  - A mouse opens it after resting on it for 150 ms, so a pointer passing through
    doesn't, and closes it 120 ms after leaving.
  - A finger opens it with a tap, and that tap does nothing else. A tap outside
    closes it.
  - Tabbing into it opens it too (a focus that is `:focus-visible`), and focus
    leaving it closes it.
- **The lit mark.** It is the last section that starts above a line 48 px below the
  top of the conversation. Within 60 px of the end, it is the last section.
- **Pressing a mark** scrolls to 12 px above the section's first message. From far
  off, most of the way is skipped and only the last 60% of a screen is scrolled
  smoothly. The pressed mark stays lit until the scroll arrives.
- **Hide replies** sets `useApp.repliesHidden`. The guide's replies, and any reply
  streaming in, are left out of the conversation. The marks then go to each
  section's first message from the writer, and a section with none gets no mark.
  - `sendMessage` and `retryLast` clear it, and so does opening another document
    (`setCurrent`).
  - Hiding or showing keeps the writer's topmost message in view where it was
    (`holdPlace`, called from `toggleReplies`, and a layout effect in ChatPanel).
    When a new message shows the replies again, the conversation goes to its end.

## References to the document

The guide and the reviewer can point into the writer's document as they point into
a source: `[[doc:exact words]]` (`DOC_REFS` in prompts.ts, three to twelve words
copied from the `<document>` block). `citations.ts` turns each into a `nudge-doc:`
link (quotation marks the model put around it are taken in), which `ReplyMarkdown`
renders as the quoted words with an arrow. Pressing one sets `docFocusRequest`;
`DocumentPane` finds the words with `findInDocument` and scrolls to them and lights
them as Suggest placement does. The search ignores case, kinds of quote and dash,
Markdown emphasis, spacing and a trailing ellipsis. When the whole quote isn't
there, the first five words and then the last five will do. If nothing is found,
a toast says the words aren't in the document any more. In questions.ts a
reference counts as one piece, like a citation pill, so punctuation inside the
quote doesn't end the sentence around it.

## Settings → AI

The layout is lifted from Snorkle's `ui/chrome/settings.js`:

- **Authentication.** A box per service: Save (`ai_set_key`), Test (lists the
  account's models into localStorage, `nudge-ai-models.<service>`), Remove
  (`ai_delete_key`). The keys live in `settings.json`, where Snorkle uses the
  Keychain. `load_settings` never returns them and `save_settings` never overwrites
  them; `ai_status` says which are saved.
- **Uses.** Chat and Review, each a service and a model (`Settings.uses`). The
  services are On-device (when a model is downloaded), Anthropic and OpenAI (when
  keyed). The models come from Test, or the price table before Test; for On-device,
  the downloaded GGUFs. The Rust core runs the on-device model the request names, or
  else the default (`local_model`).
- **Usage.** `usage_add` / `usage_list` / `usage_reset`, totalled by model (with its
  service and the uses it served) and by local day, a row per service, in
  `lib/ai/usage.ts`. A model the
  price table doesn't know makes its total "≥". Amounts under a cent show to four
  places (`formatUsd`).

Under the composer, `documentCosts` totals what the open document has cost by
service, from the cost kept on each of its replies and reviews, with the detail by
model and use on hover.

## Suggest placement

`editor/placement.ts` works without a model, at once and offline. Each sentence of the
document is scored by the words it shares with the message (TF-IDF over the
document's sentences, stop words left out, light stemming). Its neighbours in the
same paragraph add to its score, so the paragraph about the same thing wins over a
stray match. With nothing in common, the end of the document is suggested.

- **Hovering** "Suggest placement" (`mode: "preview"`) scrolls there and lights the
  sentence for 1.8 s.
- **Pressing** it (`mode: "place"`) also puts the caret after the sentence, so Add to
  document inserts there.

A message that's already in the document gets no placement: the button shows a tip
("This is already in your document.") instead (`isInDocument`, checked as it's
used). The check ignores case, spacing, curly vs straight quotes, dashes and
Markdown emphasis. It counts a message as there when the whole text is found, or
every sentence of it is, so a message split up or moved apart since still counts.

## The guide's instructions

`lib/ai/prompts.ts` is the product's core. It tells the model to:

- ask one question at a time;
- build on what the writer said;
- keep the whole document in view;
- never draft or rewrite the document's prose;
- say when an answer is ready to go into the draft;
- bring the sources in, the writer's own annotations first;
- keep its turns short;
- open each reply with a topic tag, for the history marks.

The first message of a conversation (`kickoffMessage`) states the goal on the
writer's behalf. It is shown as the goal card, not as a message of theirs.

What the guide asks is underlined in its replies (`lib/ai/questions.ts`, a rehype
plugin on the Markdown). A question is a sentence ending in "?". The plugin works
per paragraph, list item and table cell, across the bold, italics and links inside
the sentence. It leaves out a lead-in ("Before anything else: who…?" underlines
from "who") and citation pills. A full stop after an abbreviation ("e.g.", "p. 4")
doesn't end a sentence, and neither does punctuation followed by lower case
('You said "why bother?" earlier.').

## Citations

The format and parser come from Zotero Helper. The model writes
`[[cite:S:P:exact words]]`. `citations.ts` turns each citation into a `nudge-cite:`
link, which `MessageBubble` renders as a pill. Pressing the pill opens the viewer at
page P. `pdfQuote.findQuote` then searches outward from that page for the quoted
words, matching words rather than characters, and the viewer marks what it finds.
The page number is only where the search starts, because it is the part of a
citation a model most often gets wrong.

## Opening sources in Zotero Helper

Settings → Zotero → **Open works from Zotero** (`Settings.zoteroOpenIn`:
`"column"` or `"zoteroHelper"`, kept in `settings.json` and saved with the tab's
Save) decides where a source chip or a citation pill opens a source from Zotero.
Every press goes through `openSource` in `lib/zoteroHelper.ts`; the ⌘⇧\ viewer
toggle only brings a source into the column if it opens there.

With Zotero Helper chosen, a work from Zotero opens through the opener plugin as

```
zoterohelper://open?item=ITEMKEY&att=ATTKEY&page=P&quote=…&library=users/ID&from=Nudge&back=nudgewriter://return
```

- `page` and `quote` are the citation's. Zotero Helper starts the passage search
  at the page, as the column does, and marks what it finds. A chip sends no page,
  so the PDF opens where it was left.
- `library` (`users/ID` or `groups/ID`) lets Zotero Helper say so when it reads
  another library. `from` names Nudge in its log.
- `back` is Nudge's own link, `nudgewriter://return`. While the work is open,
  Zotero Helper's back arrow goes back to Nudge by opening it (with an × that
  makes it close the PDF again). The scheme is registered in
  `src-tauri/Info.plist` (macOS; Tauri merges it into the bundle) and in
  `Info.ios.plist`. Nothing in Nudge handles the link: opening it brings the app
  forward, which is all it is for. A scheme is only registered by an installed
  build, not under `npm run tauri dev`.
- Zotero Helper shows the work in the window that already has it open. If the
  window that takes the link shows another PDF, it opens a new window.
- Zotero Helper finds the entry in its own copy of the library, syncing first if
  the entry is new to it. It downloads the PDF if it isn't on the device.
- A work whose PDF isn't stored in Nudge can still be opened this way, so chips and
  pills for such works are live. PDFs attached from Files have no Zotero entry and
  always open in the column.
- The capability allows `opener:allow-open-url` for `zoterohelper://*`. The
  opener plugin calls `UIApplication.open` on iOS without `canOpenURL`, so no
  `LSApplicationQueriesSchemes` entry is needed. When nothing handles the scheme on
  the Mac, a toast says so; iOS gives no such answer.

The other end of the contract is Zotero Helper's `src/lib/linkTarget.ts`, which
also accepts Zotero's own `open-pdf` and `select` links under its scheme (what Hush
sends). Keep the two in step.

## The on-device engine

`src-tauri/src/ai/local.rs`.

**One worker thread owns the model and its context**, so the KV cache outlives a
turn. Each new turn evaluates only the tokens after the prefix it shares with the
previous one. Hybrid models such as Qwen3.5 can't rewind their recurrent state part
way. When `llama_memory_seq_rm` refuses, the context is cleared and the whole prompt
is read again. That is slower, but the answer is the same.

**Prompts are written in each family's own format** rather than through llama.cpp's
template detection, which knows neither Gemma 4's turns nor Qwen3.5's switch for
turning thinking off:

- `chatml-nothink` writes Qwen3.5's empty `<think></think>`.
- `gemma4` writes `<|turn>…<turn|>`.
- `ThinkFilter` strips a `<think>` block if a model thinks anyway.

**Model and context changes are handled in the worker.** Changing the model in
Settings unloads the old one. Changing the context size rebuilds the context. The
first thread starts on the first local turn.

**To test the path for real** (download, load, two turns):

```sh
cd src-tauri
NUDGE_SMOKE_URL=https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf \
  cargo test --release --lib smoke -- --ignored --nocapture
```

## Storage

The app's data folder holds:

- `settings.json`
- `usage.json` (the newest 5,000 AI requests: when, service, model, tokens, cost)
- `documents/<id>.json` (one document, whole)
- `documents/index.json` (the list; rebuilt if missing)
- `sources/<id>.pdf` and `sources/<id>.text.json` (pages of text)
- `models/*.gguf`

Ids and model file names are checked before they become paths. Writes of a document
go through a temp file and a rename. Saves are coalesced, about 0.7 seconds after the
last change, and flushed when another document opens or the app is put away.

Device preferences (column widths, the look, the modes, spelling, the chat's text
size, rebound shortcuts, custom model URLs, Test's model lists) live in localStorage
(`nudge-prefs`, `nudge-custom-models`, `nudge-ai-models.<service>`).

## Browser preview

`npm run dev` without Tauri runs the interface against `lib/browserBackend.ts`. It
keeps documents and settings in localStorage and PDFs in memory, and its guide is
scripted. With a source attached, the scripted guide cites a real sentence of it, so
citations and the viewer can be exercised. The scripted review quotes the draft's
own words as document references. The scripted replies carry topic tags, so the
history marks show. Replies report the model asked for, so the cost
estimates show. Zotero, model lists and downloads say they need the app.

## iOS linking

On iOS, Rust is built as a static library (`libapp.a`) that Xcode links into the
app. Link requests that build scripts make with `cargo:rustc-link-lib=framework=…`
don't travel inside a static library. `llama-cpp-sys-2` asks for Foundation, Metal,
MetalKit and Accelerate in that way, so the Xcode project has to link them itself:

- Tauri's project template already links Metal and MetalKit.
- `bundle.iOS.frameworks` in `tauri.conf.json` adds Accelerate (ggml's `vDSP_*`
  calls) and Foundation.
- `scripts/ios-entitlements.mjs` brings the generated project's memory
  entitlements in line with `src-tauri/ios/Nudge.entitlements`. Tauri's config has
  no entitlements option. Only Increased Memory Limit is requested: Personal teams
  can't sign Extended Virtual Addressing, and the script removes it if an earlier
  run added it. `--no-memory-limit` removes Increased Memory Limit too.

Both take effect when the project is generated (`npm run ios:init`), not on later
builds.

## The iPad window

- **No status bar.** `src/ios.rs` calls `setPrefersStatusBarHidden:` on tao's
  `TaoUIViewController`, which Tauri hands out as the webview's
  `view_controller()`. It does this at setup, on `RunEvent::Ready` and on
  `RunEvent::Resumed`, as Snorkle does. `UIViewControllerBasedStatusBarAppearance`
  stays YES in `Info.ios.plist`: with NO, UIKit ignores the view controller, and
  apps built with the current SDK get no effect from
  `UIApplication.statusBarHidden`.
- **The hardware keyboard reaches the page.** On iPad a key goes only to the first
  responder: for the page, WebKit's content view. wry gives it that role on macOS
  but not on iOS. WebKit takes it for a finger tap or a tap into text, never for a
  trackpad click. So with a Magic Keyboard, ⌘\ and the other shortcuts did nothing
  until text was tapped (Hush's README-TECHNICAL describes the same). `ios.rs`
  ports Hush's `KeyboardFocus.swift`. It calls `becomeFirstResponder` on the
  WKWebView at launch (retried for five seconds while the window appears), on
  resume, and when `main.tsx` reports a trackpad click outside editable text
  (`claim_keyboard`). It does so only while a hardware keyboard is attached
  (`GCKeyboard.coalescedKeyboard`; GameController is loaded with `dlopen`, as the
  generated project doesn't link it), never over a presented view controller, and
  never when a view inside the web view already holds the role.
- **Panel toggles fire once per press.** ⌘\ and ⌘⇧\ are the shortcuts whose second
  firing undoes the first. A repeat, or the same toggle again within 90 ms, is let
  go of (`App.tsx`, after Hush's `installPanelToggleGuard`).
- **Nothing of the app's own starts in the top strip.** iPadOS 26 uses the window's
  top ~30 pt to drag, shrink or un-fullscreen the window, and to show the window
  controls. On iPad (`html.ipados`) each column's head starts below
  `--ipad-top` (36 px, or the safe area if a status bar shows anyway).
- **Trackpad scrolling.** In landscape with a Magic Keyboard, two-finger scrolls
  arrived turned a quarter round. `Info.ios.plist` sets two keys, both needed, as
  in Snorkle and Zotero Helper:
  - `UIApplicationSupportsIndirectInputEvents`;
  - a single-window `UIApplicationSceneManifest` naming tao's `TaoSceneDelegate`
    (tao 0.37 and later). Without it, tao starts on the legacy
    application-delegate path and the window isn't created in its scene's
    orientation.

  Plist keys are read from the built app, so a change needs a rebuild and
  reinstall, not a hot reload.
- **Type-checking the iPad target on Linux.** Run from `src-tauri`:

  ```sh
  DOCS_RS=1 SDKROOT=<dir> CC_aarch64_apple_ios=clang cargo check --target aarch64-apple-ios --no-default-features
  ```

  `<dir>/usr/include` holds stub `TargetConditionals.h`, `assert.h` and
  `string.h`, so `ring`'s C compiles without Apple's SDK. `DOCS_RS` skips objc2's
  C helper. This checks the Rust, not the link.

## Not yet done / known limits

- The iOS build of llama.cpp (Metal) has not yet run on a device. If it can't be
  made to link, `--no-default-features` builds without the on-device engine.
- Exporting to a file uses the save dialog on macOS. On iPad the document is copied
  to the clipboard as Markdown instead.
- Downloaded models live in the app's data folder, which iOS includes in device
  backups. Excluding them (`NSURLIsExcludedFromBackupKey`) needs a small native call.
- Zotero is read-only here: nothing is written back.
- Opening works in Zotero Helper has been checked in a browser (the link each chip
  and citation makes) but not yet between the two apps on a Mac or an iPad.
