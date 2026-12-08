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
  App.tsx            the window: list | [viewer] | conversation | document; app
                     shortcuts; the conversation folded to a rail (ChatRail)
  main.tsx
  components/
    Sidebar.tsx      the document list (Hush's files panel): each row the
                     document's name, its goal beneath, then its date. With the
                     list closed, App.tsx shows a narrow rail (toggle, New,
                     Settings) in its place
    chat/ChatPanel   goal screen (name, goal, sources), goal card (edited:
                     Save & reset chat, or Save goal only), review bar, the
                     sources (folding to a line, `SourceList`),
                     conversation (the guide's replies hidden or not), composer
                     (the document's editor, `createComposer`; its top edge a
                     Resizer, its height `composerHeight` in prefs), and under it what the document has
                     cost by service, with Use Local / Use APIs. The name and the goal are separate;
                     documents that earlier versions named after their goal show
                     as Untitled (`shownTitle` in lib/documents.ts)
    chat/HistoryMarks
                     the column down the conversation's left: a rule per
                     section, widening (and pushing the conversation over)
                     into a list of their names; Hide replies
    chat/ReviewBar   the review bar under the goal: the latest review, its
                     points (Work on this, Ignore / Revisit, Item complete,
                     Stop working, Discuss), the Limited view notice, the
                     earlier reviews with their times
    chat/ReviewThread
                     a conversation with the reviewer about one point, with
                     the menu that picks the model for the next message
    compare/         CompareButton (its menu: clipboard, original, version)
                     and CompareDialog (the side-by-side window)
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
    chat/Snapshots   the earlier conversations beside the goal: go back to one,
                     rename it, delete it (two presses)
    chat/Sources     source chips (a folder's lists its open files, each to put
                     away), the attach menu, the goal screen's drop zone
    Resizer          a dragged edge: between columns, or (axis "y") along the
                     composer's top
    ReviewButton     Review, with its menu (include the attached PDFs or not)
    CopyButton       the document's copy menu: Markdown, or as a Google Doc
    DocumentPane     the editor's column: title, word count, copy, Compare,
                     export, and Review last; Suggest placement's requests and document
                     references carried out
    PdfViewer        the source viewer: lazy pages, text layer, Zotero highlights,
                     a citation's passage found and marked
    ZoteroPicker     collections + search, tick works, attach
    settings/        SettingsDialog (tabs: Offline model and Zotero edit a draft
                     saved with Save; the rest apply as they change), AiSettings
                     (after Snorkle's: Authentication, Uses, Usage),
                     OfflineSettings, ZoteroSettings, AppearanceSettings (with
                     CaretSettings), EditorSettings, ChatSettings,
                     ShortcutSettings
  editor/
    editor.ts        the CodeMirror setup, shared by the document and the
                     conversation's composer (`writing`; the composer leaves out
                     typewriter mode, and ↩ sends); snippet drops; word count;
                     export
    shortcuts.ts     every shortcut: id, default binding (Hush's), command
    modes.ts         focus mode
    typewriter.ts    typewriter mode: the dashed line, dragged to place, that
                     the line being written stays on
    quick-find.ts    ⌘F: Hush's quick find, with the replace row; its marks
                     in find-highlight.ts
    caret.ts         the caret's shape, colour and animation; the caret at rest
    click-focus.ts   a click back into the editor places the caret and selects
                     nothing (WebKit's scroll on focus)
    hand-selection.ts
                     whether a selection was made by hand or with the keys, so
                     the writing modes leave a word picked out for a menu alone
    google-doc-paste.ts
                     a paste from Google Docs as Markdown (Hush's converter)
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
                     content + sources + versions, and the review point being
                     worked on
    versions.ts      the document's kept versions, for Compare: when each is
                     kept, and pruning
    store.ts         useApp (what's open and happening, down to whether the
                     guide's replies are hidden), usePrefs (this device, persisted)
    googleDoc.ts     Copy as Google Doc (Hush's): Markdown → the HTML Google Docs
                     reads, put on the clipboard as text/html beside the Markdown
    tauri.ts         invoke / invokeStreaming: Tauri inside the app,
                     browserBackend.ts in a plain browser
    documents.ts     create / open / save (coalesced) / delete / rename
    settings.ts      load / save the Rust-side settings; each use's service and
                     model (`choiceFor`, with settings from before uses read in;
                     `chatChoice`, with the document's Use Local / Use APIs);
                     is a use ready (`readyFor`)?
    sources.ts       attach PDFs and Zotero works; their text, page by page
    diff/            version-diff's engine and view code (github.com/laffan/
                     verison-diff), ported unchanged: segment, lcs, align,
                     tokens, worddiff (the sentence diff), render, scroll-map,
                     scroll-sync (the two panes kept in step). Only render's
                     empty-side text and an import path differ
    folders.ts       folder sources: pick (Tauri's dialog, or the file input in
                     a browser), list (cached 30 s), a file's text (PDFs through
                     pdf.js), put open files away
    snapshots.ts     Save & reset chat: a conversation put aside, named by the
                     model from how its goal differed; go back, rename, delete
    zoteroHelper.ts  opening a source: in the viewer column, or a work from
                     Zotero in Zotero Helper (a zoterohelper:// link)
    zotero.ts        Zotero items → titles, creators, annotations, notes
    pdf/             pdfjs.ts (loader, assets), text.ts (extraction with page markers),
                     pdfQuote.ts + pdfHighlight.ts (Zotero Helper's quote finder,
                     unchanged)
    ai/              prompts.ts (the guide's instructions), context.ts (building a
                     request), retrieval.ts (BM25 passages for the on-device model),
                     chat.ts (turns and reviews, streaming, offline fallback),
                     reviews.ts (a review's points and titles, its time, the
                     earlier reviews as the reviewer reads them back),
                     reviewThread.ts (talking with the reviewer about a
                     point), access.ts (what the reviewer had of the document:
                     the seen line, its check, the outline of headings),
                     choices.ts (the services and models a use can take, for
                     Settings and the thread's menu),
                     usage.ts (the usage log, by model and by day; a document's
                     cost by service), citations.ts (Zotero Helper's parser,
                     and references to the document), models.ts (online
                     catalog and prices),
                     localModels.ts (the offline catalog and why), questions.ts
                     (the sentences of a reply that ask something, underlined),
                     topics.ts (each reply's topic tag; the conversation's
                     sections, for the history marks), folderContext.ts (a
                     folder's list and open files in a request; the guide's
                     [[load:S:path]] answers, which chat.ts turns into opened
                     files and a second request)
src-tauri/src/
  lib.rs             every command; the opt-in smoke test of the on-device path
  ios.rs             iPad only: the status bar hidden (tao's view controller); the
                     hardware keyboard handed to the page (after Hush)
  state.rs           data dir, HTTP client, settings, stop flags, the local engine
  settings.rs        keys, Zotero library, uses, the on-device model (settings.json);
                     the keys never go back to the frontend (`without_keys`)
  usage.rs           the AI usage log (usage.json)
  folders.rs         a folder source's file list (path, size, date, a text
                     file's first line; hidden files skipped; 4,000 at most) and
                     one of its files, which may not leave the folder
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
   (Chat for a turn, Review for a review; Settings → AI → Uses). A document's
   conversation can be moved off its Chat setting with Use Local / Use APIs under
   the composer (`NudgeDoc.chatService`, read by `chatChoice` in lib/settings.ts):
   Use Local takes the default on-device model; Use APIs takes Chat's online
   choice, else Review's, else the first service with a key at its default model.
   Review keeps its own setting. It switches to the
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
records it (`Review.withSources`, set only when there were sources to leave out).
The reviewer is also given its earlier reviews of the document
(`earlierReviewsBlock` in lib/ai/reviews.ts, `<earlier_reviews>…</earlier_reviews>`),
each point followed by what the writer did with it: marked complete, ignored, being
worked on, or not marked. Its instructions (`REVIEWER`, "EARLIER REVIEWS") have it
say what has been addressed since, check points marked complete against the draft,
and leave ignored points alone unless the draft has made them matter more. They go
in the message with the draft, not the system prompt, so the cached head of the
request stays the same from one review to the next. Online, the newest that fit in
30,000 characters go; on the device, 12% of the budget. It streams into the review bar and is kept in `NudgeDoc.reviews`, not
among the messages. In the guide's history each review is placed by its time among
the messages and passed on as something the writer shared (`REVIEW_SHARED`, role
user), so the guide doesn't take the advice as its own. Its instructions tell it to
leave the choosing of points to the writer. Documents from before reviews had a list
of their own have their review messages moved there when opened (`migrate` in
lib/documents.ts).

## What the reviewer had

`lib/ai/access.ts`. The app knows what it sends a reviewer, but not what the model
read, so the reviewer opens its reply with a line the writer never sees
(`REVIEW_ACCESS` in prompts.ts):

    <<seen first="w1 w2 w3" last="w1 w2 w3">>

`takeSeen` takes it out of the review (`streamingVisible` hides it while it
streams), and `checkAccess` compares it with the document's own first and last
three words (two of three in place will do; the last words are compared from the
end). With that, `Review.access` records what the app sent: the document's words
and how many were left out of its middle (`documentCut` in context.ts keeps the
first 30% and the end of the 60,000 characters a review sends online), and the
sources the reviewer had only part of (cut at their cap, with the last page sent;
no text in the PDF; or, on the device, passages only). `summarizeAccess` turns that
into the foot's "Read all N words" or the **Limited view** notice atop the review.
Reviews from before this have no `access` and show neither.

A review's document also goes with an outline of its Markdown headings and each
section's length (`outlineOf`, when there are two or more), so a reviewer sent only
the start and end can still name the chapters, and one sent everything can find
them.

## Talking with the reviewer

`lib/ai/reviewThread.ts` and `components/chat/ReviewThread.tsx`. Discuss on a point
opens a thread under it; the point being worked on shows its thread too. A thread is
kept in `Review.threads[item]` (`ChatMessage`s, by the point's position, like
`done`). A request (`buildPointChat` in context.ts) is the reviewer's own context
(`REVIEW_DISCUSS` in place of `REVIEWER`, the same goal and sources, per the
review's `withSources`), then the review as the reviewer's reply to the draft it read
(the version kept just before the review, `Review.versionId`), then the thread, the
first message naming the point. When the document has changed since, the latest
message carries it as it now stands. On the device only the latest copy goes.

The model is the latest reply's in the thread, else the review's, else the Review
use's (`defaultChoice`); the menu (`choices.ts`, shared with Settings → AI → Uses)
changes it for the next message, and Ask again sends the last message to whichever is
chosen. It streams through `exchange` in chat.ts like a turn or a review
(`Streaming.kind` "thread", with its review and point), logs as Review, and its cost
counts toward the document's Review cost (`documentCosts`). The guide doesn't see
these threads.

## Compare

`components/compare/` with `lib/diff/` (version-diff, ported) and `lib/versions.ts`.

- **Versions.** `NudgeDoc.versions`, oldest first, each the whole text with when and
  why. One is kept when the document opens (`openDocument`, without touching
  `updatedMs`), just before a review (`reviewDocument`), before an edit once the
  latest is 30 minutes old (`beforeEdit`, in DocumentPane's change handler, so it
  holds the text before the new burst), and by Save version. Never a copy of the
  latest, never empty; a new document's first version waits for one of the first
  three. The first is the original and is never pruned; of the rest the newest 40
  are kept, fewer if they pass 3 million characters together, as they're saved in
  the document's own file.
- **The window.** Left is the other text (`useApp.compare`: the clipboard, or a
  version by id; its menu switches), right is the document now. The clipboard is read
  with `navigator.clipboard.readText`; where that's refused or empty, a paste box
  takes its place. The diff code is plain DOM, so `renderSide` renders into the panes
  and `createScrollSync` keeps them in step, anchored on aligned sentences; hover
  lights a sentence's counterpart (`linkedSentences`). Its colours are tokens of
  their own in `styles/compare.css`.

## The review bar

`components/chat/ReviewBar.tsx`, attached under the goal.

- **The points.** The reviewer is asked for a numbered list, each point opening
  with a bold title. `lib/ai/reviews.ts` splits a review into its opening
  sentences, its points and anything after them, and takes each point's title from
  its bold opening (or its first eight words). A bulleted list is accepted when there
  is no numbered one; a review with neither shows as plain Markdown.
- **Positions.** A point is known by its position in the list: `Review.done` lists
  the completed ones, `Review.ignored` the ignored ones, and `NudgeDoc.working`
  (`{ reviewId, item }`) is the one being worked on. All are saved with the
  document.
- **Work on this and Ignore.** Each open point of the latest review has both, shown
  on hover (always, on touch): Work on this in the accent, Ignore in grey. Ignore
  folds the point to its number and title, marked Ignored, with a Revisit link that
  takes the mark off. The bar's head counts them ("2 of 6 complete · 1 ignored").
- **Two tiers of folding.** The review opens and closes as a whole. Work on this
  narrows the bar to that one point, with Item complete and Stop working, and the
  point folds on its own to a line ("Working on: Evidence"). Item complete adds the
  point to `done` (greyed, with Reopen); Stop working leaves it as it was. Both clear
  `working` and return the bar to the whole review. The fold states are the
  component's own; a document opens with the review folded, and a new review opens
  it.
- **Room.** The chat head is a flex column that gives up height from the review's
  body alone (`.chat-head`, `.review-bar` in chat.css). The body scrolls, and Item
  complete and Stop working sit outside it, so a long point in a narrow or short
  window can't push them out of sight. A body with a thread open may grow to 62vh.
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
model and use on hover. To its right is Use Local; while the conversation is on the
device, the costs give way to the on-device model's name ("On-device: Qwen3.5 4B")
and Use APIs (see "A turn, end to end"). Both are links in
the footer's own colour, told apart by their underline. Without a downloaded model,
Use Local opens Settings → Offline model; without a key, Use APIs opens Settings →
AI.

## Quick find

`editor/quick-find.ts`, Hush's `quick-find.js` in TypeScript, in place of
CodeMirror's search panel (`@codemirror/search` is no longer a dependency).

- **One bar per editor.** It's a view plugin, so it goes with the document. The bar
  is placed in the editor's column (`.doc-editor`, find.css), centred at its top.
  While it's open the column carries `data-finding`, which puts 52 px above the
  first line so the bar doesn't hide it; further down the scroll moves by the same
  amount, so nothing on screen shifts.
- **Searching.** Case is ignored; there is no regular-expression, case or
  whole-word option. Typing selects the first match at or after the selection and
  centres it; the marks (`find-highlight.ts`, `--find-match` and `--find-current`)
  are a StateField that maps through edits. Edits made while the bar is up search
  again on the next frame without moving the caret.
- **Keys.** In the field: Enter, or → with the caret at the end of the field, closes
  the bar and leaves the match selected (Hush's way out); ⇧↩ goes back; Esc closes;
  the Find, Find next and Find previous shortcuts work there too, as rebound. Esc in
  the document also closes it (a high-precedence keymap). With the bar closed,
  Find next / previous step through the last search.
- **Replace.** The chevron opens the replace row; whether it's open outlives the bar.
  Replace all is one transaction (`input.replace.all`), so one undo, and then
  searches again, briefly showing "4 replaced" in the count's place.

## The caret

`editor/caret.ts` and `styles/caret.css`, after Hush's cursor modes
(`block-cursor.js`, `cursor-options.js`, `caret-rest.js`).

- **Shape, colour, animation.** Prefs `caretShape` (line, thick, block,
  underline), `caretColor` (a preset's name, each a `--caret-*` token with light and
  dark values, or a #hex of the writer's own) and `caretAnimation` (blink, pulse,
  none). DocumentPane puts them on the column as `caret-<shape>
  caret-anim-<animation>` and `--caret`. Pulse follows CodeMirror's switch between
  `cm-blink` and `cm-blink2` on each move onto twin keyframes, so it restarts at full
  strength, as Hush's does. Settings → Appearance draws a sample with the same rules.
- **At rest.** `caretRest` marks the editor `data-caret="rest"` when the keyboard is
  elsewhere (listening to the window's focus too, since CodeMirror's `cm-focused`
  can outlive the app being put away). The caret then stays drawn, faded, grey and
  still, but only once the column has `data-placed`: until the writer has placed the
  caret, Add to document goes to the end, and a caret at the start would mislead.

## Clicking back into the document

With the focus elsewhere, scrolling the document and clicking into it used to select
everything from the old caret to the click. CodeMirror's mousedown handler reads the
click's position in the document, focuses the editor, and reads the position under
the pointer again; when they differ it selects between them, as for a drag. Safari
26's WebKit scrolls an editable element on focus even with `preventScroll`, towards
the selection it restores, so the second reading lands elsewhere. CodeMirror turns
`preventScroll` off for Safari 26, but it recognises Safari 26 by `Version/26` in
the user agent, which WKWebView's doesn't have.

`editor/click-focus.ts` focuses the editor itself before CodeMirror handles the
press and puts the scroll back, so CodeMirror finds it focused and reads both
positions from the same layout. For the rest of the press (at most 250 ms) any
scroll of the editor is undone, for a WebKit that scrolls a frame later. Typewriter
mode likewise brings a clicked line to its dashed line only once the button is up
(`typewriter.ts`).

## Selections made by hand

macOS and iPadOS open their menus for a selection (spelling, Look Up, Copy) beside
the selected words, and a right-click there selects the word under the pointer
first. Two things in the writing modes moved the words out from under such a menu:
typewriter mode scrolled every new selection to its line, and focus mode lit the
selected words' sentence, which redraws that text; CodeMirror then sets the
selection again, and on iPad that can send the menu astray.

`editor/hand-selection.ts` tells the two kinds of selection apart. CodeMirror labels
selections made with the keys and with the pointer or a finger alike ("select"), so
it keeps, per editor, when a key was last pressed in it and when the pointer or a
finger last went down there (DOM event observers, which see keys the keymaps take),
and a selection counts as made by hand when the press came later. It also tracks
whether a button or finger is still down; a context menu's opening counts as the
release. With it, typewriter mode doesn't scroll for a selection made by hand, and
on iPad (the `ipados` class) focus mode keeps its dimming as it was for one, until
the writer types, moves with the keys, or taps.

## Typewriter mode

`editor/typewriter.ts`, after Hush's (`plugins/typewriter.js` and its pane line). A
view plugin, in the editor's configuration while the mode is on (a compartment in
editor.ts), so turning the mode off takes everything below away.

- **The line.** A dashed rule in the accent across the document column (`.tw-line`,
  document.css), drawn through the middle of a 7 px strip that can be dragged with
  a mouse, trackpad or finger (pointer events, `touch-action: none`). Where it sits
  is a fraction of the column's height, from 0.15 to 0.85, saved on release
  (`Prefs.typewriterPosition`, 0.5 to begin with).
- **The caret on the line.** After each edit, move with the keys, or return of
  focus, a measure pass scrolls so the foot of the caret's line meets the dashed
  line. A click or tap (by hand, see above) waits until the button or finger is up
  and then 500 ms more, longer than the gap inside a double-click, so that the
  second click lands on the same words, and then scrolls only if the caret was
  placed; a selection made by hand stays where it is. A change of the column's
  size (a ResizeObserver) moves the line and, while the writer is in the text, the
  caret with it.
- **Room at the ends.** `--tw-top` (padding on the scroller: the line's height in
  the column, less the first line and the content's own top padding) and
  `--tw-runway` (padding at the foot of the content, not the scroller, which WebKit
  doesn't count as scrollable) let the first and last lines reach the line. Hush
  adds blank lines to the document for the second; Nudge doesn't touch the
  document.

## Copy as Google Doc

`lib/googleDoc.ts`, Hush's `markdown-to-html.js` and `copy-command.js` in
TypeScript, less Hush's tab markers and Google-comment syntax. The whole document,
%%comments%% left out, becomes a small HTML subset Google Docs keeps on paste:
headings, paragraphs with a 10 pt space after (the blank line between them), nested
lists, block quotes as paragraphs indented 36 pt (Google Docs has no quote style),
code, rules, and inline bold, italics, strikethrough, code, links and
==highlights== (in Google Docs' own yellow). A bulleted and a numbered list next to
each other stay two lists. It goes on the clipboard through `ClipboardItem`, as
text/html with the Markdown as text/plain for places that take only text; where
there is no ClipboardItem, a hidden editable element holding the HTML is selected
and copied.

Pasting goes the other way (`editor/google-doc-paste.ts`, Hush's
`html-to-markdown.js` and `paste-extension.js`, less its comment and tab markers
for sync). Only HTML Google Docs made is converted, known by the
`docs-internal-guid-…` id it puts on every copy; anything else (the conversation,
web pages, Word) pastes as plain text, as CodeMirror does by default. Hush converts
every rich paste. The converter unwraps Google's `<b id="docs-internal-guid-…">`
envelope (which would make everything bold), reads bold, italics, strikethrough and
highlights from the spans' inline styles (the last `background-color` declared, a
plain one ignored), takes paragraphs indented half a level or more as block quotes
(dropping emphasis that covers the whole quoted line, which is the quote style's),
joins Google's one-list-per-item lists by `aria-level`, drops comment markers, and
takes links out of Google's `google.com/url?q=` redirect. The result replaces the
selection as one undo step (`input.paste`).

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
- never draft or rewrite the document's prose, but find passages when asked (in
  the document, the sources or open folder files), quoted exactly as references;
- treat %%comments%% as the writer's planning, and ask about them to help tease
  out where they're going;
- say when an answer is ready to go into the draft;
- bring the sources in, the writer's own annotations first;
- keep its turns short;
- open each reply with a topic tag, for the history marks;
- open a folder's files, when the writer's request points to them, by answering
  with nothing but `[[load:S:path]]` markers (FOLDERS).

## Folder sources

A folder source is read where it is, not copied in. Each request carries its whole
file list (src-tauri/src/folders.rs: path, size, date, a text file's first line),
so a loose request (a subfolder, a theme, a span of dates) can be matched against
it, and the text of only the files the guide has opened. The guide opens files by
answering with `[[load:S:path]]` markers and nothing else. `stream` in
lib/ai/chat.ts catches that answer: the markers are kept out of the streamed text,
the paths are matched to the list (exactly, else ignoring case, else by the end of
the path), recorded on the source (`folder.loaded`, at most 12, oldest dropped),
and the turn is asked again with their text. Two such rounds at most; the reply
that follows is kept as usual. Opened files stay open, in every later request,
until put away from the chip. Online the list is cut at 60,000 characters and the
open files share up to 300,000; on the device the list and open files get 10% and
20% of the budget. Text, Markdown and PDF files can be read (PDFs through pdf.js,
pages run together); other files are listed as unreadable.

## Save & reset chat

Editing the goal offers **Save & reset chat** (the default, ⌘↩) and **Save goal
only**. Save & reset puts the conversation, its reviews and the point being worked
on into a `ChatSnapshot` at the head of `NudgeDoc.snapshots`, and begins a new
conversation from the new goal. The snapshot is named by the conversation's model
(SNAPSHOT_NAMER: two to six words for what the saved goal had that the new one
doesn't, given both goals and the saved conversation's topics), and goes by the
start of its goal until then or if that fails. Going back to a snapshot swaps it
with the open conversation, which is put aside and named the same way. A rename
by hand made while a name is coming keeps the writer's. The document's costs
(`documentCosts`) include the snapshots'.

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
- `documents/<id>.json` (one document, whole, with its kept versions)
- `documents/index.json` (the list; rebuilt if missing)
- `sources/<id>.pdf` and `sources/<id>.text.json` (pages of text)
- `models/*.gguf`

Ids and model file names are checked before they become paths. Writes of a document
go through a temp file and a rename. Saves are coalesced, about 0.7 seconds after the
last change, and flushed when another document opens or the app is put away.

Device preferences (column widths, the conversation and the sources folded or not,
the look, the caret, the modes, spelling, the chat's text size, rebound shortcuts,
custom model URLs, Test's model lists) live in localStorage
(`nudge-prefs`, `nudge-custom-models`, `nudge-ai-models.<service>`).

## Browser preview

`npm run dev` without Tauri runs the interface against `lib/browserBackend.ts`. It
keeps documents and settings in localStorage and PDFs in memory, and its guide is
scripted. With a source attached, the scripted guide cites a real sentence of it, so
citations and the viewer can be exercised. The scripted review quotes the draft's
own words as document references, and opens with the seen line, so the access
check can be exercised. Replies about a review's point come from a short script and
name the model asked for. The scripted replies carry topic tags, so the
history marks show. Replies report the model asked for, so the cost
estimates show. With a folder attached (held in memory, through the file input), a
message that mentions the folder, files or notes is answered with a `[[load:…]]`
for its first file, so the opening round can be exercised; a snapshot is named
"Earlier goal, before the change". Zotero, model lists and downloads say they need the app.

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
- **Panel toggles fire once per press.** ⌘\, ⌘⇧\ and ⌘⇧K are the shortcuts whose
  second firing undoes the first. A repeat, or the same toggle again within 90 ms, is let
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
- Attaching a folder on iPad goes through the dialog plugin's folder picker, which
  has not been tried there; access to a folder outside the app's sandbox may need a
  security-scoped bookmark to survive a restart.
- Opening works in Zotero Helper has been checked in a browser (the link each chip
  and citation makes) but not yet between the two apps on a Mac or an iPad.
