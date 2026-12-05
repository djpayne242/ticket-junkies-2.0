/* TicketJunkies cookie notice. Shared by the stand-alone site and the WordPress plugin (copied to assets/tj-cookie.js).
 * Settings come from window.TJ_COOKIE (Admin Panel → Cookie Notice).
 * The visitor's answer is kept in the cookie "tj_cookie_consent" = "<version>|<accepted|declined|custom>|<functional><analytics><marketing>" (1/0 each).
 * Scripts the admin added (Google Analytics, Meta Pixel, own code) only load after the visitor allows their category.
 * Other code can read window.TJ_CONSENT or listen for the "tj:cookie-consent" event on document.
 * window.TJCookie.open() shows the notice again; TJCookie.preview(settings, element) draws it inside an element (Admin Panel preview). */
(function () {
  'use strict';
  var NAME = 'tj_cookie_consent';
  var CATS = ['functional', 'analytics', 'marketing'];
  var D = {
    enabled: true, title: 'We use cookies 🍪',
    message: 'We use cookies to keep you logged in, remember your cart and understand how the site is used. Essential cookies are always on. You can accept or decline the rest.',
    acceptText: 'Accept all', declineText: 'Decline', showDecline: true, manageText: 'Choose cookies', showManage: true, saveText: 'Save my choices',
    policyText: 'Privacy Policy', policyUrl: '', position: 'bottom', theme: 'dark', accent: '#eb742a',
    bgColor: '', textColor: '', fontSize: 'normal', radius: 14, equalButtons: false, showClose: false, blockPage: false,
    delaySeconds: 0, hidePaths: '', expiryDays: 180, version: 1, showReopenBtn: false, reopenText: 'Cookie settings', reopenSide: 'left',
    essential: { name: 'Essential', desc: 'Log in, cart and checkout. Always on.' },
    categories: {
      functional: { enabled: false, name: 'Functional', desc: 'Remember your choices, like your city or dark mode.', on: false },
      analytics: { enabled: true, name: 'Analytics', desc: 'Help us see which pages people use.', on: false },
      marketing: { enabled: true, name: 'Marketing', desc: 'Show you relevant ads on other sites.', on: false }
    },
    cookieList: [], gaId: '', pixelId: '', consentMode: true, scripts: { functional: '', analytics: '', marketing: '' }, logUrl: ''
  };
  var cfg = conf({});
  function conf(c) {
    var o = {}, k; c = c || {};
    for (k in D) o[k] = D[k];
    for (k in c) if (c[k] !== undefined && c[k] !== null && k !== 'categories' && k !== 'essential' && k !== 'scripts') o[k] = c[k];
    o.essential = { name: (c.essential && c.essential.name) || D.essential.name, desc: (c.essential && c.essential.desc != null) ? c.essential.desc : D.essential.desc };
    o.categories = {}; o.scripts = {};
    CATS.forEach(function (n) {
      var d = D.categories[n], x = (c.categories && c.categories[n]) || {};
      o.categories[n] = { enabled: x.enabled != null ? !!x.enabled : d.enabled, name: x.name || d.name, desc: x.desc != null ? x.desc : d.desc, on: !!x.on };
      o.scripts[n] = (c.scripts && typeof c.scripts[n] === 'string') ? c.scripts[n] : '';
    });
    if (!Array.isArray(o.cookieList)) o.cookieList = [];
    o.version = parseInt(o.version, 10) || 1;
    return o;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function safeUrl(u) { u = String(u || '').trim(); return /^(https?:\/\/|\/|#)/i.test(u) ? u : ''; }
  function hex(c, dflt) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c : dflt; }
  function ink(c) { c = hex(c, '#eb742a'); var r = parseInt(c.substr(1, 2), 16), g = parseInt(c.substr(3, 2), 16), b = parseInt(c.substr(5, 2), 16); return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#12161f' : '#ffffff'; }
  function activeCats(c) { return CATS.filter(function (n) { return c.categories[n].enabled; }); }

  // ---------------- the stored answer ----------------
  function read() {
    var m = document.cookie.match(new RegExp('(?:^|; )' + NAME + '=([^;]*)'));
    if (!m) return null;
    var p = decodeURIComponent(m[1]).split('|');
    if (p.length < 3) return null;
    var f = p[2], o = { version: parseInt(p[0], 10) || 0, choice: p[1] };
    if (f.length === 2) { o.functional = p[1] === 'accepted'; o.analytics = f.charAt(0) === '1'; o.marketing = f.charAt(1) === '1'; }
    else { o.functional = f.charAt(0) === '1'; o.analytics = f.charAt(1) === '1'; o.marketing = f.charAt(2) === '1'; }
    return o;
  }
  function write(choice, f, a, mk) {
    var days = Math.max(1, Math.min(730, parseInt(cfg.expiryDays, 10) || 180));
    var v = cfg.version + '|' + choice + '|' + (f ? 1 : 0) + (a ? 1 : 0) + (mk ? 1 : 0);
    document.cookie = NAME + '=' + encodeURIComponent(v) + '; Max-Age=' + days * 86400 + '; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    var c = { version: cfg.version, choice: choice, functional: !!f, analytics: !!a, marketing: !!mk };
    publish(c);
    logChoice(c);
  }
  function logChoice(c) {
    if (!cfg.logUrl) return;
    try {
      var body = JSON.stringify({ choice: c.choice, functional: c.functional, analytics: c.analytics, marketing: c.marketing });
      fetch(cfg.logUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, credentials: 'omit', keepalive: true }).catch(function () {});
    } catch (e) {}
  }

  // ---------------- tracking that waits for consent ----------------
  var loaded = {};
  function gtagFn() { window.dataLayer = window.dataLayer || []; if (!window.gtag) window.gtag = function () { window.dataLayer.push(arguments); }; return window.gtag; }
  function consentModeUpdate(c, first) {
    if (!cfg.consentMode) return;
    var g = gtagFn(), st = function (b) { return b ? 'granted' : 'denied'; };
    var v = { analytics_storage: st(c && c.analytics), ad_storage: st(c && c.marketing), ad_user_data: st(c && c.marketing), ad_personalization: st(c && c.marketing), functionality_storage: 'granted', personalization_storage: st(c && c.functional), security_storage: 'granted' };
    if (first) { var d = {}; for (var k in v) d[k] = v[k]; d.wait_for_update = 500; g('consent', 'default', d); }
    else g('consent', 'update', v);
  }
  function addScript(src) { var s = document.createElement('script'); s.async = true; s.src = src; document.head.appendChild(s); return s; }
  function runHtml(html) {
    var t = document.createElement('template'); t.innerHTML = html;
    Array.prototype.forEach.call(t.content.childNodes, function (n) {
      if (n.nodeType === 1 && n.tagName === 'SCRIPT') {
        var s = document.createElement('script');
        Array.prototype.forEach.call(n.attributes, function (a) { s.setAttribute(a.name, a.value); });
        s.text = n.text; document.body.appendChild(s);
      } else if (n.nodeType === 1) document.body.appendChild(n.cloneNode(true));
    });
  }
  function loadAllowed(c) {
    if (!c) return;
    if (c.analytics && cfg.gaId && !loaded.ga && /^G-[A-Z0-9]+$/i.test(cfg.gaId)) {
      loaded.ga = 1; var g = gtagFn(); addScript('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(cfg.gaId)); g('js', new Date()); g('config', cfg.gaId);
    }
    if (c.marketing && cfg.pixelId && !loaded.px && /^\d+$/.test(cfg.pixelId)) {
      loaded.px = 1;
      (function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      window.fbq('init', cfg.pixelId); window.fbq('track', 'PageView');
    }
    CATS.forEach(function (n) { if (c[n] && cfg.scripts[n] && !loaded['s_' + n]) { loaded['s_' + n] = 1; try { runHtml(cfg.scripts[n]); } catch (e) {} } });
  }
  function publish(c) {
    window.TJ_CONSENT = { necessary: true, functional: !!(c && c.functional), analytics: !!(c && c.analytics), marketing: !!(c && c.marketing), choice: c ? c.choice : null };
    consentModeUpdate(c, false);
    loadAllowed(c);
    try { document.dispatchEvent(new CustomEvent('tj:cookie-consent', { detail: window.TJ_CONSENT })); } catch (e) {}
  }

  // ---------------- look ----------------
  var CSS = '' +
    '.tjc{--tjc-bg:#12161f;--tjc-fg:#f3f4f6;--tjc-mut:#aeb4bf;--tjc-line:rgba(255,255,255,.14);--tjc-acc:#eb742a;--tjc-acc-ink:#fff;--tjc-r:14px;--tjc-fs:15px;position:fixed;z-index:2147483000;font:var(--tjc-fs)/1.5 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--tjc-fg);box-sizing:border-box;text-align:left}' +
    '.tjc *,.tjc *::before,.tjc *::after{box-sizing:border-box}' +
    '.tjc.tjc-light{--tjc-bg:#fff;--tjc-fg:#1b1f2a;--tjc-mut:#5b6270;--tjc-line:#e5e7eb}' +
    '.tjc.tjc-brand{--tjc-bg:#376eb8;--tjc-fg:#fff;--tjc-mut:#dbe7f7;--tjc-line:rgba(255,255,255,.25)}' +
    '.tjc-box{position:relative;background:var(--tjc-bg);border:1px solid var(--tjc-line);box-shadow:0 12px 40px rgba(0,0,0,.28);padding:18px 20px;display:flex;gap:14px 22px;align-items:center;flex-wrap:wrap;max-height:calc(100vh - 32px);overflow:auto}' +
    '.tjc-bottom,.tjc-top{left:0;right:0}.tjc-bottom{bottom:0}.tjc-top{top:0}' +
    '.tjc-bottom .tjc-box,.tjc-top .tjc-box{border-left:0;border-right:0;border-radius:0;justify-content:center}' +
    '.tjc-bottom .tjc-box{border-bottom:0}.tjc-top .tjc-box{border-top:0}' +
    '.tjc-bottom .tjc-text,.tjc-top .tjc-text{flex:1 1 420px;max-width:860px}' +
    '.tjc-bottom-left,.tjc-bottom-right{bottom:16px;width:min(420px,calc(100% - 32px))}.tjc-bottom-left{left:16px}.tjc-bottom-right{right:16px}' +
    '.tjc-bottom-left .tjc-box,.tjc-bottom-right .tjc-box,.tjc-center .tjc-box{border-radius:var(--tjc-r);flex-direction:column;align-items:stretch}' +
    '.tjc-center{inset:0;display:flex;align-items:center;justify-content:center;padding:16px}' +
    '.tjc-center .tjc-box{width:min(520px,100%)}' +
    '.tjc-dim{position:fixed;inset:0;background:rgba(8,12,20,.55);z-index:2147482998}' +
    '.tjc-dim.tjc-pv{position:absolute}' +
    '.tjc-title{font-weight:800;font-size:1.05em;margin:0 0 4px;color:var(--tjc-fg);padding-right:28px}' +
    '.tjc-msg{margin:0;color:var(--tjc-mut);font-size:.93em}' +
    '.tjc-msg a{color:var(--tjc-fg);text-decoration:underline;font-weight:600}' +
    '.tjc-x{position:absolute;top:8px;right:8px}' +
    '.tjc button.tjc-xb{appearance:none!important;border:0!important;background:transparent!important;color:var(--tjc-mut)!important;font:700 20px/1 system-ui,sans-serif!important;width:34px!important;height:34px!important;padding:0!important;margin:0!important;border-radius:50%!important;cursor:pointer;box-shadow:none!important;min-height:0}' +
    '.tjc button.tjc-xb:hover{color:var(--tjc-fg)!important;background:rgba(127,127,127,.18)!important}' +
    '.tjc-btns{display:flex;gap:8px;flex-wrap:wrap;align-items:center}' +
    '.tjc-bottom-left .tjc-btns,.tjc-bottom-right .tjc-btns,.tjc-center .tjc-btns{justify-content:flex-end}' +
    '.tjc button.tjc-btn{appearance:none!important;border:1px solid var(--tjc-line)!important;background:transparent!important;color:var(--tjc-fg)!important;font:inherit!important;font-weight:700!important;font-size:.92em!important;padding:10px 16px!important;border-radius:calc(var(--tjc-r) * .7)!important;cursor:pointer;min-height:42px;line-height:1.2!important;margin:0!important;text-transform:none!important;letter-spacing:normal!important;box-shadow:none!important;width:auto;height:auto}' +
    '.tjc button.tjc-btn:hover{border-color:var(--tjc-fg)!important}' +
    '.tjc button.tjc-btn.tjc-acc{background:var(--tjc-acc)!important;border-color:var(--tjc-acc)!important;color:var(--tjc-acc-ink)!important}.tjc button.tjc-btn.tjc-acc:hover{filter:brightness(1.07)}' +
    '.tjc button.tjc-btn.tjc-link{border-color:transparent!important;text-decoration:underline!important;padding-left:6px!important;padding-right:6px!important}' +
    '.tjc button:focus-visible,.tjc-sw input:focus-visible+i,.tjc summary:focus-visible{outline:3px solid #84d65f;outline-offset:2px}' +
    '.tjc-prefs{width:100%;display:grid;gap:10px;border-top:1px solid var(--tjc-line);padding-top:12px}' +
    '.tjc-bottom .tjc-prefs,.tjc-top .tjc-prefs{max-width:860px}' +
    '.tjc-cat{display:grid;gap:2px}' +
    '.tjc-row{display:flex;gap:12px;align-items:center;justify-content:space-between;font-size:.92em;color:var(--tjc-fg);margin:0;cursor:pointer;font-weight:700}' +
    '.tjc-row small{display:block;color:var(--tjc-mut);font-weight:400}' +
    '.tjc-sw{position:relative;flex:none;width:44px;height:26px}.tjc-sw input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer}' +
    '.tjc-sw i{position:absolute;inset:0;border-radius:99px;background:rgba(127,127,127,.45);transition:.2s}.tjc-sw i::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:.2s}' +
    '.tjc-sw input:checked+i{background:#5fb63a}.tjc-sw input:checked+i::after{left:21px}.tjc-sw input:disabled+i{opacity:.6}' +
    '.tjc details{font-size:.82em;color:var(--tjc-mut)}.tjc summary{cursor:pointer;text-decoration:underline;width:max-content}' +
    '.tjc-ck{width:100%;border-collapse:collapse;margin-top:6px}.tjc-ck td,.tjc-ck th{border-top:1px solid var(--tjc-line);padding:5px 6px 5px 0;text-align:left;vertical-align:top;font-weight:400;color:var(--tjc-mut);background:none}.tjc-ck th{font-weight:700;color:var(--tjc-fg)}' +
    '.tjc-ck code{font-family:ui-monospace,Menlo,monospace;color:var(--tjc-fg);background:none;padding:0;word-break:break-all}' +
    'button.tjc-re{position:fixed;bottom:14px;z-index:2147482999;appearance:none;border:1px solid rgba(0,0,0,.12);background:#fff!important;color:#1b1f2a!important;font:600 13px/1 Inter,system-ui,sans-serif!important;padding:9px 12px!important;border-radius:99px!important;margin:0!important;text-transform:none!important;width:auto;height:auto;min-height:0;box-shadow:0 4px 14px rgba(0,0,0,.18);cursor:pointer;opacity:.9}' +
    'button.tjc-re.tjc-re-left{left:14px}button.tjc-re.tjc-re-right{right:14px}' +
    'button.tjc-re:hover{opacity:1}' +
    '.tjc.tjc-pv,.tjc-center.tjc-pv{position:absolute}' +
    '@media (max-width:640px){.tjc-box{padding:16px}.tjc-btns{width:100%}.tjc-btns .tjc-btn{flex:1 1 auto}.tjc-bottom-left,.tjc-bottom-right{left:10px;right:10px;bottom:10px;width:auto}}' +
    '@media print{.tjc,.tjc-re,.tjc-dim{display:none!important}}';
  function style() {
    if (document.getElementById('tjc-style')) return;
    var s = document.createElement('style'); s.id = 'tjc-style'; s.textContent = CSS; (document.head || document.documentElement).appendChild(s);
  }

  function cookieRows(c, cat) { return c.cookieList.filter(function (r) { return r && r.category === cat && r.name; }); }
  function cookieTable(rows) {
    if (!rows.length) return '';
    return '<details><summary>See cookies (' + rows.length + ')</summary><table class="tjc-ck"><tr><th>Cookie</th><th>Kept for</th><th>What it does</th></tr>' +
      rows.map(function (r) { return '<tr><td><code>' + esc(r.name) + '</code></td><td>' + esc(r.duration || '') + '</td><td>' + esc(r.purpose || '') + '</td></tr>'; }).join('') + '</table></details>';
  }
  function html(c, prefsOpen, cur) {
    var pol = safeUrl(c.policyUrl), pos = ['bottom', 'top', 'bottom-left', 'bottom-right', 'center'].indexOf(c.position) >= 0 ? c.position : 'bottom';
    var cats = activeCats(c);
    var manage = c.showManage && cats.length > 0;
    var st = function (n) { return cur && cur.version === c.version ? !!cur[n] : !!c.categories[n].on; };
    return '<div class="tjc-box" role="dialog" aria-live="polite" aria-label="' + esc(c.title || 'Cookies') + '"' + (pos === 'center' || c.blockPage ? ' aria-modal="true"' : '') + '>' +
      (c.showClose ? '<div class="tjc-x"><button type="button" class="tjc-xb" data-tjc-act="close" aria-label="Close">×</button></div>' : '') +
      '<div class="tjc-text">' + (c.title ? '<p class="tjc-title">' + esc(c.title) + '</p>' : '') +
      '<p class="tjc-msg">' + esc(c.message) + (pol && c.policyText ? ' <a href="' + esc(pol) + '">' + esc(c.policyText) + '</a>' : '') + '</p></div>' +
      (prefsOpen ? '<div class="tjc-prefs">' +
        '<div class="tjc-cat"><label class="tjc-row"><span>' + esc(c.essential.name) + '<small>' + esc(c.essential.desc) + '</small></span><span class="tjc-sw"><input type="checkbox" checked disabled /><i></i></span></label>' + cookieTable(cookieRows(c, 'essential')) + '</div>' +
        cats.map(function (n) { var k = c.categories[n]; return '<div class="tjc-cat"><label class="tjc-row"><span>' + esc(k.name) + '<small>' + esc(k.desc) + '</small></span><span class="tjc-sw"><input type="checkbox" data-tjc="' + n + '"' + (st(n) ? ' checked' : '') + ' /><i></i></span></label>' + cookieTable(cookieRows(c, n)) + '</div>'; }).join('') +
        '</div>' : '') +
      '<div class="tjc-btns">' +
        (prefsOpen ? '<button type="button" class="tjc-btn" data-tjc-act="save">' + esc(c.saveText || 'Save my choices') + '</button>'
          : (manage ? '<button type="button" class="tjc-btn tjc-link" data-tjc-act="manage">' + esc(c.manageText || 'Choose cookies') + '</button>' : '') +
            (c.showDecline ? '<button type="button" class="tjc-btn' + (c.equalButtons ? ' tjc-acc' : '') + '" data-tjc-act="decline">' + esc(c.declineText || 'Decline') + '</button>' : '')) +
        '<button type="button" class="tjc-btn tjc-acc" data-tjc-act="accept">' + esc(c.acceptText || 'Accept') + '</button>' +
      '</div></div>';
  }
  function paint(el, c) {
    var pos = ['bottom', 'top', 'bottom-left', 'bottom-right', 'center'].indexOf(c.position) >= 0 ? c.position : 'bottom';
    var th = ['dark', 'light', 'brand'].indexOf(c.theme) >= 0 ? c.theme : 'dark';
    el.className = 'tjc tjc-' + pos + ' tjc-' + th + (el.__pv ? ' tjc-pv' : '');
    el.style.setProperty('--tjc-acc', hex(c.accent, '#eb742a'));
    el.style.setProperty('--tjc-acc-ink', ink(c.accent));
    el.style.setProperty('--tjc-r', Math.max(0, Math.min(28, parseInt(c.radius, 10) || 0)) + 'px');
    el.style.setProperty('--tjc-fs', ({ small: '13.5px', normal: '15px', large: '17px' })[c.fontSize] || '15px');
    var bg = hex(c.bgColor, ''), fg = hex(c.textColor, '');
    if (bg) el.style.setProperty('--tjc-bg', bg);
    if (fg) { el.style.setProperty('--tjc-fg', fg); el.style.setProperty('--tjc-mut', 'color-mix(in srgb, ' + fg + ' 78%, transparent)'); }
  }
  function mount(c, host, preview) {
    style();
    var dim = null, pos = c.position;
    if (c.blockPage || pos === 'center') { dim = document.createElement('div'); dim.className = 'tjc-dim' + (preview ? ' tjc-pv' : ''); host.appendChild(dim); }
    var el = document.createElement('div');
    el.__pv = !!preview; el.__dim = dim;
    paint(el, c);
    var prefs = false;
    var draw = function () { el.innerHTML = html(c, prefs, read()); };
    draw();
    el.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-tjc-act]') : null;
      if (!b) return;
      var act = b.getAttribute('data-tjc-act');
      if (act === 'manage') { prefs = true; draw(); var f = el.querySelector('[data-tjc]'); if (f && !preview) f.focus(); return; }
      if (preview) { if (act === 'save') { prefs = false; draw(); } return; }
      if (act === 'close') { try { sessionStorage.setItem('tjc_closed', String(cfg.version)); } catch (x) {} close(el); return; }
      var on = function (n) { return activeCats(cfg).indexOf(n) >= 0; };
      if (act === 'accept') write('accepted', on('functional'), on('analytics'), on('marketing'));
      else if (act === 'decline') write('declined', false, false, false);
      else if (act === 'save') { var g = function (n) { var i = el.querySelector('[data-tjc="' + n + '"]'); return !!(i && i.checked); }; write('custom', g('functional'), g('analytics'), g('marketing')); }
      close(el);
    });
    host.appendChild(el);
    if (!preview && (pos === 'center' || c.blockPage)) { var acc = el.querySelector('.tjc-acc'); if (acc) setTimeout(function () { try { acc.focus({ preventScroll: true }); } catch (x) {} }, 50); }
    return el;
  }
  var current = null, timer = 0;
  function close(el) { if (el) { if (el.__dim && el.__dim.parentNode) el.__dim.parentNode.removeChild(el.__dim); if (el.parentNode) el.parentNode.removeChild(el); } current = null; reopenBtn(); }
  function hiddenHere() {
    var lines = String(cfg.hidePaths || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    var p = location.pathname, h = location.hash || '';
    return lines.some(function (l) {
      if (l.charAt(0) === '#') return h.indexOf(l) === 0;
      if (l.slice(-1) === '*') return p.indexOf(l.slice(0, -1)) === 0;
      var base = l.replace(/\/+$/, '');
      return base === '' ? p === '/' : (p === base || p.indexOf(base + '/') === 0);
    });
  }
  function answered() { var c = read(); return !!(c && c.version === cfg.version); }
  function reopenBtn() {
    var old = document.querySelector('.tjc-re'); if (old) old.parentNode.removeChild(old);
    if (!cfg.enabled || !cfg.showReopenBtn || current || hiddenHere() || !answered()) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'tjc-re tjc-re-' + (cfg.reopenSide === 'right' ? 'right' : 'left'); b.textContent = '🍪 ' + (cfg.reopenText || 'Cookie settings');
    b.setAttribute('aria-label', cfg.reopenText || 'Cookie settings');
    b.onclick = function () { open(); };
    document.body.appendChild(b);
  }
  function open() {
    if (current) return;
    var old = document.querySelector('.tjc-re'); if (old) old.parentNode.removeChild(old);
    current = mount(cfg, document.body, false);
  }
  function check() {
    clearTimeout(timer);
    if (!cfg.enabled) return;
    if (hiddenHere()) { if (current) close(current); var o = document.querySelector('.tjc-re'); if (o) o.parentNode.removeChild(o); return; }
    if (answered()) { reopenBtn(); return; }
    var closed = false; try { closed = sessionStorage.getItem('tjc_closed') === String(cfg.version); } catch (x) {}
    if (closed || current) return;
    var d = Math.max(0, Math.min(60, parseInt(cfg.delaySeconds, 10) || 0));
    if (d) timer = setTimeout(function () { if (!answered() && !hiddenHere()) open(); }, d * 1000); else open();
  }
  function start() {
    cfg = conf(window.TJ_COOKIE);
    var c = read();
    var valid = c && c.version === cfg.version ? c : null;
    consentModeUpdate(valid, true);
    publish(valid);
    if (/^\/(wp-admin|wp-login)/.test(location.pathname)) return;
    check();
    window.addEventListener('hashchange', check);
  }
  window.TJCookie = {
    get: function () { var c = read(); return c && c.version === cfg.version ? c : null; },
    open: open,
    reset: function () { document.cookie = NAME + '=; Max-Age=0; Path=/'; publish(null); },
    preview: function (settings, host, choose) {
      Array.prototype.forEach.call(host.querySelectorAll('.tjc,.tjc-dim'), function (x) { x.parentNode.removeChild(x); });
      var el = mount(conf(settings), host, true);
      if (choose) { var b = el.querySelector('[data-tjc-act=manage]'); if (b) b.click(); }
      return el;
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
