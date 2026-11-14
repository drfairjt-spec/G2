/**
 * One fallback for every broken <img> (dead Unsplash links, removed uploads):
 * swap in a neutral placeholder instead of the browser's broken-image icon.
 * Error events don't bubble, so listen in the capture phase.
 */
const PLACEHOLDER =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#f1f5f9"/>' +
      '<path d="M12 27l6-7 4 5 3-3 4 5z" fill="#cbd5e1"/><circle cx="25" cy="15" r="3" fill="#cbd5e1"/></svg>'
  );

export function installImageFallback() {
  window.addEventListener(
    "error",
    e => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.fallback) return;
      img.dataset.fallback = "1";
      img.src = PLACEHOLDER;
    },
    true
  );
}
