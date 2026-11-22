// Ollama (local). Streams newline-delimited JSON from /api/chat.
// Docs: https://github.com/ollama/ollama/blob/main/docs/api.md#generate-a-chat-completion

import { DistillError, ERR, OLLAMA_ORIGINS_HELP } from '../errors.js';
import { postJson } from './http.js';
import { readLines } from './stream.js';

const LABEL = 'Ollama';

/** Parse an Ollama NDJSON body into text chunks. Exported for tests. */
export async function* parseOllamaStream(body) {
  for await (const line of readLines(body)) {
    if (!line.trim()) continue;
    const event = JSON.parse(line);
    if (event.error) throw new DistillError(ERR.UNKNOWN, `Ollama error: ${event.error}`);
    const text = event.message?.content;
    if (text) yield text;
    if (event.done) return;
  }
}

/** Only loopback hosts are granted in the manifest, so anything else would fail opaquely. */
function resolveChatUrl(baseUrl) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new DistillError(ERR.BAD_CONFIG, `"${baseUrl}" is not a valid Ollama URL. Use e.g. http://localhost:11434.`);
  }
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new DistillError(
      ERR.BAD_CONFIG,
      'The Ollama URL must be http://localhost or http://127.0.0.1 (optionally with a port).',
    );
  }
  return new URL('/api/chat', url.origin).href;
}

export default {
  id: 'ollama',
  label: 'Ollama (local)',
  needsKey: false,
  usesBaseUrl: true,
  defaultModel: 'llama3.2',
  // Local models usually run with a small context window (we request 8k tokens below).
  maxChunkChars: 14_000,

  async *summarize({ text, options, signal }) {
    const url = resolveChatUrl(options.baseUrl);
    const res = await postJson({
      url,
      body: {
        model: options.model,
        stream: true,
        options: { temperature: options.temperature ?? 0.3, num_ctx: 8192 },
        messages: [
          { role: 'system', content: options.system },
          { role: 'user', content: text },
        ],
      },
      signal,
      label: LABEL,
      // A failed fetch to localhost almost always means Ollama isn't running.
      networkError: () =>
        new DistillError(
          ERR.OLLAMA_DOWN,
          `Could not reach Ollama at ${options.baseUrl}. Make sure Ollama is running (ollama serve). ` +
            `If it is, it may be blocking this extension: ${OLLAMA_ORIGINS_HELP}`,
        ),
      mapStatus: (status, detail) => {
        // Ollama answers 403 when the request's Origin isn't in OLLAMA_ORIGINS.
        if (status === 403) return new DistillError(ERR.OLLAMA_CORS, OLLAMA_ORIGINS_HELP);
        if (status === 404) {
          return new DistillError(
            ERR.MODEL_NOT_FOUND,
            `Ollama doesn't have the model "${options.model}". Run: ollama pull ${options.model}`,
          );
        }
        return null;
      },
    });
    yield* parseOllamaStream(res.body);
  },
};
