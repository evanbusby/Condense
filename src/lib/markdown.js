// Minimal, dependency-free Markdown parser for the subset our prompts ask the
// model to produce: paragraphs, "-" / "*" bullets, numbered lists, headings and
// **bold**. It returns plain data (no HTML), and the popup turns that into DOM
// nodes with textContent, so model output can never inject markup.

/** @returns {Array<{type:'p'|'h'|'ul'|'ol', inline?:Array, items?:Array<Array>}>} */
export function parseBlocks(text) {
  const blocks = [];
  let list = null;
  let para = [];

  const flushPara = () => {
    if (para.length) blocks.push({ type: 'p', inline: parseInline(para.join(' ')) });
    para = [];
  };
  const flushList = () => {
    list = null;
  };

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);

    if (bullet || numbered) {
      flushPara();
      const type = bullet ? 'ul' : 'ol';
      if (!list || list.type !== type) {
        list = { type, items: [] };
        blocks.push(list);
      }
      list.items.push(parseInline((bullet || numbered)[1]));
    } else if (heading) {
      flushPara();
      flushList();
      blocks.push({ type: 'h', inline: parseInline(heading[1]) });
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  return blocks;
}

/** Split a line into runs of {text, bold}. An unterminated "**" stays literal (streaming!). */
export function parseInline(text) {
  const runs = [];
  const re = /\*\*([^*]+)\*\*/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) runs.push({ text: text.slice(last, m.index), bold: false });
    runs.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) runs.push({ text: text.slice(last), bold: false });
  return runs;
}
