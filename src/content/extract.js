// Injected on demand (activeTab + scripting) right after vendor/Readability.js,
// in the same isolated world. This is a classic script, not a module, because
// executeScript can't load modules. The value of the final expression is what
// executeScript hands back to the service worker.
//
// Whitespace normalization and length limits are applied in the service worker
// (src/lib/text.js), where they can be unit-tested.

(() => {
  const MAX_CHARS = 1_000_000; // don't ship absurd pages across the process boundary
  // Readability output shorter than this is probably a fragment of a non-article
  // page (a dashboard, a listing, a web app), so we fall back to all visible text.
  const MIN_ARTICLE_CHARS = 500;

  const selection = window.getSelection()?.toString().trim();
  if (selection) {
    return { title: document.title, text: selection.slice(0, MAX_CHARS), isSelection: true };
  }

  let article = null;
  try {
    // Readability mutates the DOM it parses, so give it a clone.
    article = new Readability(document.cloneNode(true)).parse();
  } catch {
    // Some pages defeat Readability; the fallback below still works.
  }

  const articleText = article?.textContent ?? '';
  if (articleText.trim().length >= MIN_ARTICLE_CHARS) {
    return {
      title: article.title || document.title,
      text: articleText.slice(0, MAX_CHARS),
      isSelection: false,
    };
  }
  return {
    title: document.title,
    text: (document.body?.innerText ?? '').slice(0, MAX_CHARS),
    isSelection: false,
  };
})();
