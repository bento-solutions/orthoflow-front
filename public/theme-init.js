// Sets the theme before the first paint so a dark-mode user never sees a white
// flash; ThemeService owns it from there. A file rather than an inline script,
// so the Content-Security-Policy can forbid inline scripts (nginx.conf).
//
// It also asks for the translations straight away. The app cannot draw anything without them, and
// used to ask only once all its scripts had arrived. Same choice of language as LanguageService.
(function () {
  try {
    var saved = localStorage.getItem('orthoflow_theme');
    var dark = saved === 'dark' || ((!saved || saved === 'system') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) {
      document.documentElement.setAttribute('data-theme', 'dark');
      document.documentElement.classList.add('dark');
    }
  } catch (e) { /* storage blocked: stay light */ }
})();
(function () {
  try {
    var match = (navigator.languages && navigator.languages[0] || navigator.language || '').split(/[-_]/)[0].match(/fr|en|ar/);
    var lang = localStorage.getItem('orthoflow_lang') || (match ? match[0] : 'fr');
    var link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'fetch';
    link.crossOrigin = 'anonymous';
    link.href = 'i18n/' + encodeURIComponent(lang) + '.json';
    document.head.appendChild(link);
  } catch (e) { /* the app asks for them itself */ }
})();
// A phone's browser may offer to install the app before the app has loaded: kept for InstallService,
// which asks at a better moment.
window.addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault();
  window.vocaldentInstall = e;
});
