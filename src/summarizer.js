// Orchestrates one summarization: single request when the text fits the
// provider's budget, otherwise map-reduce (summarize chunks, then summarize the
// summaries). The provider is injected, so this is testable with a fake one.

import { MAX_REDUCE_ROUNDS } from './constants.js';
import { chunkText } from './lib/chunking.js';
import { buildPrompt } from './prompts.js';

/** How many requests the map step will need for `text` (1 means no map-reduce). */
export function planChunks(text, maxChunkChars) {
  return text.length <= maxChunkChars ? 1 : chunkText(text, { maxChars: maxChunkChars }).length;
}

/**
 * Async generator yielding the text of the final summary as it streams.
 * Intermediate (map) results are collected silently; `onProgress` reports them.
 *
 * @param {object} p
 * @param {object} p.provider
 * @param {object} p.providerOptions  { model, apiKey, baseUrl }
 * @param {string} p.text
 * @param {string} [p.title]
 * @param {boolean} [p.isSelection]
 * @param {string} p.length
 * @param {string} p.format
 * @param {AbortSignal} p.signal
 * @param {(p:{phase:'map'|'reduce', done?:number, total?:number})=>void} [p.onProgress]
 */
export async function* summarizeText({
  provider,
  providerOptions,
  text,
  title,
  isSelection,
  length,
  format,
  signal,
  onProgress = () => {},
}) {
  const run = (prompt) =>
    provider.summarize({
      text: prompt.user,
      options: { ...providerOptions, system: prompt.system },
      signal,
    });
  const style = { title, isSelection, length, format };
  const budget = provider.maxChunkChars;

  if (text.length <= budget) {
    yield* run(buildPrompt({ ...style, stage: 'single', text }));
    return;
  }

  let parts = chunkText(text, { maxChars: budget });
  let combined = '';
  for (let round = 0; ; round++) {
    const notes = [];
    for (let i = 0; i < parts.length; i++) {
      onProgress({ phase: 'map', done: i, total: parts.length });
      notes.push(await collect(run(buildPrompt({ ...style, stage: 'chunk', text: parts[i], part: i + 1, totalParts: parts.length }))));
    }
    combined = notes.map((n, i) => `Part ${i + 1}:\n${n}`).join('\n\n');
    // If the notes still don't fit in one request, run another map round over them.
    if (combined.length <= budget || round + 1 >= MAX_REDUCE_ROUNDS) break;
    parts = chunkText(combined, { maxChars: budget });
  }

  onProgress({ phase: 'reduce' });
  yield* run(buildPrompt({ ...style, stage: 'combine', text: combined }));
}

async function collect(stream) {
  let out = '';
  for await (const chunk of stream) out += chunk;
  return out.trim();
}
