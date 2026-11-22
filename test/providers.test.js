import { test } from 'node:test';
import assert from 'node:assert/strict';
import gemini, { parseGeminiStream } from '../src/providers/gemini.js';
import groq, { parseGroqStream } from '../src/providers/groq.js';
import ollama, { parseOllamaStream } from '../src/providers/ollama.js';
import { getProvider, listProviders, testConnection } from '../src/providers/index.js';
import { readLines } from '../src/providers/stream.js';
import { ERR } from '../src/errors.js';
import { collect, mockFetch, streamOf } from './helpers.js';

const opts = { model: 'm', apiKey: 'SECRET-KEY-123', baseUrl: 'http://localhost:11434', system: 'sys' };

test('readLines reassembles lines split across chunks and handles CRLF', async () => {
  const lines = await collect(readLines(streamOf('ab', 'c\r\nde', 'f\n\nlast')));
  assert.deepEqual(lines, ['abc', 'def', '', 'last']);
});

test('readLines handles a multi-byte character split across chunks', async () => {
  const bytes = new TextEncoder().encode('héllo\n');
  const body = new ReadableStream({
    start(c) {
      c.enqueue(bytes.slice(0, 2)); // splits the 2-byte "é"
      c.enqueue(bytes.slice(2));
      c.close();
    },
  });
  assert.deepEqual(await collect(readLines(body)), ['héllo']);
});

// ---------- Gemini ----------

