// Settings live in chrome.storage.local (never sync: API keys must not leave the
// machine). Two separate records so the popup (length/format) and the options
// page (providers/keys) can't overwrite each other's fields.

import { DEFAULT_FORMAT, DEFAULT_LENGTH, FORMATS, LENGTHS } from './prompts.js';

export const DEFAULT_OLLAMA_URL = 'http://localhost:11434';

const SETTINGS_KEY = 'settings';
const PREFS_KEY = 'prefs';

export const DEFAULT_SETTINGS = {
  provider: 'gemini',
  models: {}, // providerId -> model name (blank = provider default)
  keys: {}, // providerId -> API key
  ollamaUrl: DEFAULT_OLLAMA_URL,
};

export async function loadSettings() {
  const stored = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    models: { ...stored.models },
    keys: { ...stored.keys },
  };
}

export async function saveSettings(settings) {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

export async function loadPrefs() {
  const stored = (await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY] ?? {};
  return sanitizePrefs(stored);
}

export async function savePrefs(prefs) {
  await chrome.storage.local.set({ [PREFS_KEY]: sanitizePrefs(prefs) });
}

export function sanitizePrefs({ length, format } = {}) {
  return {
    length: Object.hasOwn(LENGTHS, length) ? length : DEFAULT_LENGTH,
    format: Object.hasOwn(FORMATS, format) ? format : DEFAULT_FORMAT,
  };
}

/** The per-request options handed to a provider's `summarize()`. */
export function resolveProviderOptions(settings, provider) {
  return {
    model: settings.models[provider.id]?.trim() || provider.defaultModel,
    apiKey: settings.keys[provider.id]?.trim() || '',
    baseUrl: settings.ollamaUrl?.trim() || DEFAULT_OLLAMA_URL,
  };
}

/** Show at most the last 4 characters of a key; never the whole thing. */
export function maskKey(key) {
  if (!key) return '';
  return key.length >= 12 ? `••••${key.slice(-4)}` : '••••';
}
