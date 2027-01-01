// Sets the canonical URL and og:url from the current location.
// Kept as an external file so the app's Content-Security-Policy can drop 'unsafe-inline' for scripts.
(function () {
  var url = window.location.origin + window.location.pathname;
  var canonical = document.createElement('link');
  canonical.rel = 'canonical';
  canonical.href = url;
  document.head.appendChild(canonical);
  var ogUrl = document.createElement('meta');
  ogUrl.setAttribute('property', 'og:url');
  ogUrl.setAttribute('content', url);
  document.head.appendChild(ogUrl);
})();
