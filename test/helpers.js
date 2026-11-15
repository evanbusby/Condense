// Test helpers: build mocked byte streams like a fetch() body would be.

/** A ReadableStream of Uint8Array pieces, split wherever the caller chooses. */
export function streamOf(...pieces) {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const p of pieces) controller.enqueue(enc.encode(p));
      controller.close();
    },
  });
}

export async function collect(asyncIterable) {
  const out = [];
  for await (const x of asyncIterable) out.push(x);
  return out;
}

/** Fake fetch returning the given status/body; records the call. */
export function mockFetch(t, { status = 200, body = '', stream } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, init, body: init?.body ? JSON.parse(init.body) : undefined });
    return new Response(stream ?? body, { status });
  });
  return calls;
}

/** Install an in-memory chrome.storage.local for the duration of a test. */
export function fakeChromeStorage(t) {
  const store = {};
  globalThis.chrome = {
    storage: {
      local: {
        get: async (k) => (k in store ? { [k]: store[k] } : {}),
        set: async (o) => void Object.assign(store, o),
      },
    },
  };
  t.after(() => delete globalThis.chrome);
  return store;
}
