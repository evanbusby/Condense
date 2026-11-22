// Groq (free tier): OpenAI-compatible chat completions with SSE streaming.
// Docs: https://console.groq.com/docs/api-reference#chat-create

import { DistillError, ERR } from '../errors.js';
import { postJson } from './http.js';
import { readSseData } from './stream.js';

const LABEL = 'Groq';
const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

/** Parse an OpenAI-style SSE body into text chunks. Exported for tests. */
export async function* parseGroqStream(body) {
  for await (const data of readSseData(body)) {
    if (!data) continue;
    if (data === '[DONE]') return;
    const event = JSON.parse(data);
    if (event.error) throw new DistillError(ERR.UNKNOWN, `Groq error: ${event.error.message ?? 'unknown'}`);
    const text = event.choices?.[0]?.delta?.content;
    if (text) yield text;
  }
}

export default {
  id: 'groq',
  label: 'Groq',
  needsKey: true,
  keyHelpUrl: 'https://console.groq.com/keys',
  defaultModel: 'llama-3.3-70b-versatile',
  // Free-tier tokens-per-minute limits are tight, so keep each request modest.
  maxChunkChars: 20_000,

  async *summarize({ text, options, signal }) {
    if (!options.apiKey) {
      throw new DistillError(ERR.NO_KEY, 'No Groq API key set. Add one in Settings.');
    }
    const res = await postJson({
      url: ENDPOINT,
      headers: { Authorization: `Bearer ${options.apiKey}` },
      body: {
        model: options.model,
        stream: true,
        temperature: options.temperature ?? 0.3,
        messages: [
          { role: 'system', content: options.system },
          { role: 'user', content: text },
        ],
      },
      signal,
      label: LABEL,
      secrets: [options.apiKey],
    });
    yield* parseGroqStream(res.body);
  },
};
