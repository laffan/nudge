// Public entry point of the diff engine. Pure functions, no DOM: usable from
// the browser, Node (tests) or a Tauri webview alike.

export { diffDocuments, alignSentences, DEFAULT_OPTIONS } from './align.js';
export { segment, sentenceKey } from './segment.js';
export { diffWords } from './worddiff.js';
