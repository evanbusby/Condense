// Google Gemini (free tier) via the REST streaming endpoint (Server-Sent Events).
// Docs: https://ai.google.dev/api/generate-content#method:-models.streamgeneratecontent

import { DistillError, ERR } from '../errors.js';
import { postJson } from './http.js';
import { readSseData } from './stream.js';

const LABEL = 'Gemini';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Parse a Gemini SSE body into text chunks. Exported for tests. */
export async function* parseGeminiStream(body) {
  for await (const data of readSseData(body)) {
    if (!data) continue;
    const event = JSON.parse(data);
    if (event.error) throw new DistillError(ERR.UNKNOWN, `Gemini error: ${event.error.message ?? 'unknown'}`);
    if (event.promptFeedback?.blockReason) {
      throw new DistillError(ERR.BLOCKED, `Gemini blocked this content (${event.promptFeedback.blockReason}).`);
    }
    const parts = event.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((p) => p.text ?? '').join('');
    if (text) yield text;
  }
}

export default {
  id: 'gemini',
  label: 'Google Gemini',
  needsKey: true,
  keyHelpUrl: 'https://aistudio.google.com/apikey',
  // "-latest" alias so the default keeps working when Google retires a version.
  defaultModel: 'gemini-flash-latest',
  // Large context window: most pages go through in a single request.
  maxChunkChars: 200_000,

  async *summarize({ text, options, signal }) {
    if (!options.apiKey) {
      throw new DistillError(ERR.NO_KEY, 'No Gemini API key set. Add one in Settings.');
    }
    const res = await postJson({
      url: `${ENDPOINT}/${encodeURIComponent(options.model)}:streamGenerateContent?alt=sse`,
      // Key goes in a header rather than the URL so it can't leak into logs or history.
      headers: { 'x-goog-api-key': options.apiKey },
      body: {
        systemInstruction: { parts: [{ text: options.system }] },
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: { temperature: options.temperature ?? 0.3 },
      },
      signal,
      label: LABEL,
      secrets: [options.apiKey],
    });
    yield* parseGeminiStream(res.body);
  },
};
