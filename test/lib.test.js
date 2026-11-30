import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashString, isScriptableUrl, normalizeWhitespace, stripHash } from '../src/lib/text.js';
import { parseBlocks, parseInline } from '../src/lib/markdown.js';
import { maskKey, resolveProviderOptions, sanitizePrefs } from '../src/settings.js';

test('normalizeWhitespace collapses spaces, blank lines and nbsp', () => {
  assert.equal(normalizeWhitespace('  a \t b  c \r\n\r\n\r\n\r\n d  \n'), 'a b c\n\nd');
  assert.equal(normalizeWhitespace(undefined), '');
});

test('stripHash / hashString / isScriptableUrl', () => {
  assert.equal(stripHash('https://a.com/p?q=1#frag'), 'https://a.com/p?q=1');
  assert.equal(hashString('abc'), hashString('abc'));
  assert.notEqual(hashString('abc'), hashString('abd'));
  assert.ok(isScriptableUrl('https://example.com'));
  assert.ok(isScriptableUrl('file:///tmp/x.html'));
  for (const bad of ['chrome://settings', 'about:blank', 'view-source:https://a.com', '', undefined, 'not a url']) {
    assert.ok(!isScriptableUrl(bad), String(bad));
  }
});

test('parseInline handles bold and leaves unterminated markers literal', () => {
  assert.deepEqual(parseInline('a **b** c'), [{ text: 'a ', bold: false }, { text: 'b', bold: true }, { text: ' c', bold: false }]);
  assert.deepEqual(parseInline('half **open'), [{ text: 'half **open', bold: false }]);
});

test('parseBlocks builds paragraphs, lists and headings, never HTML', () => {
  const blocks = parseBlocks('**TL;DR:** hi\n\n**Key takeaways**\n- one\n- <b>two</b>\n* three\n\n1. first\n2. second\n\n## Head');
  assert.deepEqual(blocks.map((b) => b.type), ['p', 'p', 'ul', 'ol', 'h']);
  assert.equal(blocks[2].items.length, 3);
  assert.equal(blocks[2].items[1][0].text, '<b>two</b>'); // stays literal text
  assert.equal(blocks[3].items.length, 2);
});

test('maskKey never reveals more than the last 4 characters', () => {
  assert.equal(maskKey(''), '');
  assert.equal(maskKey('short'), '••••');
  const masked = maskKey('AIzaSyABCDEFGHIJKLMNOP1234');
  assert.ok(masked.endsWith('1234') && !masked.includes('AIza'));
});

test('resolveProviderOptions falls back to provider defaults', () => {
  const provider = { id: 'groq', defaultModel: 'dm' };
  assert.deepEqual(resolveProviderOptions({ models: {}, keys: {}, ollamaUrl: '' }, provider), { model: 'dm', apiKey: '', baseUrl: 'http://localhost:11434' });
  const custom = resolveProviderOptions({ models: { groq: ' x ' }, keys: { groq: ' k ' }, ollamaUrl: 'http://127.0.0.1:1' }, provider);
  assert.deepEqual(custom, { model: 'x', apiKey: 'k', baseUrl: 'http://127.0.0.1:1' });
});

test('sanitizePrefs rejects unknown and inherited values', () => {
  assert.deepEqual(sanitizePrefs({ length: 'toString', format: 'nope' }), { length: 'medium', format: 'bullets' });
  assert.deepEqual(sanitizePrefs({ length: 'short', format: 'tldr' }), { length: 'short', format: 'tldr' });
  assert.deepEqual(sanitizePrefs(), { length: 'medium', format: 'bullets' });
});
