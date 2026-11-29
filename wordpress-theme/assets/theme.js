/* TicketJunkies theme: mobile menu + day/night switch (works with or without the TicketJunkies plugin) */
(function () {
  var header = document.getElementById('tjtHeader');
  var toggle = header && header.querySelector('.tjt-menu-toggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      var open = header.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.textContent = open ? '✕' : '☰';
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && header.classList.contains('is-open')) toggle.click(); });
  }
  // The plugin handles the switch itself; without it, the theme does
  if (window.TJ_CONFIG) return;
  var root = document.documentElement;
  var mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function apply(pref) {
    var dark = pref === 'dark' || (pref === 'auto' && mq && mq.matches);
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    root.setAttribute('data-theme-pref', pref);
    document.querySelectorAll('[data-theme-set]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-theme-set') === pref)); });
  }
  var pref = 'auto';
  try { pref = localStorage.getItem('tj_theme') || 'auto'; } catch (e) {}
  apply(pref);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-theme-set]');
    if (!b) return;
    pref = b.getAttribute('data-theme-set');
    try { localStorage.setItem('tj_theme', pref); } catch (x) {}
    apply(pref);
  });
  if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (pref === 'auto') apply('auto'); });
})();
