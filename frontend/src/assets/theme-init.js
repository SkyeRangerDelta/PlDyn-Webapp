// Applies the stored theme before first paint. Kept in its own file because the
// backend's Content-Security-Policy blocks inline scripts.
(function () {
  var allowed = { 'default': 1, 'lcars47': 1 };
  var t = 'default';
  try {
    var stored = localStorage.getItem('pldyn-theme');
    if (stored && allowed[stored]) { t = stored; }
  } catch (e) { /* localStorage unavailable */ }
  document.documentElement.setAttribute('data-theme', t);
  function applyBodyClass() {
    if (document.body) {
      document.body.classList.remove('theme-default', 'theme-lcars47');
      document.body.classList.add('theme-' + t);
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyBodyClass);
  } else {
    applyBodyClass();
  }
})();
