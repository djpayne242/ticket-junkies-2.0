/* TicketJunkies header menu: "Show to" and "Look" for each link (Appearance → Menus and Customize → Menus).
   They are saved in the link's CSS classes (tj-show-… / tj-look-…), so nothing else is needed to keep them. */
(function () {
  var C = window.TJ_MENU_FIELDS || {};
  var MENU = parseInt(C.menu, 10) || 0;
  if (!MENU) return;
  function parse(v) {
    var out = { show: 'all', look: 'plain', rest: [] };
    String(v || '').split(/\s+/).forEach(function (x) {
      var m;
      if (!x) return;
      if ((m = /^tj-show-(\w+)$/.exec(x))) out.show = m[1];
      else if ((m = /^tj-look-(\w+)$/.exec(x))) out.look = m[1];
      else out.rest.push(x);
    });
    return out;
  }
  function build(p) {
    var c = p.rest.slice();
    if (p.show !== 'all') c.push('tj-show-' + p.show);
    if (p.look !== 'plain') c.push('tj-look-' + p.look);
    return c.join(' ');
  }
  function options(list, val) {
    return Object.keys(list).map(function (k) { return '<option value="' + k + '"' + (k === val ? ' selected' : '') + '>' + list[k] + '</option>'; }).join('');
  }
  function attach(box, input, before) {
    if (!input || box.querySelector('.tj-mf')) return;
    var p = parse(input.value);
    var w = document.createElement('div');
    w.className = 'tj-mf';
    w.innerHTML = '<label>Show to<select class="tj-mf-show">' + options(C.show, p.show) + '</select></label>'
      + '<label>Look<select class="tj-mf-look">' + options(C.look, p.look) + '</select></label>'
      + '<small>TicketJunkies header. Door-scanner staff only see links shown to "Anyone logged in" or "…door staff". Use <code>#tj-who</code> as the URL for the person\'s name and <code>#tj-logout</code> for Log Out.</small>';
    if (before && before.parentNode) before.parentNode.insertBefore(w, before); else box.appendChild(w);
    var sync = function () {
      var q = parse(input.value);
      q.show = w.querySelector('.tj-mf-show').value;
      q.look = w.querySelector('.tj-mf-look').value;
      input.value = build(q);
      if (window.jQuery) jQuery(input).trigger('input').trigger('change').trigger('keyup');
      else { input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }
    };
    w.querySelector('.tj-mf-show').addEventListener('change', sync);
    w.querySelector('.tj-mf-look').addEventListener('change', sync);
  }
  function scan() {
    // Appearance → Menus (only while the header menu is the one being edited)
    var cur = document.querySelector('#menu-to-edit') && document.querySelector('input#menu');
    if (cur && parseInt(cur.value, 10) === MENU) {
      document.querySelectorAll('#menu-to-edit li.menu-item').forEach(function (li) {
        var s = li.querySelector('.menu-item-settings');
        if (!s) return;
        attach(s, s.querySelector('input.edit-menu-item-classes'), s.querySelector('.field-move') || s.querySelector('.menu-item-actions'));
      });
    }
    // Customize → Menus → TicketJunkies header
    var sec = document.getElementById('sub-accordion-section-nav_menu[' + MENU + ']');
    if (sec) {
      sec.querySelectorAll('.customize-control-nav_menu_item').forEach(function (li) {
        var s = li.querySelector('.menu-item-settings');
        if (!s) return;
        attach(s, s.querySelector('.edit-menu-item-classes'), s.querySelector('.field-css-classes') || s.querySelector('.menu-item-actions'));
      });
    }
  }
  var t = 0;
  new MutationObserver(function () { clearTimeout(t); t = setTimeout(scan, 120); }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState !== 'loading') scan(); else document.addEventListener('DOMContentLoaded', scan);
})();
