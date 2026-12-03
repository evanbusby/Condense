// Popup UI. It never sees API keys or talks to an LLM: it sends one request to
// the service worker over a port and renders whatever streams back.

import { MSG, PORT_NAME } from '../constants.js';
import { isScriptableUrl } from '../lib/text.js';
import { parseBlocks } from '../lib/markdown.js';
import { FORMATS, LENGTHS } from '../prompts.js';
import { loadPrefs, loadSettings, savePrefs } from '../settings.js';
import { getProvider } from '../providers/index.js';

const $ = (id) => document.getElementById(id);
const els = {
  title: $('page-title'),
  meta: $('page-meta'),
  length: $('length'),
  format: $('format'),
  summarize: $('summarize'),
  cancel: $('cancel'),
  status: $('status'),
  error: $('error'),
  errorText: $('error-text'),
  errorSettings: $('error-settings'),
  resultWrap: $('result-wrap'),
  result: $('result'),
  copy: $('copy'),
  regenerate: $('regenerate'),
  provider: $('provider'),
  settings: $('settings'),
};

// The worker is killed after ~30s without events, and a slow local model can be
// silent for longer than that while it loads. Any port message resets its timer.
const KEEPALIVE_MS = 20_000;

let tab = null;
let lastMeta = {};
let port = null;
let keepalive = null;
let summary = '';
let renderQueued = false;

// ---------- rendering ----------

/** `idle` hides the spinner for final messages such as "Cancelled." */
function setStatus(text, { idle = false } = {}) {
  els.status.hidden = !text;
  els.status.textContent = text ?? '';
  els.status.classList.toggle('idle', idle);
}

function showError(message, code) {
  els.error.hidden = false;
  els.errorText.textContent = message;
  const needsSettings = ['NO_KEY', 'INVALID_KEY', 'MODEL_NOT_FOUND', 'BAD_CONFIG'].includes(code);
  els.errorSettings.hidden = !needsSettings;
}

function setBusy(busy) {
  els.summarize.hidden = busy;
  els.cancel.hidden = !busy;
  els.length.disabled = busy;
  els.format.disabled = busy;
  els.copy.disabled = busy;
  els.regenerate.disabled = busy;
}

function setMeta(info) {
  lastMeta = info;
  const { isSelection, parts, truncated, cached } = info;
  els.meta.replaceChildren();
  const add = (text, badge) => {
    const span = document.createElement('span');
    if (badge) span.className = 'badge';
    span.textContent = text;
    els.meta.append(span);
  };
  if (isSelection) add('Selected text', true);
  if (cached) add('Cached', true);
  if (parts > 1) add(`Long page: ${parts} parts`);
  if (truncated) add('Very long: only the first part was used');
  els.meta.hidden = !els.meta.hasChildNodes();
}

/** Re-render the markdown at most once per frame while chunks stream in. */
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderSummary();
  });
}

function renderSummary() {
  els.resultWrap.hidden = !summary;
  els.result.replaceChildren(...parseBlocks(summary).map(blockToNode));
}

function blockToNode(block) {
  if (block.type === 'ul' || block.type === 'ol') {
    const list = document.createElement(block.type);
    for (const item of block.items) {
      const li = document.createElement('li');
      li.append(...inlineToNodes(item));
      list.append(li);
    }
    return list;
  }
  const el = document.createElement(block.type === 'h' ? 'h4' : 'p');
  el.append(...inlineToNodes(block.inline));
  return el;
}

function inlineToNodes(runs) {
  return runs.map((run) => {
    if (!run.bold) return document.createTextNode(run.text);
    const strong = document.createElement('strong');
    strong.textContent = run.text;
    return strong;
  });
}

// ---------- talking to the service worker ----------

