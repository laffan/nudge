// The conversation's sections, for the history marks down the left of it
// (components/chat/HistoryMarks.tsx).
//
// The guide opens each reply with a topic tag, [[topic:Audience]]: one to
// three words for what this part of the conversation is about (GUIDE in
// prompts.ts). That costs a few tokens of the reply and no request of its
// own, works the same on the device, and comes from the model that asked
// the question, which knows what it was asking about. The tag stays in the
// stored reply, so the guide sees its earlier tags and keeps to the form;
// it is taken out wherever a reply is shown or copied. Replies in a row
// with the same topic make one section.
//
// A reply without a tag (from before there were tags, or from a model that
// left it off) is labelled here instead, without a model: the most
// distinctive word, or pair of words, of its question and the writer's
// answer to it, words that are rare across the conversation counting for
// more.
import type { ChatMessage } from "../types";

const TAG = /\[\[\s*topic\s*:\s*([^\]\n]{1,80}?)\s*\]\]/i;
const TAGS = /\[\[\s*topic\s*:[^\]\n]{0,80}\]\]\s*/gi;
/** A tag still arriving, at the start of a reply being streamed. */
const PARTIAL = /^\s*\[(?:\[(?:\s*t(?:o(?:p(?:i(?:c(?:\s*:[^\]\n]*\]?)?)?)?)?)?)?)?$/i;

/** A reply as it is shown: its topic tag taken out. */
export function stripTopic(content: string): string {
  if (PARTIAL.test(content)) return "";
  return content.replace(TAGS, "").trimStart();
}

/** The topic a reply's tag names, tidied: no quotes or emphasis, no end
 *  punctuation, at most four words, a capital first. */
