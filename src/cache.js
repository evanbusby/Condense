// Summary cache. The pure functions (key + eviction) are separated from the thin
// chrome.storage wrapper so they can be unit-tested without a browser.

import { MAX_CACHE_ENTRIES } from './constants.js';
import { hashString, stripHash } from './lib/text.js';

const STORAGE_KEY = 'cache';

/**
 * Cache key: URL (without #fragment) + provider + model + length + format.
 * A selection summary adds a hash of the selected text so it never collides
 * with the whole-page summary of the same URL.
 */
export function cacheKey({ url, provider, model, length, format, selection }) {
  const scope = selection ? `sel-${hashString(selection)}` : 'page';
  return [stripHash(url), scope, provider, model, length, format].join('|');
}

/**
 * Return a new entries map with `value` stored under `key`, evicting the
 * oldest entries (by `ts`) until at most `max` remain. Does not mutate input.
 */
export function insertEntry(entries, key, value, { max = MAX_CACHE_ENTRIES, now = Date.now() } = {}) {
  const next = { ...entries, [key]: { ...value, ts: now } };
  const keys = Object.keys(next);
  if (keys.length > max) {
    keys
      .sort((a, b) => next[a].ts - next[b].ts)
      .slice(0, keys.length - max)
      .forEach((k) => delete next[k]);
  }
  return next;
}

async function readEntries() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return stored[STORAGE_KEY] ?? {};
}

/** @returns {Promise<{summary:string,title:string,ts:number}|null>} */
export async function getCached(key) {
  const entries = await readEntries();
  return entries[key] ?? null;
}

export async function setCached(key, value) {
  const entries = await readEntries();
  await chrome.storage.local.set({ [STORAGE_KEY]: insertEntry(entries, key, value) });
}
