// Provider registry. Every provider module default-exports an object:
//
//   {
//     id, label, needsKey, defaultModel, maxChunkChars, keyHelpUrl?, usesBaseUrl?,
//     summarize({ text, options, signal }) -> async iterable of text chunks
//   }
//
// where `text` is the user prompt and `options` is
// { model, apiKey, baseUrl, system, temperature? }.
// To add a provider: create src/providers/<name>.js and add it to the list below
// (plus a host permission in manifest.json if it talks to a new domain).

import { CONNECTION_TEST_PROMPT } from '../prompts.js';
import { DistillError, ERR, isAbortError } from '../errors.js';
import gemini from './gemini.js';
import groq from './groq.js';
import ollama from './ollama.js';

const PROVIDERS = [gemini, groq, ollama];

export function listProviders() {
  return PROVIDERS;
}

export function getProvider(id) {
  const provider = PROVIDERS.find((p) => p.id === id);
  if (!provider) throw new DistillError(ERR.BAD_CONFIG, `Unknown provider "${id}". Choose one in Settings.`);
  return provider;
}

/**
 * Send a tiny request and wait for the first streamed token.
 * Resolves on success, throws a DistillError describing what is wrong otherwise.
 */
export async function testConnection(provider, options, { timeoutMs = 20_000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const stream = provider.summarize({
      text: CONNECTION_TEST_PROMPT.user,
      options: { ...options, system: CONNECTION_TEST_PROMPT.system },
      signal: controller.signal,
    });
    for await (const chunk of stream) {
      if (chunk) return; // first token received: the whole pipeline works
    }
    throw new DistillError(ERR.UNKNOWN, `${provider.label} connected but returned an empty response.`);
  } catch (err) {
    if (isAbortError(err)) {
      throw new DistillError(ERR.NETWORK, `${provider.label} did not respond within ${timeoutMs / 1000} seconds.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    controller.abort(); // release the connection
  }
}
