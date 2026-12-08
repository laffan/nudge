// Renders one side of a DiffResult into a container, sentence by sentence,
// keeping the document's own text and whitespace.

const CLASS = { equal: 'eq', edited: 'ed', removed: 'rm', added: 'ad' };

/**
 * @param {HTMLElement} container
 * @param {import('./align.js').DiffResult} result
 * @param {'left' | 'right'} side
 * @returns {HTMLElement[][]} the span(s) for each sentence index
 */
export function renderSide(container, result, side) {
  const doc = result[side];
  const opOf = side === 'left' ? result.leftOp : result.rightOp;
  const els = new Array(doc.sentences.length);
  const frag = document.createDocumentFragment();

  if (doc.sentences.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'Nothing here.';
    frag.append(empty);
  }

  for (const para of doc.paragraphs) {
    const p = document.createElement('p');
    p.className = 'para';
    let cursor = -1;
    for (const si of para.sentences) {
      const s = doc.sentences[si];
      if (cursor >= 0 && s.start > cursor) p.append(doc.text.slice(cursor, s.start));
      cursor = s.end;

      const op = result.ops[opOf[si]];
      const span = document.createElement('span');
      span.className = 's ' + CLASS[op.type] + (op.movedTo !== undefined ? ' mv' : '');
      span.dataset.i = String(si);
      if (op.movedTo !== undefined) span.title = 'Moved';

      if (op.words) {
        const k = (side === 'left' ? op.left : op.right).indexOf(si);
        for (const seg of op.words[side][k]) {
          if (seg.type === 'equal') span.append(seg.text);
          else {
            const w = document.createElement('span');
            w.className = seg.type === 'del' ? 'w-del' : 'w-ins';
            w.textContent = seg.text;
            span.append(w);
          }
        }
      } else {
        span.textContent = s.text;
      }
      els[si] = span;
      p.append(span);
    }
    frag.append(p);
  }

  container.replaceChildren(frag);
  return els;
}

/** Sentence indices on each side that belong with the hovered sentence. */
export function linkedSentences(result, side, index) {
  const opOf = side === 'left' ? result.leftOp : result.rightOp;
  const k = opOf[index];
  if (k < 0) return { left: [], right: [] };
  const op = result.ops[k];
  const left = [...op.left];
  const right = [...op.right];
  if (op.movedTo !== undefined) {
    const other = result.ops[op.movedTo];
    left.push(...other.left);
    right.push(...other.right);
  }
  return { left, right };
}
