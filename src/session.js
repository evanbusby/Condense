// One "summarize this tab" request, from validation through streaming to caching.
// It talks to the outside world only through `post` and `deps`, so the whole
// flow is unit-testable without a browser (see test/session.test.js).

import { MAX_INPUT_CHARS, MIN_TEXT_CHARS, MSG } from './constants.js';
import { DistillError, ERR, isAbortError, toDistillError } from './errors.js';
import { normalizeWhitespace, isScriptableUrl } from './lib/text.js';
import { cacheKey } from './cache.js';
import { resolveProviderOptions } from './settings.js';
import { planChunks, summarizeText } from './summarizer.js';

/**
 * @param {object} p
 * @param {{tabId:number,length:string,format:string,regenerate?:boolean}} p.request
 * @param {(msg:object)=>void} p.post      send a message to the popup
 * @param {AbortSignal} p.signal
 * @param {object} p.deps  { getTab, extractFromTab, loadSettings, getProvider, cache:{get,set} }
 */
export async function runSession({ request, post, signal, deps }) {
  try {
    await run({ request, post, signal, deps });
  } catch (err) {
    if (isAbortError(err) || signal.aborted) return; // user cancelled: stay silent
    const e = toDistillError(err);
    post({ type: MSG.ERROR, code: e.code, message: e.message });
  }
}

async function run({ request, post, signal, deps }) {
  const { tabId, length, format, regenerate } = request;

  // Fail fast on configuration problems before touching the page.
  const settings = await deps.loadSettings();
  const provider = deps.getProvider(settings.provider);
  const providerOptions = resolveProviderOptions(settings, provider);
  if (provider.needsKey && !providerOptions.apiKey) {
    throw new DistillError(ERR.NO_KEY, `No ${provider.label} API key set. Add one in Settings.`);
  }

  const tab = await deps.getTab(tabId);
  if (!isScriptableUrl(tab.url)) {
    throw new DistillError(
      ERR.RESTRICTED_PAGE,
      "Chrome doesn't let extensions read this kind of page (chrome://, the Web Store, new tab, etc.). Open a regular web page and try again.",
    );
  }

  const page = await deps.extractFromTab(tabId);
  const text = normalizeWhitespace(page.text);
  if (text.length < MIN_TEXT_CHARS) {
    throw new DistillError(
      ERR.NO_TEXT,
      page.isSelection
        ? 'The selected text is too short to summarize.'
        : "This page doesn't have enough readable text to summarize. If the content is still loading, wait a moment and try again.",
    );
  }
  const truncated = text.length > MAX_INPUT_CHARS;
  const input = truncated ? text.slice(0, MAX_INPUT_CHARS) : text;
  const title = (page.title || tab.title || tab.url).trim();

  post({
    type: MSG.META,
    title,
    url: tab.url,
    isSelection: page.isSelection,
    chars: input.length,
    parts: planChunks(input, provider.maxChunkChars),
    truncated,
    provider: provider.label,
    model: providerOptions.model,
  });

  const key = cacheKey({
    url: tab.url,
    provider: provider.id,
    model: providerOptions.model,
    length,
    format,
    selection: page.isSelection ? input : '',
  });

  if (!regenerate) {
    const hit = await deps.cache.get(key);
    if (hit) {
      post({ type: MSG.CACHED, summary: hit.summary });
      return;
    }
  }

  let summary = '';
  const stream = summarizeText({
    provider,
    providerOptions,
    text: input,
    title,
    isSelection: page.isSelection,
    length,
    format,
    signal,
    onProgress: (progress) => post({ type: MSG.PROGRESS, ...progress }),
  });
  for await (const chunk of stream) {
    summary += chunk;
    post({ type: MSG.CHUNK, text: chunk });
  }
  signal.throwIfAborted();

  if (!summary.trim()) {
    throw new DistillError(ERR.UNKNOWN, `${provider.label} returned an empty response. Try again or change the model.`);
  }
  await deps.cache.set(key, { summary, title });
  post({ type: MSG.DONE });
}
