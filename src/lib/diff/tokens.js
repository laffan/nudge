// Word-level tokenization shared by the similarity measure and the word diff.

// Words (letters/digits, with inner apostrophes or hyphens), runs of
// whitespace, and single punctuation marks.
const TOKEN = /\s+|[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu;

/** Every token, including whitespace and punctuation, in order. */
export function tokenize(text) {
  return text.match(TOKEN) ?? [];
}

const WORD = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

/** Lowercased words only, used for measuring similarity. */
export function words(text) {
  return (text.toLowerCase().replace(/’/g, "'").match(WORD) ?? []);
}

export function isSpace(tok) {
  return /^\s+$/.test(tok);
}