const geminiEvent = (text) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`;

test('gemini: parses SSE events into text chunks', async () => {
  const body = streamOf(geminiEvent('Hel'), geminiEvent('lo'), 'data: {"candidates":[{"finishReason":"STOP"}]}\n\n');
  assert.deepEqual(await collect(parseGeminiStream(body)), ['Hel', 'lo']);
});

test('gemini: tolerates events split mid-line', async () => {
  const ev = geminiEvent('split');
  assert.deepEqual(await collect(parseGeminiStream(streamOf(ev.slice(0, 20), ev.slice(20)))), ['split']);
});

test('gemini: surfaces blocked prompts', async () => {
  const body = streamOf('data: {"promptFeedback":{"blockReason":"SAFETY"}}\n\n');
  await assert.rejects(collect(parseGeminiStream(body)), { code: ERR.BLOCKED });
});

test('gemini: sends key in a header (not the URL) and the system prompt', async (t) => {
  const calls = mockFetch(t, { stream: streamOf(geminiEvent('ok')) });
  assert.deepEqual(await collect(gemini.summarize({ text: 'hi', options: opts })), ['ok']);
  assert.ok(!calls[0].url.includes('SECRET'));
  assert.equal(calls[0].init.headers['x-goog-api-key'], 'SECRET-KEY-123');
  assert.match(calls[0].url, /models\/m:streamGenerateContent\?alt=sse$/);
  assert.equal(calls[0].body.systemInstruction.parts[0].text, 'sys');
});

test('gemini: missing key fails before any request', async (t) => {
  const calls = mockFetch(t);
  await assert.rejects(collect(gemini.summarize({ text: 'hi', options: { ...opts, apiKey: '' } })), { code: ERR.NO_KEY });
  assert.equal(calls.length, 0);
});

test('gemini: a 400 "API key not valid" maps to INVALID_KEY', async (t) => {
  mockFetch(t, { status: 400, body: JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }) });
  await assert.rejects(collect(gemini.summarize({ text: 'hi', options: opts })), { code: ERR.INVALID_KEY });
});

// ---------- Groq ----------

const groqEvent = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;

test('groq: parses deltas, ignores role-only deltas, stops at [DONE]', async () => {
  const body = streamOf(
    'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n',
    groqEvent('A'),
    groqEvent('B'),
    'data: [DONE]\n\n',
    groqEvent('ignored'),
  );
  assert.deepEqual(await collect(parseGroqStream(body)), ['A', 'B']);
});

test('groq: sends bearer auth and OpenAI-style messages', async (t) => {
  const calls = mockFetch(t, { stream: streamOf(groqEvent('x'), 'data: [DONE]\n\n') });
  await collect(groq.summarize({ text: 'hi', options: opts }));
  assert.equal(calls[0].init.headers.Authorization, 'Bearer SECRET-KEY-123');
  assert.equal(calls[0].body.stream, true);
  assert.deepEqual(calls[0].body.messages.map((m) => m.role), ['system', 'user']);
});

test('groq: 401 -> INVALID_KEY, 429 -> RATE_LIMIT, 503 -> SERVER', async (t) => {
  for (const [status, code] of [[401, ERR.INVALID_KEY], [429, ERR.RATE_LIMIT], [503, ERR.SERVER]]) {
    t.mock.restoreAll();
    mockFetch(t, { status, body: '{"error":{"message":"nope"}}' });
    await assert.rejects(collect(groq.summarize({ text: 'hi', options: opts })), { code });
  }
});

test('error messages never echo the API key', async (t) => {
  mockFetch(t, { status: 401, body: '{"error":{"message":"bad key SECRET-KEY-123"}}' });
  await assert.rejects(collect(groq.summarize({ text: 'hi', options: opts })), (err) => {
    assert.ok(!err.message.includes('SECRET-KEY-123'));
    return true;
  });
});

test('network failure maps to NETWORK', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Failed to fetch');
  });
  await assert.rejects(collect(groq.summarize({ text: 'hi', options: opts })), { code: ERR.NETWORK });
});

test('aborts propagate as AbortError, not as network errors', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new DOMException('aborted', 'AbortError');
  });
  await assert.rejects(collect(groq.summarize({ text: 'hi', options: opts })), { name: 'AbortError' });
});

// ---------- Ollama ----------

const ndjson = (...objs) => objs.map((o) => JSON.stringify(o) + '\n');

test('ollama: parses NDJSON and stops at done', async () => {
  const lines = ndjson({ message: { content: 'He' } }, { message: { content: 'llo' } }, { message: { content: '' }, done: true });
  assert.deepEqual(await collect(parseOllamaStream(streamOf(...lines))), ['He', 'llo']);
});

test('ollama: handles NDJSON lines split across chunks', async () => {
  const line = JSON.stringify({ message: { content: 'abc' } }) + '\n';
  assert.deepEqual(await collect(parseOllamaStream(streamOf(line.slice(0, 7), line.slice(7)))), ['abc']);
});

test('ollama: in-stream error objects are thrown', async () => {
  await assert.rejects(collect(parseOllamaStream(streamOf(...ndjson({ error: 'model crashed' })))), /model crashed/);
});

test('ollama: posts to /api/chat on the configured origin', async (t) => {
  const calls = mockFetch(t, { stream: streamOf(...ndjson({ message: { content: 'x' }, done: true })) });
  await collect(ollama.summarize({ text: 'hi', options: { ...opts, baseUrl: 'http://127.0.0.1:9999/' } }));
  assert.equal(calls[0].url, 'http://127.0.0.1:9999/api/chat');
  assert.equal(calls[0].body.options.num_ctx, 8192);
  assert.ok(!('Authorization' in calls[0].init.headers));
});

test('ollama: 403 explains OLLAMA_ORIGINS', async (t) => {
  mockFetch(t, { status: 403, body: '' });
  await assert.rejects(collect(ollama.summarize({ text: 'hi', options: opts })), (err) => {
    assert.equal(err.code, ERR.OLLAMA_CORS);
    assert.match(err.message, /OLLAMA_ORIGINS/);
    return true;
  });
});

test('ollama: unreachable server says Ollama is not running and mentions OLLAMA_ORIGINS', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Failed to fetch');
  });
  await assert.rejects(collect(ollama.summarize({ text: 'hi', options: opts })), (err) => {
    assert.equal(err.code, ERR.OLLAMA_DOWN);
    assert.match(err.message, /running/);
    assert.match(err.message, /OLLAMA_ORIGINS/);
    return true;
  });
});

test('ollama: unknown model suggests ollama pull', async (t) => {
  mockFetch(t, { status: 404, body: '{"error":"model not found"}' });
  await assert.rejects(collect(ollama.summarize({ text: 'hi', options: opts })), /ollama pull m/);
});

test('ollama: rejects non-loopback URLs with a clear message', async () => {
  await assert.rejects(collect(ollama.summarize({ text: 'hi', options: { ...opts, baseUrl: 'http://example.com:11434' } })), { code: ERR.BAD_CONFIG });
  await assert.rejects(collect(ollama.summarize({ text: 'hi', options: { ...opts, baseUrl: 'not a url' } })), { code: ERR.BAD_CONFIG });
});

// ---------- registry ----------

test('registry exposes every provider with the full interface', () => {
  assert.deepEqual(listProviders().map((p) => p.id), ['gemini', 'groq', 'ollama']);
  for (const p of listProviders()) {
    assert.equal(typeof p.label, 'string');
    assert.equal(typeof p.defaultModel, 'string');
    assert.equal(typeof p.summarize, 'function');
    assert.ok(p.maxChunkChars > 1000);
  }
  assert.equal(getProvider('groq'), groq);
  assert.throws(() => getProvider('nope'), { code: ERR.BAD_CONFIG });
});

test('testConnection resolves on the first token and fails with a useful error otherwise', async (t) => {
  mockFetch(t, { stream: streamOf(groqEvent('OK'), 'data: [DONE]\n\n') });
  await testConnection(groq, opts);

  t.mock.restoreAll();
  mockFetch(t, { status: 401, body: '{}' });
  await assert.rejects(testConnection(groq, opts), { code: ERR.INVALID_KEY });
});
