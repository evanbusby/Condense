// Small pure text helpers.

/**
 * Collapse runs of spaces/tabs, trim each line and squash 3+ newlines into a
 * single blank line, so we don't pay for (or confuse the model with) layout
 * whitespace.
 */
export function normalizeWhitespace(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ ​  ]/g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Strip the #fragment so the same page with different anchors shares a cache entry. */
export function stripHash(url) {
  const i = url.indexOf('#');
  return i === -1 ? url : url.slice(0, i);
}

/** Small non-cryptographic string hash (djb2), returned as base-36. */
export function hashString(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** True for pages an extension can inject into (web pages and, if allowed, local files). */
export function isScriptableUrl(url) {
  if (!url) return false;
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol === 'file:') return true;
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    // The Chrome Web Store is blocked for extensions.
    return hostname !== 'chromewebstore.google.com' && hostname !== 'chrome.google.com';
  } catch {
    return false;
  }
}
