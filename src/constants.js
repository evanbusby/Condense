// Shared constants. Kept free of `chrome.*` so Node tests and scripts can import it.

/** Files injected (in order) into the page to extract its text. */
export const EXTRACTION_FILES = ['vendor/Readability.js', 'src/content/extract.js'];

/** Name of the long-lived port between the popup and the service worker. */
export const PORT_NAME = 'distill-summarize';

/** Pages with less text than this are treated as "nothing to summarize". */
export const MIN_TEXT_CHARS = 80;

/** Hard cap on input size; anything beyond is dropped (and the UI says so). */
export const MAX_INPUT_CHARS = 600_000;

/** Maximum number of cached summaries before the oldest are evicted. */
export const MAX_CACHE_ENTRIES = 50;

/** Map-reduce gives up shrinking intermediate summaries after this many rounds. */
export const MAX_REDUCE_ROUNDS = 3;

/** Message types exchanged over the port. */
export const MSG = {
  // popup -> background
  SUMMARIZE: 'summarize',
  CANCEL: 'cancel',
  PING: 'ping',
  // background -> popup
  META: 'meta',
  PROGRESS: 'progress',
  CHUNK: 'chunk',
  CACHED: 'cached',
  DONE: 'done',
  ERROR: 'error',
};
