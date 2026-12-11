/* TicketJunkies theme: mobile menu + day/night switch (works with or without the TicketJunkies plugin) */
/* Back to top: shows after scrolling down, smooth scroll back up */
(function () {
  var b = document.getElementById('tjTop');
  if (!b || b.getAttribute('data-ready')) return;
  b.setAttribute('data-ready', '1');
  var shown = false, ticking = false;
  function check() {
    ticking = false;
    var on = (window.scrollY || document.documentElement.scrollTop) > 400;
    if (on === shown) return;
    shown = on;
    if (on) { b.hidden = false; requestAnimationFrame(function () { b.classList.add('is-on'); }); }
    else { b.classList.remove('is-on'); setTimeout(function () { if (!shown) b.hidden = true; }, 250); }
  }
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(check); } }, { passive: true });
  b.addEventListener('click', function () {
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
    var t = document.querySelector('a.skip-link') ? document.getElementById('content') : null;
    if (t) { t.setAttribute('tabindex', '-1'); try { t.focus({ preventScroll: true }); } catch (e) {} }
  });
  check();
})();

/* Mobile menu (Customize → TicketJunkies Theme → Mobile menu): opens from the ☰ button of the TicketJunkies header or the theme header */
(function () {
  var mm = document.getElementById('tjtMM');
  if (!mm) return;
  if (navigator.standalone === true) { var ib = mm.querySelector('.tjt-mm-install'); if (ib) ib.remove(); } // already opened from the home screen
  var root = document.documentElement;
  var panel = mm.querySelector('.tjt-mm-panel');
  var bp = parseInt(mm.getAttribute('data-bp'), 10) || 1000;
  var label = mm.getAttribute('data-label') || '';
  var lastBtn = null, timer = 0;
  var BTN = '#menuBtn, .tjt-menu-toggle';
  function onMobile() { return !root.hasAttribute('data-tj-app') && window.innerWidth <= bp; }
  function sync() {
    root.classList.toggle('tjt-mm-on', onMobile());
    if (!onMobile() && mm.classList.contains('is-open')) close(true);
    document.querySelectorAll(BTN).forEach(function (b) {
      b.setAttribute('aria-controls', 'tjtMM');
      if (label && !b.querySelector('.tjt-mm-label')) { var s = document.createElement('span'); s.className = 'tjt-mm-label'; s.textContent = label; b.appendChild(s); }
    });
  }
  // sub-menus open and close with a small arrow button
  mm.querySelectorAll('.tjt-mm-list li.menu-item-has-children').forEach(function (li) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'tjt-plain tjt-mm-sub'; b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-label', 'Show more'); b.textContent = '▾';
    var a = li.querySelector(':scope > a');
    if (a) a.after(b); else li.prepend(b);
    b.addEventListener('click', function (e) { e.preventDefault(); var o = li.classList.toggle('is-open'); b.setAttribute('aria-expanded', o ? 'true' : 'false'); });
    if (li.classList.contains('current-menu-ancestor') || li.classList.contains('current-menu-parent')) { li.classList.add('is-open'); b.setAttribute('aria-expanded', 'true'); }
  });
  // TicketJunkies account links: copied from the header each time the menu opens, so they always match who is logged in
  function account() {
    var box = mm.querySelector('[data-mm-acct]');
    if (!box) return;
    var nav = document.getElementById('nav');
    box.innerHTML = '';
    if (!nav) { box.hidden = true; return; }
    var here = location.hash || '#/';
    // links inside a dropdown (a header menu link with sub-links) are listed one after another
    var items = [];
    Array.prototype.forEach.call(nav.children, function (c) { if (c.classList.contains('nav-dd')) Array.prototype.forEach.call(c.querySelectorAll('a'), function (a) { items.push(a); }); else items.push(c); });
    items.forEach(function (el) {
      var t = (el.textContent || '').trim();
      if (!t || el.classList.contains('nav-a2hs')) return; // the menu has its own Add to Home Screen card
      if (el.classList.contains('who')) { var pill = el.querySelector('.role-pill'), nm = (el.firstChild && el.firstChild.nodeType === 3 ? el.firstChild.textContent : t).trim(); var w = document.createElement('div'); w.className = 'tjt-mm-who'; w.textContent = '👤 ' + nm + (pill ? ' · ' + pill.textContent.trim() : ''); box.appendChild(w); return; }
      var x;
      if (el.tagName === 'A') {
        x = document.createElement('a'); x.href = el.getAttribute('href') || '#';
        var h = x.getAttribute('href');
        var also = el.getAttribute('data-also'); // v3.0.10: 📩 RSVP is also lit on an event's RSVP page (#/rsvps/…)
        if (h.charAt(0) === '#' && h !== '#/' && (here.indexOf(h.split('?')[0]) === 0 || (also && here.indexOf(also) === 0))) x.className = 'is-current';
        if (/ppv-nav-btn/.test(el.className)) x.className += ' is-cta is-ppv';
        else if (/btn-primary|admin-link|events-link/.test(el.className)) x.className += ' is-cta' + (/admin-link/.test(el.className) ? ' is-blue' : /events-link/.test(el.className) ? ' is-green' : '');
      } else if (el.tagName === 'BUTTON') {
        x = document.createElement('button'); x.type = 'button'; x.className = 'tjt-plain tjt-mm-btn';
        x.addEventListener('click', function () { el.click(); });
      } else return;
      // v3.0.6: plain links that have their own colour box in the header keep it here
      if (/(^|\s)nav-box(\s|$)/.test(el.className || '')) {
        var cs = getComputedStyle(el);
        x.className += ' is-cta is-box';
        x.style.setProperty('--mm-box', cs.backgroundColor);
        x.style.setProperty('--mm-box-ink', cs.color);
      }
      x.textContent = t;
      // v3.0.5: "Get PPV" keeps its pop-out PPV word in the phone menu
      if (/ppv-nav-btn/.test(el.className || '') && /PPV$/.test(t)) { x.textContent = t.replace(/PPV$/, ''); var w = document.createElement('span'); w.className = 'tjt-ppv-word'; w.textContent = 'PPV'; x.appendChild(w); }
      box.appendChild(x);
    });
    box.hidden = !box.children.length;
  }
  function open(btn) {
    clearTimeout(timer);
    lastBtn = btn || null;
    account();
    mm.hidden = false;
    root.classList.add('tjt-mm-open');
    requestAnimationFrame(function () { mm.classList.add('is-open'); panel.focus({ preventScroll: true }); });
    document.querySelectorAll(BTN).forEach(function (b) { b.setAttribute('aria-expanded', 'true'); });
  }
  function close(now) {
    mm.classList.remove('is-open');
    root.classList.remove('tjt-mm-open');
    document.querySelectorAll(BTN).forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    var done = function () { if (!mm.classList.contains('is-open')) mm.hidden = true; };
    if (now) done(); else timer = setTimeout(done, 260);
    if (lastBtn && !now) try { lastBtn.focus({ preventScroll: true }); } catch (e) {}
  }
  // runs before the header's own ☰ handler, so on phones the mobile menu opens instead of the old drop-down
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest(BTN);
    if (b && onMobile()) { e.preventDefault(); e.stopPropagation(); if (mm.classList.contains('is-open')) close(); else open(b); return; }
    if (!mm.classList.contains('is-open')) return;
    if (e.target.closest('[data-mm-close]')) { close(); return; }
    if (e.target.closest('.tjt-mm-install')) { setTimeout(function () { close(true); }, 0); return; }
    var a = e.target.closest('.tjt-mm-panel a');
    if (a) setTimeout(function () { close(true); }, 0);
  }, true);
  document.addEventListener('keydown', function (e) {
    if (!mm.classList.contains('is-open')) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.key === 'Tab') { // keep keyboard focus inside the open menu
      var f = panel.querySelectorAll('a[href], button:not([disabled])'); if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  window.addEventListener('hashchange', function () { if (mm.classList.contains('is-open')) close(true); });
  window.addEventListener('resize', sync);
  sync();
  // the TicketJunkies header is drawn by the plugin, possibly after this runs
  setTimeout(sync, 600); setTimeout(sync, 2000);
})();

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
