import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeChromeStorage } from './helpers.js';
import { cacheKey, getCached, insertEntry, setCached } from '../src/cache.js';

const base = { url: 'https://a.com/x#top', provider: 'gemini', model: 'm', length: 'short', format: 'bullets' };

test('key ignores the URL fragment but not the other fields', () => {
  assert.equal(cacheKey(base), cacheKey({ ...base, url: 'https://a.com/x#other' }));
  for (const change of [{ url: 'https://a.com/y' }, { provider: 'groq' }, { model: 'n' }, { length: 'medium' }, { format: 'tldr' }]) {
    assert.notEqual(cacheKey(base), cacheKey({ ...base, ...change }));
  }
});

test('selection summaries never collide with page summaries', () => {
  const page = cacheKey(base);
  const sel = cacheKey({ ...base, selection: 'some text' });
  assert.notEqual(page, sel);
  assert.notEqual(sel, cacheKey({ ...base, selection: 'other text' }));
});

test('insertEntry stamps the entry and does not mutate its input', () => {
  const before = {};
  const after = insertEntry(before, 'k', { summary: 's' }, { max: 3, now: 5 });
  assert.deepEqual(before, {});
  assert.deepEqual(after.k, { summary: 's', ts: 5 });
});

test('evicts the oldest entries beyond the max', () => {
  let entries = {};
  for (let i = 1; i <= 5; i++) entries = insertEntry(entries, `k${i}`, { summary: `${i}` }, { max: 3, now: i });
  assert.deepEqual(Object.keys(entries).sort(), ['k3', 'k4', 'k5']);
});

test('overwriting a key refreshes it instead of growing the cache', () => {
  let entries = {};
  entries = insertEntry(entries, 'a', { summary: '1' }, { max: 2, now: 1 });
  entries = insertEntry(entries, 'b', { summary: '2' }, { max: 2, now: 2 });
  entries = insertEntry(entries, 'a', { summary: '3' }, { max: 2, now: 3 });
  assert.deepEqual(Object.keys(entries).sort(), ['a', 'b']);
  assert.equal(entries.a.summary, '3');
  entries = insertEntry(entries, 'c', { summary: '4' }, { max: 2, now: 4 });
  assert.deepEqual(Object.keys(entries).sort(), ['a', 'c']); // b was oldest
});

test('storage wrapper round-trips through chrome.storage.local', async (t) => {
  fakeChromeStorage(t);
  assert.equal(await getCached('k'), null);
  await setCached('k', { summary: 'hi', title: 'T' });
  const hit = await getCached('k');
  assert.equal(hit.summary, 'hi');
  assert.equal(typeof hit.ts, 'number');
});
