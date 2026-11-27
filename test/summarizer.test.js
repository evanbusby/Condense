import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planChunks, summarizeText } from '../src/summarizer.js';
import { collect } from './helpers.js';

/** A fake provider that records prompts and answers "[n]" for the nth call. */
function fakeProvider(maxChunkChars) {
  const calls = [];
  return {
    calls,
    maxChunkChars,
    async *summarize({ text, options }) {
      calls.push({ text, system: options.system, model: options.model });
      yield `[${calls.length}`;
      yield ']';
    },
  };
}

const run = (provider, text, extra = {}) =>
  collect(summarizeText({ provider, providerOptions: { model: 'm' }, text, length: 'short', format: 'bullets', signal: new AbortController().signal, ...extra }));

test('short text: one streaming request, chunks passed straight through', async () => {
  const p = fakeProvider(1000);
  assert.deepEqual(await run(p, 'small text'), ['[1', ']']);
  assert.equal(p.calls.length, 1);
  assert.equal(p.calls[0].model, 'm');
});

test('long text: map each chunk, then one streamed combine request', async () => {
  const text = Array.from({ length: 6 }, (_, i) => `Paragraph ${i} ${'y'.repeat(30)}`).join('\n\n');
  const p = fakeProvider(100);
  const progress = [];
  const out = await run(p, text, { onProgress: (e) => progress.push(e) });

  const parts = planChunks(text, 100);
  assert.ok(parts > 1);
  assert.equal(p.calls.length, parts + 1);
  assert.match(p.calls[0].text, /part 1 of/);
  const last = p.calls.at(-1);
  assert.match(last.text, /<notes>/);
  assert.ok(last.text.includes('Part 1:\n[1]'), 'combine step receives the collected map outputs');
  // Only the final request is streamed back to the caller.
  assert.deepEqual(out, [`[${parts + 1}`, ']']);
  assert.deepEqual(progress.filter((e) => e.phase === 'map').length, parts);
  assert.deepEqual(progress.at(-1), { phase: 'reduce' });
});

test('intermediate notes that are still too big trigger another map round', async () => {
  // Each note is ~"[n]" so make the provider verbose to force a second round.
  const calls = [];
  const provider = {
    maxChunkChars: 200,
    async *summarize({ text }) {
      calls.push(text);
      yield 'n'.repeat(90);
    },
  };
  const text = Array.from({ length: 8 }, (_, i) => `P${i} ${'z'.repeat(150)}`).join('\n\n');
  await run(provider, text);
  const mapCalls = calls.filter((c) => /part \d+ of/.test(c));
  assert.ok(mapCalls.length > planChunks(text, 200), 'needed more than one map round');
  assert.match(calls.at(-1), /<notes>/);
});

test('an abort mid-map stops further requests', async () => {
  const controller = new AbortController();
  let n = 0;
  const provider = {
    maxChunkChars: 50,
    async *summarize({ signal }) {
      signal.throwIfAborted();
      n++;
      controller.abort();
      yield 'x';
    },
  };
  await assert.rejects(run(provider, 'word '.repeat(100), { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(n, 1);
});

test('planChunks reports 1 for text that fits', () => {
  assert.equal(planChunks('short', 100), 1);
});
