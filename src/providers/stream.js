// Helpers for turning a fetch() response body into lines / SSE payloads.
// They accept any ReadableStream of bytes, which is what makes the provider
// parsers testable with mocked streams.

/** Yield decoded text lines from a byte stream, buffering partial lines. */
export async function* readLines(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        yield buffer.slice(0, nl).replace(/\r$/, '');
        buffer = buffer.slice(nl + 1);
      }
    }
    buffer += decoder.decode();
    if (buffer) yield buffer.replace(/\r$/, '');
  } finally {
    // Cancelling frees the connection if the consumer stops early (Cancel button).
    await reader.cancel().catch(() => {});
  }
}

/** Yield the payload of each `data:` line of a Server-Sent Events stream. */
export async function* readSseData(body) {
  for await (const line of readLines(body)) {
    if (line.startsWith('data:')) yield line.slice(5).trim();
  }
}