function start({ regenerate }) {
  stopPort();
  summary = '';
  renderSummary();
  els.error.hidden = true;
  setMeta({});
  setBusy(true);
  setStatus('Reading page…');

  let finished = false;
  const finish = () => {
    finished = true;
    setBusy(false);
    setStatus('');
    stopPort();
  };

  port = chrome.runtime.connect({ name: PORT_NAME });
  keepalive = setInterval(() => port?.postMessage({ type: MSG.PING }), KEEPALIVE_MS);

  port.onMessage.addListener((msg) => {
    switch (msg.type) {
      case MSG.META:
        els.title.textContent = msg.title;
        setMeta(msg);
        setStatus(msg.parts > 1 ? `Summarizing part 1 of ${msg.parts}…` : 'Waiting for the model…');
        els.provider.textContent = `${msg.provider} · ${msg.model}`;
        break;
      case MSG.PROGRESS:
        setStatus(msg.phase === 'map' ? `Summarizing part ${msg.done + 1} of ${msg.total}…` : 'Combining notes…');
        break;
      case MSG.CHUNK:
        setStatus('Writing…');
        summary += msg.text;
        scheduleRender();
        break;
      case MSG.CACHED:
        summary = msg.summary;
        renderSummary();
        setMeta({ ...lastMeta, cached: true });
        finish();
        break;
      case MSG.DONE:
        renderSummary();
        finish();
        break;
      case MSG.ERROR:
        renderSummary();
        showError(msg.message, msg.code);
        finish();
        break;
    }
  });

  port.onDisconnect.addListener(() => {
    if (finished) return;
    showError('Lost connection to the background service. Please try again.');
    finish();
  });

  port.postMessage({ type: MSG.SUMMARIZE, tabId: tab.id, length: els.length.value, format: els.format.value, regenerate });
}

function stopPort() {
  clearInterval(keepalive);
  keepalive = null;
  const p = port;
  port = null;
  p?.disconnect();
}

// ---------- events ----------

els.summarize.addEventListener('click', () => start({ regenerate: false }));
els.regenerate.addEventListener('click', () => start({ regenerate: true }));

els.cancel.addEventListener('click', () => {
  port?.postMessage({ type: MSG.CANCEL });
  stopPort();
  setBusy(false);
  renderSummary();
  setStatus('Cancelled.', { idle: true });
});

els.copy.addEventListener('click', async () => {
  await navigator.clipboard.writeText(summary);
  els.copy.textContent = 'Copied!';
  setTimeout(() => (els.copy.textContent = 'Copy summary'), 1500);
});

const openSettings = () => chrome.runtime.openOptionsPage();
els.settings.addEventListener('click', openSettings);
els.errorSettings.addEventListener('click', openSettings);
els.provider.addEventListener('click', openSettings);

for (const select of [els.length, els.format]) {
  select.addEventListener('change', () => savePrefs({ length: els.length.value, format: els.format.value }));
}

// Closing the popup disconnects the port, which aborts the request in the worker.
window.addEventListener('pagehide', stopPort);

// ---------- init ----------

function fillSelect(select, options, value) {
  select.replaceChildren(
    ...Object.entries(options).map(([key, { label }]) => new Option(label, key, false, key === value)),
  );
}

/** Is any text selected on the page? Lets the UI say what will be summarized. */
async function detectSelection(tabId) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => Boolean(window.getSelection()?.toString().trim()),
    });
    return result === true;
  } catch {
    return false;
  }
}

async function init() {
  const [prefs, settings] = await Promise.all([loadPrefs(), loadSettings()]);
  fillSelect(els.length, LENGTHS, prefs.length);
  fillSelect(els.format, FORMATS, prefs.format);

  try {
    const provider = getProvider(settings.provider);
    const model = settings.models[provider.id]?.trim() || provider.defaultModel;
    els.provider.textContent = `${provider.label} · ${model}`;
  } catch {
    els.provider.textContent = 'No provider selected';
  }

  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  els.title.textContent = tab?.title || tab?.url || 'No active tab';

  if (!tab || !isScriptableUrl(tab.url)) {
    els.summarize.disabled = true;
    showError("Chrome doesn't let extensions read this kind of page. Open a regular web page and try again.");
    return;
  }

  if (await detectSelection(tab.id)) {
    els.summarize.textContent = 'Summarize selection';
    setMeta({ isSelection: true });
  }
}

init();
