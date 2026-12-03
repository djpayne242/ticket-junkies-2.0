/* TicketJunkies cookie notice. Shared by the stand-alone site and the WordPress plugin (copied to assets/tj-cookie.js).
 * Settings come from window.TJ_COOKIE (Admin Panel → Cookie Notice). The visitor's choice is kept in the cookie
 * "tj_cookie_consent" = "<version>|<accepted|declined|custom>|<analytics 0/1><marketing 0/1>".
 * Other scripts can read window.TJ_CONSENT or listen for the "tj:cookie-consent" event on document.
 * window.TJCookie.open() shows the notice again; TJCookie.preview(settings, element) draws it inside an element (Admin Panel preview). */
(function () {
  'use strict';
  var NAME = 'tj_cookie_consent';
  var D = {
    enabled: true, title: 'We use cookies 🍪',
    message: 'We use cookies to keep you logged in, remember your cart and understand how the site is used. Essential cookies are always on. You can accept or decline the rest.',
    acceptText: 'Accept all', declineText: 'Decline', showDecline: true, manageText: 'Choose cookies', showManage: true,
    policyText: 'Privacy Policy', policyUrl: '', position: 'bottom', theme: 'dark', accent: '#eb742a',
    expiryDays: 180, version: 1, showReopen: true, reopenText: 'Cookie settings',
    analyticsLabel: 'Analytics — help us see which pages people use', marketingLabel: 'Marketing — show you relevant ads on other sites'
  };
  var cfg = {};
  function conf(c) { var o = {}, k; for (k in D) o[k] = D[k]; c = c || {}; for (k in c) if (c[k] !== undefined && c[k] !== null) o[k] = c[k]; return o; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function safeUrl(u) { u = String(u || '').trim(); return /^(https?:\/\/|\/|#)/i.test(u) ? u : ''; }
  function hex(c) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#eb742a'; }
  function ink(c) { c = hex(c); var r = parseInt(c.substr(1, 2), 16), g = parseInt(c.substr(3, 2), 16), b = parseInt(c.substr(5, 2), 16); return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#12161f' : '#ffffff'; }

  function read() {
    var m = document.cookie.match(new RegExp('(?:^|; )' + NAME + '=([^;]*)'));
    if (!m) return null;
    var p = decodeURIComponent(m[1]).split('|');
    if (p.length < 3) return null;
    return { version: parseInt(p[0], 10) || 0, choice: p[1], analytics: p[2].charAt(0) === '1', marketing: p[2].charAt(1) === '1' };
  }
  function write(choice, a, mk) {
    var days = Math.max(1, Math.min(730, parseInt(cfg.expiryDays, 10) || 180));
    var v = cfg.version + '|' + choice + '|' + (a ? 1 : 0) + (mk ? 1 : 0);
    document.cookie = NAME + '=' + encodeURIComponent(v) + '; Max-Age=' + days * 86400 + '; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    publish({ version: cfg.version, choice: choice, analytics: !!a, marketing: !!mk });
  }
  function publish(c) {
    window.TJ_CONSENT = { necessary: true, analytics: !!(c && c.analytics), marketing: !!(c && c.marketing), choice: c ? c.choice : null };
    try { document.dispatchEvent(new CustomEvent('tj:cookie-consent', { detail: window.TJ_CONSENT })); } catch (e) {}
  }

  var CSS = '' +
    '.tjc{--tjc-bg:#12161f;--tjc-fg:#f3f4f6;--tjc-mut:#aeb4bf;--tjc-line:rgba(255,255,255,.14);--tjc-acc:#eb742a;--tjc-acc-ink:#fff;position:fixed;z-index:2147483000;font:15px/1.5 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--tjc-fg);box-sizing:border-box;text-align:left}' +
    '.tjc *,.tjc *::before,.tjc *::after{box-sizing:border-box}' +
    '.tjc.tjc-light{--tjc-bg:#fff;--tjc-fg:#1b1f2a;--tjc-mut:#5b6270;--tjc-line:#e5e7eb}' +
    '.tjc.tjc-brand{--tjc-bg:#376eb8;--tjc-fg:#fff;--tjc-mut:#dbe7f7;--tjc-line:rgba(255,255,255,.25)}' +
    '.tjc-box{background:var(--tjc-bg);border:1px solid var(--tjc-line);box-shadow:0 12px 40px rgba(0,0,0,.28);padding:18px 20px;display:flex;gap:14px 22px;align-items:center;flex-wrap:wrap}' +
    '.tjc-bottom,.tjc-top{left:0;right:0}.tjc-bottom{bottom:0}.tjc-top{top:0}' +
    '.tjc-bottom .tjc-box,.tjc-top .tjc-box{border-left:0;border-right:0;border-radius:0;justify-content:center}' +
    '.tjc-bottom .tjc-box{border-bottom:0}.tjc-top .tjc-box{border-top:0}' +
    '.tjc-bottom .tjc-text,.tjc-top .tjc-text{flex:1 1 420px;max-width:860px}' +
    '.tjc-bottom-left,.tjc-bottom-right{bottom:16px;width:min(400px,calc(100% - 32px))}.tjc-bottom-left{left:16px}.tjc-bottom-right{right:16px}' +
    '.tjc-bottom-left .tjc-box,.tjc-bottom-right .tjc-box,.tjc-center .tjc-box{border-radius:16px;flex-direction:column;align-items:stretch}' +
    '.tjc-center{inset:0;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,12,20,.55)}' +
    '.tjc-center .tjc-box{width:min(480px,100%)}' +
    '.tjc-title{font-weight:800;font-size:1.05em;margin:0 0 4px;color:var(--tjc-fg)}' +
    '.tjc-msg{margin:0;color:var(--tjc-mut);font-size:.93em}' +
    '.tjc-msg a{color:var(--tjc-fg);text-decoration:underline;font-weight:600}' +
    '.tjc-btns{display:flex;gap:8px;flex-wrap:wrap;align-items:center}' +
    '.tjc-bottom-left .tjc-btns,.tjc-bottom-right .tjc-btns,.tjc-center .tjc-btns{justify-content:flex-end}' +
    '.tjc button.tjc-btn{appearance:none!important;border:1px solid var(--tjc-line)!important;background:transparent!important;color:var(--tjc-fg)!important;font:inherit!important;font-weight:700!important;font-size:.92em!important;padding:10px 16px!important;border-radius:10px!important;cursor:pointer;min-height:42px;line-height:1.2!important;margin:0!important;text-transform:none!important;letter-spacing:normal!important;box-shadow:none!important;width:auto;height:auto}' +
    '.tjc button.tjc-btn:hover{border-color:var(--tjc-fg)!important}' +
    '.tjc button.tjc-btn.tjc-acc{background:var(--tjc-acc)!important;border-color:var(--tjc-acc)!important;color:var(--tjc-acc-ink)!important}.tjc button.tjc-btn.tjc-acc:hover{filter:brightness(1.07)}' +
    '.tjc button.tjc-btn.tjc-link{border-color:transparent!important;text-decoration:underline!important;padding-left:6px!important;padding-right:6px!important}' +
    '.tjc-btn:focus-visible,.tjc-sw input:focus-visible+i{outline:3px solid #84d65f;outline-offset:2px}' +
    '.tjc-prefs{width:100%;display:grid;gap:8px;border-top:1px solid var(--tjc-line);padding-top:12px}' +
    '.tjc-bottom .tjc-prefs,.tjc-top .tjc-prefs{max-width:860px}' +
    '.tjc-row{display:flex;gap:12px;align-items:center;justify-content:space-between;font-size:.9em;color:var(--tjc-fg);margin:0;cursor:pointer}' +
    '.tjc-row small{display:block;color:var(--tjc-mut)}' +
    '.tjc-sw{position:relative;flex:none;width:44px;height:26px}.tjc-sw input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer}' +
    '.tjc-sw i{position:absolute;inset:0;border-radius:99px;background:rgba(127,127,127,.45);transition:.2s}.tjc-sw i::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:.2s}' +
    '.tjc-sw input:checked+i{background:#5fb63a}.tjc-sw input:checked+i::after{left:21px}.tjc-sw input:disabled+i{opacity:.6}' +
    'button.tjc-re{position:fixed;left:14px;bottom:14px;z-index:2147482999;appearance:none;border:1px solid rgba(0,0,0,.12);background:#fff!important;color:#1b1f2a!important;font:600 13px/1 Inter,system-ui,sans-serif!important;padding:9px 12px!important;border-radius:99px!important;margin:0!important;text-transform:none!important;width:auto;height:auto;min-height:0;box-shadow:0 4px 14px rgba(0,0,0,.18);cursor:pointer;opacity:.9}' +
    'button.tjc-re:hover{opacity:1}' +
    '.tjc.tjc-pv{position:absolute}.tjc-center.tjc-pv{position:absolute}' +
    '@media (max-width:640px){.tjc-box{padding:16px}.tjc-btns{width:100%}.tjc-btns .tjc-btn{flex:1 1 auto}.tjc-bottom-left,.tjc-bottom-right{left:10px;right:10px;bottom:10px;width:auto}}' +
    '@media print{.tjc,.tjc-re{display:none!important}}';
  function style() {
    if (document.getElementById('tjc-style')) return;
    var s = document.createElement('style'); s.id = 'tjc-style'; s.textContent = CSS; (document.head || document.documentElement).appendChild(s);
  }

  function html(c, prefsOpen, cur) {
    var pol = safeUrl(c.policyUrl), pos = ['bottom', 'top', 'bottom-left', 'bottom-right', 'center'].indexOf(c.position) >= 0 ? c.position : 'bottom';
    var a = cur ? cur.analytics : false, m = cur ? cur.marketing : false;
    return '<div class="tjc-box" role="dialog" aria-live="polite" aria-label="' + esc(c.title || 'Cookies') + '"' + (pos === 'center' ? ' aria-modal="true"' : '') + '>' +
      '<div class="tjc-text">' + (c.title ? '<p class="tjc-title">' + esc(c.title) + '</p>' : '') +
      '<p class="tjc-msg">' + esc(c.message) + (pol && c.policyText ? ' <a href="' + esc(pol) + '">' + esc(c.policyText) + '</a>' : '') + '</p></div>' +
      (prefsOpen ? '<div class="tjc-prefs">' +
        '<label class="tjc-row"><span>Essential<small>Log in, cart and checkout. Always on.</small></span><span class="tjc-sw"><input type="checkbox" checked disabled /><i></i></span></label>' +
        '<label class="tjc-row"><span>' + esc(c.analyticsLabel) + '</span><span class="tjc-sw"><input type="checkbox" data-tjc="analytics"' + (a ? ' checked' : '') + ' /><i></i></span></label>' +
        '<label class="tjc-row"><span>' + esc(c.marketingLabel) + '</span><span class="tjc-sw"><input type="checkbox" data-tjc="marketing"' + (m ? ' checked' : '') + ' /><i></i></span></label>' +
        '</div>' : '') +
      '<div class="tjc-btns">' +
        (prefsOpen ? '<button type="button" class="tjc-btn" data-tjc-act="save">Save my choices</button>'
          : (c.showManage ? '<button type="button" class="tjc-btn tjc-link" data-tjc-act="manage">' + esc(c.manageText || 'Choose cookies') + '</button>' : '') +
            (c.showDecline ? '<button type="button" class="tjc-btn" data-tjc-act="decline">' + esc(c.declineText || 'Decline') + '</button>' : '')) +
        '<button type="button" class="tjc-btn tjc-acc" data-tjc-act="accept">' + esc(c.acceptText || 'Accept') + '</button>' +
      '</div></div>';
  }
  function mount(c, host, preview) {
    style();
    var pos = ['bottom', 'top', 'bottom-left', 'bottom-right', 'center'].indexOf(c.position) >= 0 ? c.position : 'bottom';
    var th = ['dark', 'light', 'brand'].indexOf(c.theme) >= 0 ? c.theme : 'dark';
    var el = document.createElement('div');
    el.className = 'tjc tjc-' + pos + ' tjc-' + th + (preview ? ' tjc-pv' : '');
    el.style.setProperty('--tjc-acc', hex(c.accent));
    el.style.setProperty('--tjc-acc-ink', ink(c.accent));
    var prefs = false;
    var draw = function () { el.innerHTML = html(c, prefs, read()); };
    draw();
    el.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-tjc-act]') : null;
      if (!b) return;
      var act = b.getAttribute('data-tjc-act');
      if (act === 'manage') { prefs = true; draw(); var f = el.querySelector('[data-tjc]'); if (f) f.focus(); return; }
      if (preview) { if (act === 'save') { prefs = false; draw(); } return; }
      if (act === 'accept') write('accepted', true, true);
      else if (act === 'decline') write('declined', false, false);
      else if (act === 'save') { var ai = el.querySelector('[data-tjc="analytics"]'), mi = el.querySelector('[data-tjc="marketing"]'); write('custom', ai && ai.checked, mi && mi.checked); }
      close(el);
    });
    host.appendChild(el);
    if (!preview && pos === 'center') { var acc = el.querySelector('.tjc-acc'); if (acc) setTimeout(function () { try { acc.focus({ preventScroll: true }); } catch (x) {} }, 50); }
    return el;
  }
  var current = null;
  function close(el) { if (el && el.parentNode) el.parentNode.removeChild(el); current = null; reopenBtn(); }
  function reopenBtn() {
    var old = document.querySelector('.tjc-re'); if (old) old.parentNode.removeChild(old);
    if (!cfg.enabled || !cfg.showReopen || current) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'tjc-re'; b.textContent = '🍪 ' + (cfg.reopenText || 'Cookie settings');
    b.setAttribute('aria-label', cfg.reopenText || 'Cookie settings');
    b.onclick = function () { open(); };
    document.body.appendChild(b);
  }
  function open() {
    if (current) return;
    var old = document.querySelector('.tjc-re'); if (old) old.parentNode.removeChild(old);
    current = mount(cfg, document.body, false);
  }
  function start() {
    cfg = conf(window.TJ_COOKIE);
    cfg.version = parseInt(cfg.version, 10) || 1;
    var c = read();
    var valid = c && c.version === cfg.version;
    publish(valid ? c : null);
    if (!cfg.enabled) return;
    if (/^\/(wp-admin|wp-login)/.test(location.pathname)) return;
    if (valid) reopenBtn(); else open();
  }
  window.TJCookie = {
    get: function () { var c = read(); return c && c.version === cfg.version ? c : null; },
    open: open,
    reset: function () { document.cookie = NAME + '=; Max-Age=0; Path=/'; publish(null); },
    preview: function (settings, host) {
      var old = host.querySelector('.tjc'); if (old) old.parentNode.removeChild(old);
      return mount(conf(settings), host, true);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
