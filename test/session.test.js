import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSession } from '../src/session.js';
import { MSG } from '../src/constants.js';
import { ERR } from '../src/errors.js';
import { DEFAULT_SETTINGS } from '../src/settings.js';

const LONG_TEXT = 'This is a perfectly reasonable sentence about something. '.repeat(10);

function setup({ settings = {}, signal = new AbortController().signal, tab = { url: 'https://example.com/a', title: 'T' }, page, provider, cache = {} } = {}) {
  const posted = [];
  const store = { ...cache };
  const prov = provider ?? {
    id: 'fake',
    label: 'Fake',
    needsKey: true,
    defaultModel: 'fm',
    maxChunkChars: 10_000,
    summarize: async function* () {
      yield '- one';
      yield '\n- two';
    },
  };
  const deps = {
    loadSettings: async () => ({ ...DEFAULT_SETTINGS, provider: 'fake', keys: { fake: 'k' }, ...settings }),
    getProvider: () => prov,
    getTab: async () => tab,
    extractFromTab: async () => page ?? { title: 'Page', text: LONG_TEXT, isSelection: false },
    cache: { get: async (k) => store[k] ?? null, set: async (k, v) => void (store[k] = v) },
  };
  const run = (request = {}) =>
    runSession({ request: { tabId: 1, length: 'short', format: 'bullets', ...request }, post: (m) => posted.push(m), signal, deps });
  return { posted, store, deps, run, types: () => posted.map((m) => m.type) };
}

test('happy path streams chunks, then caches the result', async () => {
  const s = setup();
  await s.run();
  assert.deepEqual(s.types(), [MSG.META, MSG.CHUNK, MSG.CHUNK, MSG.DONE]);
  assert.equal(s.posted[0].title, 'Page');
  assert.equal(s.posted[0].isSelection, false);
  assert.equal(Object.values(s.store)[0].summary, '- one\n- two');
});

test('second run is served from the cache without calling the provider', async () => {
  const s = setup();
  await s.run();
  s.posted.length = 0;
  await s.run();
  assert.deepEqual(s.types(), [MSG.META, MSG.CACHED]);
  assert.equal(s.posted[1].summary, '- one\n- two');
});

test('regenerate bypasses the cache and overwrites it', async () => {
  const s = setup();
  await s.run();
  s.posted.length = 0;
  await s.run({ regenerate: true });
  assert.deepEqual(s.types(), [MSG.META, MSG.CHUNK, MSG.CHUNK, MSG.DONE]);
});

test('missing API key is reported before the page is read', async () => {
  const s = setup({ settings: { keys: {} } });
  s.deps.extractFromTab = async () => assert.fail('page must not be read without a key');
  await s.run();
  assert.equal(s.posted[0].type, MSG.ERROR);
  assert.equal(s.posted[0].code, ERR.NO_KEY);
});

test('restricted pages get a clear error', async () => {
  for (const url of ['chrome://extensions', 'about:blank', 'chrome-extension://abc/page.html', 'https://chromewebstore.google.com/x']) {
    const s = setup({ tab: { url, title: 'x' } });
    await s.run();
    assert.equal(s.posted[0].code, ERR.RESTRICTED_PAGE, url);
  }
});

test('pages with no usable text are reported gracefully', async () => {
  const s = setup({ page: { title: 'Empty', text: '  \n\n  ', isSelection: false } });
  await s.run();
  assert.equal(s.posted[0].code, ERR.NO_TEXT);
});

test('selection is flagged in meta and cached separately from the page', async () => {
  const sel = { title: 'Page', text: LONG_TEXT, isSelection: true };
  const s = setup({ page: sel });
  await s.run();
  assert.equal(s.posted[0].isSelection, true);
  assert.ok(Object.keys(s.store)[0].includes('sel-'));
});

test('provider errors are forwarded with their code and nothing is cached', async () => {
  const { DistillError } = await import('../src/errors.js');
  const s = setup({
    provider: {
      id: 'fake', label: 'Fake', needsKey: false, defaultModel: 'm', maxChunkChars: 10_000,
      summarize: async function* () {
        yield 'partial';
        throw new DistillError(ERR.RATE_LIMIT, 'slow down');
      },
    },
  });
  await s.run();
  assert.equal(s.posted.at(-1).code, ERR.RATE_LIMIT);
  assert.deepEqual(s.store, {});
});

test('cancelling mid-stream is silent and caches nothing', async () => {
  const controller = new AbortController();
  const s = setup({
    signal: controller.signal,
    provider: {
      id: 'fake', label: 'Fake', needsKey: false, defaultModel: 'm', maxChunkChars: 10_000,
      summarize: async function* ({ signal }) {
        yield 'a';
        controller.abort();
        signal.throwIfAborted();
        yield 'b';
      },
    },
  });
  await s.run();
  assert.deepEqual(s.types(), [MSG.META, MSG.CHUNK]);
  assert.deepEqual(s.store, {});
});
