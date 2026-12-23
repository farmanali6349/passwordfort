(function () {
  'use strict';

  var PREFS_KEY = 'pwfort.prefs.v1';
  var root = document.documentElement;
  var pref = 'system';
  var density = 'comfortable';
  var motion = 'standard';

  try {
    var raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system') pref = parsed.theme;
        if (parsed.density === 'compact' || parsed.density === 'comfortable') density = parsed.density;
        if (parsed.motion === 'full' || parsed.motion === 'reduced' || parsed.motion === 'standard') motion = parsed.motion;
      }
    }
  } catch (err) {
    pref = 'system';
  }

  var query = window.matchMedia('(prefers-color-scheme: dark)');

  function resolve() {
    return pref === 'system' ? (query.matches ? 'dark' : 'light') : pref;
  }

  function paint() {
    var theme = resolve();
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-theme-pref', pref);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#1b1815' : '#f6f2ed');
  }

  root.setAttribute('data-density', density);
  root.setAttribute('data-motion', motion);
  paint();

  var onChange = function () {
    if (root.getAttribute('data-theme-pref') === 'system') paint();
  };

  if (typeof query.addEventListener === 'function') query.addEventListener('change', onChange);
  else if (typeof query.addListener === 'function') query.addListener(onChange);

  window.__pwfortPaintTheme = function (nextPref) {
    pref = nextPref;
    paint();
  };
})();
