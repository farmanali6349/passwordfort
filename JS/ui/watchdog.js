/**
 * Password Fort — boot watchdog (classic script, loaded before the module)
 *
 * A module graph can fail without any visible error: a syntax error, a missing
 * import, or a file:// origin all leave the static boot markup spinning
 * forever. This runs as a classic script so it survives those failures and
 * replaces the spinner with something a person can act on.
 */
(function () {
  'use strict';

  var timer = setTimeout(function () {
    var root = document.getElementById('app');
    if (!root || !root.querySelector('.boot')) return;
    if (window.__pwfortStarted) return;

    root.textContent = '';

    var box = document.createElement('div');
    box.className = 'boot';

    var title = document.createElement('p');
    title.className = 'boot__wordmark';
    title.textContent = 'Password Fort could not start';

    var help = document.createElement('p');
    help.className = 'boot-help';

    if (location.protocol === 'file:') {
      help.textContent =
        'This app must be served over HTTP. ES modules and Web Crypto are ' +
        'blocked on file:// URLs. Run "npm start" and open http://localhost:4173.';
    } else {
      help.textContent =
        'Open the browser console for the module error, then reload the page.';
    }

    box.append(title, help);
    root.append(box);
  }, 6000);

  window.__pwfortClearWatchdog = function () {
    clearTimeout(timer);
  };
})();