export function topicOf(content: string): string | null {
  const m = TAG.exec(content);
  if (!m) return null;
  const words = m[1]
    .replace(/[*_`"“”‘’]/g, "")
    .replace(/[.,;:!?…]+$/, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);
  if (!words.length) return null;
  const label = words.join(" ");
  return label[0].toUpperCase() + label.slice(1);
}

export interface Section {
  /** The section's first message, where a mark scrolls to. */
  first: string;
  /** Its first message of the writer's: where a mark scrolls to while the
   *  guide's replies are hidden (null when it has none yet). */
  firstUser: string | null;
  label: string;
}

/** The conversation in sections: one begins at each reply of the guide's
 *  (and at the writer's first message, should that come before any), and
 *  holds the writer's answers to it. Neighbours with the same label are
 *  one section. */
export function sectionsOf(messages: ChatMessage[]): Section[] {
  interface Group extends Section {
    topic: string | null;
    asked: string;
    said: string;
  }
  const groups: Group[] = [];
  let cur: Group | null = null;
  for (const m of messages) {
    if (m.kind) continue; // the kickoff is the goal card
    if (m.role === "assistant" || !cur) {
      cur = { first: m.id, firstUser: null, label: "", topic: m.role === "assistant" ? topicOf(m.content) : null, asked: "", said: "" };
      groups.push(cur);
    }
    if (m.role === "assistant") cur.asked += ` ${m.content}`;
    else {
      cur.firstUser ??= m.id;
      cur.said += ` ${m.content}`;
    }
  }
  const fallback = keywordLabels(groups);
  const out: Section[] = [];
  groups.forEach((g, i) => {
    const label = g.topic ?? fallback[i];
    const prev = out[out.length - 1];
    if (prev && prev.label.toLowerCase() === label.toLowerCase()) prev.firstUser ??= g.firstUser;
    else out.push({ first: g.first, firstUser: g.firstUser, label });
  });
  return out;
}

// ---- Labels without a tag ----

const STOP = new Set(
  (
    "the and for that with this from have are was were but not you your yours they their them what which when where who whom how why been has had will would could should can about into than then there these those also just more most some such very over only other its our out all any one two may might must being because while after before through between under again each both few own same so too here " +
    "i'm i've you're you've you'd that's what's it's there's let's don't doesn't didn't isn't aren't wasn't won't can't " +
    "think thought want wanted like know say said says tell told make made give get got see seen look feel felt mean means really thing things something anything everything someone kind sort way ways lot good great nice thanks thank sure right well now still even much many first next last new start help need needs try going come take put use used part point question answer mind sense already though rather whether yet ever every perhaps maybe quite enough little less least without within around another others draft document writing write piece reply message"
  ).split(" "),
);

interface Word {
  /** Lower case, a plural's "s" off; empty for a word that doesn't count
   *  (it still keeps two words on either side of it from pairing up). */
  key: string;
  /** As it will read in a label: lower case, unless it was capitalized
   *  mid-sentence (a name) or written in capitals. */
  surface: string;
  sentence: number;
}

function words(text: string): Word[] {
  const out: Word[] = [];
  const clean = text
    .replace(/\[\[[^\]]*(?:\](?!\])[^\]]*)*\]\]/g, " ")
    .replace(/[*_`#>|~]/g, " ");
  clean.split(/(?<=[.!?])\s+|\n+/).forEach((sentence, s) => {
    (sentence.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).forEach((w, i) => {
      const low = w.toLowerCase().replace(/’/g, "'").replace(/'s$/, "");
      if (low.length < 3 || STOP.has(low) || /^\d+$/.test(low)) {
        out.push({ key: "", surface: "", sentence: s });
        return;
      }
      const key = low.length > 4 && low.endsWith("s") && !low.endsWith("ss") ? low.slice(0, -1) : low;
      const name = (i > 0 && /^\p{Lu}/u.test(w)) || (w.length > 1 && w === w.toUpperCase());
      out.push({ key, surface: name ? w : w.toLowerCase(), sentence: s });
    });
  });
  return out;
}

/** The questions a reply asks: what its section is mostly about. */
function questions(reply: string): string {
  return (reply.match(/[^.!?\n]*\?/g) ?? []).join(" ");
}

function keywordLabels(groups: { asked: string; said: string }[]): string[] {
  const bags = groups.map((g) => {
    const asked = stripTopic(g.asked);
    const parts: [Word[], number][] = [
      [words(questions(asked)), 2.5],
      [words(asked), 1],
      [words(g.said), 1.5],
    ];
    return parts;
  });
  const df = new Map<string, number>();
  for (const parts of bags) {
    const seen = new Set(parts.flatMap(([ws]) => ws.map((w) => w.key)).filter(Boolean));
    for (const k of seen) df.set(k, (df.get(k) ?? 0) + 1);
  }
  const n = groups.length;
  return bags.map((parts) => {
    // A word counts once in each part, however often it's repeated there
    // ("week to week"), weighted by the part and by how rare it is in the
    // conversation.
    const score = new Map<string, number>();
    const surface = new Map<string, string>();
    for (const [ws, weight] of parts) {
      for (const key of new Set(ws.map((w) => w.key).filter(Boolean))) {
        score.set(key, (score.get(key) ?? 0) + weight * Math.log(1 + n / (df.get(key) ?? 1)));
      }
      for (const w of ws) if (w.key && !surface.has(w.key)) surface.set(w.key, w.surface);
    }
    let best = "";
    let bestScore = 0;
    for (const [k, s] of score) {
      if (s > bestScore) [best, bestScore] = [surface.get(k)!, s];
    }
    // Neighbouring words, as in "peer review", compete at half their
    // combined score, and more for each time the pair recurs.
    const pairs = new Map<string, { label: string; count: number; score: number }>();
    for (const [ws] of parts) {
      for (let i = 1; i < ws.length; i++) {
        const a = ws[i - 1];
        const b = ws[i];
        if (!a.key || !b.key || a.key === b.key || a.sentence !== b.sentence) continue;
        const id = `${a.key} ${b.key}`;
        const p = pairs.get(id) ?? { label: `${surface.get(a.key)} ${surface.get(b.key)}`, count: 0, score: ((score.get(a.key) ?? 0) + (score.get(b.key) ?? 0)) * 0.5 };
        p.count++;
        pairs.set(id, p);
      }
    }
    for (const p of pairs.values()) {
      const s = p.score * (1 + 0.25 * (p.count - 1));
      if (s > bestScore) [best, bestScore] = [p.label, s];
    }
    return best ? best[0].toUpperCase() + best.slice(1) : "Conversation";
  });
}
