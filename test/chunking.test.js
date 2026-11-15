import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkText } from '../src/lib/chunking.js';

test('returns a single chunk when text fits', () => {
  assert.deepEqual(chunkText('hello world', { maxChars: 100 }), ['hello world']);
});

test('returns no chunks for blank input', () => {
  assert.deepEqual(chunkText('  \n\n ', { maxChars: 10 }), []);
});

test('rejects invalid budgets', () => {
  assert.throws(() => chunkText('x', { maxChars: 0 }), RangeError);
  assert.throws(() => chunkText('x', { maxChars: NaN }), RangeError);
});

test('packs paragraphs without exceeding the budget', () => {
  const paras = Array.from({ length: 10 }, (_, i) => `Paragraph ${i} ${'x'.repeat(40)}`);
  const chunks = chunkText(paras.join('\n\n'), { maxChars: 120 });
  assert.ok(chunks.length > 1);
  for (const c of chunks) assert.ok(c.length <= 120, `chunk too long: ${c.length}`);
  // Nothing lost and order preserved.
  assert.equal(chunks.join('\n\n'), paras.join('\n\n'));
});

test('splits an oversized paragraph on sentence boundaries', () => {
  const sentences = Array.from({ length: 8 }, (_, i) => `Sentence number ${i} is here.`);
  const chunks = chunkText(sentences.join(' '), { maxChars: 70 });
  for (const c of chunks) {
    assert.ok(c.length <= 70);
    assert.ok(c.endsWith('.'), `chunk should end at a sentence: "${c}"`);
  }
  assert.equal(chunks.join(' '), sentences.join(' '));
});

test('hard-splits text with no natural boundaries', () => {
  const chunks = chunkText('a'.repeat(250), { maxChars: 100 });
  assert.deepEqual(chunks.map((c) => c.length), [100, 100, 50]);
});

test('prefers whitespace when hard-splitting a long sentence', () => {
  const words = Array.from({ length: 30 }, () => 'word').join(' '); // 149 chars, no punctuation
  const chunks = chunkText(words, { maxChars: 50 });
  for (const c of chunks) {
    assert.ok(c.length <= 50);
    assert.ok(!c.startsWith('ord') && !c.endsWith('wor'), `split mid-word: "${c}"`);
  }
  assert.equal(chunks.join(' '), words);
});
