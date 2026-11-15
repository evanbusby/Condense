// Pure text chunking for map-reduce summarization. No browser APIs.
//
// Budgets are expressed in characters (roughly 4 chars per token for English),
// which avoids shipping a tokenizer and is accurate enough for a safety margin.

const SENTENCE_BREAK = /(?<=[.!?])\s+/;

/**
 * Split `text` into chunks of at most `maxChars` characters, preferring to
 * break on paragraph boundaries, then sentence boundaries, then whitespace,
 * and only as a last resort in the middle of a word.
 */
export function chunkText(text, { maxChars }) {
  if (!Number.isFinite(maxChars) || maxChars < 1) {
    throw new RangeError('maxChars must be a positive number');
  }
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  // Break the text into the smallest "atoms" that are each <= maxChars,
  // then pack atoms greedily into chunks.
  const atoms = [];
  for (const paragraph of trimmed.split(/\n{2,}/)) {
    const p = paragraph.trim();
    if (!p) continue;
    if (p.length <= maxChars) {
      atoms.push({ text: p, sep: '\n\n' });
      continue;
    }
    for (const sentence of p.split(SENTENCE_BREAK)) {
      for (const piece of hardSplit(sentence, maxChars)) {
        atoms.push({ text: piece, sep: ' ' });
      }
    }
  }

  const chunks = [];
  let current = '';
  for (const atom of atoms) {
    if (!current) {
      current = atom.text;
    } else if (current.length + atom.sep.length + atom.text.length <= maxChars) {
      current += atom.sep + atom.text;
    } else {
      chunks.push(current);
      current = atom.text;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Split an oversized string at whitespace where possible. */
function hardSplit(str, maxChars) {
  if (str.length <= maxChars) return [str];
  const pieces = [];
  let rest = str;
  while (rest.length > maxChars) {
    let cut = rest.lastIndexOf(' ', maxChars);
    if (cut < maxChars / 2) cut = maxChars; // no sensible space: split mid-word
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) pieces.push(rest);
  return pieces;
}
