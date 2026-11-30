// Service worker: owns all LLM traffic.
//
// Why here and not in the popup? The popup is destroyed the instant it loses
// focus, which would kill an in-flight request; the service worker also holds
// the API keys, so the popup UI never needs them. We still tie the request's
// lifetime to the popup's port: closing the popup disconnects the port and
// aborts the request, so we never burn free-tier quota on a result nobody sees.
//
// Messaging is one long-lived port per request (see MSG in constants.js):
//   popup -> worker : SUMMARIZE {tabId,length,format,regenerate} | CANCEL | PING
//   worker -> popup : META, PROGRESS, CHUNK, CACHED, DONE, ERROR
// A port (rather than runtime.sendMessage) gives ordered streaming for free.

import { getCached, setCached } from './cache.js';
import { EXTRACTION_FILES, MSG, PORT_NAME } from './constants.js';
import { DistillError, ERR } from './errors.js';
import { getProvider } from './providers/index.js';
import { runSession } from './session.js';
import { loadSettings } from './settings.js';

const deps = {
  loadSettings,
  getProvider,
  cache: { get: getCached, set: setCached },
  getTab: (tabId) => chrome.tabs.get(tabId),
  extractFromTab,
};

/** Inject the extractor into the tab and return { title, text, isSelection }. */
async function extractFromTab(tabId) {
  let results;
  try {
    results = await chrome.scripting.executeScript({ target: { tabId }, files: EXTRACTION_FILES });
  } catch (err) {
    throw new DistillError(
      ERR.RESTRICTED_PAGE,
      `Distill can't read this page (${err.message}). For local files, enable "Allow access to file URLs" for the extension.`,
    );
  }
  const result = results?.[0]?.result;
  if (!result) throw new DistillError(ERR.NO_TEXT, "Couldn't read any text from this page.");
  return result;
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return;
  const controller = new AbortController();
  let started = false;

  const post = (msg) => {
    try {
      port.postMessage(msg);
    } catch {
      controller.abort(); // popup went away between chunks
    }
  };

  port.onMessage.addListener((msg) => {
    if (msg.type === MSG.CANCEL) {
      controller.abort();
    } else if (msg.type === MSG.SUMMARIZE && !started) {
      started = true;
      runSession({ request: msg, post, signal: controller.signal, deps });
    }
    // MSG.PING needs no handling: receiving the event resets the worker's idle timer.
  });
  port.onDisconnect.addListener(() => controller.abort());
});
