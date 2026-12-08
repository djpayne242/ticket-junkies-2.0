// TicketJunkies.com — single-page frontend
'use strict';
// ---------- WordPress adapter (TicketJunkies plugin) ----------
// TJ_CONFIG is printed by the plugin: REST base, nonce, page URLs, asset URL.
const TJ = Object.assign({ rest: '/wp-json/tj/v1/', nonce: '', home: '/', assets: '', pages: {}, editor: false }, window.TJ_CONFIG || {});
// Pretty event address (/event/<slug>/): the plugin tells which event this page shows
if (TJ.eventRoute && TJ.eventRoute.path) window.TJ_PRETTY = Object.assign(window.TJ_PRETTY || {}, { [TJ.eventRoute.path]: TJ.eventRoute.hash });
let tjBooted = false;
// True inside the Elementor editor's preview: the page must never move to another page there,
// otherwise the editor ends up showing (and editing) a different page.
const TJ_EDITING = !!TJ.editor || /[?&]elementor-preview=/.test(location.search) || !!(window.elementorFrontend && elementorFrontend.isEditMode && elementorFrontend.isEditMode());
const TJ_PAGE_LABEL = { home: 'Home', event: 'Event', checkout: 'Ticket Cart', tickets: 'My Dashboard', organizer: 'Organizer Dashboard', scanner: 'Ticket Scanner', admin: 'Admin Panel', login: 'Log In', register: 'Create Account', ticket: 'Your Tickets' };
// Editor preview: instead of leaving the page, explain where the live site would go
function tjEditorStay(hash) {
  const label = TJ_PAGE_LABEL[tjPageOf(hash)] || 'another page';
  const note = `<div class="notice" style="margin:12px 0">✏️ <strong>Elementor preview.</strong> On the live site this step opens the <strong>${label}</strong> page. You are still editing this page.</div>`;
  const el = TJ_SCREEN && TJ_SCREEN.el;
  if (el && (!el.textContent.trim() || el.querySelector('.loading'))) el.innerHTML = note;
}
// Which WordPress page shows each part of the app. Keys of TJ.pages: home, event, checkout, tickets, organizer, admin, login, register, ticket
const TJ_ROUTE_PAGE = { '': 'home', event: 'event', rsvp: 'event', rsvps: 'organizer', venue: 'event', city: 'event', checkout: 'checkout', cart: 'checkout', order: 'checkout', tickets: 'tickets', dashboard: 'organizer', create: 'organizer', edit: 'organizer', attendees: 'organizer', reports: 'organizer', campaigns: 'organizer', coupons: 'organizer', payouts: 'organizer', 'contact-organizer': 'event', admin: 'admin', login: 'login', register: 'register', t: 'ticket', scan: 'scanner', scanners: 'organizer', badges: 'organizer', print: 'organizer', pos: 'organizer', 'scanner-invite': 'scanner', app: 'tickets' };
const tjSeg = (hash) => String(hash || '').replace(/^#?\/?/, '').split(/[/?]/)[0];
const tjPageOf = (hash) => {
  const key = Object.prototype.hasOwnProperty.call(TJ_ROUTE_PAGE, tjSeg(hash)) ? TJ_ROUTE_PAGE[tjSeg(hash)] : 'home';
  // The scanner opens on the Scanner page (editable in Elementor). Sites without that page scan inside the Organizer Dashboard.
  if (key === 'scanner') return (TJ_SCREEN && TJ_SCREEN.key === 'scanner') || TJ.pages.scanner ? 'scanner' : 'organizer';
  return key;
};
function tjApi(url) { return /^https?:/.test(url) ? url : TJ.rest + String(url).replace(/^\/?api\//, ''); }
// '#/event/evt_1' -> https://site/event/#/event/evt_1   ·   '#/?q=x' -> https://site/?q=x
function tjRouteUrl(hash) {
  hash = '#/' + String(hash || '').replace(/^#?\/?/, '');
  const key = tjPageOf(hash);
  const base = TJ.pages[key] || TJ.home;
  if (key === 'home') { const qs = hash.split('?')[1]; return base + (qs ? (base.includes('?') ? '&' : '?') + qs : ''); }
  return base + hash;
}
// The routed "screen" widget on this page (event page, checkout, dashboards …)
let TJ_SCREEN = null;
const TJ_SCREEN_DEFAULT = {
  home: () => '#/',
  event: () => { const id = new URLSearchParams(location.search).get('id'); return id ? '#/event/' + id : (TJ.sampleEvent ? '#/event/' + TJ.sampleEvent : '#/event/'); },
  // the Ticket Cart page shows the cart (the old "#/checkout/<event>" address forwarded to the event page)
  checkout: () => '#/cart',
  tickets: () => '#/tickets', organizer: () => '#/dashboard', scanner: () => '#/scan', admin: () => '#/admin', login: () => '#/login', register: () => '#/register', ticket: () => '#/t',
};
function tjScreenAllows(hash) { return !!TJ_SCREEN && tjPageOf(hash) === TJ_SCREEN.key; }
function tjCurrentRoute() {
  if (!location.hash && typeof prettyHash === 'function' && prettyHash()) return prettyHash();
  if (TJ_SCREEN && location.hash && location.hash.length > 2 && tjScreenAllows(location.hash)) return location.hash;
  if (TJ_SCREEN && location.hash && location.hash.length > 2) return location.hash; // belongs to another page: route() forwards it
  return TJ_SCREEN ? TJ_SCREEN_DEFAULT[TJ_SCREEN.key]() : '#/' + location.search;
}
function tjGo(hash) {
  hash = '#/' + String(hash || '').replace(/^#?\/?/, '');
  if (tjScreenAllows(hash)) { if (location.hash === hash) route(); else location.hash = hash; return; }
  if (TJ_EDITING) { tjEditorStay(hash); return; }
  location.href = tjRouteUrl(hash);
}
// Links written as "#/..." are rewritten to the right page (so "open in new tab" works too)
function tjFixLinks(root) {
  (root.querySelectorAll ? root.querySelectorAll('a[href^="#/"]') : []).forEach((a) => {
    const h = a.getAttribute('href');
    if (!tjScreenAllows(h)) a.setAttribute('href', tjRouteUrl(h));
  });
}
new MutationObserver((muts) => { for (const m of muts) m.addedNodes.forEach((n) => { if (n.nodeType === 1) { if (n.matches && n.matches('a[href^="#/"]')) tjFixLinks(n.parentNode || n); else tjFixLinks(n); } }); })
  .observe(document.documentElement, { childList: true, subtree: true });
// Body-level container for toasts and pop-ups (keeps them inside the plugin's styles)
function tjFloat(id) {
  let f = document.getElementById('tj-float');
  if (!f) { f = document.createElement('div'); f.id = 'tj-float'; f.className = 'tj-root tj-float'; f.innerHTML = '<div id="toast" class="toast" hidden></div>'; document.body.appendChild(f); }
  return id ? document.getElementById(id) : f;
}


let $app = document.createElement('div');
let $nav = document.getElementById('nav') || document.createElement('nav');
let me = null;
let META = { categories: [], feePercent: 0.035, feeFixed: 0.99 };

const CAT_STYLE_BASE = {
  'Music': ['#376eb8', '#5fa4f0', '🎵'],
  'Nightlife': ['#2a1b5c', '#8a3ffc', '🪩'],
  'Comedy': ['#eb742a', '#f7b267', '🎤'],
  'Food & Drink': ['#c0392b', '#eb742a', '🍹'],
  'Sports': ['#1d7a46', '#84d65f', '🏆'],
  'Arts': ['#9b2c6e', '#eb742a', '🎨'],
  'Business': ['#1b2a41', '#376eb8', '💼'],
  'Community': ['#3e7f22', '#84d65f', '🥁'],
};
const CAT_STYLE = new Proxy(CAT_STYLE_BASE, { get: (t, k) => (META && META.categoryStyles && META.categoryStyles[k]) || t[k] });

const ROLE_LABEL = { user: 'Attendee', organizer: 'Organizer', admin: 'Admin', scanner: 'Door Scanner' };

// ---------- utils ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '$' + Number(n).toFixed(2);
const round2 = (n) => Math.round(n * 100) / 100;
const fee = (p) => (p > 0 ? round2(p * META.feePercent + META.feeFixed) : 0);
const fmtLong = (iso) => new Date(iso).toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtShort = (iso) => new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const multiDay = (ev) => ev.schedule === 'multi' || (ev.endsAt && new Date(ev.endsAt).toDateString() !== new Date(ev.startsAt).toDateString() && new Date(ev.endsAt) - new Date(ev.startsAt) > 20 * 3600000);
const fmtDay = (iso) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const cardWhen = (ev) => multiDay(ev) ? `${fmtDay(ev.startsAt)} – ${fmtDay(ev.endsAt)}` : fmtShort(ev.startsAt);
const toLocalInput = (iso) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

// Speed: data the page was sent with (TJ_CONFIG.preload / TJ_PRELOAD) is used for the first seconds after it opens,
// and identical requests made at the same moment share one answer.
let API_PRELOAD = (typeof window !== 'undefined' && ((window.TJ_CONFIG && window.TJ_CONFIG.preload) || window.TJ_PRELOAD)) || null;
if (API_PRELOAD) setTimeout(() => { API_PRELOAD = null; }, 20000);
const API_PENDING = new Map();
const apiCopy = (d) => { try { return typeof structuredClone === 'function' ? structuredClone(d) : JSON.parse(JSON.stringify(d)); } catch { return JSON.parse(JSON.stringify(d)); } };
async function api(url, { method = 'GET', body } = {}) {
  if (method !== 'GET') { API_PRELOAD = null; return apiFetch(url, method, body); }
  const key = String(url).replace(/[?&]+$/, '');
  if (API_PRELOAD && Object.prototype.hasOwnProperty.call(API_PRELOAD, key)) return apiCopy(API_PRELOAD[key]);
  if (!API_PENDING.has(key)) API_PENDING.set(key, apiFetch(url, 'GET').finally(() => API_PENDING.delete(key)));
  return apiCopy(await API_PENDING.get(key));
}
async function apiFetch(url, method, body) {
  const headers = { 'X-WP-Nonce': TJ.nonce };
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(tjApi(url), { method, credentials: 'same-origin', headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (data && typeof data.nonce === 'string' && data.nonce) TJ.nonce = data.nonce;
  if (!res.ok) { const e = new Error(data.error || data.message || 'Request failed'); e.status = res.status; throw e; }
  return data;
}

let toastTimer;
function toast(msg, isErr = false) {
  const t = tjFloat('toast');
  t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200);
}
// Ask the organizer why a check-in is being undone. Resolves to the reason text, or null when cancelled.
function askUndoReason(name, code) {
  return new Promise((resolve) => {
    toast('', false); document.getElementById('toast').hidden = true;
    const host = document.getElementById('tj-float') || document.body;
    const wrap = document.createElement('div');
    wrap.className = 'undo-ov';
    const presets = ['Scanned by mistake', 'Wrong ticket scanned', 'Guest left and will come back', 'Guest was turned away'];
    wrap.innerHTML = `<form class="undo-box" novalidate role="dialog" aria-modal="true" aria-labelledby="undoTitle" autocomplete="off">
      <h3 id="undoTitle">↩ Undo check-in</h3>
      <p class="muted small"><strong>${esc(name)}</strong>${code ? ' · <span class="code">' + esc(code) + '</span>' : ''} will be marked as <strong>not checked in</strong>, so the ticket can be scanned again.</p>
      <label class="undo-l" for="undoReason">Reason <span class="req">*</span></label>
      <div class="undo-chips">${presets.map((p) => `<button type="button" class="undo-chip" data-r="${esc(p)}">${esc(p)}</button>`).join('')}</div>
      <textarea id="undoReason" name="reason" rows="2" maxlength="200" required placeholder="Why are you undoing this check-in?"></textarea>
      <div class="undo-err" hidden>Please give a reason (at least 3 characters).</div>
      <div class="undo-btns"><button type="button" class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-primary">Undo check-in</button></div>
    </form>`;
    host.appendChild(wrap);
    const f = wrap.querySelector('form'), ta = f.elements.reason, err = wrap.querySelector('.undo-err');
    const done = (v) => { document.removeEventListener('keydown', onKey); wrap.remove(); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') done(null); };
    document.addEventListener('keydown', onKey);
    wrap.onclick = (e) => {
      if (e.target === wrap || e.target.closest('[data-x]')) return done(null);
      const chip = e.target.closest('.undo-chip');
      if (chip) { ta.value = chip.dataset.r; wrap.querySelectorAll('.undo-chip').forEach((c) => c.classList.toggle('on', c === chip)); err.hidden = true; ta.focus(); }
    };
    f.onsubmit = (e) => { e.preventDefault(); const v = ta.value.trim(); if (v.length < 3) { err.hidden = false; ta.focus(); return; } done(v); };
    setTimeout(() => ta.focus(), 30);
  });
}
const undoNote = (a) => (a && !a.checkedIn && a.undoReason ? `<div class="undo-note small">↩ Check-in undone${a.undoneAt ? ' ' + esc(fmtTime(a.undoneAt)) : ''}${a.undoneBy ? ' by ' + esc(a.undoneBy) : ''}: “${esc(a.undoReason)}”</div>` : '');
const go = (hash) => tjGo(hash);
const loadingHtml = () => (META.preloader && META.preloader.enabled ? '<div class="loading" aria-hidden="true"></div>' : '<div class="loading">Loading…</div>');
const loading = () => { $app.innerHTML = loadingHtml(); };

// All of an event's flyers, main one first (2 or more play as a slideshow)
const eventFlyers = (ev) => (ev && ev.imageUrl ? [{ url: ev.imageUrl, label: ev.imageLabel || '' }, ...(Array.isArray(ev.flyers) ? ev.flyers : []).filter((f) => f && f.url && f.url !== ev.imageUrl)] : []);
function cover(ev, cls = '') {
  const fl = eventFlyers(ev);
  if (fl.length > 1) {
    const big = cls === 'big', n = fl.length;
    const first = cover({ ...ev, flyers: [], imageLabel: '' }, cls).replace(/^<div class="cover has-img [^"]*">/, '').replace(/<\/div>$/, '');
    const slide = (f, i) => `<div class="cover-slide" aria-roledescription="slide" aria-label="${i + 1} of ${n}">${i ? `<img class="cover-img" src="${esc(f.url)}" alt="${esc(ev.title)} – flyer ${i + 1}" loading="lazy" decoding="async" />` : first}${f.label ? `<span class="cover-cap">${esc(f.label)}</span>` : ''}</div>`;
    return `<div class="cover has-img cover-slides ${cls}" data-slides="${n}" data-at="0" aria-roledescription="carousel" aria-label="${esc(ev.title)} flyers">
      <div class="cover-track">${fl.map(slide).join('')}</div>
      ${big ? '<button type="button" class="cs-nav cs-prev" aria-label="Previous flyer">‹</button><button type="button" class="cs-nav cs-next" aria-label="Next flyer">›</button>' : ''}
      <div class="cs-dots">${fl.map((_, i) => big ? `<button type="button" class="cs-dot${i ? '' : ' on'}" data-go="${i}" aria-label="Show flyer ${i + 1}"></button>` : `<span class="cs-dot${i ? '' : ' on'}"></span>`).join('')}</div>
    </div>`;
  }
  if (ev.imageUrl) {
    // Built-in flyers have a light 800px copy for cards; the browser picks the right size for the screen.
    const card = /^\/flyers\/[\w-]+\.jpg$/.test(ev.imageUrl) && !/-(card|share)\.jpg$/.test(ev.imageUrl) ? ev.imageUrl.replace(/\.jpg$/, '-card.jpg') : '';
    const srcset = card ? ` srcset="${esc(card)} 800w, ${esc(ev.imageUrl)} 1600w" sizes="${cls === 'big' ? '(max-width: 1240px) 100vw, 1200px' : '(max-width: 640px) 100vw, 420px'}"` : '';
    return `<div class="cover has-img ${cls}"><img class="cover-img" src="${esc(cls === 'big' || !card ? ev.imageUrl : card)}"${srcset} alt="${esc(ev.title)}" ${cls === 'big' ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" /></div>`;
  }
  const [a, b, icon] = CAT_STYLE[ev.category] || ['#376eb8', '#84d65f', '🎟️'];
  return `<div class="cover ${cls}" style="background:linear-gradient(135deg,${a},${b})"><span class="cover-icon">${icon}</span><span class="cover-title">${esc(ev.title)}</span></div>`;
}
const tierKindOf = (t) => t.kind || (t.price > 0 ? 'paid' : 'free');
// ---- flyer slideshows: slide to the next flyer every few seconds (paused while the mouse is on it) ----
const COVER_MS = 4500;
const HOVER_PAUSE = window.matchMedia ? matchMedia('(hover: hover)') : { matches: true }; // phones keep sliding after a tap
function coverGo(el, i) {
  const n = Number(el.dataset.slides) || 1; i = ((i % n) + n) % n;
  el.dataset.at = i;
  const tr = el.querySelector('.cover-track'); if (tr) tr.style.transform = `translateX(-${i * 100}%)`;
  el.querySelectorAll('.cs-dot').forEach((d, k) => d.classList.toggle('on', k === i));
  const imgs = el.querySelectorAll('.cover-img'); [i, (i + 1) % n].forEach((k) => { if (imgs[k]) imgs[k].loading = 'eager'; });
}
setInterval(() => {
  if (document.hidden) return;
  document.querySelectorAll('.cover-slides').forEach((el) => {
    if (el.dataset.hold || (HOVER_PAUSE.matches && el.matches(':hover'))) return;
    const r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight || !r.width) return;
    coverGo(el, Number(el.dataset.at) + 1);
  });
}, COVER_MS);
const coverHold = (el) => { el.dataset.hold = '1'; clearTimeout(el._holdT); el._holdT = setTimeout(() => { delete el.dataset.hold; }, 10000); };
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('.cover-slides .cs-nav, .cover-slides button.cs-dot'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const el = b.closest('.cover-slides'); coverHold(el);
  coverGo(el, b.classList.contains('cs-prev') ? Number(el.dataset.at) - 1 : b.classList.contains('cs-next') ? Number(el.dataset.at) + 1 : Number(b.dataset.go));
}, true);
{ let sx = null, sy = 0;
  document.addEventListener('touchstart', (e) => { const el = e.target.closest && e.target.closest('.cover-slides'); sx = el ? e.touches[0].clientX : null; sy = el ? e.touches[0].clientY : 0; }, { passive: true });
  document.addEventListener('touchend', (e) => { if (sx === null) return; const el = e.target.closest && e.target.closest('.cover-slides'); const t = e.changedTouches[0]; const dx = t.clientX - sx, dy = t.clientY - sy; sx = null;
    if (!el || Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return; coverHold(el); coverGo(el, Number(el.dataset.at) + (dx < 0 ? 1 : -1)); }, { passive: true }); }
// "From $25" / "Free" / "Donation · from $5" / "Pay what you want" — plain text, or null when sold out
function priceText(kind, min, many = true) {
  if (kind === null || kind === undefined) return null;
  if (kind === 'donation') return min > 0 ? `Donation · from ${money(min)}` : 'Pay what you want';
  if (kind === 'free' || min === 0) return 'Free';
  return many ? `From ${money(min)}` : money(min);
}
// soon = sales not started · open = can be bought · closed = sales end has passed
function tierSaleState(t) {
  const now = Date.now();
  if (t.salesStart && new Date(t.salesStart).getTime() > now) return 'soon';
  if (t.salesEnd && new Date(t.salesEnd).getTime() <= now) return 'closed';
  return 'open';
}
const tierOnSaleNow = (t) => tierSaleState(t) === 'open';
// how many of this ticket type the visitor can still pick (per-person limit, or 10 per order)
const tierCap = (t) => Math.max(0, Math.min(t.remaining, t.maxPerPerson ? t.maxPerPerson - (t.boughtByYou || 0) : 10));
// Create/Edit Event: each ticket's "🪑 Assigned seat" switch shows only when the event uses assigned seating
let seatTiersChanged = null;
function seatOptSync() {
  const form = document.getElementById('evForm'); if (!form) return;
  const on = (form.querySelector('[name=seatMode]:checked') || {}).value === 'seats' && (form.querySelector('[name=format]:checked') || {}).value !== 'virtual';
  form.querySelectorAll('.tier-seat-opt').forEach((x) => x.classList.toggle('hidden', !on));
}
function nextSaleStart(ev) { return ev.tiers.filter((t) => t.remaining > 0 && t.visibility !== 'private' && tierSaleState(t) === 'soon').map((t) => t.salesStart).sort()[0] || null; }
function salesClosed(ev) { const a = ev.tiers.filter((t) => t.remaining > 0 && t.visibility !== 'private'); return a.length > 0 && a.every((t) => tierSaleState(t) === 'closed'); }
// "Nov 25, 2:00 PM – Nov 30, 11:59 PM" for a ticket type's sales window
function salesWindowText(t) {
  const f = (iso) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (t.salesStart && t.salesEnd) return `Sales: ${f(t.salesStart)} – ${f(t.salesEnd)}`;
  if (t.salesStart) return `Sales start ${f(t.salesStart)}`;
  if (t.salesEnd) return `Sales end ${f(t.salesEnd)}`;
  return '';
}
function lowestTier(ev) {
  const open = ev.tiers.filter((t) => t.remaining > 0 && t.visibility !== 'private' && tierOnSaleNow(t));
  if (!open.length) return null;
  return open.reduce((a, t) => (t.price < a.price || (t.price === a.price && tierKindOf(t) === 'paid') ? t : a), open[0]);
}
function priceFrom(ev) {
  const t = lowestTier(ev);
  if (!t) return nextSaleStart(ev) ? '<span class="badge soon">On sale soon</span>' : salesClosed(ev) ? '<span class="badge">Sales ended</span>' : '<span class="badge soldout">Sold out</span>';
  return esc(priceText(tierKindOf(t), t.price, ev.tiers.filter((x) => x.visibility !== 'private').length > 1));
}

// ---------- countdown to the start of each event (updates every second) ----------
function cdParts(ms) { const s = Math.max(0, Math.floor(ms / 1000)); return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 }; }
const p2 = (n) => String(n).padStart(2, '0');
function countdownState(startsAt, endsAt) {
  const now = Date.now(), st = new Date(startsAt).getTime(), en = new Date(endsAt).getTime();
  return now < st ? 'soon' : now < en ? 'live' : 'ended';
}
// Two clock designs, picked in Admin Panel → Settings → Countdown clock:
// event clocks (event page, event cards, calendar) and ticket clocks (ticket types "On sale in" / "Sales end in", My Tickets).
const CLOCK_STYLES = [['classic', 'Classic (blue → orange)'], ['midnight', 'Midnight'], ['flip', 'Flip clock'], ['light', 'Light'], ['neon', 'Neon']];
function clockStyle(kind = 'event') {
  const c = META.clock || {};
  const ok = (v) => CLOCK_STYLES.some(([k]) => k === v);
  const ev = { style: ok(c.style) ? c.style : 'classic', seconds: c.seconds !== false };
  if (kind !== 'ticket') return ev;
  // tickets follow the event clock until a separate ticket look is saved
  return { style: ok(c.ticketStyle) ? c.ticketStyle : ev.style, seconds: typeof c.ticketSeconds === 'boolean' ? c.ticketSeconds : ev.seconds };
}
function clockHtml({ start, end, size = 'big', label = '⏳ This event goes live in', kind = '', look = null }) {
  const cs = look ? { ...clockStyle(), ...look } : clockStyle();
  const units = cs.seconds ? ['Days', 'Hours', 'Minutes', 'Seconds'] : ['Days', 'Hours', 'Minutes'];
  const cls = `cd-big${size === 'big' ? '' : ' cd-' + size} cd-s-${cs.style}${cs.seconds ? '' : ' cd-nosec'}`;
  return `<div class="${cls}" data-cd="${esc(start)}" data-cd-end="${esc(end || start)}"${kind ? ` data-cd-kind="${kind}"` : ''} aria-live="off"><div class="cd-big-label">${label}</div><div class="cd-big-boxes">${units.map((l, i) => `<div class="cd-box"><b data-cd-u="${i}">--</b><span>${l}</span></div>`).join('')}</div><div class="cd-big-msg"></div></div>`;
}
function countdownHtml(ev, big = false, look = null) {
  if (big === true) return clockHtml({ start: ev.startsAt, end: ev.endsAt, size: 'big', look });
  return clockHtml({ start: ev.startsAt, end: ev.endsAt, size: 'card', label: '⏳ Goes live in', look });
}
function tickCountdowns() {
  document.querySelectorAll('[data-cd]').forEach((el) => {
    const state = countdownState(el.dataset.cd, el.dataset.cdEnd);
    if (el.dataset.cdState !== state) { el.dataset.cdState = state; el.classList.toggle('is-live', state === 'live'); el.classList.toggle('is-ended', state === 'ended'); }
    const kind = el.dataset.cdKind;
    // ticket type clocks: tell the ticket picker when a ticket goes on sale or stops selling
    if (kind && state !== 'soon' && !el.dataset.cdFired) { el.dataset.cdFired = '1'; el.dispatchEvent(new CustomEvent('tj:onsale', { bubbles: true })); }
    const ms = new Date(el.dataset.cd).getTime() - Date.now();
    if (el.classList.contains('cd-big')) {
      const msg = el.querySelector('.cd-big-msg'), boxes = el.querySelector('.cd-big-boxes'), lbl = el.querySelector('.cd-big-label');
      if (state !== 'soon') {
        boxes.style.display = 'none'; lbl.style.display = 'none';
        msg.textContent = kind === 'sale' ? '✅ On sale now' : kind === 'saleEnd' ? 'Sales ended' : state === 'live' ? '🔴 This event is LIVE now!' : 'This event has ended';
        return;
      }
      // without seconds, round up to the next minute so the clock never shows 0 while time is left
      const c = cdParts(el.classList.contains('cd-nosec') ? Math.ceil(ms / 60000) * 60000 : ms);
      [c.d, p2(c.h), p2(c.m), p2(c.s)].forEach((v, i) => { const b = el.querySelector(`[data-cd-u="${i}"]`); if (b && b.textContent !== String(v)) b.textContent = v; });
      return;
    }
    const c = cdParts(ms);
    const t = el.querySelector('.cd-txt') || el;
    const left = `${c.d ? c.d + 'd ' : ''}${p2(c.h)}h ${p2(c.m)}m ${p2(c.s)}s`;
    if (kind === 'saleEnd') { t.textContent = state === 'soon' ? `Sales end in ${left}` : 'Sales ended'; return; }
    if (kind === 'sale') { t.textContent = state === 'soon' ? `On sale in ${left}` : 'On sale now'; return; }
    t.textContent = state === 'live' ? 'Live now' : state === 'ended' ? 'Ended' : `Goes live in ${left}`;
  });
}
let cdTimer = null;
function startCountdowns() { tickCountdowns(); if (!cdTimer) cdTimer = setInterval(() => { if (document.querySelector('[data-cd]')) tickCountdowns(); }, 1000); }
new MutationObserver(() => { if (document.querySelector('[data-cd]:not([data-cd-state])')) startCountdowns(); }).observe(document.documentElement, { childList: true, subtree: true });
// o (optional, Elementor "TJ Event Grid"): btnText, viewText
const card = (ev, o) => { const co = o && typeof o === 'object' ? o : {}; return `
  <a class="card" href="#/event/${esc(ev.id)}">
    ${cover(ev)}
    <div class="card-body">
      <div class="card-date">${esc(cardWhen(ev))}${ev.moreDates ? ` <span class="more-dates">+${ev.moreDates} more date${ev.moreDates > 1 ? 's' : ''}</span>` : ''}</div>
      <h3>${esc(ev.title)}</h3>
      <div class="muted small card-venue">${ev.format === 'virtual' ? '🖥️ Online event' : `${esc(ev.venue)} · ${esc(ev.city)}`}${(ev.extraVenues || []).length ? ` <span class="more-dates">+${ev.extraVenues.length} venue${ev.extraVenues.length > 1 ? 's' : ''}</span>` : ''}</div>
      <div class="muted small card-org">By ${esc(ev.organizer)}</div>
      <div class="card-cd">${countdownHtml(ev, 'card')}</div>
      <div class="card-buy"><span class="price">${priceFrom(ev)}</span>${lowestTier(ev) ? `<span class="btn btn-primary btn-sm card-get">${esc(co.btnText || 'Get tickets →')}</span>` : `<span class="btn btn-ghost btn-sm card-get off">${esc(co.viewText || 'View event')}</span>`}</div>
      <div class="card-foot"><span class="card-foot-r"><span class="tag">${esc(ev.category)}</span><button class="card-share" data-share="${esc(ev.id)}" title="Share this event" aria-label="Share ${esc(ev.title)}">${SHARE_ICON}</button></span></div>
    </div>
  </a>`; };
// Sort order for the Elementor "TJ Event Grid" (the API already returns soonest first)
function tjSortEvents(list, how) {
  const t = (e) => new Date(e.startsAt).getTime();
  const p = (e) => { const x = lowestTier(e); return x ? Number(x.price) || 0 : null; };
  const by = {
    date: (a, b) => t(a) - t(b),
    date_desc: (a, b) => t(b) - t(a),
    price: (a, b) => (p(a) ?? Infinity) - (p(b) ?? Infinity) || t(a) - t(b),
    price_desc: (a, b) => (p(b) ?? -1) - (p(a) ?? -1) || t(a) - t(b),
    title: (a, b) => String(a.title).localeCompare(String(b.title)),
    featured: (a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || t(a) - t(b),
  }[how];
  return by ? [...list].sort(by) : list;
}

const errBox = (id) => `<div class="error hidden" id="${id}"></div>`;
function showErr(id, msg) { const el = document.getElementById(id); if (el) { el.textContent = msg; el.classList.remove('hidden'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }

// Shrinks an uploaded flyer to at most 1600px wide (keeps GIFs and already-small files as they are)
function optimizeFlyer(dataUrl, fileType) {
  return new Promise((resolve) => {
    if (/gif/i.test(fileType || '')) return resolve(dataUrl);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / img.width, 2000 / img.height);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      const out = c.toDataURL('image/jpeg', 0.82);
      resolve(out.length < dataUrl.length ? out : dataUrl);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

// Makes a ≤1200px JPEG under ~280 KB for link previews
function shrinkForShare(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1200 / img.width, 1200 / img.height);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      let q = 0.85, out = c.toDataURL('image/jpeg', q);
      while (out.length * 0.75 > 280 * 1024 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      resolve(out);
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

// ---------- Google reCAPTCHA ("I'm not a robot") ----------
// Google draws the box (304 × 78 px) in its own frame: it is shown at full size, in Google's light or dark style to
// match day / night mode, and scaled down evenly (never cropped) when the space is narrower, e.g. on small phones.
const Captcha = (() => {
  let loading = null;
  const load = () => (loading ||= new Promise((resolve, reject) => {
    window.__tjCaptchaReady = () => resolve(window.grecaptcha);
    const s = document.createElement('script');
    s.src = 'https://www.google.com/recaptcha/api.js?onload=__tjCaptchaReady&render=explicit';
    s.async = true; s.defer = true;
    s.onerror = () => { loading = null; reject(new Error('Robot check could not load. Check your connection and reload the page.')); };
    document.head.appendChild(s);
  }));
  const dark = () => document.documentElement.getAttribute('data-theme') === 'dark';
  // Renders the checkbox into `el`; returns { token(), reset() }
  function mount(el) {
    let widgetId = null, theme = '', solved = '';
    const fit = () => {
      const box = el.querySelector('.cap-fit'); if (!box) return;
      const w = el.clientWidth || 304;
      const k = Math.min(1, w / 304);
      box.style.transform = k < 1 ? `scale(${k.toFixed(3)})` : '';
      el.style.height = k < 1 ? Math.ceil(78 * k) + 'px' : '';
    };
    const draw = () => {
      if (!el.isConnected) return;
      theme = dark() ? 'dark' : 'light';
      el.innerHTML = '';
      const box = document.createElement('div');
      box.className = 'cap-fit';
      el.appendChild(box);
      widgetId = window.grecaptcha.render(box, {
        sitekey: META.captcha.siteKey,
        theme,
        callback: (t) => { solved = t; el.closest('form')?.querySelector('.error')?.classList.add('hidden'); },
        'expired-callback': () => { solved = ''; },
      });
      fit();
    };
    el.innerHTML = '<div class="muted small cap-loading">Loading robot check…</div>';
    load().then(draw).catch((e) => { el.innerHTML = `<div class="error">${esc(e.message)}</div>`; });
    // day / night switch: redraw in the matching style (keeps a ticked box ticked unless it has to be redrawn before it was used)
    const mo = new MutationObserver(() => { if (!el.isConnected) return mo.disconnect(); if (widgetId !== null && !solved && (dark() ? 'dark' : 'light') !== theme) draw(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    if (window.ResizeObserver) new ResizeObserver(fit).observe(el); else window.addEventListener('resize', fit);
    return {
      token: () => (widgetId !== null && window.grecaptcha ? window.grecaptcha.getResponse(widgetId) : ''),
      reset: () => { solved = ''; if (widgetId !== null && window.grecaptcha) window.grecaptcha.reset(widgetId); },
    };
  }
  return { mount };
})();

// ---------- theme (light / dark / auto) ----------
const Theme = (() => {
  const mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : { matches: false };
  const get = () => { try { return localStorage.getItem('tj_theme') || 'auto'; } catch { return 'auto'; } };
  const apply = (pref) => {
    const dark = pref === 'dark' || (pref === 'auto' && mq.matches);
    const root = document.documentElement;
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    root.setAttribute('data-theme-pref', pref);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#12161f' : '#ffffff');
    document.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === pref)));
  };
  const set = (pref) => {
    try { localStorage.setItem('tj_theme', pref); } catch {}
    apply(pref);
    toast({ light: '☀️ Light mode', dark: '🌙 Dark mode', auto: `🖥️ Auto — following your device (${mq.matches ? 'dark' : 'light'} right now)` }[pref]);
  };
  // Auto mode follows the device live (e.g. a phone switching to dark at sunset)
  const onChange = () => { if (get() === 'auto') apply('auto'); };
  if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-theme-set]'); if (b) set(b.dataset.themeSet); });
  apply(get());
  return { get, set };
})();

// ---------- sharing ----------
const SHARE_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v14"/></svg>';
const ICONS = {
  whatsapp: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3.7.3 1.2.5 1.7.6.7.2 1.3.2 1.8.1.6-.1 1.7-.7 1.9-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.6-.3zM12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4C2.7 15.6 2.2 13.8 2.2 12 2.2 6.6 6.6 2.2 12 2.2c2.6 0 5.1 1 6.9 2.9 1.8 1.8 2.9 4.3 2.9 6.9 0 5.4-4.4 9.8-9.8 9.8zm8.4-18.2C18.1 1.3 15.2.1 12 .1 5.5.1.2 5.4.2 11.9c0 2.1.5 4.1 1.6 5.9L.1 23.9l6.3-1.6c1.7.9 3.7 1.4 5.6 1.4 6.5 0 11.8-5.3 11.8-11.8 0-3.2-1.2-6.1-3.4-8.3z"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.69.24 2.69.24v2.97h-1.52c-1.49 0-1.96.93-1.96 1.89v2.25h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.67l7.73-8.84L1.25 2.25h6.83l4.71 6.23 5.45-6.23zm-1.16 17.52h1.83L7.08 4.13H5.12l11.96 15.64z"/></svg>',
  telegram: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71l-4.14-3.06-1.99 1.93c-.23.23-.42.42-.83.42z"/></svg>',
  sms: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.9-.9L3 20.5l1.6-4.4A8.2 8.2 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/></svg>',
  email: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/></svg>',
  instagram: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4.5"/><circle cx="17.6" cy="6.4" r="1.2" fill="currentColor" stroke="none"/></svg>',
  link: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  qr: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v1M14 20h1M17 17h4v4h-4"/></svg>',
  more: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
};
const shareUrl = (ev) => (ev.url ? new URL(ev.url, location.href).href : `${TJ.home}e/${ev.id}`);
function shareText(ev, going = false) {
  const when = new Date(ev.startsAt).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return going
    ? `I'm going to ${ev.title} 🎉 ${when} at ${ev.venue}. Get your tickets on TicketJunkies:`
    : `🎟️ ${ev.title}\n📅 ${when}\n📍 ${[ev.venue, ev.city].filter(Boolean).join(', ')}\nGet tickets on TicketJunkies:`;
}
function shareTargets(ev, going = false) {
  const url = shareUrl(ev), text = shareText(ev, going), e = encodeURIComponent;
  const isApple = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
  return [
    { id: 'whatsapp', label: 'WhatsApp', color: '#25D366', href: `https://wa.me/?text=${e(text + ' ' + url)}` },
    { id: 'facebook', label: 'Facebook', color: '#1877F2', href: `https://www.facebook.com/sharer/sharer.php?u=${e(url)}` },
    { id: 'x', label: 'X', color: '#000000', href: `https://twitter.com/intent/tweet?text=${e(text.replace(/\n/g, ' '))}&url=${e(url)}` },
    { id: 'telegram', label: 'Telegram', color: '#229ED9', href: `https://t.me/share/url?url=${e(url)}&text=${e(text)}` },
    { id: 'sms', label: 'Text message', color: '#34C759', href: `sms:${isApple ? '&' : '?'}body=${e(text + ' ' + url)}`, self: true },
    { id: 'email', label: 'Email', color: '#EB742A', href: `mailto:?subject=${e((going ? "I'm going to " : '') + ev.title)}&body=${e(text + '\n' + url)}`, self: true },
    { id: 'instagram', label: 'Instagram', color: '#E1306C', action: 'instagram' },
    { id: 'link', label: 'Copy link', color: '#376EB8', action: 'copy' },
    { id: 'qr', label: 'QR code', color: '#1B1F2A', action: 'qr' },
  ];
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}
async function runShareAction(action, ev, going) {
  const url = shareUrl(ev);
  if (action === 'copy') { toast((await copyText(url)) ? 'Link copied — paste it anywhere 📋' : url); return; }
  if (action === 'instagram') { await copyText(url); toast('Link copied! Paste it in your Instagram story (link sticker), bio or DMs 📸'); return; }
  if (action === 'qr') { openShare(ev, going, 'qr'); return; }
  if (action === 'native') {
    try { await navigator.share({ title: ev.title, text: shareText(ev, going), url }); } catch (e) { if (e.name !== 'AbortError') toast('Sharing was cancelled', true); }
  }
}
// Compact row of the most-used buttons (event page, order confirmation)
function quickShareHtml(ev, going = false) {
  const t = shareTargets(ev, going).filter((x) => ['whatsapp', 'facebook', 'x', 'sms', 'link'].includes(x.id));
  return t.map((x) => x.href
    ? `<a class="qs-btn" style="--c:${x.color}" href="${esc(x.href)}" ${x.self ? '' : 'target="_blank" rel="noopener"'} title="Share on ${esc(x.label)}" aria-label="Share on ${esc(x.label)}">${ICONS[x.id]}</a>`
    : `<button class="qs-btn" style="--c:${x.color}" data-qs="${x.action}" title="${esc(x.label)}" aria-label="${esc(x.label)}">${ICONS[x.id]}</button>`).join('')
    + `<button class="qs-btn qs-more" data-qs="sheet" title="More ways to share" aria-label="More ways to share">${ICONS.more}</button>`;
}
function bindQuickShare(root, ev, going = false) {
  root.querySelectorAll('[data-qs]').forEach((b) => (b.onclick = (e) => {
    e.preventDefault();
    if (b.dataset.qs === 'sheet') openShare(ev, going); else runShareAction(b.dataset.qs, ev, going);
  }));
}
// Full share sheet (modal)
function openShare(ev, going = false, view = 'main') {
  document.getElementById('shareModal')?.remove();
  const url = shareUrl(ev);
  const targets = shareTargets(ev, going);
  const wrap = document.createElement('div');
  wrap.id = 'shareModal'; wrap.className = 'modal-backdrop';
  const preview = `<div class="share-preview">${cover(ev)}<div><div class="card-date">${esc(fmtShort(ev.startsAt))}</div><strong>${esc(ev.title)}</strong><div class="muted small">${esc([ev.venue, ev.city].filter(Boolean).join(', '))}</div></div></div>`;
  wrap.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-label="Share event">
      <div class="modal-head"><h3>${view === 'qr' ? 'QR code for this event' : (going ? "Tell your friends you're going" : 'Share this event')}</h3><button class="modal-x" aria-label="Close">×</button></div>
      ${view === 'qr' ? `
        <div class="share-qr"><img loading="lazy" decoding="async" src="${TJ.rest}qr/event.svg?id=${esc(ev.id)}" alt="QR code linking to ${esc(ev.title)}" /></div>
        <p class="muted small" style="text-align:center">Anyone who scans this with a phone camera lands on the event page. Put it on flyers, posters and screens at the venue.</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><a class="btn btn-primary btn-sm" href="${TJ.rest}qr/event.svg?id=${esc(ev.id)}" download="${esc(ev.title.replace(/[^\w]+/g, '-'))}-QR.svg">⬇ Download QR</a><button class="btn btn-ghost btn-sm" id="qrBack">← Back to sharing</button></div>`
      : `
        ${preview}
        <div class="share-grid">
          ${navigator.share ? `<button class="share-opt" data-act="native"><span class="share-ico" style="--c:#6b7280">${SHARE_ICON.replace(/16/g, '20')}</span>Share via…</button>` : ''}
          ${targets.map((x) => x.href
            ? `<a class="share-opt" href="${esc(x.href)}" ${x.self ? '' : 'target="_blank" rel="noopener"'}><span class="share-ico" style="--c:${x.color}">${ICONS[x.id]}</span>${esc(x.label)}</a>`
            : `<button class="share-opt" data-act="${x.action}"><span class="share-ico" style="--c:${x.color}">${ICONS[x.id]}</span>${esc(x.label)}</button>`).join('')}
        </div>
        <div class="share-link"><input readonly value="${esc(url)}" aria-label="Event link" /><button class="btn btn-blue btn-sm" data-act="copy">Copy</button></div>`}
    </div>`;
  tjFloat().appendChild(wrap);
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.onclick = (e) => { if (e.target === wrap) close(); };
  wrap.querySelector('.modal-x').onclick = close;
  wrap.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => runShareAction(b.dataset.act, ev, going)));
  wrap.querySelectorAll('a.share-opt').forEach((a) => a.addEventListener('click', () => setTimeout(close, 300)));
  const back = wrap.querySelector('#qrBack'); if (back) back.onclick = () => openShare(ev, going);
  const inp = wrap.querySelector('.share-link input'); if (inp) inp.onclick = () => inp.select();
}
window.addEventListener('hashchange', () => document.getElementById('shareModal')?.remove());
// Share icons on event cards and dashboard rows (event delegation)
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-share]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  try { const { event } = await api('/api/events/' + encodeURIComponent(b.dataset.share)); openShare(event); }
  catch (err) { toast(err.message, true); }
}, true);

// ---------- nav ----------
// ---------- header links from a WordPress menu (Appearance → Menus / Customize → Menus → "TicketJunkies header menu") ----------
// Each link has "Show to" (who sees it) and "Look" (plain text or a coloured button). Special links:
//   #tj-who    = the logged-in person's name and role      #tj-logout = the Log Out button
// Door-scanner staff only see links set to "Anyone logged in" or "Organizers, admins & door staff".
const NAV_LOOK = { orange: 'btn btn-primary btn-sm', green: 'btn btn-green btn-sm events-link', blue: 'btn btn-blue btn-sm admin-link', white: 'btn btn-sm tickets-link' };
function navShows(show, role) {
  if (role === 'scanner') return show === 'in' || show === 'staff';
  if (show === 'guest') return role === 'guest';
  if (show === 'in') return role !== 'guest';
  if (show === 'user') return role === 'user';
  if (show === 'org' || show === 'staff') return role === 'organizer' || role === 'admin';
  if (show === 'admin') return role === 'admin';
  return true;
}
// Phone menu: "Add to Home Screen" so TicketJunkies opens like an app (hidden once it already is one, and for door scanners)
function a2hsNav() {
  const inApp = /TicketJunkiesApp/.test(navigator.userAgent) || (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  if (inApp || (me && me.role === 'scanner')) return '';
  return '<button type="button" class="link nav-a2hs" data-install="main">📲 Add to Home Screen</button>';
}
function renderMenuNav(items, h) {
  const role = me ? me.role : 'guest';
  const fixUrl = (u) => (role === 'admin' && u === '#/reports' ? '#/admin/reports' : u);
  const one = (it, sub) => {
    if (it.u === '#tj-who') return me ? `<span class="who">${esc(me.name)}<span class="role-pill ${me.role}">${ROLE_LABEL[me.role]}</span></span>` : '';
    if (it.u === '#tj-logout') return me ? `<button class="link" id="logoutBtn">${esc(it.t || 'Log Out')}</button>` : '';
    const u = fixUrl(it.u || '#/');
    const active = u.startsWith('#/') && u !== '#/' && h.startsWith(u.split('?')[0]);
    const look = sub ? '' : NAV_LOOK[it.look] || '';
    const cls = [look, active ? 'active' : ''].filter(Boolean).join(' ');
    const white = !sub && (it.look === 'orange' || it.look === 'blue');
    return `<a href="${esc(u)}"${cls ? ` class="${cls}"` : ''}${white ? ' style="color:#fff"' : ''}${it.blank ? ' target="_blank" rel="noopener"' : ''}>${esc(it.t)}</a>`;
  };
  $nav.innerHTML = items.filter((it) => navShows(it.show, role)).map((it) => {
    const kids = (it.kids || []).filter((k) => navShows(k.show, role));
    if (!kids.length) return one(it);
    return `<div class="nav-dd">${one(it)}<button type="button" class="nav-dd-btn" aria-label="More links" aria-expanded="false">▾</button><div class="nav-dd-menu">${kids.map((k) => one(k, true)).join('')}</div></div>`;
  }).join('') + a2hsNav();
  $nav.querySelectorAll('.nav-dd-btn').forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const dd = b.closest('.nav-dd'); const open = !dd.classList.contains('open'); $nav.querySelectorAll('.nav-dd.open').forEach((x) => x.classList.remove('open')); dd.classList.toggle('open', open); b.setAttribute('aria-expanded', open ? 'true' : 'false'); };
  });
  fitNav();
  const lo = document.getElementById('logoutBtn');
  if (lo) lo.onclick = async () => { const wasScanner = me && me.role === 'scanner'; try { await api('/api/auth/logout', { method: 'POST' }); } catch {} me = null; clearAppData(); toast('Logged out'); renderNav(); go(wasScanner ? '#/login' : '#/'); };
}
document.addEventListener('click', (e) => { if (!e.target.closest('.nav-dd')) document.querySelectorAll('.nav-dd.open').forEach((x) => x.classList.remove('open')); });
function renderNav() {
  // Door scanner accounts: no cart or shopping links anywhere on the page
  document.documentElement.classList.toggle('tj-is-scanner', !!(me && me.role === 'scanner'));
  renderAppTabs();
  if (!document.getElementById('nav')) return;
  const h = tjCurrentRoute();
  const link = (href, label) => `<a href="${href}" class="${h.startsWith(href) && href !== '#/' ? 'active' : ''}">${label}</a>`;
  // WordPress: the header links come from the menu "TicketJunkies header" (Appearance → Menus / Customize → Menus)
  if (typeof TJ !== 'undefined' && Array.isArray(TJ.navMenu) && TJ.navMenu.length) { renderMenuNav(TJ.navMenu, h); return; }
  let html = `<a href="#/" class="btn btn-green btn-sm events-link home-link">HOME</a>`;
  if (me && me.role === 'scanner') {
    // Door scanner: the scanner and Log Out only
    $nav.innerHTML = link('#/scan', '📷 Ticket Scanner') + `<span class="who">${esc(me.name)}<span class="role-pill scanner">${ROLE_LABEL.scanner}</span></span><button class="link" id="logoutBtn">Log Out</button>`;
    fitNav();
    document.getElementById('logoutBtn').onclick = async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} me = null; clearAppData(); toast('Logged out'); renderNav(); go('#/login'); };
    return;
  }
  if (!me) {
    html += link('#/register?role=organizer', 'Sell Tickets') + link('#/login', 'Log In') + `<a href="#/register" class="btn btn-primary btn-sm" style="color:#fff">Sign Up</a>`;
  } else {
    if (me.role === 'admin') html += `<a href="#/admin" class="btn btn-blue btn-sm admin-link" style="color:#fff">⚙ Admin Panel</a>`;
    if (me.role === 'organizer' || me.role === 'admin') html += `<a href="#/dashboard" class="btn btn-green btn-sm events-link${h.startsWith('#/dashboard') ? ' active' : ''}">My Events</a>` + link('#/scan', '📷 Ticket Scanner') + link('#/pos', '🧾 POS') + `<a href="#/create" class="btn btn-primary btn-sm" style="color:#fff">+ Create Event</a>`;
    if (me.role === 'organizer' || me.role === 'admin') { const rh = me.role === 'admin' ? '#/admin/reports' : '#/reports'; html += `<a href="${rh}" class="${h.startsWith(rh) ? 'active' : ''}">📈 Reports</a>`; }
    // My Events sits in a TicketJunkies-green box; My Tickets / My Dashboard sits in a white box
    html += `<a href="#/tickets" class="btn btn-sm tickets-link${h.startsWith('#/tickets') ? ' active' : ''}">${me.role === 'user' ? '🎟️ My Dashboard' : '🎟️ My Tickets'}</a>`;
    html += `<span class="who">${esc(me.name)}<span class="role-pill ${me.role}">${ROLE_LABEL[me.role]}</span></span>`;
    html += `<button class="link" id="logoutBtn">Log Out</button>`;
  }
  html += a2hsNav();
  $nav.innerHTML = html;
  fitNav();
  const lo = document.getElementById('logoutBtn');
  // Everyone (admin, organizer, attendee) goes to the home page after logging out
  if (lo) lo.onclick = async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} me = null; clearAppData(); toast('Logged out'); renderNav(); go('#/'); };
}
document.addEventListener('click', (e) => { if (e.target.closest('#menuBtn')) $nav.classList.toggle('open'); });
// Desktop keeps the menu across the top: when the links don't fit on one line (e.g. an organizer on a laptop),
// they first tighten up, then wrap onto a second row. Only phones and tablets (1000px and narrower) use the ☰ menu.
function fitNav() {
  const bar = $nav.closest('.topbar'), inner = $nav.closest('.topbar-inner');
  if (!bar || !inner) return;
  bar.classList.remove('compact', 'nav-tight', 'nav-tighter', 'nav-2row');
  if (window.innerWidth <= 1000) return;
  $nav.classList.remove('open');
  const over = () => inner.scrollWidth > inner.clientWidth + 1;
  if (over()) bar.classList.add('nav-tight');
  if (over()) bar.classList.add('nav-tighter');
  if (over()) { bar.classList.remove('nav-tighter'); bar.classList.add('nav-2row'); }
}
let fitNavT = null;
window.addEventListener('resize', () => { clearTimeout(fitNavT); fitNavT = setTimeout(fitNav, 120); });
window.addEventListener('load', fitNav);

// ---------- router ----------
// ---------- pretty event addresses: /event/<slug>/ ----------
// The address bar shows https://site/event/dj-payne-birthday-celebration/ instead of …#/event/evt_123.
const TJ_PRETTY = Object.assign({}, window.TJ_PRETTY || {});
const tjSlash = (p) => String(p || '/').replace(/\/?$/, '/');
function tjEventBase() {
  try { if (typeof TJ !== 'undefined' && TJ.pages && TJ.pages.event) return tjSlash(new URL(TJ.pages.event, location.href).pathname); } catch {}
  return '/event/';
}
/** Route for a pretty address with no "#": known from the server / earlier pages, or the slug itself (the API accepts it). */
function prettyHash() {
  const p = tjSlash(location.pathname);
  if (TJ_PRETTY[p]) return TJ_PRETTY[p];
  const base = tjEventBase();
  if (p.startsWith(base)) { const slug = p.slice(base.length).replace(/\/$/, ''); if (/^[a-z0-9][a-z0-9-]*$/.test(slug)) return '#/event/' + slug; }
  return '';
}
/** On an event page: show its pretty address in the address bar (so copying or sharing it gives /event/<slug>/). */
function tjPrettyEvent(ev) {
  if (!ev || !ev.url || !history.replaceState) return;
  let u; try { u = new URL(ev.url, location.href); } catch { return; }
  if (u.origin !== location.origin || u.hash) return;
  const path = tjSlash(u.pathname);
  TJ_PRETTY[path] = '#/event/' + ev.id;
  if (tjSlash(location.pathname) === path && !location.hash) return;
  history.replaceState(history.state, '', path);
}
let tjRoutedHref = '';
// Back/forward between pretty addresses (no "#" change, so no hashchange event)
window.addEventListener('popstate', () => setTimeout(() => { if (location.href !== tjRoutedHref && !location.hash && prettyHash()) route(); }, 0));

function parseHash() {
  const raw = tjCurrentRoute().slice(1);
  const [p, qs] = raw.split('?');
  return { parts: p.split('/').filter(Boolean), params: new URLSearchParams(qs || '') };
}
function needLogin(role) {
  if (!me) { go('#/login?next=' + encodeURIComponent(tjCurrentRoute())); return true; }
  const allowed = role === 'organizer' ? ['organizer', 'admin'] : role === 'scan' ? ['organizer', 'admin', 'scanner'] : [role];
  if (role && !allowed.includes(me.role)) {
    const msg = role === 'admin' ? ['Administrator access required', 'Only the site administrator can open the Admin Panel.'] : ['Organizer account required', 'Only organizer accounts can create and manage events.'];
    $app.innerHTML = `<div class="empty"><div class="big">🔒</div><h2>${msg[0]}</h2><p class="muted">${msg[1]}</p><a class="btn btn-primary" href="#/">Browse events</a></div>`;
    return true;
  }
  return false;
}
// ---------- preloader (small icon in the middle of the screen while a page opens) ----------
const preAsset = (f) => TJ.assets + 'img/' + f;
function preIconUrl(p) { return p.icon === 'custom' && p.customUrl ? p.customUrl : (p.icon === 'logo' || p.icon === 'custom') ? preAsset('favicon.png') : preAsset('preloader/' + p.icon + '.svg'); }
function preApply(el, p, extra = '') {
  el.className = `tj-pre pre-${p.animation} pre-speed-${p.speed} pre-bg-${p.background}${extra}`;
  el.style.setProperty('--pre-size', (Number(p.size) || 56) + 'px');
  let img = el.querySelector('img');
  if (!img) { img = document.createElement('img'); img.alt = ''; el.appendChild(img); }
  const src = preIconUrl(p);
  if (img.getAttribute('src') !== src) img.src = src;
}
let preTimer = 0, preShownAt = 0;
function showPreloader(p = META.preloader, ms = 8000) {
  if (!p || !p.enabled) return;
  let el = document.getElementById('tjPre');
  if (!el) {
    const host = document.createElement('div'); host.className = 'tj-root tj-pre-host';
    el = document.createElement('div'); el.id = 'tjPre'; el.setAttribute('role', 'status'); el.setAttribute('aria-label', 'Loading');
    host.appendChild(el); document.body.appendChild(host);
  }
  preApply(el, p); preShownAt = Date.now();
  clearTimeout(preTimer); preTimer = setTimeout(() => hidePreloader(0), ms);
}
function hidePreloader(minMs = 350) {
  const el = document.getElementById('tjPre');
  if (!el) return;
  clearTimeout(preTimer);
  const wait = preShownAt ? Math.max(0, minMs - (Date.now() - preShownAt)) : 0;
  preTimer = setTimeout(() => { el.classList.add('done'); preShownAt = 0; }, wait);
}
let lastRoutePath = null;
async function route() {
  if (!TJ_SCREEN) return;
  $app = TJ_SCREEN.el;
  if (!tjScreenAllows(tjCurrentRoute())) { if (TJ_EDITING) { tjEditorStay(tjCurrentRoute()); return; } location.href = tjRouteUrl(tjCurrentRoute()); return; }
  tjRoutedHref = location.href;
  // stand-alone site: leaving a pretty event address for another screen → back to "/#/…"
  if (typeof tjRouteUrl !== 'function' && location.hash && location.pathname !== '/' && history.replaceState) history.replaceState(history.state, '', '/' + location.search + location.hash);
  const rp = parseHash().parts.join('/');
  if (lastRoutePath !== null && rp !== lastRoutePath) showPreloader();
  lastRoutePath = rp;
  tjKeepFooterDown(true);
  try { await routePage(); } finally { hidePreloader(); tjKeepFooterDown(); }
}
// Keeps the footer at the bottom of the screen at all times. While a page is loading, the content area
// fills the whole screen so the footer stays out of sight (it never pops up in the middle); once loaded,
// short pages still stretch so the footer sits on the bottom edge instead of floating mid-screen.
function tjKeepFooterDown(loading) {
  const all = document.querySelectorAll('#app, .tj-root.tj-widget');
  const el = all[all.length - 1];
  if (!el || !el.isConnected) return;
  const busy = loading === true || !!el.querySelector('.loading');
  const old = el.style.minHeight;
  el.style.minHeight = '';
  const r = el.getBoundingClientRect();
  const top = r.top + window.scrollY;
  // Everything after this area (footer etc.), measured from the real end of the page content
  const b = document.body;
  const below = b.getBoundingClientRect().bottom + (parseFloat(getComputedStyle(b).marginBottom) || 0) - r.bottom;
  const room = window.innerHeight - top - (busy ? 0 : below);
  const need = busy ? Math.ceil(room) : Math.floor(room);
  el.style.minHeight = need > r.height ? need + 'px' : '';
  if (busy && el.style.minHeight === '' && old) el.style.minHeight = old;
}
{
  let tjFootQueued = false;
  const queue = () => { if (tjFootQueued) return; tjFootQueued = true; requestAnimationFrame(() => { tjFootQueued = false; tjKeepFooterDown(); }); };
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', queue);
  window.addEventListener('load', queue);
}
async function routePage() {
  $nav.classList.remove('open');
  renderNav();
  if (TJ_SCREEN.routed) TJ_SCREEN.el.scrollIntoView({ block: 'start' }); TJ_SCREEN.routed = true;
  const { parts, params } = parseHash();
  const [a, b, c] = parts;
  setAppManifest(a === 'scan');
  if (a === 'scan' || a === 'app') hideAppBanner();
  try {
    // Door scanner accounts can only use the ticket scanner
    if (me && me.role === 'scanner' && !['scan', 'scanner-invite', 'reset'].includes(a)) return go('#/scan');
    if (a === 'scanner-invite') return await pageScannerInvite(params);
    if (a === 'scanners') return needLogin('organizer') || (await pageScanners(params));
    if (a === 'badges') return needLogin('organizer') || (await pageBadges());
    if (a === 'pos') return needLogin('organizer') || (await pagePos(params));
    if (a === 'print') return await pagePrint(params);
    if (!a) return await pageHome(params);
    if (a === 'event' && b) return await pageEvent(b);
    if (a === 'rsvp' && b) return await pageRsvp(b, c);
    if (a === 'rsvps' && b) return needLogin('organizer') || (await pageRsvps(b));
    if (a === 'venue' && b) return await pageVenue(b);
    if (a === 'city' && b) return await pageCity(b);
    if (a === 'checkout' && b) return await pageCheckout(b);
    if (a === 'cart' && b === 'checkout') return await pageCartCheckout();
    if (a === 'cart') return await pageCart();
    if (a === 'login') return pageLogin(params);
    if (a === 'register') return pageRegister(params);
    if (a === 'forgot') return pageForgot(params);
    if (a === 'reset') return pageReset(params);
    if (a === 'tickets') return needLogin() || (await pageTickets());
    if (a === 'order' && b) return needLogin() || (await pageOrder(b));
    if (a === 't' && b && c) return await pagePublicTickets(b, c);
    if (a === 'dashboard') return needLogin('organizer') || (await pageDashboard());
    if (a === 'reports') return needLogin('organizer') || (await pageReports(null, params));
    if (a === 'create') return needLogin('organizer') || (['event', 'rsvp'].includes(params.get('type')) ? pageEventForm(null, params.get('type')) : pageCreatePick(params));
    if (a === 'edit' && b) return needLogin('organizer') || (await pageEventForm(b));
    if (a === 'attendees' && b) return needLogin('organizer') || (await pageAttendees(b));
    if (a === 'scan') return needLogin('scan') || (await pageScan(b));
    if (a === 'campaigns') return needLogin('organizer') || (await pageCampaigns(params));
    if (a === 'coupons') return needLogin('organizer') || (await pageCoupons(params));
    if (a === 'payouts') return needLogin('organizer') || (await pagePayouts());
    if (a === 'contact-organizer' && b) return await pageContactOrganizer(b, params);
    if (a === 'app') return pageApp();
    if (a === 'admin') return needLogin('admin') || (await pageAdmin(b || 'overview', c, params));
    $app.innerHTML = `<div class="empty"><div class="big">🎟️</div><h2>Page not found</h2><a class="btn btn-primary" href="#/">Go home</a></div>`;
  } catch (e) {
    if (e.status === 401) {
      // Tell people when the site logged them out because they were away too long
      const mins = META.security && META.security.idleMinutes;
      let lastActive = 0; try { lastActive = Number(localStorage.getItem('tj_last_active')) || 0; } catch {}
      const idle = mins && lastActive && Date.now() - lastActive > mins * 60000;
      return go('#/login?' + (idle ? 'reason=idle&' : '') + 'next=' + encodeURIComponent(tjCurrentRoute()));
    }
    $app.innerHTML = `<div class="empty"><div class="big">😕</div><h2>${esc(e.message)}</h2><a class="btn btn-primary" href="#/">Go home</a></div>`;
  }
}
window.addEventListener('hashchange', route);

// ---------- search form (keyword, category, organizer, venue, date, year, time of day) ----------
const SEARCH_KEYS = ['q', 'category', 'organizer', 'venue', 'date', 'year', 'time'];
const SEARCH_TIMES = [['morning', 'Morning (5 AM – 12 PM)'], ['afternoon', 'Afternoon (12 – 5 PM)'], ['evening', 'Evening (5 – 9 PM)'], ['night', 'Late night (9 PM – 5 AM)']];
function searchValues(src) { const v = {}; for (const k of SEARCH_KEYS) v[k] = (src && (src.get ? src.get(k) : src[k])) || ''; return v; }
function searchParams(v, over = {}) { const p = new URLSearchParams(); for (const k of SEARCH_KEYS) { const x = k in over ? over[k] : v[k]; if (x) p.set(k, x); } return p; }
const searchActive = (v) => SEARCH_KEYS.some((k) => v[k]);
let searchOptionsP = null;
const searchOptions = () => (searchOptionsP ||= api('/api/search-options').catch(() => ({ organizers: [], venues: [], years: [] })));
function searchFormHtml(v, o = {}) {
  const opt = (val, label, cur) => `<option value="${esc(val)}" ${val === cur ? 'selected' : ''}>${esc(label)}</option>`;
  const keep = (list, cur) => (cur && !list.includes(cur) ? [cur, ...list] : list);
  const sel = (name, label, all, list, cur) => `<label class="sf"><span>${label}</span><select name="${name}">${opt('', all, cur)}${list.map((x) => Array.isArray(x) ? opt(x[0], x[1], cur) : opt(x, x, cur)).join('')}</select></label>`;
  // Elementor "TJ Event Search": which filters show, their labels and the layout (all optional)
  const L = (k, d) => esc(o[k] || d);
  const filters = [
    o.showCategory === false ? '' : sel('category', L('categoryLabel', 'Category'), 'All categories', META.categories, v.category),
    o.showOrganizer === false ? '' : sel('organizer', L('organizerLabel', 'Organizer'), 'All organizers', keep([], v.organizer), v.organizer),
    o.showVenue === false ? '' : sel('venue', L('venueLabel', 'Venue'), 'All venues', keep([], v.venue), v.venue),
    o.showDate === false ? '' : `<label class="sf sf-date"><span>${L('dateLabel', 'Date')}</span><input type="date" name="date" value="${esc(v.date)}" min="${esc(todayLocalIso())}" aria-label="Event date" /></label>`,
  ].filter(Boolean);
  return `<form class="search search-adv${o.layout === 'inline' ? ' sf-inline' : ''}" role="search">
    <div class="sf-main">
      <input name="q" aria-label="Search" placeholder="${esc(o.placeholder || 'Search events, venues, organizers…')}" value="${esc(v.q)}" />
      <button class="btn btn-primary">${esc(o.button || 'Search')}</button>
    </div>
    ${filters.length ? `<div class="sf-grid${filters.length < 4 ? ' sf-n' + filters.length : ''}">
      ${filters.join('\n      ')}
    </div>` : ''}
    <div class="sf-foot ${searchActive(v) ? '' : 'hidden'}"><a href="#" class="sf-clear">${esc(o.clearText || '✕ Clear search')}</a></div>
  </form>`;
}
// Fills the organizer / venue / year lists and wires the form. onGo(URLSearchParams) runs on submit.
function wireSearchForm(form, v, onGo) {
  const submit = () => {
    const f = new FormData(form); const nv = {};
    for (const k of SEARCH_KEYS) nv[k] = String(f.get(k) || '').trim();
    onGo(searchParams(nv));
  };
  form.onsubmit = (e) => { e.preventDefault(); submit(); };
  // dropdowns search straight away; the keyword box waits for Enter / Search
  form.querySelectorAll('select, input[type=date]').forEach((x) => x.addEventListener('change', submit));
  // the date box also searches once a full date has been typed
  const dt = form.querySelector('input[type=date]');
  if (dt) { let last = dt.value; dt.addEventListener('input', () => { if (dt.value !== last && (dt.value === '' || /^\d{4}-\d{2}-\d{2}$/.test(dt.value))) { last = dt.value; submit(); } }); dt.addEventListener('change', () => { last = dt.value; }); }
  const clr = form.querySelector('.sf-clear');
  if (clr) clr.onclick = (e) => { e.preventDefault(); onGo(new URLSearchParams()); };
  searchOptions().then((opts) => {
    const fill = (name, list) => {
      const s = form.querySelector(`select[name="${name}"]`); if (!s) return;
      const cur = v[name];
      const all = cur && !list.some((x) => norm(x) === norm(cur)) ? [cur, ...list] : list;
      s.innerHTML = s.options[0].outerHTML + all.map((x) => `<option value="${esc(x)}" ${norm(x) === norm(cur) ? 'selected' : ''}>${esc(x)}</option>`).join('');
    };
    fill('organizer', opts.organizers || []); fill('venue', opts.venues || []); fill('year', opts.years || []);
  });
}
function norm(x) { return String(x || '').trim().toLowerCase().replace(/\s+/g, ' '); }
function todayLocalIso() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

// ---------- visitor's area: weather, map, events and calendar follow where the visitor is ----------
// Detected automatically from the visitor's internet connection (no pop-up), or exactly from the device's GPS when
// location is already allowed or the visitor taps "Use my exact location". Saved on this device only.
const TJArea = (() => {
  const KEY = 'tj_area2';
  const SCOPES = ['city', 'region', 'country', 'all'];
  const RADIUS = { city: 40, region: 160 }; // km
  const n = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {} };
  const fresh = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Date.now() - (p.at || 0) < (p.source === 'ip' ? 12 : 7 * 24) * 3600e3;
  const getJson = (url, ms) => {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), ms) : 0;
    return fetch(url, { credentials: 'omit', signal: ctl ? ctl.signal : undefined }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('lookup failed')))).finally(() => clearTimeout(t));
  };
  async function byIp() {
    try { const d = await getJson('https://ipwho.is/?fields=success,city,region,country,latitude,longitude,timezone', 4000); if (d && d.success !== false && Number.isFinite(d.latitude)) return { city: d.city || '', region: d.region || '', country: d.country || '', lat: d.latitude, lng: d.longitude, tz: (d.timezone && d.timezone.id) || '', source: 'ip' }; } catch {}
    try { const d = await getJson('https://ipapi.co/json/', 4000); if (d && Number.isFinite(d.latitude)) return { city: d.city || '', region: d.region || '', country: d.country_name || '', lat: d.latitude, lng: d.longitude, tz: d.timezone || '', source: 'ip' }; } catch {}
    return null;
  }
  // Many Caribbean internet providers route through Miami, so an internet-based guess can land in the wrong country.
  // The device's own time zone is a reliable second opinion: when they disagree, the time zone wins.
  const TZ_COUNTRY = {
    'America/Nassau': 'Bahamas', 'America/Jamaica': 'Jamaica', 'America/Port_of_Spain': 'Trinidad and Tobago', 'America/Barbados': 'Barbados',
    'America/Puerto_Rico': 'Puerto Rico', 'America/Santo_Domingo': 'Dominican Republic', 'America/Port-au-Prince': 'Haiti', 'America/Havana': 'Cuba',
    'America/Cayman': 'Cayman Islands', 'America/Grand_Turk': 'Turks and Caicos Islands', 'Atlantic/Bermuda': 'Bermuda', 'America/Belize': 'Belize',
    'America/Antigua': 'Antigua and Barbuda', 'America/St_Lucia': 'Saint Lucia', 'America/Grenada': 'Grenada', 'America/St_Vincent': 'Saint Vincent and the Grenadines',
    'America/Dominica': 'Dominica', 'America/St_Kitts': 'Saint Kitts and Nevis', 'America/Curacao': 'Curacao', 'America/Aruba': 'Aruba', 'America/Guyana': 'Guyana',
    'America/Tortola': 'British Virgin Islands', 'America/St_Thomas': 'U.S. Virgin Islands', 'America/Anguilla': 'Anguilla', 'America/Montserrat': 'Montserrat',
    'America/Toronto': 'Canada', 'America/Vancouver': 'Canada', 'Europe/London': 'United Kingdom', 'America/Mexico_City': 'Mexico', 'America/Panama': 'Panama', 'America/Costa_Rica': 'Costa Rica',
  };
  async function search(q) {
    try {
      const list = await getJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=1&accept-language=en&q=${encodeURIComponent(q)}`, 6000);
      const h = list && list[0]; if (!h) return null;
      const a = h.address || {};
      return { city: a.city || a.town || a.village || a.municipality || h.name || '', region: a.island || a.state || a.region || a.county || '', country: a.country || '', lat: Number(h.lat), lng: Number(h.lon) };
    } catch { return null; }
  }
  async function byNetwork() {
    const ip = await byIp();
    let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch {}
    if (!tz || !tz.includes('/') || /^Etc\//.test(tz) || (ip && (!ip.tz || ip.tz === tz))) return ip;
    const country = TZ_COUNTRY[tz];
    if (ip && country && n(ip.country) === n(country)) return ip; // same country, just a nearby zone
    if (ip && !country) return ip; // unknown zone: keep the internet-based guess
    const city = tz.split('/').pop().replace(/_/g, ' ');
    const hit = await search(country ? city + ', ' + country : city);
    if (hit && Number.isFinite(hit.lat)) return { ...hit, country: hit.country || country || '', source: 'tz' };
    // Lookup failed: use the site's home town when the visitor is in the site's country, otherwise just the country
    const home = typeof META !== 'undefined' && META.weatherPlace && META.maps && META.maps.country ? META : null;
    if (home && n(home.maps.country) === n(country) && Number.isFinite(home.weatherPlace.lat)) {
      return { city: String(home.weatherPlace.name || '').split(',')[0].trim(), region: '', country: home.maps.country, lat: home.weatherPlace.lat, lng: home.weatherPlace.lng, source: 'tz' };
    }
    return { city: '', region: '', country, lat: null, lng: null, source: 'tz' }; // not saved: tried again next visit
  }
  async function reverse(lat, lng) {
    try {
      const d = await getJson(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&addressdetails=1&accept-language=en&lat=${lat}&lon=${lng}`, 8000);
      const a = (d && d.address) || {};
      return { city: a.city || a.town || a.village || a.municipality || a.suburb || '', region: a.island || a.state || a.region || a.state_district || a.county || '', country: a.country || '' };
    } catch { return { city: '', region: '', country: '' }; }
  }
  const gpsCoords = () => new Promise((res, rej) => {
    if (!navigator.geolocation) { rej(new Error('Location is not available in this browser.')); return; }
    navigator.geolocation.getCurrentPosition((p) => res(p.coords), (e) => rej(new Error(e && e.code === 1 ? 'Location is blocked. Allow location for this site in your browser settings and try again.' : 'Could not get your location right now. Please try again.')), { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  });
  async function byGps() { const c = await gpsCoords(); return { ...(await reverse(c.latitude, c.longitude)), lat: c.latitude, lng: c.longitude, source: 'gps' }; }
  async function granted() { try { return !!(navigator.permissions && (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted'); } catch { return false; } }
  let placeP = null;
  function place() {
    if (placeP) return placeP;
    const find = (async () => {
      if (fresh(saved.place)) return saved.place;
      let p = null;
      if (await granted()) { try { p = await byGps(); } catch {} }
      if (!p) p = await byNetwork();
      if (p) { p.at = Date.now(); saved.place = p; save(); return p; }
      return saved.place && Number.isFinite(saved.place.lat) ? saved.place : null;
    })().catch(() => null);
    placeP = Promise.race([find, new Promise((r) => setTimeout(() => r(saved.place && Number.isFinite(saved.place.lat) ? saved.place : null), 6000))]);
    return placeP;
  }
  const km = (a, b) => { const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r; const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
  const avail = (s, p) => s === 'all' || (s === 'city' && (p.city || Number.isFinite(p.lat))) || (s === 'region' && p.region && n(p.region) !== n(p.city)) || (s === 'country' && !!p.country);
  function label(s, p) {
    if (!p || s === 'all') return 'Everywhere';
    return (s === 'city' ? p.city || 'Near me' : s === 'region' ? p.region : p.country) || 'Near me';
  }
  // Is this event in the visitor's city / island-state / country?
  function match(e, s, p) {
    if (!p || s === 'all' || !e) return true;
    const txt = ' ' + n([e.city, e.address, e.venue].join(' ')) + ' ';
    const has = (x) => { const k = n(x); return k.length > 1 && txt.includes(' ' + k + ' '); };
    const d = Number.isFinite(e.lat) && Number.isFinite(e.lng) && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? km(p, e) : null;
    if (s === 'city') return (d !== null && d <= RADIUS.city) || has(p.city);
    if (s === 'region') return (d !== null && d <= RADIUS.region) || has(p.region) || has(p.city);
    if (s === 'country') {
      if (has(p.country)) return true;
      const site = n(typeof META !== 'undefined' && META && META.maps && META.maps.country);
      return !!site && site === n(p.country); // events are placed in the site's own country
    }
    return true;
  }
  let allP = null;
  const upcoming = () => (allP ||= api('/api/events').then((r) => r.events || []).catch(() => []));
  // Which area to show: the visitor's choice, otherwise the smallest area (city → island/state → country) that has events
  async function current() {
    const p = await place();
    if (!p) return { place: null, scope: 'all' };
    if (saved.scope && SCOPES.includes(saved.scope) && avail(saved.scope, p)) return { place: p, scope: saved.scope };
    const evs = await upcoming();
    for (const s of ['city', 'region', 'country']) if (avail(s, p) && evs.some((e) => match(e, s, p))) return { place: p, scope: s, auto: true };
    return { place: p, scope: avail('country', p) ? 'country' : 'city', auto: true };
  }
  // A typed search for a venue, organizer or words looks everywhere
  async function filter(events, sv) {
    const a = await current();
    if (sv && (sv.q || sv.venue || sv.organizer)) return { ...a, events, searched: true };
    return { ...a, events: events.filter((e) => match(e, a.scope, a.place)) };
  }
  function barHtml(a) {
    if (!a || !a.place) return '';
    const p = a.place;
    const chips = SCOPES.filter((s) => avail(s, p)).map((s) => `<button type="button" class="area-chip${s === a.scope ? ' on' : ''}" data-area-scope="${s}" aria-pressed="${s === a.scope}">${esc(label(s, p))}</button>`).join('');
    const now = a.searched ? 'Search results from everywhere' : a.scope === 'all' ? 'Showing events everywhere' : `Showing events in <b>${esc(label(a.scope, p))}</b>`;
    return `<div class="area-bar"><div class="area-now"><span class="area-pin" aria-hidden="true">📍</span><span>${now}</span></div>
      <div class="area-chips" role="group" aria-label="Show events in">${chips}<button type="button" class="area-gps" data-area-gps>🎯 ${p.source === 'gps' ? 'Update my location' : 'Use my exact location'}</button></div></div>`;
  }
  // The first area slot on the page shows the bar (home page, or the first map / events widget on WordPress)
  function fillBar(a) {
    const hosts = [...document.querySelectorAll('.area-host')];
    hosts.forEach((h, i) => { h.innerHTML = i === 0 ? barHtml(a) : ''; });
  }
  const emptyHtml = (a) => `<div class="empty" style="grid-column:1/-1"><div class="big">📍</div><h3>No upcoming events in ${esc(label(a.scope, a.place))} yet</h3><p class="muted">New events are added all the time. Check back soon, or look further afield.</p><button type="button" class="btn btn-primary" data-area-scope="all">Show events everywhere</button></div>`;
  async function weatherPlace() {
    const p = await place();
    return p && Number.isFinite(p.lat) ? { name: p.city || p.region || p.country || 'Your area', lat: p.lat, lng: p.lng } : (typeof META !== 'undefined' && META.weatherPlace) || null;
  }
  async function center() {
    const p = await place();
    return p && Number.isFinite(p.lat) ? { lat: p.lat, lng: p.lng } : (META.maps && META.maps.center) || { lat: 25.0582, lng: -77.3431 };
  }
  const listeners = [];
  const notify = () => listeners.slice().forEach((fn) => { try { fn(); } catch (e) { console.warn(e); } });
  function setScope(s) { if (!SCOPES.includes(s)) return; saved.scope = s; save(); notify(); }
  async function useExact() {
    const p = await byGps();
    p.at = Date.now(); saved.place = p; delete saved.scope; save();
    placeP = Promise.resolve(p);
    notify();
    return p;
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('[data-area-scope], [data-area-gps]');
    if (!b) return;
    e.preventDefault();
    if (b.dataset.areaScope) { setScope(b.dataset.areaScope); return; }
    const was = b.textContent; b.disabled = true; b.textContent = '🎯 Finding you…';
    try { const p = await useExact(); toast('📍 Location updated: ' + [p.city, p.region, p.country].filter(Boolean).join(', ')); }
    catch (err) { toast(err.message, true); b.disabled = false; b.textContent = was; }
  });
  return { place, current, filter, match, barHtml, fillBar, emptyHtml, label, weatherPlace, center, setScope, useExact, onChange: (fn) => listeners.push(fn) };
})();
// When the visitor changes their area, redraw the home page (WordPress redraws its widgets instead)
TJArea.onChange(() => { if (typeof tjAreaChanged === 'function') tjAreaChanged(); else if (!parseHash().parts[0]) route(); });

// ---------- slim clock & weather bar (sits above the orange & blue box) ----------
function infoBarHtml(o = {}) {
  if (o.showClock === false && o.showWeather === false) return '';
  return `<div class="info-bar">
    ${o.showClock === false ? '' : `<div class="hero-clock ib-clock" id="homeClock" aria-live="off">
      <span class="hc-time"><span id="hcTime">--:--</span><span class="hc-sec" id="hcSec"></span><span class="hc-ampm" id="hcAmpm"></span></span>
      <span class="hc-date" id="hcDate"></span><span class="hc-zone" id="hcZone"></span></div>`}
    ${o.showWeather === false ? '' : '<div class="wx-mini ib-wx hidden" id="homeWx"></div>'}
  </div>`;
}

// ---------- Calendar of events (day, week and month views) ----------
const CAL_WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CAL_VIEWS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']];
function calendarHtml(o = {}) {
  return `<section class="cal-section">
    <div class="section-head"><h2>${esc(o.title || pageSection('home', 'calendar').title)}</h2><span class="muted small cal-count"></span></div>
    <div class="cal-card">
      <div class="cal-top">
        <div class="cal-views" role="group" aria-label="Calendar view">${CAL_VIEWS.map(([k, l]) => `<button type="button" class="cal-view" data-view="${k}" aria-pressed="false">${l}</button>`).join('')}</div>
        <div class="cal-move">
          <button type="button" class="cal-nav" data-step="-1" aria-label="Previous month">‹</button>
          <h3 class="cal-title">&nbsp;</h3>
          <button type="button" class="cal-nav" data-step="1" aria-label="Next month">›</button>
        </div>
        <button type="button" class="cal-today">Today</button>
      </div>
      <div class="cal-grid"><div class="loading" style="grid-column:1/-1">Loading calendar…</div></div>
      <div class="cal-day"></div>
    </div></section>`;
}
function calMoney(n, kind) { return n === null || n === undefined ? '' : priceText(kind || (n > 0 ? 'paid' : 'free'), n); }
const calHolHtml = (h) => `<div class="cal-pop-hol">🎉 <strong>${esc(h.name)}</strong>${h.note ? ` <span class="muted small">(${esc(h.note)})</span>` : ''} <span class="muted small">· Public holiday</span></div>`;
// One event with its flyer, time, place, price and Get tickets button (day pop-up and Day view)
function calEventHtml(e, day) {
  const link = '#/event/' + encodeURIComponent(e.id);
  const img = e.imageUrl
    ? `<img src="${esc(e.imageUrl)}" alt="${esc(e.title)} flyer" loading="lazy" decoding="async" />`
    : `<div class="cal-pop-noimg" style="background:linear-gradient(135deg,${(CAT_STYLE[e.category] || ['#376eb8', '#84d65f'])[0]},${(CAT_STYLE[e.category] || ['#376eb8', '#84d65f'])[1]})"><span>${(CAT_STYLE[e.category] || [, , '🎟️'])[2]}</span></div>`;
  const price = e.ended ? '<span class="badge">Ended</span>' : e.soldOut ? '<span class="badge soldout">Sold out</span>' : e.priceFrom === null && e.salesStart ? '<span class="badge soon">On sale soon</span>' : e.salesClosed ? '<span class="badge">Sales ended</span>' : `<strong class="cal-pop-price">${esc(calMoney(e.priceFrom, e.priceKind))}</strong>`;
  return `<article class="cal-pop-ev${e.ended ? ' ended' : ''}">
      <a class="cal-pop-flyer" href="${link}">${img}</a>
      <div class="cal-pop-body">
        <div class="card-date">${esc(e.startDay === day ? e.time : 'Continues')} – ${esc(e.endTime)}${e.sessionLabel ? ' · ' + esc(e.sessionLabel) : ''}</div>
        <h4><a href="${link}">${esc(e.title)}</a></h4>
        <div class="muted small">📍 ${esc(e.city && !norm(e.venue).includes(norm(e.city)) ? e.venue + ', ' + e.city : e.venue)}</div>
        <div class="muted small">🎤 ${esc(e.organizer || '')} · <span class="tag">${esc(e.category)}</span></div>
        ${e.ended ? '' : countdownHtml(e, 'card')}
        ${e.summary ? `<p class="cal-pop-desc">${esc(e.summary)}</p>` : ''}
        <div class="cal-pop-foot">${price}<a class="btn btn-primary btn-sm" href="${link}">${e.ended ? 'View event' : e.soldOut ? 'View event' : 'Get tickets →'}</a></div>
      </div></article>`;
}
function openCalendarDay(day, evs, hols, routeFix) {
  document.getElementById('calModal')?.remove();
  const label = new Date(day + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const wrap = document.createElement('div');
  wrap.id = 'calModal'; wrap.className = 'modal-backdrop tj-root';
  const holHtml = hols.map(calHolHtml).join('');
  const evHtml = evs.map((e) => calEventHtml(e, day)).join('');
  wrap.innerHTML = `<div class="modal cal-pop" role="dialog" aria-modal="true" aria-label="${esc(label)}">
    <div class="modal-head"><h3>📅 ${esc(label)}</h3><button class="modal-x" aria-label="Close">×</button></div>
    ${holHtml}${evHtml || (hols.length ? '<p class="muted small" style="margin:10px 0 0">No events on this day yet.</p>' : '')}
  </div>`;
  tjFloat().appendChild(wrap);
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (ev) => { if (ev.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.onclick = (ev) => { if (ev.target === wrap) close(); };
  wrap.querySelector('.modal-x').onclick = close;
  wrap.querySelectorAll('a[href^="#/"]').forEach((x) => x.addEventListener('click', () => setTimeout(close, 0)));
  if (routeFix) routeFix(wrap);
  wrap.querySelector('.modal-x').focus();
}
function mountCalendar(sec) {
  if (!sec) return;
  const card = sec.querySelector('.cal-card'), grid = sec.querySelector('.cal-grid'), title = sec.querySelector('.cal-title'), dayEl = sec.querySelector('.cal-day'), countEl = sec.querySelector('.cal-count');
  const pad = (n) => String(n).padStart(2, '0');
  // "Today" comes from the visitor's own clock, so the calendar never opens on the wrong day or month
  // (the server's clock can already be on tomorrow, and a cached page can be from yesterday).
  const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const toUTC = (k) => new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10))));
  const keyOf = (d) => d.toISOString().slice(0, 10);
  const addDays = (k, n) => { const d = toUTC(k); d.setUTCDate(d.getUTCDate() + n); return keyOf(d); };
  const addMonths = (k, n) => { const y = Number(k.slice(0, 4)), m = Number(k.slice(5, 7)) - 1 + n, dd = Number(k.slice(8, 10)); const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return keyOf(new Date(Date.UTC(y, m, Math.min(dd, last)))); };
  const weekStart = (k) => addDays(k, -toUTC(k).getUTCDay());
  const fmt = (k, o) => toUTC(k).toLocaleDateString(undefined, { ...o, timeZone: 'UTC' });
  const monthName = (k) => fmt(k, { month: 'long', year: 'numeric' });
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  let view = 'month';
  try { const v = localStorage.getItem('tj_cal_view'); if (CAL_VIEWS.some(([k]) => k === v)) view = v; } catch {}
  let anchor = localToday();
  const cache = {};
  let areaP = null;
  const area = () => (areaP ||= TJArea.current().catch(() => ({ scope: 'all', place: null })));
  const getMonth = (m) => (cache[m] ||= (async () => {
    const d = await api('/api/calendar?month=' + m);
    const a = await area(); // only events in the visitor's area
    d.events = (d.events || []).filter((e) => TJArea.match(e, a.scope, a.place));
    return d;
  })().catch((e) => { delete cache[m]; throw e; }));
  const fix = (root) => { if (typeof tjFixLinks === 'function') tjFixLinks(root); };
  // Weather forecast for each day (same place as the weather bar; about 16 days ahead)
  let wxData = null, wxWhere = '';
  const wxHtml = (k, mode) => {
    const w = wxData && wxData[k]; if (!w) return '';
    const rain = w.rain;
    const wet = rain !== null && rain >= 40 ? ' wet' : '';
    const tip = `${w.label} · high ${w.max}°F, low ${w.min}°F${rain !== null ? ` · ${rain}% chance of rain` : ''}`;
    if (mode === 'd') return `<div class="cal-wx cal-wx-d" title="${esc(tip)}"><span class="cal-wx-i">${w.icon}</span><span class="cal-wx-dt"><b>${esc(w.label)}</b> · High ${w.max}°F · Low ${w.min}°F${rain !== null ? ` · <span class="cal-wx-r${wet}">💧 ${rain}% chance of rain</span>` : ''}</span></div>`;
    return `<span class="cal-wx cal-wx-${mode}" title="${esc(tip)}"><span class="cal-wx-t"><span class="cal-wx-ic">${w.icon}</span> ${w.max}°${mode === 'w' ? `<small>/${w.min}°</small>` : ''}</span>${rain !== null ? `<span class="cal-wx-r${wet}"><span class="cal-wx-drop">💧</span>${rain}%</span>` : ''}</span>`;
  };
  const wxTip = (k) => { const w = wxData && wxData[k]; return w ? `. Weather: ${w.label}, high ${w.max}°${w.rain !== null ? `, ${w.rain}% chance of rain` : ''}` : ''; };
  let token = 0;
  const render = async () => {
    const my = ++token;
    card.dataset.view = view;
    sec.querySelectorAll('.cal-view').forEach((b) => { const on = b.dataset.view === view; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    sec.querySelectorAll('.cal-nav').forEach((b) => b.setAttribute('aria-label', (Number(b.dataset.step) < 0 ? 'Previous ' : 'Next ') + view));
    const today = localToday();
    const start = view === 'week' ? weekStart(anchor) : view === 'day' ? anchor : anchor.slice(0, 8) + '01';
    const end = view === 'week' ? addDays(start, 6) : view === 'day' ? anchor : addDays(addMonths(start, 1), -1);
    const months = [...new Set([start.slice(0, 7), end.slice(0, 7)])];
    grid.style.opacity = '.5';
    let list;
    try { list = await Promise.all(months.map(getMonth)); }
    catch (e) { if (my !== token) return; grid.style.opacity = ''; grid.innerHTML = `<div class="error" style="grid-column:1/-1">${esc(e.message)}</div>`; return; }
    if (my !== token) return;
    grid.style.opacity = '';
    const map = {}, hmap = {};
    for (const d of list) {
      for (const e of d.events) for (const k of e.days) (map[k] ||= []).push(e);
      for (const h of d.holidays || []) (hmap[h.date] ||= []).push(h);
    }
    const holidayCountry = list[0].holidayCountry;
    const inRange = (k) => k >= start && k <= end;
    const ids = new Set(); let hc = 0;
    Object.keys(map).filter(inRange).forEach((k) => map[k].forEach((e) => ids.add(e.id)));
    Object.keys(hmap).filter(inRange).forEach((k) => { hc += hmap[k].length; });
    const c = ids.size;
    const holText = hc ? ` · ${plural(hc, 'public holiday')}` : '';
    const legend = `<div class="cal-legend"><span><i class="lg-ev"></i>Event day — tap to see the flyer & details</span>${hc || holidayCountry ? `<span><i class="lg-hol"></i>Public holiday${holidayCountry ? ' in ' + esc(holidayCountry) : ''}</span>` : ''}<span><i class="lg-today"></i>Today</span>${wxData && Object.keys(wxData).length ? `<span>🌤️ Forecast for ${esc(wxWhere || 'your area')} · 💧 chance of rain</span>` : ''}</div>`;
    if (view === 'month') {
      title.textContent = monthName(start);
      const n = Number(end.slice(8, 10)), first = toUTC(start).getUTCDay();
      const cells = CAL_WD.map((w) => `<div class="cal-wd">${w}</div>`);
      for (let i = 0; i < first; i++) cells.push('<div class="cal-cell blank" aria-hidden="true"></div>');
      for (let d = 1; d <= n; d++) {
        const key = start.slice(0, 8) + pad(d), evs = map[key] || [], hols = hmap[key] || [];
        const cls = ['cal-cell', evs.length ? 'has-ev' : '', hols.length ? 'has-hol' : '', key === today ? 'today' : '', key < today ? 'past' : ''].filter(Boolean).join(' ');
        const inner = `<span class="cal-num">${d}</span>${wxHtml(key, 'm')}${hols.slice(0, 1).map((h) => `<span class="cal-hol" title="${esc(h.name)}">🎉 ${esc(h.name)}</span>`).join('')}${evs.slice(0, hols.length ? 1 : 2).map((e) => `<span class="cal-ev">${esc(e.title)}</span>`).join('')}${evs.length > (hols.length ? 1 : 2) ? `<span class="cal-more">+${evs.length - (hols.length ? 1 : 2)} more</span>` : ''}${evs.length || hols.length ? `<span class="cal-dots">${hols.length ? '<i class="h"></i>' : ''}${evs.slice(0, 3).map(() => '<i></i>').join('')}</span>` : ''}`;
        const aria = [...hols.map((h) => h.name + ' (public holiday)'), ...evs.map((e) => e.title)].join(', ');
        cells.push(evs.length || hols.length ? `<button type="button" class="${cls}" data-day="${key}" aria-label="${esc(d + ' ' + monthName(start) + ': ' + aria + wxTip(key))}">${inner}</button>` : `<div class="${cls}">${inner}</div>`);
      }
      grid.innerHTML = cells.join('');
      countEl.textContent = (c ? plural(c, 'event') : 'No events') + ` in ${monthName(start)}` + holText;
      grid.querySelectorAll('button[data-day]').forEach((b) => { b.onclick = () => openCalendarDay(b.dataset.day, map[b.dataset.day] || [], hmap[b.dataset.day] || [], fix); });
      dayEl.innerHTML = legend;
    } else if (view === 'week') {
      const sameYear = start.slice(0, 4) === end.slice(0, 4);
      title.textContent = `${fmt(start, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })} – ${fmt(end, { month: 'short', day: 'numeric', year: 'numeric' })}`;
      grid.innerHTML = [...Array(7)].map((_, i) => {
        const k = addDays(start, i), evs = map[k] || [], hols = hmap[k] || [];
        const cls = ['cal-wcol', evs.length ? 'has-ev' : '', hols.length ? 'has-hol' : '', k === today ? 'today' : '', k < today ? 'past' : ''].filter(Boolean).join(' ');
        const items = evs.map((e) => `<a class="cal-witem${e.ended ? ' ended' : ''}" href="#/event/${encodeURIComponent(e.id)}"><span class="cal-wtime">${esc(e.startDay === k ? e.time : 'Continues')}</span><span class="cal-wtitle">${esc(e.title)}</span><span class="cal-wvenue">📍 ${esc(e.venue)}</span></a>`).join('');
        return `<div class="${cls}">
          <button type="button" class="cal-whead" data-goday="${k}" aria-label="${esc('Show ' + fmt(k, { weekday: 'long', month: 'long', day: 'numeric' }))}"><span class="cal-wname">${fmt(k, { weekday: 'short' })}</span><span class="cal-num">${Number(k.slice(8, 10))}</span></button>
          <div class="cal-wbody">${wxHtml(k, 'w')}${hols.map((h) => `<span class="cal-hol cal-whol" title="${esc(h.name)}">🎉 ${esc(h.name)}</span>`).join('')}${items || (hols.length ? '' : '<span class="cal-wnone">No events</span>')}</div>
        </div>`;
      }).join('');
      countEl.textContent = (c ? plural(c, 'event') : 'No events') + ` from ${fmt(start, { month: 'short', day: 'numeric' })} to ${fmt(end, { month: 'short', day: 'numeric' })}` + holText;
      dayEl.innerHTML = legend;
    } else {
      title.textContent = fmt(anchor, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      const evs = map[anchor] || [], hols = hmap[anchor] || [];
      grid.innerHTML = wxHtml(anchor, 'd') + hols.map(calHolHtml).join('') + (evs.map((e) => calEventHtml(e, anchor)).join('')
        || `<div class="cal-dnone"><div class="big">📅</div><p>${anchor < today ? 'There were no events on this day.' : 'No events on this day yet.'}</p><button type="button" class="cal-goweek" data-goview="week">See the whole week</button></div>`);
      countEl.textContent = (c ? plural(c, 'event') : 'No events') + (anchor === today ? ' today' : ' on this day') + holText;
      dayEl.innerHTML = '';
    }
    fix(grid);
  };
  sec.querySelectorAll('.cal-view').forEach((b) => { b.onclick = () => { view = b.dataset.view; try { localStorage.setItem('tj_cal_view', view); } catch {} render(); }; });
  sec.querySelectorAll('.cal-nav').forEach((b) => {
    b.onclick = () => { const s = Number(b.dataset.step); anchor = view === 'day' ? addDays(anchor, s) : view === 'week' ? addDays(anchor, 7 * s) : addMonths(anchor, s); render(); };
  });
  sec.querySelector('.cal-today').onclick = () => { anchor = localToday(); render(); };
  grid.addEventListener('click', (e) => {
    const d = e.target.closest('[data-goday]'); if (d) { view = 'day'; anchor = d.dataset.goday; render(); return; }
    const w = e.target.closest('[data-goview]'); if (w) { view = w.dataset.goview; render(); }
  });
  render();
  // Add the forecast when it arrives (the calendar never waits for it)
  (async () => {
    if (typeof TJGeo === 'undefined' || !TJGeo.calendarWeather) return;
    const p = await TJArea.weatherPlace();
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return;
    const d = await TJGeo.calendarWeather(p.lat, p.lng);
    if (!d || !Object.keys(d).length || !sec.isConnected) return;
    wxData = d; wxWhere = String(p.name || '').split(',')[0].trim();
    render();
  })().catch(() => {});
}

// ---------- pages ----------
async function pageHome(params) {
  const sv = searchValues(params);
  const { q, category } = sv;
  const chips = catButtonsHtml({ items: META.categories.map((c) => ({ cat: c })), active: category || '', hrefFor: (c) => '#/?' + searchParams(sv, { category: c }) });
  // Each section can be hidden, renamed and moved in Admin → Settings → Page sections
  const parts = {
    bar: () => infoBarHtml(),
    hero: (s) => `<section class="hero no-side">
      <h1 class="display">${esc(s.title)}</h1>
      <p>${esc(s.text)}</p>
      ${searchFormHtml(sv)}
      <div class="hero-cta">${me?.role === 'organizer' ? '<a class="btn btn-green" href="#/create">+ Create an event</a>' : '<span>Hosting an event?</span><a class="link" href="#/register?role=organizer">Become an organizer →</a>'}</div>
    </section>`,
    chips: () => chips,
    map: (s) => `<section class="map-section">
      <div class="section-head"><h2>${searchActive(sv) ? '🗺️ These events on the map' : esc(s.title)}</h2><span class="muted small" id="mapCount">Tap a pin to see the event</span></div>
      <div class="events-map" id="eventsMap"><div class="loading">Loading map…</div></div>
    </section>`,
    calendar: (s) => calendarHtml({ title: s.title }),
    events: (s) => `<div class="section-head ev-head"><h2>${searchActive(sv) ? 'Search results' : esc(s.title)}</h2><div class="ev-head-r"><span class="muted small" id="count"></span>${evStyleHtml()}</div></div>
    <div class="grid ev-view-${evStyle()}" id="grid"><div class="loading">Loading events…</div></div>`,
    ticketgen: (s) => `<div class="tg-wrap">${ticketGenHtml(s)}</div>`,
    seating: (s) => `<div class="seatp-wrap">${seatPromoHtml(s)}</div>`,
    slider: () => '<div id="homeSlider" class="fs-wrap"></div>',
    past: () => '<div id="homePast" class="pe-wrap"></div>',
    venues: () => '<div id="homeVenues" class="vn-wrap"></div>',
    cities: () => '<div id="homeCities" class="ct-wrap"></div>',
    promo: (s) => (me?.role === 'organizer' ? '' : `
    <section class="promo-band">
      <div><h2 class="display">${esc(s.title)}</h2><p class="muted" style="margin:0">${esc(s.text)}</p></div>
      <a class="btn btn-primary" href="#/register?role=organizer">${esc(s.button)}</a>
    </section>`),
  };
  const secs = pageSections('home');
  let areaDone = false;
  $app.innerHTML = secs.filter((s) => s.on).map((s) => {
    // the "events near you" bar sits just above the first list (map or events)
    const area = !areaDone && (s.k === 'map' || s.k === 'events') ? ((areaDone = true), '<div class="area-host"></div>') : '';
    return area + parts[s.k](s);
  }).join('\n') + (areaDone ? '' : '<div class="area-host"></div>');
  const form = $app.querySelector('form.search-adv');
  if (form) wireSearchForm(form, sv, (p) => go('#/' + (p.toString() ? '?' + p : '')));
  const cal = $app.querySelector('.cal-section'); if (cal) mountCalendar(cal);
  wireEvStyle($app);
  mountHeroBg($app.querySelector('section.hero'));
  mountFlyerSlider(document.getElementById('homeSlider'));
  mountPastEvents(document.getElementById('homePast'), pageSection('home', 'past').title);
  mountVenues(document.getElementById('homeVenues'), pageSection('home', 'venues').title);
  mountCities(document.getElementById('homeCities'), pageSection('home', 'cities').title);
  const p = searchParams(sv);
  if (document.getElementById('homeClock') || document.getElementById('homeWx')) {
    // Weather for where the visitor is (falls back to the site's own town)
    TJArea.weatherPlace().then((wp) => { const el = document.getElementById('homeWx'); if (wp && el) TJGeo.homeWeather(el, wp); });
    startHomeClock();
  }
  const [{ events: all }, area] = await Promise.all([api('/api/events?' + p), TJArea.current()]);
  if (!$app.querySelector('.area-host')) return;
  const { events } = await TJArea.filter(all, sv);
  TJArea.fillBar({ ...area, searched: !!(sv.q || sv.venue || sv.organizer) });
  const where = area.place && area.scope !== 'all' && !(sv.q || sv.venue || sv.organizer) ? ' in ' + TJArea.label(area.scope, area.place) : '';
  const mapEl = document.getElementById('eventsMap');
  if (mapEl) {
    const pinned = events.filter((e) => Number.isFinite(e.lat));
    document.getElementById('mapCount').textContent = pinned.length ? `${pinned.length} event${pinned.length === 1 ? '' : 's'}${where} · tap a pin to see the event` : `No mapped events${where} yet`;
    TJGeo.eventsMap(mapEl, events, { googleKey: META.maps?.googleMapsKey, center: await TJArea.center(), allEvents: all })
      .catch(() => { mapEl.innerHTML = '<div class="empty" style="box-shadow:none">Map could not be loaded right now.</div>'; });
  }
  const grid = document.getElementById('grid');
  if (!grid) return catNavAfterRender();
  document.getElementById('count').textContent = `${events.length} event${events.length === 1 ? '' : 's'}${where}`;
  grid.innerHTML = events.length ? events.map(card).join('')
    : all.length && where ? TJArea.emptyHtml(area)
    : `<div class="empty" style="grid-column:1/-1"><div class="big">🔍</div><h3>No events found</h3><p class="muted">Try another search, or <a href="#/">clear the search</a>.</p></div>`;
  catNavAfterRender();
}

// ---------- page views (single event page) ----------
const viewsText = (n) => { n = Number(n) || 0; return n.toLocaleString() + (n === 1 ? ' view' : ' views'); };
/** Counts this visit once per browser every 12 hours, then shows the new total. */
async function countEventView(ev) {
  if (!ev || ev.status === 'draft' || ev.status === 'private') return;
  const key = 'tj_viewed_' + ev.id;
  let last = 0; try { last = Number(localStorage.getItem(key)) || 0; } catch {}
  if (Date.now() - last < 12 * 3600000) return;
  try { localStorage.setItem(key, String(Date.now())); } catch {}
  try {
    const r = await api('/api/events/' + encodeURIComponent(ev.id) + '/view', { method: 'POST', body: {} });
    const el = document.getElementById('evViews');
    if (el && typeof r.views === 'number') el.textContent = '👁️ ' + viewsText(r.views);
  } catch {}
}
async function pageEvent(id) {
  loading();
  const { event: ev } = await api('/api/events/' + encodeURIComponent(id));
  tjPrettyEvent(ev);
  setTimeout(() => countEventView(ev), 0);
  const qty = Object.fromEntries(ev.tiers.map((t) => [t.id, 0]));
  const ended = new Date(ev.endsAt) < new Date();
  const buyable = ev.status === 'published' && !ended;
  const mapUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([ev.venue, ev.address, ev.city].filter(Boolean).join(', '));

  // Admin → Settings → Page sections: which parts show, their titles and order
  const evSecs = pageSections('event');
  const evOn = (k) => evSecs.find((s) => s.k === k).on;
  const evParts = {
    weather: () => (ev.format === 'virtual' ? '' : '<div class="panel wx-card" id="eventWx"></div>'),
    about: (s, prev) => `<h2${prev && prev.k === 'venue' ? ' style="margin-top:28px"' : ''}>${esc(s.title)}</h2>
        <div class="desc">${esc(ev.description)}</div>`,
    organizers: (s) => orgVenueHtml(ev.format === 'virtual' ? { ...ev, venue: '' } : ev, s, mapUrl),
    venue: (s) => ev.format === 'virtual' ? '' : `<h2 style="margin-top:28px" id="venue">${esc(s.title)}</h2>
        <div class="panel venue-map" id="venueMap"></div>`,
  };
  $app.innerHTML = `
    ${ev.isOwner ? `<div class="notice">${me?.role === 'admin' ? '⚙ Admin view.' : "You're the organizer of this event."} <a href="#/edit/${esc(ev.id)}">Edit event</a> · <a href="#/attendees/${esc(ev.id)}">View attendees</a>${ev.rsvp ? ` · <a href="#/rsvps/${esc(ev.id)}">RSVP replies</a>` : ''}</div>` : ''}
    ${ev.status === 'cancelled' ? '<div class="error">This event has been cancelled.</div>' : ''}
    ${ev.status === 'draft' ? '<div class="notice">Draft — only you can see this page. Publish it from your dashboard to start selling.</div>' : ''}
    ${ev.status === 'private' ? (ev.rsvp ? `<div class="notice">🔒 Private event — it isn't listed on the site. Only people with your <a href="#/rsvps/${esc(ev.id)}">invite link</a> can RSVP.</div>` : `<div class="notice">🔒 Private event — it isn't listed on the site and isn't sold online. Sell it with <a href="#/print?event=${esc(ev.id)}">printed tickets</a>.</div>`) : ''}
    ${cover(ev, 'big')}
    <div class="event-layout">
      <div>
        <div class="card-date">${esc(cardWhen(ev))}${ev.sessionLabel ? ' · ' + esc(ev.sessionLabel) : ''}</div>
        <div class="title-row"><h1 style="font-size:2.3rem">${esc(ev.title)}</h1>${ev.status !== 'draft' ? `<button class="btn btn-primary share-btn" id="shareBtn">${SHARE_ICON} Share</button>` : ''}</div>
        ${ev.status !== 'draft' ? `<div class="quick-share">${quickShareHtml(ev)}</div>` : ''}
        ${(ev.tags || []).length ? `<div class="ev-tags" aria-label="Tags">${ev.tags.map((t) => `<a class="ev-tag" href="#/?q=${encodeURIComponent(t)}" title="Find more events tagged ${esc(t)}">#${esc(t)}</a>`).join('')}</div>` : ''}
        <div class="muted">Presented by <strong>${esc(ev.organizer)}</strong> · <span class="tag">${esc(ev.category)}</span>${ev.status !== 'draft' ? ` · <span class="ev-views" id="evViews" title="How many times this event page has been viewed">👁️ ${viewsText(ev.views)}</span>` : ''}</div>
        ${ev.status !== 'cancelled' ? countdownHtml(ev, true) : ''}
        <div class="event-meta">
          <div class="meta-row"><div class="meta-ico">📅</div><div>${multiDay(ev)
            ? `<strong>${esc(fmtLong(ev.startsAt))}</strong><div class="muted small">Until ${esc(fmtLong(ev.endsAt))}</div><div class="small"><span class="tag">🗓️ Multi-day event · ${Math.max(2, Math.round((new Date(new Date(ev.endsAt).toDateString()) - new Date(new Date(ev.startsAt).toDateString())) / 86400000) + 1)} days</span> One ticket covers every day.</div>`
            : `<strong>${esc(fmtLong(ev.startsAt))}</strong><div class="muted small">Ends ${esc(fmtShort(ev.endsAt))}</div>`}</div></div>
          ${(ev.series || []).length > 1 ? `<div class="meta-row"><div class="meta-ico">🔁</div><div style="flex:1"><strong>${ev.series.length} shows available</strong> <span class="muted small">Pick the day and time you want. Each show has its own tickets.</span>
            <div class="date-chips">${ev.series.map((x) => `<a class="date-chip ${x.id === ev.id ? 'on' : ''} ${x.soldOut || x.status !== 'published' || new Date(x.endsAt) < new Date() ? 'off' : ''}" href="#/event/${esc(x.id)}"><strong>${esc(fmtDay(x.startsAt))}</strong><span>${esc(new Date(x.startsAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))}${x.sessionLabel ? ' · ' + esc(x.sessionLabel) : ''}</span>${x.soldOut ? '<em>Sold out</em>' : x.status === 'cancelled' ? '<em>Cancelled</em>' : x.status === 'draft' ? '<em>Draft</em>' : new Date(x.endsAt) < new Date() ? '<em>Ended</em>' : ''}</a>`).join('')}</div></div></div>` : ''}
          ${ev.format === 'virtual' ? `<div class="meta-row"><div class="meta-ico">🖥️</div><div><strong>Online event</strong><div class="muted small">${ev.onlineUrl ? `<a href="${esc(ev.onlineUrl)}" target="_blank" rel="noopener">Join online →</a>` : 'Join from anywhere. The link to join shows here and in My Tickets once you have a ticket.'}</div></div></div>` : ''}
          ${ev.seating ? `<div class="meta-row"><div class="meta-ico">🪑</div><div><strong>Assigned seating</strong><div class="muted small">${ev.seating.total} seats · pick your own seats when you choose your tickets</div></div></div>` : ''}
          <div class="meta-row${ev.format === 'virtual' ? ' hidden' : ''}"><div class="meta-ico">📍</div><div><strong>${ev.venueId ? `<a href="#/venue/${esc(ev.venueId)}" title="About this venue">${esc(ev.venue)}</a>` : esc(ev.venue)}</strong><div class="muted small">${esc([ev.address, ev.city].filter(Boolean).join(', '))}${evOn('venue') ? ' · <a href="#venue" id="toMap">View map</a>' : ''} · <a href="${mapUrl}" target="_blank" rel="noopener">Directions</a></div>${(ev.extraVenues || []).map((x) => `<div style="margin-top:8px"><strong>${esc(x.name)}</strong><div class="muted small">${esc([x.address, x.city].filter(Boolean).join(', '))}${[x.address, x.city].some(Boolean) || x.name ? ` · <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(Number.isFinite(x.lat) && Number.isFinite(x.lng) ? x.lat + ',' + x.lng : [x.name, x.address, x.city].filter(Boolean).join(', '))}" target="_blank" rel="noopener">Directions</a>` : ''}</div></div>`).join('')}</div></div>
        </div>
        ${evSecs.filter((s) => s.on && evParts[s.k]).map((s, i, a) => evParts[s.k](s, a[i - 1])).join('\n        ')}
      </div>
      <div class="sticky side-col">
        ${!me && ev.status !== 'draft' && ev.status !== 'cancelled' ? registerCardHtml(ev) : ''}
        ${rsvpCardHtml(ev)}
        <aside class="panel${ev.rsvp && !ev.tiers.length ? ' hidden' : ''}" id="buyPanel"></aside>
        ${ev.status !== 'draft' ? `<div class="panel side-share">
          <button class="btn btn-blue btn-block" id="shareBtn2">${SHARE_ICON} Share this event</button>
          <div class="quick-share" style="justify-content:center">${quickShareHtml(ev)}</div>
        </div>` : ''}
        ${ev.status !== 'draft' && ev.status !== 'cancelled' && new Date(ev.endsAt || ev.startsAt) > new Date() ? addCalHtml(ev) : ''}
      </div>
    </div>
    ${evSecs.find((s) => s.k === 'slider').on ? '<div id="evSlider" class="fs-wrap"></div>' : ''}
    ${ev.status !== 'draft' && evOn('similar') ? '<div id="evSimilar" class="sim-wrap"></div>' : ''}
    ${ev.status !== 'draft' ? `<button class="fab-share" id="fabShare" aria-label="Share this event">${SHARE_ICON.replace(/16/g, '22')}</button>` : ''}`;

  ['shareBtn', 'shareBtn2', 'fabShare'].forEach((id) => { const b = document.getElementById(id); if (b) b.onclick = () => openShare(ev); });
  bindQuickShare($app, ev);
  bindAddCal(ev);
  if (document.getElementById('venueMap')) TJGeo.venueMap(document.getElementById('venueMap'), ev);
  if (document.getElementById('eventWx')) TJGeo.eventWeather(document.getElementById('eventWx'), ev);
  mountFlyerSlider(document.getElementById('evSlider'), ev.id);
  mountSimilarEvents(document.getElementById('evSimilar'), ev, pageSection('event', 'similar').title);
  const toMap = document.getElementById('toMap');
  if (toMap) toMap.onclick = (e) => { e.preventDefault(); document.getElementById('venue').scrollIntoView({ behavior: 'smooth' }); };

  const panel = document.getElementById('buyPanel');
  // ---- assigned seating: every ticket gets a seat, picked on the seat map ----
  const SEATS = ev.seating ? seatList(ev.seating) : [];
  const seatById = new Map(SEATS.map((x) => [x.id, x]));
  const seatTaken = new Set((ev.seating && ev.seating.taken) || []);
  // general admission ticket types (Assigned seat off) never get a seat
  const seatRows = () => ev.tiers.filter((t) => t.seated !== false).flatMap((t) => (att[t.id] || []).slice(0, qty[t.id] || 0).map((a) => ({ t, a })));
  const gaPicked = () => (ev.seating ? ev.tiers.filter((t) => t.seated === false).reduce((n, t) => n + (qty[t.id] || 0), 0) : 0);
  const seatFits = (s, t) => !s.tierId || s.tierId === t.id;
  const seatMissing = () => (ev.seating ? seatRows().filter((r) => !r.a.seat).length : 0);
  const seatBest = () => {
    const used = new Set(seatRows().map((r) => r.a.seat).filter(Boolean));
    let none = 0;
    for (const r of seatRows()) {
      if (r.a.seat) continue;
      const s = SEATS.find((x) => !x.blocked && seatFits(x, r.t) && !seatTaken.has(x.id) && !used.has(x.id));
      if (s) { r.a.seat = s.id; r.a.seatLabel = s.label; used.add(s.id); } else none++;
    }
    if (none) toast(`No free seats left for ${none} of your tickets`, true);
  };
  const seatSumHtml = (tt) => {
    if (!ev.seating || !tt.count || !buyable) return '';
    const rows = seatRows(), miss = rows.filter((r) => !r.a.seat).length;
    if (!rows.length) return gaPicked() ? '<div class="seat-sum" id="seatSum"><p class="muted small" style="margin:0">🎟️ General admission tickets have no assigned seat. Use the General admission area shown on the seat map.</p></div>' : '';
    return `<div class="seat-sum" id="seatSum">
        <h3>🪑 Your seats</h3>
        ${gaPicked() ? '<p class="muted small" style="margin:-4px 0 6px">🎟️ General admission tickets have no seat.</p>' : ''}
        <p class="muted small" style="margin-top:-4px">${miss ? `Pick a seat for each ticket. <strong>${rows.length - miss} of ${rows.length}</strong> picked.` : 'Every ticket has a seat. ✓'}</p>
        ${rows.some((r) => r.a.seat) ? `<ul class="seat-picked">${rows.filter((r) => r.a.seat).map((r) => `<li><span class="st mine lk-${esc((seatById.get(r.a.seat) || { sec: {} }).sec.look || 'chair')}"></span>${esc(r.a.seatLabel || (seatById.get(r.a.seat) || {}).label || '')}<span class="muted small"> · ${esc(r.t.name)}</span></li>`).join('')}</ul>` : ''}
        <button type="button" class="btn ${miss ? 'btn-green' : 'btn-ghost'} btn-block" id="seatOpen">${miss ? '🪑 Choose seats on the map' : '🪑 Change seats'}</button>
        ${miss ? '<button type="button" class="seat-auto" id="seatAuto">or pick the best seats for me</button>' : ''}
      </div>`;
  };
  function openSeatPicker() {
    const box = document.createElement('div');
    box.className = 'tj-root seat-host';
    const tname = (id) => (ev.tiers.find((t) => t.id === id) || {}).name || '';
    const secs = ev.seating.sections || [];
    // more than one section: start on the map, tap a section and it pops out
    let view = secs.length > 1 ? '' : (secs[0] || {}).id;
    const stateOf = (rows, mine) => (s) => (mine.has(s.id) ? 'mine' : s.blocked ? 'blocked' : seatTaken.has(s.id) ? 'taken' : rows.some((r) => seatFits(s, r.t)) ? '' : 'na');
    const freeIn = (rows, sec) => SEATS.filter((s) => s.sec.id === sec.id && !s.blocked && !seatTaken.has(s.id) && rows.some((r) => seatFits(s, r.t))).length;
    const draw = () => {
      const old = box.querySelector('.seat-modal-map');
      const keep = old && old.dataset.view === (view || '') ? [old.scrollLeft, old.scrollTop] : null;
      const rows = seatRows();
      const mine = new Set(rows.map((r) => r.a.seat).filter(Boolean));
      const picked = rows.filter((r) => r.a.seat).length;
      const needs = ev.tiers.filter((t) => (qty[t.id] || 0) > 0).map((t) => { const rs = rows.filter((r) => r.t === t); const n = rs.filter((r) => r.a.seat).length; return `<span class="seat-need${n === rs.length ? ' ok' : ''}">${esc(t.name)}: <b>${n} of ${rs.length}</b></span>`; }).join('');
      const state = stateOf(rows, mine);
      const sec = view && secs.find((s) => s.id === view);
      const usable = (s) => SEATS.some((x) => x.sec.id === s.id && rows.some((r) => seatFits(x, r.t)));
      const mineIn = (s) => SEATS.filter((x) => x.sec.id === s.id && mine.has(x.id)).length;
      let body;
      if (sec) {
        body = `<div class="seat-zoom-head">${secs.length > 1 ? '<button type="button" class="btn btn-ghost btn-sm" data-back>← All sections</button>' : ''}<strong>${esc(secFull(sec))}</strong><span class="muted small">${sec.tierId ? esc(tname(sec.tierId)) + ' tickets · ' : ''}${freeIn(rows, sec)} free</span></div>
          <div class="seat-zoom">${seatPlanSvg(ev.seating, { list: SEATS, only: sec.id, numbers: true, state, ratio: Math.max(0.55, Math.min(2.2, (Math.min(innerWidth, 1100) - 60) / Math.max(280, innerHeight - 320))) })}</div>`;
      } else {
        body = `<div class="seat-over">${seatPlanSvg(ev.seating, { list: SEATS, overview: true, state, note: (s) => (usable(s) ? `${freeIn(rows, s)} free` : '') })}</div>
          <div class="seat-sec-btns" aria-label="Sections">${secs.map((s, i) => { const ok = usable(s), n = freeIn(rows, s), m = mineIn(s); return `<button type="button" class="seat-sec-btn" data-pick-sec="${esc(s.id)}" style="--c:${esc(secColor(s, i))}" ${ok && (n || m) ? '' : 'disabled'}><span class="seat-sec-dot"></span><strong>${esc(secFull(s))}</strong><span class="muted small">${ok ? `${n} free${m ? ` · ${m} yours` : ''}` : s.tierId ? esc(tname(s.tierId)) + ' only' : ''}</span></button>`; }).join('')}</div>`;
      }
      box.innerHTML = `<div class="seat-modal"><div class="seat-modal-box" role="dialog" aria-modal="true" aria-label="Choose your seats">
        <div class="seat-modal-head"><div><h2>🪑 Choose your seats</h2><div class="seat-needs">${needs}</div></div><button type="button" class="seat-x" data-close aria-label="Close">×</button></div>
        ${seatLegendHtml(true)}
        <p class="muted small seat-tip">${sec ? 'Tap a free seat to take it for your next ticket. Tap your seat again to free it.' : 'Tap a section on the map to see its seats.'}</p>
        <div class="seat-modal-map" data-view="${esc(view || '')}">${body}</div>
        <div class="seat-modal-foot"><span class="small"><b>${picked} of ${rows.length}</b> seats picked</span><span class="seat-modal-btns"><button type="button" class="btn btn-ghost" id="smBest">Pick the best seats for me</button><button type="button" class="btn btn-primary" data-close>${picked === rows.length ? 'Done ✓' : 'Done'}</button></span></div>
      </div></div>`;
      const map = box.querySelector('.seat-modal-map');
      if (keep) { map.scrollLeft = keep[0]; map.scrollTop = keep[1]; }
    };
    const close = () => { box.remove(); document.removeEventListener('keydown', onKey); document.body.classList.remove('seat-open'); renderPicker(); };
    const onKey = (e) => {
      if (e.key === 'Escape') { if (view && secs.length > 1) { view = ''; draw(); } else close(); return; }
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && (e.target.closest('[data-pick-sec]') || e.target.closest('[data-seat]'))) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    };
    box.addEventListener('click', (e) => {
      if (e.target.classList.contains('seat-modal') || e.target.closest('[data-close]')) return close();
      if (e.target.closest('#smBest')) { seatBest(); return draw(); }
      if (e.target.closest('[data-back]')) { view = ''; return draw(); }
      const ps = e.target.closest('[data-pick-sec]');
      if (ps) { if (ps.disabled) return; view = ps.dataset.pickSec; return draw(); }
      const b = e.target.closest('[data-seat]');
      if (!b) return;
      const cls = b.getAttribute('class') || '';
      if (/\b(taken|blocked)\b/.test(cls)) return toast(/blocked/.test(cls) ? 'This seat is not for sale' : 'Sorry, this seat is taken', true);
      const s = seatById.get(b.dataset.seat); if (!s) return;
      const rows = seatRows();
      const have = rows.find((r) => r.a.seat === s.id);
      if (have) { have.a.seat = ''; have.a.seatLabel = ''; return draw(); }
      const free = rows.find((r) => !r.a.seat && seatFits(s, r.t));
      if (!free) {
        const fits = rows.filter((r) => seatFits(s, r.t));
        toast(fits.length ? 'All your tickets have a seat. Tap one of your seats to free it first.' : `This seat is for ${s.tierId ? `"${tname(s.tierId)}"` : 'other'} tickets`, true);
        return;
      }
      free.a.seat = s.id; free.a.seatLabel = s.label;
      draw();
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(box);
    document.body.classList.add('seat-open');
    draw();
    box.querySelector('[data-close]').focus();
  }
  // donation tickets: amount per ticket chosen by the buyer (starts at the suggested amount or the minimum)
  const amt = {};
  for (const t of ev.tiers) if (tierKindOf(t) === 'donation') amt[t.id] = t.suggested ?? t.price;
  const unitOf = (t) => (tierKindOf(t) === 'donation' ? Number(amt[t.id]) || 0 : tierKindOf(t) === 'free' ? 0 : t.price);
  const amtOk = (t) => tierKindOf(t) !== 'donation' || !qty[t.id] || (Number.isFinite(Number(amt[t.id])) && Number(amt[t.id]) >= t.price);
  // products added to a ticket (T-shirt, hat…): ext[tierId][addonId] = one choice per item ('' when it has no choices)
  const extSum = (t) => (qty[t.id] > 0 ? (t.addons || []).reduce((a, x) => a + x.price * ((ext[t.id] || {})[x.id] || []).length, 0) : 0);
  const extOk = (t) => !(qty[t.id] > 0) || (t.addons || []).every((x) => !(x.choices || []).length || ((ext[t.id] || {})[x.id] || []).every((c) => x.choices.includes(c)));
  const totals = () => {
    let subtotal = 0, fees = 0, count = 0, products = 0;
    for (const t of ev.tiers) { const u = unitOf(t); subtotal += u * qty[t.id]; fees += fee(u) * qty[t.id]; count += qty[t.id]; products += extSum(t); }
    const xok = ev.tiers.every(extOk);
    return { tickets: round2(subtotal), products: round2(products), subtotal: round2(subtotal + products), fees: round2(fees), total: round2(subtotal + products + fees), count, xok, ok: ev.tiers.every(amtOk) && xok };
  };
  // "Only one product" ticket types: the buyer picks one product (or none) and its option
  const extrasOneHtml = (t) => { const pick = t.addons.find((x) => ((ext[t.id] || {})[x.id] || []).length); const list = pick ? ext[t.id][pick.id] : []; const nm = 'xone-' + esc(t.id); return `<div class="tier-extras tx-one">
    <div class="tx-head">🛍️ Choose one to add to your ticket <span class="muted small">(optional)</span></div>
    <label class="tx-opt"><input type="radio" name="${nm}" data-xone="${esc(t.id)}|" ${pick ? '' : 'checked'} /> <span>No thanks</span></label>
    ${t.addons.map((x) => `<label class="tx-opt"><input type="radio" name="${nm}" data-xone="${esc(t.id)}|${esc(x.id)}" ${pick && pick.id === x.id ? 'checked' : ''} /> <span><strong>${esc(x.name)}</strong> <span class="muted small">${x.price ? money(x.price) : 'Free'}</span></span></label>`).join('')}
    ${pick && (pick.choices || []).length ? `<div class="tx-choices"><label><span>${esc(pick.choiceLabel || 'Option')}</span><select data-xc="${esc(t.id)}|${esc(pick.id)}|0" class="${list[0] ? '' : 'tx-need'}" aria-label="${esc(pick.choiceLabel || 'Option')} for ${esc(pick.name)}"><option value="">Choose…</option>${pick.choices.map((o) => `<option value="${esc(o)}" ${o === list[0] ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label></div>` : ''}
  </div>`; };
  const extrasPickerHtml = (t) => t.addonPick === 'one' ? extrasOneHtml(t) : `<div class="tier-extras">
    <div class="tx-head">🛍️ Add to your ticket <span class="muted small">(optional)</span></div>
    ${t.addons.map((x) => { const list = (ext[t.id] || {})[x.id] || []; return `<div class="tx-row">
      <div class="tx-name"><strong>${esc(x.name)}</strong> <span class="muted small">${x.price ? money(x.price) + ' each' : 'Free'}</span></div>
      <label class="tx-qty"><span class="muted small">Qty</span><select data-xq="${esc(t.id)}|${esc(x.id)}" aria-label="How many ${esc(x.name)}">${Array.from({ length: 11 }, (_, i) => `<option ${i === list.length ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
      ${(x.choices || []).length && list.length ? `<div class="tx-choices">${list.map((c, k) => `<label><span>${esc(x.choiceLabel || 'Option')}${list.length > 1 ? ` · #${k + 1}` : ''}</span><select data-xc="${esc(t.id)}|${esc(x.id)}|${k}" class="${c ? '' : 'tx-need'}" aria-label="${esc(x.choiceLabel || 'Option')} for ${esc(x.name)}${list.length > 1 ? ' ' + (k + 1) : ''}"><option value="">Choose…</option>${x.choices.map((o) => `<option value="${esc(o)}" ${o === c ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`).join('')}</div>` : ''}
    </div>`; }).join('')}
  </div>`;

  function renderPicker() {
    const tiers = ev.tiers.map((t) => {
      if (t.visibility === 'private') return `<div class="tier tier-private">
        <div><div class="tier-name">${t.cancelled ? '🚫' : '🔒'} ${esc(t.name)} <span class="badge private">${t.cancelled ? 'Sales cancelled' : 'Private'}</span></div>
          ${t.description ? `<div class="tier-desc">${esc(t.description)}</div>` : ''}
          <div class="muted small">Hidden from the public · ${t.remaining} left</div>
          <a class="btn btn-green btn-sm comp-tab" href="#/attendees/${esc(ev.id)}">🎁 Send complimentary tickets</a></div>
      </div>`;
      if (tierSaleState(t) === 'soon') return `<div class="tier tier-soon">
        <div><div class="tier-name">${esc(t.name)}</div>
          ${t.description ? `<div class="tier-desc">${esc(t.description)}</div>` : ''}
          <div class="small">${tierKindOf(t) === 'donation' ? `<span class="kind-badge donation">💝 Donation</span> ${t.price > 0 ? 'Minimum ' + money(t.price) : 'Pay what you want'}` : tierKindOf(t) === 'free' || t.price === 0 ? '<span class="kind-badge free">🎁 Free</span>' : `<strong>${money(t.price)}</strong> <span class="muted">+ ${money(t.fee)} fee</span>`}</div>
          <div class="muted small">On sale ${esc(fmtLong(t.salesStart))}${t.salesEnd ? ` · until ${esc(fmtLong(t.salesEnd))}` : ''}</div></div>
        <span class="badge soon">Coming soon</span>
        <div class="tier-cd">${clockHtml({ start: t.salesStart, end: ev.endsAt, size: 'tier', kind: 'sale', label: '🕒 On sale in', look: clockStyle('ticket') })}</div>
      </div>`;
      if (tierSaleState(t) === 'closed') return `<div class="tier tier-closed">
        <div><div class="tier-name">${esc(t.name)}</div>
          ${t.description ? `<div class="tier-desc">${esc(t.description)}</div>` : ''}
          <div class="muted small">Sales ended ${esc(fmtLong(t.salesEnd))}</div></div>
        <span class="badge">Sales ended</span>
      </div>`;
      const max = tierCap(t);
      const opts = Array.from({ length: max + 1 }, (_, i) => `<option ${i === qty[t.id] ? 'selected' : ''}>${i}</option>`).join('');
      return `<div class="tier">
        <div><div class="tier-name">${esc(t.name)}</div>
          ${t.description ? `<div class="tier-desc">${esc(t.description)}</div>` : ''}
          <div class="small">${tierKindOf(t) === 'donation'
            ? `<span class="kind-badge donation">💝 Donation</span> <strong>${t.price > 0 ? 'Minimum ' + money(t.price) : 'Pay what you want'}</strong>${t.suggested ? ` <span class="muted">· suggested ${money(t.suggested)}</span>` : ''}`
            : tierKindOf(t) === 'free' || t.price === 0 ? '<span class="kind-badge free">🎁 Free</span>' : `<strong>${money(t.price)}</strong> <span class="muted">+ ${money(t.fee)} fee</span>`}</div>
          ${tierKindOf(t) === 'donation' && qty[t.id] > 0 ? `<label class="don-amt"><span>Your donation per ticket</span><span class="don-in">$<input type="number" inputmode="decimal" min="${t.price}" step="0.01" data-amt="${esc(t.id)}" value="${esc(amt[t.id])}" /></span></label>${amtOk(t) ? '' : `<div class="error small" style="margin:6px 0 0">Minimum is ${money(t.price)}</div>`}` : ''}
          <div class="muted small">${t.remaining > 0 ? (t.remaining <= 20 ? `Only ${t.remaining} left!` : 'Available') : 'Sold out'}${salesWindowText(t) ? ' · ' + esc(salesWindowText(t)) : ''}</div>
          ${t.maxPerPerson ? `<div class="limit-note">👤 Limit ${t.maxPerPerson} per person${t.boughtByYou ? ` · you have ${t.boughtByYou}` : ''}</div>` : ''}
          ${buyable && !(qty[t.id] > 0) && (t.addons || []).length ? `<div class="tx-avail">🛍️ Add-ons available: ${esc(t.addons.map((x) => x.name).join(', '))}</div>` : ''}
          </div>
        ${t.remaining > 0 && buyable ? (max > 0 ? `<select data-tier="${esc(t.id)}">${opts}</select>` : '<span class="badge">Limit reached</span>') : '<span class="badge soldout">Sold out</span>'}
        ${t.salesEnd && t.remaining > 0 && buyable ? `<div class="tier-cd">${clockHtml({ start: t.salesEnd, end: t.salesEnd, size: 'tier', kind: 'saleEnd', label: '⌛ Sales end in', look: clockStyle('ticket') })}</div>` : ''}
        ${buyable && t.remaining > 0 && qty[t.id] > 0 && (t.addons || []).length ? extrasPickerHtml(t) : ''}
      </div>`;
    }).join('');
    const tt = totals();
    att = fitAtt(att, buyable ? qty : {}, ev.tiers);
    let nAtt = 0;
    const attBlocks = ev.tiers.filter((t) => (att[t.id] || []).length).map((t) => att[t.id].map((a, i) => attBlockHtml(`${ev.id}|${t.id}|${i}`, a, ++nAtt, t.name, false)).join('')).join('');
    panel.innerHTML = `
      <h3>Tickets</h3>
      ${!buyable ? `<div class="notice">${ended ? 'This event has ended.' : 'Tickets are not on sale.'}</div>` : ''}
      ${tiers}
      <div class="summary">
        ${tt.products ? `<div><span class="muted">Tickets</span><span>${money(tt.tickets)}</span></div><div><span class="muted">🛍️ Products</span><span>${money(tt.products)}</span></div>` : `<div><span class="muted">Subtotal</span><span>${money(tt.subtotal)}</span></div>`}
        <div><span class="muted">Service fees</span><span>${money(tt.fees)}</span></div>
        <div class="total"><span>Total</span><span>${money(tt.total)}</span></div>
      </div>
      ${!buyable ? '' : `
      ${seatSumHtml(tt)}
      ${tt.count ? `<div class="att-section" id="attSection">
        <h3>👥 Attendee information</h3>
        <p class="muted small" style="margin-top:-4px">Enter the details for each ticket. <strong>All fields are required.</strong> Each person gets their own QR ticket by email.</p>
        ${attBlocks}
      </div>` : ''}
      <div class="flow-steps"><span class="${tt.count ? 'done' : 'on'}">1 · Tickets${tt.count ? ' ✓' : ''}</span><span class="${tt.count ? 'on' : ''}">2 · Attendees</span><span>3 · Cart</span><span>4 · Checkout</span></div>
      <button class="btn btn-primary btn-block btn-lg" id="goCart" ${tt.count && tt.ok ? '' : 'disabled'}>${tt.count ? `🛒 Go to Cart · ${tt.count} ticket${tt.count > 1 ? 's' : ''}` : 'Select tickets above'}</button>
      <div class="att-hint" id="attHint" aria-live="polite"></div>
      ${inCart ? `<div class="added-links"><a href="#/cart">🛒 View cart (${cartCount()} ticket${cartCount() === 1 ? '' : 's'})</a></div>` : ''}`}
      ${!me ? '<p class="muted small" style="text-align:center;margin:10px 0 0">🔒 You will create a free account (or log in) before checkout, so all your tickets are saved in your dashboard.</p>' : ''}`;
    // the attendee forms make the panel tall, so it stops following the page while you fill them in
    panel.closest('.sticky')?.classList.toggle('unstick', tt.count > 0);
    panel.querySelectorAll('select[data-tier]').forEach((s) => (s.onchange = () => { qty[s.dataset.tier] = Number(s.value); added = false; renderPicker(); }));
    panel.querySelectorAll('input[data-amt]').forEach((inp) => {
      inp.onchange = () => { amt[inp.dataset.amt] = inp.value === '' ? '' : round2(Number(inp.value)); renderPicker(); };
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.onchange(); } };
    });
    panel.querySelectorAll('select[data-xq]').forEach((s) => (s.onchange = () => {
      const [tid, aid] = s.dataset.xq.split('|');
      const x = ((ev.tiers.find((t) => t.id === tid) || {}).addons || []).find((a) => a.id === aid);
      const n = Number(s.value);
      ext[tid] = ext[tid] || {};
      const list = (ext[tid][aid] || []).slice(0, n);
      while (list.length < n) list.push(x && x.choices && x.choices.length === 1 ? x.choices[0] : '');
      ext[tid][aid] = list; added = false; renderPicker();
    }));
    panel.querySelectorAll('input[data-xone]').forEach((r) => (r.onchange = () => {
      const [tid, aid] = r.dataset.xone.split('|');
      const x = ((ev.tiers.find((t) => t.id === tid) || {}).addons || []).find((a) => a.id === aid);
      ext[tid] = x ? { [aid]: [x.choices && x.choices.length === 1 ? x.choices[0] : ''] } : {};
      added = false; renderPicker();
    }));
    panel.querySelectorAll('select[data-xc]').forEach((s) => (s.onchange = () => {
      const [tid, aid, k] = s.dataset.xc.split('|');
      if (ext[tid] && ext[tid][aid]) ext[tid][aid][Number(k)] = s.value;
      renderPicker();
    }));
    // Step 2: every attendee field must be filled in before Go to Cart works
    const gcBtn = document.getElementById('goCart');
    const hint = document.getElementById('attHint');
    const refresh = () => {
      const miss = ev.tiers.flatMap((t) => att[t.id] || []).reduce((a, r) => a + attMissing(r), 0);
      const smiss = seatMissing();
      const ready = !!(tt.count && tt.ok && !miss && !smiss);
      if (gcBtn && tt.count && tt.ok) { gcBtn.classList.toggle('is-disabled', !ready); gcBtn.setAttribute('aria-disabled', ready ? 'false' : 'true'); }
      if (hint) hint.textContent = tt.count && smiss ? `Pick ${smiss} more seat${smiss === 1 ? '' : 's'} on the seat map to continue` : tt.count && !tt.xok ? 'Choose an option (like the size) for each product you added' : tt.count && miss ? `Fill in ${miss} more required field${miss === 1 ? '' : 's'} to continue` : '';
      return ready;
    };
    const binder = bindAttInputs(panel, (key) => { const [, tid, i] = key.split('|'); return att[tid] && att[tid][Number(i)]; }, refresh);
    refresh();
    const sOpen = document.getElementById('seatOpen'), sAuto = document.getElementById('seatAuto');
    if (sOpen) sOpen.onclick = () => openSeatPicker();
    if (sAuto) sAuto.onclick = () => { seatBest(); renderPicker(); };
    // Step 3: Go to Cart
    if (gcBtn) gcBtn.onclick = () => {
      if (!refresh()) { if (seatMissing()) { openSeatPicker(); return; } binder.showAll(); toast('Please fill in every attendee field', true); return; }
      cartPut(ev, qty, amt, att, ext);
      inCart = true;
      toast('🛒 Added to your cart');
      go('#/cart');
    };
  }

  // a ticket type's sales just opened → show its quantity picker
  panel.addEventListener('tj:onsale', () => setTimeout(renderPicker, 300));
  // tickets for this event already in the shopping cart
  let inCart = !!cartLoad()[ev.id];
  let added = false;
  // attendee details already entered for tickets in the cart
  let att = {};
  // products already added to tickets in the cart
  let ext = {};
  if (inCart && cartLoad()[ev.id].ext) { try { ext = JSON.parse(JSON.stringify(cartLoad()[ev.id].ext)) || {}; } catch {} }
  if (inCart && cartLoad()[ev.id].att) { try { att = JSON.parse(JSON.stringify(cartLoad()[ev.id].att)); } catch {} }
  // seats picked earlier that someone else has bought since (or that left the chart) are freed
  for (const list of Object.values(att)) for (const a of list || []) if (a && a.seat && (!ev.seating || seatTaken.has(a.seat) || !seatById.has(a.seat))) { a.seat = ''; a.seatLabel = ''; }
  if (inCart) { const c = cartLoad()[ev.id]; for (const t of ev.tiers) if (c.qty[t.id]) { qty[t.id] = Math.min(Number(c.qty[t.id]) || 0, tierCap(t)); if (c.amt && c.amt[t.id] !== undefined && tierKindOf(t) === 'donation') amt[t.id] = c.amt[t.id]; } }
  // restore cart after login redirect
  try {
    const saved = JSON.parse(sessionStorage.getItem('tj_cart') || 'null');
    if (saved && saved.id === ev.id) for (const t of ev.tiers) { qty[t.id] = Math.min(saved.qty[t.id] || 0, tierCap(t)); if (saved.amt && saved.amt[t.id] !== undefined && tierKindOf(t) === 'donation') amt[t.id] = saved.amt[t.id]; }
  } catch {}
  renderPicker();
}

// ---------- attendee details: one block per ticket, every field required ----------
const ATT_FIELDS = [
  ['first', 'First name', 'given-name', 'text', 40],
  ['last', 'Last name', 'family-name', 'text', 40],
  ['email', 'Email', 'email', 'email', 160],
  ['phone', 'Mobile number', 'tel', 'tel', 30],
];
const attEmailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
// same rules as the server: +country code (8–15 digits), 10-digit NANP, 11 digits starting with 1, or a 7-digit Bahamas number
function attPhoneOk(v) {
  const raw = String(v || '').trim();
  if (!raw) return false;
  const d = raw.replace(/\D/g, '');
  if (raw[0] === '+') return d.length >= 8 && d.length <= 15;
  return d.length === 10 || (d.length === 11 && d[0] === '1') || d.length === 7;
}
const attFieldOk = (k, v) => (k === 'email' ? attEmailOk(v) : k === 'phone' ? attPhoneOk(v) : String(v || '').trim().length > 0);
const attFieldMsg = (k, v) => (!String(v || '').trim() ? 'Required' : k === 'email' ? 'Enter a valid email' : k === 'phone' ? 'Enter a valid mobile number' : 'Required');
const blankAtt = () => ({ first: '', last: '', email: '', phone: '' });
const attEmpty = (a) => !a || ATT_FIELDS.every(([k]) => !String(a[k] || '').trim());
const attMissing = (a) => ATT_FIELDS.filter(([k]) => !attFieldOk(k, a && a[k])).length;
function myAtt() {
  if (!me) return blankAtt();
  const p = String(me.name || '').trim().split(/\s+/);
  return { first: p.length > 1 ? p.slice(0, -1).join(' ') : (p[0] || ''), last: p.length > 1 ? p[p.length - 1] : '', email: me.email || '', phone: me.phone || '' };
}
// One attendee per ticket: rows are added (blank) or trimmed to match the quantity. The first ticket is prefilled with your account details.
function fitAtt(att, qty, tiers) {
  const out = {};
  for (const t of tiers) {
    const q = Number(qty[t.id]) || 0;
    if (!q) continue;
    const rows = (att && Array.isArray(att[t.id]) ? att[t.id] : []).slice(0, q).map((a) => ({ ...blankAtt(), ...a }));
    while (rows.length < q) rows.push(blankAtt());
    out[t.id] = rows;
  }
  const flat = tiers.flatMap((t) => out[t.id] || []);
  if (me && flat.length && attEmpty(flat[0]) && !flat.some((a) => String(a.email || '').toLowerCase() === String(me.email || '').toLowerCase())) Object.assign(flat[0], myAtt());
  return out;
}
const attPayload = (a) => {
  const f = String(a.first || '').trim(), l = String(a.last || '').trim();
  return { firstName: f, lastName: l, name: `${f} ${l}`.trim(), email: String(a.email || '').trim(), phone: String(a.phone || '').trim(), ...(a.seat ? { seatId: String(a.seat) } : {}) };
};
// One attendee block; key = "eventId|tierId|index"
function attBlockHtml(key, a, n, tierName, removable) {
  return `<div class="att-card" data-att-card="${esc(key)}">
    <div class="att-card-head"><span class="att-num">Ticket ${n}</span><span class="att-tier">${esc(tierName)}</span>${a && a.seat && a.seatLabel ? `<span class="att-seat">🪑 ${esc(a.seatLabel)}</span>` : ''}${removable ? `<button type="button" class="att-rm" data-att-rm="${esc(key)}" aria-label="Remove ticket ${n}">✕ Remove</button>` : ''}</div>
    <div class="att-grid">${ATT_FIELDS.map(([k, label, ac, type, max]) => `<label class="att-f"><span>${label} <span class="req">*</span></span><input data-att="${esc(key)}" data-k="${k}" type="${type}" autocomplete="${ac}" maxlength="${max}"${k === 'phone' ? ' inputmode="tel" placeholder="242-555-1234"' : k === 'email' ? ' placeholder="name@example.com"' : ''} value="${esc(a[k] || '')}" required aria-required="true" /><em class="att-err" hidden></em></label>`).join('')}</div>
  </div>`;
}
// Wires attendee inputs: getRow(key) returns the object to update; onChange runs after each keystroke.
function bindAttInputs(root, getRow, onChange) {
  const show = (inp, force) => {
    const ok = attFieldOk(inp.dataset.k, inp.value);
    const vis = !ok && (force || inp.dataset.touched);
    inp.classList.toggle('invalid', !!vis);
    inp.setAttribute('aria-invalid', vis ? 'true' : 'false');
    const err = inp.parentElement.querySelector('.att-err');
    if (err) { err.hidden = !vis; err.textContent = vis ? attFieldMsg(inp.dataset.k, inp.value) : ''; }
  };
  root.querySelectorAll('input[data-att]').forEach((inp) => {
    inp.oninput = () => { const r = getRow(inp.dataset.att); if (r) r[inp.dataset.k] = inp.value; show(inp); onChange(); };
    inp.onblur = () => { inp.dataset.touched = '1'; show(inp); };
  });
  return {
    showAll() {
      let first = null;
      root.querySelectorAll('input[data-att]').forEach((inp) => { inp.dataset.touched = '1'; show(inp, true); if (!first && !attFieldOk(inp.dataset.k, inp.value)) first = inp; });
      if (first) { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); first.focus({ preventScroll: true }); }
    },
  };
}

// ---------- shopping cart (tickets from several events, paid in one checkout) ----------
const CART_KEY = 'tj_basket';
// Tickets are held in the cart for 10 minutes from the first ticket added; after that the cart is emptied.
const HOLD_KEY = 'tj_cart_hold';
const HOLD_MS = 10 * 60000;
const cartHoldEnd = () => { try { const t = Number(localStorage.getItem(HOLD_KEY)) || 0; return t ? t + HOLD_MS : 0; } catch { return 0; } };
function cartExpire() {
  try { localStorage.removeItem(CART_KEY); localStorage.removeItem(HOLD_KEY); localStorage.setItem('tj_cart_expired', String(Date.now())); } catch {}
}
function cartLoad() {
  try {
    const c = JSON.parse(localStorage.getItem(CART_KEY) || '{}');
    if (!c || typeof c !== 'object' || Array.isArray(c)) return {};
    for (const [id, e] of Object.entries(c)) if (!e || typeof e !== 'object' || !e.qty || Date.now() - (e.addedAt || 0) > 30 * 86400000) delete c[id];
    if (Object.keys(c).length) {
      const end = cartHoldEnd();
      if (!end) localStorage.setItem(HOLD_KEY, String(Date.now())); // cart from before the timer existed: starts now
      else if (Date.now() >= end) { cartExpire(); return {}; }
    }
    return c;
  } catch { return {}; }
}
function cartSave(c) {
  try {
    if (Object.keys(c).length) { localStorage.setItem(CART_KEY, JSON.stringify(c)); if (!cartHoldEnd()) localStorage.setItem(HOLD_KEY, String(Date.now())); }
    else { localStorage.removeItem(CART_KEY); localStorage.removeItem(HOLD_KEY); }
  } catch {}
  updateCartBadge();
  if (IS_NATIVE) renderAppTabs();
}
const cartOnly = (id) => { const e = cartLoad()[id]; return e ? { [id]: e } : {}; };
const cartCount = (c = cartLoad()) => Object.values(c).reduce((a, e) => a + Object.values(e.qty || {}).reduce((x, y) => x + (Number(y) || 0), 0), 0);
function cartPut(ev, qty, amt, att, ext) {
  const c = cartLoad();
  const q = {}, a = {}, at = {}, ex = {};
  for (const [k, v] of Object.entries(qty)) if (Number(v) > 0) {
    q[k] = Number(v);
    if (amt && amt[k] !== undefined) a[k] = amt[k];
    if (att && Array.isArray(att[k])) at[k] = att[k].slice(0, q[k]).map((r) => ({ first: r.first || '', last: r.last || '', email: r.email || '', phone: r.phone || '', ...(r.seat ? { seat: r.seat, seatLabel: r.seatLabel || '' } : {}) }));
    if (ext && ext[k]) { const e = {}; for (const [aid, list] of Object.entries(ext[k])) if (Array.isArray(list) && list.length) e[aid] = list.slice(0, 50).map((x) => String(x || '')); if (Object.keys(e).length) ex[k] = e; }
  }
  if (Object.keys(q).length) c[ev.id] = { qty: q, amt: a, att: at, ext: ex, title: ev.title, addedAt: Date.now() }; else delete c[ev.id];
  cartSave(c);
}
const CART_ICON = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3h2.6l2.6 12.2a1.6 1.6 0 0 0 1.6 1.3h8.6a1.6 1.6 0 0 0 1.6-1.2L21.5 7H6"/></svg>';
function updateCartBadge() {
  const n = cartCount();
  document.querySelectorAll('.cart-count').forEach((b) => { b.textContent = n > 99 ? '99+' : String(n); b.hidden = !n; });
  document.querySelectorAll('.cart-btn').forEach((b) => { b.classList.toggle('has-items', !!n); b.setAttribute('aria-label', n ? `Shopping cart, ${n} ticket${n === 1 ? '' : 's'}` : 'Shopping cart'); });
}
function mountCartBtn() {
  const bar = document.querySelector('.topbar-inner');
  if (bar && !bar.querySelector('.cart-btn')) {
    const a = document.createElement('a');
    a.className = 'cart-btn'; a.href = '#/cart'; a.title = 'Shopping cart';
    a.innerHTML = CART_ICON + '<span class="cart-count" hidden>0</span>';
    bar.insertBefore(a, bar.querySelector('#themeSwitch') || bar.querySelector('#menuBtn'));
  }
  updateCartBadge();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountCartBtn); else mountCartBtn();
// Back to top: the green round button (the WordPress theme adds its own; this one is for the stand-alone site and other themes)
function mountBackToTop() {
  if (document.getElementById('tjTop')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'tjTop'; b.className = 'tj-top tjt-plain'; b.hidden = true;
  b.setAttribute('aria-label', 'Back to top'); b.title = 'Back to top';
  b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
  document.body.appendChild(b);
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

}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountBackToTop); else mountBackToTop();
window.addEventListener('storage', (e) => { if (e.key === CART_KEY) updateCartBadge(); });
// Cart countdown: updates every ".cart-timer" each second; at 0:00 the tickets are removed from the cart.
const fmtHold = (ms) => { const sec = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };
const cartHoldHtml = () => `<div class="cart-hold" role="timer" aria-live="off"><span class="cart-hold-ico" aria-hidden="true">⏳</span><div><strong>Your tickets are held for <span class="cart-timer">${fmtHold(cartHoldEnd() - Date.now())}</span></strong><span class="cart-hold-sub">Complete your purchase before the timer runs out, or your tickets will be removed from your cart.</span></div></div>`;
setInterval(() => {
  let raw = null; try { raw = localStorage.getItem(CART_KEY); } catch {}
  if (!raw) return;
  const end = cartHoldEnd();
  const left = end ? end - Date.now() : HOLD_MS;
  document.querySelectorAll('.cart-timer').forEach((el) => { el.textContent = fmtHold(left); el.closest('.cart-hold')?.classList.toggle('low', left <= 60000); });
  if (end && left <= 0) {
    cartExpire();
    updateCartBadge();
    if (typeof IS_NATIVE !== 'undefined' && IS_NATIVE) renderAppTabs();
    toast("⏰ Time's up! The tickets in your cart were removed. Please pick them again.", true);
    if (/^#\/cart/.test(typeof tjCurrentRoute === 'function' ? tjCurrentRoute() : location.hash)) route();
  }
}, 1000);

// Loads every event in the cart with live availability; quantities are trimmed to what can still be bought.
async function cartLines() {
  const c = cartLoad();
  const ids = Object.keys(c);
  const res = await Promise.allSettled(ids.map((id) => api('/api/events/' + encodeURIComponent(id))));
  const out = [];
  ids.forEach((id, i) => {
    const entry = c[id];
    if (res[i].status !== 'fulfilled') { out.push({ id, entry, ev: null, problem: 'This event is no longer available', lines: [], extras: [] }); return; }
    const ev = res[i].value.event;
    const ended = new Date(ev.endsAt) < new Date();
    const problem = ev.status !== 'published' ? (ev.status === 'cancelled' ? 'This event was cancelled' : 'Tickets are not on sale') : ended ? 'This event has ended' : '';
    const lines = [];
    for (const t of ev.tiers) {
      const want = Number(entry.qty[t.id]) || 0;
      if (!want) continue;
      const open = t.visibility !== 'private' && tierSaleState(t) === 'open' && t.remaining > 0;
      const cap = open ? tierCap(t) : 0;
      const q = Math.min(want, cap);
      const unit = tierKindOf(t) === 'donation' ? Math.max(t.price, round2(Number(entry.amt?.[t.id] ?? t.suggested ?? t.price)) || 0) : tierKindOf(t) === 'free' ? 0 : t.price;
      lines.push({ t, want, qty: q, cap, unit, note: !open ? (t.remaining <= 0 ? 'Sold out' : tierSaleState(t) === 'closed' ? 'Sales ended' : tierSaleState(t) === 'soon' ? 'Not on sale yet' : 'Not available') : q < want ? `Only ${q} available for you` : '' });
    }
    // products added to the tickets: grouped by product + choice (choices the organizer has since removed are dropped)
    const extras = [];
    for (const l of lines) {
      if (!l.qty) continue;
      const byAddon = (entry.ext || {})[l.t.id] || {};
      for (const x of l.t.addons || []) {
        const counts = new Map();
        for (const c0 of Array.isArray(byAddon[x.id]) ? byAddon[x.id] : []) {
          const c = (x.choices || []).length ? (x.choices.includes(c0) ? c0 : null) : '';
          if (c !== null) counts.set(c, (counts.get(c) || 0) + 1);
        }
        for (const [choice, n] of counts) extras.push({ t: l.t, a: x, choice, qty: n });
      }
    }
    out.push({ id, entry, ev, problem, lines, extras });
  });
  return out;
}
const cartTotals = (groups) => {
  let subtotal = 0, fees = 0, count = 0;
  for (const g of groups) if (!g.problem) { for (const l of g.lines) { subtotal += l.unit * l.qty; fees += fee(l.unit) * l.qty; count += l.qty; } for (const x of g.extras || []) subtotal += x.a.price * x.qty; }
  return { subtotal: round2(subtotal), fees: round2(fees), total: round2(subtotal + fees), count };
};

// what one event in the cart costs before service fees: tickets + products
const groupSub = (g) => round2(g.lines.reduce((a, l) => a + l.unit * l.qty, 0) + (g.extras || []).reduce((a, x) => a + x.a.price * x.qty, 0));
const extraText = (x) => `${x.qty} × ${x.name}${x.choice ? ` (${x.choiceLabel || 'Option'}: ${x.choice})` : ''}`;
// Cart groups with one attendee row per ticket (older carts without attendee details get blank rows)
async function cartGroups() {
  const groups = await cartLines();
  for (const g of groups) g.att = fitAtt(g.entry.att, Object.fromEntries(g.lines.map((l) => [l.t.id, l.qty])), g.lines.map((l) => l.t));
  return groups;
}
const groupAttMissing = (g) => g.lines.reduce((a, l) => a + (g.att[l.t.id] || []).slice(0, l.qty).reduce((x, r) => x + attMissing(r), 0), 0);
// Request body for paying the whole cart: the buyer is your account; every ticket carries its attendee
function checkoutBody(groups) {
  const live = groups.filter((g) => !g.problem && g.lines.some((l) => l.qty));
  const all = live.flatMap((g) => g.lines.filter((l) => l.qty).flatMap((l) => (g.att[l.t.id] || []).slice(0, l.qty)));
  const first = all[0] || blankAtt(), mine = myAtt();
  const nm = mine.first && mine.last ? mine : first;
  return {
    carts: live.map((g) => ({
      eventId: g.id,
      items: g.lines.filter((l) => l.qty).map((l) => ({ tierId: l.t.id, qty: l.qty, ...(tierKindOf(l.t) === 'donation' ? { amount: l.unit } : {}) })),
      attendees: g.lines.filter((l) => l.qty).flatMap((l) => (g.att[l.t.id] || []).slice(0, l.qty).map(attPayload)),
      extras: (g.extras || []).map((x) => ({ tierId: x.t.id, addonId: x.a.id, choice: x.choice, qty: x.qty })),
    })),
    buyerFirstName: String(nm.first || '').trim(), buyerLastName: String(nm.last || '').trim(),
    buyerEmail: String(mine.email || first.email || '').trim(),
    buyerPhone: String(attPhoneOk(mine.phone) ? mine.phone : first.phone || '').trim(),
  };
}
// Saves the cart exactly as shown (quantities trimmed to what's available, one attendee per ticket)
function cartStoreGroups(groups) {
  const c = cartLoad();
  for (const g of groups) {
    if (!c[g.id]) continue;
    for (const l of g.lines) { if (l.qty) c[g.id].qty[l.t.id] = l.qty; else delete c[g.id].qty[l.t.id]; }
    c[g.id].att = Object.fromEntries(g.lines.filter((l) => l.qty).map((l) => [l.t.id, (g.att[l.t.id] || []).slice(0, l.qty)]));
    if (c[g.id].ext) for (const k of Object.keys(c[g.id].ext)) if (!c[g.id].qty[k]) delete c[g.id].ext[k];
    if (!Object.keys(c[g.id].qty).length) delete c[g.id];
  }
  cartSave(c);
}

async function pageCart() {
  loading();
  const groups = await cartGroups();
  const t = cartTotals(groups);
  if (!groups.length) {
    let expired = 0; try { expired = Number(localStorage.getItem('tj_cart_expired')) || 0; localStorage.removeItem('tj_cart_expired'); } catch {}
    if (expired && Date.now() - expired < 30 * 60000) {
      $app.innerHTML = `<div class="empty"><div class="big">⏰</div><h2>Time's up</h2><p class="muted">Your tickets were held for 10 minutes and have been removed from your cart. You can pick them again on the event page.</p><a class="btn btn-primary" href="#/">Browse events</a></div>`;
      return;
    }
    $app.innerHTML = `<div class="empty"><div class="big">🛒</div><h2>Your cart is empty</h2><p class="muted">Pick tickets on any event page, fill in the attendee details and tap <strong>Go to Cart</strong>. You can collect tickets for several events and pay once.</p><a class="btn btn-primary" href="#/">Browse events</a></div>`;
    return;
  }
  const problems = groups.some((g) => g.problem);
  const liveCount = groups.filter((g) => !g.problem && g.lines.some((l) => l.qty)).length;
  $app.innerHTML = `
    <div class="checkout-steps"><span class="done">1 · Tickets ✓</span><span class="done">2 · Attendees ✓</span><span class="on">3 · Cart</span><span>4 · Checkout</span></div>
    ${cartHoldHtml()}
    <div class="section-head"><div><h1>🛒 Your cart</h1><div class="muted">${t.count} ticket${t.count === 1 ? '' : 's'} for ${liveCount} event${liveCount === 1 ? '' : 's'} · review your tickets and attendees, then check out</div></div><a class="small" href="#/">← Keep shopping</a></div>
    <div class="checkout-layout">
      <div class="cart-list">
        ${groups.map((g) => { let n = 0; return `
        <div class="panel cart-event${g.problem ? ' cart-off' : ''}">
          <div class="cart-ev-head">
            ${g.ev ? `<a href="#/event/${esc(g.id)}" class="cart-thumb">${cover(g.ev)}</a>` : '<div class="cart-thumb cart-thumb-empty">🎟️</div>'}
            <div style="flex:1;min-width:0">
              <h3 style="margin:0 0 2px">${g.ev ? `<a href="#/event/${esc(g.id)}">${esc(g.ev.title)}</a>` : esc(g.entry.title || 'Event')}</h3>
              ${g.ev ? `<div class="muted small">📅 ${esc(fmtLong(g.ev.startsAt))}</div><div class="muted small">📍 ${esc([g.ev.venue, g.ev.city].filter(Boolean).join(', '))}</div>` : ''}
              ${g.problem ? `<div class="notice" style="margin:8px 0 0">${esc(g.problem)}. Remove it to continue.</div>` : ''}
            </div>
            <button class="btn btn-ghost btn-sm" data-cart-remove="${esc(g.id)}" title="Remove this event from your cart">✕ Remove event</button>
          </div>
          ${g.lines.map((l) => `
          <div class="cart-line">
            <div><strong>${esc(l.t.name)}</strong> <span class="muted small">${tierKindOf(l.t) === 'donation' ? `💝 ${money(l.unit)} each` : l.unit ? `${money(l.unit)} + ${money(fee(l.unit))} fee` : 'Free'}</span>${l.note ? `<div class="small cart-warn">⚠️ ${esc(l.note)}</div>` : ''}</div>
            ${l.cap > 0 && !g.problem ? `<label class="cart-qty"><span class="muted small">Qty</span><select data-cart-ev="${esc(g.id)}" data-cart-tier="${esc(l.t.id)}" aria-label="Quantity of ${esc(l.t.name)}">${Array.from({ length: l.cap + 1 }, (_, i) => `<option ${i === l.qty ? 'selected' : ''}>${i}</option>`).join('')}</select></label>` : '<span class="badge">Unavailable</span>'}
            <strong class="cart-amt">${l.qty ? (l.unit ? money(l.unit * l.qty) : 'Free') : '—'}</strong>
          </div>
          ${!g.problem && l.qty ? (g.extras || []).filter((x) => x.t.id === l.t.id).map((x) => `
          <div class="cart-line cart-extra">
            <div>🛍️ <strong>${esc(x.a.name)}</strong>${x.choice ? ` <span class="tx-pill">${esc(x.a.choiceLabel || 'Option')}: ${esc(x.choice)}</span>` : ''} <span class="muted small">${x.a.price ? money(x.a.price) + ' each' : 'Free'}</span></div>
            <span class="cart-xq"><span class="muted small">× ${x.qty}</span><button type="button" class="btn btn-ghost btn-sm" data-cart-xrm="${esc(g.id)}|${esc(l.t.id)}|${esc(x.a.id)}|${esc(x.choice)}" title="Remove this product" aria-label="Remove ${esc(x.a.name)}">✕</button></span>
            <strong class="cart-amt">${x.a.price ? money(x.a.price * x.qty) : 'Free'}</strong>
          </div>`).join('') : ''}
          ${!g.problem && l.qty ? `<div class="cart-atts">${(g.att[l.t.id] || []).slice(0, l.qty).map((a, i) => attBlockHtml(`${g.id}|${l.t.id}|${i}`, a, ++n, l.t.name, true)).join('')}</div>` : ''}`).join('')}
        </div>`; }).join('')}
      </div>
      <aside class="panel checkout-summary">
        <h3 style="margin-top:0">Order summary</h3>
        <div class="summary">
          ${groups.filter((g) => !g.problem && g.lines.some((l) => l.qty)).map((g) => `<div><span>${esc(g.ev.title)} <span class="muted small">× ${g.lines.reduce((a, l) => a + l.qty, 0)}</span></span><span>${money(groupSub(g))}</span></div>`).join('')}
          <div><span class="muted">Service fees</span><span>${money(t.fees)}</span></div>
          <div class="total"><span>Total</span><span>${money(t.total)}</span></div>
        </div>
        ${t.count && !problems && me && META.captcha?.checkout && !(payProvider() === 'woocommerce' && t.total > 0) ? '<div class="captcha-box" id="cartCaptcha" style="margin-top:12px"></div>' : ''}
        ${errBox('cartErr')}
        <button class="btn btn-primary btn-block btn-lg" id="cartGo" style="margin-top:12px" ${t.count && !problems ? '' : 'disabled'}>🔒 Checkout · ${t.count} ticket${t.count === 1 ? '' : 's'}</button>
        <div class="att-hint" id="cartHint" aria-live="polite"></div>
        ${problems ? '<p class="muted small" style="text-align:center">Remove the events that are no longer available to continue.</p>' : ''}
        ${!me ? '<p class="muted small" style="text-align:center;margin:10px 0 0">🔒 You will create a free account (or log in) before paying, so all your tickets are saved in your dashboard.</p>' : ''}
        <button class="btn btn-ghost btn-block btn-sm" id="cartClear" style="margin-top:10px">Empty cart</button>
      </aside>
    </div>`;
  const findRow = (key) => { const [eid, tid, i] = key.split('|'); const g = groups.find((x) => x.id === eid); return g && g.att[tid] && g.att[tid][Number(i)]; };
  const goBtn = document.getElementById('cartGo');
  const hint = document.getElementById('cartHint');
  const refresh = () => {
    const miss = groups.filter((g) => !g.problem).reduce((a, g) => a + groupAttMissing(g), 0);
    const ready = !!(t.count && !problems && !miss);
    if (t.count && !problems) { goBtn.classList.toggle('is-disabled', !ready); goBtn.setAttribute('aria-disabled', ready ? 'false' : 'true'); }
    hint.textContent = t.count && !problems && miss ? `Fill in ${miss} more required attendee field${miss === 1 ? '' : 's'} to check out` : '';
    return ready;
  };
  // attendee edits are saved as you type
  const binder = bindAttInputs($app, findRow, () => { cartStoreGroups(groups); refresh(); });
  const cap = document.getElementById('cartCaptcha') ? Captcha.mount(document.getElementById('cartCaptcha')) : null;
  refresh();
  $app.querySelectorAll('[data-cart-remove]').forEach((b) => (b.onclick = () => { const c = cartLoad(); delete c[b.dataset.cartRemove]; cartSave(c); toast('Event removed from your cart'); pageCart(); }));
  // remove one ticket together with its attendee
  $app.querySelectorAll('[data-att-rm]').forEach((b) => (b.onclick = () => {
    const [eid, tid, i] = b.dataset.attRm.split('|');
    const g = groups.find((x) => x.id === eid);
    const l = g && g.lines.find((x) => x.t.id === tid);
    if (!l) return;
    g.att[tid].splice(Number(i), 1);
    l.qty = Math.max(0, l.qty - 1);
    cartStoreGroups(groups);
    toast('Ticket removed');
    pageCart();
  }));
  // remove a product (all items of that product + choice) from the cart
  $app.querySelectorAll('[data-cart-xrm]').forEach((b) => (b.onclick = () => {
    const [eid, tid, aid, ...rest] = b.dataset.cartXrm.split('|');
    const choice = rest.join('|');
    const c = cartLoad();
    const e = c[eid] && c[eid].ext && c[eid].ext[tid];
    if (e && Array.isArray(e[aid])) { e[aid] = e[aid].filter((x) => String(x || '') !== choice); if (!e[aid].length) delete e[aid]; cartSave(c); toast('Product removed'); }
    pageCart();
  }));
  $app.querySelectorAll('select[data-cart-ev]').forEach((sel) => (sel.onchange = () => {
    const g = groups.find((x) => x.id === sel.dataset.cartEv);
    const l = g && g.lines.find((x) => x.t.id === sel.dataset.cartTier);
    if (!l) return;
    l.qty = Number(sel.value);
    g.att = fitAtt(g.att, Object.fromEntries(g.lines.map((x) => [x.t.id, x.qty])), g.lines.map((x) => x.t));
    cartStoreGroups(groups);
    pageCart();
  }));
  document.getElementById('cartClear').onclick = () => { if (confirm('Remove everything from your cart?')) { cartSave({}); pageCart(); } };
  // Step 4: Checkout
  goBtn.onclick = async () => {
    if (!t.count || problems) return;
    if (!refresh()) { binder.showAll(); toast('Please fill in every attendee field', true); return; }
    cartStoreGroups(groups);
    if (!me) { go('#/register?role=user&from=checkout&next=' + encodeURIComponent('#/cart?checkout=1')); return; }
    const captcha = cap ? cap.token() : '';
    if (cap && !captcha) { showErr('cartErr', 'Please tick "I\'m not a robot" to continue to checkout.'); return; }
    const label = goBtn.textContent;
    // Paid tickets on WordPress + WooCommerce: straight to the store's secure checkout page to pay
    if (t.total > 0 && payProvider() === 'woocommerce') {
      goBtn.disabled = true; goBtn.textContent = 'Opening secure checkout…';
      try { await wooCheckout({ ...checkoutBody(groups), captcha }); }
      catch (err) { showErr('cartErr', err.message); goBtn.disabled = false; goBtn.textContent = label; if (cap) cap.reset(); }
      return;
    }
    // Free tickets: nothing to pay, so they are issued right here
    if (t.total <= 0) {
      goBtn.disabled = true; goBtn.textContent = 'Getting your tickets…';
      try {
        const r = await api('/api/cart/checkout', { method: 'POST', body: { ...checkoutBody(groups), captcha } });
        cartSave({});
        sessionStorage.removeItem('tj_cart');
        showCartDone(r);
      } catch (err) { showErr('cartErr', err.message); goBtn.disabled = false; goBtn.textContent = label; if (cap) cap.reset(); }
      return;
    }
    // Stand-alone site without WooCommerce: its own card form
    go('#/cart/checkout');
  };
  // back from logging in / creating an account: continue to checkout by itself (unless the robot check needs a tick)
  if (/[?&]checkout=1/.test(location.hash) && me && !cap && t.count && !problems && refresh()) goBtn.onclick();
}

const orderPdfHref = (id) => (typeof TJ !== 'undefined' && TJ.rest ? `${TJ.rest}orders/${encodeURIComponent(id)}/tickets.pdf?_wpnonce=${TJ.nonce}` : `/api/orders/${encodeURIComponent(id)}/tickets.pdf`);
// ---------- secure checkout: trust badges + accepted cards (centered at the bottom of checkout) ----------
const CARD_LOGOS = {
  visa: '<svg viewBox="0 0 64 40" width="64" height="40" role="img" aria-label="Visa"><rect width="64" height="40" rx="6" fill="#fff" stroke="#d9dde5"/><text x="32" y="26.5" text-anchor="middle" font-family="Arial Black, Arial, Helvetica, sans-serif" font-size="17" font-style="italic" font-weight="900" letter-spacing=".5" fill="#1A1F71">VISA</text><rect x="10" y="30.5" width="44" height="2.4" rx="1.2" fill="#F7B600"/></svg>',
  mastercard: '<svg viewBox="0 0 64 40" width="64" height="40" role="img" aria-label="Mastercard"><rect width="64" height="40" rx="6" fill="#fff" stroke="#d9dde5"/><circle cx="26" cy="17" r="10" fill="#EB001B"/><circle cx="38" cy="17" r="10" fill="#F79E1B"/><path d="M32 9a10 10 0 0 1 0 16 10 10 0 0 1 0-16z" fill="#FF5F00"/><text x="32" y="35" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="6.2" font-weight="700" fill="#231F20">mastercard</text></svg>',
  amex: '<svg viewBox="0 0 64 40" width="64" height="40" role="img" aria-label="American Express"><rect width="64" height="40" rx="6" fill="#006FCF"/><text x="32" y="18" text-anchor="middle" font-family="Arial Black, Arial, Helvetica, sans-serif" font-size="8.6" font-weight="900" fill="#fff" letter-spacing=".3">AMERICAN</text><text x="32" y="29" text-anchor="middle" font-family="Arial Black, Arial, Helvetica, sans-serif" font-size="8.6" font-weight="900" fill="#fff" letter-spacing=".3">EXPRESS</text></svg>',
};
// ---------- payments ----------
// WordPress: paid tickets are charged by the store's WooCommerce payment gateway (META.payments.provider = 'woocommerce').
// Stand-alone site: META.payments is not set, so the demo card form is used.
const payProvider = () => (META.payments ? META.payments.provider : 'demo');
const payButtonText = (total) => (payProvider() === 'woocommerce' ? `🔒 Continue to secure payment · ${money(total)}` : `🔒 Pay ${money(total)}`);
function paymentFieldsHtml() {
  if (payProvider() === 'woocommerce') {
    const gw = (META.payments.gateways || []).filter(Boolean);
    return `<div class="woo-pay-note"><span class="woo-pay-ic" aria-hidden="true">🔒</span><div><strong>You'll pay on our secure checkout page next.</strong><span>Your card is charged by our payment provider${gw.length ? ` (${esc(gw.join(', '))})` : ''}. Your tickets are issued only after the payment is approved, and we never see or store your card number.</span></div></div>`;
  }
  if (payProvider() === 'none') return '<div class="notice">Online card payments are not available right now. Please try again later or contact the organizer.</div>';
  return `<div class="notice">Demo mode — no real charge. Use any test card, e.g. 4242 4242 4242 4242.</div>
          <div class="field"><label>Name on card</label><input name="cardHolder" autocomplete="cc-name" required value="${esc(me.name)}" /></div>
          <div class="field"><label>Card number</label><input name="cardNumber" inputmode="numeric" autocomplete="cc-number" placeholder="1234 5678 9012 3456" required /></div>
          <div class="row"><div class="field"><label>Expiry</label><input name="expiry" placeholder="MM/YY" autocomplete="cc-exp" required /></div>
          <div class="field"><label>CVC</label><input name="cvc" inputmode="numeric" placeholder="123" autocomplete="cc-csc" required /></div></div>`;
}
// Send paid tickets to the WooCommerce checkout. Returns true when the browser is being redirected.
async function wooCheckout(body) {
  if (cartHoldEnd()) body = { ...body, holdUntil: cartHoldEnd() };
  const r = await api('/api/woo/cart', { method: 'POST', body });
  try { localStorage.setItem('tj_woo_pending', String(Date.now())); } catch {}
  location.href = r.redirect;
  return true;
}

// green shield with a padlock: "secure payment" logo
const SECURE_BADGE = '<svg class="sc-shield" viewBox="0 0 48 56" width="44" height="52" aria-hidden="true"><path d="M24 2 4 9v16c0 13.2 8.4 24.6 20 29 11.6-4.4 20-15.8 20-29V9L24 2z" fill="#2f9e44"/><path d="M24 6.3 8 11.9V25c0 10.9 6.7 20.4 16 24.4 9.3-4 16-13.5 16-24.4V11.9L24 6.3z" fill="#84d65f"/><rect x="15" y="25" width="18" height="14" rx="2.5" fill="#12350a"/><path d="M18.5 25v-4a5.5 5.5 0 0 1 11 0v4" fill="none" stroke="#12350a" stroke-width="3"/><circle cx="24" cy="31" r="2" fill="#84d65f"/><rect x="23" y="31" width="2" height="4.5" rx="1" fill="#84d65f"/></svg>';
function secureCheckoutHtml() {
  const items = [
    ['🔒', 'Secure checkout', 'Your details travel over an encrypted (SSL) connection.'],
    ['💳', 'Card details protected', 'We never store your full card number.'],
    ...(META.captcha?.checkout ? [['🛡️', 'Fraud protection', 'A robot check blocks automated fraud.']] : []),
    ['🎟️', 'Guaranteed tickets', 'Unique QR tickets by email and text, right after you pay.'],
  ];
  return `<section class="secure-checkout" aria-label="Secure payment">
    <div class="sc-badge">${SECURE_BADGE}<div class="sc-badge-text"><strong>Your purchase is 100% secure</strong><span>Payments are encrypted and protected from start to finish.</span></div></div>
    <div class="sc-items">${items.map(([i, t, d]) => `<div class="sc-item"><span class="sc-ic" aria-hidden="true">${i}</span><div><strong>${t}</strong><span>${d}</span></div></div>`).join('')}</div>
    <div class="sc-accept">We accept these cards</div>
    <div class="sc-cards" role="img" aria-label="We accept Visa, Mastercard and American Express">${CARD_LOGOS.visa}${CARD_LOGOS.mastercard}${CARD_LOGOS.amex}</div>
  </section>`;
}

// Order placed: the "You're going!" screen
function showCartDone(r) {
  const n = r.orders.reduce((a, o) => a + o.tickets.length, 0);
  toast(`You're going! 🎉 ${n} ticket${n === 1 ? '' : 's'} saved to your dashboard`);
  window.scrollTo(0, 0);
  $app.innerHTML = `
    <div class="checkout-steps"><span class="done">1 · Tickets ✓</span><span class="done">2 · Attendees ✓</span><span class="done">3 · Cart ✓</span><span class="done">4 · Checkout ✓</span><span class="on">🎟️ Your tickets</span></div>
    <div class="form-page"><div class="form-card" style="max-width:720px">
      <h1 class="display" style="font-size:2.2rem">🎉 You're going!</h1>
      <p>${n} ticket${n === 1 ? '' : 's'} for ${r.orders.length} event${r.orders.length === 1 ? '' : 's'}. We've emailed your QR tickets${r.orders.some((o) => o.tickets.some((x) => x.holderEmail)) ? ' and sent each guest their own ticket' : ''}. Total paid: <strong>${money(round2(r.orders.reduce((a, o) => a + o.total, 0)))}</strong>.</p>
      <div class="cart-done">${r.orders.map((o) => `
        <div class="cart-done-row">
          <div><strong>${esc(o.event ? o.event.title : 'Event')}</strong><div class="muted small">${o.tickets.length} ticket${o.tickets.length === 1 ? '' : 's'} · Order ${esc(o.id.slice(-8).toUpperCase())}${o.event ? ' · ' + esc(fmtLong(o.event.startsAt)) : ''}</div></div>
          <div class="actions"><a class="btn btn-blue btn-sm" href="#/order/${esc(o.id)}">View tickets</a><a class="btn btn-ghost btn-sm" href="${orderPdfHref(o.id)}" download>⬇ PDF</a></div>
        </div>`).join('')}</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px"><a class="btn btn-primary" href="#/tickets">Go to My Dashboard</a><a class="btn btn-ghost" href="#/">Find more events</a></div>
    </div></div>`;
}

// Step 5: checkout = payment only (attendee details were entered before the cart)
async function pageCartCheckout() {
  if (!me) { go('#/register?role=user&from=checkout&next=' + encodeURIComponent('#/cart?checkout=1')); return; }
  loading();
  const groups = (await cartGroups()).filter((g) => !g.problem && g.lines.some((l) => l.qty));
  const t = cartTotals(groups);
  if (!t.count) { go('#/cart'); return; }
  if (groups.some((g) => groupAttMissing(g))) { toast('Please complete the attendee details for every ticket', true); go('#/cart'); return; }
  // paying through WooCommerce, or free tickets: there's no separate checkout page any more, the cart continues straight on
  if (t.total <= 0 || payProvider() === 'woocommerce') { go('#/cart?checkout=1'); return; }
  const body = checkoutBody(groups);
  const woo = false;
  $app.innerHTML = `
    <div class="checkout-steps"><span class="done">1 · Tickets ✓</span><span class="done">2 · Attendees ✓</span><span class="done">3 · Cart ✓</span><span class="on">4 · Checkout</span></div>
    <div class="section-head"><div><a href="#/cart" class="small">← Back to cart</a><h1>Checkout</h1><div class="muted">Signed in as <strong>${esc(me.name)}</strong> (${esc(me.email)}) · your tickets will be saved to <a href="#/tickets">My Dashboard</a></div></div></div>
    <div class="checkout-layout">
      <div class="panel">
        ${cartHoldHtml()}
        ${errBox('coErr')}
        <form id="ccForm">
          <div id="ccPayBox"><h3>💳 Payment</h3>${paymentFieldsHtml()}</div>
          <div id="ccFreeBox" class="hidden"><h3>🎁 No payment needed</h3><p class="muted">Your coupon covers the tickets. Confirm to get them.</p></div>
          ${META.captcha?.checkout ? '<div class="captcha-box" id="ccCaptcha"></div>' : ''}
          <button class="btn btn-primary btn-block btn-lg" id="ccPay" ${t.total > 0 && payProvider() === 'none' ? 'disabled' : ''}>${t.total > 0 ? payButtonText(t.total) : 'Get my free tickets'}</button>
          <p class="muted small" style="text-align:center;margin:10px 0 0">Each attendee gets their QR ticket by email, and every ticket is saved in your dashboard.</p>
        </form>
      </div>
      <aside class="panel checkout-summary">
        <h3 style="margin-top:0">🛒 ${t.count} ticket${t.count === 1 ? '' : 's'} · ${groups.length} event${groups.length === 1 ? '' : 's'}</h3>
        <div class="summary">
          ${groups.map((g) => `<div class="cart-sum-ev"><strong>${esc(g.ev.title)}</strong><span class="muted small">${esc(fmtLong(g.ev.startsAt))}</span></div>${g.lines.filter((l) => l.qty).map((l) => `<div><span>${l.qty} × ${esc(l.t.name)}</span><span>${l.unit ? money(l.unit * l.qty) : 'Free'}</span></div><div class="att-sum">${(g.att[l.t.id] || []).slice(0, l.qty).map((a) => `👤 ${esc(a.first)} ${esc(a.last)}`).join('<br>')}</div>`).join('')}${(g.extras || []).map((x) => `<div><span>🛍️ ${esc(extraText({ qty: x.qty, name: x.a.name, choiceLabel: x.a.choiceLabel, choice: x.choice }))}</span><span>${x.a.price ? money(x.a.price * x.qty) : 'Free'}</span></div>`).join('')}`).join('')}
          <div id="ccDiscRow" class="hidden"><span class="muted">Coupon <span id="ccDiscCode"></span></span><span id="ccDisc"></span></div>
          <div><span class="muted">Service fees</span><span>${money(t.fees)}</span></div>
          <div class="total"><span>Total</span><span id="ccTotal">${money(t.total)}</span></div>
        </div>
        <div class="cpn-apply"><label for="ccCoupon">Have a coupon?</label><div class="cpn-apply-row"><input id="ccCoupon" placeholder="Coupon code" maxlength="30" autocomplete="off" /><button type="button" class="btn btn-ghost btn-sm" id="ccCouponGo">Apply</button></div><div class="small" id="ccCouponMsg" aria-live="polite"></div></div>
        <a class="btn btn-ghost btn-block btn-sm" style="margin-top:12px" href="#/cart">✏️ Edit cart &amp; attendees</a>
      </aside>
    </div>
    ${secureCheckoutHtml()}`;
  const cap = META.captcha?.checkout ? Captcha.mount(document.getElementById('ccCaptcha')) : null;
  const form = document.getElementById('ccForm');
  // coupon: checked by the server, which also applies it again when the order is placed
  let coupon = null;
  const showCoupon = () => {
    const d = coupon ? coupon.discount : 0, tot = Math.max(0, round2(t.total - d));
    document.getElementById('ccDiscRow').classList.toggle('hidden', !d);
    document.getElementById('ccDiscCode').textContent = coupon ? coupon.code : '';
    document.getElementById('ccDisc').textContent = '−' + money(d);
    document.getElementById('ccTotal').textContent = money(tot);
    document.getElementById('ccPayBox').classList.toggle('hidden', tot <= 0);
    document.getElementById('ccFreeBox').classList.toggle('hidden', tot > 0);
    document.querySelectorAll('#ccPayBox input').forEach((i) => { i.required = tot > 0 && i.dataset.req !== '0'; });
    const pb = document.getElementById('ccPay');
    pb.textContent = tot > 0 ? payButtonText(tot) : 'Get my tickets';
    if (tot <= 0) pb.disabled = false; else if (payProvider() === 'none') pb.disabled = true;
  };
  const applyCoupon = async () => {
    const inp = document.getElementById('ccCoupon'), msg = document.getElementById('ccCouponMsg'), b = document.getElementById('ccCouponGo');
    const code = inp.value.trim();
    if (coupon && (!code || code.toUpperCase() === coupon.code)) { coupon = null; inp.value = ''; b.textContent = 'Apply'; msg.textContent = ''; showCoupon(); return; }
    if (!code) { msg.textContent = 'Enter a coupon code'; msg.style.color = '#c62828'; return; }
    b.disabled = true;
    try {
      const r = await api('/api/coupons/check', { method: 'POST', body: { code, carts: body.carts } });
      coupon = r; inp.value = r.code; b.textContent = 'Remove';
      msg.style.color = '#3e7f22'; msg.textContent = `✓ ${r.label}: you save ${money(r.discount)}`;
    } catch (err) { coupon = null; msg.style.color = '#c62828'; msg.textContent = err.message; }
    b.disabled = false; showCoupon();
  };
  document.getElementById('ccCouponGo').onclick = applyCoupon;
  document.getElementById('ccCoupon').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); applyCoupon(); } };
  document.querySelectorAll('#ccPayBox input').forEach((i) => { if (!i.required) i.dataset.req = '0'; });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const captcha = cap ? cap.token() : '';
    if (cap && !captcha) { showErr('coErr', 'Please tick "I\'m not a robot" to complete your purchase.'); return; }
    const btn = document.getElementById('ccPay'); btn.disabled = true; btn.textContent = 'Processing…';
    try {
      if (woo) {
        btn.textContent = 'Opening secure checkout…';
        await wooCheckout({ ...body, captcha });
        return;
      }
      const r = await api('/api/cart/checkout', { method: 'POST', body: {
        ...body, payment: { cardHolder: f.cardHolder, cardNumber: f.cardNumber, expiry: f.expiry, cvc: f.cvc }, captcha, ...(coupon ? { coupon: coupon.code } : {}),
      } });
      cartSave({});
      sessionStorage.removeItem('tj_cart');
      showCartDone(r);
    } catch (err) { showErr('coErr', err.message); btn.disabled = false; btn.textContent = 'Try again'; if (cap) cap.reset(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  };
  // paying through WooCommerce with no robot check: continue straight to the store's secure payment page
  if (woo && !cap) { const b = document.getElementById('ccPay'); if (b) b.textContent = 'Taking you to secure payment…'; form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); }
}

// ---------- checkout page (account required) ----------
// Old single-event checkout links: tickets now go event page → attendees → cart → checkout.
async function pageCheckout(id) {
  go(cartLoad()[id] ? '#/cart' : '#/event/' + id);
}

// ---------- log in & security helpers ----------
const minPw = () => (META.security && META.security.minPassword) || 8;
const resetAllowed = () => !META.security || META.security.allowReset !== false;
const forgotUrl = () => (window.TJ_CONFIG && TJ_CONFIG.lostPassword) || '#/forgot';
const durText = (min) => (min % 1440 === 0 ? `${min / 1440} day${min === 1440 ? '' : 's'}` : min % 60 === 0 ? `${min / 60} hour${min === 60 ? '' : 's'}` : `${min} minute${min === 1 ? "" : "s"}`);
const homeFor = (u) => ({ organizer: '#/dashboard', admin: '#/admin', scanner: '#/scan' }[u.role] || '#/tickets');

function pageLogin(params) {
  const next = params.get('next') || '';
  const reason = params.get('reason');
  $app.innerHTML = `
    <div class="form-page"><div class="form-card">
      <h1 class="display" style="font-size:2rem">Welcome back</h1>
      <p class="muted">${params.get('from') === 'checkout' ? 'Log in to finish checking out — your tickets are still selected.' : 'Log in to buy tickets or manage your events.'}</p>
      ${reason === 'idle' ? `<div class="notice">🔒 You were logged out after ${esc(durText((META.security && META.security.idleMinutes) || 0))} with no activity. Please log in again.</div>` : ''}
      ${errBox('loginErr')}
      <form id="loginForm">
        <div class="field"><label>Email or username</label><input name="email" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required /></div>
        <div class="field"><label>Password</label><input name="password" type="password" autocomplete="current-password" required /></div>
        ${resetAllowed() ? `<p class="small forgot-row"><a class="forgot-link" href="${esc(forgotUrl())}">Forgot your password?</a></p>` : ''}
        <button class="btn btn-primary btn-block">Log In</button>
      </form>
      <p class="muted small" style="text-align:center;margin-top:16px">New to TicketJunkies? <a href="#/register?role=user${params.get('from') === 'checkout' ? '&from=checkout' : ''}${next ? '&next=' + encodeURIComponent(next) : ''}">Create a free account</a></p>
    </div></div>`;
  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const { user } = await api('/api/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      me = user; toast(`Welcome back, ${user.name.split(' ')[0]}!`);
      // Admins → Admin Panel, organizers → Organizer Dashboard, attendees → My Ticket Dashboard.
      // Only a purchase in progress (checkout, cart, an order or ticket link) returns to where the person was.
      go(next && /^#\/(checkout|cart|order|t|print|create)[/?]/.test(next + '/') ? next : homeFor(user));
    } catch (err) { showErr('loginErr', err.message); }
  };
}

function pageForgot() {
  if (!resetAllowed()) { $app.innerHTML = '<div class="empty"><div class="big">🔒</div><h2>Password resets are turned off</h2><p class="muted">Please contact support for help with your account.</p><a class="btn btn-primary" href="#/login">Back to log in</a></div>'; return; }
  $app.innerHTML = `
    <div class="form-page"><div class="form-card" id="forgotCard">
      <h1 class="display" style="font-size:2rem">Forgot your password?</h1>
      <p class="muted">Enter the email you use for TicketJunkies and we'll send you a link to choose a new password.</p>
      ${errBox('fErr')}
      <form id="forgotForm">
        <div class="field"><label>Email</label><input name="email" type="email" autocomplete="email" required /></div>
        <button class="btn btn-primary btn-block">Email me a reset link</button>
      </form>
      <p class="muted small" style="text-align:center;margin-top:16px"><a href="#/login">Back to log in</a></p>
    </div></div>`;
  document.getElementById('forgotForm').onsubmit = async (e) => {
    e.preventDefault();
    const email = e.target.email.value.trim();
    try {
      const r = await api('/api/auth/forgot', { method: 'POST', body: { email } });
      document.getElementById('forgotCard').innerHTML = `<h1 class="display" style="font-size:2rem">📧 Check your email</h1><p>If there's a TicketJunkies account for <strong>${esc(email)}</strong>, we've sent it a link to choose a new password. The link works for <strong>${esc(r.valid)}</strong>.</p><p class="muted small">Can't find it? Check your spam or junk folder.</p><a class="btn btn-ghost btn-block" href="#/login">Back to log in</a>`;
    } catch (err) { showErr('fErr', err.message); }
  };
}

function pageReset(params) {
  const token = params.get('token') || '';
  $app.innerHTML = `
    <div class="form-page"><div class="form-card">
      <h1 class="display" style="font-size:2rem">Choose a new password</h1>
      <p class="muted">Pick a password you don't use anywhere else.</p>
      ${errBox('rErr')}
      <form id="resetForm">
        <div class="field"><label>New password</label><input name="password" type="password" autocomplete="new-password" minlength="${minPw()}" required /><span class="muted small">At least ${minPw()} characters.</span></div>
        <div class="field"><label>Type it again</label><input name="confirm" type="password" autocomplete="new-password" minlength="${minPw()}" required /></div>
        <button class="btn btn-primary btn-block">Save new password</button>
      </form>
      <p class="muted small" style="text-align:center;margin-top:16px">Link expired? <a href="#/forgot">Ask for a new one</a></p>
    </div></div>`;
  document.getElementById('resetForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.password.value !== f.confirm.value) return showErr('rErr', "The two passwords don't match");
    try {
      const { user } = await api('/api/auth/reset', { method: 'POST', body: { token, password: f.password.value } });
      me = user; renderNav(); toast("Password changed. You're logged in.");
      go(homeFor(user));
    } catch (err) { showErr('rErr', err.message); }
  };
}

function pageRegister(params) {
  let role = ['organizer', 'promoter'].includes(params.get('role')) ? 'organizer' : 'user';
  const next = params.get('next') || '';
  $app.innerHTML = `
    <div class="form-page signup"><div class="form-card">
      <h1 class="display" style="font-size:2rem">Create your account</h1>
      ${params.get('from') === 'checkout' ? '<div class="notice gate-notice">🎟️ <strong>Almost there!</strong> Create your free attendee account to finish checking out. Your tickets are still selected, and every purchase will be saved in your personal ticket dashboard.</div>' : '<p class="muted">Choose how you\'ll use TicketJunkies.</p>'}
      ${errBox('regErr')}
      <form id="regForm">
        <div class="role-pick">
          <label class="role-opt" data-role="user"><input type="radio" name="role" value="user" /><div class="ico">🎟️</div><strong>Attendee</strong><span class="small">Discover events & buy tickets</span></label>
          <label class="role-opt" data-role="organizer"><input type="radio" name="role" value="organizer" /><div class="ico">📣</div><strong>Organizer</strong><span class="small">Create events & sell tickets</span></label>
        </div>
        <p class="muted small req-note">All fields marked <span class="req">*</span> are required.</p>
        <div class="signup-grid">
        <div class="field"><label>Full name <span class="req">*</span></label><input name="name" autocomplete="name" required /></div>
        <div class="field"><label>Mobile number <span class="req">*</span> <span class="muted small">(for ticket texts)</span></label><input name="phone" type="tel" autocomplete="tel" placeholder="242-555-1234" required /></div>
        <div class="field hidden" id="orgField"><label>Organizer name <span class="req">*</span></label><input name="organization" placeholder="e.g. Junkie Nights Entertainment" /><span class="muted small">Your company or brand name. It shows on your event pages and in the Admin Panel.</span></div>
        <div class="field"><label>Email <span class="req">*</span></label><input name="email" type="email" autocomplete="email" required /></div>
        <div class="field"><label>Password <span class="req">*</span></label><input name="password" type="password" autocomplete="new-password" minlength="${minPw()}" required /><span class="muted small">At least ${minPw()} characters.</span></div>
        </div>
        ${META.captcha?.register ? '<div class="captcha-box" id="regCaptcha"></div>' : ''}
        <button class="btn btn-primary btn-block" id="regBtn">Create account</button>
        ${params.get('from') === 'checkout' ? '<p class="muted small" style="text-align:center;margin:10px 0 0">Next: you\'ll go straight back to checkout.</p>' : ''}
      </form>
      <p class="muted small" style="text-align:center;margin-top:16px">Already have an account? <a href="#/login?${params.get('from') === 'checkout' ? 'from=checkout&' : ''}${next ? 'next=' + encodeURIComponent(next) : ''}">Log in</a></p>
    </div></div>`;
  const setRole = (r) => {
    role = r;
    document.querySelectorAll('.role-opt').forEach((el) => { el.classList.toggle('selected', el.dataset.role === r); el.querySelector('input').checked = el.dataset.role === r; });
    document.getElementById('orgField').classList.toggle('hidden', r !== 'organizer');
    document.querySelector('#orgField input').required = r === 'organizer';
    document.getElementById('regBtn').textContent = r === 'organizer' ? 'Create organizer account' : 'Create account';
  };
  document.querySelectorAll('.role-opt').forEach((el) => (el.onclick = () => setRole(el.dataset.role)));
  setRole(role);
  const cap = META.captcha?.register ? Captcha.mount(document.getElementById('regCaptcha')) : null;
  document.getElementById('regForm').onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target)); body.role = role;
    delete body['g-recaptcha-response'];
    body.captcha = cap ? cap.token() : '';
    if (cap && !body.captcha) { showErr('regErr', 'Please tick "I\'m not a robot" to create your account.'); return; }
    const btn = document.getElementById('regBtn'); btn.disabled = true;
    try {
      const { user } = await api('/api/auth/register', { method: 'POST', body });
      me = user; toast(`Welcome to TicketJunkies, ${user.name.split(' ')[0]}!`);
      go(next || (user.role === 'organizer' ? '#/create' : '#/tickets'));
    } catch (err) { showErr('regErr', err.message); btn.disabled = false; if (cap) cap.reset(); }
  };
}

const stub = (t, ev) => `
  <div class="stub">
    <div class="stub-left">${esc(t.tierName)}</div>
    <div class="stub-right">
      <div class="muted small">${esc(ev?.title || '')}</div>
      <div class="code">${esc(t.code)}</div>
      ${t.seat && t.seatId ? `<div class="stub-seat">🪑 ${esc(t.seat)}</div>` : ''}
      ${t.checkedIn ? '<div class="checked">✓ Checked in</div>' : ''}
    </div>
    <a class="stub-qr-link" href="${TJ.rest}qr/${esc(t.code)}.png" download="${esc(t.code)}.png" title="Download this QR code as an image"><img class="stub-qr" loading="lazy" decoding="async" src="${TJ.rest}qr/${esc(t.code)}.svg" alt="QR code ${esc(t.code)}" /><span>⬇ QR</span></a>
  </div>`;

function orderBlock(o) {
  const ev = o.event || { title: 'Event removed', category: '' };
  return `<div class="order">
    <div class="order-head">
      <a href="#/event/${esc(ev.id || '')}">${cover(ev)}</a>
      <div style="flex:1">
        <div class="card-date">${ev.startsAt ? esc(fmtLong(ev.startsAt)) : ''}</div>
        <h3 style="margin:2px 0">${esc(ev.title)}</h3>
        <div class="muted small">${ev.format === 'virtual' ? '🖥️ Online event' : esc([ev.venue, ev.city].filter(Boolean).join(' · '))}</div>
        ${ev.format === 'virtual' && ev.onlineUrl && o.status !== 'refunded' && ev.status !== 'cancelled' ? `<a class="btn btn-green btn-sm join-btn" href="${esc(ev.onlineUrl)}" target="_blank" rel="noopener">🖥️ Join online</a>` : ''}
        ${ev.status === 'cancelled' ? '<span class="badge cancelled">Event cancelled</span>' : ''}
        ${o.status === 'refunded' ? '<span class="badge cancelled">Refunded — tickets void</span>' : ''}
      </div>
      <div style="text-align:right">
        <div class="price">${o.comp ? '🎁 Complimentary' : money(o.total)}</div>
        <div class="muted small">Order ${esc(o.id.slice(-8).toUpperCase())}</div>
        <div class="muted small">${o.cardLast4 ? esc(o.cardBrand || 'Card') + ' •••• ' + esc(o.cardLast4) : o.comp ? `From ${esc(o.issuedBy || 'the organizer')}` : 'Free'}</div>
      </div>
    </div>
    ${ev.startsAt && ev.status !== 'cancelled' && o.status !== 'refunded' && new Date(ev.endsAt || ev.startsAt) > new Date() ? `<div class="order-cd">${countdownHtml(ev, 'card', clockStyle('ticket'))}</div>` : ''}
    <div class="stubs">${o.tickets.map((t) => stub(t, ev)).join('')}</div>
    ${(o.extras || []).length ? `<div class="order-extras"><strong>🛍️ Products in this order</strong><ul>${o.extras.map((x) => `<li><span>${esc(extraText(x))}</span><span>${x.price ? money(x.price * x.qty) : 'Free'}</span></li>`).join('')}</ul></div>` : ''}
    ${o.status !== 'refunded' ? `<div class="order-actions">
      <span class="muted small">Didn't get your email or text?</span>
      <a class="btn btn-blue btn-sm" href="${TJ.rest}orders/${esc(o.id)}/tickets.pdf?_wpnonce=${TJ.nonce}" download>⬇ Download tickets (PDF)</a>
      <button type="button" class="btn btn-ghost btn-sm" data-resend="email" data-order="${esc(o.id)}">📧 Resend email</button>
      ${o.buyerPhone ? `<button type="button" class="btn btn-ghost btn-sm" data-resend="sms" data-order="${esc(o.id)}">📱 Resend text</button>` : ''}
      <a class="btn btn-ghost btn-sm" href="#/t/${esc(o.id)}/${esc(o.key)}">🔗 Full-screen tickets</a>
    </div>` : ''}
  </div>`;
}
function bindOrderActions() {
  $app.querySelectorAll('[data-resend]').forEach((b) => (b.onclick = async () => {
    const label = b.textContent; b.disabled = true; b.textContent = 'Sending…';
    try {
      const r = await api(`/api/orders/${encodeURIComponent(b.dataset.order)}/resend`, { method: 'POST', body: { channel: b.dataset.resend } });
      toast(b.dataset.resend === 'sms' ? `📱 Tickets texted to ${r.sentTo.sms}` : `📧 Tickets emailed to ${r.sentTo.email}`);
      b.textContent = '✓ Sent';
      setTimeout(() => { b.disabled = false; b.textContent = label; }, 8000);
    } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = label; }
  }));
}

async function pageOrder(id) {
  loading();
  const { order } = await api('/api/orders/' + encodeURIComponent(id));
  $app.innerHTML = `
    <div class="confirm-hero">
      <div class="big">🎉</div>
      <h1 class="display" style="font-size:2.2rem">You're going!</h1>
      <p class="muted">${order.tickets.length} ticket${order.tickets.length > 1 ? 's' : ''} for <strong>${esc(order.event?.title)}</strong>. Show your ticket code at the door.<br/>Your tickets are saved in <strong>My Dashboard</strong> — download them any time.</p>
      <a class="btn btn-blue" href="#/tickets">Go to My Dashboard</a> <a class="btn btn-primary" href="${TJ.rest}orders/${esc(order.id)}/tickets.pdf?_wpnonce=${TJ.nonce}" download>⬇ Download tickets (PDF)</a> <a class="btn btn-ghost" href="#/">Find more events</a>
      ${order.event ? `<div class="going-share"><strong>📣 Tell your friends you're going!</strong><div class="quick-share" style="justify-content:center">${quickShareHtml(order.event, true)}</div></div>` : ''}
    </div>
    ${orderBlock(order)}`;
  bindOrderActions();
  if (order.event) bindQuickShare($app, order.event, true);
}

async function pageTickets() {
  loading();
  const { orders } = await api('/api/orders');
  const now = new Date();
  const upcoming = orders.filter((o) => o.event && new Date(o.event.startsAt) >= now);
  const past = orders.filter((o) => !o.event || new Date(o.event.startsAt) < now);
  const active = orders.filter((o) => o.status !== 'refunded');
  const ticketCount = active.reduce((a, o) => a + o.tickets.length, 0);
  const spent = active.reduce((a, o) => a + (o.total || 0), 0);
  const nextUp = upcoming.filter((o) => o.status !== 'refunded').sort((a, b) => new Date(a.event.startsAt) - new Date(b.event.startsAt))[0];
  const history = orders.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  $app.innerHTML = `
    <div class="section-head"><div><h1>🎟️ My Ticket Dashboard</h1><div class="muted">Hi ${esc(me.name.split(' ')[0])} — every ticket you buy is saved here.</div></div><a class="btn btn-primary" href="#/">Find events</a></div>
    ${orders.length ? `<div class="stats">
      <div class="stat"><div class="muted small">Upcoming events</div><div class="num">${new Set(upcoming.filter((o) => o.status !== 'refunded').map((o) => o.event.id)).size}</div>${nextUp ? `<div class="muted small">Next: ${esc(nextUp.event.title)} · ${esc(fmtShort(nextUp.event.startsAt))}</div>` : ''}</div>
      <div class="stat"><div class="muted small">Tickets</div><div class="num">${ticketCount}</div><div class="muted small">${active.length} order${active.length === 1 ? '' : 's'}</div></div>
      <div class="stat"><div class="muted small">Total spent</div><div class="num">${money(spent)}</div><div class="muted small">incl. service fees</div></div>
      <div class="stat"><div class="muted small">Events attended</div><div class="num">${new Set(past.filter((o) => o.status !== 'refunded' && o.tickets.some((t) => t.checkedIn)).map((o) => o.event?.id)).size}</div><div class="muted small">checked in at the door</div></div>
    </div>` : ''}
    ${!orders.length ? `<div class="empty"><div class="big">🎟️</div><h2>No tickets yet</h2><p class="muted">When you buy tickets, they'll show up here.</p><a class="btn btn-primary" href="#/">Browse events</a></div>` : ''}
    ${upcoming.length ? `<h2 style="margin:10px 0 14px">Upcoming</h2>${upcoming.map(orderBlock).join('')}` : ''}
    ${past.length ? `<h2 style="margin:24px 0 14px">Past</h2>${past.map(orderBlock).join('')}` : ''}
    ${history.length ? `<h2 style="margin:28px 0 14px">🧾 Purchase history</h2>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Order #</th><th>Event</th><th>Tickets</th><th>Paid with</th><th>Total</th><th>Status</th></tr></thead><tbody>
      ${history.map((o) => `<tr>
        <td class="small">${esc(fmtShort(o.createdAt))}</td>
        <td class="code" style="font-size:.85rem">${esc(o.id.slice(-8).toUpperCase())}</td>
        <td>${o.event ? `<a href="#/event/${esc(o.event.id)}">${esc(o.event.title)}</a><div class="muted small">${esc(fmtShort(o.event.startsAt))}</div>` : '<span class="muted">Event removed</span>'}</td>
        <td>${o.items.map((i) => `${i.qty}× ${esc(i.tierName)}`).join(', ')}${(o.extras || []).length ? `<div class="muted small">🛍️ ${esc(o.extras.map(extraText).join(', '))}</div>` : ''}</td>
        <td class="small">${o.cardLast4 ? `${esc(o.cardBrand || 'Card')} •••• ${esc(o.cardLast4)}` : o.comp ? '🎁 Complimentary' : 'Free'}</td>
        <td><strong>${o.comp ? '$0.00' : money(o.total)}</strong></td>
        <td>${o.status === 'refunded' ? '<span class="badge cancelled">Refunded</span>' : o.comp ? '<span class="badge comp">🎁 Comp</span>' : '<span class="badge published">Paid</span>'}</td>
      </tr>`).join('')}
    </tbody></table></div>` : ''}`;
  bindOrderActions();
  warmTicketsOffline();
}

// Admin: move an event (all dates of a recurring series) to another organizer account
let assignOrgList = null;
async function openAssignOrg(ev, done) {
  document.getElementById('assignOrgModal')?.remove();
  if (!assignOrgList) {
    const [o1, o2] = await Promise.all([api('/api/admin/users?role=organizer'), api('/api/admin/users?role=admin')].map((p) => p.catch(() => ({ users: [] }))));
    assignOrgList = [...o1.users, ...o2.users].filter((x) => !x.suspended).sort((a, b) => (a.organization || a.name).localeCompare(b.organization || b.name));
  }
  const cur = assignOrgList.find((x) => x.id == ev.organizerId);
  const opts = assignOrgList.filter((x) => x.id != ev.organizerId)
    .map((x) => `<option value="${esc(x.id)}">${esc(x.organization || x.name)}${x.organization ? ` (${esc(x.name)})` : ''}${x.role === 'admin' ? ' · admin' : ''} · ${esc(x.email)}</option>`).join('');
  const wrap = document.createElement('div');
  wrap.id = 'assignOrgModal'; wrap.className = 'modal-backdrop tj-root';
  wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Assign organizer">
    <div class="modal-head"><h3>👥 Assign organizer</h3><button class="modal-x" aria-label="Close">×</button></div>
    <p style="margin:0 0 4px"><strong>${esc(ev.title)}</strong></p>
    <p class="muted small" style="margin:0 0 14px">Now with: <strong>${esc(cur ? (cur.organization || cur.name) : (ev.organizer || '—'))}</strong>${ev.seriesId ? ' · all dates of this recurring event move together' : ''}</p>
    ${opts ? `<div class="field"><label for="assignOrgSel">New organizer</label><select id="assignOrgSel"><option value="">Choose an organizer account…</option>${opts}</select></div>
    <p class="muted small">They will see it on their <strong>My Events</strong> and manage it, its sales and check-in from now on. Both organizers get an email.</p>
    <div class="actions" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn btn-ghost" data-x>Cancel</button><button type="button" class="btn btn-primary" id="assignOrgGo">Assign</button></div>`
    : '<p class="muted">There are no other organizer accounts yet. Create one in <a href="#/admin/users">Users</a> first.</p>'}
  </div>`;
  tjFloat().appendChild(wrap);
  const close = () => wrap.remove();
  wrap.onclick = (e) => { if (e.target === wrap || e.target.closest('.modal-x,[data-x]')) close(); };
  const go2 = wrap.querySelector('#assignOrgGo');
  if (!go2) return;
  wrap.querySelector('#assignOrgSel').focus();
  go2.onclick = async () => {
    const sel = wrap.querySelector('#assignOrgSel');
    if (!sel.value) { toast('Choose an organizer first', true); sel.focus(); return; }
    go2.disabled = true; go2.textContent = 'Assigning…';
    try {
      const r = await api('/api/admin/events/' + encodeURIComponent(ev.id) + '/assign', { method: 'POST', body: { organizerId: sel.value } });
      close(); toast(`✓ "${ev.title}" now shows on ${r.organizer.name}'s My Events${r.moved > 1 ? ` (${r.moved} dates)` : ''}`);
      if (done) done();
    } catch (err) { toast(err.message, true); go2.disabled = false; go2.textContent = 'Assign'; }
  };
}
const assignOrgBtn = (e, ownerId) => `<button type="button" class="btn btn-ghost btn-sm" data-assignorg="${esc(e.id)}" data-owner="${esc(ownerId)}" data-title="${esc(e.title)}" data-series="${e.seriesId ? esc(e.seriesId) : ''}" data-org="${esc(e.organizer || '')}">👥 Assign organizer</button>`;
const bindAssignOrg = (root, done) => root.querySelectorAll('[data-assignorg]').forEach((b) => (b.onclick = () => openAssignOrg({ id: b.dataset.assignorg, organizerId: b.dataset.owner, title: b.dataset.title, seriesId: b.dataset.series, organizer: b.dataset.org }, done)));
async function pageDashboard() {
  loading();
  const { events } = await api('/api/organizer/events');
  const sum = (k) => events.reduce((a, e) => a + e.stats[k], 0);
  const rows = events.map((e) => {
    const pct = e.stats.capacity ? Math.round((e.stats.sold / e.stats.capacity) * 100) : 0;
    return `<tr>
      <td><a href="#/event/${esc(e.id)}"><strong>${esc(e.title)}</strong></a><div class="muted small">${esc(fmtShort(e.startsAt))} · ${esc(e.venue)}</div></td>
      <td><span class="badge ${esc(e.status)}">${esc(e.status)}</span></td>
      <td>${e.stats.sold} / ${e.stats.capacity}<div class="progress"><div style="width:${pct}%"></div></div></td>
      <td><strong>${money(e.stats.revenue)}</strong></td>
      <td><div class="actions">
        <a class="btn btn-ghost btn-sm" href="#/edit/${esc(e.id)}">Edit</a>
        <a class="btn btn-ghost btn-sm" href="#/attendees/${esc(e.id)}">Attendees</a>
                ${e.rsvp ? `<a class="btn btn-ghost btn-sm" href="#/rsvps/${esc(e.id)}">📩 RSVPs${e.rsvp.replies !== undefined ? ` (${e.rsvp.replies})` : ''}</a>` : ''}
        ${e.status !== 'draft' ? `<a class="btn btn-ghost btn-sm" href="#/campaigns?event=${esc(e.id)}">✉️ Email guests</a>` : ''}
        ${e.status !== 'cancelled' ? `<a class="btn btn-ghost btn-sm" href="#/coupons?event=${esc(e.id)}">🏷️ Coupons</a>` : ''}
        ${e.status !== 'cancelled' && new Date(e.endsAt || e.startsAt) > new Date() ? `<a class="btn btn-ghost btn-sm" href="#/print?event=${esc(e.id)}">🖨️ Printed tickets</a>` : ''}
        ${e.status === 'published' ? `<button class="btn btn-ghost btn-sm" data-share="${esc(e.id)}" title="${e.stats.shareViews} visits from shared links">${SHARE_ICON} Share</button>` : ''}
        ${e.status === 'draft' ? `<button class="btn btn-green btn-sm" data-pub="${esc(e.id)}">Publish</button>` : ''}
        ${e.status === 'published' ? `<button class="btn btn-ghost btn-sm" data-unpub="${esc(e.id)}">Unpublish</button>` : ''}
        ${me.role === 'admin' && e.status !== 'cancelled' ? assignOrgBtn(e, me.id) : ''}
        ${e.status !== 'cancelled' ? `<button class="btn btn-danger btn-sm" data-del="${esc(e.id)}" data-sold="${e.stats.orders}">${e.stats.orders ? 'Cancel' : 'Delete'}</button>` : ''}
      </div></td></tr>`;
  }).join('');
  $app.innerHTML = `
    <a class="dash-scan" href="#/scan">
      <span class="ds-icon" aria-hidden="true">📷</span>
      <span class="ds-text"><strong>Door Scanner</strong><span>Scan tickets, see who's checked in and manage your guest list</span></span>
      <span class="ds-go" aria-hidden="true">→</span>
    </a>
    <a class="dash-scan dash-staff" href="#/scanners">
      <span class="ds-icon" aria-hidden="true">👥</span>
      <span class="ds-text"><strong>Door Scanner Staff</strong><span>Invite people who can only scan tickets at your door — for one event, selected events or all of them</span></span>
      <span class="ds-go" aria-hidden="true">→</span>
    </a>
    <a class="dash-scan dash-badges" href="#/badges">
      <span class="ds-icon" aria-hidden="true">🪪</span>
      <span class="ds-text"><strong>Staff Badges</strong><span>Make printable ID badges for your workers with their photo and role — each QR code scans in once at the door</span></span>
      <span class="ds-go" aria-hidden="true">→</span>
    </a>
    <a class="dash-scan dash-print" href="#/print">
      <span class="ds-icon" aria-hidden="true">🖨️</span>
      <span class="ds-text"><strong>Printed Tickets</strong><span>Order paper tickets for your event, each with its own QR code that scans once at the door</span></span>
      <span class="ds-go" aria-hidden="true">→</span>
    </a>
    <a class="dash-scan dash-mail" href="#/campaigns">
      <span class="ds-icon" aria-hidden="true">📣</span>
      <span class="ds-text"><strong>Email your guests</strong><span>Send or schedule emails to people who bought tickets to your events, and promote your next event</span></span>
      <span class="ds-go" aria-hidden="true">→</span>
    </a>
    <a class="dash-scan dash-coupon" href="#/coupons">
      <span class="ds-icon" aria-hidden="true">🏷️</span>
      <span class="ds-text"><strong>Coupon codes</strong><span>Make one discount code or a whole batch for your events, and share them</span></span>
      <span class="ds-go" aria-hidden="true">→</span>
    </a>
    <a class="dash-scan dash-payout" href="#/payouts">
      <span class="ds-icon" aria-hidden="true">💸</span>
      <span class="ds-text"><strong>Request a payout</strong><span>Ask for a payout of your ticket sales and see the status of your requests</span></span>
      <span class="ds-go" aria-hidden="true">→</span>
    </a>
    <div class="section-head"><div><h1>Organizer Dashboard</h1><div class="muted">${esc(me.organization || me.name)}</div></div><div class="actions"><a class="btn btn-ghost" href="#/reports">📈 Sales reports</a><a class="btn btn-primary" href="#/create">+ Create Event</a></div></div>
    <div class="stats">
      <div class="stat"><div class="muted small">Events</div><div class="num">${events.length}</div></div>
      <div class="stat"><div class="muted small">Tickets sold</div><div class="num">${sum('sold').toLocaleString()}</div></div>
      <div class="stat"><div class="muted small">Gross ticket sales</div><div class="num">${money(sum('revenue'))}</div></div>
      <div class="stat"><div class="muted small">Checked in</div><div class="num">${sum('checkedIn').toLocaleString()}</div></div>
    </div>
    ${events.length ? `<div class="table-wrap"><table><thead><tr><th>Event</th><th>Status</th><th>Sold</th><th>Revenue</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<div class="empty"><div class="big">📣</div><h2>Create your first event</h2><p class="muted">Set up your event page and ticket types in a few minutes.</p><a class="btn btn-primary" href="#/create">+ Create Event</a></div>`}`;
  const setStatus = async (id, status) => {
    try { await api('/api/events/' + id, { method: 'PUT', body: { status } }); toast(status === 'published' ? 'Event is live!' : 'Event unpublished'); pageDashboard(); }
    catch (e) { toast(e.message, true); }
  };
  $app.querySelectorAll('[data-pub]').forEach((b) => (b.onclick = () => setStatus(b.dataset.pub, 'published')));
  bindAssignOrg($app, () => pageDashboard());
  $app.querySelectorAll('[data-unpub]').forEach((b) => (b.onclick = () => setStatus(b.dataset.unpub, 'draft')));
  $app.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    const hasSales = b.dataset.sold !== '0';
    if (!confirm(hasSales ? 'This event has ticket sales. Cancel it? Ticket holders will see it as cancelled.' : 'Delete this event permanently?')) return;
    try { const r = await api('/api/events/' + b.dataset.del, { method: 'DELETE' }); toast(r.cancelled ? 'Event cancelled' : 'Event deleted'); pageDashboard(); }
    catch (e) { toast(e.message, true); }
  }));
}

// ---------- event page: "Register now" card and "Add to calendar" ----------
// ---------- assigned seating: seat list + seat map (same seat ids and labels as seating.mjs / class-tj-seating.php) ----------
const SEAT_LOOKS = [['chair', 'Chairs'], ['lounge', 'Lounge / sofa'], ['stool', 'Bar stools'], ['accessible', 'Wheelchair spaces']];
const TABLE_SHAPES = [['round', 'Round'], ['square', 'Square'], ['long', 'Long (banquet)']];
function seatRowLetter(i) { let s = ''; for (let n = i; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; }
const seatRowName = (sec, r) => (sec.rowNames && sec.rowNames[r - 1]) || seatRowLetter(r);
const seatTableName = (sec, t) => (sec.tableNames && sec.tableNames[t - 1]) || `Table ${t}`;
// ---------- Seat map board (designer + buyer pop-out): a 1000 × 625 board drawn as SVG ----------
const MAP_W = 1000, MAP_H = 625;
const SEAT_COLORS = ['#3e7f22', '#376eb8', '#eb742a', '#7a3fb0', '#c2185b', '#00897b', '#8d6e63', '#546e7a'];
const SEAT_FORMS = [['rect', '▦ Straight rows'], ['arc', '◠ Curved rows'], ['circle', '● Circle'], ['diamond', '◆ Diamond'], ['poly', '✏️ Drawn shape'], ['tables', '◯ Tables'], ['count', '#️⃣ Just a number of seats']];
// [type, menu name, text on the map, colour]
const MAP_OBJ_TYPES = [['stage', 'Stage', 'STAGE', '#22263a'], ['screen', 'Screen', 'SCREEN', '#22263a'], ['bar', 'Bar', 'BAR', '#7a3fb0'], ['dj', 'DJ booth', 'DJ', '#c2185b'], ['dance', 'Dance floor', 'DANCE FLOOR', '#376eb8'], ['door', 'Entrance', 'ENTRANCE', '#3e7f22'], ['restroom', 'Restrooms', 'RESTROOMS', '#546e7a'], ['food', 'Food & drinks', 'FOOD & DRINKS', '#eb742a'], ['label', 'Text label', 'LABEL', ''], ['shape', 'Shape', '', '#8d6e63'], ['ga', 'General admission area', 'GENERAL ADMISSION', '#3e7f22']];
const OBJ_SHAPES = [['rect', 'Rectangle'], ['round', 'Round / oval'], ['diamond', 'Diamond'], ['arc', 'Curved (stage)']];
const mapObjInfo = (t) => MAP_OBJ_TYPES.find((x) => x[0] === t) || MAP_OBJ_TYPES[MAP_OBJ_TYPES.length - 1];
const secColor = (sec, i) => sec.color || SEAT_COLORS[i % SEAT_COLORS.length];
const secFull = (sec) => [sec.zone, sec.name].filter(Boolean).join(' · ');
const seatRowLen = (sec, r) => (sec.rowSeats && sec.rowSeats[r - 1]) || sec.cols;
/** Seats in each row of a round or diamond shaped section that is `cols` seats wide and `rows` rows deep. */
function shapeRowSeats(form, rows, cols) {
  return Array.from({ length: rows }, (_, i) => {
    const dy = rows === 1 ? 0 : ((i + 0.5) / rows) * 2 - 1;
    const f = form === 'circle' ? Math.sqrt(Math.max(0, 1 - dy * dy)) : 1 - Math.abs(dy);
    return Math.max(1, Math.min(cols, Math.round(cols * f)));
  });
}
function pointInPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Seats that fit inside a drawn shape, row by row (front row first), `gap` apart. */
function polyFill(poly, gap) {
  if (!poly || poly.length < 3) return [];
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const rows = [];
  for (let k = 0; y0 + gap / 2 + k * gap <= y1 && rows.length < 80; k++) {
    const y = y0 + gap / 2 + k * gap, row = [];
    for (let j = 0; x0 + gap / 2 + j * gap <= x1 && row.length < 80; j++) { const x = x0 + gap / 2 + j * gap; if (pointInPoly(poly, x, y)) row.push([x, y]); }
    if (row.length) rows.push(row);
  }
  return rows;
}
const polyCenter = (poly) => [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length];
const rotPt = (x, y, cx, cy, deg) => { if (!deg) return [x, y]; const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]; };
/** Where a section goes when it was never placed: a tidy grid under the stage. */
function autoSpot(i, n) { const cols = Math.min(Math.max(n, 1), 3), col = i % cols, row = Math.floor(i / cols); return [Math.round((MAP_W * (col + 0.5)) / cols), Math.min(MAP_H - 80, 210 + row * 170)]; }
// every seat in "best seat first" order: { id, key, sec, label, short, look, blocked }
function seatList(seating) {
  const out = [];
  for (const sec of (seating && seating.sections) || []) {
    const names = sec.seatNames || {}, looks = sec.seatLooks || {}, bl = new Set(sec.blocked || []);
    const push = (key, group, n) => out.push({ id: `${sec.id}.${key}`, key, sec, tierId: sec.tierId || '', short: names[key] || String(n), look: looks[key] || sec.look || 'chair', blocked: bl.has(key), label: [sec.zone, sec.name, group, names[key] || `Seat ${n}`].filter(Boolean).join(' · ') });
    if (sec.layout === 'rows') { for (let r = 1; r <= sec.rows; r++) for (let c = 1; c <= seatRowLen(sec, r); c++) push(`r${r}c${c}`, `Row ${seatRowName(sec, r)}`, c); }
    else if (sec.layout === 'tables') { for (let t = 1; t <= sec.tables; t++) for (let s = 1; s <= sec.perTable; s++) push(`t${t}s${s}`, seatTableName(sec, t), s); }
    else for (let s = 1; s <= sec.count; s++) push(`s${s}`, '', s);
  }
  return out;
}
/** Seat positions of one section on the board (before its turn is applied), plus tables and row labels. */
function secGeom(sec, i, n) {
  const g = Number(sec.gap) || 16;
  const pts = new Map(), decor = [];
  let cx = sec.x, cy = sec.y;
  if (sec.layout === 'rows' && sec.form === 'poly' && sec.poly && sec.poly.length > 2) {
    const rows = polyFill(sec.poly, g);
    rows.forEach((row, r) => { row.forEach((p, c) => pts.set(`r${r + 1}c${c + 1}`, p)); decor.push({ k: 'rl', x: row[0][0] - g * 0.95, y: row[0][1], text: seatRowName(sec, r + 1) }); });
    [cx, cy] = polyCenter(sec.poly);
    return { cx, cy, rot: Number(sec.rot) || 0, pts, decor, g, poly: sec.poly };
  }
  if (cx === undefined || cy === undefined || cx === null || cy === null) [cx, cy] = autoSpot(i, n);
  const loc = new Map(), ldec = [];
  if (sec.layout === 'rows') {
    const rows = sec.rows || 1, cols = sec.cols || 1;
    if (sec.form === 'arc') {
      const span = ((Number(sec.curve) || 90) * Math.PI) / 180, R0 = Math.max(g * 1.5, ((cols - 1) * g) / span);
      for (let r = 1; r <= rows; r++) {
        const R = R0 + (r - 1) * g, len = seatRowLen(sec, r), step = g / R;
        for (let c = 1; c <= len; c++) { const f = (c - 1 - (len - 1) / 2) * step; loc.set(`r${r}c${c}`, [R * Math.sin(f), R * Math.cos(f) - R0]); }
        const f0 = (-(len - 1) / 2) * step - (0.95 * g) / R; ldec.push({ k: 'rl', x: R * Math.sin(f0), y: R * Math.cos(f0) - R0, text: seatRowName(sec, r) });
      }
    } else {
      for (let r = 1; r <= rows; r++) {
        const len = seatRowLen(sec, r), y = (r - 1) * g;
        for (let c = 1; c <= len; c++) loc.set(`r${r}c${c}`, [(c - 1 - (len - 1) / 2) * g, y]);
        ldec.push({ k: 'rl', x: (-(len - 1) / 2) * g - g * 0.95, y, text: seatRowName(sec, r) });
      }
    }
  } else if (sec.layout === 'tables') {
    const T = sec.tables || 1, per = sec.perTable || 1, shape = sec.shape || 'round', k = Math.ceil(Math.sqrt(T));
    let D, W, H, Sx, Sy;
    if (shape === 'long') { W = Math.ceil(per / 2) * g + g * 0.6; H = g * 1.3; Sx = W + g * 1.6; Sy = H + g * 2.6; }
    else { D = g * (1.2 + per * 0.2); W = H = D; Sx = Sy = D + g * 2.4; }
    for (let t = 1; t <= T; t++) {
      const tx = ((t - 1) % k) * Sx, ty = Math.floor((t - 1) / k) * Sy;
      ldec.push({ k: 'table', x: tx, y: ty, w: W, h: H, shape, text: seatTableName(sec, t) });
      for (let s = 1; s <= per; s++) {
        let p;
        if (shape === 'long') { const top = Math.ceil(per / 2), j = s <= top ? s - 1 : s - 1 - top, cnt = s <= top ? top : per - top; p = [tx + (j - (cnt - 1) / 2) * g, ty + (s <= top ? -1 : 1) * (H / 2 + g * 0.6)]; }
        else if (shape === 'square') { const side = W / 2 + g * 0.6, u = ((s - 0.5) / per) * 4, e = Math.floor(u), f = u - e, a = -side + f * side * 2; p = [[tx + a, ty - side], [tx + side, ty + a], [tx - a, ty + side], [tx - side, ty - a]][e % 4]; }
        else { const ang = ((s - 1) / per) * Math.PI * 2 - Math.PI / 2, R = D / 2 + g * 0.6; p = [tx + R * Math.cos(ang), ty + R * Math.sin(ang)]; }
        loc.set(`t${t}s${s}`, p);
      }
    }
  } else {
    const N = sec.count || 1, k = Math.ceil(Math.sqrt(N * 1.6));
    for (let s = 1; s <= N; s++) { const r = Math.floor((s - 1) / k), inRow = Math.min(k, N - r * k), c = (s - 1) % k; loc.set(`s${s}`, [(c - (inRow - 1) / 2) * g, r * g]); }
  }
  // centre the section on its spot
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of loc.values()) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (!Number.isFinite(x0)) { x0 = x1 = y0 = y1 = 0; }
  const ox = cx - (x0 + x1) / 2, oy = cy - (y0 + y1) / 2;
  for (const [key, [x, y]] of loc) pts.set(key, [x + ox, y + oy]);
  for (const d of ldec) decor.push({ ...d, x: d.x + ox, y: d.y + oy });
  return { cx, cy, rot: Number(sec.rot) || 0, pts, decor, g };
}
/** Box around a section on the board, turn included: [x0, y0, x1, y1]. */
function secBox(G, pad = 0) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { const [a, b] = rotPt(x, y, G.cx, G.cy, G.rot); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); };
  for (const [x, y] of G.pts.values()) add(x, y);
  for (const d of G.decor) if (d.k === 'table') { add(d.x - d.w / 2, d.y - d.h / 2); add(d.x + d.w / 2, d.y + d.h / 2); } else add(d.x, d.y);
  if (G.poly) for (const [x, y] of G.poly) add(x, y);
  if (!Number.isFinite(x0)) return [G.cx - 20, G.cy - 20, G.cx + 20, G.cy + 20];
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}
const svgN = (v) => Math.round(v * 10) / 10;
function mapObjSvg(ob, o) {
  const [, , def, color] = mapObjInfo(ob.type);
  const fill = ob.color || color, isLabel = ob.type === 'label';
  const { x, y, w, h } = ob;
  let shape;
  if (isLabel) shape = `<rect x="${svgN(x - w / 2)}" y="${svgN(y - h / 2)}" width="${svgN(w)}" height="${svgN(h)}" class="sp-obj-hit" />`;
  else if (ob.shape === 'round') shape = `<ellipse cx="${svgN(x)}" cy="${svgN(y)}" rx="${svgN(w / 2)}" ry="${svgN(h / 2)}" fill="${esc(fill)}" />`;
  else if (ob.shape === 'diamond') shape = `<polygon points="${svgN(x)},${svgN(y - h / 2)} ${svgN(x + w / 2)},${svgN(y)} ${svgN(x)},${svgN(y + h / 2)} ${svgN(x - w / 2)},${svgN(y)}" fill="${esc(fill)}" />`;
  else if (ob.shape === 'arc') shape = `<path d="M${svgN(x - w / 2)},${svgN(y - h / 2)} H${svgN(x + w / 2)} Q${svgN(x)},${svgN(y + h * 1.15)} ${svgN(x - w / 2)},${svgN(y - h / 2)} Z" fill="${esc(fill)}" />`;
  else shape = `<rect x="${svgN(x - w / 2)}" y="${svgN(y - h / 2)}" width="${svgN(w)}" height="${svgN(h)}" rx="8" fill="${esc(fill)}" />`;
  const text = ob.label || def;
  const fs = Math.max(9, Math.min(h * 0.38, 26, (w / Math.max(4, text.length)) * 1.5));
  const ty = ob.shape === 'arc' ? y - h * 0.08 : y;
  const sel = o.selObj === ob.id;
  return `<g class="sp-obj${sel ? ' sel' : ''}${isLabel ? ' sp-label' : ''}" ${o.edit ? `data-obj="${esc(ob.id)}"` : ''} transform="rotate(${svgN(ob.rot || 0)} ${svgN(x)} ${svgN(y)})">${shape}${text ? `<text x="${svgN(x)}" y="${svgN(ty)}" font-size="${svgN(fs)}">${esc(text)}</text>` : ''}${sel ? `<rect class="sp-rz" data-rz="${esc(ob.id)}" x="${svgN(x + w / 2 - 7)}" y="${svgN(y + h / 2 - 7)}" width="14" height="14" rx="3" />` : ''}</g>`;
}
/**
 * The seat map as SVG. o: { edit, sel, selObj, only (a section id: zoomed pop-out), overview (buyer: sections are buttons),
 * state(seat) → '' | taken | sold | mine | na | blocked, numbers (seat numbers on the seats), note(sec, seats) → text, draft (points being drawn) }
 */
function seatPlanSvg(seating, o = {}) {
  const secs = (seating && seating.sections) || [], map = (seating && seating.map) || {};
  const list = o.list || seatList(seating);
  const bySec = new Map();
  for (const s of list) { if (!bySec.has(s.sec.id)) bySec.set(s.sec.id, []); bySec.get(s.sec.id).push(s); }
  const geoms = secs.map((s, i) => secGeom(s, i, secs.length));
  let vb = [0, 0, MAP_W, MAP_H];
  if (o.only) {
    const gi = secs.findIndex((s) => s.id === o.only);
    if (gi >= 0) {
      const G = geoms[gi], [a, b, c, d] = secBox(G, G.g * 1.6);
      let w = Math.max(c - a, G.g * 8), h = Math.max(d - b, G.g * 5);
      const r = o.ratio || 1.45; if (w / h < r) w = h * r; else h = w / r;   // the shape of the space it is shown in
      vb = [(a + c) / 2 - w / 2, (b + d) / 2 - h / 2, w, h];
    }
  }
  const parts = [`<rect class="sp-bg" x="0" y="0" width="${MAP_W}" height="${MAP_H}" />`];
  if (map.bg) parts.push(`<image href="${esc(map.bg)}" x="0" y="0" width="${MAP_W}" height="${MAP_H}" preserveAspectRatio="xMidYMid meet" opacity="${Number(map.bgOpacity ?? 0.6)}" />`);
  if (!o.only) for (const ob of map.objects || []) if (ob.id !== o.selObj) parts.push(mapObjSvg(ob, o));
  secs.forEach((sec, i) => {
    if (o.only && sec.id !== o.only) return;
    const G = geoms[i], col = secColor(sec, i), seats = bySec.get(sec.id) || [], r = G.g * 0.38;
    const sel = o.sel === sec.id;
    let outline;
    if (G.poly) outline = `<polygon class="sp-out" points="${G.poly.map((p) => svgN(p[0]) + ',' + svgN(p[1])).join(' ')}" style="--c:${esc(col)}" />`;
    else {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of G.pts.values()) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      for (const d of G.decor) if (d.k === 'table') { x0 = Math.min(x0, d.x - d.w / 2); x1 = Math.max(x1, d.x + d.w / 2); y0 = Math.min(y0, d.y - d.h / 2); y1 = Math.max(y1, d.y + d.h / 2); }
      const p = G.g * 0.75;
      outline = Number.isFinite(x0) ? `<rect class="sp-out" x="${svgN(x0 - p)}" y="${svgN(y0 - p)}" width="${svgN(x1 - x0 + 2 * p)}" height="${svgN(y1 - y0 + 2 * p)}" rx="${svgN(G.g * 0.7)}" style="--c:${esc(col)}" />` : '';
    }
    const decor = G.decor.map((d) => {
      if (d.k === 'table') {
        const shp = d.shape === 'round' ? `<circle cx="${svgN(d.x)}" cy="${svgN(d.y)}" r="${svgN(d.w / 2)}" />` : `<rect x="${svgN(d.x - d.w / 2)}" y="${svgN(d.y - d.h / 2)}" width="${svgN(d.w)}" height="${svgN(d.h)}" rx="${svgN(G.g * 0.25)}" />`;
        return `<g class="sp-tbl">${shp}<text x="${svgN(d.x)}" y="${svgN(d.y)}" font-size="${svgN(Math.max(6, Math.min(G.g * 0.6, d.w / Math.max(3, d.text.length) * 1.5)))}">${esc(d.text)}</text></g>`;
      }
      return (o.numbers || o.edit) && !o.overview ? `<text class="sp-rl" x="${svgN(d.x)}" y="${svgN(d.y)}" font-size="${svgN(G.g * 0.55)}">${esc(d.text)}</text>` : '';
    }).join('');
    const dots = seats.map((s) => {
      const p = G.pts.get(s.key); if (!p) return '';
      const st = o.state ? o.state(s) : s.blocked ? 'blocked' : '';
      const cls = `sp-st lk-${esc(s.look)}${st ? ' ' + st : ''}${s.sec.seatNames && s.sec.seatNames[s.key] ? ' named' : ''}`;
      const shape = s.look === 'lounge' ? `<rect class="${cls}" x="${svgN(p[0] - r * 1.15)}" y="${svgN(p[1] - r * 0.9)}" width="${svgN(r * 2.3)}" height="${svgN(r * 1.8)}" rx="${svgN(r * 0.6)}"` : `<circle class="${cls}" cx="${svgN(p[0])}" cy="${svgN(p[1])}" r="${svgN(s.look === 'stool' ? r * 0.85 : r)}"`;
      if (o.overview) return shape + ' />';
      const lab = s.label + (st === 'taken' || st === 'sold' ? ' (taken)' : st === 'blocked' ? ' (not for sale)' : '');
      const txt = o.numbers ? `<text class="sp-n" x="${svgN(p[0])}" y="${svgN(p[1])}" font-size="${svgN(r * (s.short.length > 2 ? 0.72 : 0.95))}">${esc(s.look === 'accessible' ? '♿' : st === 'blocked' ? '✕' : s.short.length > 3 ? s.short.slice(0, 3) : s.short)}</text>` : '';
      return `${shape} data-seat="${esc(s.id)}"${o.numbers && st !== 'taken' && st !== 'sold' && st !== 'na' && st !== 'blocked' ? ' tabindex="0" role="button"' : ''} aria-label="${esc(lab)}"><title>${esc(lab)}</title></${s.look === 'lounge' ? 'rect' : 'circle'}>${txt}`;
    }).join('');
    const [bx0, by0, bx1] = secBox(G, 0);
    const note = o.note ? o.note(sec, seats) : '';
    // label sized to the section so neighbours never overlap: name on one line, the count under it
    const full = secFull(sec), bw = bx1 - bx0 + G.g * 1.5;
    const fs = Math.max(8, Math.min(18, G.g * 0.95, bw / Math.max(4, full.length * 0.56)));
    const nfs = Math.max(7, Math.min(fs * 0.85, bw / Math.max(4, note.length * 0.56)));
    const lx = (bx0 + bx1) / 2, ly = by0 - G.g * 0.6 - fs * 0.35 - (note ? nfs * 1.25 + fs * 0.45 : 0);
    const lab = o.only ? '' : `<text class="sp-lbl" x="${svgN(lx)}" y="${svgN(ly)}" font-size="${svgN(fs)}">${sec.zone ? `<tspan class="sp-zone">${esc(sec.zone)} · </tspan>` : ''}${esc(sec.name)}</text>${note ? `<text class="sp-lbl sp-note" x="${svgN(lx)}" y="${svgN(ly + fs * 0.6 + nfs * 0.75)}" font-size="${svgN(nfs)}">${esc(note)}</text>` : ''}`;
    const handles = sel && o.edit && G.poly ? G.poly.map((p, k) => `<circle class="sp-vh" data-vh="${k}" cx="${svgN(p[0])}" cy="${svgN(p[1])}" r="7" />`).join('') : '';
    const attrs = o.overview ? ` data-pick-sec="${esc(sec.id)}" role="button" tabindex="0" aria-label="${esc(secFull(sec))}${note ? ', ' + esc(note) : ''}"` : o.edit ? ` data-blk="${esc(sec.id)}"` : '';
    parts.push(`<g class="sp-sec${sel ? ' sel' : ''}"${attrs} style="--c:${esc(col)}"><g transform="rotate(${svgN(G.rot)} ${svgN(G.cx)} ${svgN(G.cy)})">${outline}${decor}${dots}${handles}</g>${lab}</g>`);
  });
  if (!o.only && o.selObj) { const ob = (map.objects || []).find((x) => x.id === o.selObj); if (ob) parts.push(mapObjSvg(ob, o)); }
  if (o.draft && o.draft.length) {
    parts.push(`<g class="sp-draft"><polyline points="${o.draft.map((p) => svgN(p[0]) + ',' + svgN(p[1])).join(' ')}" />${o.draft.map((p, k) => `<circle cx="${svgN(p[0])}" cy="${svgN(p[1])}" r="${k ? 5 : 8}" class="${k ? '' : 'first'}" />`).join('')}</g>`);
  }
  return `<svg class="splan${o.edit ? ' sp-edit' : ''}${o.overview ? ' sp-over' : ''}${o.only ? ' sp-zoom' : ''}" viewBox="${vb.map(svgN).join(' ')}" xmlns="http://www.w3.org/2000/svg" role="${o.only || o.overview ? 'group' : 'img'}" aria-label="Seat map">${parts.join('')}</svg>`;
}
/**
 * "Magic select": the area of the venue picture around (x, y) on the board, as a list of corners.
 * The picture is redrawn on a small canvas, the clicked colour is flooded out to the lines around it and the edge is traced.
 */
async function seatWand(bgUrl, x, y, tolerance = 48) {
  const img = await new Promise((res, rej) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => rej(new Error("The venue picture couldn't be read")); im.src = bgUrl; });
  const W = 500, H = Math.round((W * MAP_H) / MAP_W), k = W / MAP_W;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const sc = Math.min(W / img.naturalWidth, H / img.naturalHeight), dw = img.naturalWidth * sc, dh = img.naturalHeight * sc;
  cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, W, H);
  cx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  let data;
  try { data = cx.getImageData(0, 0, W, H).data; } catch { throw new Error("The venue picture can't be scanned (it is on another website). Upload it here instead."); }
  const sx = Math.round(x * k), sy = Math.round(y * k);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H) throw new Error('Click inside the venue picture');
  const at = (i) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
  const [r0, g0, b0] = at(sy * W + sx);
  const near = (i) => { const [r, g, b] = at(i); return Math.abs(r - r0) + Math.abs(g - g0) + Math.abs(b - b0) <= tolerance * 1.5; };
  const mask = new Uint8Array(W * H), stack = [sy * W + sx];
  mask[stack[0]] = 1;
  let count = 0;
  while (stack.length) {
    const i = stack.pop(); count++;
    const px = i % W, py = (i - px) / W;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = px + dx, ny = py + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx; if (!mask[j] && near(j)) { mask[j] = 1; stack.push(j); }
    }
  }
  if (count < 40) throw new Error('That area is too small. Click in the middle of an outlined area, or raise the "colour match".');
  if (count > W * H * 0.6) throw new Error('That area runs into most of the picture. Click inside an area with a clear outline, or lower the "colour match".');
  // trace the outside edge (Moore neighbour tracing)
  const inM = (px, py) => px >= 0 && py >= 0 && px < W && py < H && mask[py * W + px] === 1;
  let start = -1; for (let i = 0; i < W * H; i++) if (mask[i]) { start = i; break; }
  const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  let px = start % W, py = (start - px) / W, back = 4;
  const sxx = px, syy = py, path = [[px, py]];
  for (let it = 0; it < 40000; it++) {
    let moved = false;
    for (let s = 1; s <= 8; s++) {
      const d = (back + s) % 8, nx = px + D[d][0], ny = py + D[d][1];
      if (inM(nx, ny)) {
        const pd = (back + s - 1) % 8, bx = px + D[pd][0] - nx, by = py + D[pd][1] - ny;
        back = D.findIndex((v) => v[0] === bx && v[1] === by);
        if (back < 0) back = (d + 4) % 8;
        px = nx; py = ny; moved = true; break;
      }
    }
    if (!moved || (px === sxx && py === syy && path.length > 2)) break;
    path.push([px, py]);
  }
  // fewer corners (Ramer–Douglas–Peucker), at most 80
  const rdp = (pts, eps) => {
    if (pts.length < 3) return pts;
    const [a, b] = [pts[0], pts[pts.length - 1]];
    let best = 0, idx = 0;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs((b[0] - a[0]) * (a[1] - pts[i][1]) - (a[0] - pts[i][0]) * (b[1] - a[1])) / L; if (d > best) { best = d; idx = i; } }
    if (best <= eps) return [a, b];
    return [...rdp(pts.slice(0, idx + 1), eps).slice(0, -1), ...rdp(pts.slice(idx), eps)];
  };
  const far = path.reduce((m, p, i) => (Math.hypot(p[0] - path[0][0], p[1] - path[0][1]) > Math.hypot(path[m][0] - path[0][0], path[m][1] - path[0][1]) ? i : m), 0);
  let eps = 1.2, poly;
  do { poly = [...rdp(path.slice(0, far + 1), eps).slice(0, -1), ...rdp([...path.slice(far), path[0]], eps).slice(0, -1)]; eps *= 1.5; } while (poly.length > 80);
  if (poly.length < 3) throw new Error("Couldn't find the outline of that area. Try drawing it with ✏️ Draw a section.");
  return poly.map(([a, b]) => [Math.round((a / k) * 10) / 10, Math.round((b / k) * 10) / 10]);
}
// o: { state(seat) → '' | 'taken' | 'mine' | 'na', tierName(id), note(sec) }
function seatMapHtml(seating, o = {}) {
  const all = seatList(seating);
  const bySec = new Map();
  for (const s of all) { if (!bySec.has(s.sec.id)) bySec.set(s.sec.id, []); bySec.get(s.sec.id).push(s); }
  const btn = (s) => {
    const st = o.state ? o.state(s) : '';
    const short = s.short.length > 4 ? s.short.slice(0, 3) + '…' : s.short;
    return `<button type="button" class="st lk-${esc(s.sec.look || 'chair')}${st ? ' ' + st : ''}${s.sec.seatNames && s.sec.seatNames[s.key] ? ' named' : ''}" data-seat="${esc(s.id)}" title="${esc(s.label)}${st === 'taken' ? ' (taken)' : ''}" aria-label="${esc(s.label)}${st === 'taken' ? ', taken' : st === 'mine' ? ', your seat' : ''}"${st === 'taken' || st === 'na' ? ' disabled' : ''}${st === 'mine' ? ' aria-pressed="true"' : ''}>${esc(short)}</button>`;
  };
  const table = (sec, t, seats) => {
    const n = seats.length, shape = sec.shape || 'round';
    let w, h, tw, th, pos;
    if (shape === 'long') {
      const k = Math.ceil(n / 2); w = Math.max(132, k * 32 + 24); h = 116; tw = w - 20; th = 44;
      pos = (i) => (i < k ? [12 + i * 32 + (w - 24 - k * 32) / 2, 4] : [12 + (i - k) * 32 + (w - 24 - (n - k) * 32) / 2, h - 32]);
    } else {
      w = h = Math.max(128, 56 + n * 11);
      const R = w / 2 - 15;
      tw = th = shape === 'square' ? Math.round(R * 1.15) : Math.round(R * 1.2);
      pos = (i) => {
        if (shape === 'square') {
          const per = 4, side = Math.floor(i / Math.ceil(n / per)), k = Math.ceil(n / per), j = i % k, f = (j + 1) / (k + 1), a = 4, b = w - 30;
          return [[a + f * (b - a), 2], [b + 2, a + f * (b - a)], [b - f * (b - a), b + 2], [2, b - f * (b - a)]][Math.min(side, 3)];
        }
        const ang = (i / n) * Math.PI * 2 - Math.PI / 2;
        return [w / 2 + R * Math.cos(ang) - 13, h / 2 + R * Math.sin(ang) - 13];
      };
    }
    return `<div class="smap-tbl tb-${esc(shape)}" style="width:${w}px;height:${h}px">
      <div class="smap-top" style="width:${tw}px;height:${th}px"><span>${esc(seatTableName(sec, t))}</span></div>
      ${seats.map((s, i) => { const [x, y] = pos(i); return `<span class="smap-at" style="left:${Math.round(x)}px;top:${Math.round(y)}px">${btn(s)}</span>`; }).join('')}
    </div>`;
  };
  const secHtml = (sec) => {
    const seats = bySec.get(sec.id) || [];
    let body = '';
    if (sec.layout === 'rows') {
      body = `<div class="smap-rows">${Array.from({ length: sec.rows }, (_, r) => `<div class="smap-row"><span class="smap-rl">${esc(seatRowName(sec, r + 1))}</span>${seats.slice(r * sec.cols, (r + 1) * sec.cols).map(btn).join('')}<span class="smap-rl">${esc(seatRowName(sec, r + 1))}</span></div>`).join('')}</div>`;
    } else if (sec.layout === 'tables') {
      body = `<div class="smap-tables">${Array.from({ length: sec.tables }, (_, t) => table(sec, t + 1, seats.slice(t * sec.perTable, (t + 1) * sec.perTable))).join('')}</div>`;
    } else body = `<div class="smap-free">${seats.map(btn).join('')}</div>`;
    const tn = sec.tierId && o.tierName ? o.tierName(sec.tierId) : '';
    return `<div class="smap-sec"><div class="smap-sec-h"><strong>${esc(sec.name)}</strong><span class="muted small">${tn ? esc(tn) + ' tickets · ' : ''}${seats.length} seat${seats.length === 1 ? '' : 's'}${o.note ? o.note(sec, seats) : ''}</span></div>${body}</div>`;
  };
  return `<div class="smap"><div class="smap-stage">STAGE</div>${((seating && seating.sections) || []).map(secHtml).join('')}</div>`;
}
const seatLegendHtml = (mine = true) => `<div class="smap-legend"><span><i class="st"></i>Available</span>${mine ? '<span><i class="st mine"></i>Your seat</span>' : ''}<span><i class="st taken"></i>Taken</span><span><i class="st lk-lounge"></i>Lounge</span><span><i class="st lk-stool"></i>Bar stool</span><span><i class="st lk-accessible"></i>Wheelchair</span></div>`;
function registerCardHtml(ev) {
  const next = encodeURIComponent('#/event/' + ev.id);
  return `<div class="panel side-reg">
          <div class="side-reg-h"><span class="side-reg-ico" aria-hidden="true">👤</span><div><h3>Register now</h3>
          <p class="muted small">Create your free TicketJunkies account. Check out faster, keep all your tickets in My Tickets and never miss an event like this one.</p></div></div>
          <a class="btn btn-green btn-block" id="regNowBtn" href="#/register?role=user&next=${next}">Register now. It's free</a>
          <p class="muted small side-reg-login">Already have an account? <a href="#/login?next=${next}">Log in</a></p>
        </div>`;
}
function calStamp(iso) { return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
function calInfo(ev) {
  const start = ev.startsAt, end = ev.endsAt && new Date(ev.endsAt) > new Date(ev.startsAt) ? ev.endsAt : new Date(new Date(ev.startsAt).getTime() + 3 * 3600000).toISOString();
  const where = [ev.venue, ev.address, ev.city].filter(Boolean).join(', ');
  const url = shareUrl(ev);
  const details = `Tickets and event details: ${url}`;
  return { start, end, where, url, details, title: ev.title };
}
function addCalHtml(ev) {
  const c = calInfo(ev);
  const google = 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: c.title, dates: calStamp(c.start) + '/' + calStamp(c.end), details: c.details, location: c.where }).toString();
  const outlook = 'https://outlook.live.com/calendar/0/deeplink/compose?' + new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: c.title, startdt: new Date(c.start).toISOString(), enddt: new Date(c.end).toISOString(), body: c.details, location: c.where }).toString();
  return `<div class="panel side-cal add-cal" id="addCal">
          <div class="side-cal-h"><span class="side-cal-ico" aria-hidden="true">📅</span><div><h3>Add to calendar</h3>
          <p class="muted small">${esc(fmtLong(c.start))}. Save it so you don't miss it.</p></div></div>
          <div class="add-cal-grid" id="calMenu">
            <a href="${esc(google)}" target="_blank" rel="noopener"><span class="add-cal-ico" style="--c:#4285f4">G</span>Google</a>
            <a href="#" data-ics="1"><span class="add-cal-ico" style="--c:#6b7280">A</span>Apple</a>
            <a href="#" data-ics="1"><span class="add-cal-ico" style="--c:#0a64d6">O</span>Outlook</a>
            <a href="${esc(outlook)}" target="_blank" rel="noopener"><span class="add-cal-ico" style="--c:#0f78d4">O</span>Outlook.com</a>
          </div>
        </div>`;
}
function downloadIcs(ev) {
  const c = calInfo(ev);
  const x = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/[,;]/g, (m) => '\\' + m).replace(/\r?\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TicketJunkies//Event//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:' + ev.id + '@ticketjunkies', 'DTSTAMP:' + calStamp(new Date().toISOString()), 'DTSTART:' + calStamp(c.start), 'DTEND:' + calStamp(c.end),
    'SUMMARY:' + x(c.title), 'DESCRIPTION:' + x(c.details), 'LOCATION:' + x(c.where), 'URL:' + c.url, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  a.download = (ev.title || 'event').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) + '.ics';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function bindAddCal(ev) {
  const menu = document.getElementById('calMenu');
  if (!menu) return;
  menu.querySelectorAll('[data-ics]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); downloadIcs(ev); toast('Calendar file downloaded. Open it to add the event 📅'); }));
}

// Event form "Tags" box: chips you add with Enter or a comma and remove with ×; kept in the hidden "tags" field as "a, b, c"
function wireTagBox(form) {
  const box = form.querySelector('#tagBox'), inp = form.querySelector('#tagIn'), val = form.querySelector('#tagsVal'), chips = form.querySelector('#tagChips');
  if (!box || !inp || !val) return () => {};
  let tags = val.value.split(',').map((t) => t.trim()).filter(Boolean);
  const draw = () => {
    val.value = tags.join(', ');
    chips.innerHTML = tags.map((t, i) => `<span class="tag-chip">#${esc(t)}<button type="button" data-rm="${i}" aria-label="Remove tag ${esc(t)}">×</button></span>`).join('');
    inp.placeholder = tags.length >= 10 ? 'That\'s 10 tags (the most)' : tags.length ? 'Add another tag' : 'Type a tag, then press Enter';
    inp.disabled = tags.length >= 10;
  };
  const add = (text) => {
    for (const part of String(text || '').split(',')) {
      const t = part.replace(/^#+/, '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
      if (!t || tags.length >= 10 || tags.some((x) => x.toLowerCase() === t.toLowerCase())) continue;
      tags.push(t);
    }
    draw();
  };
  inp.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ',') && !e.isComposing) { e.preventDefault(); add(inp.value); inp.value = ''; }
    else if (e.key === 'Backspace' && !inp.value && tags.length) { tags.pop(); draw(); }
  });
  inp.addEventListener('input', () => { if (inp.value.includes(',')) { add(inp.value); inp.value = ''; } });
  inp.addEventListener('blur', () => { if (inp.value.trim()) { add(inp.value); inp.value = ''; } });
  chips.addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; tags.splice(Number(b.dataset.rm), 1); draw(); inp.focus(); });
  box.addEventListener('click', (e) => { if (e.target === box || e.target === chips) inp.focus(); });
  draw();
  return () => { if (inp.value.trim()) { add(inp.value); inp.value = ''; } };
}
// ---------- event form in steps: 1 details · 2 date & place · 3 tickets & publish ----------
function evSteps(form, editing) {
  const q = (sel) => form.querySelector(sel);
  const up = (el, sel) => (el ? el.closest(sel) : null);
  const parts = [
    [up(q('[name=title]'), '.field'), up(q('#orgPick'), '.field'), up(q('[name=category]'), '.field'), q('.ev-tags-field'), q('.ev-flyer'), q('.ev-desc')],
    [up(q('[name=startsAt]'), '.form-section'), up(q('[name=venue]'), '.form-section')],
    [up(q('#tiers'), '.form-section'), q('.ev-seat'), q('.ev-rsvp'), q('.ev-status')],
  ].map((a) => a.filter(Boolean));
  // step 3 reads tickets first, then the status (publish)
  const tk = up(q('#tiers'), '.form-section'), stx = q('.ev-status');
  if (tk && stx) tk.after(stx);
  const sse = q('.ev-seat'); if (tk && sse) tk.after(sse);
  const rsv = q('.ev-rsvp'); if (sse && rsv) sse.after(rsv);
  const names = ['Event details', 'Date & place', form.classList.contains('rsvp-only') ? 'RSVP & publish' : 'Tickets, RSVP & publish'];
  const bar = document.createElement('ol');
  bar.className = 'ev-steps';
  bar.setAttribute('aria-label', 'Steps');
  bar.innerHTML = names.map((n, i) => `<li><button type="button" data-step="${i}"><span class="ev-step-n">${i + 1}</span><span class="ev-step-t"><small>Step ${i + 1}</small>${esc(n)}</span></button></li>`).join('');
  form.prepend(bar);
  const saveRow = q('#saveBtn').parentElement;
  const nav = document.createElement('div');
  nav.className = 'ev-step-nav';
  nav.innerHTML = '<button type="button" class="btn btn-ghost" id="evBack">← Back</button><span class="muted small" id="evStepOf"></span><button type="button" class="btn btn-blue" id="evNext">Next →</button>';
  saveRow.before(nav);
  let cur = 0, seen = editing ? 2 : 0;
  const show = (n, scroll) => {
    cur = n; seen = Math.max(seen, n);
    parts.forEach((els, i) => els.forEach((el) => el.classList.toggle('ev-step-hide', i !== n)));
    bar.querySelectorAll('li').forEach((li, i) => { li.className = i === n ? 'on' : i <= seen ? 'done' : ''; li.querySelector('button').disabled = i > seen; li.querySelector('button').setAttribute('aria-current', i === n ? 'step' : 'false'); });
    nav.querySelector('#evBack').style.visibility = n ? 'visible' : 'hidden';
    nav.querySelector('#evNext').classList.toggle('hidden', n === 2);
    nav.querySelector('#evStepOf').textContent = `Step ${n + 1} of 3`;
    saveRow.classList.toggle('hidden', !editing && n !== 2);
    if (n === 1) setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
    if (scroll) bar.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const valid = (n) => {
    for (const el of parts[n]) for (const i of el.querySelectorAll('input,select,textarea')) {
      if (i.type === 'hidden' || i.disabled || i.offsetParent === null) continue;
      if (!i.checkValidity()) { i.reportValidity(); return false; }
    }
    if (n === 0 && !form.querySelector('#orgTags .tag-chip')) { toast('Add at least one organizer to continue', true); q('#orgInput')?.focus(); return false; }
    return true;
  };
  nav.querySelector('#evNext').onclick = () => { if (valid(cur)) show(cur + 1, true); };
  nav.querySelector('#evBack').onclick = () => show(Math.max(0, cur - 1), true);
  bar.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => { const t = Number(b.dataset.step); if (t > cur && !valid(cur)) return; show(t, true); }));
  // a field the browser refuses on submit may sit on another step: open that step first
  let jumped = false;
  form.addEventListener('invalid', (e) => {
    if (jumped) return;
    const i = parts.findIndex((els) => els.some((el) => el.contains(e.target)));
    if (i >= 0 && i !== cur) { jumped = true; show(i, false); setTimeout(() => { jumped = false; }, 0); }
  }, true);
  // Enter in a box moves on instead of creating the event early
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || editing || cur === 2 || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'BUTTON' || e.target.id === 'orgInput') return;
    e.preventDefault();
    if (valid(cur)) show(cur + 1, true);
  });
  show(0);
}

// "+ Create Event" first asks what you're making: a ticketed event, an RSVP (free invitation) or pay-per-view.
function pageCreatePick(params) {
  const keep = new URLSearchParams(params); keep.delete('type');
  const q = (t) => { const p = new URLSearchParams(keep); p.set('type', t); return '#/create?' + p.toString(); };
  $app.innerHTML = `<div class="form-page create-pick"><div class="form-card">
    <h1 class="display" style="font-size:2rem">What are you creating?</h1>
    <p class="muted">Pick one to open the right form. You can change everything later.</p>
    <div class="cp-grid">
      <a class="cp-opt" href="${q('event')}" data-kind="event"><span class="cp-ic" aria-hidden="true">🎟️</span><b>Event</b>
        <small>Sell tickets (or give free ones) for a concert, music night, party, art show, comedy, festival, sports, workshop or class.</small>
        <span class="cp-go">Create an event →</span></a>
      <a class="cp-opt" href="${q('rsvp')}" data-kind="rsvp"><span class="cp-ic" aria-hidden="true">📩</span><b>RSVP</b>
        <small>Invite guests and collect <strong>Yes / Maybe / No</strong> replies: wedding, birthday, baby shower, reunion, launch, meeting or private party. No tickets needed.</small>
        <span class="cp-go">Create an RSVP →</span></a>
      <div class="cp-opt cp-soon" data-kind="ppv" aria-disabled="true"><span class="cp-ic" aria-hidden="true">📺</span><b>Pay-per-view <span class="badge">Coming soon</span></b>
        <small>Sell access codes to watch a live stream online: a fight, concert or show. Each code works on one device.</small>
        <span class="cp-go">Coming soon</span></div>
    </div>
  </div></div>`;
}

async function pageEventForm(id, kind) {
  const rsvpOnly = !id && kind === 'rsvp';
  let ev = null;
  if (id) { loading(); ev = (await api('/api/organizer/events/' + encodeURIComponent(id))).event; }
  const def = new Date(Date.now() + 14 * 86400000); def.setHours(20, 0, 0, 0);
  const defEnd = new Date(def.getTime() + 4 * 3600000);
  const v = ev || { title: '', category: META.categories[0], description: '', startsAt: def.toISOString(), endsAt: defEnd.toISOString(), venue: '', address: '', city: '', imageUrl: '', status: 'published', tiers: rsvpOnly ? [] : [{ name: 'General Admission', price: 25, quantity: 100, sold: 0 }], ...(rsvpOnly ? { rsvp: { on: true, maxGuests: 0, ask: {} } } : {}) };
  const isoToLocalInput = (iso) => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return ''; const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
  const splitLocal = (iso) => { const v2 = isoToLocalInput(iso); return v2 ? v2.split('T') : ['', '']; };
  let tiers = v.tiers.filter((t) => !t.deleted).map((t) => { const [ssDate, ssTime] = splitLocal(t.salesStart), [seDate, seTime] = splitLocal(t.salesEnd); return { ...t, kind: tierKindOf(t), suggested: t.suggested ?? '', ssDate, ssTime, seDate, seTime, addons: (t.addons || []).map((a) => ({ ...a, choicesText: (a.choices || []).join(', ') })) }; });
  // date + time boxes → ISO (start time defaults to 12:00 AM, end time to 11:59 PM)
  const joinLocal = (d, tm, dflt) => (d ? new Date(`${d}T${tm || dflt}`).toISOString() : null);
  // flyers: [0] is the main one (sharing, tickets, emails); 2 or more play as a slideshow
  let flyers = v.imageUrl ? [{ url: v.imageUrl, shareUrl: v.imageShareUrl || '', label: v.imageLabel || '' }, ...(Array.isArray(v.flyers) ? v.flyers : []).map((f) => ({ url: f.url, shareUrl: f.shareUrl || '', label: f.label || '' }))] : [];
  const dayFlyers = {}; // create only: date (YYYY-MM-DD) → its own flyer
  const dir = await api('/api/directory').catch(() => ({ organizers: [], venues: [] }));
  let orgs = (v.organizers && v.organizers.length ? v.organizers : [v.organizerName || (ev ? v.organizer : (me.organization || me.name)) || '']).filter(Boolean);
  let extraVenues = (v.extraVenues || []).map((x) => ({ ...x }));
  const savedVenue = (name, city) => dir.venues.find((x) => x.name.toLowerCase() === String(name || '').trim().toLowerCase() && (!city || !x.city || x.city.toLowerCase() === String(city).trim().toLowerCase()));

  $app.innerHTML = `
    <datalist id="orgList">${dir.organizers.map((o) => `<option value="${esc(o.name)}"></option>`).join('')}</datalist>
    <datalist id="venueList">${dir.venues.map((x) => `<option value="${esc(x.name)}">${esc([x.address, x.city].filter(Boolean).join(', '))}</option>`).join('')}</datalist>
    <div class="form-page event-form"><div class="form-card">
      ${ev ? '' : '<a class="small cp-back" href="#/create">← Change what you\'re creating</a>'}
      <h1 class="display" style="font-size:2rem">${ev ? 'Edit event' : rsvpOnly ? '📩 Create an RSVP' : 'Create an event'}</h1>
      <p class="muted">${ev ? 'Update your event details and ticket types.' : rsvpOnly ? 'Invite guests and collect Yes / Maybe / No replies. Free for up to 20 replies per event.' : 'Fill in the details — you can edit everything later.'}</p>
      ${errBox('evErr')}
      <form id="evForm"${rsvpOnly ? ' class="rsvp-only"' : ''}>
        <div class="ev-stack">
        <div class="field"><label>Event title <span class="req">*</span></label><input name="title" maxlength="120" required value="${esc(v.title)}" placeholder="${rsvpOnly ? 'e.g. Sarah &amp; Mike\'s Wedding' : 'e.g. Friday Night Afrobeats Takeover'}" /></div>
        <div class="field"><label>Organizers <span class="req">*</span> <span class="muted small">(add one or more)</span></label>
          <div class="tagpick" id="orgPick"><div class="tags" id="orgTags"></div>
            <div class="tag-add"><input id="orgInput" list="orgList" maxlength="100" placeholder="Type or pick an organizer, then press Add" aria-label="Add organizer" /><button type="button" class="btn btn-blue btn-sm" id="orgAdd">+ Add</button></div></div>
          <button type="button" class="btn btn-ghost btn-sm org-new-btn" id="orgNewBtn">+ Create new organizer</button>
          <div class="org-new hidden" id="orgNew">
            <h4>${esc(formCfg('newOrganizer').title)}</h4>
            ${formCfg('newOrganizer').intro ? `<p class="muted small" style="margin-top:0">${esc(formCfg('newOrganizer').intro)}</p>` : ''}
            <div class="error hidden" id="orgNewErr"></div>
            ${formFieldsHtml(formCfg('newOrganizer'), { named: false })}
            <div class="actions"><button type="button" class="btn btn-primary btn-sm" id="onSave">${esc(formCfg('newOrganizer').button)}</button><button type="button" class="btn btn-ghost btn-sm" id="onCancel">Cancel</button></div>
          </div>
          <span class="muted small">Pick a saved organizer or create a new one. Organizers are shown on the event page with their logo and contact details, and in tickets, emails and reports.</span></div>
        <div class="field"><label>Category</label><select name="category">${META.categories.map((c) => `<option ${c === v.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        <div class="field ev-tags-field"><label for="tagIn">Tags <span class="muted small">(optional)</span></label>
          <div class="tag-box" id="tagBox"><span class="tag-chips" id="tagChips"></span><input id="tagIn" maxlength="30" autocomplete="off" enterkeyhint="done" placeholder="Type a tag, then press Enter" /></div>
          <input type="hidden" name="tags" id="tagsVal" value="${esc((Array.isArray(v.tags) ? v.tags : []).join(', '))}" />
          <span class="muted small">Up to 10 words people might search for, like <em>reggae</em>, <em>rooftop</em> or <em>21+</em>. Tags show on your event page and help people find it.</span></div>
        <div class="form-section ev-flyer"><h3>🖼️ Event flyers / images</h3>
          <p class="muted small" style="margin-top:-8px">Add one flyer, or up to 10. With 2 or more, your event page and event cards play them as a <strong>slideshow</strong>. The first one is the main flyer (used for sharing, tickets and emails).</p>
          <div class="fly-list" id="imgPreview"></div>
          <label class="img-drop" for="imgFile"><strong id="flyDropT">Click to upload</strong> <span class="muted">PNG, JPG or WEBP, up to 5MB each. You can pick several at once. Wide images (16:9) look best.</span></label>
          <input type="file" id="imgFile" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden />
          <input type="file" id="dayFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden />
          <div class="day-fly hidden" id="dayFly"></div>
        </div>
        <div class="form-section"><h3>📅 Date & time</h3>
          ${ev ? `${v.seriesId ? `<div class="notice">🔁 This is one show of a recurring event (${(v.series || []).length} shows). Changes here apply to <strong>this show only</strong>. Each show has its own tickets and guest list.${(v.series || []).length > 1 ? ` Other shows: ${v.series.filter((x) => x.id !== v.id).map((x) => `<a href="#/edit/${esc(x.id)}">${esc(fmtShort(x.startsAt))}${x.sessionLabel ? ' · ' + esc(x.sessionLabel) : ''}</a>`).join(' · ')}` : ''}</div>` : ''}
          <div class="row">
            <div class="field"><label>Starts <span class="req">*</span></label><input type="datetime-local" name="startsAt" required value="${toLocalInput(v.startsAt)}" /></div>
            <div class="field"><label>Ends <span class="req">*</span></label><input type="datetime-local" name="endsAt" required value="${toLocalInput(v.endsAt)}" /></div>
          </div>`
          : `<div class="row">
            <div class="field"><label for="perDay">How many times a day? <span class="req">*</span></label>
              <select id="perDay">
                <option value="1">Once a day</option>
                <option value="2">2 times a day (Morning &amp; Evening)</option>
                <option value="3">3 times a day (Morning, Midday &amp; Evening)</option>
              </select></div>
            <div class="field"><label for="dayMode">On which days? <span class="req">*</span></label>
              <select id="dayMode">
                <option value="one">One day</option>
                <option value="many">Several days, same times each day</option>
                <option value="custom">Different days and times (set each one)</option>
              </select></div>
          </div>
          <div id="slotBox">
            <label class="sub-label">Times</label>
            <div id="slotRows"></div>
          </div>
          <div id="dayBox">
            <label class="sub-label" id="dayLabel">Date</label>
            <div id="dayRows"></div>
            <div class="sess-tools hidden" id="dayTools">
              <button type="button" class="btn btn-ghost btn-sm" id="addDay">+ Add a day</button>
              <span class="muted small">or repeat the first day</span>
              <select id="repEvery"><option value="7">every week</option><option value="1">every day</option><option value="14">every 2 weeks</option><option value="month">every month</option></select>
              <input type="number" id="repCount" min="2" max="60" value="4" aria-label="How many days" /> <span class="muted small">days</span>
              <button type="button" class="btn btn-blue btn-sm" id="repFill">Fill days</button>
            </div>
          </div>
          <div id="customBox" class="hidden">
            <p class="muted small" style="margin-top:0">Add a row for every show. Each can be on any day, at any time.</p>
            <div class="sess-head"><span>Date</span><span>Starts</span><span>Ends</span><span>Name <span class="muted">(optional)</span></span><span></span></div>
            <div id="sessRows"></div>
            <div class="sess-tools"><button type="button" class="btn btn-ghost btn-sm" id="addSess">+ Add a show</button></div>
          </div>
          <div class="sched-summary" id="schedSummary"></div>
          <input type="hidden" name="startsAt" value="${toLocalInput(v.startsAt)}" /><input type="hidden" name="endsAt" value="${toLocalInput(v.endsAt)}" />`}
        </div>
        <div class="form-section"><h3>📍 Where is it?</h3>
          <div class="field ev-format"><label>Is this event in person or virtual? <span class="req">*</span></label>
            <div class="fmt-pick" role="radiogroup" aria-label="In person or virtual">
              <label class="fmt-opt"><input type="radio" name="format" value="in_person" ${v.format !== 'virtual' ? 'checked' : ''} /><span><b>📍 In person</b><small>At a venue</small></span></label>
              <label class="fmt-opt"><input type="radio" name="format" value="virtual" ${v.format === 'virtual' ? 'checked' : ''} /><span><b>🖥️ Virtual</b><small>Online, join from anywhere</small></span></label>
            </div></div>
          <div class="ev-online hidden">
            <div class="field"><label>Online link <span class="muted small">(optional, you can add it later)</span></label><input name="onlineUrl" maxlength="500" value="${esc(v.onlineUrl || '')}" placeholder="e.g. https://zoom.us/j/123456789 or a YouTube Live link" />
              <span class="muted small">Only people with tickets see this link: on the event page and in My Tickets.</span></div>
          </div>
          <div class="ev-inperson">
          ${dir.venues.length ? `<div class="field"><label>Choose a saved venue</label><select id="venueSaved"><option value="">— Pick a saved venue to fill in the details —</option>${dir.venues.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${x.city ? ' · ' + esc(x.city) : ''}</option>`).join('')}</select></div>` : ''}
          <div class="field"><label>Main venue name <span class="req">*</span></label><input name="venue" list="venueList" required value="${esc(v.venue)}" placeholder="e.g. Club Velocity" /></div>
          <div class="row">
            <div class="field"><label>Street address</label><input name="address" value="${esc(v.address)}" /></div>
            <div class="field"><label>City</label><input name="city" required value="${esc(v.city)}" /></div>
          </div>
          <div class="pin-head"><label style="font-weight:600;font-size:.9rem">Map pin</label>
            <button type="button" class="btn btn-ghost btn-sm" id="findAddr">📍 Find address on map</button></div>
          <div class="pin-map" id="pinMap"></div>
          <div class="muted small" id="pinStatus" style="margin-top:6px"></div>
          <div class="extra-venues">
            <h4>More venues <span class="muted small">(optional, for events held at more than one place)</span></h4>
            <div id="xvRows"></div>
            <div class="sess-tools">
              ${dir.venues.length ? `<select id="xvSaved"><option value="">Add a saved venue…</option>${dir.venues.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${x.city ? ' · ' + esc(x.city) : ''}</option>`).join('')}</select>` : ''}
              <button type="button" class="btn btn-ghost btn-sm" id="xvAdd">+ Add another venue</button>
            </div>
          </div>
          </div>
        </div>
        <div class="form-section ev-desc">
        <div class="field"><label>Description</label><textarea name="description" maxlength="5000" required placeholder="What should people know? Line-up, dress code, age limit, parking…">${esc(v.description)}</textarea></div>
        </div>
        <div class="form-section ev-status">
        <div class="field"><label>Status</label><select name="status">
            <option value="published" ${v.status === 'published' ? 'selected' : ''}>${rsvpOnly ? 'Published — open for RSVPs now' : 'Published — on sale now'}</option>
            <option value="private" ${v.status === 'private' ? 'selected' : ''}>Private — not listed online (printed tickets or RSVP invite link)</option>
            <option value="draft" ${v.status === 'draft' ? 'selected' : ''}>Draft — hidden</option>
            ${ev ? `<option value="cancelled" ${v.status === 'cancelled' ? 'selected' : ''}>Cancelled</option>` : ''}
          </select></div>
        </div>
        </div>

        <div class="form-section ev-tickets"><h3>🎟️ Tickets</h3>
          <p class="muted small" style="margin-top:-8px">Buyers pay a service fee of ${(META.feePercent * 100).toFixed(1)}% + ${money(META.feeFixed)} per paid ticket on top of your price. Use price 0 for free tickets. Set a ticket type to <strong>🔒 Private</strong> to hide it from the public (e.g. "Complimentary", "Guest list", "Staff") and send those tickets yourself from the Attendees page.</p>
          <div id="tiers"></div>
          <button type="button" class="btn btn-ghost btn-sm" id="addTier">+ Add ticket type</button>
        </div>
        <div class="form-section ev-seat"><h3>🪑 Seating</h3>
          <div class="notice ev-seat-virtual hidden">Seating charts are for in-person events. This event is virtual, so its tickets have no seats.</div>
          <div class="ev-seat-body">
            <p class="muted small" style="margin-top:-8px">Sell tickets without seats, or let buyers pick their own seat on your seating chart.</p>
            <div class="fmt-pick">
              <label class="fmt-opt"><input type="radio" name="seatMode" value="ga" /><span><b>🎟️ General admission</b><small>No assigned seats</small></span></label>
              <label class="fmt-opt"><input type="radio" name="seatMode" value="seats" /><span><b>🪑 Assigned seating</b><small>Buyers choose their seat</small></span></label>
            </div>
            <div id="seatBuilder" class="seat-builder hidden"></div>
          </div>
        </div>

        <div class="form-section ev-rsvp"><h3>📩 RSVP</h3>
          <p class="muted small" style="margin-top:-8px">Ask guests to reply <strong>Yes</strong>, <strong>Maybe</strong> or <strong>No</strong>. ${rsvpOnly ? 'Choose who can reply and what the form asks.' : 'Use RSVP on its own (delete the ticket types) or together with tickets.'} Everyone who says Yes goes on your door guest list.</p>
          <label class="check rsvp-on"><input type="checkbox" id="rsvpOn" ${v.rsvp ? 'checked' : ''} /> <strong>Collect RSVPs for this event</strong></label>
          <div id="rsvpBody" class="rsvp-set${v.rsvp ? '' : ' hidden'}">
            <div class="field"><label>Who can RSVP?</label><div class="fmt-pick">
              <label class="fmt-opt"><input type="radio" name="rsvpAccess" value="public" ${v.status !== 'private' ? 'checked' : ''} /><span><b>🌍 Public</b><small>Listed on the site. Anyone can RSVP.</small></span></label>
              <label class="fmt-opt"><input type="radio" name="rsvpAccess" value="private" ${v.status === 'private' ? 'checked' : ''} /><span><b>🔒 Private</b><small>Invite only: hidden from the site. Only people with your invite link can RSVP.</small></span></label>
            </div></div>
            <div class="row">
              <div class="field"><label for="rsvpBy">RSVP by <span class="muted small">(optional)</span></label><input type="date" id="rsvpBy" value="${esc(v.rsvp && v.rsvp.deadline ? isoToLocalInput(v.rsvp.deadline).split('T')[0] : '')}" /><span class="muted small">Replies close at the end of this day.</span></div>
              <div class="field"><label for="rsvpMax">Extra guests per reply</label><select id="rsvpMax">${Array.from({ length: 11 }, (_, i) => `<option value="${i}" ${(v.rsvp ? v.rsvp.maxGuests || 0 : 0) === i ? 'selected' : ''}>${i === 0 ? 'None (just the guest)' : `Up to ${i}`}</option>`).join('')}</select><span class="muted small">Guests type in the name of each person they bring.</span></div>
            </div>
            <div class="field"><label>Questions on the RSVP form</label>
              <p class="muted small" style="margin:0 0 8px">Always asked: first and last name, email, and Yes / Maybe / No (plus the name of each extra guest).</p>
              <div class="rsvp-asks">${['phone', 'dietary', 'accessibility', 'note'].map((k) => `<label class="rsvp-ask"><span>${RSVP_ASK_LABEL[k]}</span><select data-rsvpask="${k}">${[['off', "Don't ask"], ['optional', 'Optional'], ['required', 'Required']].map(([m, l]) => `<option value="${m}" ${((v.rsvp && v.rsvp.ask) || {})[k] === m || (!(v.rsvp && v.rsvp.ask && v.rsvp.ask[k]) && m === 'optional') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`).join('')}</div>
            </div>
            <div class="rsvp-free-note">🎁 The first <strong>20 replies</strong> per event are free. Need more? <strong>Unlimited RSVP</strong> is $30 for 30 days, on all your events.</div>
          </div>
        </div>

        <div style="display:flex;gap:10px;margin-top:26px;flex-wrap:wrap;justify-content:center">
          <button class="btn btn-primary" id="saveBtn">${ev ? 'Save changes' : rsvpOnly ? 'Create RSVP' : 'Create event'}</button>
          <a class="btn btn-ghost" href="${me.role === 'admin' ? '#/admin/events' : '#/dashboard'}">Cancel</a>
        </div>
      </form>
    </div></div>`;

  const addTag = wireTagBox(document.getElementById('evForm'));
  evSteps(document.getElementById('evForm'), !!ev);
  // ---- RSVP: on/off, public/private (the event's status), RSVP by, extra guests, questions ----
  {
    const on = document.getElementById('rsvpOn'), body = document.getElementById('rsvpBody'), st = document.querySelector('#evForm [name=status]');
    on.onchange = () => { body.classList.toggle('hidden', !on.checked); syncTiers(); renderTiers(); };
    document.querySelectorAll('#evForm [name=rsvpAccess]').forEach((r) => (r.onchange = () => { if (r.value === 'private') st.value = 'private'; else if (st.value === 'private') st.value = 'published'; }));
    st.addEventListener('change', () => { const r = document.querySelector(`#evForm [name=rsvpAccess][value=${st.value === 'private' ? 'private' : 'public'}]`); if (r) r.checked = true; });
  }
  const rsvpPayload = () => {
    if (!document.getElementById('rsvpOn').checked) return null;
    const by = document.getElementById('rsvpBy').value;
    const ask = {}; document.querySelectorAll('#evForm [data-rsvpask]').forEach((x) => (ask[x.dataset.rsvpask] = x.value));
    return { on: true, deadline: by ? new Date(by + 'T23:59:59').toISOString() : null, maxGuests: Number(document.getElementById('rsvpMax').value) || 0, ask };
  };

  // ---- map pin ----
  let geo = { lat: Number.isFinite(v.lat) ? v.lat : null, lng: Number.isFinite(v.lng) ? v.lng : null, geoPrecision: v.geoPrecision || null };
  const pinMsg = {
    pin: '✅ Pin placed by you. Guests will see this exact spot.',
    venue: '✅ Found the venue. Drag the pin if it isn\'t exactly right.',
    address: '✅ Found the street address. Drag the pin onto the venue for the best accuracy.',
    city: '⚠️ Only the city was found. <strong>Drag the pin (or click the map) onto your venue.</strong>',
  };
  const setPinStatus = () => { document.getElementById('pinStatus').innerHTML = geo.lat == null ? 'Click <strong>Find address on map</strong>, or click the map to drop a pin at your venue. If you skip this, we look up the address automatically.' : pinMsg[geo.geoPrecision] || pinMsg.pin; };
  setPinStatus();
  let picker = null;
  TJGeo.pinPicker(document.getElementById('pinMap'), {
    lat: geo.lat, lng: geo.lng, center: META.maps?.center || { lat: 25.0582, lng: -77.3431 },
    onChange: (lat, lng, source) => { geo = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, geoPrecision: source }; setPinStatus(); },
  }).then((p) => (picker = p)).catch(() => { document.getElementById('pinMap').innerHTML = '<div class="muted small" style="padding:20px">Map could not load. The address will be looked up automatically.</div>'; });
  const findAddress = async (quiet) => {
    const f = document.getElementById('evForm');
    const venue = f.venue.value.trim(), address = f.address.value.trim(), city = f.city.value.trim();
    if (!city && !address) { if (!quiet) toast('Enter the address and city first', true); return; }
    const btn = document.getElementById('findAddr'); btn.disabled = true; btn.textContent = 'Searching…';
    try {
      const { result } = await api(`/api/geocode?venue=${encodeURIComponent(venue)}&address=${encodeURIComponent(address)}&city=${encodeURIComponent(city)}`);
      if (picker) picker.setPoint(result.lat, result.lng, result.precision);
      else { geo = { lat: result.lat, lng: result.lng, geoPrecision: result.precision }; setPinStatus(); }
    } catch (err) { if (!quiet) toast(err.message, true); }
    btn.disabled = false; btn.textContent = '📍 Find address on map';
  };
  document.getElementById('findAddr').onclick = () => findAddress(false);
  ['venue', 'address', 'city'].forEach((n) => {
    const input = document.querySelector(`#evForm [name=${n}]`);
    input.addEventListener('change', () => { if (geo.geoPrecision !== 'pin') { geo = { lat: null, lng: null, geoPrecision: null }; setPinStatus(); findAddress(true); } });
  });

  // ---- organizers (one or more) ----
  const renderOrgs = () => {
    document.getElementById('orgTags').innerHTML = orgs.length
      ? orgs.map((n, i) => `<span class="tag-chip">${esc(n)}<button type="button" data-rmorg="${i}" aria-label="Remove ${esc(n)}">✕</button></span>`).join('')
      : '<span class="muted small">No organizer yet. Add at least one.</span>';
    document.querySelectorAll('[data-rmorg]').forEach((b) => (b.onclick = () => { orgs.splice(Number(b.dataset.rmorg), 1); renderOrgs(); }));
  };
  const addOrg = () => {
    const inp = document.getElementById('orgInput'); const n = inp.value.trim().replace(/\s+/g, ' ');
    if (!n) return;
    if (orgs.some((x) => x.toLowerCase() === n.toLowerCase())) { inp.value = ''; return toast('That organizer is already added'); }
    if (orgs.length >= 10) return toast('An event can have up to 10 organizers', true);
    const saved = dir.organizers.find((o) => o.name.toLowerCase() === n.toLowerCase());
    inp.value = '';
    if (!saved) return openNewOrg(n);   // new organizers need their details
    orgs.push(saved.name); renderOrgs();
  };
  document.getElementById('orgAdd').onclick = addOrg;
  document.getElementById('orgInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addOrg(); } });
  document.getElementById('orgInput').addEventListener('change', (e) => { if (dir.organizers.some((o) => o.name === e.target.value)) addOrg(); });
  renderOrgs();

  // ---- create a new organizer (fields set in Admin Panel → Forms → New organizer) ----
  const onBox = document.getElementById('orgNew');
  const onCfg = formCfg('newOrganizer');
  const onEl = (k) => onBox.querySelector(`[data-f="${k}"]`);
  const onPrev = () => onBox.querySelector('[data-logo-prev]');
  function openNewOrg(typed) {
    onBox.classList.remove('hidden');
    document.getElementById('orgNewErr').classList.add('hidden');
    if (typed) {
      const p = typed.split(' ');
      if (onEl('firstName')) onEl('firstName').value = p.shift() || '';
      if (onEl('lastName')) onEl('lastName').value = p.join(' ');
      toast('New organizer: please add their details');
    }
    const first = onBox.querySelector('input[data-f]:not([type=hidden]), textarea[data-f], select[data-f]');
    if (first) first.focus();
  }
  const closeNewOrg = () => {
    onBox.classList.add('hidden');
    onBox.querySelectorAll('[data-f], [data-logo-file]').forEach((el) => { if (el.type === 'checkbox') el.checked = false; else el.value = ''; });
    const pv = onPrev(); if (pv) pv.outerHTML = '<span class="org-logo" data-logo-prev>?</span>';
  };
  document.getElementById('orgNewBtn').onclick = () => openNewOrg('');
  document.getElementById('onCancel').onclick = closeNewOrg;
  onBox.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') e.preventDefault(); });
  const onLogo = onBox.querySelector('[data-logo-file]');
  if (onLogo) onLogo.onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      toast('Uploading logo…');
      const url = await uploadLogo(f);
      onEl('logoUrl').value = url;
      onPrev().outerHTML = `<img class="org-logo" data-logo-prev src="${esc(url)}" alt="" />`;
      toast('Logo uploaded');
    } catch (err) { e.target.value = ''; onEl('logoUrl').value = ''; showErr('orgNewErr', err.message); }
  };
  document.getElementById('onSave').onclick = async () => {
    const { body, extra, missing } = readFormFields(onBox, onCfg);
    if (missing.length) return showErr('orgNewErr', 'Please add: ' + missing.join(', ') + '.');
    if (orgs.length >= 10) return showErr('orgNewErr', 'An event can have up to 10 organizers');
    const btn = document.getElementById('onSave'); btn.disabled = true;
    try {
      const { organizer } = await api('/api/organizers', { method: 'POST', body: { ...body, extra } });
      dir.organizers.push(organizer);
      document.getElementById('orgList').insertAdjacentHTML('beforeend', `<option value="${esc(organizer.name)}"></option>`);
      orgs.push(organizer.name); renderOrgs(); closeNewOrg();
      toast(`${organizer.name} added`);
    } catch (err) { showErr('orgNewErr', err.message); } finally { btn.disabled = false; }
  };

  // ---- main venue from the saved list ----
  const fillMain = (sv) => {
    const f = document.getElementById('evForm');
    f.venue.value = sv.name; f.address.value = sv.address || ''; f.city.value = sv.city || '';
    if (Number.isFinite(sv.lat) && Number.isFinite(sv.lng)) { if (picker) picker.setPoint(sv.lat, sv.lng, sv.geoPrecision || 'pin'); geo = { lat: sv.lat, lng: sv.lng, geoPrecision: sv.geoPrecision || 'pin' }; setPinStatus(); }
    else { geo = { lat: null, lng: null, geoPrecision: null }; setPinStatus(); findAddress(true); }
  };
  const vs = document.getElementById('venueSaved');
  if (vs) vs.onchange = () => { const sv = dir.venues.find((x) => x.id === vs.value); if (sv) fillMain(sv); vs.value = ''; };
  document.querySelector('#evForm [name=venue]').addEventListener('input', (e) => { const sv = savedVenue(e.target.value); const f = document.getElementById('evForm'); if (sv && !f.address.value && !f.city.value) fillMain(sv); });

  // ---- more venues ----
  const xvRows = document.getElementById('xvRows');
  const readXv = () => xvRows.querySelectorAll('.xv-row').forEach((r, i) => { const g = (k) => r.querySelector(`[data-k="${k}"]`).value.trim(); extraVenues[i] = { ...extraVenues[i], name: g('name'), address: g('address'), city: g('city') }; });
  const renderXv = () => {
    xvRows.innerHTML = extraVenues.map((x, i) => `<div class="xv-row">
      <input data-k="name" list="venueList" maxlength="120" value="${esc(x.name || '')}" placeholder="Venue name" aria-label="Venue ${i + 2} name" />
      <input data-k="address" maxlength="200" value="${esc(x.address || '')}" placeholder="Street address" aria-label="Venue ${i + 2} address" />
      <input data-k="city" maxlength="80" value="${esc(x.city || '')}" placeholder="City" aria-label="Venue ${i + 2} city" />
      <button type="button" class="btn btn-ghost btn-sm" data-rmxv="${i}" title="Remove venue">✕</button></div>`).join('');
    xvRows.querySelectorAll('[data-rmxv]').forEach((b) => (b.onclick = () => { readXv(); extraVenues.splice(Number(b.dataset.rmxv), 1); renderXv(); }));
    xvRows.querySelectorAll('[data-k="name"]').forEach((inp, i) => inp.addEventListener('input', () => {
      const sv = savedVenue(inp.value); if (!sv) { extraVenues[i].lat = null; extraVenues[i].lng = null; return; }
      if (inp.value !== sv.name && inp.value.length < sv.name.length) return;
      readXv(); extraVenues[i] = { name: sv.name, address: sv.address || '', city: sv.city || '', lat: sv.lat ?? null, lng: sv.lng ?? null }; renderXv();
    }));
  };
  document.getElementById('xvAdd').onclick = () => { readXv(); if (extraVenues.length >= 9) return toast('An event can have up to 10 venues', true); extraVenues.push({ name: '', address: '', city: '' }); renderXv(); xvRows.querySelector('.xv-row:last-child input')?.focus(); };
  const xs = document.getElementById('xvSaved');
  if (xs) xs.onchange = () => { const sv = dir.venues.find((x) => x.id === xs.value); xs.value = ''; if (!sv) return; readXv(); if (extraVenues.length >= 9) return toast('An event can have up to 10 venues', true); if (extraVenues.some((x) => x.name.toLowerCase() === sv.name.toLowerCase())) return toast('That venue is already added'); extraVenues.push({ name: sv.name, address: sv.address || '', city: sv.city || '', lat: sv.lat ?? null, lng: sv.lng ?? null }); renderXv(); };
  renderXv();

  const FLY_MAX = 10;
  const readFile = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read that file')); r.readAsDataURL(file); });
  // uploads one picture: the optimized flyer + a small JPEG copy for link previews (WhatsApp ignores images over ~300 KB)
  const uploadFlyer = async (file) => {
    if (file.size > 5 * 1024 * 1024) throw new Error(`${file.name}: images must be 5MB or smaller`);
    const data = await readFile(file);
    const { url } = await api('/api/upload', { method: 'POST', body: { dataUrl: await optimizeFlyer(data, file.type) } });
    let shareUrl = '';
    try { const small = await shrinkForShare(data); if (small) shareUrl = (await api('/api/upload', { method: 'POST', body: { dataUrl: small } })).url; } catch {}
    return { url, shareUrl, label: '' };
  };
  const renderImg = () => {
    const box = document.getElementById('imgPreview'), many = flyers.length > 1;
    box.innerHTML = flyers.map((f, i) => `<div class="fly-item${i ? '' : ' main'}" data-fi="${i}">
      <div class="fly-thumb"><img src="${esc(f.url)}" alt="Flyer ${i + 1}" decoding="async" />${i ? `<span class="fly-n">${i + 1}</span>` : '<span class="fly-n fly-main">★ Main</span>'}</div>
      <div class="fly-side">
        ${many ? `<input class="fly-cap" data-cap="${i}" maxlength="40" value="${esc(f.label || '')}" placeholder="Caption (optional), e.g. Day ${i + 1}" aria-label="Caption for flyer ${i + 1}" />` : ''}
        <div class="fly-btns">
          ${many ? `<button type="button" class="btn btn-ghost btn-sm" data-fmove="${i}" data-d="-1" ${i ? '' : 'disabled'} aria-label="Move flyer ${i + 1} left" title="Move earlier">←</button><button type="button" class="btn btn-ghost btn-sm" data-fmove="${i}" data-d="1" ${i === flyers.length - 1 ? 'disabled' : ''} aria-label="Move flyer ${i + 1} right" title="Move later">→</button>` : ''}
          ${i ? `<button type="button" class="btn btn-ghost btn-sm" data-fmain="${i}">★ Make main</button>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" data-frm="${i}" ${i ? '' : 'id="rmImg"'}>🗑 Remove</button>
        </div>
      </div></div>`).join('');
    document.getElementById('flyDropT').textContent = flyers.length >= FLY_MAX ? 'You have the most flyers (10)' : flyers.length ? '+ Add more flyers' : 'Click to upload';
    document.getElementById('imgFile').disabled = flyers.length >= FLY_MAX;
    document.querySelector('#evForm .ev-flyer .img-drop').classList.toggle('full', flyers.length >= FLY_MAX);
    box.querySelectorAll('[data-cap]').forEach((x) => (x.oninput = () => { flyers[Number(x.dataset.cap)].label = x.value; }));
    box.querySelectorAll('[data-frm]').forEach((b) => (b.onclick = () => { flyers.splice(Number(b.dataset.frm), 1); renderImg(); }));
    box.querySelectorAll('[data-fmain]').forEach((b) => (b.onclick = () => { const [f] = flyers.splice(Number(b.dataset.fmain), 1); flyers.unshift(f); renderImg(); toast('Main flyer changed'); }));
    box.querySelectorAll('[data-fmove]').forEach((b) => (b.onclick = () => { const i = Number(b.dataset.fmove), j = i + Number(b.dataset.d); if (j < 0 || j >= flyers.length) return; [flyers[i], flyers[j]] = [flyers[j], flyers[i]]; renderImg(); }));
  };
  renderImg();
  document.getElementById('imgFile').onchange = async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    const room = FLY_MAX - flyers.length;
    if (room <= 0) return toast('An event can have up to 10 flyers', true);
    if (files.length > room) toast(`Only ${room} more flyer${room > 1 ? 's' : ''} fit (10 in all). Adding the first ${room}.`, true);
    let ok = 0;
    for (const [k, file] of files.slice(0, room).entries()) {
      try { toast(files.length > 1 ? `Uploading flyer ${k + 1} of ${Math.min(files.length, room)}…` : 'Uploading image…'); flyers.push(await uploadFlyer(file)); ok++; renderImg(); }
      catch (err) { toast(err.message, true); }
    }
    if (ok) toast(ok > 1 ? `${ok} flyers uploaded${flyers.length > 1 ? ' — they play as a slideshow' : ''}` : flyers.length > 1 ? 'Flyer added — your flyers play as a slideshow' : 'Image uploaded');
  };
  // ---- a flyer for each day (create only, when the event runs on 2 or more days) ----
  let dayPick = null;
  const renderDayFly = () => {
    const box = document.getElementById('dayFly'); if (!box || ev) return;
    const dates = [...new Set(buildShows().filter((x) => x.date).map((x) => x.date))].sort();
    box.classList.toggle('hidden', dates.length < 2);
    if (dates.length < 2) return;
    box.innerHTML = `<h4>📅 A flyer for each day <span class="muted small">(optional)</span></h4>
      <p class="muted small">Each day gets its own event page. Give a day its own flyer and it shows first on that day's page, followed by the flyers above. Days without one use the flyers above.</p>
      <div class="day-fly-rows">${dates.map((d, i) => { const f = dayFlyers[d]; return `<div class="day-fly-row">
        <span class="day-fly-d"><b>Day ${i + 1}</b> ${esc(fmtD(d))}</span>
        ${f ? `<img src="${esc(f.url)}" alt="Day ${i + 1} flyer" decoding="async" />` : '<span class="day-fly-none">Uses the flyers above</span>'}
        <span class="day-fly-btns"><button type="button" class="btn btn-blue btn-sm" data-dayup="${esc(d)}">${f ? 'Change' : '+ Day ' + (i + 1) + ' flyer'}</button>${f ? `<button type="button" class="btn btn-ghost btn-sm" data-dayrm="${esc(d)}" aria-label="Remove day ${i + 1} flyer">🗑</button>` : ''}</span>
      </div>`; }).join('')}</div>`;
    box.querySelectorAll('[data-dayup]').forEach((b) => (b.onclick = () => { dayPick = b.dataset.dayup; document.getElementById('dayFile').click(); }));
    box.querySelectorAll('[data-dayrm]').forEach((b) => (b.onclick = () => { delete dayFlyers[b.dataset.dayrm]; renderDayFly(); }));
  };
  document.getElementById('dayFile').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = ''; const d = dayPick; if (!file || !d) return;
    try { toast('Uploading day flyer…'); dayFlyers[d] = await uploadFlyer(file); renderDayFly(); toast('Day flyer added'); }
    catch (err) { toast(err.message, true); }
  };

  const syncTiers = () => {
    document.querySelectorAll('.tier-row').forEach((row, i) => {
      tiers[i].name = row.querySelector('[data-k=name]').value;
      tiers[i].kind = row.querySelector('[data-k=kind]').value;
      tiers[i].price = tiers[i].kind === 'free' ? 0 : row.querySelector('[data-k=price]').value;
      tiers[i].suggested = row.querySelector('[data-k=suggested]').value;
      tiers[i].ssDate = row.querySelector('[data-k=ssDate]').value; tiers[i].ssTime = row.querySelector('[data-k=ssTime]').value;
      tiers[i].seDate = row.querySelector('[data-k=seDate]').value; tiers[i].seTime = row.querySelector('[data-k=seTime]').value;
      tiers[i].quantity = row.querySelector('[data-k=quantity]').value;
      tiers[i].maxPerPerson = row.querySelector('[data-k=maxPerPerson]').value;
      tiers[i].description = row.querySelector('[data-k=description]').value;
      tiers[i].visibility = row.querySelector('[data-k=visibility]').value;
      { const so = row.querySelector('[data-k=seated]'); if (so) tiers[i].seated = so.checked; }
      tiers[i].addonPick = (row.querySelector('[data-k=addonPick]') || {}).value || tiers[i].addonPick || 'many';
      const prev = tiers[i].addons || [];
      tiers[i].addons = [...row.querySelectorAll('.addon-row')].map((r) => {
        const g = (k) => r.querySelector(`[data-a="${k}"]`).value;
        return { id: (prev[Number(r.dataset.j)] || {}).id, name: g('name'), price: g('price'), choiceLabel: g('choiceLabel'), choicesText: g('choices') };
      });
    });
  };
  const renderTiers = () => {
    document.getElementById('tiers').innerHTML = tiers.map((t, i) => `
      <div class="tier-row${t.cancelled ? ' tier-cancelled' : ''}" data-idx="${i}">
        <div class="tier-bar">
          <span class="tier-handle" title="Drag to change the order on the event page" aria-hidden="true">⠿</span>
          <span class="tier-pos">Ticket ${i + 1}${tiers.length > 1 ? ' <span class="muted small">· drag to reorder</span>' : ''}</span>
          <span class="tier-move"><button type="button" class="btn btn-ghost btn-sm" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(t.name || 'ticket')} up" title="Move up">↑</button><button type="button" class="btn btn-ghost btn-sm" data-down="${i}" ${i === tiers.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(t.name || 'ticket')} down" title="Move down">↓</button></span>
        </div>
        <div class="field"><label>Ticket name</label><input data-k="name" value="${esc(t.name)}" placeholder="e.g. VIP" required /></div>
        <div class="field"><label>Ticket type</label><select data-k="kind" ${t.sold ? 'disabled title="Locked after sales"' : ''}>
          <option value="paid" ${tierKindOf(t) === 'paid' ? 'selected' : ''}>💵 Paid</option>
          <option value="free" ${tierKindOf(t) === 'free' ? 'selected' : ''}>🎁 Free</option>
          <option value="donation" ${tierKindOf(t) === 'donation' ? 'selected' : ''}>💝 Donation</option></select></div>
        <div class="field ${tierKindOf(t) === 'free' ? 'hidden' : ''}" data-f="price"><label>${tierKindOf(t) === 'donation' ? 'Minimum donation ($)' : 'Price ($)'}</label><input data-k="price" type="number" min="${tierKindOf(t) === 'paid' ? '0.01' : '0'}" step="0.01" value="${esc(tierKindOf(t) === 'free' ? 0 : t.price)}" ${t.sold ? 'title="New price applies to new buyers. People who already bought keep the price they paid."' : ''} ${tierKindOf(t) === 'free' ? '' : 'required'} /></div>
        <div class="field ${tierKindOf(t) === 'donation' ? '' : 'hidden'}" data-f="suggested"><label>Suggested ($) <span class="muted small">(optional)</span></label><input data-k="suggested" type="number" min="0" step="0.01" value="${esc(t.suggested ?? '')}" placeholder="e.g. 20" /></div>
        <div class="field"><label>Quantity${t.sold ? ` <span class="muted small">(${t.sold} used)</span>` : ''}</label><input data-k="quantity" type="number" min="${t.sold || 1}" step="1" value="${esc(t.quantity)}" required /></div>
        <div class="field"><label>Max per person <span class="muted small">(optional)</span></label><input data-k="maxPerPerson" type="number" min="1" max="100" step="1" value="${esc(t.maxPerPerson ?? '')}" placeholder="No limit" title="Most tickets of this type one person can buy (1–100). Empty = up to 10 per order." /></div>
        <div class="field"><label>Visibility</label><select data-k="visibility">
          <option value="public" ${t.visibility !== 'private' ? 'selected' : ''}>🌐 Public — on sale</option>
          <option value="private" ${t.visibility === 'private' ? 'selected' : ''}>🔒 Private — hidden</option></select></div>
        <div class="tier-actions">
          ${t.id ? `<button type="button" class="btn btn-ghost btn-sm" data-cancel="${i}" title="${t.cancelled ? 'Put this ticket back on sale' : 'Stop selling this ticket (tickets already sold stay valid)'}">${t.cancelled ? '↺ Resume sales' : '🚫 Cancel'}</button>` : ''}
          <button type="button" class="btn btn-danger btn-sm" data-rm="${i}" ${tiers.length === 1 && !(document.getElementById('rsvpOn') || {}).checked ? 'disabled title="An event needs at least one ticket type (or turn on 📩 RSVP)"' : 'title="Delete this ticket type"'}>🗑 Delete</button>
        </div>
        ${t.cancelled ? '<div class="tier-cancel-note">🚫 <strong>Sales cancelled</strong> — buyers can\'t see or buy this ticket. Tickets already sold stay valid. Click <em>Resume sales</em> to sell it again.</div>' : ''}
        <div class="field tier-sale-field"><label>Ticket sales window <span class="muted small">(optional)</span></label>
          <div class="sale-grid">
            <label><span>Sales start date</span><input data-k="ssDate" type="date" value="${esc(t.ssDate || '')}" /></label>
            <label><span>Sales start time</span><input data-k="ssTime" type="time" value="${esc(t.ssTime || '')}" /></label>
            <label><span>Sales end date</span><input data-k="seDate" type="date" value="${esc(t.seDate || '')}" /></label>
            <label><span>Sales end time</span><input data-k="seTime" type="time" value="${esc(t.seTime || '')}" /></label>
          </div>
          <span class="muted small">Leave empty to sell from now until the event ends. Buyers see "On sale in…" before the start and "Sales end in…" while it's selling.</span></div>
        <div class="field tier-desc-field"><label>Description <span class="muted small">(optional)</span></label><input data-k="description" maxlength="300" value="${esc(t.description || '')}" placeholder="e.g. Includes 1 free drink and fast-track entry" /></div>
        <div class="field tier-desc-field tier-seat-opt hidden"><label class="check" style="font-weight:700"><input type="checkbox" data-k="seated" ${t.seated !== false ? 'checked' : ''} /> <span>🪑 Assigned seat</span></label>
          <span class="muted small tier-seat-note">${t.seated !== false ? 'Buyers pick a seat for this ticket on your seat map.' : '🎟️ General admission: no seat. It shows as the <b>General admission area</b> on your seat map. Online, printed and door sales all come out of this ticket\'s quantity.'}</span></div>
        <div class="tier-addons">
          <div class="tier-addons-head"><strong>🛍️ Products sold with this ticket</strong> <span class="muted small">(optional) — e.g. a T-shirt or a hat. Buyers can add them when they pick this ticket.</span></div>
          ${(t.addons || []).length ? `<label class="addon-pick"><span>Buyers can choose</span><select data-k="addonPick">
            <option value="many" ${t.addonPick !== 'one' ? 'selected' : ''}>Multiple products — any mix, several of each</option>
            <option value="one" ${t.addonPick === 'one' ? 'selected' : ''}>Only one product — pick one of these</option></select></label>` : ''}
          ${(t.addons || []).map((a, j) => `<div class="addon-row" data-j="${j}">
            <label><span>Product name</span><input data-a="name" maxlength="60" value="${esc(a.name || '')}" placeholder="e.g. Event T-shirt" /></label>
            <label><span>Price ($)</span><input data-a="price" type="number" min="0" step="0.01" value="${esc(a.price ?? '')}" placeholder="0.00" /></label>
            <label><span>Choice name <em>(optional)</em></span><input data-a="choiceLabel" maxlength="30" value="${esc(a.choiceLabel || '')}" placeholder="e.g. Size or Colour" /></label>
            <label class="addon-choices"><span>Choices <em>(optional, separate with commas)</em></span><input data-a="choices" value="${esc(a.choicesText || '')}" placeholder="e.g. S, M, L, XL" /></label>
            <button type="button" class="btn btn-ghost btn-sm addon-rm" data-xrm="${i}|${j}" title="Remove this product" aria-label="Remove ${esc(a.name || 'product')}">🗑</button>
          </div>`).join('')}
          <button type="button" class="btn btn-ghost btn-sm" data-xadd="${i}" ${(t.addons || []).length >= 10 ? 'disabled title="Up to 10 products per ticket"' : ''}>＋ Add a product</button>
        </div>
      </div>`).join('');
    seatOptSync();
    document.querySelectorAll('[data-k=seated]').forEach((c) => (c.onchange = () => {
      syncTiers();
      const note = c.closest('.tier-seat-opt').querySelector('.tier-seat-note');
      if (note) note.innerHTML = c.checked ? 'Buyers pick a seat for this ticket on your seat map.' : '🎟️ General admission: no seat. It shows as the <b>General admission area</b> on your seat map. Online, printed and door sales all come out of this ticket\'s quantity.';
      if (typeof seatTiersChanged === 'function') seatTiersChanged();
    }));
    document.querySelectorAll('[data-xadd]').forEach((b) => (b.onclick = () => {
      syncTiers();
      const i = Number(b.dataset.xadd), t = tiers[i];
      t.addons = t.addons || [];
      if (t.addons.length >= 10) return toast('Up to 10 products per ticket', true);
      t.addons.push({ name: '', price: '', choiceLabel: '', choicesText: '' });
      renderTiers();
      const rows = document.querySelectorAll(`.tier-row[data-idx="${i}"] .addon-row`);
      rows[rows.length - 1]?.querySelector('[data-a=name]')?.focus();
    }));
    document.querySelectorAll('[data-xrm]').forEach((b) => (b.onclick = () => {
      syncTiers();
      const [i, j] = b.dataset.xrm.split('|').map(Number);
      tiers[i].addons.splice(j, 1);
      renderTiers();
    }));
    document.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => {
      syncTiers();
      const t = tiers[Number(b.dataset.rm)];
      if (t.sold && !confirm(`Delete "${t.name}"?\n\n${t.sold} ticket${t.sold === 1 ? ' was' : 's were'} already issued. Those tickets stay valid and stay in your reports; refunds can be made from Orders.\n\nThis ticket type will be removed from sale and from the event page when you save.`)) return;
      tiers.splice(Number(b.dataset.rm), 1); renderTiers();
      if (t.id) toast('Ticket type removed — click Save to apply');
    }));
    // ---- reorder: ↑/↓ buttons and drag by the ⠿ handle (mouse, touch and pen) ----
    const move = (from, to) => { if (to < 0 || to >= tiers.length || from === to) return; syncTiers(); const [t] = tiers.splice(from, 1); tiers.splice(to, 0, t); renderTiers(); };
    document.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => move(Number(b.dataset.up), Number(b.dataset.up) - 1)));
    document.querySelectorAll('[data-down]').forEach((b) => (b.onclick = () => move(Number(b.dataset.down), Number(b.dataset.down) + 1)));
    const box = document.getElementById('tiers');
    box.querySelectorAll('.tier-handle').forEach((h) => (h.onpointerdown = (e) => {
      if (tiers.length < 2) return;
      e.preventDefault();
      syncTiers();
      const row = h.closest('.tier-row');
      row.classList.add('tier-dragging'); box.classList.add('tiers-sorting');
      try { h.setPointerCapture(e.pointerId); } catch {}
      h.onpointermove = (ev) => {
        const others = [...box.querySelectorAll('.tier-row')].filter((r) => r !== row);
        const after = others.find((r) => { const b = r.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
        if (after) { if (row.nextElementSibling !== after) box.insertBefore(row, after); } else if (box.lastElementChild !== row) box.appendChild(row);
        if (ev.clientY < 60) scrollBy(0, -12); else if (ev.clientY > innerHeight - 60) scrollBy(0, 12);
      };
      h.onpointerup = h.onpointercancel = () => {
        h.onpointermove = h.onpointerup = h.onpointercancel = null;
        const order = [...box.querySelectorAll('.tier-row')].map((r) => Number(r.dataset.idx));
        const changed = order.some((v, k) => v !== k);
        tiers = order.map((k) => tiers[k]);
        renderTiers();
        if (changed) toast('Ticket order changed — click Save to apply');
      };
    }));
    document.querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = () => {
      syncTiers();
      const t = tiers[Number(b.dataset.cancel)];
      if (!t.cancelled && !confirm(`Cancel sales for "${t.name}"?\n\nBuyers won't see or be able to buy it. ${t.sold ? 'Tickets already sold stay valid. ' : ''}You can resume sales any time.`)) return;
      t.cancelled = !t.cancelled; renderTiers();
      toast(t.cancelled ? 'Sales cancelled — click Save to apply' : 'Back on sale — click Save to apply');
    }));
    document.querySelectorAll('.tier-row [data-k=kind]').forEach((s) => (s.onchange = () => {
      syncTiers();
      const i = [...document.querySelectorAll('.tier-row')].indexOf(s.closest('.tier-row'));
      if (s.value === 'paid' && !(Number(tiers[i].price) > 0)) tiers[i].price = '';
      if (s.value === 'donation' && tiers[i].price === '') tiers[i].price = 0;
      renderTiers();
    }));
  };
  renderTiers();
  document.getElementById('addTier').onclick = () => {
    syncTiers();
    if (tiers.length >= 10) return toast('Maximum 10 ticket types', true);
    tiers.push({ name: '', kind: 'paid', price: '', suggested: '', ssDate: '', ssTime: '', seDate: '', seTime: '', quantity: 50, sold: 0, description: '', visibility: 'public' }); renderTiers();
  };

  // ---- schedule: times a day × days (create only) ----
  const pad = (n) => String(n).padStart(2, '0');
  const dLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const tLocal = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const toIso = (x) => {
    const st = new Date(`${x.date}T${x.start}`); let en = new Date(`${x.date}T${x.end}`);
    if (!isNaN(st) && !isNaN(en) && en <= st) en = new Date(en.getTime() + 86400000);
    return { startsAt: isNaN(st) ? '' : st.toISOString(), endsAt: isNaN(en) ? '' : en.toISOString(), label: x.label || '', date: x.date };
  };
  const SLOT_DEFAULTS = {
    1: [{ label: '', start: tLocal(new Date(v.startsAt)), end: tLocal(new Date(v.endsAt)) }],
    2: [{ label: 'Morning', start: '10:00', end: '13:00' }, { label: 'Evening', start: '19:00', end: '22:00' }],
    3: [{ label: 'Morning', start: '09:00', end: '11:30' }, { label: 'Midday', start: '13:00', end: '15:30' }, { label: 'Evening', start: '19:00', end: '22:00' }],
  };
  let slots = SLOT_DEFAULTS[1].map((x) => ({ ...x }));
  let days = [dLocal(new Date(v.startsAt))];
  let sessions = [];
  const $id = (x) => document.getElementById(x);
  const readSlots = () => $id('slotRows')?.querySelectorAll('.slot-row').forEach((r, i) => { const g = (k) => r.querySelector(`[data-k="${k}"]`).value; slots[i] = { label: g('label').trim(), start: g('start'), end: g('end') }; });
  const readDays = () => $id('dayRows')?.querySelectorAll('[data-day]').forEach((inp, i) => { days[i] = inp.value; });
  const readSessions = () => $id('sessRows')?.querySelectorAll('.sess-row').forEach((r, i) => { const g = (k) => r.querySelector(`[data-k="${k}"]`).value; sessions[i] = { date: g('date'), start: g('start'), end: g('end'), label: g('label') }; });
  const fmtD = (d) => { const x = new Date(`${d}T12:00`); return isNaN(x) ? '?' : x.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); };
  const fmtT = (t) => { const x = new Date(`2000-01-01T${t}`); return isNaN(x) ? '?' : x.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
  const buildShows = () => {
    if (ev) return [];
    if ($id('dayMode').value === 'custom') { readSessions(); return sessions.map((x) => ({ ...x })); }
    readSlots(); readDays();
    const useDays = $id('dayMode').value === 'one' ? days.slice(0, 1) : days;
    const out = [];
    for (const d of useDays) for (const sl of slots) out.push({ date: d, start: sl.start, end: sl.end, label: slots.length > 1 ? sl.label : '' });
    return out;
  };
  const renderSummary = () => {
    if (ev) return;
    renderDayFly();
    const shows = buildShows().filter((x) => x.date && x.start && x.end);
    const el = $id('schedSummary');
    if (!shows.length) { el.innerHTML = ''; return; }
    const nDays = new Set(shows.map((x) => x.date)).size;
    el.innerHTML = shows.length === 1
      ? `🗓️ <strong>1 show</strong>: ${esc(fmtD(shows[0].date))}, ${esc(fmtT(shows[0].start))} – ${esc(fmtT(shows[0].end))}`
      : `🔁 <strong>${shows.length} shows</strong> on ${nDays} day${nDays > 1 ? 's' : ''}. Each show gets its <strong>own tickets, stock and guest list</strong>, and guests pick the one they want.
        <div class="sum-list">${shows.slice(0, 12).map((x) => `<span>${esc(fmtD(x.date))} · ${esc(fmtT(x.start))}${x.label ? ' · ' + esc(x.label) : ''}</span>`).join('')}${shows.length > 12 ? `<span>+${shows.length - 12} more</span>` : ''}</div>`;
  };
  const renderSlots = () => {
    $id('slotRows').innerHTML = slots.map((x, i) => `<div class="slot-row${slots.length > 1 ? '' : ' one'}">
      ${slots.length > 1 ? `<input data-k="label" maxlength="60" value="${esc(x.label)}" aria-label="Name of show ${i + 1}" placeholder="Name" />` : '<input data-k="label" type="hidden" value="" />'}
      <label class="mini">Starts<input type="time" data-k="start" value="${esc(x.start)}" aria-label="Show ${i + 1} starts" /></label>
      <label class="mini">Ends<input type="time" data-k="end" value="${esc(x.end)}" aria-label="Show ${i + 1} ends" /></label></div>`).join('');
    $id('slotRows').querySelectorAll('input').forEach((i) => i.addEventListener('input', renderSummary));
  };
  const renderDays = () => {
    const many = $id('dayMode').value === 'many';
    $id('dayLabel').textContent = many ? 'Days' : 'Date';
    $id('dayTools').classList.toggle('hidden', !many);
    const list = many ? days : days.slice(0, 1);
    $id('dayRows').innerHTML = list.map((d, i) => `<div class="day-row${many ? '' : ' solo'}"><input type="date" data-day value="${esc(d)}" aria-label="Day ${i + 1}" />${many ? `<button type="button" class="btn btn-ghost btn-sm" data-rmday="${i}" title="Remove day" ${list.length < 2 ? 'disabled' : ''}>✕</button>` : ''}</div>`).join('');
    $id('dayRows').querySelectorAll('[data-rmday]').forEach((b) => (b.onclick = () => { readDays(); days.splice(Number(b.dataset.rmday), 1); renderDays(); renderSummary(); }));
    $id('dayRows').querySelectorAll('input').forEach((i) => i.addEventListener('input', () => { readDays(); renderSummary(); }));
  };
  const renderSessions = () => {
    $id('sessRows').innerHTML = sessions.map((x, i) => `<div class="sess-row">
      <input type="date" data-k="date" value="${esc(x.date)}" aria-label="Show ${i + 1} date" />
      <input type="time" data-k="start" value="${esc(x.start)}" aria-label="Show ${i + 1} starts" />
      <input type="time" data-k="end" value="${esc(x.end)}" aria-label="Show ${i + 1} ends" />
      <input type="text" data-k="label" maxlength="60" value="${esc(x.label)}" placeholder="e.g. Early show" aria-label="Show ${i + 1} name" />
      <button type="button" class="btn btn-ghost btn-sm" data-rm="${i}" title="Remove" ${sessions.length < 2 ? 'disabled' : ''}>✕</button></div>`).join('');
    $id('sessRows').querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { readSessions(); sessions.splice(Number(b.dataset.rm), 1); renderSessions(); renderSummary(); }));
    $id('sessRows').querySelectorAll('input').forEach((i) => i.addEventListener('input', renderSummary));
  };
  if (!ev) {
    const applyMode = () => {
      const mode = $id('dayMode').value;
      const custom = mode === 'custom';
      if (custom && !sessions.length) { readSlots(); readDays(); sessions = buildShowsFrom(); }
      $id('slotBox').classList.toggle('hidden', custom);
      $id('dayBox').classList.toggle('hidden', custom);
      $id('customBox').classList.toggle('hidden', !custom);
      $id('perDay').disabled = custom;
      if (custom) renderSessions(); else renderDays();
      renderSummary();
    };
    const buildShowsFrom = () => { const out = []; for (const d of days) for (const sl of slots) out.push({ date: d, start: sl.start, end: sl.end, label: slots.length > 1 ? sl.label : '' }); return out; };
    $id('perDay').onchange = () => {
      readSlots();
      const n = Number($id('perDay').value);
      const keepFirst = slots[0];
      slots = SLOT_DEFAULTS[n].map((x) => ({ ...x }));
      if (n === 1 && keepFirst) slots[0] = { ...keepFirst, label: '' };
      renderSlots(); renderSummary();
    };
    $id('dayMode').onchange = () => {
      readDays();
      if ($id('dayMode').value === 'many' && days.length < 2) { const d = new Date(`${days[0]}T12:00`); d.setDate(d.getDate() + 1); days.push(dLocal(d)); }
      applyMode();
    };
    $id('addDay').onclick = () => { readDays(); const d = new Date(`${days[days.length - 1]}T12:00`); if (!isNaN(d)) d.setDate(d.getDate() + 1); days.push(isNaN(d) ? '' : dLocal(d)); renderDays(); renderSummary(); };
    $id('repFill').onclick = () => {
      readDays();
      const every = $id('repEvery').value; const n = Math.max(2, Math.min(60, Number($id('repCount').value) || 2));
      const d0 = new Date(`${days[0]}T12:00`); if (isNaN(d0)) return toast('Pick the first day first', true);
      days = Array.from({ length: n }, (_, i) => { const d = new Date(d0); if (every === 'month') d.setMonth(d.getMonth() + i); else d.setDate(d.getDate() + i * Number(every)); return dLocal(d); });
      renderDays(); renderSummary(); toast(`${n} days filled in`);
    };
    $id('addSess').onclick = () => { readSessions(); const last = sessions[sessions.length - 1] || { date: days[0], start: '19:00', end: '22:00' }; const d = new Date(`${last.date}T12:00`); if (!isNaN(d)) d.setDate(d.getDate() + 1); sessions.push({ date: isNaN(d) ? last.date : dLocal(d), start: last.start, end: last.end, label: '' }); renderSessions(); renderSummary(); };
    renderSlots(); applyMode();
  }

  // ---- in person or virtual ----
  const fmtSync = () => {
    const online = (document.querySelector('#evForm [name=format]:checked') || {}).value === 'virtual';
    const inp = document.querySelector('#evForm .ev-inperson'), onl = document.querySelector('#evForm .ev-online');
    inp.classList.toggle('hidden', online); onl.classList.toggle('hidden', !online);
    inp.querySelectorAll('input,select,textarea,button').forEach((x) => { x.disabled = online; });
    onl.querySelectorAll('input').forEach((x) => { x.disabled = !online; });
    document.querySelector('#evForm .ev-seat-virtual').classList.toggle('hidden', !online);
    document.querySelector('#evForm .ev-seat-body').classList.toggle('hidden', online);
    if (!online) setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
  };
  document.querySelectorAll('#evForm [name=format]').forEach((r) => r.addEventListener('change', fmtSync));
  document.querySelectorAll('#evForm [name=format]').forEach((r) => r.addEventListener('change', seatOptSync));
  fmtSync();

  // ---- assigned seating: the seat map designer (sections of any shape on a map, plus stage, bar, doors …) ----
  const seatSold = new Set((v.seating && v.seating.taken) || []);
  const newSecId = () => 'sec_' + Math.random().toString(36).slice(2, 10);
  const newObjId = () => 'ob_' + Math.random().toString(36).slice(2, 10);
  const rowModeOf = (s) => (!s.rowNames || !s.rowNames.length ? 'letters' : s.rowNames.every((x, i) => String(x) === String(i + 1)) ? 'numbers' : 'custom');
  const kindOf = (s) => (s.layout === 'rows' ? s.form || 'rect' : s.layout || 'count');
  const ROWS_KINDS = ['rect', 'arc', 'circle', 'diamond', 'poly'];
  const oldMap = (v.seating && v.seating.map) || {};
  const seat = {
    on: !!(v.seating && (v.seating.sections || []).length),
    sel: null, selObj: null, mode: '', draft: [], tol: 48, full: false,
    map: { bg: oldMap.bg || '', bgOpacity: oldMap.bgOpacity ?? 0.6, objects: (oldMap.objects || []).map((o) => ({ ...o })) },
    sections: ((v.seating && v.seating.sections) || []).map((s, i, all) => {
      const spot = s.x === undefined || s.y === undefined ? autoSpot(i, all.length) : [s.x, s.y];
      return {
        id: s.id, name: s.name, zone: s.zone || '', tier: tiers.find((t) => t.id === s.tierId) || null, kind: kindOf(s), look: s.look || 'chair',
        count: s.count || 50, rows: s.rows || 5, cols: s.cols || 10, rowMode: rowModeOf(s), rowNamesText: (s.rowNames || []).join(', '),
        rowSeatsText: !s.form || s.form === 'rect' || s.form === 'arc' ? (s.rowSeats || []).join(', ') : '',
        tables: s.tables || 10, perTable: s.perTable || 8, shape: s.shape || 'round', tableNamesText: (s.tableNames || []).join(', '),
        seatNames: { ...(s.seatNames || {}) }, seatLooks: { ...(s.seatLooks || {}) }, blocked: [...(s.blocked || [])],
        x: spot[0], y: spot[1], rot: s.rot || 0, gap: s.gap || 16, color: s.color || '', curve: s.curve || 90, poly: s.poly ? s.poly.map((p) => [...p]) : null,
      };
    }),
  };
  const blankSec = (n, kind = 'rect') => {
    const [x, y] = autoSpot(n, n + 1);
    return { id: newSecId(), name: n ? `Section ${n + 1}` : 'Main floor', zone: '', tier: null, kind, look: 'chair', count: 50, rows: kind === 'circle' || kind === 'diamond' ? 9 : 5, cols: kind === 'circle' || kind === 'diamond' ? 9 : 10,
      rowMode: 'letters', rowNamesText: '', rowSeatsText: '', tables: 6, perTable: 8, shape: 'round', tableNamesText: '', seatNames: {}, seatLooks: {}, blocked: [],
      x, y, rot: 0, gap: 16, color: SEAT_COLORS[n % SEAT_COLORS.length], curve: 90, poly: null };
  };
  const defaultObjects = () => [{ id: newObjId(), type: 'stage', label: '', x: 500, y: 48, w: 380, h: 60, rot: 0, shape: 'rect' }];
  const tierKey = (t) => t.id || '__t' + tiers.indexOf(t);
  const splitNames = (txt) => String(txt || '').split(',').map((x) => x.trim());
  const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(x)) || lo));
  const secOut = (s, safe) => {
    const o = { id: s.id, name: String(s.name || '').trim() || (safe ? 'Section' : ''), tierId: s.tier && tiers.includes(s.tier) ? tierKey(s.tier) : '', look: s.look };
    if (String(s.zone || '').trim()) o.zone = String(s.zone).trim();
    const k = s.kind;
    if (ROWS_KINDS.includes(k)) {
      o.layout = 'rows';
      if (k === 'poly') {
        const rows = polyFill(s.poly, Number(s.gap) || 16);
        o.form = 'poly'; o.poly = s.poly; o.rows = Math.max(1, rows.length); o.cols = Math.max(1, ...rows.map((r) => r.length));
        o.rowSeats = rows.length ? rows.map((r) => r.length) : [1];
      } else {
        o.rows = safe ? clampN(s.rows, 1, 80) : Number(s.rows); o.cols = safe ? clampN(s.cols, 1, 80) : Number(s.cols);
        if (k === 'circle' || k === 'diamond') { o.form = k; o.rowSeats = shapeRowSeats(k, clampN(s.rows, 1, 80), clampN(s.cols, 1, 80)); }
        else {
          if (k === 'arc') { o.form = 'arc'; o.curve = clampN(s.curve, 10, 300); }
          const rs = splitNames(s.rowSeatsText).filter(Boolean).map(Number);
          if (rs.length) o.rowSeats = Array.from({ length: clampN(s.rows, 1, 80) }, (_, i) => clampN(rs[i] ?? s.cols, 1, clampN(s.cols, 1, 80)));
        }
      }
      if (s.rowMode === 'numbers') o.rowNames = Array.from({ length: Math.min(80, o.rows || 0) }, (_, i) => String(i + 1));
      else if (s.rowMode === 'custom') o.rowNames = splitNames(s.rowNamesText).slice(0, o.rows);
    } else if (k === 'tables') {
      o.layout = 'tables'; o.tables = safe ? clampN(s.tables, 1, 150) : Number(s.tables); o.perTable = safe ? clampN(s.perTable, 1, 20) : Number(s.perTable); o.shape = s.shape;
      const tn = splitNames(s.tableNamesText).slice(0, o.tables); if (tn.some(Boolean)) o.tableNames = tn;
    } else { o.layout = 'count'; o.count = safe ? clampN(s.count, 1, 2000) : Number(s.count); }
    o.x = Math.round(s.x * 10) / 10; o.y = Math.round(s.y * 10) / 10;
    if (s.rot) o.rot = Math.round(s.rot);
    o.gap = Number(s.gap) || 16;
    if (s.color) o.color = s.color;
    const sn = {}; for (const [kk, val] of Object.entries(s.seatNames || {})) if (val) sn[kk] = val; if (Object.keys(sn).length) o.seatNames = sn;
    if (Object.keys(s.seatLooks || {}).length) o.seatLooks = { ...s.seatLooks };
    if ((s.blocked || []).length) o.blocked = [...s.blocked];
    return o;
  };
  const mapOut = () => ({ ...(seat.map.bg ? { bg: seat.map.bg, bgOpacity: Number(seat.map.bgOpacity) } : {}), objects: seat.map.objects });
  // the chart as the designer and the server see it (sizes kept inside the limits so the drawing never runs away)
  const previewChart = () => ({ sections: seat.sections.map((s) => secOut(s, true)), map: mapOut() });
  const tierLabel = (t, i) => (String(t.name || '').trim() || `Ticket type ${i + 1}`);
  const tierOpts = (s) => `<option value="">All seated ticket types</option>${tiers.map((t, i) => (t.seated === false && s.tier !== t ? '' : `<option value="${i}" ${s.tier === t ? 'selected' : ''}>${esc(tierLabel(t, i))}${t.seated === false ? ' ⚠️ general admission (no seats)' : ''}</option>`)).join('')}`;
  const tierNameOf = (id) => { const i = tiers.findIndex((t) => tierKey(t) === id); return i >= 0 ? tierLabel(tiers[i], i) : ''; };
  const $sb = () => document.getElementById('seatBuilder');
  const secBy = (id) => seat.sections.find((x) => x.id === id);
  const objBy = (id) => seat.map.objects.find((x) => x.id === id);
  const seatsOf = (chart, id) => seatList(chart).filter((x) => x.sec.id === id);
  const drawTotal = (chart) => {
    const list = seatList(chart).filter((x) => !x.blocked);
    const per = new Map();
    for (const x of list) per.set(x.tierId, (per.get(x.tierId) || 0) + 1);
    const tierBits = tiers.map((t, i) => { if (t.seated === false) return `<span>${esc(tierLabel(t, i))}: <b>🎟️ general admission</b></span>`; const n = (per.get(tierKey(t)) || 0) + (per.get('') || 0); return `<span>${esc(tierLabel(t, i))}: <b>${n}</b> seat${n === 1 ? '' : 's'}</span>`; });
    const blocked = seatList(chart).length - list.length;
    const el = document.getElementById('seatTotal');
    if (el) el.innerHTML = `🪑 <strong>${list.length.toLocaleString()} seat${list.length === 1 ? '' : 's'}</strong> for sale${list.length > 5000 ? ' <span class="req">(the most is 5,000)</span>' : ''}${blocked ? ` <span class="muted small">· ${blocked} not for sale</span>` : ''} <span class="muted small">· ${seat.sections.length} section${seat.sections.length === 1 ? '' : 's'}</span><div class="seat-tierbits">${tierBits.join('')}</div>`;
  };
  const drawBoard = () => {
    const chart = previewChart();
    drawTotal(chart);
    const b = document.getElementById('sdBoard'); if (!b) return;
    b.innerHTML = seatPlanSvg(chart, { edit: true, sel: seat.sel, selObj: seat.selObj, draft: seat.mode === 'draw' ? seat.draft : null,
      state: (x) => (seatSold.has(x.id) ? 'sold' : x.blocked ? 'blocked' : ''), note: (sec, seats) => `${seats.filter((x) => !x.blocked).length}` });
    b.classList.toggle('sd-drawing', !!seat.mode);
    // section summaries in the list
    for (const s of chart.sections) { const el = document.querySelector(`.seat-sec[data-sid="${s.id}"] .seat-sec-n`); if (el) el.textContent = `${seatsOf(chart, s.id).filter((x) => !x.blocked).length} seats`; }
  };
  const field = (label, html, hint) => `<label class="seat-f"><span>${label}</span>${html}${hint ? `<small class="muted">${hint}</small>` : ''}</label>`;
  const num = (k, s, lo, hi) => `<input type="number" data-sk="${k}" min="${lo}" max="${hi}" step="1" value="${esc(s[k])}" required />`;
  const secCard = (s, i) => {
    const k = s.kind, rowsLike = ROWS_KINDS.includes(k);
    return `<details class="seat-sec" data-si="${i}" data-sid="${esc(s.id)}" style="--c:${esc(s.color || SEAT_COLORS[i % SEAT_COLORS.length])}" ${seat.sel === s.id ? 'open' : ''}>
      <summary><span class="seat-sec-dot"></span><strong>${esc(secFull({ zone: s.zone, name: s.name }) || 'Section')}</strong><span class="muted small seat-sec-k">${esc((SEAT_FORMS.find((f) => f[0] === k) || ['', ''])[1])}</span><span class="muted small seat-sec-n"></span></summary>
      <div class="seat-grid">
        ${field('Group <small class="muted">(optional)</small>', `<input data-sk="zone" maxlength="40" value="${esc(s.zone)}" placeholder="e.g. VIP" />`, 'Sections in the same group, like VIP Front and VIP Back')}
        ${field('Section name <span class="req">*</span>', `<input data-sk="name" maxlength="40" required value="${esc(s.name)}" placeholder="e.g. Front, Balcony, Stage left" />`)}
        ${field('Ticket type', `<select data-sk="tier">${tierOpts(s)}</select>`, 'Which tickets can sit here')}
        ${field('Shape / layout', `<select data-sk="kind">${SEAT_FORMS.map(([kk, l]) => `<option value="${kk}" ${k === kk ? 'selected' : ''} ${kk === 'poly' && !s.poly ? 'disabled' : ''}>${l}</option>`).join('')}</select>`, k === 'poly' ? 'Drawn on the map. Drag its corner dots to reshape it.' : '')}
        ${field('Seat style', `<select data-sk="look">${SEAT_LOOKS.map(([kk, l]) => `<option value="${kk}" ${s.look === kk ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
        ${field('Colour', `<input type="color" data-sk="color" value="${esc(s.color || SEAT_COLORS[i % SEAT_COLORS.length])}" />`)}
        ${k === 'rect' || k === 'arc' ? `
          ${field('Rows <span class="req">*</span>', num('rows', s, 1, 80))}
          ${field('Seats per row <span class="req">*</span>', num('cols', s, 1, 80))}
          ${field('Different seats per row <small class="muted">(optional)</small>', `<input data-sk="rowSeatsText" maxlength="400" value="${esc(s.rowSeatsText)}" placeholder="e.g. 8, 10, 12, 12" />`, 'Front row first, separated with commas')}`
        : k === 'circle' || k === 'diamond' ? `
          ${field('Rows deep <span class="req">*</span>', num('rows', s, 1, 80))}
          ${field('Seats across (widest row) <span class="req">*</span>', num('cols', s, 1, 80))}`
        : k === 'tables' ? `
          ${field('Tables <span class="req">*</span>', num('tables', s, 1, 150))}
          ${field('Seats per table <span class="req">*</span>', num('perTable', s, 1, 20))}
          ${field('Table shape', `<select data-sk="shape">${TABLE_SHAPES.map(([kk, l]) => `<option value="${kk}" ${s.shape === kk ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
          ${field('Table names', `<input data-sk="tableNamesText" maxlength="2000" value="${esc(s.tableNamesText)}" placeholder="e.g. VIP 1, VIP 2, Birthday table" />`, 'Optional. Separate with commas. Blank = Table 1, Table 2…')}`
        : k === 'count' ? field('Number of seats <span class="req">*</span>', num('count', s, 1, 2000)) : ''}
        ${rowsLike ? `
          ${field('Row names', `<select data-sk="rowMode"><option value="letters" ${s.rowMode === 'letters' ? 'selected' : ''}>Letters: A, B, C…</option><option value="numbers" ${s.rowMode === 'numbers' ? 'selected' : ''}>Numbers: 1, 2, 3…</option><option value="custom" ${s.rowMode === 'custom' ? 'selected' : ''}>My own names</option></select>`)}
          ${s.rowMode === 'custom' ? field('Your row names', `<input data-sk="rowNamesText" maxlength="800" value="${esc(s.rowNamesText)}" placeholder="e.g. AA, BB, CC" />`, 'Separate with commas, front row first') : ''}` : ''}
      </div>
      <div class="seat-sec-acts"><button type="button" class="btn btn-ghost btn-sm" data-sact="seats">🪑 Edit single seats</button><button type="button" class="btn btn-ghost btn-sm" data-sact="dup">⧉ Duplicate</button><button type="button" class="btn btn-ghost btn-sm" data-sact="del" ${seat.sections.length < 2 ? 'disabled' : ''}>🗑 Remove section</button></div>
    </details>`;
  };
  const drawTools = () => {
    const el = document.getElementById('sdTools'); if (!el) return;
    const s = seat.sel && secBy(seat.sel), ob = seat.selObj && objBy(seat.selObj);
    if (s) {
      el.innerHTML = `<div class="sd-tool"><strong><span class="seat-sec-dot" style="--c:${esc(s.color)}"></span>${esc(secFull({ zone: s.zone, name: s.name }) || 'Section')}</strong>
        <label>↻ Turn <input type="range" data-tk="rot" min="-180" max="180" step="5" value="${esc(s.rot || 0)}" /> <b>${esc(s.rot || 0)}°</b></label>
        <label>Seat size <input type="range" data-tk="gap" min="8" max="40" step="1" value="${esc(s.gap)}" /></label>
        ${s.kind === 'arc' ? `<label>◠ Curve <input type="range" data-tk="curve" min="10" max="300" step="5" value="${esc(s.curve)}" /></label>` : ''}
        <button type="button" class="btn btn-ghost btn-sm" data-sact="edit">✏️ Section settings</button>
        <button type="button" class="btn btn-ghost btn-sm" data-sact="seats">🪑 Edit single seats</button>
        <button type="button" class="btn btn-ghost btn-sm" data-sact="dup">⧉ Duplicate</button>
        <button type="button" class="btn btn-ghost btn-sm" data-sact="del" ${seat.sections.length < 2 ? 'disabled' : ''}>🗑 Remove</button></div>`;
    } else if (ob) {
      el.innerHTML = `<div class="sd-tool"><strong>${esc(mapObjInfo(ob.type)[1])}</strong>
        <label>Text <input data-ok="label" maxlength="30" value="${esc(ob.label)}" placeholder="${esc(mapObjInfo(ob.type)[2])}" /></label>
        <label>Shape <select data-ok="shape">${OBJ_SHAPES.map(([kk, l]) => `<option value="${kk}" ${ob.shape === kk ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Width <input type="range" data-ok="w" min="10" max="1000" step="5" value="${esc(ob.w)}" /></label>
        <label>Height <input type="range" data-ok="h" min="10" max="625" step="5" value="${esc(ob.h)}" /></label>
        <label>↻ Turn <input type="range" data-ok="rot" min="-180" max="180" step="5" value="${esc(ob.rot || 0)}" /></label>
        <label>Colour <input type="color" data-ok="color" value="${esc(ob.color || mapObjInfo(ob.type)[3] || '#22263a')}" /></label>
        <button type="button" class="btn btn-ghost btn-sm" data-oact="dup">⧉ Duplicate</button>
        <button type="button" class="btn btn-ghost btn-sm" data-oact="del">🗑 Remove</button></div>`;
    } else el.innerHTML = '';
  };
  const hint = () => {
    const h = document.getElementById('sdHint'); if (!h) return;
    if (seat.mode === 'draw') h.innerHTML = `<strong>✏️ Drawing a section:</strong> click around the area to put its corners${seat.map.bg ? ' (follow the outline on your venue picture)' : ''}. Click the first dot to finish. <button type="button" class="btn btn-green btn-sm" id="sdDrawDone" ${seat.draft.length < 3 ? 'disabled' : ''}>✓ Finish shape</button> <button type="button" class="btn btn-ghost btn-sm" id="sdDrawUndo" ${seat.draft.length ? '' : 'disabled'}>↶ Undo corner</button> <button type="button" class="btn btn-ghost btn-sm" id="sdDrawCancel">Cancel</button>`;
    else if (seat.mode === 'wand') h.innerHTML = `<strong>🪄 Magic select:</strong> click inside an outlined area of your venue picture (like "Stage left"). It finds the outline and fills it with seats. <label class="sd-tol">Colour match <input type="range" id="sdTol" min="10" max="120" value="${seat.tol}" /></label> <button type="button" class="btn btn-ghost btn-sm" id="sdDrawCancel">Done</button>`;
    else h.innerHTML = 'Drag sections and map items to move them. Click one to change it. <strong>Tip:</strong> upload your venue plan, then use 🪄 Magic select or ✏️ Draw a section to trace each area.';
    const d = document.getElementById('sdDrawDone'); if (d) d.onclick = finishDraw;
    const u = document.getElementById('sdDrawUndo'); if (u) u.onclick = () => { seat.draft.pop(); drawBoard(); hint(); };
    const c = document.getElementById('sdDrawCancel'); if (c) c.onclick = () => { seat.mode = ''; seat.draft = []; drawBoard(); hint(); bar(); };
    const t = document.getElementById('sdTol'); if (t) t.oninput = () => { seat.tol = Number(t.value); };
  };
  const bar = () => { document.querySelectorAll('#sdDraw, #sdWand').forEach((b) => b.classList.toggle('on', seat.mode === (b.id === 'sdDraw' ? 'draw' : 'wand'))); };
  const select = (id, obj) => {
    seat.sel = obj ? null : id; seat.selObj = obj ? id : null;
    document.querySelectorAll('#sdSecs .seat-sec').forEach((d) => { if (d.dataset.sid === seat.sel) d.open = true; });
    drawBoard(); drawTools();
  };
  const addPolySection = (poly, nameHint) => {
    if (seat.sections.length >= 40) return toast('A seating chart can have up to 40 sections', true);
    const s = blankSec(seat.sections.length, 'poly');
    s.poly = poly; s.name = nameHint || `Section ${seat.sections.length + 1}`;
    [s.x, s.y] = polyCenter(poly);
    const rows = polyFill(poly, s.gap);
    if (!rows.length) { s.gap = 10; }
    seat.sections.push(s);
    seat.sel = s.id; seat.selObj = null;
    renderSeating();
    const card = document.querySelector(`.seat-sec[data-sid="${s.id}"]`);
    if (card) { card.open = true; card.scrollIntoView({ block: 'nearest' }); const n = card.querySelector('[data-sk=name]'); n.focus(); n.select(); }
    toast(`New section with ${polyFill(poly, s.gap).reduce((a, r) => a + r.length, 0)} seats. Give it a name.`);
  };
  function finishDraw() {
    if (seat.draft.length < 3) return;
    const poly = seat.draft.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
    seat.mode = ''; seat.draft = [];
    addPolySection(poly);
  }
  const addGroup = (f) => {
    const parts = splitNames(f.parts).filter(Boolean).slice(0, 10);
    if (!parts.length) return toast('Type the parts of the group, like Front, Middle, Back', true);
    if (seat.sections.length + parts.length > 40) return toast('A seating chart can have up to 40 sections', true);
    const rows = clampN(f.rows, 1, 80), cols = clampN(f.cols, 1, 80);
    const side = f.arrange === 'side';
    // fit the group on the board
    const gap = Math.max(8, Math.min(16, Math.floor(side ? (900 / parts.length - 30) / cols : 900 / cols), Math.floor(side ? 480 / rows : (480 / parts.length - 30) / rows)));
    const w = cols * gap + 40, h = rows * gap + 40;
    const top = 130;
    parts.forEach((p, i) => {
      const s = blankSec(seat.sections.length, f.kind);
      Object.assign(s, { zone: f.zone.trim(), name: p, rows, cols, gap, look: f.look, color: f.color, tier: f.tier === '' ? null : tiers[Number(f.tier)] || null,
        x: side ? 500 + (i - (parts.length - 1) / 2) * w : 500, y: side ? top + h / 2 : top + h / 2 + i * h });
      seat.sections.push(s);
    });
    renderSeating();
    toast(`Added ${parts.length} section${parts.length === 1 ? '' : 's'} to "${f.zone || 'the map'}"`);
  };
  // pop-out to change single seats: name, chair style, not for sale
  const openSeatEditor = (sid) => {
    const s = secBy(sid); if (!s) return;
    let tool = 'name';
    const box = document.createElement('div');
    box.className = 'tj-root seat-host';
    const draw = () => {
      const chart = previewChart();
      box.innerHTML = `<div class="seat-modal"><div class="seat-modal-box seat-zoom" role="dialog" aria-modal="true" aria-label="Edit single seats">
        <div class="seat-modal-head"><div><h2>🪑 ${esc(secFull({ zone: s.zone, name: s.name }) || 'Section')}</h2><div class="muted small">Pick a tool, then click seats.</div></div><button type="button" class="seat-x" data-close aria-label="Close">×</button></div>
        <div class="sd-seattools" role="radiogroup" aria-label="Tool">${[['name', '✏️ Name a seat'], ['chair', '🪑 Chair'], ['lounge', '🛋️ Lounge'], ['stool', '🍸 Bar stool'], ['accessible', '♿ Wheelchair'], ['block', '🚫 Not for sale / back on sale']].map(([k, l]) => `<label class="sd-chip${tool === k ? ' on' : ''}"><input type="radio" name="sdTool" value="${k}" ${tool === k ? 'checked' : ''} /> ${l}</label>`).join('')}</div>
        <div class="seat-modal-map">${seatPlanSvg(chart, { only: sid, numbers: true, edit: false, state: (x) => (seatSold.has(x.id) ? 'sold' : x.blocked ? 'blocked' : '') })}</div>
        <div class="seat-modal-foot"><span class="small muted">${(s.blocked || []).length} not for sale · ${Object.keys(s.seatLooks || {}).length} with their own style · ${Object.keys(s.seatNames || {}).length} named</span><span class="seat-modal-btns"><button type="button" class="btn btn-primary" data-close>Done</button></span></div>
      </div></div>`;
    };
    const close = () => { box.remove(); document.removeEventListener('keydown', onKey); drawBoard(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    box.addEventListener('change', (e) => { if (e.target.name === 'sdTool') { tool = e.target.value; draw(); } });
    box.addEventListener('click', (e) => {
      if (e.target.classList.contains('seat-modal') || e.target.closest('[data-close]')) return close();
      const b = e.target.closest('[data-seat]'); if (!b) return;
      const id = b.dataset.seat, key = id.split('.')[1];
      if (tool === 'name') {
        const got = prompt(`Name for ${b.getAttribute('aria-label').replace(/ \(.*\)$/, '')}\n(leave empty to use the normal number)`, s.seatNames[key] || '');
        if (got === null) return;
        const nm = got.replace(/\s+/g, ' ').trim().slice(0, 30);
        if (nm) s.seatNames[key] = nm; else delete s.seatNames[key];
      } else if (tool === 'block') {
        if (seatSold.has(id)) return toast('This seat is already sold, so it stays on sale', true);
        const i = s.blocked.indexOf(key); if (i >= 0) s.blocked.splice(i, 1); else s.blocked.push(key);
      } else if (tool === s.look) delete s.seatLooks[key];
      else s.seatLooks[key] = tool;
      draw();
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(box);
    draw();
  };
  const sectionAction = (act, id) => {
    const i = seat.sections.findIndex((x) => x.id === id); if (i < 0) return;
    const s = seat.sections[i];
    if (act === 'del') {
      if (seat.sections.length < 2) return;
      if (seatList({ sections: [secOut(s, true)] }).some((x) => seatSold.has(x.id))) return toast('Seats in this section are already sold, so it can\'t be removed', true);
      if (!confirm(`Remove "${secFull({ zone: s.zone, name: s.name }) || 'this section'}"?`)) return;
      seat.sections.splice(i, 1); seat.sel = null; renderSeating();
    } else if (act === 'dup') {
      if (seat.sections.length >= 40) return toast('A seating chart can have up to 40 sections', true);
      const c = JSON.parse(JSON.stringify({ ...s, tier: null }));
      c.tier = s.tier; c.id = newSecId(); c.name = `${s.name} (copy)`.slice(0, 40); c.blocked = []; c.seatNames = {};
      if (c.poly) c.poly = c.poly.map(([x, y]) => [Math.min(MAP_W, x + 30), Math.min(MAP_H, y + 30)]);
      c.x = Math.min(MAP_W - 20, s.x + 30); c.y = Math.min(MAP_H - 20, s.y + 30);
      seat.sections.splice(i + 1, 0, c); seat.sel = c.id; renderSeating();
    } else if (act === 'seats') openSeatEditor(id);
    else if (act === 'edit') { const d = document.querySelector(`.seat-sec[data-sid="${id}"]`); if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'center' }); d.querySelector('[data-sk=name]').focus(); } }
  };
  // general admission tickets on a seated event are shown as one "General admission" area on the map
  const gaAreaSync = () => {
    if (!seat.on || !tiers.some((t) => t.seated === false && !t.cancelled) || seat.map.objects.some((o) => o.type === 'ga')) return false;
    seat.map.objects.push({ id: newObjId(), type: 'ga', label: '', x: 500, y: 560, w: 300, h: 90, rot: 0, shape: 'rect' });
    return true;
  };
  seatTiersChanged = () => { if (!seat.on) return; gaAreaSync(); renderSeating(); };
  const renderSeating = () => {
    document.querySelectorAll('#evForm [name=seatMode]').forEach((r) => { r.checked = (r.value === 'seats') === seat.on; });
    seatOptSync();
    gaAreaSync();
    const sb = $sb();
    sb.classList.toggle('hidden', !seat.on);
    if (!seat.on) { sb.innerHTML = ''; return; }
    sb.innerHTML = `
      ${seatSold.size ? `<div class="notice">🪑 ${seatSold.size} seat${seatSold.size === 1 ? ' is' : 's are'} already sold. Sold seats can't be removed from the chart.</div>` : ''}
      <div class="seat-total" id="seatTotal"></div>
      <div class="sd${seat.full ? ' sd-fullscreen' : ''}" id="sd">
        <div class="sd-top"><strong class="sd-title">🗺️ Seat map designer</strong><button type="button" class="btn btn-ghost btn-sm" id="sdFull">${seat.full ? '✕ Close full screen' : '⤢ Full screen'}</button></div>
        <div class="sd-bar">
          <select id="sdAddSec" aria-label="Add a section"><option value="">＋ Add a section…</option>${[['rect', '▦ Straight rows'], ['arc', '◠ Curved rows'], ['circle', '● Circle'], ['square', '■ Square'], ['diamond', '◆ Diamond'], ['tables', '◯ Tables'], ['count', '#️⃣ Just a number of seats']].map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
          <button type="button" class="btn btn-ghost btn-sm" id="sdGroup">＋ Group of sections</button>
          <button type="button" class="btn btn-ghost btn-sm" id="sdDraw">✏️ Draw a section</button>
          <button type="button" class="btn btn-ghost btn-sm" id="sdWand" ${seat.map.bg ? '' : 'disabled title="Upload a venue map picture first"'}>🪄 Magic select</button>
          <select id="sdAddObj" aria-label="Add to the map"><option value="">＋ Add to map…</option>${MAP_OBJ_TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}<option value="stage-arc">Curved stage</option></select>
          <label class="btn btn-ghost btn-sm sd-up">🖼️ ${seat.map.bg ? 'Change venue picture' : 'Upload venue map'}<input type="file" accept="image/png,image/jpeg,image/webp" id="sdBgFile" hidden /></label>
        </div>
        ${seat.map.bg ? `<div class="sd-bgrow"><label>Venue picture strength <input type="range" id="sdBgOp" min="0.1" max="1" step="0.05" value="${esc(seat.map.bgOpacity)}" /></label><button type="button" class="linkish" id="sdBgRm">Remove picture</button></div>` : ''}
        <div class="sd-hint" id="sdHint"></div>
        <div class="sd-groupf hidden" id="sdGroupForm" role="group" aria-label="Group of sections">
          <strong>＋ Group of sections</strong> <span class="muted small">e.g. VIP with Front, Middle and Back</span>
          <div class="seat-grid">
            ${field('Group name', '<input data-gk="zone" maxlength="40" value="VIP" />')}
            ${field('Parts', '<input data-gk="parts" maxlength="300" value="Front, Middle, Back" />', 'Separate with commas')}
            ${field('Shape', '<select data-gk="kind"><option value="rect">▦ Straight rows</option><option value="arc">◠ Curved rows</option><option value="circle">● Circle</option><option value="diamond">◆ Diamond</option></select>')}
            ${field('Rows in each', '<input type="number" data-gk="rows" min="1" max="80" value="20" />')}
            ${field('Seats per row', '<input type="number" data-gk="cols" min="1" max="80" value="5" />')}
            ${field('Place them', '<select data-gk="arrange"><option value="side">Side by side</option><option value="stack">One behind the other</option></select>')}
            ${field('Ticket type', `<select data-gk="tier">${tierOpts({ tier: null })}</select>`)}
            ${field('Seat style', `<select data-gk="look">${SEAT_LOOKS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>`)}
            ${field('Colour', '<input type="color" data-gk="color" value="#eb742a" />')}
          </div>
          <button type="button" class="btn btn-green btn-sm" id="sdGroupAdd">Add group</button> <button type="button" class="btn btn-ghost btn-sm" id="sdGroupX">Cancel</button>
        </div>
        <div class="sd-board" id="sdBoard" tabindex="0" aria-label="Seat map. Drag sections to move them."></div>
        <div class="sd-tools" id="sdTools"></div>
        <h4 class="sd-h">Sections <span class="muted small">(click one to open its settings)</span></h4>
        <div id="sdSecs">${seat.sections.map(secCard).join('')}</div>
        <button type="button" class="btn btn-ghost btn-sm" id="seatAdd">+ Add a section</button>
      </div>`;
    drawBoard(); drawTools(); hint(); bar();
    bindDesigner();
  };
  const bindDesigner = () => {
    const secs = document.getElementById('sdSecs');
    secs.addEventListener('toggle', (e) => { const d = e.target; if (d.open && d.dataset.sid && seat.sel !== d.dataset.sid) { seat.sel = d.dataset.sid; seat.selObj = null; drawBoard(); drawTools(); } }, true);
    const onEdit = (e) => {
      const inp = e.target.closest('[data-sk]'); if (!inp) return;
      const card = inp.closest('.seat-sec'); const s = secBy(card.dataset.sid); if (!s) return;
      const k = inp.dataset.sk;
      if (k === 'tier') s.tier = inp.value === '' ? null : tiers[Number(inp.value)] || null;
      else s[k] = inp.value;
      if (k === 'kind') { if (s.kind === 'square') s.kind = 'rect'; if ((s.kind === 'circle' || s.kind === 'diamond') && s.rows < 3) { s.rows = 9; s.cols = 9; } }
      if (k === 'color') card.style.setProperty('--c', s.color);
      if (k === 'kind' || k === 'rowMode') { const open = card.open; card.outerHTML = secCard(s, seat.sections.indexOf(s)); const n = document.querySelector(`.seat-sec[data-sid="${s.id}"]`); n.open = open; }
      if (k === 'name' || k === 'zone') { const st = card.querySelector('summary strong'); if (st) st.textContent = secFull({ zone: s.zone, name: s.name }) || 'Section'; }
      drawBoard(); if (k === 'name' || k === 'zone' || k === 'color') drawTools();
    };
    secs.addEventListener('input', (e) => { if (e.target.tagName !== 'SELECT') onEdit(e); });
    secs.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT' || e.target.type === 'color') onEdit(e); });
    secs.addEventListener('focusin', (e) => { const inp = e.target.closest('[data-sk=tier]'); if (!inp) return; syncTiers(); const s = secBy(inp.closest('.seat-sec').dataset.sid); const keep = inp.value; inp.innerHTML = tierOpts(s); inp.value = keep; });
    const sd = document.getElementById('sd');
    sd.addEventListener('click', (e) => {
      const a = e.target.closest('[data-sact]');
      if (a) { const id = a.closest('.seat-sec') ? a.closest('.seat-sec').dataset.sid : seat.sel; return sectionAction(a.dataset.sact, id); }
      const oa = e.target.closest('[data-oact]');
      if (oa && seat.selObj) {
        const i = seat.map.objects.findIndex((x) => x.id === seat.selObj);
        if (oa.dataset.oact === 'del') { seat.map.objects.splice(i, 1); seat.selObj = null; }
        else { const c = { ...seat.map.objects[i], id: newObjId() }; c.x = Math.min(MAP_W, c.x + 30); c.y = Math.min(MAP_H, c.y + 30); seat.map.objects.push(c); seat.selObj = c.id; }
        drawBoard(); drawTools();
      }
    });
    document.getElementById('sdTools').addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.tk && seat.sel) { const s = secBy(seat.sel); s[t.dataset.tk] = Number(t.value); if (t.dataset.tk === 'rot') t.nextElementSibling.textContent = t.value + '°'; drawBoard(); }
      if (t.dataset.ok && seat.selObj) { const o = objBy(seat.selObj); o[t.dataset.ok] = t.type === 'range' ? Number(t.value) : t.value; drawBoard(); }
    });
    document.getElementById('sdTools').addEventListener('change', (e) => { const t = e.target; if (t.dataset.ok === 'shape' && seat.selObj) { objBy(seat.selObj).shape = t.value; drawBoard(); } });
    document.getElementById('seatAdd').onclick = () => addSection('rect');
    document.getElementById('sdAddSec').onchange = (e) => { const k = e.target.value; e.target.value = ''; if (k) addSection(k); };
    document.getElementById('sdAddObj').onchange = (e) => {
      const k = e.target.value; e.target.value = ''; if (!k) return;
      if (seat.map.objects.length >= 60) return toast('The map can have up to 60 items', true);
      const type = k === 'stage-arc' ? 'stage' : k;
      const size = { stage: [380, 60], screen: [300, 18], bar: [180, 44], dj: [80, 50], dance: [240, 160], door: [110, 30], restroom: [120, 44], food: [150, 44], label: [180, 34], shape: [120, 120], ga: [300, 110] }[type];
      const o = { id: newObjId(), type, label: '', x: 500, y: type === 'stage' || type === 'screen' ? 48 : 312, w: size[0], h: size[1], rot: 0, shape: k === 'stage-arc' ? 'arc' : type === 'dance' || type === 'shape' ? 'round' : 'rect' };
      seat.map.objects.push(o); select(o.id, true);
    };
    document.getElementById('sdGroup').onclick = () => document.getElementById('sdGroupForm').classList.toggle('hidden');
    document.getElementById('sdGroupX').onclick = () => document.getElementById('sdGroupForm').classList.add('hidden');
    document.getElementById('sdGroupAdd').onclick = () => { syncTiers(); const f = document.getElementById('sdGroupForm'); addGroup(Object.fromEntries([...f.querySelectorAll('[data-gk]')].map((i) => [i.dataset.gk, i.value]))); };
    document.getElementById('sdDraw').onclick = () => { seat.mode = seat.mode === 'draw' ? '' : 'draw'; seat.draft = []; seat.sel = seat.selObj = null; drawBoard(); drawTools(); hint(); bar(); };
    document.getElementById('sdWand').onclick = () => { if (!seat.map.bg) return; seat.mode = seat.mode === 'wand' ? '' : 'wand'; seat.draft = []; drawBoard(); hint(); bar(); };
    document.getElementById('sdFull').onclick = () => { seat.full = !seat.full; document.getElementById('sd').classList.toggle('sd-fullscreen', seat.full); document.body.classList.toggle('seat-open', seat.full); document.getElementById('sdFull').textContent = seat.full ? '✕ Close full screen' : '⤢ Full screen'; };
    document.getElementById('sdBgFile').onchange = (e) => {
      const file = e.target.files[0]; if (!file) return;
      if (file.size > 8 * 1024 * 1024) return toast('The picture must be 8MB or smaller', true);
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          toast('Uploading venue picture…');
          const data = await optimizeHero(reader.result, file.type);
          const { url } = await api('/api/upload', { method: 'POST', body: { dataUrl: data } });
          seat.map.bg = url; renderSeating(); toast('Venue picture added. Now trace your sections on it.');
        } catch (err) { toast(err.message, true); }
      };
      reader.readAsDataURL(file);
    };
    const op = document.getElementById('sdBgOp'); if (op) op.oninput = () => { seat.map.bgOpacity = Number(op.value); drawBoard(); };
    const rm = document.getElementById('sdBgRm'); if (rm) rm.onclick = () => { seat.map.bg = ''; if (seat.mode === 'wand') seat.mode = ''; renderSeating(); };
    bindBoard();
  };
  const addSection = (k) => {
    if (seat.sections.length >= 40) return toast('A seating chart can have up to 40 sections', true);
    const s = blankSec(seat.sections.length, k === 'square' ? 'rect' : k);
    if (k === 'square') { s.rows = 8; s.cols = 8; }
    seat.sections.push(s); seat.sel = s.id; seat.selObj = null;
    renderSeating();
    const card = document.querySelector(`.seat-sec[data-sid="${s.id}"]`); if (card) card.open = true;
  };
  // dragging on the board: sections, map items, corners of drawn sections, item size
  const bindBoard = () => {
    const board = document.getElementById('sdBoard');
    const svgPt = (e) => { const svg = board.querySelector('svg'); const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const m = svg.getScreenCTM(); return m ? p.matrixTransform(m.inverse()) : { x: 0, y: 0 }; };
    let drag = null;
    board.onpointerdown = (e) => {
      if (e.button !== undefined && e.button > 0) return;
      const p = svgPt(e);
      if (seat.mode) { drag = { kind: 'mode', x0: p.x, y0: p.y }; return; }
      const vh = e.target.closest('[data-vh]'), rz = e.target.closest('[data-rz]'), ob = e.target.closest('[data-obj]'), blk = e.target.closest('[data-blk]');
      const el = vh || rz ? null : ob || blk;
      if (!vh && !rz && !el) { drag = { kind: 'none', x0: p.x, y0: p.y }; return; }
      e.preventDefault();
      board.setPointerCapture(e.pointerId);
      if (vh) drag = { kind: 'vh', i: Number(vh.dataset.vh), x0: p.x, y0: p.y };
      else if (rz) { const o = objBy(rz.dataset.rz); drag = { kind: 'rz', id: o.id, x0: p.x, y0: p.y, w: o.w, h: o.h }; }
      else drag = { kind: ob ? 'obj' : 'sec', id: ob ? ob.dataset.obj : blk.dataset.blk, el, tf: el.getAttribute('transform') || '', x0: p.x, y0: p.y, moved: false };
    };
    board.onpointermove = (e) => {
      if (!drag || drag.kind === 'mode' || drag.kind === 'none') return;
      const p = svgPt(e), dx = p.x - drag.x0, dy = p.y - drag.y0;
      if (Math.hypot(dx, dy) > 3) drag.moved = true;
      if (drag.kind === 'sec' || drag.kind === 'obj') drag.el.setAttribute('transform', `translate(${dx} ${dy}) ${drag.tf}`);
      else if (drag.kind === 'rz') { const o = objBy(drag.id); o.w = Math.max(10, Math.min(MAP_W, drag.w + dx * 2)); o.h = Math.max(10, Math.min(MAP_H, drag.h + dy * 2)); drawBoard(); }
      else if (drag.kind === 'vh') { const s = secBy(seat.sel); if (s && s.poly) { s.poly[drag.i] = [Math.max(0, Math.min(MAP_W, Math.round(p.x * 10) / 10)), Math.max(0, Math.min(MAP_H, Math.round(p.y * 10) / 10))]; drawBoard(); } }
    };
    board.onpointerup = async (e) => {
      const d = drag; drag = null; if (!d) return;
      const p = svgPt(e), dx = p.x - d.x0, dy = p.y - d.y0;
      if (d.kind === 'mode') {
        if (Math.hypot(dx, dy) > 6) return;
        if (seat.mode === 'draw') {
          const f = seat.draft[0];
          if (f && seat.draft.length > 2 && Math.hypot(p.x - f[0], p.y - f[1]) < 14) return finishDraw();
          if (seat.draft.length >= 80) return toast('A drawn section can have up to 80 corners', true);
          seat.draft.push([Math.max(0, Math.min(MAP_W, p.x)), Math.max(0, Math.min(MAP_H, p.y))]); drawBoard(); hint(); return;
        }
        if (seat.mode === 'wand') {
          try { board.classList.add('sd-busy'); const poly = await seatWand(seat.map.bg, p.x, p.y, seat.tol); addPolySection(poly); seat.mode = 'wand'; drawBoard(); hint(); bar(); }
          catch (err) { toast(err.message, true); }
          finally { board.classList.remove('sd-busy'); }
        }
        return;
      }
      if (d.kind === 'none') { if (seat.sel || seat.selObj) select(null); return; }
      if (d.kind === 'sec' || d.kind === 'obj') {
        if (!d.moved) return select(d.id, d.kind === 'obj');
        if (d.kind === 'obj') { const o = objBy(d.id); o.x = Math.max(0, Math.min(MAP_W, Math.round((o.x + dx) * 10) / 10)); o.y = Math.max(0, Math.min(MAP_H, Math.round((o.y + dy) * 10) / 10)); seat.selObj = d.id; seat.sel = null; }
        else {
          const s = secBy(d.id);
          if (s.poly) s.poly = s.poly.map(([x, y]) => [Math.max(0, Math.min(MAP_W, Math.round((x + dx) * 10) / 10)), Math.max(0, Math.min(MAP_H, Math.round((y + dy) * 10) / 10))]);
          s.x = Math.max(0, Math.min(MAP_W, Math.round((s.x + dx) * 10) / 10)); s.y = Math.max(0, Math.min(MAP_H, Math.round((s.y + dy) * 10) / 10));
          seat.sel = d.id; seat.selObj = null;
          document.querySelectorAll('#sdSecs .seat-sec').forEach((x) => { if (x.dataset.sid === d.id) x.open = true; });
        }
        drawBoard(); drawTools();
      }
    };
    board.onkeydown = (e) => {
      const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!k || !(seat.sel || seat.selObj)) { if (e.key === 'Escape' && seat.mode) { seat.mode = ''; seat.draft = []; drawBoard(); hint(); bar(); } return; }
      e.preventDefault();
      const step = e.shiftKey ? 20 : 4;
      if (seat.selObj) { const o = objBy(seat.selObj); o.x = Math.max(0, Math.min(MAP_W, o.x + k[0] * step)); o.y = Math.max(0, Math.min(MAP_H, o.y + k[1] * step)); }
      else { const s = secBy(seat.sel); s.x = Math.max(0, Math.min(MAP_W, s.x + k[0] * step)); s.y = Math.max(0, Math.min(MAP_H, s.y + k[1] * step)); if (s.poly) s.poly = s.poly.map(([x, y]) => [x + k[0] * step, y + k[1] * step]); }
      drawBoard();
    };
  };
  document.querySelectorAll('#evForm [name=seatMode]').forEach((r) => r.addEventListener('change', () => {
    seat.on = r.value === 'seats' && r.checked;
    if (seat.on && !seat.sections.length) {
      syncTiers();
      const s = blankSec(0);
      // start with about as many seats as tickets for sale
      const want = Math.max(1, Math.min(2000, tiers.reduce((a, t) => a + (Number(t.quantity) || 0), 0) || 50));
      s.cols = Math.min(30, Math.max(1, Math.ceil(Math.sqrt(want * 2)))); s.rows = Math.min(80, Math.max(1, Math.ceil(want / s.cols)));
      s.x = 500; s.y = 120 + (s.rows * 16) / 2;
      seat.sections.push(s);
      if (!seat.map.objects.length) seat.map.objects = defaultObjects();
    }
    renderSeating();
  }));
  renderSeating();
  // Admin → Seating opens the designer straight away
  if (ev && sessionStorage.getItem('tj_seat_open') === ev.id) {
    sessionStorage.removeItem('tj_seat_open');
    setTimeout(() => { const st = document.querySelector('.ev-steps [data-step="2"]'); if (st) st.click(); const r = document.querySelector('#evForm [name=seatMode][value=seats]'); if (r && !r.checked && (document.querySelector('#evForm [name=format]:checked') || {}).value !== 'virtual') { r.checked = true; r.dispatchEvent(new Event('change')); } const sec = document.querySelector('.ev-seat'); if (sec) sec.scrollIntoView({ block: 'start' }); }, 80);
  }
  const seatPayload = () => {
    const online = (document.querySelector('#evForm [name=format]:checked') || {}).value === 'virtual';
    if (!seat.on || online) return { enabled: false };
    gaAreaSync();
    return { enabled: true, map: mapOut(), sections: seat.sections.map((s) => { const o = secOut(s); delete o.tierId; const ti = s.tier ? tiers.indexOf(s.tier) : -1; if (ti >= 0) o.tierRef = ti; return o; }) };
  };

  document.getElementById('evForm').onsubmit = async (e) => {
    e.preventDefault(); syncTiers(); readXv();
    { const bad = tiers.find((t) => (t.ssTime && !t.ssDate) || (t.seTime && !t.seDate)); if (bad) { toast(`"${bad.name || 'Ticket'}": pick a date for the sales ${bad.ssTime && !bad.ssDate ? 'start' : 'end'} time`, true); return; } }
    const pending = document.getElementById('orgInput').value.trim(); if (pending) addOrg();
    if (!orgs.length) { document.getElementById('orgInput').focus(); return showErr('evErr', 'Add at least one organizer'); }
    const xvClean = extraVenues.filter((x) => x.name || x.address || x.city);
    const xvBad = xvClean.findIndex((x) => !x.name);
    if (xvBad >= 0) return showErr('evErr', `Venue #${xvBad + 2} needs a name (or remove that row)`);
    addTag(); // a tag still being typed counts too
    const f = { ...Object.fromEntries(new FormData(e.target)), organizers: orgs, organizerName: orgs.join(' & '), extraVenues: xvClean };
    let extra = {};
    if (!ev) {
      const shows = buildShows();
      const bad = shows.findIndex((x) => !x.date || !x.start || !x.end);
      if (bad >= 0) return showErr('evErr', shows.length > 1 ? `Show #${bad + 1}: fill in the date, start and end time` : 'Fill in the date, start and end time');
      const list = shows.map(toIso).sort((p, q) => new Date(p.startsAt) - new Date(q.startsAt));
      for (let i = 1; i < list.length; i++) if (list[i].startsAt === list[i - 1].startsAt) return showErr('evErr', 'Two shows start at exactly the same time. Change or remove one.');
      if (list.length > 60) return showErr('evErr', 'You can create up to 60 shows at once');
      f.startsAt = list[0].startsAt; f.endsAt = list[0].endsAt;
      // a day with its own flyer: that flyer leads the day's page ("Day 2 · Sat, Dec 13" caption)
      const dayNo = [...new Set(list.map((x) => x.date))].sort();
      const withDayFlyers = list.map((x) => { const df = dayFlyers[x.date]; return df ? { ...x, imageUrl: df.url, imageShareUrl: df.shareUrl || '', imageLabel: `Day ${dayNo.indexOf(x.date) + 1} · ${fmtD(x.date)}` } : x; });
      extra = list.length > 1 ? { schedule: 'series', sessions: withDayFlyers } : { schedule: 'single', sessionLabel: list[0].label };
    }
    const body = {
      ...f, ...extra, imageUrl: flyers[0] ? flyers[0].url : '', imageShareUrl: flyers[0] ? flyers[0].shareUrl || '' : '', imageLabel: flyers.length > 1 ? (flyers[0].label || '').trim() : '',
      flyers: flyers.slice(1).map((x) => ({ url: x.url, shareUrl: x.shareUrl || '', label: (x.label || '').trim() })), lat: geo.lat, lng: geo.lng, geoPrecision: geo.geoPrecision,
      startsAt: new Date(f.startsAt).toISOString(), endsAt: new Date(f.endsAt).toISOString(),
      seating: seatPayload(),
      rsvp: rsvpPayload(),
      tiers: tiers.map((t) => ({ id: t.id, name: t.name, kind: t.kind || 'paid', price: t.kind === 'free' ? 0 : Number(t.price), suggested: t.kind === 'donation' && t.suggested !== '' && t.suggested !== null && t.suggested !== undefined ? Number(t.suggested) : null,
        salesStart: joinLocal(t.ssDate, t.ssTime, '00:00'), salesEnd: joinLocal(t.seDate, t.seTime, '23:59'), maxPerPerson: t.maxPerPerson !== '' && t.maxPerPerson !== null && t.maxPerPerson !== undefined ? Number(t.maxPerPerson) : null, quantity: Number(t.quantity), description: t.description || '',
        addons: (t.addons || []).map((a) => ({ id: a.id, name: a.name, price: a.price === '' || a.price === null || a.price === undefined ? '' : Number(a.price), choiceLabel: a.choiceLabel || '', choices: String(a.choicesText || '').split(',').map((x) => x.trim()).filter(Boolean) })),
        addonPick: t.addonPick === 'one' ? 'one' : 'many', visibility: t.visibility === 'private' ? 'private' : 'public', cancelled: !!t.cancelled, seated: t.seated !== false })),
    };
    const btn = document.getElementById('saveBtn'); btn.disabled = true;
    try {
      const { event, created, assignedTo } = await api(ev ? '/api/events/' + ev.id : '/api/events', { method: ev ? 'PUT' : 'POST', body });
      toast(assignedTo ? `Changes saved. The event now shows on ${assignedTo.name}'s My Events.` : ev ? 'Changes saved' : (created > 1 ? `${created} shows created${event.status === 'published' ? ' and live! 🎉' : ' as drafts'}` : (event.status === 'published' ? 'Your event is live! 🎉' : 'Draft saved')));
      // came from "Order printed tickets": go straight on to ordering them for the new event
      const then = new URLSearchParams((location.hash.split('?')[1]) || '').get('then');
      go(!ev && then === 'print' ? '#/print?event=' + encodeURIComponent(event.id) : '#/event/' + event.id);
    } catch (err) { showErr('evErr', err.message); btn.disabled = false; }
  };
}

// ---------- RSVP: guests reply Yes / Maybe / No (#/rsvp/<event>[/<invite key>]); organizers see replies at #/rsvps/<event> ----------
const RSVP_ASK_LABEL = { phone: 'Phone number', dietary: 'Dietary needs or allergies', accessibility: 'Accessibility needs', note: 'Note to the host' };
const RSVP_RESP = { yes: ['✅', "Yes, I'll be there"], maybe: ['🤔', 'Maybe'], no: ['❌', "No, I can't make it"] };
const RSVP_CLOSED_MSG = { off: 'RSVP is turned off for this event.', cancelled: 'This event has been cancelled.', ended: 'This event has already ended.', deadline: 'RSVPs for this event are closed.', full: "This event isn't taking more RSVPs right now. Please contact the host." };
// Full link to the reply form (private events add the invite key)
function rsvpInviteUrl(ev) {
  const hash = `#/rsvp/${ev.id}${ev.status === 'private' && ev.rsvp && ev.rsvp.key ? '/' + ev.rsvp.key : ''}`;
  return typeof tjRouteUrl === 'function' ? tjRouteUrl(hash) : `${location.origin}/${hash}`;
}
// Event page card: "RSVP now" (and the organizer's links)
function rsvpCardHtml(ev) {
  const r = ev.rsvp;
  if (!r) return '';
  const closed = r.closed && !(ev.isOwner && r.closed === 'full');
  return `<aside class="panel rsvp-card" id="rsvpCard">
    <div class="rsvp-card-h"><span class="rsvp-card-ico" aria-hidden="true">📩</span><div><h3>RSVP</h3>
    <p class="muted small">Let ${esc(ev.organizer)} know if you're coming.${r.deadline && !r.closed ? ` Please reply by <strong>${esc(fmtShort(r.deadline))}</strong>.` : ''}</p></div></div>
    ${closed ? `<div class="notice" style="margin:0">${esc(RSVP_CLOSED_MSG[r.closed] || 'RSVPs are closed.')}</div>` : `<a class="btn btn-primary btn-block" href="#/rsvp/${esc(ev.id)}${ev.isOwner && ev.status === 'private' && r.key ? '/' + esc(r.key) : ''}">📩 RSVP now</a>`}
    ${ev.isOwner ? `<a class="btn btn-ghost btn-block btn-sm" style="margin-top:8px" href="#/rsvps/${esc(ev.id)}">📋 See RSVP replies${r.replies !== undefined ? ` (${r.replies})` : ''}</a>` : ''}
  </aside>`;
}

async function pageRsvp(id, key) {
  loading();
  const k = key || '';
  const d = await api(`/api/rsvp/${encodeURIComponent(id)}${k ? '?k=' + encodeURIComponent(k) : ''}`);
  const ev = d.event, cfg = d.rsvp;
  const store = 'tj_rsvp_' + ev.id;
  let saved = null; try { saved = JSON.parse(localStorage.getItem(store) || 'null'); } catch {}
  const v = saved || { response: '', firstName: me ? String(me.name || '').split(' ')[0] : '', lastName: me ? String(me.name || '').split(' ').slice(1).join(' ') : '', email: me ? me.email || '' : '', phone: me ? me.phone || '' : '', guests: 0, guestNames: [], dietary: '', accessibility: '', note: '' };
  const ask = cfg.ask || {};
  const req = (k2) => ask[k2] === 'required';
  const label = (k2) => `${RSVP_ASK_LABEL[k2]} ${req(k2) ? '<span class="req">*</span>' : '<span class="muted small">(optional)</span>'}`;
  const where = ev.format === 'virtual' ? 'Online event' : [ev.venue, ev.address, ev.city].filter(Boolean).join(', ');
  $app.innerHTML = `
    <div class="rsvp-page">
    <div class="rsvp-banner">${cover(ev, 'big')}<div class="rsvp-banner-t"><span class="rsvp-kicker">📩 You're invited${cfg.private ? ' · 🔒 Private event' : ''}</span><h1>${esc(ev.title)}</h1><div>${esc(fmtLong(ev.startsAt))}${where ? ' · ' + esc(where) : ''}</div></div></div>
    <div class="rsvp-layout">
      <div class="rsvp-info">
        <div class="panel">
          <h2 style="margin-top:0">${esc(ev.title)}</h2>
          <div class="event-meta">
            <div class="meta-row"><div class="meta-ico">📅</div><div><strong>${esc(fmtLong(ev.startsAt))}</strong><div class="muted small">Ends ${esc(fmtShort(ev.endsAt))}</div></div></div>
            <div class="meta-row"><div class="meta-ico">${ev.format === 'virtual' ? '🖥️' : '📍'}</div><div><strong>${esc(ev.format === 'virtual' ? 'Online event' : ev.venue)}</strong><div class="muted small">${esc(ev.format === 'virtual' ? 'The host shares the link with guests' : [ev.address, ev.city].filter(Boolean).join(', '))}</div></div></div>
            <div class="meta-row"><div class="meta-ico">🎤</div><div><strong>Hosted by ${esc(ev.organizer)}</strong></div></div>
            ${cfg.deadline ? `<div class="meta-row"><div class="meta-ico">⏳</div><div><strong>Please reply by ${esc(fmtLong(cfg.deadline))}</strong></div></div>` : ''}
          </div>
          ${ev.description ? `<div class="desc rsvp-desc">${esc(ev.description)}</div>` : ''}
          ${ev.status === 'published' ? `<a class="small" href="#/event/${esc(ev.id)}">View the full event page →</a>` : ''}
        </div>
      </div>
      <div class="rsvp-main">
        <div class="panel" id="rsvpBox"></div>
      </div>
    </div>
    </div>`;
  const box = document.getElementById('rsvpBox');
  const done = (r, updated) => {
    const [ico] = RSVP_RESP[r.response];
    box.innerHTML = `<div class="rsvp-done">
      <div class="big" aria-hidden="true">${r.response === 'yes' ? '🎉' : ico}</div>
      <h2>${r.response === 'yes' ? "You're on the list!" : r.response === 'maybe' ? 'Thanks, you\'re a maybe' : 'Thanks for letting us know'}</h2>
      <p class="muted">${r.response === 'yes' ? `You${r.guests ? ` and ${r.guests} guest${r.guests === 1 ? '' : 's'}` : ''} are on the guest list. Just give your name at the door.` : 'Your reply was saved.'} We emailed a confirmation to <strong>${esc(r.email)}</strong>.</p>
      <div class="rsvp-sum">${[['Reply', RSVP_RESP[r.response].join(' ')], ['Name', `${r.firstName} ${r.lastName}`], r.guests ? ['Guests', r.guestNames.join(', ')] : null, r.dietary ? ['Dietary needs', r.dietary] : null, r.accessibility ? ['Accessibility', r.accessibility] : null, r.note ? ['Note', r.note] : null].filter(Boolean).map(([a, b]) => `<div><span class="muted">${esc(a)}</span><strong>${esc(b)}</strong></div>`).join('')}</div>
      <div class="actions" style="justify-content:center;margin-top:14px"><button type="button" class="btn btn-ghost" id="rsvpEdit">✏️ Change my reply</button>${ev.status === 'published' ? `<a class="btn btn-ghost" href="#/event/${esc(ev.id)}">Event page</a>` : ''}</div>
      ${updated ? '<p class="muted small">Your earlier reply was updated.</p>' : ''}
    </div>`;
    document.getElementById('rsvpEdit').onclick = () => form();
  };
  const form = () => {
    if (cfg.closed) { box.innerHTML = `<div class="rsvp-done"><div class="big" aria-hidden="true">📭</div><h2>RSVP closed</h2><p class="muted">${esc(RSVP_CLOSED_MSG[cfg.closed] || 'RSVPs are closed.')}</p></div>`; return; }
    const maxG = cfg.maxGuests || 0;
    box.innerHTML = `<h2 style="margin-top:0">Will you be there?</h2>
      <form id="rsvpForm" novalidate>
        <div class="rsvp-resp" role="radiogroup" aria-label="Your reply">
          ${Object.entries(RSVP_RESP).map(([k2, [ico, txt]]) => `<label class="rsvp-opt"><input type="radio" name="response" value="${k2}" ${v.response === k2 ? 'checked' : ''} required /><span><b aria-hidden="true">${ico}</b>${esc(txt)}</span></label>`).join('')}
        </div>
        <div class="row">
          <div class="field"><label>First name <span class="req">*</span></label><input name="firstName" maxlength="60" autocomplete="given-name" required value="${esc(v.firstName)}" /></div>
          <div class="field"><label>Last name <span class="req">*</span></label><input name="lastName" maxlength="60" autocomplete="family-name" required value="${esc(v.lastName)}" /></div>
        </div>
        <div class="field"><label>Email <span class="req">*</span></label><input name="email" type="email" maxlength="160" autocomplete="email" required value="${esc(v.email)}" /><span class="muted small">We send your confirmation here. Use the same email to change your reply later.</span></div>
        ${ask.phone !== 'off' ? `<div class="field"><label>${label('phone')}</label><input name="phone" type="tel" maxlength="30" autocomplete="tel" ${req('phone') ? 'required' : ''} value="${esc(v.phone)}" /></div>` : ''}
        <div class="rsvp-coming">
          ${maxG ? `<div class="field"><label>How many guests are you bringing?</label><select name="guests">${Array.from({ length: maxG + 1 }, (_, i) => `<option value="${i}" ${Number(v.guests) === i ? 'selected' : ''}>${i === 0 ? 'Just me' : `${i} guest${i === 1 ? '' : 's'}`}</option>`).join('')}</select><span class="muted small">Up to ${maxG} extra guest${maxG === 1 ? '' : 's'}.</span></div><div id="rsvpGuestNames"></div>` : ''}
          ${ask.dietary !== 'off' ? `<div class="field"><label>${label('dietary')}</label><input name="dietary" maxlength="200" placeholder="e.g. vegetarian, nut allergy" ${req('dietary') ? 'required' : ''} value="${esc(v.dietary)}" /></div>` : ''}
          ${ask.accessibility !== 'off' ? `<div class="field"><label>${label('accessibility')}</label><input name="accessibility" maxlength="200" placeholder="e.g. wheelchair access" ${req('accessibility') ? 'required' : ''} value="${esc(v.accessibility)}" /></div>` : ''}
        </div>
        ${ask.note !== 'off' ? `<div class="field"><label>${label('note')}</label><textarea name="note" maxlength="500" rows="3" ${req('note') ? 'required' : ''}>${esc(v.note)}</textarea></div>` : ''}
        ${errBox('rsvpErr')}
        <button class="btn btn-primary btn-block btn-lg" id="rsvpGo">📩 Send my RSVP</button>
      </form>`;
    const f = document.getElementById('rsvpForm');
    const namesBox = document.getElementById('rsvpGuestNames');
    const coming = () => (f.querySelector('[name=response]:checked') || {}).value !== 'no';
    const drawNames = () => {
      if (!namesBox) return;
      const cur = [...namesBox.querySelectorAll('input')].map((i) => i.value);
      const n = coming() ? Number(f.guests.value) || 0 : 0;
      namesBox.innerHTML = Array.from({ length: n }, (_, i) => `<div class="field"><label>Guest ${i + 1} name <span class="req">*</span></label><input data-gn="${i}" maxlength="80" required value="${esc(cur[i] ?? v.guestNames[i] ?? '')}" /></div>`).join('');
    };
    const sync = () => { f.querySelector('.rsvp-coming').classList.toggle('hidden', !coming()); drawNames(); };
    f.querySelectorAll('[name=response]').forEach((x) => (x.onchange = sync));
    if (f.guests) f.guests.onchange = drawNames;
    sync();
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (!f.querySelector('[name=response]:checked')) return showErr('rsvpErr', 'Choose Yes, Maybe or No');
      for (const i of f.querySelectorAll('input,select,textarea')) { if (i.offsetParent === null || i.type === 'radio') continue; if (!i.checkValidity()) { i.reportValidity(); return; } }
      const body = { k, response: f.querySelector('[name=response]:checked').value, firstName: f.firstName.value, lastName: f.lastName.value, email: f.email.value,
        phone: f.phone ? f.phone.value : '', guests: f.guests && coming() ? Number(f.guests.value) : 0, guestNames: namesBox ? [...namesBox.querySelectorAll('input')].map((i) => i.value) : [],
        dietary: f.dietary ? f.dietary.value : '', accessibility: f.accessibility ? f.accessibility.value : '', note: f.note ? f.note.value : '' };
      const btn = document.getElementById('rsvpGo'); btn.disabled = true; btn.textContent = 'Sending…';
      try {
        const r = await api(`/api/rsvp/${encodeURIComponent(ev.id)}`, { method: 'POST', body });
        Object.assign(v, r.rsvp);
        try { localStorage.setItem(store, JSON.stringify(r.rsvp)); } catch {}
        done(r.rsvp, r.updated);
        box.scrollIntoView({ block: 'start', behavior: 'smooth' });
      } catch (err) { showErr('rsvpErr', err.message); btn.disabled = false; btn.textContent = '📩 Send my RSVP'; }
    };
  };
  if (saved && saved.response) done(saved, false); else form();
}

// Organizer: replies for one event + the Unlimited RSVP plan
async function pageRsvps(id) {
  loading();
  const d = await api(`/api/organizer/events/${encodeURIComponent(id)}/rsvps`);
  const ev = d.event, c = d.counts, plan = d.plan, rs = ev.rsvp;
  const back = me.role === 'admin' ? '#/admin/events' : '#/dashboard';
  const used = c.total;
  const pct = Math.min(100, Math.round((used / plan.free) * 100));
  const planHtml = plan.unlimited
    ? `<div class="rsvp-plan on"><div><strong>♾️ ${plan.admin ? 'Unlimited RSVP (administrator)' : 'Unlimited RSVP is on'}</strong><div class="muted small">${plan.admin ? 'Administrator events take unlimited replies.' : `Every event takes unlimited replies until <strong>${esc(fmtLong(plan.until))}</strong>.`}</div></div>${!plan.admin && d.mine ? `<button class="btn btn-ghost btn-sm" data-buyplan>Add ${plan.days} more days · ${money(plan.price)}</button>` : ''}</div>`
    : `<div class="rsvp-plan${used >= plan.free ? ' full' : ''}"><div style="flex:1;min-width:220px"><strong>${used >= plan.free ? '⚠️ Free RSVP limit reached' : 'Free plan'}</strong> <span class="muted small">${used} of ${plan.free} free replies used for this event</span>
        <div class="progress"><div style="width:${pct}%"></div></div>
        <div class="muted small">${used >= plan.free ? 'New guests can\'t RSVP until you get Unlimited RSVP.' : `Each event takes up to ${plan.free} replies free.`} Unlimited RSVP is ${money(plan.price)} for ${plan.days} days, on all your events.</div></div>
        ${d.mine ? `<button class="btn btn-primary" data-buyplan>♾️ Get Unlimited RSVP · ${money(plan.price)}</button>` : '<span class="muted small">The event\'s organizer can get Unlimited RSVP from their account.</span>'}</div>`;
  const respBadge = (r) => `<span class="rsvp-badge ${r}">${RSVP_RESP[r][0]} ${r === 'yes' ? 'Yes' : r === 'maybe' ? 'Maybe' : 'No'}</span>`;
  $app.innerHTML = `
    <div class="section-head"><div><a href="${back}" class="small">← ${me.role === 'admin' ? 'Admin · Events' : 'My Events'}</a><h1>📩 RSVPs</h1><div class="muted">${esc(ev.title)} · ${esc(fmtLong(ev.startsAt))}</div></div>
      <div class="actions">${rs ? `<button class="btn btn-blue" id="rsvpCopy">🔗 Copy ${ev.status === 'private' ? 'invite' : 'RSVP'} link</button>` : ''}<button class="btn btn-ghost" id="rsvpCsv" ${d.rsvps.length ? '' : 'disabled'}>⬇ Export CSV</button><a class="btn btn-ghost" href="#/scan/${esc(ev.id)}">📷 Door check-in</a><a class="btn btn-ghost" href="#/edit/${esc(ev.id)}">⚙️ RSVP settings</a></div></div>
    ${!rs ? '<div class="notice">RSVP is turned off for this event, so nobody new can reply. Turn it on in <a href="#/edit/' + esc(ev.id) + '">Edit event → 📩 RSVP</a>.</div>' : ''}
    ${rs && ev.status === 'private' ? `<div class="notice">🔒 Private event: only people with your invite link can RSVP. <span class="rsvp-link">${esc(rsvpInviteUrl(ev))}</span></div>` : ''}
    ${rs && ev.status === 'draft' ? '<div class="notice">This event is a draft. Publish it (or make it Private) so guests can RSVP.</div>' : ''}
    ${planHtml}
    <div class="stats">
      <div class="stat"><div class="muted small">✅ Going</div><div class="num">${c.people}</div><div class="muted small">${c.yes} repl${c.yes === 1 ? 'y' : 'ies'} + guests</div></div>
      <div class="stat"><div class="muted small">🤔 Maybe</div><div class="num">${c.maybe}</div><div class="muted small">${c.maybePeople} people</div></div>
      <div class="stat"><div class="muted small">❌ Can't make it</div><div class="num">${c.no}</div></div>
      <div class="stat"><div class="muted small">Replies</div><div class="num">${c.total}</div>${rs && rs.deadline ? `<div class="muted small">RSVP by ${esc(fmtShort(rs.deadline))}</div>` : ''}</div>
    </div>
    <div class="panel" style="padding:0;overflow:auto">
      ${d.rsvps.length ? `<table class="table rsvp-table"><thead><tr><th>Guest</th><th>Reply</th><th>Extra guests</th><th>Contact</th><th>Dietary</th><th>Accessibility</th><th>Note</th><th>Replied</th><th></th></tr></thead><tbody>
        ${d.rsvps.map((r) => `<tr>
          <td><strong>${esc(r.firstName)} ${esc(r.lastName)}</strong>${r.checkedIn ? '<div class="small" style="color:#3e7f22">✓ Checked in</div>' : ''}</td>
          <td>${respBadge(r.response)}</td>
          <td>${r.guests ? `<strong>+${r.guests}</strong><div class="muted small">${esc(r.guestNames.join(', '))}</div>` : '<span class="muted">—</span>'}</td>
          <td><a href="mailto:${esc(r.email)}">${esc(r.email)}</a>${r.phone ? `<div class="muted small">${esc(r.phone)}</div>` : ''}</td>
          <td>${esc(r.dietary) || '<span class="muted">—</span>'}</td><td>${esc(r.accessibility) || '<span class="muted">—</span>'}</td><td class="rsvp-note">${esc(r.note) || '<span class="muted">—</span>'}</td>
          <td class="muted small">${esc(fmtShort(r.updatedAt))}</td>
          <td><button class="btn btn-ghost btn-sm" data-rsvpdel="${esc(r.id)}" title="Delete this reply" aria-label="Delete reply from ${esc(r.firstName)}">🗑</button></td></tr>`).join('')}
      </tbody></table>` : `<div class="empty" style="padding:34px 16px"><div class="big">📭</div><h2>No replies yet</h2><p class="muted">${rs ? `Share your ${ev.status === 'private' ? 'invite' : 'RSVP'} link with your guests. Replies show here as they come in, and everyone who says Yes goes on your door guest list.` : 'Turn on RSVP to start collecting replies.'}</p></div>`}
    </div>`;
  const cp = document.getElementById('rsvpCopy');
  if (cp) cp.onclick = async () => toast((await copyText(rsvpInviteUrl(ev))) ? '✓ Link copied. Paste it in a text, email or post.' : rsvpInviteUrl(ev));
  document.getElementById('rsvpCsv').onclick = () => downloadCsv(`RSVPs-${ev.title.replace(/[^\w]+/g, '-').slice(0, 40)}.csv`,
    ['First name', 'Last name', 'Reply', 'Extra guests', 'Guest names', 'Email', 'Phone', 'Dietary needs', 'Accessibility needs', 'Note', 'Replied at', 'Checked in'],
    d.rsvps.map((r) => [r.firstName, r.lastName, r.response, r.guests, r.guestNames.join('; '), r.email, r.phone, r.dietary, r.accessibility, r.note, new Date(r.updatedAt).toLocaleString(), r.checkedIn ? 'yes' : '']));
  $app.querySelectorAll('[data-rsvpdel]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Delete this reply? They are also taken off the door guest list (unless already checked in).')) return;
    try { await api(`/api/organizer/events/${encodeURIComponent(ev.id)}/rsvps/${encodeURIComponent(b.dataset.rsvpdel)}`, { method: 'DELETE' }); toast('Reply deleted'); pageRsvps(ev.id); } catch (err) { toast(err.message, true); }
  }));
  $app.querySelectorAll('[data-buyplan]').forEach((b) => (b.onclick = () => openRsvpPlan(plan, () => pageRsvps(ev.id))));
}

// Unlimited RSVP: $30 for 30 days. WordPress → secure store checkout; stand-alone site → card form (demo).
function openRsvpPlan(plan, done) {
  const wrap = document.createElement('div');
  wrap.id = 'rsvpPlanModal'; wrap.className = 'modal-backdrop tj-root';
  const woo = payProvider() === 'woocommerce';
  wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Unlimited RSVP">
    <div class="modal-head"><h3>♾️ Unlimited RSVP</h3><button class="modal-x" aria-label="Close">×</button></div>
    <div class="rsvp-plan-price"><strong>${money(plan.price)}</strong><span>for ${plan.days} days</span></div>
    <ul class="rsvp-plan-list"><li>Unlimited RSVP replies on <strong>all</strong> your events</li><li>Public and private (invite-only) RSVP events</li><li>${plan.unlimited && plan.until ? `Adds ${plan.days} days to your current plan (now until ${esc(fmtShort(plan.until))})` : `Starts now, ends ${plan.days} days from today`}</li><li>Doesn't renew by itself. Buy again to keep going.</li></ul>
    <form id="rsvpPlanForm">
      ${payProvider() === 'none' ? '<div class="notice">Online payment is not available right now.</div>' : woo ? `<div class="woo-pay-note"><span class="woo-pay-ic" aria-hidden="true">🔒</span><div><strong>You'll pay on our secure checkout page next.</strong><span>Unlimited RSVP starts as soon as the payment is approved. We never see or store your card number.</span></div></div>` : paymentFieldsHtml()}
      ${errBox('rsvpPlanErr')}
      <button class="btn btn-primary btn-block btn-lg" id="rsvpPlanGo" ${payProvider() === 'none' ? 'disabled' : ''}>${woo ? `🔒 Continue to secure payment · ${money(plan.price)}` : `🔒 Pay ${money(plan.price)}`}</button>
    </form>
  </div>`;
  tjFloat().appendChild(wrap);
  const close = () => wrap.remove();
  wrap.onclick = (e) => { if (e.target === wrap || e.target.closest('.modal-x')) close(); };
  wrap.querySelector('#rsvpPlanForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = wrap.querySelector('#rsvpPlanGo'); btn.disabled = true;
    try {
      const r = await api('/api/organizer/rsvp-plan', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      if (r.url) { location.href = r.url; return; }
      close(); toast(`♾️ Unlimited RSVP is on until ${fmtShort(r.plan.until)}`); if (done) done();
    } catch (err) { showErr('rsvpPlanErr', err.message); btn.disabled = false; }
  };
}

async function pageAttendees(id) {
  loading();
  const { event: ev, attendees, extras = [] } = await api(`/api/organizer/events/${encodeURIComponent(id)}/attendees`);
  // products to hand out: totals per product + choice, and who bought what
  const xTotals = new Map();
  for (const o of extras) for (const x of o.items) { const k = x.name + (x.choice ? ` · ${x.choice}` : ''); xTotals.set(k, (xTotals.get(k) || 0) + x.qty); }
  const s = ev.stats;
  $app.innerHTML = `
    <div class="section-head"><div><a href="${me.role === 'admin' ? '#/admin/events' : '#/dashboard'}" class="small">← ${me.role === 'admin' ? 'Admin · Events' : 'Dashboard'}</a><h1>${esc(ev.title)}</h1><div class="muted">${esc(fmtLong(ev.startsAt))} · ${esc(ev.venue)}</div></div>
      <div class="actions"><a class="btn btn-blue" href="#/scan/${esc(ev.id)}">📷 Door scanner</a><a class="btn btn-ghost" href="#/campaigns?event=${esc(ev.id)}">✉️ Email these guests</a><button class="btn btn-ghost" id="csvBtn" ${attendees.length ? '' : 'disabled'}>⬇ Export CSV</button></div></div>
    <div class="stats">
      <div class="stat"><div class="muted small">Tickets sold</div><div class="num">${s.paidSold ?? s.sold} / ${s.capacity}</div>${s.comped ? `<div class="muted small">+ ${s.comped} complimentary</div>` : ''}</div>
      <div class="stat"><div class="muted small">Orders</div><div class="num">${s.orders}</div></div>
      <div class="stat"><div class="muted small">Gross ticket sales</div><div class="num">${money(s.revenue)}</div></div>
      ${s.extrasSold ? `<div class="stat"><div class="muted small">🛍️ Product sales</div><div class="num">${money(s.extrasRevenue)}</div><div class="muted small">${s.extrasSold} item${s.extrasSold === 1 ? '' : 's'}</div></div>` : ''}
      <div class="stat"><div class="muted small">Checked in</div><div class="num">${s.checkedIn}</div></div>
    </div>
    <div class="panel" style="margin-bottom:22px">
      <h3>🚪 Door check-in</h3>
      <form id="ciForm" style="display:flex;gap:10px;flex-wrap:wrap">
        <input name="code" placeholder="Enter ticket code, e.g. TJ-1A2B3C4D" required style="flex:1;min-width:220px;padding:11px 13px;border-radius:10px;border:1px solid var(--field-line);background:var(--card);color:var(--ink);font-size:1rem;font-family:ui-monospace,Menlo,monospace;text-transform:uppercase" />
        <button class="btn btn-green">Check in</button>
        <button type="button" class="btn btn-blue" id="scanBtn">📷 Scan QR</button>
      </form>
      <div id="scanner" class="hidden" style="margin-top:14px"><video id="scanVideo" playsinline muted style="width:100%;max-width:420px;border-radius:12px;background:#000"></video><div class="muted small" id="scanMsg">Point the camera at a ticket QR code…</div></div>
    </div>
    <div class="panel comp-panel" style="margin-bottom:22px">
      <h3>🎁 Complimentary tickets</h3>
      <p class="muted small" style="margin-top:-4px">Send free tickets to guests, VIPs, staff or sponsors. They get the same QR tickets by email (and text if you add a number). Works with any ticket type, including <strong>🔒 private</strong> ones. Comps count toward capacity but never as sales.</p>
      <form id="compForm" class="comp-form">
        <div class="field"><label>Ticket type</label><select name="tierId" required>${ev.tiers.map((t) => `<option value="${esc(t.id)}" ${t.remaining ? '' : 'disabled'}>${t.visibility === 'private' ? '🔒 ' : ''}${esc(t.name)} — ${t.remaining} left${t.visibility === 'private' ? ' (private)' : ''}</option>`).join('')}</select></div>
        <div class="field"><label>How many</label><input name="qty" type="number" min="1" max="50" value="1" required /></div>
        <div class="field"><label>Guest name</label><input name="name" required placeholder="Full name" /></div>
        <div class="field"><label>Guest email</label><input name="email" type="email" required placeholder="guest@email.com" /></div>
        <div class="field"><label>Mobile <span class="muted small">(optional, for a text)</span></label><input name="phone" type="tel" placeholder="+1 242 555 0123" /></div>
        <div class="field comp-note"><label>Message <span class="muted small">(optional)</span></label><input name="note" maxlength="300" placeholder="e.g. Thanks for your support — enjoy the show!" /></div>
        <div class="comp-actions"><button class="btn btn-primary">🎁 Send complimentary tickets</button></div>
      </form>
    </div>
    ${extras.length ? `<div class="panel" style="margin-bottom:22px">
      <h3>🛍️ Products to hand out</h3>
      <div class="tx-totals">${[...xTotals].map(([k, n]) => `<span class="tx-pill">${esc(k)} <strong>× ${n}</strong></span>`).join('')}</div>
      <div class="table-wrap"><table><thead><tr><th>Buyer</th><th>Order #</th><th>Products</th></tr></thead><tbody>
        ${extras.map((o) => `<tr><td><strong>${esc(o.buyerName)}</strong>${o.test ? ' <span class="badge">Test</span>' : ''}<div class="muted small">${esc(o.buyerEmail)}${o.buyerPhone ? ` · ${esc(o.buyerPhone)}` : ''}</div></td><td class="code" style="font-size:.85rem">${esc(o.orderId.slice(-8).toUpperCase())}</td><td>${o.items.map((x) => esc(extraText(x))).join('<br>')}</td></tr>`).join('')}
      </tbody></table></div>
    </div>` : ''}
    ${attendees.length ? `<div class="table-wrap"><table><thead><tr><th>Attendee</th><th>Ticket</th><th>Code</th><th>Purchased</th><th>Status</th></tr></thead><tbody>
      ${attendees.map((a) => `<tr><td><strong>${esc(a.holderName || a.buyerName)}</strong>${a.seat && a.seatId ? ` <span class="badge seat">🪑 ${esc(a.seat)}</span>` : ''}${a.comp ? ' <span class="badge comp">🎁 Comp</span>' : ''}<div class="muted small">${esc(a.holderEmail || a.buyerEmail)}${a.holderPhone ? ` · ${esc(a.holderPhone)}` : ""}</div>${a.holderName && a.holderName !== a.buyerName ? `<div class="muted small">Bought by ${esc(a.buyerName)}</div>` : ''}${a.comp && a.compNote ? `<div class="muted small">“${esc(a.compNote)}”</div>` : ''}</td><td>${esc(a.tierName)}</td><td class="code" style="font-size:.9rem">${esc(a.code)}</td><td class="small">${esc(fmtShort(a.purchasedAt))}</td>
      <td>${a.checkedIn ? `<span class="checked">✓ In at ${esc(fmtTime(a.checkedInAt))}</span> <button class="btn btn-ghost btn-sm" data-unci="${esc(a.code)}">↩ Undo</button>` : `<button class="btn btn-ghost btn-sm" data-ci="${esc(a.code)}">Check in</button>${undoNote(a)}`}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty"><div class="big">🧾</div><h3>No tickets sold yet</h3><p class="muted">Share your event link to start selling.</p></div>'}`;
  const checkin = async (code) => {
    try { const r = await api('/api/organizer/checkin', { method: 'POST', body: { code, eventId: ev.id } }); toast(`✓ ${r.ticket.buyerName} — ${r.ticket.tierName}${r.ticket.seat ? ' · 🪑 ' + r.ticket.seat : ''}`); pageAttendees(id); }
    catch (e) { toast(e.message, true); }
  };
  $app.querySelectorAll('[data-unci]').forEach((b) => (b.onclick = async () => {
    const code = b.dataset.unci;
    const a = attendees.find((x) => x.code === code);
    const reason = await askUndoReason(a ? a.holderName || a.buyerName : 'This ticket', code);
    if (!reason) return;
    b.disabled = true;
    try { const r = await api('/api/organizer/checkin/undo', { method: 'POST', body: { code, eventId: ev.id, reason } }); toast(`↩ ${r.ticket.buyerName} marked as not checked in`); pageAttendees(id); }
    catch (e) { toast(e.message, true); b.disabled = false; }
  }));
  document.getElementById('ciForm').onsubmit = (e) => { e.preventDefault(); checkin(new FormData(e.target).get('code').trim()); };
  document.getElementById('compForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const r = await api(`/api/events/${encodeURIComponent(ev.id)}/comp`, { method: 'POST', body: { ...f, qty: Number(f.qty) } });
      toast(`🎁 Sent ${r.order.tickets.length} complimentary ticket${r.order.tickets.length > 1 ? 's' : ''} to ${r.order.buyerName}`);
      pageAttendees(id);
    } catch (err) { toast(err.message, true); btn.disabled = false; btn.textContent = '🎁 Send complimentary tickets'; }
  };
  document.getElementById('scanBtn').onclick = () => startScanner((code) => checkin(code));
  $app.querySelectorAll('[data-ci]').forEach((b) => (b.onclick = () => checkin(b.dataset.ci)));
  document.getElementById('csvBtn').onclick = () => {
    const q = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const csv = ['First Name,Last Name,Email,Ticket,Price,Code,Purchased,Checked In,Complimentary,Attendee Name,Attendee Email,Attendee Phone', ...attendees.map((a) => [a.buyerFirstName, a.buyerLastName, a.buyerEmail, a.tierName, a.price, a.code, a.purchasedAt, a.checkedIn ? 'yes' : 'no', a.comp ? 'yes' : 'no', a.holderName || a.buyerName, a.holderEmail || a.buyerEmail, a.holderPhone || a.buyerPhone || ''].map(q).join(','))].join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = `${ev.title.replace(/[^\w]+/g, '-')}-attendees.csv`; link.click();
  };
}

// ---------- admin panel ----------
const rolePill = (r) => `<span class="role-pill ${esc(r)}">${ROLE_LABEL[r] || esc(r)}</span>`;
const statusPill = (u) => (u.suspended ? '<span class="badge cancelled">Suspended</span>' : '<span class="badge published">Active</span>');
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

// ---------- Coupon codes (organizer "Coupon codes" page and Admin → Coupons) ----------
const cpnOff = (c) => (c.type === 'percent' ? `${+c.amount}% off` : `${money(c.amount)} off each ticket`);
const cpnStateBadge = (c) => ({ active: '<span class="badge published">Active</span>', disabled: '<span class="badge">Turned off</span>', expired: '<span class="badge cancelled">Expired</span>', 'used up': '<span class="badge draft">Used up</span>' }[c.state] || '');
function cpnShareText(c) {
  const what = c.eventId === 'all' ? 'tickets to any event on TicketJunkies' : `tickets to ${c.eventTitle}`;
  return `🎟️ Get ${cpnOff(c)} ${what}! Use code ${c.code} at checkout.`;
}
// Share one code, or a list of codes (batch): native share, WhatsApp, X, Telegram, text, email, copy
function openCouponShare(list) {
  document.getElementById('shareModal')?.remove();
  const one = list.length === 1 ? list[0] : null;
  const first = list[0];
  const text = one ? cpnShareText(one) : `🎟️ ${cpnOff(first)} ${first.eventId === 'all' ? 'tickets on TicketJunkies' : `tickets to ${first.eventTitle}`}. Your codes:\n${list.map((c) => c.code).join('\n')}`;
  const url = first.link || location.origin;
  const full = `${text}\n${url}`;
  const e = encodeURIComponent;
  const targets = [
    { id: 'whatsapp', label: 'WhatsApp', color: '#25D366', href: `https://wa.me/?text=${e(full)}` },
    { id: 'x', label: 'X', color: '#000000', href: `https://twitter.com/intent/tweet?text=${e(text.replace(/\n/g, ' '))}&url=${e(url)}` },
    { id: 'telegram', label: 'Telegram', color: '#229ED9', href: `https://t.me/share/url?url=${e(url)}&text=${e(text)}` },
    { id: 'sms', label: 'Text message', color: '#34C759', href: `sms:?&body=${e(full)}`, self: true },
    { id: 'email', label: 'Email', color: '#EA4335', href: `mailto:?subject=${e(one ? `Your discount code: ${one.code}` : 'Your discount codes')}&body=${e(full)}`, self: true },
  ];
  const wrap = document.createElement('div');
  wrap.id = 'shareModal'; wrap.className = 'modal-backdrop';
  wrap.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-label="Share coupon">
      <div class="modal-head"><h3>${one ? 'Share this coupon' : `Share ${list.length} coupons`}</h3><button class="modal-x" aria-label="Close">×</button></div>
      <div class="cpn-share-code">${one ? `<b>${esc(one.code)}</b><span>${esc(cpnOff(one))} · ${esc(one.eventTitle)}</span>` : `<b>${list.length} codes</b><span>${esc(cpnOff(first))} · ${esc(first.eventTitle)}</span>`}</div>
      <div class="share-grid">
        ${navigator.share ? `<button class="share-opt" data-act="native"><span class="share-ico" style="--c:#6b7280">${SHARE_ICON.replace(/16/g, '20')}</span>Share via…</button>` : ''}
        ${targets.map((x) => `<a class="share-opt" href="${esc(x.href)}" ${x.self ? '' : 'target="_blank" rel="noopener"'}><span class="share-ico" style="--c:${x.color}">${ICONS[x.id]}</span>${esc(x.label)}</a>`).join('')}
        <button class="share-opt" data-act="copy"><span class="share-ico" style="--c:#376eb8">${ICONS.link}</span>Copy message</button>
      </div>
      <div class="share-link"><textarea readonly rows="${one ? 3 : 5}" aria-label="Message">${esc(full)}</textarea></div>
    </div>`;
  tjFloat().appendChild(wrap);
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (ev) => { if (ev.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.onclick = (ev) => { if (ev.target === wrap) close(); };
  wrap.querySelector('.modal-x').onclick = close;
  wrap.querySelectorAll('a.share-opt').forEach((a) => a.addEventListener('click', () => setTimeout(close, 300)));
  wrap.querySelectorAll('[data-act]').forEach((b) => (b.onclick = async () => {
    if (b.dataset.act === 'native') { try { await navigator.share({ title: 'TicketJunkies coupon', text, url }); close(); } catch {} return; }
    await copyText(full); toast(one ? `Copied: ${one.code}` : `Copied ${list.length} codes`);
  }));
}
async function pageCoupons(params) {
  loading();
  $app.innerHTML = `<div class="section-head"><div><a href="#/dashboard" class="small">← My Events</a><h1>🏷️ Coupon codes</h1><div class="muted">Make discount codes for your events, one at a time or a whole batch, then share them. Buyers type the code at checkout.</div></div></div><div id="cpnBody">${loadingHtml()}</div>`;
  const el = document.getElementById('cpnBody');
  try { await renderCoupons(el, params); }
  catch (err) { el.innerHTML = `<div class="empty"><div class="big">🏷️</div><h2>Coupons aren't available</h2><p class="muted">${esc(err.message)}</p><a class="btn btn-primary" href="#/dashboard">Back to My Events</a></div>`; }
}
async function renderCoupons(el, params, opts = {}) {
  const data = await api('/api/coupons');
  const admin = data.isAdmin, evs = data.events;
  const pre = params && params.get ? params.get('event') || '' : '';
  const filter = opts.filter ?? pre;
  const evOpts = (sel) => (admin ? `<option value="all" ${sel === 'all' ? 'selected' : ''}>🌍 All events (every ticket on the site)</option>` : '')
    + evs.map((e) => `<option value="${esc(e.id)}" ${e.id === sel ? 'selected' : ''}>${esc(e.title)} · ${esc(fmtShort(e.startsAt))}${e.upcoming ? '' : ' (past)'}</option>`).join('');
  const list = data.coupons.filter((c) => !filter || c.eventId === filter);
  // group batches together
  const groups = [];
  const byBatch = {};
  for (const c of list) {
    if (c.batchId) { if (!byBatch[c.batchId]) groups.push(byBatch[c.batchId] = { batch: true, items: [] }); byBatch[c.batchId].items.push(c); }
    else groups.push({ batch: false, items: [c] });
  }
  const uses = (c) => `${c.used} / ${c.usageLimit || '∞'}`;
  const row = (c, inBatch) => `<tr data-id="${esc(c.id)}">
      <td><code class="cpn-code">${esc(c.code)}</code>${c.note && !inBatch ? `<div class="muted small">${esc(c.note)}</div>` : ''}</td>
      ${inBatch ? '' : `<td class="small">${esc(cpnOff(c))}<div class="muted">${esc(c.eventTitle)}</div></td>`}
      <td class="small" data-l="Uses">${uses(c)}</td>
      ${inBatch ? '' : `<td class="small" data-l="Expires">${c.expires ? esc(fmtDate(c.expires)) : 'never'}</td>`}
      <td>${cpnStateBadge(c)}</td>
      <td><div class="actions cpn-actions">
        <button class="btn btn-primary btn-sm" data-cshare="${esc(c.id)}">${SHARE_ICON} Share</button>
        <button class="btn btn-ghost btn-sm" data-ccopy="${esc(c.code)}">Copy</button>
        <button class="btn btn-ghost btn-sm" data-cact="${c.active ? 'disable' : 'enable'}" data-ids="${esc(c.id)}">${c.active ? 'Turn off' : 'Turn on'}</button>
        <button class="btn btn-ghost btn-sm" data-cact="delete" data-ids="${esc(c.id)}" title="Delete">🗑</button>
      </div></td></tr>`;
  const groupHtml = (g) => {
    if (!g.batch) return `<div class="table-wrap cpn-single"><table><tbody>${row(g.items[0], false)}</tbody></table></div>`;
    const f = g.items[0];
    const ids = g.items.map((c) => c.id).join(',');
    const usedN = g.items.filter((c) => c.used > 0).length;
    return `<details class="cpn-batch">
      <summary><span class="cpn-batch-title"><strong>📦 Batch of ${g.items.length} codes</strong> · ${esc(cpnOff(f))} · ${esc(f.eventTitle)}${f.note ? ` · ${esc(f.note)}` : ''}</span>
        <span class="muted small">${usedN} used · ${f.usageLimit ? `${f.usageLimit} use${f.usageLimit === 1 ? '' : 's'} each` : 'unlimited uses'}${f.expires ? ` · until ${esc(fmtDate(f.expires))}` : ''}</span></summary>
      <div class="cpn-batch-tools">
        <button class="btn btn-primary btn-sm" data-bshare="${esc(f.batchId)}">${SHARE_ICON} Share all</button>
        <button class="btn btn-ghost btn-sm" data-bcopy="${esc(f.batchId)}">Copy all codes</button>
        <button class="btn btn-ghost btn-sm" data-bcsv="${esc(f.batchId)}">⬇ Download CSV</button>
        <button class="btn btn-ghost btn-sm" data-cact="disable" data-ids="${esc(ids)}">Turn all off</button>
        <button class="btn btn-ghost btn-sm" data-cact="delete" data-ids="${esc(ids)}">🗑 Delete batch</button>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Code</th><th>Uses</th><th>Status</th><th></th></tr></thead><tbody>${g.items.map((c) => row(c, true)).join('')}</tbody></table></div>
    </details>`;
  };
  el.innerHTML = `<div class="settings-page cpn-page">
    <div class="form-card">
      <h3>🏷️ New coupon</h3>
      <p class="muted small">The discount comes off the ticket price at checkout (the service fee stays). ${admin ? '' : 'Codes only work for your own event.'}</p>
      ${errBox('cpnErr')}
      <form id="cpnForm">
        <div class="cpn-modes"><label class="check"><input type="radio" name="mode" value="single" checked /> One code</label><label class="check"><input type="radio" name="mode" value="batch" /> A batch of codes</label></div>
        <div class="row">
          <div class="field"><label>For which event?</label><select name="eventId" required>${evs.length || admin ? evOpts(pre || (admin ? '' : evs[0] ? evs[0].id : '')) : '<option value="">Create an event first</option>'}</select></div>
          <div class="field"><label>Discount</label><div class="cpn-amt"><select name="type"><option value="percent">% off</option><option value="fixed">$ off each ticket</option></select><input name="amount" type="number" min="0.01" step="0.01" placeholder="10" required /></div></div>
        </div>
        <div class="row cpn-single-f">
          <div class="field"><label>Code <span class="muted">(optional)</span></label><input name="code" maxlength="30" placeholder="e.g. SUMMER10 (leave empty for a random code)" class="cpn-upper" /></div>
          <div class="field"><label>How many times can it be used?</label><input name="usageLimit" type="number" min="0" step="1" placeholder="0 = unlimited" /></div>
        </div>
        <div class="row cpn-batch-f hidden">
          <div class="field"><label>How many codes?</label><input name="count" type="number" min="2" max="500" step="1" value="10" /></div>
          <div class="field"><label>Start every code with <span class="muted">(optional)</span></label><input name="prefix" maxlength="12" placeholder="e.g. VIP → VIP-7KQ2M9A" class="cpn-upper" /></div>
          <div class="field"><label>Uses per code</label><input name="batchUses" type="number" min="0" step="1" value="1" /></div>
        </div>
        <div class="row">
          <div class="field"><label>Expires <span class="muted">(optional)</span></label><input name="expires" type="date" min="${new Date().toISOString().slice(0, 10)}" /></div>
          <div class="field"><label>Note for yourself <span class="muted">(optional)</span></label><input name="note" maxlength="120" placeholder="e.g. For the DJ's friends" /></div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn btn-primary" id="cpnGo">Create coupon</button></div>
      </form>
    </div>
    <div class="form-card">
      <h3>🎟️ Your coupons</h3>
      <div class="cpn-filter"><label class="muted small">Show</label><select id="cpnFilter"><option value="">All events</option>${admin ? `<option value="all" ${filter === 'all' ? 'selected' : ''}>Coupons for all events</option>` : ''}${evs.map((e) => `<option value="${esc(e.id)}" ${filter === e.id ? 'selected' : ''}>${esc(e.title)}</option>`).join('')}</select></div>
      ${groups.length ? groups.map(groupHtml).join('') : '<p class="muted">No coupons yet. Create one above and share it with your fans.</p>'}
      <p class="muted small">Buyers type the code in the <strong>Have a coupon?</strong> box at checkout. Codes aren't case-sensitive.</p>
    </div>
  </div>`;
  const f = document.getElementById('cpnForm');
  const batchMode = () => f.querySelector('input[name="mode"]:checked').value === 'batch';
  const sync = () => {
    f.querySelector('.cpn-single-f').classList.toggle('hidden', batchMode());
    f.querySelector('.cpn-batch-f').classList.toggle('hidden', !batchMode());
    document.getElementById('cpnGo').textContent = batchMode() ? `Create ${Number(f.count.value) || ''} codes` : 'Create coupon';
  };
  f.onchange = sync; f.count.oninput = sync; sync();
  const byId = (id) => data.coupons.find((c) => c.id === id);
  const batchOf = (b) => data.coupons.filter((c) => c.batchId === b);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = document.getElementById('cpnGo'); btn.disabled = true;
    const b = batchMode();
    const body = { mode: b ? 'batch' : 'single', eventId: f.eventId.value, type: f.type.value, amount: f.amount.value, note: f.note.value,
      expires: f.expires.value ? new Date(f.expires.value + 'T23:59:59').toISOString() : '',
      ...(b ? { count: Number(f.count.value), prefix: f.prefix.value, usageLimit: f.batchUses.value === '' ? 0 : Number(f.batchUses.value) } : { code: f.code.value, usageLimit: f.usageLimit.value === '' ? 0 : Number(f.usageLimit.value) }) };
    try {
      const r = await api('/api/coupons', { method: 'POST', body });
      toast(r.created.length === 1 ? `Coupon ${r.created[0].code} created` : `${r.created.length} coupon codes created`);
      await renderCoupons(el, params, { filter: '' });
      openCouponShare(r.created);
    } catch (err) { showErr('cpnErr', err.message); btn.disabled = false; }
  };
  document.getElementById('cpnFilter').onchange = (e) => renderCoupons(el, params, { filter: e.target.value });
  el.querySelectorAll('[data-cshare]').forEach((b) => (b.onclick = () => openCouponShare([byId(b.dataset.cshare)])));
  el.querySelectorAll('[data-ccopy]').forEach((b) => (b.onclick = async () => { await copyText(b.dataset.ccopy); toast(`Copied ${b.dataset.ccopy}`); }));
  el.querySelectorAll('[data-bshare]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); openCouponShare(batchOf(b.dataset.bshare)); }));
  el.querySelectorAll('[data-bcopy]').forEach((b) => (b.onclick = async (e) => { e.preventDefault(); const l = batchOf(b.dataset.bcopy); await copyText(l.map((c) => c.code).join('\n')); toast(`Copied ${l.length} codes`); }));
  el.querySelectorAll('[data-bcsv]').forEach((b) => (b.onclick = (e) => {
    e.preventDefault();
    const l = batchOf(b.dataset.bcsv);
    const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const csv = '\ufeff' + [['Code', 'Discount', 'Event', 'Uses', 'Expires', 'Status'], ...l.map((c) => [c.code, cpnOff(c), c.eventTitle, `${c.used}/${c.usageLimit || 'unlimited'}`, c.expires ? fmtDate(c.expires) : '', c.state])].map((r) => r.map(q).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `TicketJunkies-coupons-${l[0].code.split('-')[0]}.csv`; document.body.appendChild(a); a.click(); a.remove();
  }));
  el.querySelectorAll('[data-cact]').forEach((b) => (b.onclick = async (e) => {
    e.preventDefault();
    const ids = b.dataset.ids.split(',');
    const act = b.dataset.cact;
    if (act === 'delete' && !confirm(ids.length > 1 ? `Delete all ${ids.length} codes in this batch? They will stop working.` : 'Delete this coupon? It will stop working.')) return;
    try { await api('/api/coupons/update', { method: 'POST', body: { ids, action: act } }); toast(act === 'delete' ? 'Deleted' : act === 'disable' ? 'Turned off' : 'Turned on'); await renderCoupons(el, params, { filter: document.getElementById('cpnFilter').value }); }
    catch (err) { toast(err.message, true); }
  }));
}

// ---------- Email campaigns (Admin → Email campaigns, and the organizer's "Email your guests" page) ----------
const campLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
// ---------- Hero carousel: background images behind the big search box (Admin Panel → Hero carousel) ----------
const HERO_FX = { fade: 'Fade — images softly blend into each other', slide: 'Slide — images slide in from the right', slideUp: 'Slide up — images slide in from the bottom', kenburns: 'Slow zoom (Ken Burns) — each image slowly zooms in while it shows', zoom: 'Zoom — images zoom out into place', blur: 'Blur — images come into focus', none: 'Instant — no animation', random: 'Mix — a different effect each time' };
const HERO_DEFAULTS = { enabled: true, images: [], effect: 'fade', seconds: 6, speed: 1.2, order: 'inOrder', tint: 'brand', tintStrength: 45, dots: true, pauseOnHover: false };
/** Puts the carousel behind a .hero box (or takes it away when it is off / has no images). */
function mountHeroBg(section, over) {
  if (!section) return;
  const old = section.querySelector(':scope > .hero-bg');
  if (old) { if (old._stop) old._stop(); old.remove(); }
  const oldDots = section.querySelector(':scope > .hero-dots'); if (oldDots) oldDots.remove();
  section.classList.remove('has-bg');
  const cfg = { ...HERO_DEFAULTS, ...(over || META.hero || {}) };
  let list = (cfg.enabled === false ? [] : cfg.images || []).filter((i) => i && i.url);
  if (!list.length) return;
  if (cfg.order === 'random') list = list.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const holdMs = Math.max(2, Number(cfg.seconds) || 6) * 1000;
  const speedMs = Math.round(Math.min(Math.max(0.3, Number(cfg.speed) || 1.2) * 1000, holdMs - 300));
  const fixedFx = reduce ? (cfg.effect === 'none' ? 'none' : 'fade') : (HERO_FX[cfg.effect] ? cfg.effect : 'fade');
  const MIX = ['fade', 'slide', 'slideUp', 'kenburns', 'zoom', 'blur'];
  const pickFx = () => (fixedFx === 'random' ? MIX[Math.floor(Math.random() * MIX.length)] : fixedFx);
  const box = document.createElement('div');
  box.className = 'hero-bg';
  box.setAttribute('aria-hidden', 'true');
  box.dataset.tint = ['brand', 'dark', 'none'].includes(cfg.tint) ? cfg.tint : 'brand';
  box.style.setProperty('--hb-speed', speedMs + 'ms');
  box.style.setProperty('--hb-hold', holdMs + speedMs + 'ms');
  box.style.setProperty('--hb-tint', String(Math.min(90, Math.max(0, Number(cfg.tintStrength) || 0)) / 100));
  box.innerHTML = list.map((im) => `<div class="hb-slide" data-pos="${['top', 'bottom'].includes(im.pos) ? im.pos : 'center'}"></div>`).join('');
  const slides = [...box.children];
  const load = (i) => { const s = slides[i]; if (s && !s.dataset.ld) { s.dataset.ld = '1'; s.style.backgroundImage = `url(${JSON.stringify(list[i].url)})`; } };
  section.prepend(box);
  section.classList.add('has-bg');
  let dots = null;
  if (cfg.dots && slides.length > 1) {
    dots = document.createElement('div');
    dots.className = 'hero-dots';
    dots.innerHTML = slides.map((_, i) => `<button type="button" class="hb-dot tjt-plain" data-hb="${i}" aria-label="Show background image ${i + 1}"></button>`).join('');
    section.appendChild(dots);
  }
  let cur = 0, timer = 0, paused = false;
  const mark = () => { if (dots) [...dots.children].forEach((b, i) => b.classList.toggle('on', i === cur)); };
  // each image carries its own effect, set when it comes in or goes out (waiting images never move)
  const reset = (s, fx) => { s.classList.add('prep'); if (fx) s.dataset.fx = fx; s.classList.remove('out', 'on', 'first'); void s.offsetWidth; s.classList.remove('prep'); };
  slides.forEach((s) => (s.dataset.fx = fixedFx === 'random' ? 'fade' : fixedFx));
  slides[0].dataset.fx = pickFx();
  load(0); load(1);
  slides[0].classList.add('first');
  void slides[0].offsetWidth;
  slides[0].classList.add('on');
  setTimeout(() => { if (slides[0].classList.contains('on')) slides[0].classList.remove('first'); }, speedMs + 60);
  mark();
  const go = (to) => {
    if (to === cur || !box.isConnected) return;
    const prev = slides[cur], next = slides[to];
    const fx = pickFx();
    load(to);
    reset(next, fx);
    prev.dataset.fx = fx;
    prev.classList.remove('on', 'first'); prev.classList.add('out');
    next.classList.add('on');
    setTimeout(() => { if (!prev.classList.contains('on')) reset(prev); }, speedMs + 60);
    cur = to; mark();
    load((to + 1) % slides.length);
  };
  const stop = () => { clearTimeout(timer); timer = 0; };
  const tick = () => {
    stop();
    if (slides.length < 2) return;
    timer = setTimeout(() => {
      if (!box.isConnected) return stop();
      if (!paused && !document.hidden) go((cur + 1) % slides.length);
      tick();
    }, holdMs);
  };
  box._stop = stop;
  if (dots) dots.addEventListener('click', (e) => { const b = e.target.closest('[data-hb]'); if (!b) return; go(Number(b.dataset.hb)); tick(); });
  if (cfg.pauseOnHover) { section.addEventListener('mouseenter', () => { paused = true; }); section.addEventListener('mouseleave', () => { paused = false; }); }
  tick();
}
function optimizeHero(dataUrl, fileType) {
  return new Promise((resolve) => {
    if (/gif/i.test(fileType || '')) return resolve(dataUrl);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 2400 / img.width, 1600 / img.height);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      const out = c.toDataURL('image/jpeg', 0.84);
      resolve(out.length < dataUrl.length ? out : dataUrl);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
async function adminHero(body) {
  const st = JSON.parse(JSON.stringify({ ...HERO_DEFAULTS, ...(META.hero || {}) }));
  const hs = pageSection('home', 'hero');
  const wpMedia = () => !!(window.wp && window.wp.media);
  const opt = (pairs, v) => pairs.map(([k, l]) => `<option value="${k}" ${String(v) === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('');
  body.innerHTML = `<div class="hc-grid">
    <div class="hc-edit">
      <p class="muted" style="margin-top:0">Images that play behind the big search box on the home page. With no images (or switched off), the box keeps its orange &amp; blue colours.</p>
      ${errBox('hcErr')}
      <div class="form-section"><h3>🖼️ Images</h3>
        <label class="check" style="margin-bottom:10px"><input type="checkbox" id="hcOn" ${st.enabled !== false ? 'checked' : ''} /> <strong>Show the images behind the search box</strong></label>
        <div class="hc-imgs" id="hcImgs"></div>
        <div class="actions">
          ${wpMedia() ? '<button type="button" class="btn btn-blue" id="hcMedia">📁 Choose from Media Library</button>' : ''}
          <label class="btn btn-ghost hc-up">⬆️ Upload images<input type="file" id="hcFile" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden /></label>
        </div>
        <p class="muted small">Up to 20 images. Wide photos (landscape, at least 1600 pixels wide) look best.${wpMedia() ? ' Uploaded images are also saved in your WordPress Media Library.' : ''}</p>
      </div>
      <div class="form-section"><h3>✨ Effect &amp; timing</h3>
        <div class="field"><label>Effect</label><select id="hcFx">${opt(Object.entries(HERO_FX), st.effect)}</select></div>
        <div class="row"><div class="field"><label>Each image shows for <strong id="hcSecV">${st.seconds}s</strong></label><input type="range" id="hcSec" min="2" max="30" step="0.5" value="${st.seconds}" /></div>
          <div class="field"><label>Change speed <strong id="hcSpdV">${st.speed}s</strong></label><input type="range" id="hcSpd" min="0.3" max="3" step="0.1" value="${st.speed}" /></div></div>
        <div class="field"><label>Order</label><select id="hcOrder">${opt([['inOrder', 'In the order below'], ['random', 'Shuffle (random order each visit)']], st.order)}</select></div>
        <div class="checks"><label class="check"><input type="checkbox" id="hcDots" ${st.dots ? 'checked' : ''} /> Show dots to pick an image</label>
          <label class="check"><input type="checkbox" id="hcPause" ${st.pauseOnHover ? 'checked' : ''} /> Pause while the mouse is over it</label></div>
      </div>
      <div class="form-section"><h3>🎨 Colour over the images</h3>
        <p class="muted small" style="margin-top:0">A see-through colour on top of the photos keeps the title and text easy to read.</p>
        <div class="row"><div class="field"><label>Colour</label><select id="hcTint">${opt([['brand', 'Orange & blue (TicketJunkies colours)'], ['dark', 'Dark'], ['none', 'None']], st.tint)}</select></div>
          <div class="field"><label>Strength <strong id="hcTintV">${st.tintStrength}%</strong></label><input type="range" id="hcTintS" min="0" max="90" step="5" value="${st.tintStrength}" /></div></div>
      </div>
      <div class="actions"><button type="button" class="btn btn-primary" id="hcSave">Save carousel</button></div>
    </div>
    <div class="hc-prev"><div class="muted small" style="margin-bottom:8px">👀 Preview</div>
      <section class="hero no-side hc-demo"><h1 class="display">${esc(hs.title)}</h1><p>${esc(hs.text)}</p><div class="search hc-fake"><span>🔎 Search events, venues, organizers…</span><span class="btn btn-primary btn-sm">Search</span></div></section>
    </div></div>`;
  const imgs = document.getElementById('hcImgs');
  let pt = 0;
  const preview = () => { clearTimeout(pt); pt = setTimeout(() => mountHeroBg(body.querySelector('.hc-demo'), st), 200); };
  const draw = () => {
    imgs.innerHTML = st.images.length ? st.images.map((im, i) => `<div class="hc-img" data-i="${i}">
        <img src="${esc(im.url)}" alt="" loading="lazy" />
        <div class="hc-img-tools"><select data-pos aria-label="Which part of the image to keep in view">${opt([['center', 'Centre'], ['top', 'Top'], ['bottom', 'Bottom']], im.pos || 'center')}</select>
          <span><button type="button" class="btn btn-ghost btn-sm" data-up ${i === 0 ? 'disabled' : ''} title="Move earlier">◀</button><button type="button" class="btn btn-ghost btn-sm" data-down ${i === st.images.length - 1 ? 'disabled' : ''} title="Move later">▶</button><button type="button" class="btn btn-danger btn-sm" data-del title="Remove">✕</button></span></div>
        <span class="hc-n">${i + 1}</span></div>`).join('')
      : '<div class="empty" style="padding:22px"><div class="big">🖼️</div><p class="muted">No images yet. Add some below.</p></div>';
    preview();
  };
  const add = (url) => {
    if (st.images.some((x) => x.url === url)) return false;
    if (st.images.length >= 20) { toast('The carousel can have up to 20 images', true); return false; }
    st.images.push({ url, pos: 'center' }); return true;
  };
  imgs.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const i = Number(b.closest('[data-i]').dataset.i);
    if (b.hasAttribute('data-del')) st.images.splice(i, 1);
    else if (b.hasAttribute('data-up')) [st.images[i - 1], st.images[i]] = [st.images[i], st.images[i - 1]];
    else if (b.hasAttribute('data-down')) [st.images[i + 1], st.images[i]] = [st.images[i], st.images[i + 1]];
    draw();
  });
  imgs.addEventListener('change', (e) => { if (e.target.hasAttribute('data-pos')) { st.images[Number(e.target.closest('[data-i]').dataset.i)].pos = e.target.value; preview(); } });
  document.getElementById('hcFile').onchange = async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    let n = 0;
    for (const f of files) {
      if (!/^image\/(png|jpe?g|webp|gif)$/.test(f.type)) { toast(`${f.name}: use a PNG, JPG, WEBP or GIF`, true); continue; }
      try {
        toast(`Uploading ${f.name}…`);
        const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file')); r.readAsDataURL(f); });
        const { url } = await api('/api/upload', { method: 'POST', body: { dataUrl: await optimizeHero(data, f.type) } });
        if (add(url)) n++;
      } catch (err) { toast(`${f.name}: ${err.message}`, true); }
    }
    if (n) { toast(`${n} image${n > 1 ? 's' : ''} added — remember to save`); draw(); }
  };
  const mb = document.getElementById('hcMedia');
  if (mb) mb.onclick = () => {
    const frame = window.wp.media({ title: 'Choose images for the hero carousel', button: { text: 'Add to carousel' }, multiple: 'add', library: { type: 'image' } });
    frame.on('select', () => {
      let n = 0;
      frame.state().get('selection').each((a) => { const j = a.toJSON(); if (j.url && add(j.url)) n++; });
      if (n) { toast(`${n} image${n > 1 ? 's' : ''} added — remember to save`); draw(); }
    });
    frame.open();
  };
  const bind = (id, key, fmt, num) => { const el = document.getElementById(id); el.addEventListener('input', () => { st[key] = num ? Number(el.value) : el.value; if (fmt) document.getElementById(id + 'V').textContent = fmt(el.value); preview(); }); el.addEventListener('change', () => { st[key] = num ? Number(el.value) : el.value; preview(); }); };
  bind('hcSec', 'seconds', (v) => v + 's', true);
  bind('hcSpd', 'speed', (v) => v + 's', true);
  bind('hcTintS', 'tintStrength', (v) => v + '%', true);
  bind('hcFx', 'effect'); bind('hcOrder', 'order'); bind('hcTint', 'tint');
  [['hcOn', 'enabled'], ['hcDots', 'dots'], ['hcPause', 'pauseOnHover']].forEach(([id, k]) => (document.getElementById(id).onchange = (e) => { st[k] = e.target.checked; preview(); }));
  document.getElementById('hcSave').onclick = async () => {
    try {
      const r = await api('/api/admin/hero', { method: 'PUT', body: st });
      META.hero = r.hero; toast('Hero carousel saved');
      document.getElementById('hcErr').classList.add('hidden');
    } catch (err) { showErr('hcErr', err.message); }
  };
  draw();
}

// ---------- editable forms (Admin Panel → Forms) ----------
const formCfg = (key) => (META.forms && META.forms[key]) || null;
const FT_LABEL = { text: 'Short text', textarea: 'Paragraph', email: 'Email', tel: 'Phone', number: 'Number', date: 'Date', select: 'Dropdown', checkbox: 'Tick box', file: 'File upload', logo: 'Logo upload', section: 'Section heading' };
function formFieldHtml(f, v, named) {
  const nm = named ? ` name="${esc(f.core ? f.k : 'x_' + f.k)}"` : '';
  const req = named && f.required ? ' required' : '';
  const ph = f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : '';
  const max = ` maxlength="${f.max || (f.type === 'textarea' ? 2000 : 500)}"`;
  const lbl = `<label>${esc(f.label)} ${f.required ? '<span class="req">*</span>' : '<span class="muted small">(optional)</span>'}</label>`;
  const help = f.help ? `<span class="muted small">${esc(f.help)}</span>` : '';
  const val = v == null ? '' : String(v);
  const d = ` data-f="${esc(f.k)}"`;
  let input;
  if (f.type === 'checkbox') return `<div class="field"><label class="check"><input type="checkbox"${nm}${d}${req} ${val ? 'checked' : ''} /> ${esc(f.label)}${f.required ? ' <span class="req">*</span>' : ''}</label>${help}</div>`;
  if (f.type === 'textarea') input = `<textarea${nm}${d}${req}${max}${ph} style="min-height:${f.k === 'message' ? 140 : 90}px">${esc(val)}</textarea>`;
  else if (f.type === 'select') input = `<select${nm}${d}${req}>${f.required && val ? '' : '<option value="">— Choose —</option>'}${(f.options || []).map((o) => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  else if (f.type === 'file') input = `<input type="file"${d}${req} accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,image/*" />`;
  else if (f.type === 'logo') input = `<div class="org-new-logo"><span class="org-logo" data-logo-prev>?</span><input type="file" data-logo-file accept="image/png,image/jpeg,image/webp,image/gif" /><input type="hidden"${d} value="${esc(val)}" /></div>`;
  else if (f.type === 'number') input = `<input type="number"${nm}${d}${req}${ph} ${f.core ? 'min="0.01" max="1000000" step="0.01"' : 'step="any"'} inputmode="decimal" value="${esc(val)}" />`;
  else input = `<input type="${{ email: 'email', tel: 'tel', date: 'date' }[f.type] || 'text'}"${nm}${d}${req}${max}${ph} value="${esc(val)}"${f.type === 'email' ? ' autocomplete="email"' : f.type === 'tel' ? ' autocomplete="tel"' : ''} />`;
  return `<div class="field">${lbl}${input}${help}</div>`;
}
/** A form's fields in the admin's order: half-width fields sit two to a row, section headings split the form. */
function formFieldsHtml(cfg, { values = {}, named = true } = {}) {
  const out = []; let pair = [];
  const flush = () => { if (pair.length) out.push(`<div class="row">${pair.join('')}</div>`); pair = []; };
  for (const f of cfg.fields) {
    if (f.hidden) continue;
    if (f.type === 'section') { flush(); out.push(`<div class="form-sec">${f.label ? `<h3>${esc(f.label)}</h3>` : ''}${f.help ? `<p class="muted small">${esc(f.help)}</p>` : ''}</div>`); continue; }
    const h = formFieldHtml(f, values[f.k], named);
    if (f.width === 'half') { pair.push(h); if (pair.length === 2) flush(); } else { flush(); out.push(h); }
  }
  flush();
  return out.join('');
}
/** Values of a rendered form: built-in fields in body, added fields in extra, labels of empty required fields in missing. */
function readFormFields(root, cfg) {
  const body = {}, extra = {}, missing = [];
  for (const f of cfg.fields) {
    if (f.hidden || f.type === 'section' || f.type === 'file') continue;
    const el = root.querySelector(`[data-f="${f.k}"]`);
    if (!el) continue;
    const v = f.type === 'checkbox' ? el.checked : el.value.trim();
    if (f.required && !v) missing.push(f.label);
    if (f.core) body[f.k] = v; else extra[f.k] = v;
  }
  return { body, extra, missing };
}
const extrasHtml = (list) => (list || []).map(([l, v]) => `<div class="muted small"><strong>${esc(l)}:</strong> ${esc(v)}</div>`).join('');

// ---------- Admin Panel → Speed & Security ----------
const PROTECT_ROWS = [
  // [key, group, title, what it does, WordPress only]
  ['aiTrain', 'sec', '🤖 Block AI scrapers', 'Stops AI companies copying your pages, flyers and event details to train their AI (ChatGPT/GPTBot, Claude, Meta AI, ByteDance, Common Crawl and 50+ more). Google and Bing search still work.', false],
  ['aiAssist', 'sec', '🧠 Block AI assistants & AI agents', 'Stops ChatGPT, Claude, Perplexity and other AI tools reading your pages for their users, and removes the AI-agent files Elementor adds (llms.txt, API lists). Turn off if you want AI chat apps to recommend your events.', false],
  ['scanners', 'sec', '🕵️ Block hacking tools', 'Turns away the tools hackers use to look for weak spots (WPScan, sqlmap, Nikto, Nuclei…).', false],
  ['firewall', 'sec', '🧱 Firewall', 'Blocks web addresses that try to break in: database attacks (SQL injection), hidden scripts, reading private server files, and probing for backups and passwords.', false],
  ['loginGuard', 'sec', '🔐 Lock out password guessers on wp-login.php', 'After the number of wrong tries set in Settings → Security, that address must wait before trying again. Wrong name and wrong password show the same message, so bots can\'t find real accounts.', true],
  ['serverFiles', 'sec', '🗄️ Lock server files', 'Blocks wp-config.php, backups, logs and files that show your WordPress version, and stops scripts running from the uploads folder (written to .htaccess; checked automatically and undone if the server doesn\'t accept it).', true],
  ['xmlrpcOff', 'sec', '📵 Turn off XML-RPC', 'An old remote-control door bots use to guess passwords. Only turn this off if you use Jetpack or the WordPress phone app.', true],
  ['fileEditOff', 'sec', '✏️ Turn off the theme & plugin file editor', 'If someone ever got into an admin account, they couldn\'t change the site\'s code from the dashboard.', true],
  ['preload', 'speed', '⚡ Send page data with the page', 'Settings, events and the calendar arrive inside the page, so pages don\'t wait for one request after another.', true],
  ['dataCache', 'speed', '🗃️ Short data cache', 'Visitors who aren\'t logged in get event lists and settings from a cache (1–5 minutes) that empties as soon as you change anything.', true],
  ['prefetch', 'speed', '🚀 Open pages instantly', 'When a visitor points at a link (or touches it on a phone), the page starts loading straight away, so it opens almost instantly on click.', true],
  ['trimScripts', 'speed', '✂️ Trim scripts', 'Shop scripts only load on cart, checkout and account pages; old jQuery Migrate is skipped; faster connections to fonts and maps.', true],
];
async function adminProtect(body) {
  let d = await api('/api/admin/protect');
  const wp = d.status && d.status.platform === 'wordpress';
  const when = (t) => new Date(t * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const statusHtml = () => {
    const s = d.status || {};
    const items = [];
    if (wp) {
      const lsc = s.lscache ? (s.lscacheOn === false ? ['warn', 'LiteSpeed page cache is OFF', 'This is the biggest speed boost. In your dashboard go to <b>LiteSpeed Cache → Cache</b>, set <b>Enable Cache</b> to <b>ON</b> and click <b>Save Changes</b>.'] : ['ok', 'LiteSpeed page cache is on', 'Pages are kept ready-made, so they open in a fraction of a second. Purge it after big changes (it also empties by itself when you save events and settings).'])
        : s.liteSpeedServer ? ['warn', 'LiteSpeed Cache plugin not active', 'Your server is LiteSpeed. Install and activate the free <b>LiteSpeed Cache</b> plugin (Plugins → Add New), then set <b>Enable Cache</b> to <b>ON</b>. This is the biggest speed boost.']
          : ['info', 'No page cache plugin found', 'Ask your host which page cache works best on your server.'];
      items.push(lsc);
      const sf = s.serverFiles;
      items.push(!d.settings.serverFiles ? ['info', 'Server file lock is off', ''] : sf && sf.ok ? ['ok', 'Server files locked', 'wp-config.php, backups, logs and scripts in uploads are blocked.'] : ['warn', 'Server file lock not active', esc((sf && sf.msg) || 'Not checked yet.') + ' <button type="button" class="btn btn-ghost btn-sm" id="pfRecheck">Check again</button>']);
      items.push(s.objectCache ? ['ok', 'Object cache on', 'The database is helped by a memory cache.'] : ['info', 'No object cache', 'Optional: if your host offers Redis or Memcached, turn it on in LiteSpeed Cache → Cache → Object for a little more speed.']);
    }
    items.push(s.https ? ['ok', 'Secure connection (https)', 'Certificate check and https settings: <a href="#/admin/ssl">SSL &amp; HTTPS</a>.'] : ['warn', 'Not using https', 'Turn on SSL with your host and use https in Settings → General.']);
    return `<div class="pf-status">${items.map(([k, t, x]) => `<div class="pf-st ${k}"><span class="pf-st-i">${k === 'ok' ? '✅' : k === 'warn' ? '⚠️' : 'ℹ️'}</span><div><strong>${t}</strong>${x ? `<div class="small">${x}</div>` : ''}</div></div>`).join('')}</div>`;
  };
  const rowHtml = ([k, , title, desc]) => `<label class="pf-row"><span class="pf-sw"><input type="checkbox" data-k="${k}" ${d.settings[k] ? 'checked' : ''} /><i></i></span><span><strong>${title}</strong><span class="small muted">${desc}</span></span></label>`;
  const logHtml = () => {
    const days = d.log.days || {}, recent = d.log.recent || [];
    const keys = Object.keys(days).sort().reverse().slice(0, 7);
    const by = {}; let total = 0;
    keys.forEach((day) => Object.entries(days[day]).forEach(([why, n]) => { by[why] = (by[why] || 0) + n; total += n; }));
    const sum = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([why, n]) => `<span class="pf-chip"><b>${n.toLocaleString()}</b> ${esc(why)}</span>`).join('');
    return `<div class="pf-total"><span class="pf-big">${total.toLocaleString()}</span><span>blocked in the last 7 days</span></div>
      ${sum ? `<div class="pf-chips">${sum}</div>` : '<p class="muted">Nothing blocked yet.</p>'}
      ${recent.length ? `<div class="table-wrap"><table class="table pf-log"><thead><tr><th>When</th><th>Why</th><th>What</th><th>From</th></tr></thead><tbody>${recent.slice(0, 25).map((r) => `<tr><td>${esc(when(r.t))}</td><td><span class="badge">${esc(r.why)}</span></td><td class="small">${esc(r.what || r.path)}${r.ua ? `<div class="muted pf-ua">${esc(r.ua)}</div>` : ''}</td><td class="small">${esc(r.ip || '')}</td></tr>`).join('')}</tbody></table></div>
        <button type="button" class="btn btn-ghost btn-sm" id="pfClear">Clear the list</button>` : ''}`;
  };
  const render = () => {
    const rows = PROTECT_ROWS.filter((r) => wp || !r[4]);
    body.innerHTML = `<p class="muted">Keep TicketJunkies fast and shut the door on hackers, password guessers and AI bots. Everything is on by default; switch off anything you don't want.${wp ? '' : ' (Some options only apply to the WordPress version of the site.)'}</p>
      <h3 class="pf-h">Status</h3>${statusHtml()}
      <h3 class="pf-h">🛡️ Security</h3><div class="pf-rows">${rows.filter((r) => r[1] === 'sec').map(rowHtml).join('')}</div>
      ${wp ? `<h3 class="pf-h">⚡ Speed</h3><div class="pf-rows">${rows.filter((r) => r[1] === 'speed').map(rowHtml).join('')}</div>` : ''}
      <div class="pf-save"><button type="button" class="btn btn-primary" id="pfSave">Save</button><span class="muted small" id="pfMsg"></span></div>
      <h3 class="pf-h">🚫 Blocked visitors</h3><div id="pfLog">${logHtml()}</div>`;
    const save = async (extra = {}) => {
      const btn = document.getElementById('pfSave'); btn.disabled = true;
      const settings = {}; body.querySelectorAll('[data-k]').forEach((i) => { settings[i.dataset.k] = i.checked; });
      try { d = await api('/api/admin/protect', { method: 'PUT', body: { settings, ...extra } }); render(); toast(extra.clearLog ? 'List cleared' : 'Saved — speed & security settings are active'); }
      catch (e) { toast(e.message, true); btn.disabled = false; }
    };
    document.getElementById('pfSave').onclick = () => save();
    const rc = document.getElementById('pfRecheck'); if (rc) rc.onclick = () => save({ recheck: true });
    const cl = document.getElementById('pfClear'); if (cl) cl.onclick = () => { if (confirm('Clear the list of blocked visitors?')) save({ clearLog: true }); };
  };
  render();
}

// ---------- Admin Panel → SSL & HTTPS ----------
async function adminSsl(body) {
  let d = await api('/api/admin/ssl');
  const wp = d.status && d.status.platform === 'wordpress';
  const ico = (k) => (k === 'ok' ? '✅' : k === 'warn' ? '⚠️' : k === 'bad' ? '❌' : 'ℹ️');
  const item = ([k, t, x]) => `<div class="pf-st ${k === 'bad' ? 'warn' : k}"><span class="pf-st-i">${ico(k)}</span><div><strong>${t}</strong>${x ? `<div class="small">${x}</div>` : ''}</div></div>`;
  const statusHtml = () => {
    const s = d.status || {}, items = [];
    items.push(s.siteHttps
      ? ['ok', 'Your site address uses https', `<code>${esc(s.homeUrl)}</code>`]
      : ['warn', 'Your site address still starts with http://', wp ? 'First turn on SSL with your web host. Then go to <b>Settings → General</b> and change <b>WordPress Address</b> and <b>Site Address</b> to <b>https://</b>.' : 'First turn on SSL with your web host. Then change the <b>Site address</b> in <b>Settings → Notifications</b> to <b>https://</b>.']);
    items.push(s.https ? ['ok', 'You are on a secure connection', 'This page was opened with https.'] : ['info', 'This page was opened with http', s.siteHttps ? 'Visitors will be moved to https once Force HTTPS is on.' : '']);
    if (s.hstsHeader && s.https) items.push(['ok', 'Browsers are told to always use https', `<code>Strict-Transport-Security: ${esc(s.hstsHeader)}</code>`]);
    return `<div class="pf-status">${items.map(item).join('')}</div>`;
  };
  const checkHtml = () => {
    const c = d.check;
    if (!c) return '<p class="muted">Not checked yet. Click <b>Check now</b> to test your certificate, the http → https redirect and insecure items on your home page.</p>';
    const items = [], ct = c.cert || {};
    const day = (iso) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    if (!ct.found) items.push(['bad', 'No SSL certificate found', esc(ct.error || '') + ' In your hosting control panel look for <b>SSL/TLS</b>, <b>AutoSSL</b> or <b>Let\'s Encrypt</b> and turn it on for your domain (it\'s free with most hosts).']);
    else {
      const covered = ct.coversHost && ct.coversBare !== false;
      items.push(ct.trusted && ct.daysLeft >= 0 ? ['ok', 'SSL certificate is valid', `Issued by <b>${esc(ct.issuer || 'unknown')}</b> · valid until <b>${esc(day(ct.validTo))}</b> (${ct.daysLeft} days left)`]
        : ct.daysLeft < 0 ? ['bad', 'SSL certificate has EXPIRED', `It ran out on ${esc(day(ct.validTo))}. Renew it in your hosting control panel (AutoSSL / Let's Encrypt).`]
          : ['bad', 'Browsers do not trust this certificate', `Issued by <b>${esc(ct.issuer || 'unknown')}</b>. It may be self-signed, for another domain, or missing its middle (intermediate) certificate. Ask your host to install a proper certificate (Let's Encrypt is free).`]);
      if (ct.found && ct.daysLeft >= 0 && ct.daysLeft < 15) items.push(['warn', `Certificate runs out in ${ct.daysLeft} days`, 'Most hosts renew automatically a few days before. If it doesn\'t renew, ask your host.']);
      if (!covered || ct.coversWww === false) items.push([covered ? 'info' : 'bad', 'Domains on the certificate', `${(ct.names || []).map((n) => `<code>${esc(n)}</code>`).join(' ')}${!ct.coversWww ? `<br>It doesn't cover <code>www.${esc(String(c.host).replace(/^www\./, ''))}</code> — visitors typing www may see a warning. Add www in your host's SSL settings.` : ''}`]);
    }
    const r = c.redirect || {};
    items.push(r.ok ? [r.permanent ? 'ok' : 'warn', r.permanent ? 'http:// is sent to https://' : 'http:// goes to https://, but not permanently', `<code>${esc(r.code)}</code> → <code>${esc(r.location)}</code>${r.permanent ? '' : '. A permanent (301) redirect is better for Google.'}`]
      : ['warn', 'http:// is NOT sent to https://', r.error ? esc(r.error) : `The http address answered with <code>${esc(r.code)}</code>. Turn on <b>Force HTTPS</b> below (or in your host's SSL settings).`]);
    const m = c.mixed || {};
    if (m.checked) items.push(!m.count ? ['ok', 'No insecure (http://) items on the home page', 'The padlock shows on every visit.']
      : [m.upgraded ? 'info' : 'warn', `${m.count} insecure (http://) item${m.count === 1 ? '' : 's'} on the home page`, `${m.upgraded ? 'Browsers upgrade these to https automatically, so the padlock still shows. Still worth fixing at the source:' : 'These can break the padlock. Turn on <b>Upgrade insecure items</b>, or change them to https:'}<ul class="ssl-mixed">${m.items.map((x) => `<li><span class="badge">${esc(x.type)}</span> <code>${esc(x.url)}</code></li>`).join('')}</ul>`]);
    else if (m.error) items.push(['warn', 'Could not open your home page over https', esc(m.error)]);
    return `<p class="muted small">Checked <b>${esc(c.host)}</b> on ${esc(new Date(c.at * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</p><div class="pf-status">${items.map(item).join('')}</div>`;
  };
  const row = (k, title, desc, dis) => `<label class="pf-row${dis ? ' off' : ''}"><span class="pf-sw"><input type="checkbox" data-k="${k}" ${d.settings[k] ? 'checked' : ''} ${dis ? 'disabled' : ''} /><i></i></span><span><strong>${title}</strong><span class="small muted">${desc}</span></span></label>`;
  const render = () => {
    const s = d.settings, st = d.status || {};
    body.innerHTML = `<p class="muted">The SSL certificate (the padlock) comes from your <b>web host</b> — most hosts give one free (Let's Encrypt / AutoSSL) in their control panel. Once it's on, these settings make sure every visitor uses the secure https address, and <b>Check now</b> tests that it all works.</p>
      <h3 class="pf-h">Status</h3>${statusHtml()}
      <h3 class="pf-h">🔍 Certificate check</h3>
      <div class="ssl-check"><input id="sslHost" placeholder="${esc(st.host || 'ticketjunkies.com')}" value="" aria-label="Domain to check" /><button type="button" class="btn btn-primary" id="sslCheck">Check now</button></div>
      <div id="sslRes">${checkHtml()}</div>
      <h3 class="pf-h">🔒 HTTPS settings</h3>
      <div class="pf-rows">
        ${row('forceHttps', 'Force HTTPS', st.siteHttps ? 'Anyone who opens an http:// address is sent to the same page on https:// (permanent 301 redirect).' : s.forceHttps ? '<b>Waiting:</b> starts working by itself once your site address starts with https:// (see Status above), so you can never lock yourself out.' : 'Can be switched on once your site address starts with https:// (see Status above), so you can never lock yourself out.', !st.siteHttps && !s.forceHttps)}
        ${row('upgradeInsecure', 'Upgrade insecure items', 'Browsers load any http:// images, videos and scripts over https, so they don\'t break the padlock.')}
        ${wp ? row('fixLinks', 'Fix old http:// links to this site', 'Links and images in pages and posts that still point to http:// on your own domain are changed to https:// as the page is sent.') : ''}
        ${wp ? row('secureCookies', 'Secure log-in cookies', 'Log-in cookies are only ever sent over https.') : ''}
        ${wp ? row('headers', 'Extra safety headers', 'Stops other sites showing your pages inside theirs (click-jacking), file-type tricks and unused browser features (microphone, USB).') : ''}
      </div>
      <div class="pf-rows" style="margin-top:10px">
        <div class="pf-row ssl-hsts"><span class="pf-st-i">🧷</span><span><strong>Remember https (HSTS)</strong><span class="small muted">Browsers remember to only use https for your site, even if someone types http://.</span>
          <select id="sslHsts"><option value="off" ${s.hsts === 'off' ? 'selected' : ''}>Off</option><option value="6m" ${s.hsts === '6m' ? 'selected' : ''}>6 months (recommended)</option><option value="1y" ${s.hsts === '1y' ? 'selected' : ''}>1 year</option></select>
          <label class="ssl-opt"><input type="checkbox" data-k="hstsSub" ${s.hstsSub ? 'checked' : ''} /><span>Include subdomains <span class="muted small">— only if every subdomain (shop., mail.…) has SSL</span></span></label>
          <label class="ssl-opt"><input type="checkbox" data-k="hstsPreload" ${s.hstsPreload ? 'checked' : ''} /><span>Ready for the browser preload list <span class="muted small">— needs 1 year + subdomains; submit at hstspreload.org. Hard to undo.</span></span></label>
        </span></div>
      </div>
      <div class="pf-save"><button type="button" class="btn btn-primary" id="sslSave">Save</button><span class="muted small" id="sslMsg"></span></div>
      <p class="muted small">Tip: after changing these, purge your cache (e.g. <b>LiteSpeed Cache → Purge All</b>) so every page picks them up.</p>`;
    document.getElementById('sslSave').onclick = async () => {
      const btn = document.getElementById('sslSave'); btn.disabled = true;
      const settings = { hsts: document.getElementById('sslHsts').value };
      body.querySelectorAll('[data-k]').forEach((i) => { if (!i.disabled) settings[i.dataset.k] = i.checked; });
      try { d = await api('/api/admin/ssl', { method: 'PUT', body: { settings } }); render(); toast('Saved — HTTPS settings are active'); }
      catch (e) { toast(e.message, true); btn.disabled = false; }
    };
    document.getElementById('sslCheck').onclick = async () => {
      const btn = document.getElementById('sslCheck'); btn.disabled = true; btn.textContent = 'Checking…';
      try { const host = document.getElementById('sslHost').value.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, ''); d = await api('/api/admin/ssl/check', { method: 'POST', body: { host } }); render(); }
      catch (e) { toast(e.message, true); btn.disabled = false; btn.textContent = 'Check now'; }
    };
  };
  render();
}

// ---------- Admin Panel → SEO ----------
async function adminCookies(body) {
  let d = await api('/api/admin/cookies');
  let s = JSON.parse(JSON.stringify(d.settings));
  let tab = 'general', prevChoose = false, dirty = false;
  const CATS = [['functional', 'Functional'], ['analytics', 'Analytics'], ['marketing', 'Marketing']];
  const LIST_CATS = [['essential', 'Essential'], ...CATS];
  const POS = [['bottom', 'Bar at the bottom'], ['top', 'Bar at the top'], ['bottom-left', 'Box, bottom left'], ['bottom-right', 'Box, bottom right'], ['center', 'Pop-up in the middle']];
  const THEMES = [['dark', 'Dark'], ['light', 'Light'], ['brand', 'TicketJunkies blue']];
  const TABS = [['general', '⚙️', 'General'], ['text', '✍️', 'Text & buttons'], ['cats', '🗂️', 'Categories'], ['scripts', '📊', 'Tracking scripts'], ['list', '📋', 'Cookie list'], ['look', '🎨', 'Look'], ['stats', '📈', 'Consent stats']];
  const get = (p) => p.split('.').reduce((o, k) => (o == null ? o : o[k]), s);
  const set = (p, v) => { const ks = p.split('.'); let o = s; ks.slice(0, -1).forEach((k) => { o[k] ||= {}; o = o[k]; }); o[ks[ks.length - 1]] = v; };
  const sw = (p, title, desc) => `<label class="pf-row"><span class="pf-sw"><input type="checkbox" data-c="${p}" ${get(p) ? 'checked' : ''} /><i></i></span><span><strong>${title}</strong>${desc ? `<span class="small muted">${desc}</span>` : ''}</span></label>`;
  const inp = (p, label, max, ph = '', extra = '') => `<div class="field"><label>${label}</label><input data-c="${p}" maxlength="${max}" value="${esc(get(p) ?? '')}" placeholder="${esc(ph)}" ${extra} /></div>`;
  const num = (p, label, lo, hi, help = '') => `<div class="field ck-num"><label>${label}</label><input type="number" data-c="${p}" data-num="1" min="${lo}" max="${hi}" value="${esc(get(p))}" inputmode="numeric" />${help ? `<div class="muted small">${help}</div>` : ''}</div>`;
  const sel = (p, label, opts) => `<div class="field"><label>${label}</label><select data-c="${p}">${opts.map(([v, l]) => `<option value="${v}" ${String(get(p)) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  const color = (p, label, optional) => `<div class="field ck-colf"><label>${label}</label><div class="ck-colrow"><input type="color" data-c="${p}" value="${esc(get(p) || (p === 'bgColor' ? '#12161f' : p === 'textColor' ? '#f3f4f6' : '#eb742a'))}" class="ck-color" ${optional && !get(p) ? 'data-unset="1"' : ''} />${optional ? `<label class="ck-auto"><input type="checkbox" data-auto="${p}" ${get(p) ? '' : 'checked'} /> Use the colour scheme</label>` : ''}</div></div>`;
  const pct = (n, t) => (t ? Math.round((n / t) * 100) : 0);
  const pane = {
    general: () => `
      <div class="seo-card"><div class="pf-rows">
        ${sw('enabled', 'Show the cookie notice', 'Switch off to hide it everywhere.')}
        ${sw('showClose', 'Show a close (×) button', 'Closing hides it for this visit only. It comes back next visit until they answer.')}
        ${sw('blockPage', 'Dim the page until they answer', 'Visitors must answer before using the site. The middle pop-up always dims the page.')}
      </div>
      <div class="row">${num('delaySeconds', 'Wait before showing (seconds)', 0, 60, '0 = show straight away.')}${num('expiryDays', 'Remember the answer for (days)', 1, 730, 'After this, visitors are asked again.')}</div></div>
      <h3 class="pf-h">🙈 Pages without the notice</h3>
      <div class="seo-card">
        <div class="field"><label>Don't show the notice on these pages <span class="muted small">— one per line</span></label>
          <textarea data-c="hidePaths" rows="4" placeholder="/checkout/&#10;#/scan">${esc(s.hidePaths || '')}</textarea></div>
        <p class="muted small">Start a line with <code>/</code> for a page address (<code>/checkout/</code> also hides every page under it) or <code>#</code> for an app screen (<code>#/scan</code> = Ticket Scanner). End with <code>*</code> to match the start of an address.</p>
      </div>
      <h3 class="pf-h">🍪 After they answer</h3>
      <div class="seo-card">
        <div class="pf-rows">${sw('showReopenBtn', 'Keep a small 🍪 Cookie settings button on the page after visitors accept or decline', '')}</div>
        <div class="row">${inp('reopenText', 'Button text', 30, 'Cookie settings')}${sel('reopenSide', 'Which corner', [['left', 'Bottom left'], ['right', 'Bottom right']])}</div>
        <p class="muted small"><b>Ask everyone again</b> clears every visitor's answer, so the notice shows again on their next visit. Use it after you change your cookie or privacy policy. Answers so far: version ${esc(s.version)}.</p>
        <button type="button" class="btn btn-ghost btn-sm" id="ckAgain">🔁 Ask everyone again</button>
      </div>`,
    text: () => `
      <div class="seo-card">
        ${inp('title', 'Heading <span class="muted small">— optional</span>', 80, 'We use cookies 🍪')}
        <div class="field"><label>Message</label><textarea data-c="message" rows="3" maxlength="600">${esc(s.message)}</textarea></div>
        <div class="row">${inp('policyText', 'Policy link text', 40, 'Privacy Policy')}${inp('policyUrl', 'Policy link address', 300, d.status.policyDefault || 'https://… or /privacy-policy/')}</div>
        <p class="muted small" style="margin-top:-6px">${d.status.policyDefault ? 'Empty = your Privacy Policy page (' + esc(d.status.policyDefault) + ').' : 'Leave the address empty to show no link.'}</p>
      </div>
      <h3 class="pf-h">🔘 Buttons</h3>
      <div class="seo-card">
        <div class="row">${inp('acceptText', 'Accept button', 30, 'Accept all')}${inp('declineText', 'Decline button', 30, 'Decline')}</div>
        <div class="row">${inp('manageText', 'Choose button', 30, 'Choose cookies')}${inp('saveText', 'Save choices button', 30, 'Save my choices')}</div>
        <div class="pf-rows">
          ${sw('showDecline', 'Show the Decline button', 'Lets visitors say no to everything except essential cookies.')}
          ${sw('showManage', 'Let visitors choose', 'Adds the Choose button with a switch for each category.')}
          ${sw('equalButtons', 'Make Decline look the same as Accept', 'Some privacy laws (like GDPR) expect saying no to be as easy as saying yes.')}
        </div>
      </div>`,
    cats: () => `
      <p class="muted">Categories are the switches visitors see under <b>${esc(s.manageText || 'Choose cookies')}</b>. Turn off a category you don't use.</p>
      <div class="seo-card ck-cat"><div class="ck-cat-h"><strong>🔒 Essential</strong><span class="badge">Always on</span></div>
        <div class="row">${inp('essential.name', 'Name', 40)}${inp('essential.desc', 'What it means for visitors', 200)}</div></div>
      ${CATS.map(([k, l]) => `<div class="seo-card ck-cat${get('categories.' + k + '.enabled') ? '' : ' off'}">
        <div class="pf-rows">${sw('categories.' + k + '.enabled', 'Use the ' + l + ' category', '')}</div>
        <div class="row">${inp('categories.' + k + '.name', 'Name', 40)}${inp('categories.' + k + '.desc', 'What it means for visitors', 200)}</div>
        <div class="pf-rows">${sw('categories.' + k + '.on', 'Switched on at first', 'Leave off where the law requires visitors to opt in (EU, UK).')}</div>
      </div>`).join('')}`,
    scripts: () => `
      <p class="muted">Add tracking here instead of in your theme. It only runs after the visitor allows its category, so declining really blocks it.</p>
      <div class="seo-card">
        <div class="row">${inp('gaId', 'Google Analytics 4 ID <span class="muted small">— needs Analytics</span>', 20, 'G-XXXXXXXXXX')}${inp('pixelId', 'Meta (Facebook) Pixel ID <span class="muted small">— needs Marketing</span>', 20, '123456789012345')}</div>
        <div class="pf-rows">${sw('consentMode', 'Google Consent Mode v2', 'Tells Google tags (Analytics, Ads, Tag Manager) what the visitor allowed. Keep on if you use any Google tags.')}</div>
      </div>
      <h3 class="pf-h">🧩 Your own code</h3>
      ${d.status.canScripts ? '' : '<p class="pf-st warn small">Your WordPress account can\'t add scripts (it needs the “unfiltered_html” permission), so these boxes are read-only.</p>'}
      ${CATS.map(([k, l]) => `<div class="seo-card"><div class="field"><label>Runs only after <b>${esc(get('categories.' + k + '.name') || l)}</b> is allowed${get('categories.' + k + '.enabled') ? '' : ' <span class="badge">Category off</span>'}</label>
        <textarea data-c="scripts.${k}" rows="4" class="ck-code" spellcheck="false" placeholder="&lt;script&gt; … &lt;/script&gt;" ${d.status.canScripts ? '' : 'readonly'}>${esc(get('scripts.' + k) || '')}</textarea></div></div>`).join('')}
      <p class="muted small">Paste the whole snippet, including &lt;script&gt; tags (for example TikTok Pixel, Hotjar or Google Ads). Remove the same code from your theme or other plugins, or it will run without asking.</p>`,
    list: () => `
      <p class="muted">These cookies show under each category when visitors open <b>See cookies</b>. List the cookies your site really uses.</p>
      <div class="table-wrap"><table class="ck-list"><thead><tr><th>Cookie name</th><th>Category</th><th>Kept for</th><th>What it does</th><th></th></tr></thead><tbody>
        ${s.cookieList.map((r, i) => `<tr>
          <td><input data-l="${i}.name" maxlength="80" value="${esc(r.name)}" placeholder="_ga" /></td>
          <td><select data-l="${i}.category">${LIST_CATS.map(([v, l]) => `<option value="${v}" ${r.category === v ? 'selected' : ''}>${esc(v === 'essential' ? s.essential.name : (s.categories[v] || {}).name || l)}</option>`).join('')}</select></td>
          <td><input data-l="${i}.duration" maxlength="40" value="${esc(r.duration)}" placeholder="2 years" /></td>
          <td><input data-l="${i}.purpose" maxlength="200" value="${esc(r.purpose)}" placeholder="Counts visits" /></td>
          <td><button type="button" class="btn btn-ghost btn-sm" data-ldel="${i}" aria-label="Remove ${esc(r.name)}">✕</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No cookies listed yet.</td></tr>'}
      </tbody></table></div>
      <div class="ck-save" style="margin-top:10px"><button type="button" class="btn btn-ghost btn-sm" id="ckAdd">+ Add cookie</button>
        ${s.gaId && !s.cookieList.some((r) => r.name === '_ga') ? '<button type="button" class="btn btn-ghost btn-sm" data-preset="ga">+ Google Analytics cookies</button>' : ''}
        ${s.pixelId && !s.cookieList.some((r) => r.name === '_fbp') ? '<button type="button" class="btn btn-ghost btn-sm" data-preset="px">+ Meta Pixel cookie</button>' : ''}</div>`,
    look: () => `
      <div class="seo-card"><div class="row">${sel('position', 'Where it shows', POS)}${sel('theme', 'Colour scheme', THEMES)}${sel('fontSize', 'Text size', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']])}</div>
        <div class="row">${color('accent', 'Accept button colour', false)}${color('bgColor', 'Background colour', true)}${color('textColor', 'Text colour', true)}</div>
        <div class="field ck-range"><label>Corner roundness <b id="ckRad">${esc(s.radius)}px</b></label><input type="range" data-c="radius" data-num="1" min="0" max="28" value="${esc(s.radius)}" /></div>
      </div>`,
    stats: () => {
      const st = d.stats || { days: [], last7: {}, last30: {} };
      const box = (t, label) => { const all = (t.accepted || 0) + (t.declined || 0) + (t.custom || 0); return `<div class="ck-stat"><div class="muted small">${label}</div><div class="num">${all.toLocaleString()}</div><div class="small">answers</div>
        <div class="ck-bar">${[['accepted', 'ok'], ['custom', 'mid'], ['declined', 'bad']].map(([k, c]) => `<i class="${c}" style="width:${pct(t[k] || 0, all)}%"></i>`).join('')}</div>
        <div class="small">✅ Accepted all ${pct(t.accepted || 0, all)}% · 🎛️ Chose ${pct(t.custom || 0, all)}% · ❌ Declined ${pct(t.declined || 0, all)}%</div>
        <div class="small muted">Allowed: ${CATS.filter(([k]) => s.categories[k].enabled).map(([k]) => `${esc(s.categories[k].name)} ${pct(t[k] || 0, all)}%`).join(' · ')}</div></div>`; };
      const max = Math.max(1, ...st.days.map((x) => x.accepted + x.declined + x.custom));
      return `<div class="pf-rows">${sw('logConsent', 'Count answers', 'Counts how many visitors accept, choose or decline each day. No names, emails or IP addresses are kept.')}</div>
        <div class="ck-stats">${box(st.last7, 'Last 7 days')}${box(st.last30, 'Last 30 days')}</div>
        <h3 class="pf-h">Last 30 days</h3>
        <div class="ck-chart" role="img" aria-label="Answers per day">${st.days.map((x) => { const t = x.accepted + x.declined + x.custom; return `<div class="ck-col" title="${esc(x.day)}: ${x.accepted} accepted, ${x.custom} chose, ${x.declined} declined"><i class="ok" style="height:${(x.accepted / max) * 100}%"></i><i class="mid" style="height:${(x.custom / max) * 100}%"></i><i class="bad" style="height:${(x.declined / max) * 100}%"></i>${t ? '' : ''}</div>`; }).join('')}</div>
        <div class="small muted ck-legend"><span><i class="ok"></i> Accepted all</span><span><i class="mid"></i> Chose</span><span><i class="bad"></i> Declined</span></div>
        <button type="button" class="btn btn-ghost btn-sm" id="ckClear" style="margin-top:12px">🗑️ Clear the counts</button>`;
    },
  };
  const loadJs = () => new Promise((res) => { if (window.TJCookie) return res(); const sc = document.createElement('script'); sc.src = (window.TJ_CONFIG && TJ_CONFIG.cookieJs) || '/cookie-notice.js'; sc.onload = res; sc.onerror = res; document.head.appendChild(sc); });
  const prev = () => { const host = document.getElementById('ckPrev'); if (window.TJCookie && host) window.TJCookie.preview({ ...s, policyUrl: s.policyUrl || d.status.policyDefault || '' }, host, prevChoose); };
  const read = (el) => {
    if (el.dataset.auto) { const p = el.dataset.auto; set(p, el.checked ? '' : body.querySelector(`[data-c="${p}"]`).value); return; }
    if (el.dataset.l) { const [i, k] = el.dataset.l.split('.'); s.cookieList[+i][k] = el.value; return; }
    const p = el.dataset.c; if (!p) return;
    const v = el.type === 'checkbox' ? el.checked : el.dataset.num ? Number(el.value) : el.value;
    set(p, v);
    if (el.type === 'color' && (p === 'bgColor' || p === 'textColor')) { const a = body.querySelector(`[data-auto="${p}"]`); if (a) a.checked = false; }
    if (p === 'radius') { const r = document.getElementById('ckRad'); if (r) r.textContent = v + 'px'; }
  };
  const draw = () => {
    body.innerHTML = `<p class="muted">Everything about the cookie notice: what it says, where it shows, which cookies and tracking scripts visitors can allow, and how many say yes.</p>
      <div class="ck-layout">
        <div class="ck-main">
          <nav class="ck-tabs" role="tablist">${TABS.map(([k, i, l]) => `<button type="button" role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-tab="${k}"><span aria-hidden="true">${i}</span> ${l}</button>`).join('')}</nav>
          <div class="ck-pane" role="tabpanel">${pane[tab]()}</div>
          <div class="ck-save ck-sticky"><button type="button" class="btn btn-primary" id="ckSave">Save cookie settings</button><button type="button" class="btn btn-ghost" id="ckReset">Restore defaults</button><span class="muted small" id="ckDirty">${dirty ? '● Not saved yet' : ''}</span></div>
        </div>
        <aside class="ck-side"><div class="ck-side-in">
          <div class="ck-side-h"><strong>👀 Preview</strong><div class="ck-seg"><button type="button" data-pv="0" class="${prevChoose ? '' : 'on'}">Notice</button><button type="button" data-pv="1" class="${prevChoose ? 'on' : ''}">Choose</button></div></div>
          <div class="ck-prev" id="ckPrev" aria-label="Preview of the cookie notice"><div class="ck-prev-page"><span></span><span></span><span></span><span></span></div></div>
          <p class="muted small">Only a preview. Buttons here do nothing.${s.enabled ? '' : ' <b>The notice is switched off.</b>'}</p>
        </div></aside>
      </div>`;
    loadJs().then(prev);
  };
  const markDirty = () => { dirty = true; const x = document.getElementById('ckDirty'); if (x) x.textContent = '● Not saved yet'; };
  body.oninput = (e) => { if (e.target.matches('[data-c],[data-l],[data-auto]')) { read(e.target); markDirty(); prev(); } };
  body.onchange = (e) => {
    if (!e.target.matches('[data-c],[data-l],[data-auto]')) return;
    read(e.target); markDirty(); prev();
    if (/^categories\.\w+\.enabled$/.test(e.target.dataset.c || '')) e.target.closest('.ck-cat').classList.toggle('off', !e.target.checked);
  };
  const put = async (extra, btn, msg) => {
    btn.disabled = true;
    try { d = await api('/api/admin/cookies', { method: 'PUT', body: { settings: s, ...extra } }); s = JSON.parse(JSON.stringify(d.settings)); window.TJ_COOKIE = { ...window.TJ_COOKIE, ...s }; dirty = false; toast(msg); draw(); }
    catch (e) { toast(e.message, true); btn.disabled = false; }
  };
  body.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tab) { tab = b.dataset.tab; if (tab === 'cats' || tab === 'list') prevChoose = true; draw(); return; }
    if (b.dataset.pv) { prevChoose = b.dataset.pv === '1'; body.querySelectorAll('[data-pv]').forEach((x) => x.classList.toggle('on', x === b)); prev(); return; }
    if (b.id === 'ckSave') return put({}, b, 'Cookie settings saved');
    if (b.id === 'ckAgain') { if (confirm('Show the cookie notice again to everyone, including people who already answered?')) put({ askAgain: true }, b, 'Everyone will be asked again'); return; }
    if (b.id === 'ckReset') { if (confirm('Put back the original cookie text, buttons, categories, cookie list and look? Your tracking IDs and scripts are cleared too.')) put({ reset: true }, b, 'Defaults restored'); return; }
    if (b.id === 'ckClear') { if (confirm('Clear all the answer counts?')) put({ clearStats: true }, b, 'Counts cleared'); return; }
    if (b.id === 'ckAdd') { s.cookieList.push({ name: '', category: 'analytics', duration: '', purpose: '' }); markDirty(); draw(); const ins = body.querySelectorAll('[data-l$=".name"]'); if (ins.length) ins[ins.length - 1].focus(); return; }
    if (b.dataset.ldel) { s.cookieList.splice(+b.dataset.ldel, 1); markDirty(); draw(); return; }
    if (b.dataset.preset === 'ga') { s.cookieList.push({ name: '_ga', category: 'analytics', duration: '2 years', purpose: 'Google Analytics: tells visits apart.' }, { name: '_ga_*', category: 'analytics', duration: '2 years', purpose: 'Google Analytics: keeps the visit going.' }); markDirty(); draw(); return; }
    if (b.dataset.preset === 'px') { s.cookieList.push({ name: '_fbp', category: 'marketing', duration: '3 months', purpose: 'Meta Pixel: measures ads on Facebook and Instagram.' }); markDirty(); draw(); return; }
  };
  draw();
}
async function adminSeo(body, params) {
  let d = await api('/api/admin/seo');
  const wp = d.status && d.status.platform === 'wordpress';
  const len = (s) => [...String(s || '')].length;
  const counter = (n, good, max) => `<span class="seo-count ${n === 0 ? '' : n > max ? 'bad' : n >= good ? 'ok' : 'mid'}">${n} / ${max}</span>`;
  const snippet = (url, title, desc) => `<div class="seo-snip"><div class="seo-snip-url">${esc(String(url || '').replace(/^https?:\/\//, '').replace(/\/$/, '').replace(/\//g, ' › '))}</div><div class="seo-snip-t">${esc(title)}</div><div class="seo-snip-d">${esc(String(desc || '').length > 158 ? [...desc].slice(0, 155).join('') + '…' : desc)}</div></div>`;
  const statusHtml = () => {
    const s = d.status || {}, items = [];
    items.push(s.blogPublic ? ['ok', 'Search engines can find your site', ''] : ['warn', 'Search engines are told to stay away', 'Switch on <b>Let Google and Bing show my site</b> below when you are ready to launch.']);
    if (!s.https) items.push(['warn', 'Your site is not on https yet', 'Google ranks secure sites higher. See <a href="#/admin/ssl">SSL &amp; HTTPS</a>.']);
    if (s.seoPlugin) items.push(['info', `${esc(s.seoPlugin)} is also installed`, `${esc(s.seoPlugin)} keeps handling your normal WordPress pages and posts. TicketJunkies handles the event pages, the events sitemap and Google event results. Home page title &amp; description: set them in ${esc(s.seoPlugin)}.`]);
    if (d.settings.sitemap && s.blogPublic) items.push(['ok', `Sitemap ready — ${s.sitemapCount} address${s.sitemapCount === 1 ? '' : 'es'}`, `<a href="${esc(s.sitemapUrl)}" target="_blank" rel="noopener">${esc(s.sitemapUrl)}</a> — add it in Google Search Console → Sitemaps.`]);
    if (wp && !s.prettyLinks) items.push(['warn', 'Event pages use #/ addresses', 'Google can\'t list those. In <b>Settings → Permalinks</b> choose <b>Post name</b> and save.']);
    const probs = d.events.filter((e) => !e.ended && e.issues.length).length;
    if (probs) items.push(['info', `${probs} upcoming event${probs === 1 ? '' : 's'} could do better in Google`, 'See the tips in <b>Event pages</b> below.']);
    return `<div class="pf-status">${items.map(([k, t, x]) => `<div class="pf-st ${k}"><span class="pf-st-i">${k === 'ok' ? '✅' : k === 'warn' ? '⚠️' : 'ℹ️'}</span><div><strong>${t}</strong>${x ? `<div class="small">${x}</div>` : ''}</div></div>`).join('')}</div>`;
  };
  const sw = (k, title, desc, on = d.settings[k]) => `<label class="pf-row"><span class="pf-sw"><input type="checkbox" data-b="${k}" ${on ? 'checked' : ''} /><i></i></span><span><strong>${title}</strong><span class="small muted">${desc}</span></span></label>`;
  const evRow = (e) => `<div class="seo-ev${e.noindex ? ' off' : ''}" data-ev="${esc(e.id)}">
      <img src="${esc(e.image)}" alt="" loading="lazy" />
      <div class="seo-ev-main">
        <div class="seo-ev-head"><strong>${esc(e.name)}</strong>${e.ended ? '<span class="badge">Ended</span>' : ''}${e.override ? '<span class="badge seo-own">Own text</span>' : ''}${e.noindex ? '<span class="badge">Hidden from Google</span>' : ''}</div>
        ${snippet(e.url, e.title, e.desc)}
        ${e.issues.length ? `<ul class="seo-tips">${e.issues.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '<div class="seo-good small">✅ Looks good</div>'}
      </div>
      <button type="button" class="btn btn-ghost btn-sm" data-edit="${esc(e.id)}">Edit</button>
    </div>`;
  const evEdit = (e) => `<div class="seo-ev seo-ev-edit" data-ev="${esc(e.id)}"><div class="seo-ev-main">
      <div class="seo-ev-head"><strong>${esc(e.name)}</strong></div>
      <div class="field"><label>Search title <span class="muted small">— empty = use the template</span> ${counter(len(e.override?.title || ''), 30, 60)}</label><input data-o="title" maxlength="120" placeholder="${esc(e.autoTitle)}" value="${esc(e.override?.title || '')}" /></div>
      <div class="field"><label>Search description <span class="muted small">— empty = use the template</span> ${counter(len(e.override?.desc || ''), 70, 160)}</label><textarea data-o="desc" rows="3" maxlength="320" placeholder="${esc(e.autoDesc)}">${esc(e.override?.desc || '')}</textarea></div>
      <label class="ssl-opt"><input type="checkbox" data-o="noindex" ${e.override?.noindex ? 'checked' : ''} /><span>Hide this event from Google (still opens with its link)</span></label>
      <div class="seo-prev">${snippet(e.url, e.override?.title || e.autoTitle, e.override?.desc || e.autoDesc)}</div>
      <div class="seo-ev-btns"><button type="button" class="btn btn-primary btn-sm" data-save-ev="${esc(e.id)}">Save event</button><button type="button" class="btn btn-ghost btn-sm" data-cancel>Cancel</button>${e.override ? `<button type="button" class="btn btn-ghost btn-sm" data-reset-ev="${esc(e.id)}">Use template again</button>` : ''}<a class="btn btn-ghost btn-sm" href="${esc(e.url)}" target="_blank" rel="noopener">View page ↗</a></div>
    </div></div>`;
  let editing = null;
  const render = () => {
    const s = d.settings, st = d.status || {};
    const homeT = s.homeTitle || st.homeTitleDefault || '';
    const homeD = s.homeDesc || st.tagline || '';
    const vars = ['{event}', '{date}', '{venue}', '{city}', '{price}', '{category}', '{organizer}', '{description}', '{site}', '{sep}'];
    const sample = d.events.find((e) => !e.ended) || d.events[0];
    body.innerHTML = `<p class="muted">Control how TicketJunkies shows up in Google, Bing and when links are shared. Events are sent to Google with their date, venue and ticket prices, so they can appear as events in search results.</p>
      <h3 class="pf-h">Status</h3>${statusHtml()}
      <div class="pf-rows" style="margin-top:10px">${sw('blogPublic', 'Let Google and Bing show my site', 'Switch off only while the site is still being built (it then asks search engines not to list it).', st.blogPublic)}</div>

      <h3 class="pf-h">🏠 Home page &amp; site name</h3>
      <div class="seo-card">
        <div class="row"><div class="field"><label>Site name</label><input data-s="siteName" maxlength="80" placeholder="${esc(st.siteNameDefault || 'TicketJunkies.com')}" value="${esc(s.siteName)}" /></div>
          <div class="field" style="max-width:220px"><label>Title separator</label><select data-s="sep">${(st.seps || ['|']).map((x) => `<option value="${esc(x)}" ${x === s.sep ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div></div>
        ${st.seoPlugin ? `<p class="muted small">Home page title and description are set in ${esc(st.seoPlugin)}.</p>` : `
        <div class="field"><label>Home page title ${counter(len(s.homeTitle), 30, 60)}</label><input data-s="homeTitle" maxlength="120" placeholder="${esc(st.homeTitleDefault || '')}" value="${esc(s.homeTitle)}" /></div>
        <div class="field"><label>Home page description ${counter(len(s.homeDesc), 70, 160)}</label><textarea data-s="homeDesc" rows="3" maxlength="320" placeholder="Find concerts, parties, comedy and food festivals in The Bahamas. Buy tickets online in seconds.">${esc(s.homeDesc)}</textarea></div>
        <div class="seo-prev" id="seoHomePrev">${snippet(st.homeUrl, homeT, homeD)}</div>`}
        <div class="field"><label>Default share image <span class="muted small">— shown when a link without its own picture is shared (best 1200 × 630)</span></label>
          <div class="seo-img"><img id="seoImgPrev" src="${esc(s.shareImage || st.defaultImage)}" alt="" /><div class="seo-img-in"><input data-s="shareImage" placeholder="${esc(st.defaultImage)}" value="${esc(s.shareImage)}" />
          <div class="seo-ev-btns"><label class="btn btn-ghost btn-sm">Upload image<input type="file" id="seoImgFile" accept="image/png,image/jpeg,image/webp" hidden /></label>${wp && window.wp && window.wp.media ? '<button type="button" class="btn btn-ghost btn-sm" id="seoImgMedia">Media Library</button>' : ''}${s.shareImage ? '<button type="button" class="btn btn-ghost btn-sm" id="seoImgClear">Use the default</button>' : ''}</div></div></div></div>
      </div>

      <h3 class="pf-h">🎟️ Event pages</h3>
      <div class="seo-card">
        <p class="muted small">Templates for every event's search title and description. Use: ${vars.map((v) => `<code class="seo-var" data-var="${v}" title="Click to add">${v}</code>`).join(' ')}</p>
        <div class="field"><label>Event title template</label><input data-s="eventTitle" maxlength="200" value="${esc(s.eventTitle)}" /></div>
        <div class="field"><label>Event description template</label><textarea data-s="eventDesc" rows="2" maxlength="400">${esc(s.eventDesc)}</textarea></div>
        ${sample ? `<p class="muted small">Example (save to refresh): ${esc(sample.name)}</p>${snippet(sample.url, sample.autoTitle, sample.autoDesc)}` : ''}
      </div>
      <div class="pf-rows" style="margin-top:10px">
        ${sw('schemaEvents', 'Google event results', 'Tell Google each event\'s date, venue, organizer and ticket prices (schema.org Event), so events can show with dates and prices in search.')}
        ${sw('pastEvents', 'Keep past events in Google', 'Past event pages stay findable (good for "last year\'s" searches). Switch off to hide events once they end.')}
        ${sw('sitemap', 'Events sitemap', `A list of every event page for Google and Bing${st.sitemapUrl ? `: <code>${esc(st.sitemapUrl)}</code>` : ''}.`)}
        ${sw('schemaSite', 'Site name &amp; logo for Google', 'Tell Google your site name and logo on the home page.')}
        ${wp ? sw('hidePrivate', 'Keep private pages out of Google', 'Cart, checkout, My Tickets, organizer and admin dashboards, log in and sign up pages are never listed.') : ''}
      </div>

      <h3 class="pf-h">✅ Search Console verification</h3>
      <div class="seo-card">
        <p class="muted small">In <a href="https://search.google.com/search-console" target="_blank" rel="noopener">Google Search Console</a> add your site, choose <b>HTML tag</b> and paste the code (or the whole tag) here. Same for <a href="https://www.bing.com/webmasters" target="_blank" rel="noopener">Bing Webmaster Tools</a>.</p>
        <div class="row"><div class="field"><label>Google code</label><input data-s="google" maxlength="300" placeholder="e.g. abc123XYZ…" value="${esc(s.google)}" /></div>
          <div class="field"><label>Bing code</label><input data-s="bing" maxlength="300" placeholder="e.g. 1A2B3C…" value="${esc(s.bing)}" /></div></div>
      </div>
      <div class="pf-save"><button type="button" class="btn btn-primary" id="seoSave">Save</button></div>

      <h3 class="pf-h">📄 Event pages in Google</h3>
      <p class="muted small">How each upcoming event (and those from the last 60 days) looks in search. Click <b>Edit</b> to write an event's own title and description.</p>
      <div class="seo-evs">${d.events.length ? d.events.map((e) => (e.id === editing ? evEdit(e) : evRow(e))).join('') : '<p class="muted">No events yet.</p>'}</div>`;
    wire();
  };
  const collect = () => {
    const settings = {};
    body.querySelectorAll('[data-s]').forEach((i) => { settings[i.dataset.s] = i.value; });
    body.querySelectorAll('[data-b]').forEach((i) => { if (i.dataset.b !== 'blogPublic') settings[i.dataset.b] = i.checked; });
    const bp = body.querySelector('[data-b="blogPublic"]');
    return { settings, blogPublic: bp ? bp.checked : undefined };
  };
  const put = async (payload, msg) => { d = await api('/api/admin/seo', { method: 'PUT', body: payload }); render(); toast(msg); };
  const wire = () => {
    const st = d.status || {};
    document.getElementById('seoSave').onclick = async () => {
      const btn = document.getElementById('seoSave'); btn.disabled = true;
      try { await put(collect(), 'Saved — SEO settings are live'); } catch (e) { toast(e.message, true); btn.disabled = false; }
    };
    // live counters + home preview
    body.querySelectorAll('[data-s="homeTitle"],[data-s="homeDesc"]').forEach((i) => i.addEventListener('input', () => {
      const t = body.querySelector('[data-s="homeTitle"]'), de = body.querySelector('[data-s="homeDesc"]');
      const c = i.closest('.field').querySelector('.seo-count'); if (c) c.outerHTML = i.dataset.s === 'homeTitle' ? counter(len(i.value), 30, 60) : counter(len(i.value), 70, 160);
      const p = document.getElementById('seoHomePrev'); if (p) p.innerHTML = snippet(st.homeUrl, t.value || st.homeTitleDefault, de.value || st.tagline || '');
    }));
    // click a {variable} to add it to the last template box used
    let lastTpl = body.querySelector('[data-s="eventTitle"]');
    body.querySelectorAll('[data-s="eventTitle"],[data-s="eventDesc"]').forEach((i) => i.addEventListener('focus', () => { lastTpl = i; }));
    body.querySelectorAll('[data-var]').forEach((c) => c.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const i = lastTpl, v = c.dataset.var, a = i.selectionStart ?? i.value.length, b = i.selectionEnd ?? i.value.length;
      i.value = i.value.slice(0, a) + v + i.value.slice(b); i.focus(); i.setSelectionRange(a + v.length, a + v.length);
    }));
    // share image
    const imgIn = body.querySelector('[data-s="shareImage"]'), imgPrev = document.getElementById('seoImgPrev');
    imgIn.addEventListener('change', () => { imgPrev.src = imgIn.value.trim() || st.defaultImage; });
    document.getElementById('seoImgFile').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return toast('Use a PNG, JPG or WEBP image', true);
      try {
        toast('Uploading…');
        const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file')); r.readAsDataURL(f); });
        const { url } = await api('/api/upload', { method: 'POST', body: { dataUrl: data } });
        imgIn.value = url; imgPrev.src = url; toast('Image added — click Save');
      } catch (err) { toast(err.message, true); }
    };
    const mb = document.getElementById('seoImgMedia');
    if (mb) mb.onclick = () => {
      const frame = window.wp.media({ title: 'Choose the default share image', button: { text: 'Use this image' }, multiple: false, library: { type: 'image' } });
      frame.on('select', () => { const j = frame.state().get('selection').first().toJSON(); if (j.url) { imgIn.value = j.url; imgPrev.src = j.url; toast('Image chosen — click Save'); } });
      frame.open();
    };
    const clr = document.getElementById('seoImgClear'); if (clr) clr.onclick = () => { imgIn.value = ''; imgPrev.src = st.defaultImage; };
    // per-event
    body.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => { editing = b.dataset.edit; const keep = collect(); render(); restore(keep); });
    body.querySelectorAll('[data-cancel]').forEach((b) => b.onclick = () => { editing = null; const keep = collect(); render(); restore(keep); });
    const evSave = async (id, reset) => {
      const box = body.querySelector(`.seo-ev-edit[data-ev="${CSS.escape(id)}"]`);
      const ev = reset ? { id, title: '', desc: '', noindex: false } : { id, title: box.querySelector('[data-o="title"]').value, desc: box.querySelector('[data-o="desc"]').value, noindex: box.querySelector('[data-o="noindex"]').checked };
      try { editing = null; await put({ event: ev }, reset ? 'Back to the template' : 'Event saved'); } catch (e) { editing = id; toast(e.message, true); }
    };
    body.querySelectorAll('[data-save-ev]').forEach((b) => b.onclick = () => evSave(b.dataset.saveEv));
    body.querySelectorAll('[data-reset-ev]').forEach((b) => b.onclick = () => evSave(b.dataset.resetEv, true));
    const ed = body.querySelector('.seo-ev-edit');
    if (ed) {
      const e = d.events.find((x) => x.id === editing);
      ed.querySelectorAll('[data-o="title"],[data-o="desc"]').forEach((i) => i.addEventListener('input', () => {
        const c = i.closest('.field').querySelector('.seo-count'); if (c) c.outerHTML = i.dataset.o === 'title' ? counter(len(i.value), 30, 60) : counter(len(i.value), 70, 160);
        ed.querySelector('.seo-prev').innerHTML = snippet(e.url, ed.querySelector('[data-o="title"]').value || e.autoTitle, ed.querySelector('[data-o="desc"]').value || e.autoDesc);
      }));
      ed.scrollIntoView({ block: 'center' });
    }
  };
  // keep unsaved site settings when switching an event into edit mode
  const restore = (keep) => {
    Object.entries(keep.settings).forEach(([k, v]) => { const i = body.querySelector(`[data-s="${k}"]`) || body.querySelector(`[data-b="${k}"]`); if (!i) return; if (i.type === 'checkbox') i.checked = v; else i.value = v; });
    const bp = body.querySelector('[data-b="blogPublic"]'); if (bp && keep.blogPublic !== undefined) bp.checked = keep.blogPublic;
  };
  void params;
  render();
}

async function adminForms(body, params) {
  const { forms } = await api('/api/admin/forms');
  const key = params.get('f');
  if (!key || !forms[key]) {
    body.innerHTML = `<p class="muted">Pick a form to change its text, fields and layout. You can rename fields, make them required or optional, hide them, put two side by side, reorder them, and add your own fields and section headings.</p>
      <div class="fm-list">${Object.values(forms).map((f) => {
        const n = f.fields.filter((x) => x.type !== 'section' && !x.hidden).length, added = f.fields.filter((x) => !x.core).length;
        return `<a class="fm-card" href="#/admin/forms?f=${esc(f.key)}"><span class="am-ico">📝</span><span class="am-txt"><strong>${esc(f.name)}</strong><span>${esc(f.where)}</span><span>${n} field${n === 1 ? '' : 's'} shown${added ? ` · ${added} added by you` : ''}</span></span></a>`;
      }).join('')}</div>`;
    return;
  }
  let st = JSON.parse(JSON.stringify(forms[key]));
  const uid = (p) => p + '_' + (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).replace(/[^a-z0-9]/g, '').slice(0, 10);
  const noPh = (t) => ['file', 'logo', 'select', 'checkbox', 'section'].includes(t);
  const itemHtml = (f, i) => {
    const tools = `<span class="fm-tools"><button type="button" class="btn btn-ghost btn-sm" data-up="${i}" ${i === 0 ? 'disabled' : ''} title="Move up">▲</button><button type="button" class="btn btn-ghost btn-sm" data-down="${i}" ${i === st.fields.length - 1 ? 'disabled' : ''} title="Move down">▼</button>${!f.core ? `<button type="button" class="btn btn-danger btn-sm" data-del="${i}">✕ Remove</button>` : ''}</span>`;
    const tag = f.type === 'section' ? '<span class="fm-badge new">Section</span>' : f.lock ? '<span class="fm-badge lock">🔒 Needed by the site</span>' : f.core ? '<span class="fm-badge">Built-in</span>' : '<span class="fm-badge new">Added by you</span>';
    if (f.type === 'section') return `<div class="fm-item fm-sec" data-i="${i}"><div class="fm-item-head"><strong>📑 ${esc(f.label || 'Section')}</strong>${tag}${tools}</div>
      <div class="row"><div class="field"><label>Heading</label><input data-p="label" maxlength="100" value="${esc(f.label)}" /></div><div class="field"><label>Text under the heading <span class="muted small">(optional)</span></label><input data-p="help" maxlength="300" value="${esc(f.help || '')}" /></div></div></div>`;
    return `<div class="fm-item${f.hidden ? ' off' : ''}" data-i="${i}"><div class="fm-item-head"><strong>${esc(f.label || 'Untitled')}</strong><span class="fm-badge">${esc(FT_LABEL[f.type] || f.type)}</span>${tag}${tools}</div>
      <div class="row"><div class="field"><label>Label</label><input data-p="label" maxlength="80" value="${esc(f.label)}" /></div>
        ${f.core ? `<div class="field"><label>Width</label><select data-p="width"><option value="full" ${f.width !== 'half' ? 'selected' : ''}>Full width</option><option value="half" ${f.width === 'half' ? 'selected' : ''}>Half width (2 per row)</option></select></div>`
          : `<div class="field"><label>Type</label><select data-p="type">${Object.keys(FT_LABEL).filter((t) => !['file', 'logo', 'section'].includes(t)).map((t) => `<option value="${t}" ${t === f.type ? 'selected' : ''}>${FT_LABEL[t]}</option>`).join('')}</select></div>`}</div>
      ${f.core ? '' : `<div class="field"><label>Width</label><select data-p="width"><option value="full" ${f.width !== 'half' ? 'selected' : ''}>Full width</option><option value="half" ${f.width === 'half' ? 'selected' : ''}>Half width (2 per row)</option></select></div>`}
      ${f.type === 'select' ? `<div class="field"><label>Choices <span class="muted small">(one per line)</span></label><textarea data-p="options" style="min-height:90px">${esc((f.options || []).join('\n'))}</textarea></div>` : ''}
      <div class="row">${noPh(f.type) ? '' : `<div class="field"><label>Placeholder <span class="muted small">(grey hint inside the box)</span></label><input data-p="placeholder" maxlength="120" value="${esc(f.placeholder || '')}" /></div>`}
        <div class="field"><label>Help text <span class="muted small">(under the box)</span></label><input data-p="help" maxlength="300" value="${esc(f.help || '')}" /></div></div>
      <div class="checks"><label class="check"><input type="checkbox" data-p="required" ${f.required ? 'checked' : ''} ${f.lock ? 'disabled' : ''} /> Required</label>
        <label class="check"><input type="checkbox" data-p="show" ${!f.hidden ? 'checked' : ''} ${f.lock ? 'disabled' : ''} /> Show on the form</label></div></div>`;
  };
  const preview = () => {
    document.getElementById('fmPrev').innerHTML = `${st.title ? `<h2 style="margin-top:0">${esc(st.title)}</h2>` : ''}${st.intro ? `<p class="muted">${esc(st.intro)}</p>` : ''}
      ${formFieldsHtml(st, { named: false })}<button type="button" class="btn ${key === 'contactOrganizer' ? 'btn-blue' : 'btn-primary'} btn-block" tabindex="-1">${esc(st.button || 'Send')}</button>`;
  };
  const renderItems = () => { document.getElementById('fmItems').innerHTML = st.fields.map(itemHtml).join(''); preview(); };
  body.innerHTML = `<a href="#/admin/forms" class="small">← All forms</a>
    <div class="section-head" style="margin-top:6px"><div><h2 style="margin:0">📝 ${esc(st.name)}</h2><div class="muted small">Shows on: ${esc(st.where)}${st.link ? ` · <a href="${esc(st.link)}" target="_blank" rel="noopener">Open the form ↗</a>` : ''}</div></div></div>
    ${errBox('fmErr')}
    <div class="fm-grid">
      <div class="fm-edit">
        <div class="fm-item"><div class="fm-item-head"><strong>Form text</strong></div>
          <div class="row"><div class="field"><label>Title</label><input id="fmTitle" maxlength="80" value="${esc(st.title)}" /></div><div class="field"><label>Button</label><input id="fmButton" maxlength="40" value="${esc(st.button)}" /></div></div>
          <div class="field"><label>Intro text <span class="muted small">(optional)</span></label><textarea id="fmIntro" maxlength="500" style="min-height:60px">${esc(st.intro || '')}</textarea></div></div>
        <h3 style="margin:18px 0 8px">Fields &amp; sections</h3>
        <p class="muted small" style="margin-top:0">Fields marked 🔒 are needed by the site, so they always show and stay required. Built-in fields can be hidden; fields and sections you add can be removed.</p>
        <div id="fmItems"></div>
        <div class="actions"><button type="button" class="btn btn-ghost" id="fmAddField">+ Add field</button><button type="button" class="btn btn-ghost" id="fmAddSec">+ Add section heading</button></div>
        <div class="actions fm-save"><button type="button" class="btn btn-primary" id="fmSave">Save changes</button><button type="button" class="btn btn-ghost" id="fmReset">Reset to default</button></div>
      </div>
      <div class="fm-prev"><div class="fm-prev-box"><div class="muted small" style="margin-bottom:8px">👀 Preview</div><div class="form-card fm-preview" id="fmPrev"></div></div></div>
    </div>`;
  renderItems();
  ['Title', 'Button', 'Intro'].forEach((n) => document.getElementById('fm' + n).addEventListener('input', (e) => { st[n.toLowerCase()] = e.target.value; preview(); }));
  const items = document.getElementById('fmItems');
  const onEdit = (e) => {
    const el = e.target; const p = el.dataset.p; const box = el.closest('[data-i]'); if (!p || !box) return;
    const f = st.fields[Number(box.dataset.i)];
    if (p === 'required') f.required = el.checked;
    else if (p === 'show') { f.hidden = !el.checked; box.classList.toggle('off', f.hidden); }
    else if (p === 'options') f.options = el.value.split('\n').map((x) => x.trim()).filter(Boolean);
    else if (p === 'type') { f.type = el.value; if (f.type === 'select' && !(f.options || []).length) f.options = ['Option 1', 'Option 2']; renderItems(); return; }
    else f[p] = el.value;
    if (p === 'label') box.querySelector('.fm-item-head strong').textContent = (f.type === 'section' ? '📑 ' : '') + (el.value || 'Untitled');
    preview();
  };
  items.addEventListener('input', onEdit);
  items.addEventListener('change', (e) => { if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') onEdit(e); });
  items.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const swap = (i, j) => { [st.fields[i], st.fields[j]] = [st.fields[j], st.fields[i]]; renderItems(); };
    if (b.dataset.up) swap(Number(b.dataset.up), Number(b.dataset.up) - 1);
    else if (b.dataset.down) swap(Number(b.dataset.down), Number(b.dataset.down) + 1);
    else if (b.dataset.del) { const f = st.fields[Number(b.dataset.del)]; if (!confirm(`Remove "${f.label || 'this section'}" from the form?`)) return; st.fields.splice(Number(b.dataset.del), 1); renderItems(); }
  });
  const add = (item) => { st.fields.push(item); renderItems(); const last = items.lastElementChild; if (last) { last.scrollIntoView({ behavior: 'smooth', block: 'center' }); const i = last.querySelector('[data-p="label"]'); if (i) i.select(); } };
  document.getElementById('fmAddField').onclick = () => add({ k: uid('c'), type: 'text', label: 'New field', width: 'full', required: false, hidden: false, placeholder: '', help: '', core: false });
  document.getElementById('fmAddSec').onclick = () => add({ k: uid('s'), type: 'section', label: 'New section', help: '', core: false });
  const saved = async (r, msg) => { META.forms = r.forms; st = JSON.parse(JSON.stringify(r.form)); ['Title', 'Button'].forEach((n) => (document.getElementById('fm' + n).value = st[n.toLowerCase()])); document.getElementById('fmIntro').value = st.intro || ''; renderItems(); document.getElementById('fmErr').classList.add('hidden'); toast(msg); };
  document.getElementById('fmSave').onclick = async () => {
    try {
      const fields = st.fields.map((f) => ({ k: f.k, type: f.type, label: f.label, placeholder: f.placeholder || '', help: f.help || '', width: f.width, required: !!f.required, hidden: !!f.hidden, options: f.options }));
      saved(await api('/api/admin/forms', { method: 'PUT', body: { key, form: { title: st.title, intro: st.intro, button: st.button, fields } } }), 'Form saved');
    } catch (err) { showErr('fmErr', err.message); }
  };
  document.getElementById('fmReset').onclick = async () => {
    if (!confirm(`Put the "${st.name}" form back to how it came? Your changes and the fields you added will be removed.`)) return;
    try { saved(await api('/api/admin/forms', { method: 'PUT', body: { key, reset: true } }), 'Form reset'); } catch (err) { showErr('fmErr', err.message); }
  };
}

// ---------- Organizers on the event page (logo, name, short description, contact) ----------
function orgCardsHtml(ev, s) {
  const list = (ev.organizerProfiles || []).filter((o) => o && o.name);
  if (!list.length) return '';
  const title = s.title === 'Organizers' && list.length === 1 ? 'Organizer' : s.title;
  return `<h2 style="margin-top:28px">${esc(title)}</h2>
        <div class="org-cards">${list.map((o, i) => `<div class="org-card">
          ${o.logoUrl ? `<img class="org-logo" src="${esc(o.logoUrl)}" alt="${esc(o.name)} logo" loading="lazy" />` : `<span class="org-logo" aria-hidden="true">${esc(o.name.trim().charAt(0).toUpperCase())}</span>`}
          <div class="org-info"><strong class="org-name">${esc(o.name)}</strong>
            ${o.description ? `<p class="org-desc">${esc(o.description)}</p>` : ''}
            ${o.email || o.phone ? `<div class="org-contact">${o.email ? `<a href="mailto:${esc(o.email)}">✉️ ${esc(o.email)}</a>` : ''}${o.phone ? `<a href="tel:${esc(o.phone)}">📞 ${esc(orgPhone(o.phone))}</a>` : ''}</div>` : ''}
            ${ev.status === 'published' ? `<a class="btn btn-blue btn-sm org-msg" href="#/contact-organizer/${esc(ev.id)}?o=${i}">✉️ Contact organizer</a>` : ''}
          </div></div>`).join('')}</div>`;
}
// Organizer card(s) with the venue card beside them, in the same style
function orgVenueHtml(ev, s, mapUrl) {
  const org = orgCardsHtml(ev, s);
  if (!ev.venue) return org;
  const vi = ev.venueInfo || null;
  const vid = ev.venueId || (vi && vi.id);
  const name = vid ? `<a href="#/venue/${esc(vid)}" title="About this venue">${esc(ev.venue)}</a>` : esc(ev.venue);
  const where = [ev.address, ev.city].filter(Boolean).join(', ');
  const venue = `<div class="ov-col"><h2 style="margin-top:28px">Venue</h2>
        <div class="org-cards"><div class="org-card venue-card">
          ${vi && vi.imageUrl ? `<img class="org-logo vc-photo" src="${esc(vi.imageUrl)}" alt="${esc(ev.venue)}" loading="lazy" />` : `<span class="org-logo vc-ico" aria-hidden="true">📍</span>`}
          <div class="org-info"><strong class="org-name">${name}</strong>
            ${vi && vi.description ? `<p class="org-desc">${esc(vi.description)}</p>` : ''}
            ${where ? `<div class="org-contact"><span>📍 ${esc(where)}</span></div>` : ''}
            ${vi && vi.phone ? `<div class="org-contact"><a href="tel:${esc(vi.phone)}">📞 ${esc(orgPhone(vi.phone))}</a></div>` : ''}
            <a class="btn btn-blue btn-sm org-msg" href="${esc(mapUrl)}" target="_blank" rel="noopener">🗺️ Get directions</a>
          </div></div></div></div>`;
  return org ? `<div class="org-venue"><div class="ov-col">${org}</div>${venue}</div>` : `<div class="org-venue">${venue}</div>`;
}
// +12425551234 → +1 242-555-1234 (other numbers as saved)
const orgPhone = (p) => String(p || '').replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '+1 $1-$2-$3');
// Logos: at most 400px, PNG/WEBP keep their transparent background.
function optimizeLogo(dataUrl, fileType) {
  return new Promise((resolve) => {
    if (/gif/i.test(fileType || '')) return resolve(dataUrl);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 400 / img.width, 400 / img.height);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const out = c.toDataURL(/png|webp/i.test(fileType || '') ? 'image/png' : 'image/jpeg', 0.88);
      resolve(out.length < dataUrl.length ? out : dataUrl);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
async function uploadLogo(file) {
  if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) throw new Error('The logo must be a PNG, JPG, WEBP or GIF image');
  if (file.size > 5 * 1024 * 1024) throw new Error('The logo must be 5MB or smaller');
  const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the logo')); r.readAsDataURL(file); });
  return (await api('/api/upload', { method: 'POST', body: { dataUrl: await optimizeLogo(dataUrl, file.type) } })).url;
}

// ---------- Payout requests ----------
const PO_LABEL = { pending: 'Pending', paid: 'Paid', declined: 'Declined' };
const PO_BADGE = { pending: 'draft', paid: 'published', declined: 'cancelled' };
async function pagePayouts(sent) {
  loading();
  const { payouts } = await api('/api/payouts');
  const cfg = formCfg('payout');
  const parts = String(me.name || '').trim().split(/\s+/);
  const first = parts.shift() || '';
  $app.innerHTML = `<div class="section-head"><div><a href="#/dashboard" class="small">← My Events</a><h1>💸 ${esc(cfg.title)}</h1>${cfg.intro ? `<div class="muted">${esc(cfg.intro)}</div>` : ''}</div></div>
  <div class="settings-page po-page">
    <div class="form-card">
    <h3>💸 New payout request</h3>
    <p class="muted small">Ask for a payout of your ticket sales. Your government ID is private: only TicketJunkies admins can see it.</p>
    ${sent ? '<div class="notice">✅ Thanks! Your payout request was sent. We\'ll review it and get back to you.</div>' : ''}
    ${errBox('poErr')}
    <form id="poForm">
      ${formFieldsHtml(cfg, { values: { firstName: first, lastName: parts.join(' '), email: me.email || '' } })}
      <button class="btn btn-primary" id="poBtn">${esc(cfg.button)}</button>
    </form>
    </div>
    <div class="form-card">
    <h3>📄 Your payout requests</h3>
    ${payouts.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Amount</th><th>Status</th></tr></thead><tbody>
      ${payouts.map((p) => `<tr><td class="small">${esc(fmtShort(p.createdAt))}</td><td><strong>${money(p.amount)}</strong>${p.description ? `<div class="muted small">${esc(p.description)}</div>` : ''}</td><td><span class="badge ${PO_BADGE[p.status] || 'draft'}">${esc(PO_LABEL[p.status] || p.status)}</span></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">No payout requests yet. Send one above and we\'ll review it.</p>'}
    </div>
  </div>`;
  document.getElementById('poForm').onsubmit = async (e) => {
    e.preventDefault();
    const { body, extra, missing } = readFormFields(e.target, cfg);
    if (missing.length) return showErr('poErr', 'Please fill in: ' + missing.join(', '));
    const fc = cfg.fields.find((x) => x.k === 'idFile');
    const fi = e.target.querySelector('[data-f="idFile"]');
    const f = fi && fi.files[0];
    if (fi && fc.required && !f) return showErr('poErr', `Upload your ${fc.label.toLowerCase()}`);
    if (f && f.size > 5 * 1024 * 1024) return showErr('poErr', 'The file must be 5MB or smaller');
    if (f && !/\.(pdf|jpe?g|png|webp|heic|heif)$/i.test(f.name)) return showErr('poErr', 'Upload the file as a PDF, JPG, PNG, WEBP or HEIC');
    const btn = document.getElementById('poBtn'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const dataUrl = f ? await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file')); r.readAsDataURL(f); }) : '';
      await api('/api/payouts', { method: 'POST', body: { ...body, extra, idFile: f ? { name: f.name, dataUrl } : null } });
      await pagePayouts(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) { showErr('poErr', err.message); btn.disabled = false; btn.textContent = cfg.button; }
  };
}
async function adminPayouts(body, params, reload) {
  const status = params.get('status') || '';
  const { payouts } = await api('/api/admin/payouts' + (status ? '?status=' + encodeURIComponent(status) : ''));
  body.innerHTML = `
    <form class="toolbar" id="poFilter"><select name="status">${[['', 'All requests'], ['pending', 'Pending'], ['paid', 'Paid'], ['declined', 'Declined']].map(([v, l]) => `<option value="${v}" ${v === status ? 'selected' : ''}>${l}</option>`).join('')}</select><button class="btn btn-blue">Show</button></form>
    <p class="muted small">Payout requests organizers send from their dashboard. Government ID files are private: only admins can open them.</p>
    ${payouts.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Organizer</th><th>Amount</th><th>Description</th><th>Government ID</th><th>Status</th></tr></thead><tbody>
      ${payouts.map((p) => `<tr>
        <td class="small">${esc(fmtShort(p.createdAt))}</td>
        <td><strong>${esc(p.firstName + ' ' + p.lastName)}</strong><div class="muted small">${esc(p.email)}</div>${p.organization ? `<div class="muted small">${p.userId ? `<a href="#/admin/user/${esc(p.userId)}">${esc(p.organization)}</a>` : esc(p.organization)}</div>` : ''}</td>
        <td><strong>${money(p.amount)}</strong></td>
        <td class="small" style="max-width:280px">${p.description ? esc(p.description) : (p.extra || []).length ? '' : '<span class="muted">—</span>'}${extrasHtml(p.extra)}</td>
        <td class="small">${p.idFileName ? `<a href="${TJ.rest}admin/payouts/${esc(p.id)}/file?_wpnonce=${TJ.nonce}" target="_blank" rel="noopener">📄 View ID</a><div class="muted">${esc(p.idFileName)}</div>` : '<span class="muted">—</span>'}</td>
        <td><select data-po="${esc(p.id)}" aria-label="Status">${Object.entries(PO_LABEL).map(([v, l]) => `<option value="${v}" ${v === p.status ? 'selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('')}
    </tbody></table></div>`
    : '<div class="empty"><div class="big">💸</div><h3>No payout requests yet</h3><p class="muted">Organizers send them from their dashboard.</p></div>'}`;
  document.getElementById('poFilter').onsubmit = (e) => { e.preventDefault(); go('#/admin/payouts?' + new URLSearchParams(new FormData(e.target))); };
  body.querySelectorAll('[data-po]').forEach((s) => (s.onchange = async () => {
    try { await api(`/api/admin/payouts/${encodeURIComponent(s.dataset.po)}/status`, { method: 'POST', body: { status: s.value } }); toast('Status saved: ' + PO_LABEL[s.value]); }
    catch (err) { toast(err.message, true); reload(); }
  }));
}

// ---------- Contact organizer (form page opened from the organizer cards on an event page) ----------
async function pageContactOrganizer(eventId, params) {
  loading();
  const { event: ev } = await api('/api/events/' + encodeURIComponent(eventId));
  const cfg = formCfg('contactOrganizer');
  const list = (ev.organizerProfiles || []).filter((o) => o && o.name);
  const idx = Math.max(0, Math.min(list.length - 1, Number(params.get('o')) || 0));
  const o = list[idx];
  const back = ev.url || '#/event/' + ev.id;
  if (!o) { $app.innerHTML = `<div class="empty"><div class="big">✉️</div><h2>Organizer not found</h2><a class="btn btn-primary" href="${esc(back)}">Back to the event</a></div>`; return; }
  $app.innerHTML = `<div class="form-page"><div class="form-card">
    <a href="${esc(back)}" class="small">← ${esc(ev.title)}</a>
    <h1 class="display" style="font-size:2rem">${esc(cfg.title)}</h1>
    <div class="org-card org-to">
      ${o.logoUrl ? `<img class="org-logo" src="${esc(o.logoUrl)}" alt="${esc(o.name)} logo" />` : `<span class="org-logo" aria-hidden="true">${esc(o.name.trim().charAt(0).toUpperCase())}</span>`}
      <div class="org-info"><strong class="org-name">${esc(o.name)}</strong><span class="muted small">About: ${esc(ev.title)} · ${esc(fmtShort(ev.startsAt))}</span></div>
    </div>
    ${cfg.intro ? `<p class="muted">${esc(cfg.intro)}</p>` : ''}
    ${errBox('coErr')}
    <div id="coDone"></div>
    <form id="coForm">
      ${formFieldsHtml(cfg, { values: { name: me ? me.name : '', email: me ? me.email : '', phone: me && me.phone ? me.phone : '' } })}
      <div class="hp-field" aria-hidden="true"><label>Website</label><input name="website" tabindex="-1" autocomplete="off" /></div>
      <button class="btn btn-blue btn-block" id="coBtn">${esc(cfg.button)}</button>
    </form>
  </div></div>`;
  document.getElementById('coForm').onsubmit = async (e) => {
    e.preventDefault();
    const { body, extra, missing } = readFormFields(e.target, cfg);
    if (missing.length) return showErr('coErr', 'Please fill in: ' + missing.join(', '));
    const btn = document.getElementById('coBtn'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      await api('/api/events/' + encodeURIComponent(ev.id) + '/contact-organizer', { method: 'POST', body: { ...body, extra, website: e.target.website.value, o: idx } });
      const email = body.email;
      e.target.remove(); document.getElementById('coErr').classList.add('hidden');
      document.getElementById('coDone').innerHTML = `<div class="notice">✅ Your message was sent to <strong>${esc(o.name)}</strong>. They'll reply to <strong>${esc(email)}</strong>.</div>
        <a class="btn btn-ghost" href="${esc(back)}">← Back to the event</a>`;
    } catch (err) { showErr('coErr', err.message); btn.disabled = false; btn.textContent = cfg.button; }
  };
}

async function pageCampaigns(params) {
  loading();
  $app.innerHTML = `<div class="section-head"><div><a href="#/dashboard" class="small">← My Events</a><h1>📣 Email your guests</h1><div class="muted">Tell your guests about changes to an event, remind them it's coming up, or invite past guests to your next event. Send now or schedule it.</div></div></div><div id="campBody">${loadingHtml()}</div>`;
  const el = document.getElementById('campBody');
  try { await renderCampaigns(el, params); }
  catch (err) { el.innerHTML = `<div class="empty"><div class="big">📭</div><h2>Email isn't available</h2><p class="muted">${esc(err.message)}</p><a class="btn btn-primary" href="#/dashboard">Back to My Events</a></div>`; }
}
async function renderCampaigns(el, params) {
  const data = await api('/api/campaigns');
  const admin = data.isAdmin, evs = data.events, S = data.settings;
  const pre = params && params.get ? params.get('event') || '' : '';
  const evLabel = (e) => `${esc(e.title)} · ${esc(fmtShort(e.startsAt))}`;
  const linkable = evs.filter((e) => e.status !== 'draft');
  const linkOpts = `<option value="">Don't show an event</option>` + linkable.map((e) => `<option value="${esc(e.id)}" ${e.id === pre ? 'selected' : ''}>${evLabel(e)}${e.upcoming ? '' : ' (past)'}</option>`).join('');
  const pickList = (list, title) => list.length ? `<div class="camp-evgroup"><div class="camp-evhead">${title}</div>${list.map((e) => `<label class="camp-ev"><input type="checkbox" name="evPick" value="${esc(e.id)}" ${e.id === pre ? 'checked' : ''} /><span><strong>${esc(e.title)}</strong><small>${esc(fmtShort(e.startsAt))} · ${e.guests} guest${e.guests === 1 ? '' : 's'}</small></span></label>`).join('')}</div>` : '';
  const audiences = admin
    ? [['events', '🎟️ Guests of events I pick'], ['attendees', '👥 All attendees'], ['organizers', '📣 All organizers'], ['everyone', '🌍 Everyone (organizers + attendees)'], ['similar', '✨ People who might like an event']]
    : [['events', '🎟️ Guests of events I pick (current or past)'], ['myGuests', '👥 Everyone who came to any of my events'], ['similar', '✨ People who might like an event (guests of similar events)']];
  const firstAud = pre || !admin ? 'events' : 'attendees';
  const matchOpts = (v) => [['either', 'Same category or same organizer'], ['category', 'Same category (same kind of event)'], ['organizer', 'Same organizer']].map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('');
  const badge = (c) => c.status === 'scheduled' ? '<span class="badge draft">Scheduled</span>' : c.status === 'sending' ? `<span class="badge soon">Sending ${c.sentCount}/${c.total}</span>` : c.status === 'sent' ? `<span class="badge published">Sent to ${c.sentCount}</span>` : c.status === 'failed' ? '<span class="badge cancelled">Failed</span>' : '<span class="badge">Cancelled</span>';
  const rows = data.campaigns.map((c) => `<tr>
      <td>${badge(c)}${c.auto ? '<div class="muted small">🤖 Automatic</div>' : ''}</td>
      <td class="small">${esc(fmtShort(c.status === 'sent' ? c.sentAt : c.sendAt))}</td>
      <td><strong>${esc(c.subject)}</strong><div class="muted small">${esc(c.message.slice(0, 90))}${c.message.length > 90 ? '…' : ''}</div>${c.detail ? `<div class="muted small">${esc(c.detail)}</div>` : ''}</td>
      <td class="small">${esc(c.audienceLabel)}${c.eventTitle ? `<div class="muted">Shows: ${esc(c.eventTitle)}</div>` : ''}</td>
      ${admin ? `<td class="small">${esc(c.from)}</td>` : ''}
      <td>${c.status === 'scheduled' || c.status === 'sending' ? `<button class="btn btn-ghost btn-sm" data-camp-cancel="${esc(c.id)}">${c.status === 'sending' ? 'Stop' : 'Cancel'}</button>` : ''}</td></tr>`).join('');
  const offNote = data.emailOn ? '' : `<div class="notice camp-off">⚠️ <strong>Email sending isn't connected yet</strong>, so emails are saved for preview only and nobody receives them. ${admin ? 'Connect it in <a href="#/admin/settings">Settings → Email &amp; text notifications</a> (turn on <strong>Send real emails</strong>). You can read every saved email in <a href="#/admin/messages">Emails &amp; Texts</a>.' : 'Ask the TicketJunkies administrator to connect email sending.'}</div>`;
  el.innerHTML = `<div class="settings-page camp-page">
    ${offNote}
    <div class="form-card">
      <h3>✉️ New email</h3>
      <p class="muted small">Each person is greeted by their first name. People who unsubscribed are always left out, and every email has an unsubscribe link.</p>
      ${errBox('campErr')}
      <form id="campForm">
        <div class="row">
          <div class="field"><label>Who should get it?</label><select name="audience">${audiences.map(([k, l]) => `<option value="${k}" ${k === firstAud ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="field camp-match hidden"><label>Find people from events with</label><select name="match">${matchOpts(S ? S.autoMatch : 'either')}</select></div>
          <div class="field"><label><span class="camp-ev-label">Show an event in the email</span> <span class="muted camp-ev-opt">(optional)</span></label><select name="eventId">${linkOpts}</select></div>
        </div>
        <div class="camp-events hidden">
          <div class="camp-evtools"><strong>Pick the events</strong><span><button type="button" class="btn btn-ghost btn-sm" data-pick="upcoming">Current events</button><button type="button" class="btn btn-ghost btn-sm" data-pick="all">All</button><button type="button" class="btn btn-ghost btn-sm" data-pick="none">None</button></span></div>
          ${evs.length ? pickList(evs.filter((e) => e.upcoming), '📅 Current & upcoming') + pickList(evs.filter((e) => !e.upcoming), '🕘 Past events') : '<p class="muted">No events yet.</p>'}
        </div>
        <p class="camp-count" id="campCount"></p>
        <div class="field"><label>Subject</label><input name="subject" maxlength="150" placeholder="e.g. Update: doors now open at 9 PM" /></div>
        <div class="field"><label>Message</label><textarea name="message" rows="7" maxlength="5000" placeholder="Write your update or invitation here. Pick an event above and tap ✨ Write it for me for a ready-made invitation."></textarea></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap"><button type="button" class="btn btn-ghost btn-sm" id="campWrite">✨ Write it for me</button></div>
        <div class="camp-when">
          <label class="check"><input type="radio" name="when" value="now" checked /> Send now</label>
          <label class="check"><input type="radio" name="when" value="later" /> Schedule for</label>
          <input type="datetime-local" name="sendAt" min="${campLocal(new Date(Date.now() + 5 * 60000))}" disabled />
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap"><button type="button" class="btn btn-ghost" id="campTest">Send me a test</button><button class="btn btn-primary" id="campGo">Send now</button></div>
      </form>
    </div>
    ${admin ? `<div class="form-card">
      <h3>🤖 Automatic suggestions</h3>
      <p class="muted small">When a new event goes live, TicketJunkies writes an email about it and sends it to guests of similar past events who don't have tickets yet. It shows below as Scheduled, so you can cancel it before it goes out. Only events that go live after you turn this on are included.</p>
      ${errBox('autoErr')}
      <form id="campAuto">
        <label class="check"><input type="checkbox" name="autoSuggest" ${S.autoSuggest ? 'checked' : ''} /> Turn on automatic suggestions</label>
        <div class="row">
          <div class="field"><label>Match people by</label><select name="autoMatch">${matchOpts(S.autoMatch)}</select></div>
          <div class="field"><label>Send it</label><select name="autoDelayHours">${[[0, 'Right away'], [1, '1 hour after the event goes live'], [6, '6 hours after'], [24, '1 day after'], [48, '2 days after']].map(([k, l]) => `<option value="${k}" ${Number(S.autoDelayHours) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn btn-primary">Save automatic suggestions</button></div>
      </form>
      <p class="muted small">Whose email addresses are collected is set in <a href="#/admin/settings">Settings → 📇 Email contacts</a>.</p>
    </div>` : ''}
    <div class="form-card">
      <h3>📬 Scheduled & sent</h3>
      ${rows ? `<div class="table-wrap"><table><thead><tr><th>Status</th><th>When</th><th>Email</th><th>To</th>${admin ? '<th>From</th>' : ''}<th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">No emails yet. Your sent and scheduled emails will show up here.</p>'}
      ${admin ? '<p class="muted small">The emails themselves are in <a href="#/admin/messages">Emails & Texts</a>.</p>' : `<p class="muted small">You can send up to ${data.dailyLimit} emails a day.</p>`}
    </div>
  </div>`;
  const f = document.getElementById('campForm');
  const later = () => f.querySelector('input[name="when"]:checked').value === 'later';
  const picked = () => [...f.querySelectorAll('input[name="evPick"]:checked')].map((i) => i.value);
  const aud = () => (f.audience.value === 'events' ? (picked().length ? 'events:' + picked().join(',') : '') : f.audience.value);
  const body = () => ({ audience: aud(), eventId: f.eventId.value, match: f.audience.value === 'similar' ? f.match.value : '', subject: f.subject.value, message: f.message.value, sendAt: later() && f.sendAt.value ? new Date(f.sendAt.value).toISOString() : null });
  const countEl = document.getElementById('campCount');
  let seq = 0;
  const refresh = async () => {
    const sim = f.audience.value === 'similar';
    f.querySelector('.camp-events').classList.toggle('hidden', f.audience.value !== 'events');
    f.querySelector('.camp-match').classList.toggle('hidden', !sim);
    f.querySelector('.camp-ev-label').textContent = sim ? 'Event to promote' : 'Show an event in the email';
    f.querySelector('.camp-ev-opt').classList.toggle('hidden', sim);
    f.sendAt.disabled = !later();
    document.getElementById('campGo').textContent = later() ? 'Schedule email' : 'Send now';
    const a = aud();
    if (!a) { countEl.textContent = 'Tick one or more events to see how many guests will get it.'; return; }
    if (sim && !f.eventId.value) { countEl.textContent = 'Pick the event to promote, and we\'ll find guests of similar events who don\'t have tickets yet.'; return; }
    const my = ++seq;
    try {
      const r = await api(`/api/campaigns/count?audience=${encodeURIComponent(a)}&eventId=${encodeURIComponent(f.eventId.value)}&match=${encodeURIComponent(body().match)}`);
      if (my === seq) countEl.innerHTML = `📬 <strong>${r.count}</strong> ${r.count === 1 ? 'person' : 'people'} will get this email`;
    } catch (err) { if (my === seq) countEl.textContent = err.message; }
  };
  f.onchange = (e) => { if (e.target.name !== 'subject' && e.target.name !== 'message') refresh(); };
  f.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => {
    const upcoming = new Set(evs.filter((e) => e.upcoming).map((e) => e.id));
    f.querySelectorAll('input[name="evPick"]').forEach((i) => { i.checked = b.dataset.pick === 'all' || (b.dataset.pick === 'upcoming' && upcoming.has(i.value)); });
    refresh();
  }));
  refresh();
  document.getElementById('campWrite').onclick = async () => {
    if (!f.eventId.value) return showErr('campErr', 'Pick the event first (under "Show an event in the email"), then tap ✨ Write it for me.');
    if ((f.subject.value || f.message.value) && !confirm('Replace your subject and message with a suggested one?')) return;
    try { const d = await api('/api/campaigns/draft', { method: 'POST', body: { eventId: f.eventId.value } }); f.subject.value = d.subject; f.message.value = d.message; }
    catch (err) { showErr('campErr', err.message); }
  };
  document.getElementById('campTest').onclick = async () => {
    try { const r = await api('/api/campaigns', { method: 'POST', body: { ...body(), test: true } }); toast(`Test sent to ${r.sentTo}`); }
    catch (err) { showErr('campErr', err.message); }
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = body();
    if (later() && !b.sendAt) return showErr('campErr', 'Pick the date and time to send it.');
    const btn = document.getElementById('campGo');
    btn.disabled = true;
    try {
      const r = await api('/api/campaigns', { method: 'POST', body: b });
      const st = r.campaign.status;
      toast(st === 'scheduled' ? `Scheduled for ${fmtShort(r.campaign.sendAt)}` : st === 'sending' ? `Sending to ${r.count} people in the background` : `Email sent to ${r.count} ${r.count === 1 ? 'person' : 'people'}`);
      await renderCampaigns(el, params);
    } catch (err) { showErr('campErr', err.message); btn.disabled = false; }
  };
  el.querySelectorAll('[data-camp-cancel]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Stop this email? People who haven\'t been sent it yet won\'t get it.')) return;
    try { await api(`/api/campaigns/${b.dataset.campCancel}/cancel`, { method: 'POST' }); toast('Email cancelled'); await renderCampaigns(el, params); }
    catch (err) { toast(err.message); }
  }));
  const fa = document.getElementById('campAuto');
  if (fa) fa.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/campaign-settings', { method: 'PUT', body: { autoSuggest: fa.autoSuggest.checked, autoMatch: fa.autoMatch.value, autoDelayHours: Number(fa.autoDelayHours.value) } });
      toast(fa.autoSuggest.checked ? 'Automatic suggestions are on' : 'Automatic suggestions are off');
    } catch (err) { showErr('autoErr', err.message); }
  };
  // keep "Sending x/y" up to date while a big list is going out
  if (data.campaigns.some((c) => c.status === 'sending')) setTimeout(() => { if (el.isConnected && !f.subject.value && !f.message.value) renderCampaigns(el, params).catch(() => {}); }, 6000);
}

// ---------- Settings → Email contacts (the contacts database used by email campaigns) ----------
// ---------- Admin → Settings → Event categories ----------
// ---------- category icon library (Admin → Settings → Event categories) ----------
// Groups of [emoji, search words]. The first good match wins when an icon is picked from a category name,
// so the best icon for a word is listed before the others that share it.
const CAT_ICON_GROUPS = [
  ['⭐ Popular for events', `
🎤|concert concerts live singer singing karaoke vocal vocals open mic gig gigs performance
🎸|rock band bands guitar indie live music gig
🎵|music musical song songs tunes
🎶|music songs playlist sing along
🎧|dj djs headphones electronic edm house techno mix mixtape rave
🪩|nightlife club clubs clubbing disco night party
🎉|party parties celebration celebrate fete bash
🎊|festival festivals carnival celebration confetti
🎪|fair fairs circus funfair festival tent
🎭|theatre theater drama play plays musical musicals acting stage performing arts
🎬|film films movie movies cinema screening premiere
🎨|art arts painting paint exhibition creative artist
😂|comedy comedian funny standup stand up laugh laughs humor humour jokes
🏆|sports sport award awards championship championships trophy tournament competition winner
🍹|food drink drinks cocktail cocktails bar bars happy hour mixology
💼|business corporate professional career careers office work
🎙️|conference conferences podcast talk talks keynote panel panels speaker speakers summit forum interview
🧑‍🏫|seminar seminars workshop workshops class classes training lecture lectures teaching tutorial
🎓|education graduation school university college course courses academy learning student students
🤝|networking network meetup meetups partnership mixer meet greet
🥁|community drums drum junkanoo parade rushout
⛪|church worship faith gospel religious service
🎟️|ticket tickets event events general other admission entry
⭐|vip star stars special featured exclusive
👑|royal pageant pageants queen king crown vip gala
`],
  ['🎶 Music & nightlife', `
🎹|piano keyboard recital pianist
🎷|jazz saxophone sax blues lounge
🎺|trumpet brass band horns
🎻|violin classical strings orchestra quartet
🪕|banjo country folk bluegrass
🪘|drums african drumming percussion
🎼|orchestra symphony classical opera choir composer
🪗|accordion folk polka
📻|radio station broadcast oldies
💿|album launch release cd record
📀|dvd album record
🔊|sound system soundsystem speaker loud bass
🎚️|producer studio mixing audio
🎛️|studio production beatmaking producer
🕺|dance dancing disco groove dancer
💃|dancing dance salsa latin bachata zumba ballroom tango
🩰|ballet dance recital
🪇|maracas latin reggaeton soca calypso caribbean
🎆|fireworks new year night celebration
🎇|sparkler sparklers night celebration
🌃|night city nights nightlife late night
🌙|night evening moonlight midnight
🍸|martini lounge cocktail party
🥂|toast champagne gala celebration launch party brunch
🍾|champagne bottle service celebration vip
🎰|casino slots gambling vegas
🃏|cards poker casino game night
🔥|hot lit fire bonfire trending
💥|boom explosive hype
✨|sparkle glam glamour special magic
💫|stars dazzle glam
🕶️|cool day party shades
`],
  ['🎭 Arts & culture', `
🖼️|gallery exhibition exhibitions art show museum painting
🖌️|painting paint and sip sip and paint class art
🖍️|drawing kids art crayons
✏️|sketch drawing design
🗿|sculpture statue heritage
🏛️|museum museums history culture heritage government civic
📸|photography photo photos photographer photoshoot
📷|camera photography photo walk
🎥|video filmmaking production
📽️|film festival movie projector cinema
🎞️|film reel cinema short films
📚|book books book club reading literature library author authors
📖|book reading story storytelling poetry reading
✍️|writing writers poetry poem poems spoken word
🪶|poetry poet writing quill
🎲|board games game night tabletop
🧩|puzzle puzzles escape room
🪅|pinata fiesta mexican party
🎎|japanese culture dolls
🏮|lantern lanterns chinese new year asian
🪔|diwali lamp festival of lights
🧵|sewing craft crafts textile quilting
🧶|knitting crochet yarn craft
🪡|sewing tailoring fashion design
🏺|pottery ceramics clay
🪵|woodwork woodworking carpentry
🎙|open mic podcast talk show
🤹|juggling circus street performance variety show
🎠|carousel fair kids
🎡|ferris wheel amusement funfair fair
🎢|rollercoaster theme park amusement
🪄|magic magician illusion
🧙|fantasy cosplay wizard
🦸|cosplay comic con comics superhero
`],
  ['🏟️ Sports & fitness', `
⚽|football soccer futbol
🏀|basketball hoops
🏈|american football nfl tailgate
⚾|baseball softball
🥎|softball
🎾|tennis
🏐|volleyball beach volleyball
🏉|rugby
🏏|cricket
🏑|hockey field hockey
🏒|ice hockey hockey
🏓|ping pong table tennis
🏸|badminton
⛳|golf golfing golf tournament
🥊|boxing fight fights mma kickboxing
🥋|martial arts karate judo taekwondo self defense
🤼|wrestling
🤺|fencing
🏃|running run runs marathon race races 5k 10k fun run jog
🚴|cycling bike ride bicycle spin
🏊|swimming swim swim meet
🤽|water polo
🚣|rowing kayak canoe
🏄|surfing surf
🤿|diving scuba snorkeling snorkel
⛵|sailing sail regatta yacht boat
🚤|boat party speedboat powerboat
🛶|kayaking canoe paddle
🎣|fishing fish tournament angling
🏇|horse racing derby equestrian
🏋️|gym fitness workout bootcamp weightlifting lifting crossfit
💪|strength fitness training muscle
🧘|yoga meditation mindfulness wellness retreat pilates
🤸|gymnastics cheer cheerleading acrobatics
⛸️|skating ice skating
🛹|skateboarding skate park
🛼|roller skating roller derby
🎳|bowling
🎯|darts target archery
🏹|archery
⛷️|skiing ski
🏂|snowboarding snowboard
🧗|climbing rock climbing bouldering
🥾|hiking hike trek trail nature walk
🏁|racing motorsport finish line race day
🏎️|car racing motorsport formula
🏍️|motorcycle motorbike bike rally
🚗|car show cars auto autos
🛞|tyres car meet
🥇|medal winner champions awards
🏅|medal awards ceremony honours
`],
  ['🍽️ Food & drink', `
🍽️|dining dinner dinners restaurant restaurants supper gala dinner
🍷|wine wine tasting winery vineyard
🍺|beer brewery brew pub craft beer oktoberfest
🍻|cheers drinks pub crawl
🥃|whiskey whisky rum tasting spirits
🍶|sake
🧉|tea mate
☕|coffee cafe cafes espresso latte
🍵|tea tea party high tea
🧋|bubble tea boba
🥤|smoothie juice soda
🍳|breakfast brunch cooking
🧑‍🍳|cooking cooking class chef culinary
🍔|burger burgers street food food truck
🍟|fries fast food
🌭|hot dog bbq
🍕|pizza
🌮|taco tacos mexican
🌯|burrito
🥙|wrap kebab
🍣|sushi japanese
🍜|ramen noodles asian
🍛|curry indian
🥘|paella stew
🍝|pasta italian
🥗|salad healthy vegan vegetarian
🥩|steak meat steakhouse
🍗|chicken wings
🍖|bbq barbecue grill cookout
🦞|lobster seafood
🦐|shrimp seafood
🐚|conch conch fritters seafood
🦀|crab crab boil seafood
🐟|fish fry fish
🥥|coconut tropical
🍍|pineapple tropical
🥭|mango fruit
🍉|watermelon summer fruit
🍓|strawberry fruit
🍰|cake dessert desserts bakery
🧁|cupcake cupcakes bake sale baking
🍩|donut donuts doughnut
🍪|cookies cookie bake sale
🍫|chocolate tasting
🍦|ice cream dessert
🥞|pancakes breakfast brunch
🥐|bakery pastry croissant
🍞|bread bakery
🧀|cheese tasting
🫕|fondue
🥂|brunch mimosa toast
`],
  ['💼 Business & learning', `
📈|finance investing investment stocks money growth sales marketing
💰|money finance fundraising wealth
💵|cash money
🏦|bank banking finance
📊|data analytics report reports
📣|marketing promotion announcement launch
📢|announcement public notice rally
🗣️|public speaking talk speech debate
🎤|speech speaker
🧠|trivia quiz brain mental health psychology
💡|ideas innovation idea pitch
🚀|startup startups launch innovation entrepreneur entrepreneurs
💻|tech technology coding code developer webinar online virtual
🖥️|computer it webinar
📱|app mobile phone
🤖|ai robotics robot artificial intelligence
🔬|science lab research
🧪|chemistry science experiment stem
🔭|astronomy stars stargazing
🧮|math maths accounting
📝|exam test writing notes
🗂️|admin organization
🏗️|construction building
🏠|real estate open house home homes housing
🏢|office corporate company
⚖️|law legal justice lawyer
🩺|health medical doctor clinic healthcare
💊|pharmacy medicine
🦷|dental dentist
🧬|biology science dna
📜|certificate diploma history
🧑‍💼|career careers job fair jobs recruitment hiring
👩‍💻|coding women in tech developer
🗳️|election vote voting politics campaign
🌐|global international online web
📰|news media press journalism
✒️|signing ceremony
`],
  ['🙏 Faith & community', `
🙏|prayer pray faith praise spiritual worship
✝️|christian christ jesus cross
⛪|church service sunday
🕊️|peace dove memorial
📿|rosary prayer
🕌|mosque islam muslim eid ramadan
🕍|synagogue jewish
☪️|islam muslim
✡️|jewish judaism
🕉️|hindu om
☸️|buddhist buddhism
🪷|lotus meditation
💒|wedding chapel
🛐|worship place of worship
👥|community group groups people meetup
👪|family families
👨‍👩‍👧|family families parents kids
🧑‍🤝‍🧑|friends friendship social
🫶|love support community
🤲|giving charity
💝|charity giving donation donations fundraiser gala
🎗️|charity cause awareness cancer fundraiser
❤️‍🩹|recovery support
🏳️‍🌈|pride lgbtq lgbt
✊|activism rally protest
🎖️|veterans military memorial honour
🇧🇸|bahamas bahamian independence national
🏝️|island islands bahamas
🌴|tropical caribbean island
⚓|navy maritime harbour
🏘️|neighbourhood neighborhood block party
🧹|clean up cleanup volunteer
🙋|volunteer volunteering
👵|seniors senior elderly
👶|baby baby shower newborn
🧸|kids children child toys
🎈|kids party balloons birthday
`],
  ['🎄 Holidays & occasions', `
🥳|birthday birthdays party celebration
🎂|birthday cake anniversary
🎄|christmas xmas holiday holidays
🎁|gift gifts present presents
🎅|santa christmas
⛄|winter snow
🎃|halloween costume pumpkin
👻|halloween spooky haunted
🦇|halloween
🐰|easter bunny
🥚|easter egg hunt
❤️|valentine valentines love romance date night
💘|valentine love singles
💕|love couples
💍|wedding engagement marriage bridal
👰|bridal bride wedding
🤵|groom formal
💐|bouquet flowers
🍀|st patrick luck irish
🕎|hanukkah chanukah
🪔|diwali
🧧|lunar new year chinese new year
🎑|moon festival harvest
🦃|thanksgiving
🎓|graduation prom
🌹|rose prom romance
🎗|memorial remembrance
🗓️|calendar date reunion
🤗|reunion family reunion
🏫|school homecoming alumni
🎀|baby shower bow gift
🍼|baby shower
🧑‍🎄|holiday party
`],
  ['🏖️ Travel & outdoors', `
🏖️|beach beaches beach party summer
☀️|summer day daytime sunshine
🌅|sunrise sunset morning
🌄|mountains scenic
⛰️|mountain hiking
🏕️|camping camp outdoors
🔥|bonfire campfire
🌲|forest nature
🌳|park parks nature
🌸|flowers spring garden blossom
🌺|hibiscus tropical flowers
🌻|sunflower garden
🌱|environment green eco sustainability garden gardening plants
♻️|recycling sustainability eco
🌍|earth earth day planet world
🐾|pets animals pet adoption
🐶|dog dogs puppy
🐱|cat cats
🐴|horse horses equestrian
🦜|birds birding wildlife
🐢|turtle conservation wildlife
🐬|dolphin marine ocean
🐠|reef ocean marine
🌊|ocean sea waves water
✈️|travel trip trips flight tour tours
🗺️|tour tours sightseeing map
🧳|travel luggage vacation
🚢|cruise ship cruises
🚌|bus tour shuttle
🚂|train
🏰|castle
🗽|city tour
🚁|helicopter aerial
🎒|backpacking school trip
🌈|rainbow kids colourful
⛱️|beach umbrella resort
`],
  ['🎮 Games & tech', `
🎮|gaming games video games esports gamer
🕹️|arcade retro gaming
👾|retro games arcade
♟️|chess strategy
🎲|dice board games
🀄|mahjong
🧩|puzzle
🏆|esports tournament
🖱️|pc gaming
📺|tv watch party
🎦|cinema screening
💾|retro tech
🛰️|space satellite
🚀|space rocket launch
🧑‍🚀|astronaut space
🛸|sci fi ufo
`],
  ['💄 Fashion & beauty', `
👗|fashion fashion show runway style boutique dress
👠|heels fashion glam
👜|handbags bags accessories
👒|hat brunch derby
🕶️|sunglasses style
💄|beauty makeup cosmetics
💅|nails nail salon beauty
💇|hair hair salon beauty barber
💈|barber barbershop
🧖|spa self care wellness
🛍️|shopping market pop up popup vendor vendors sale sales expo
🏪|market markets vendors expo trade show bazaar
🧺|picnic market farmers market
👚|clothing apparel thrift
👟|sneakers sneaker con
💎|jewelry jewellery diamonds luxury
⌚|watches luxury
🪞|beauty pageant mirror
🧴|skincare
🌸|feminine women
👩|women ladies girls
👨|men gentlemen
`],
  ['💚 Health & wellness', `
🧘|wellness meditation yoga mindfulness
💆|massage spa relaxation
🫀|heart health cardio
🧠|mental health
🩸|blood drive
💉|vaccine vaccination clinic
🍎|nutrition healthy eating
🥦|vegan plant based
🏥|hospital health fair
🫁|breathing breathwork
😴|sleep
🛌|rest retreat
`],
  ['🔣 Shapes & symbols', `
💚|green heart
💙|blue heart
💜|purple heart
🧡|orange heart
💛|yellow heart
🖤|black heart
🤍|white heart
🔵|blue circle
🟢|green circle
🟠|orange circle
🟣|purple circle
🔴|red circle
🟡|yellow circle
◆|diamond shape
▶️|play start
✅|yes check done
❗|important alert
❓|question faq
🆕|new
🆓|free
🔞|adults only 18 plus over 18
🔔|reminder alert
📍|location pin local
🏷️|tag label deals deal
💯|hundred perfect
`],
];
// flat list [{ e, k: 'search words', g: group }]; duplicates keep their first place
const CAT_ICONS = (() => { const seen = new Set(), out = []; for (const [g, txt] of CAT_ICON_GROUPS) for (const line of txt.trim().split('\n')) { const i = line.indexOf('|'); const e = line.slice(0, i).trim(), k = line.slice(i + 1).trim().toLowerCase(); if (!e || seen.has(e + g)) continue; seen.add(e + g); out.push({ e, k, g }); } return out; })();
// split a name into words: "Food & Drink" -> food, drink; plurals and -ing trimmed for matching
const catWords = (s) => String(s || '').toLowerCase().replace(/&/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !['and', 'the', 'of', 'for', 'in', 'on', 'at', 'to', 'an', 'with', 'event', 'events'].includes(w));
const catStem = (w) => w.replace(/(ies)$/, 'y').replace(/(es|s)$/, '').replace(/ing$/, '');
// best-matching icons for a name or search text, best first
function catIconMatches(text, limit = 40) {
  const words = catWords(text); if (!words.length) return [];
  const phrase = String(text).toLowerCase().replace(/&/g, ' ').replace(/\s+/g, ' ').trim();
  const scored = [];
  CAT_ICONS.forEach((ic, idx) => {
    const keys = ic.k.split(' '); let score = 0;
    if (phrase.length > 3 && (' ' + ic.k + ' ').includes(' ' + phrase + ' ')) score += 30; // whole name is a phrase in the words
    for (const w of words) {
      const sw = catStem(w); let best = 0;
      for (const k of keys) {
        const sk = catStem(k);
        if (k === w) best = Math.max(best, 12); else if (sk === sw && sw.length > 2) best = Math.max(best, 10);
        else if (sw.length >= 4 && sk.startsWith(sw)) best = Math.max(best, 6); else if (sk.length >= 4 && sw.startsWith(sk)) best = Math.max(best, 5);
      }
      score += best;
    }
    if (score) scored.push({ ...ic, score: score - idx / 10000 });
  });
  scored.sort((a, b) => b.score - a.score);
  const seen = new Set(); return scored.filter((x) => !seen.has(x.e) && seen.add(x.e)).slice(0, limit);
}
const suggestCatIcon = (name) => (catIconMatches(name, 1)[0] || {}).e || '';

// ---------- category buttons on the site (look + behaviour set in Admin → Settings → Event categories) ----------
const CAT_DISPLAY_BASE = { layout: 'wrap', columns: 4, phoneColumns: 2, align: 'left', style: 'pill', size: 'md', colors: 'plain', showIcons: false, showCounts: false, showAll: true, allLabel: 'All', hover: 'outline', click: 'filter', toggle: true, arrows: true };
const catDisplayNow = () => ({ ...CAT_DISPLAY_BASE, ...((typeof META === 'object' && META && META.categoryDisplay) || {}) });
// items: [{ cat, label?, icon? }] (cat '' = All). hrefFor(cat) gives the link. Returns the whole bar.
function catButtonsHtml({ items, active = '', hrefFor, display, counts, preview = false }) {
  const d = { ...catDisplayNow(), ...(display || {}) };
  const n = counts || (typeof META === 'object' && META && META.categoryCounts) || {};
  const total = Object.values(n).reduce((a, b) => a + (Number(b) || 0), 0);
  const list = [...(d.showAll ? [{ cat: '', label: d.allLabel || 'All', icon: '' }] : []), ...items.filter((x) => x.cat)];
  const allSel = active === '' && d.showAll;
  const btn = (x) => {
    const st = CAT_STYLE[x.cat] || [];
    const on = x.cat === active && (x.cat !== '' || allSel);
    const ico = x.icon || (x.cat ? (d.showIcons || d.style === 'tile' || d.style === 'bubble' || d.style === 'card' ? st[2] || '' : '') : (d.style === 'pill' ? '' : '✨'));
    const cnt = d.showCounts ? (x.cat ? Number(n[x.cat]) || 0 : total) : null;
    const target = d.toggle && on && x.cat ? '' : x.cat; // clicking the chosen one again shows all events
    const vars = x.cat && st[0] ? ` style="--c1:${esc(st[0])};--c2:${esc(st[1] || st[0])}"` : '';
    return `<a class="chip cb-btn${on ? ' active' : ''}" href="${preview ? '#' : esc(hrefFor(target))}" data-cb-cat="${esc(x.cat)}"${on ? ' aria-current="true"' : ''}${vars}>`
      + (ico ? `<span class="cb-ico chip-ico" aria-hidden="true">${esc(ico)}</span>` : '')
      + `<span class="cb-txt">${esc(x.label || x.cat || 'All')}</span>`
      + (cnt !== null ? `<span class="cb-n">${cnt}</span>` : '') + '</a>';
  };
  const cls = `chips catbar cb-l-${d.layout} cb-s-${d.style} cb-z-${d.size} cb-h-${d.hover} cb-c-${d.colors} cb-a-${d.align}`;
  const bar = `<nav class="${cls}" style="--cb-cols:${d.columns};--cb-pcols:${d.phoneColumns}" aria-label="Event categories" data-cb-click="${d.click}">${list.map(btn).join('')}</nav>`;
  if (d.layout !== 'row' || !d.arrows) return bar;
  return `<div class="cb-rowwrap"><button type="button" class="cb-arrow cb-prev" data-cb-scroll="-1" aria-label="Scroll categories left">‹</button>${bar}<button type="button" class="cb-arrow cb-next" data-cb-scroll="1" aria-label="Scroll categories right">›</button></div>`;
}
// Remember what a category click should do once the filtered page has drawn: keep the scroll spot, or jump to the events
document.addEventListener('click', (e) => {
  const arrow = e.target.closest('[data-cb-scroll]');
  if (arrow) { const bar = arrow.parentElement.querySelector('.catbar'); if (bar) bar.scrollBy({ left: Number(arrow.dataset.cbScroll) * Math.max(200, bar.clientWidth * 0.7), behavior: 'smooth' }); return; }
  const a = e.target.closest('.catbar a.cb-btn');
  if (!a || a.getAttribute('href') === '#') { if (a) e.preventDefault(); return; }
  try { sessionStorage.setItem('tjCatNav', JSON.stringify({ mode: a.closest('.catbar').dataset.cbClick, y: window.scrollY, t: Date.now() })); } catch {}
});
function catNavAfterRender() {
  let nav = null; try { nav = JSON.parse(sessionStorage.getItem('tjCatNav') || 'null'); sessionStorage.removeItem('tjCatNav'); } catch {}
  if (!nav || Date.now() - nav.t > 15000) return;
  let tries = 0;
  const go = () => {
    const list = document.querySelector('.ev-head, #grid, [data-tj-widget="grid"], [data-tj-widget="events"]');
    if (nav.mode === 'jump') {
      if (!list && ++tries < 30) return setTimeout(go, 100);
      if (list) { const top = list.getBoundingClientRect().top + window.scrollY - 90; window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); }
    } else {
      if (document.documentElement.scrollHeight < (nav.y || 0) + window.innerHeight && ++tries < 30) return setTimeout(go, 100);
      window.scrollTo({ top: nav.y || 0 });
    }
  };
  setTimeout(go, 30);
}

// ---------- Admin → Settings → Event categories ----------
function categoriesSettingsHtml() {
  const sel = (k, label, opts) => `<div class="field"><label>${label}</label><select data-d="${k}">${opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>`;
  const chk = (k, label) => `<label class="check"><input type="checkbox" data-d="${k}" /> ${label}</label>`;
  return `
  <div class="form-card" style="max-width:1000px;margin-top:20px" id="catCard">
    <h3>🏷️ Event categories</h3>
    <p class="muted small">The categories organizers choose from when they create an event. Add new ones, pick an icon (tap the icon to browse) and colours, rename them (their events move with them) or change the order. A category can only be deleted when no event uses it. New categories get a matching icon automatically from their name.</p>
    ${errBox('catErr')}
    <div id="catRows" class="cat-rows"><span class="muted small">Loading categories…</span></div>
    <div class="cat-foot"><button type="button" class="btn btn-ghost btn-sm" id="catAdd">+ Add category</button></div>
    <div class="cat-disp" id="catDisp">
      <h4 class="sec-sub">🎛️ Category buttons on the site</h4>
      <p class="muted small">How the category buttons look and behave on the home page and in the Category buttons widget. The preview below updates as you change things. Point at a button in the preview to try the hover effect.</p>
      <div class="cat-dgrid">
        ${sel('layout', 'Layout', [['wrap', 'Wrap onto several lines'], ['row', 'One row that scrolls sideways'], ['grid', 'Grid with columns'], ['stack', 'Stacked list (one under another)']])}
        <div class="field cb-only-grid"><label>Columns on computers</label><input type="number" min="2" max="8" data-d="columns" /></div>
        <div class="field cb-only-grid"><label>Columns on phones</label><input type="number" min="1" max="4" data-d="phoneColumns" /></div>
        ${sel('style', 'Button style', [['pill', 'Pills (rounded buttons)'], ['tile', 'Tiles (big icon on top)'], ['card', 'Colour cards'], ['bubble', 'Round icons with the name under']])}
        ${sel('size', 'Size', [['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']])}
        ${sel('colors', 'Colours', [['plain', 'Site colours'], ['category', "Each category's own colours"]])}
        ${sel('align', 'Line up', [['left', 'Left'], ['center', 'Centre']])}
        ${sel('hover', 'When the mouse is over a button', [['none', 'No effect'], ['outline', 'Coloured outline'], ['lift', 'Lift up with a shadow'], ['grow', 'Grow a little bigger'], ['glow', 'Glow'], ['fill', "Fill with the category's colours"], ['shine', 'Shine sweeps across'], ['bounce', 'Little bounce']])}
        ${sel('click', 'When a button is clicked', [['filter', 'Show only those events, stay in the same spot'], ['jump', 'Show only those events and jump down to them']])}
        <div class="field"><label>Name of the "All" button</label><input data-d="allLabel" maxlength="24" placeholder="All" /></div>
      </div>
      <div class="checks">${chk('showIcons', 'Show icons on pill buttons')}${chk('showCounts', 'Show how many upcoming events each has')}${chk('showAll', 'Show the "All" button')}${chk('toggle', 'Clicking the chosen category again shows all events')}${chk('arrows', 'Arrow buttons on the scrolling row')}</div>
      <div class="cat-prevbox"><span class="muted small">Preview</span><div id="catPreview"></div></div>
    </div>
    <div class="cat-savebar">
      <span class="cat-status" id="catStatus" role="status" aria-live="polite"></span>
      <button type="button" class="btn btn-primary" id="catSave">Save categories</button>
    </div>
  </div>`;
}

// Icon browser pop-up. Resolves to the chosen emoji, 'auto' or null (closed).
function openIconPicker(name, current) {
  return new Promise((resolve) => {
    // WordPress: the pop-up must sit inside .tj-root (tj-float) so the plugin styles reach it
    const host = (typeof tjFloat === 'function' ? tjFloat() : document.getElementById('tj-float')) || document.body;
    const ov = document.createElement('div');
    ov.className = 'ip-ov';
    const groups = CAT_ICON_GROUPS.map(([g]) => g);
    ov.innerHTML = `<div class="ip-box" role="dialog" aria-modal="true" aria-labelledby="ipTitle">
      <div class="ip-head"><h3 id="ipTitle">Choose an icon${name ? ` for “${esc(name)}”` : ''}</h3><button type="button" class="ip-x" aria-label="Close">×</button></div>
      <input type="search" class="ip-q" placeholder="Search icons, e.g. concert, seminar, beach, gospel…" autocomplete="off" />
      <div class="ip-tabs" role="tablist"><button type="button" class="ip-tab on" data-g="">All</button>${groups.map((g) => `<button type="button" class="ip-tab" data-g="${esc(g)}">${esc(g)}</button>`).join('')}</div>
      <div class="ip-body"></div>
      <div class="ip-foot">
        <button type="button" class="btn btn-ghost btn-sm ip-auto">✨ Pick automatically from the name</button>
        <label class="ip-own">Or type / paste any emoji <input maxlength="16" class="ip-ownin" value="" placeholder="🎟️" /></label><button type="button" class="btn btn-primary btn-sm ip-use">Use</button>
      </div></div>`;
    host.appendChild(ov);
    const q = ov.querySelector('.ip-q'), body = ov.querySelector('.ip-body');
    let group = '';
    const cell = (ic) => `<button type="button" class="ip-ic${ic.e === current ? ' on' : ''}" data-e="${esc(ic.e)}" title="${esc(ic.k.split(' ').slice(0, 6).join(', '))}">${esc(ic.e)}</button>`;
    const draw = () => {
      const text = q.value.trim();
      if (text) {
        const hits = catIconMatches(text, 200);
        const sub = CAT_ICONS.filter((ic) => ic.k.includes(text.toLowerCase()) && !hits.some((h) => h.e === ic.e));
        const all = [...hits, ...sub];
        body.innerHTML = all.length ? `<div class="ip-grid">${all.map(cell).join('')}</div>` : '<p class="muted small">No icons match. Try another word, or type your own emoji below.</p>';
        return;
      }
      const sug = name ? catIconMatches(name, 16) : [];
      const gs = CAT_ICON_GROUPS.filter(([g]) => !group || g === group);
      body.innerHTML = (sug.length && !group ? `<h4>✨ Suggested for “${esc(name)}”</h4><div class="ip-grid">${sug.map(cell).join('')}</div>` : '')
        + gs.map(([g]) => { const seen = new Set(); const ics = CAT_ICONS.filter((ic) => ic.g === g && !seen.has(ic.e) && seen.add(ic.e)); return `<h4>${esc(g)}</h4><div class="ip-grid">${ics.map(cell).join('')}</div>`; }).join('');
    };
    const done = (v) => { ov.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('click', (e) => {
      if (e.target === ov || e.target.closest('.ip-x')) return done(null);
      const ic = e.target.closest('.ip-ic'); if (ic) return done(ic.dataset.e);
      const tab = e.target.closest('.ip-tab');
      if (tab) { group = tab.dataset.g; q.value = ''; ov.querySelectorAll('.ip-tab').forEach((t) => t.classList.toggle('on', t === tab)); draw(); body.scrollTop = 0; return; }
      if (e.target.closest('.ip-auto')) return done('auto');
      if (e.target.closest('.ip-use')) { const v = ov.querySelector('.ip-ownin').value.replace(/[<>"'&\s]/g, '').slice(0, 16); if (v) done(v); else ov.querySelector('.ip-ownin').focus(); }
    });
    ov.querySelector('.ip-ownin').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ov.querySelector('.ip-use').click(); } });
    q.addEventListener('input', draw);
    draw();
    setTimeout(() => q.focus(), 30);
  });
}

async function bindCategoriesSettings() {
  const card = document.getElementById('catCard'), box = document.getElementById('catRows');
  if (!card || !box || card.dataset.bound) return;
  card.dataset.bound = '1';
  const status = document.getElementById('catStatus');
  const say = (msg, kind = '') => { status.textContent = msg; status.className = 'cat-status' + (kind ? ' ' + kind : ''); };
  const toList = (cats) => cats.map((c) => ({ ...c, was: c.name, auto: false }));
  let list, display;
  try { const r = await api('/api/admin/categories'); list = toList(r.categories); display = { ...CAT_DISPLAY_BASE, ...(r.display || {}) }; }
  catch (err) { box.innerHTML = `<p class="notice">Couldn't load the categories: ${esc(err.message)}. <a href="javascript:location.reload()">Reload the page</a> to try again.</p>`; return; }
  const iconOf = (c) => c.icon || (c.auto && suggestCatIcon(c.name)) || '🎟️';
  const read = () => box.querySelectorAll('.cat-row').forEach((r, i) => { for (const k of ['name', 'from', 'to']) list[i][k] = r.querySelector(`[data-k="${k}"]`).value; });
  const paintRow = (r) => {
    const c = list[Number(r.dataset.i)];
    const b = r.querySelector('.cat-icobtn');
    b.style.background = `linear-gradient(135deg,${c.from},${c.to})`;
    b.querySelector('.cat-icoe').textContent = iconOf(c);
    r.querySelector('.cat-auto').hidden = !c.auto;
  };
  const draw = () => {
    box.innerHTML = list.map((c, i) => `<div class="cat-row" data-i="${i}">
      <button type="button" class="cat-icobtn" title="Choose an icon" aria-label="Choose an icon for ${esc(c.name || 'this category')}" style="background:linear-gradient(135deg,${esc(c.from)},${esc(c.to)})"><span class="cat-icoe">${esc(iconOf(c))}</span><span class="cat-icoedit" aria-hidden="true">✎</span></button>
      <label class="cat-f cat-name"><span>Name <em class="cat-auto" ${c.auto ? '' : 'hidden'}>✨ icon picked for you</em></span><input data-k="name" maxlength="40" value="${esc(c.name)}" placeholder="e.g. Concerts" enterkeyhint="done" /></label>
      <label class="cat-f cat-col"><span>Colour 1</span><input type="color" data-k="from" value="${esc(c.from)}" /></label>
      <label class="cat-f cat-col"><span>Colour 2</span><input type="color" data-k="to" value="${esc(c.to)}" /></label>
      <span class="cat-count muted small">${c.was ? (c.count ? `${c.count} event${c.count === 1 ? '' : 's'}` : 'No events') : '✨ New'}</span>
      <span class="cat-act">
        <button type="button" class="btn btn-ghost btn-sm" data-catup="${i}" ${i ? '' : 'disabled'} aria-label="Move up" title="Move up">↑</button>
        <button type="button" class="btn btn-ghost btn-sm" data-catdown="${i}" ${i < list.length - 1 ? '' : 'disabled'} aria-label="Move down" title="Move down">↓</button>
        <button type="button" class="btn btn-ghost btn-sm" data-catdel="${i}" ${c.count ? `disabled title="${c.count} event${c.count === 1 ? ' uses' : 's use'} this category. Move ${c.count === 1 ? 'it' : 'them'} first, or rename the category."` : 'title="Delete this category"'} aria-label="Delete ${esc(c.name || 'category')}">🗑</button>
      </span></div>`).join('');
    drawPreview();
  };
  // one listener for the whole card, so the controls keep working after every redraw
  box.addEventListener('input', (e) => {
    const r = e.target.closest('.cat-row'); if (!r) return;
    const c = list[Number(r.dataset.i)], k = e.target.dataset.k; if (!k) return;
    c[k] = e.target.value;
    if (k === 'name' && c.auto) c.icon = '';
    paintRow(r); say(''); drawPreview();
  });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input[data-k="name"]')) { e.preventDefault(); save(); } });
  box.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    const r = t.closest('.cat-row'); const i = r ? Number(r.dataset.i) : -1;
    if (t.classList.contains('cat-icobtn')) {
      read();
      const pick = await openIconPicker(list[i].name, iconOf(list[i]));
      if (pick === 'auto') { list[i].auto = true; list[i].icon = ''; }
      else if (pick) { list[i].auto = false; list[i].icon = pick; }
      if (pick) { const row = box.querySelector(`.cat-row[data-i="${i}"]`); if (row) paintRow(row); drawPreview(); say('Icon changed. Press "Save categories" to keep it.', 'info'); }
      return;
    }
    if (t.dataset.catup !== undefined) { read(); [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(); return; }
    if (t.dataset.catdown !== undefined) { read(); [list[i + 1], list[i]] = [list[i], list[i + 1]]; draw(); return; }
    if (t.dataset.catdel !== undefined) { read(); list.splice(i, 1); draw(); say('Category removed. Press "Save categories" to keep the change.', 'info'); }
  });
  document.getElementById('catAdd').addEventListener('click', () => {
    read();
    if (list.length >= 40) return say('You can have up to 40 categories.', 'err');
    list.push({ name: '', icon: '', from: '#376eb8', to: '#84d65f', count: 0, was: '', auto: true });
    draw();
    const inp = box.querySelector('.cat-row:last-child [data-k=name]');
    inp.scrollIntoView({ block: 'center' }); inp.focus();
    say('Type the new category\'s name; an icon is picked for you (tap the icon to choose another).', 'info');
  });
  // ----- display settings -----
  const disp = document.getElementById('catDisp');
  const fillDisp = () => disp.querySelectorAll('[data-d]').forEach((el) => { const v = display[el.dataset.d]; if (el.type === 'checkbox') el.checked = !!v; else el.value = v; });
  const readDisp = () => disp.querySelectorAll('[data-d]').forEach((el) => { const k = el.dataset.d; display[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value; });
  const drawPreview = () => {
    const styles = Object.fromEntries(list.map((c) => [c.name, [c.from, c.to, iconOf(c)]]));
    const saved = META.categoryStyles; META.categoryStyles = { ...(saved || {}), ...styles };
    const items = list.filter((c) => c.name.trim()).map((c) => ({ cat: c.name.trim() }));
    const counts = Object.fromEntries(list.map((c) => [c.name, (META.categoryCounts || {})[c.was] ?? 0]));
    document.getElementById('catPreview').innerHTML = catButtonsHtml({ items, active: items[1] ? items[1].cat : '', hrefFor: () => '#', display, counts, preview: true });
    META.categoryStyles = saved;
    disp.querySelectorAll('.cb-only-grid').forEach((el) => (el.hidden = display.layout !== 'grid'));
  };
  disp.addEventListener('input', () => { readDisp(); drawPreview(); say(''); });
  disp.addEventListener('change', () => { readDisp(); drawPreview(); });
  fillDisp(); draw();
  // ----- save -----
  let busy = false;
  async function save() {
    if (busy) return;
    read(); readDisp();
    const blank = list.findIndex((c) => !c.name.trim());
    if (blank >= 0) {
      const inp = box.querySelector(`.cat-row[data-i="${blank}"] [data-k=name]`);
      if (inp) { inp.scrollIntoView({ block: 'center' }); inp.focus(); inp.classList.add('cat-bad'); setTimeout(() => inp.classList.remove('cat-bad'), 2500); }
      say(`Category #${blank + 1} needs a name.`, 'err'); toast(`Category #${blank + 1} needs a name`, true); return;
    }
    busy = true;
    const btn = document.getElementById('catSave'); btn.disabled = true; btn.textContent = 'Saving…'; say('Saving…', 'info');
    const payload = { categories: list.map((c) => ({ name: c.name, icon: iconOf(c), from: c.from, to: c.to, was: c.was })), display };
    const withTimeout = (p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('The server took too long to answer. Check your connection and try again.'), { status: 0 })), 20000))]);
    try {
      let r;
      try { r = await withTimeout(api('/api/admin/categories', { method: 'PUT', body: payload })); }
      catch (err) {
        // some hosting firewalls block PUT requests: send the same save as POST once
        if (!err.status || [403, 404, 405, 406, 501].includes(err.status) && !/categor|event|name|twice|least|up to/i.test(err.message)) r = await withTimeout(api('/api/admin/categories', { method: 'POST', body: payload }));
        else throw err;
      }
      // make sure the server really kept what was sent (names, order and icons)
      const sent = payload.categories.map((c) => c.name.replace(/\s+/g, ' ').trim() + '|' + c.icon).join('\n');
      const got = (r.categories || []).map((c) => c.name + '|' + c.icon).join('\n');
      if (sent !== got) throw Object.assign(new Error('The website did not keep your changes (it still has ' + (r.categories || []).length + ' categories). Purge LiteSpeed Cache, reload this page and save again. If it happens again, send me a screenshot of this message.'), { status: 0, keep: true });
      list = toList(r.categories); display = { ...CAT_DISPLAY_BASE, ...(r.display || display) };
      META.categories = r.categories.map((c) => c.name);
      META.categoryStyles = Object.fromEntries(r.categories.map((c) => [c.name, [c.from, c.to, c.icon]]));
      META.categoryDisplay = display;
      document.getElementById('catErr').classList.add('hidden');
      fillDisp(); draw();
      const msg = `✓ Saved ${r.categories.length} categories${r.moved ? ` · ${r.moved} event${r.moved === 1 ? '' : 's'} moved to the new name` : ''}`;
      say(msg, 'ok'); toast(msg);
    } catch (err) {
      const msg = err.keep ? err.message : err.status === 403 && /cookie|nonce/i.test(err.message) ? 'Your login has timed out. Reload the page, then save again.' : `Not saved: ${err.message || 'something went wrong'}${err.status ? ` (code ${err.status})` : ''}`;
      say(msg, 'err'); toast(msg, true);
    }
    busy = false; btn.disabled = false; btn.textContent = 'Save categories';
  }
  document.getElementById('catSave').addEventListener('click', save);
}

function contactsSettingsHtml(settings) {
  const S = settings.campaigns || {};
  const src = S.sources || {};
  const chk = (k, label) => `<label class="check"><input type="checkbox" name="src_${k}" ${src[k] !== false ? 'checked' : ''} /> ${label}</label>`;
  return `
  <div class="form-card" style="max-width:820px;margin-top:20px" id="contactsCard">
    <h3>📇 Email contacts</h3>
    <p class="muted small">Every email address TicketJunkies collects goes into one contacts list that <a href="#/admin/campaigns">Email campaigns</a> uses. Choose where addresses are collected from. People who unsubscribe are always left out.</p>
    <div class="contact-stats" id="contactStats"><span class="muted small">Counting contacts…</span></div>
    ${errBox('ctErr')}
    <form id="ctForm">
      <h4 class="sec-sub">Collect attendee emails from</h4>
      <div class="checks">${chk('attendeeAccounts', 'Attendee accounts (people who signed up)')}${chk('buyers', 'Ticket buyers')}${chk('holders', 'Guests named on tickets')}</div>
      <h4 class="sec-sub">Collect organizer emails from</h4>
      <div class="checks">${chk('organizerAccounts', 'Organizer accounts')}${chk('organizerDirectory', 'Organizers in Admin → Organizers')}</div>
      <h4 class="sec-sub">Organizers</h4>
      <div class="checks"><label class="check"><input type="checkbox" name="organizerEmails" ${S.organizerEmails !== false ? 'checked' : ''} /> Let organizers email the guests of their own events</label></div>
      <div class="row"><div class="field"><label>Emails each organizer can send a day</label><input type="number" name="orgDailyLimit" min="1" max="100" value="${Number(S.orgDailyLimit) || 10}" /></div></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn btn-primary">Save email contacts</button><a class="btn btn-ghost" href="${esc(tjApiUrl('/api/admin/contacts.csv'))}" id="ctCsv">⬇ Download contacts (CSV)</a><a class="btn btn-ghost" href="#/admin/campaigns">📣 Open Email campaigns</a></div>
    </form>
  </div>`;
}
function tjApiUrl(u) { return typeof tjApi === 'function' ? tjApi(u) : u; }
function contactStatsHtml(c) {
  const src = Object.entries(c.bySource || {}).map(([k, v]) => `${esc(k)}: ${v}`).join(' · ');
  return `<div class="contact-nums"><div><b>${c.attendees}</b><span>Attendees</span></div><div><b>${c.organizers}</b><span>Organizers</span></div><div><b>${c.unsubscribed}</b><span>Unsubscribed</span></div></div>
    ${src ? `<p class="muted small">${src}</p>` : ''}
    ${c.emailOn ? '' : '<p class="notice">⚠️ Email sending isn\'t connected yet, so campaign emails are only saved for preview. Turn on <strong>Send real emails</strong> in <strong>Email &amp; text notifications</strong> below.</p>'}`;
}
async function bindContactsSettings() {
  const f = document.getElementById('ctForm'), box = document.getElementById('contactStats');
  if (!f) return;
  try { box.innerHTML = contactStatsHtml(await api('/api/admin/contacts')); } catch (err) { box.textContent = err.message; }
  const csv = document.getElementById('ctCsv');
  if (csv && window.TJ_CONFIG) csv.onclick = async (e) => {
    // WordPress needs the security token, so download through fetch
    e.preventDefault();
    try {
      const r = await fetch(tjApiUrl('/api/admin/contacts.csv'), { credentials: 'same-origin', headers: { 'X-WP-Nonce': (window.TJ_CONFIG || {}).nonce || '' } });
      if (!r.ok) throw new Error('Download failed');
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'TicketJunkies-contacts.csv'; document.body.appendChild(a); a.click(); a.remove();
    } catch (err) { showErr('ctErr', err.message); }
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const sources = {};
    for (const k of ['attendeeAccounts', 'buyers', 'holders', 'organizerAccounts', 'organizerDirectory']) sources[k] = f['src_' + k].checked;
    try {
      const r = await api('/api/admin/campaign-settings', { method: 'PUT', body: { sources, organizerEmails: f.organizerEmails.checked, orgDailyLimit: Number(f.orgDailyLimit.value) } });
      box.innerHTML = contactStatsHtml(r.contacts);
      toast('Email contacts saved');
    } catch (err) { showErr('ctErr', err.message); }
  };
}

const ADMIN_MENU = [
  ['overview', '📊', 'Overview', 'Sales, accounts and activity at a glance'],
  ['users', '👥', 'Users', 'Accounts, roles and access'],
  ['organizers', '📣', 'Organizers', 'Saved organizers, logos and contacts'],
  ['venues', '📍', 'Venues', 'Venue pages, photos and maps'],
  ['cities', '🏙️', 'Cities', 'Popular cities on the home page'],
  ['events', '🎪', 'Events', 'Every event on the site'],
  ['seating', '🪑', 'Seating', 'Seat maps: sections, rows, chairs and tables'],
  ['orders', '🧾', 'Orders', 'Ticket orders and refunds'],
  ['reports', '📈', 'Reports', 'Sales reports and downloads'],
  ['campaigns', '✉️', 'Email campaigns', 'Emails to attendees and organizers'],
  ['coupons', '🏷️', 'Coupons', 'Discount codes'],
  ['payouts', '💸', 'Payouts', 'Organizer payout requests'],
  ['hero', '🖼️', 'Hero carousel', 'Background images behind the search box'],
  ['forms', '📝', 'Forms', "Edit the site's forms and their fields"],
  ['protect', '🛡️', 'Speed & Security', 'Block hackers and AI bots; faster pages'],
  ['ssl', '🔒', 'SSL & HTTPS', 'Padlock check and force https'],
  ['seo', '🔎', 'SEO', 'Google titles, descriptions and sitemap'],
  ['cookies', '🍪', 'Cookie Settings', 'Cookie notice, categories, tracking and stats'],
  ['ticketdesign', '🎫', 'Ticket Designs', 'Pick how emailed and printed tickets look'],
  ['print', '🖨️', 'Printed Tickets', 'Paper ticket orders, print files and prices'],
  ['messages', '📨', 'Emails & Texts', 'Every email and text the site sent'],
  ['settings', '⚙️', 'Settings', 'Fees, emails, maps, pages and more'],
].sort((x, y) => x[2].localeCompare(y[2], 'en', { sensitivity: 'base' })); // shown A–Z by name
function adminShell(tab, inner) {
  $app.innerHTML = `
    <div class="section-head"><div><h1>Admin Panel</h1><div class="muted">Full control of TicketJunkies.com — users, organizers, events, orders and settings.</div></div></div>
    <nav class="admin-menu" aria-label="Admin Panel menu">${ADMIN_MENU.map(([k, i, l, d]) => `<a href="#/admin/${k}" class="am-card${tab === k ? ' active' : ''}"${tab === k ? ' aria-current="page"' : ''}><span class="am-ico" aria-hidden="true">${i}</span><span class="am-txt"><strong>${l}</strong><span>${d}</span></span></a>`).join('')}</nav>
    <div id="adminBody">${inner}</div>`;
}

async function refundOrder(id, after) {
  if (!confirm('Refund this order? Its tickets become void and the seats go back on sale.')) return;
  try { await api(`/api/admin/orders/${id}/refund`, { method: 'POST' }); toast('Order refunded'); after(); }
  catch (e) { toast(e.message, true); }
}

const orderRow = (o) => `<tr>
  <td><strong class="code" style="font-size:.85rem">${esc(o.id.slice(-8).toUpperCase())}</strong><div class="muted small">${esc(fmtShort(o.createdAt))}</div></td>
  <td><strong>${esc(o.buyerName)}</strong><div class="muted small">${esc(o.buyerEmail)}</div>${o.account ? `<a class="small" href="#/admin/user/${esc(o.account.id)}">View account</a>` : ''}</td>
  <td>${o.event ? `<a href="#/event/${esc(o.event.id)}">${esc(o.event.title)}</a>` : '<span class="muted">Deleted event</span>'}<div class="muted small">${o.items.map((i) => `${i.qty}× ${esc(i.tierName)}`).join(', ')}</div>${(o.extras || []).length ? `<div class="muted small">🛍️ ${esc(o.extras.map(extraText).join(', '))}</div>` : ''}</td>
  <td><strong>${money(o.total)}</strong><div class="muted small">fees ${money(o.fees)}</div></td>
  <td>${o.status === 'refunded' ? '<span class="badge cancelled">Refunded</span>' : o.comp ? '<span class="badge comp">🎁 Comp</span>' : '<span class="badge published">Paid</span>'}</td>
  <td>${o.status === 'refunded' ? '' : `<button class="btn btn-danger btn-sm" data-refund="${esc(o.id)}">Refund</button>`}</td></tr>`;
const ordersTable = (orders) => orders.length
  ? `<div class="table-wrap"><table><thead><tr><th>Order</th><th>Buyer</th><th>Event</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>${orders.map(orderRow).join('')}</tbody></table></div>`
  : '<div class="empty"><div class="big">🧾</div><h3>No orders</h3></div>';
const bindRefunds = (after) => $app.querySelectorAll('[data-refund]').forEach((b) => (b.onclick = () => refundOrder(b.dataset.refund, after)));

async function pageAdmin(tab, sub, params) {
  if (tab === 'user' && sub) return adminUserDetail(sub);
  if (tab === 'users' && sub === 'new') return adminNewUser();
  adminShell(tab, loadingHtml());
  const body = document.getElementById('adminBody');
  const reload = () => pageAdmin(tab, sub, params);

  if (tab === 'overview') {
    const s = await api('/api/admin/stats');
    body.innerHTML = `
      <div class="stats">
        <div class="stat"><div class="muted small">Total accounts</div><div class="num">${s.users}</div><div class="muted small">${s.attendees} attendees · ${s.organizers} organizers · ${s.admins} admin</div></div>
        <div class="stat"><div class="muted small">Tickets sold</div><div class="num">${s.ticketsSold.toLocaleString()}</div><div class="muted small">${s.orders} orders · ${s.refunds} refunded</div></div>
        <div class="stat"><div class="muted small">Total collected</div><div class="num">${money(s.totalCollected)}</div><div class="muted small">${money(s.grossSales)} to organizers</div></div>
        <div class="stat"><div class="muted small">Your platform fees</div><div class="num">${money(s.platformFees)}</div><div class="muted small">${s.liveEvents} live of ${s.events} events</div></div>
      </div>
      ${s.suspended ? `<div class="notice">${s.suspended} suspended account${s.suspended > 1 ? 's' : ''}. <a href="#/admin/users?role=suspended">Review</a></div>` : ''}
      <div class="section-head"><h2>Recent orders</h2><a href="#/admin/orders">All orders →</a></div>
      ${ordersTable(s.recentOrders)}
      <div class="section-head" style="margin-top:26px"><h2>Newest accounts</h2><a href="#/admin/users">All users →</a></div>
      ${usersTable(s.recentUsers)}`;
    bindRefunds(reload);
    return;
  }

  if (tab === 'users') {
    const q = params.get('q') || '', role = params.get('role') || '';
    const { users } = await api(`/api/admin/users?q=${encodeURIComponent(q)}&role=${encodeURIComponent(role)}`);
    body.innerHTML = `
      <form class="toolbar" id="uf">
        <input name="q" placeholder="Search name, email, organizer…" value="${esc(q)}" />
        <select name="role">${[['', 'All accounts'], ['user', 'Attendees (ticket buyers)'], ['organizer', 'Organizers'], ['admin', 'Administrators'], ['scanner', 'Door scanners'], ['suspended', 'Suspended']].map(([v, l]) => `<option value="${v}" ${v === role ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn btn-blue">Filter</button>
        <a class="btn btn-primary" href="#/admin/users/new" style="margin-left:auto">+ Add user</a>
      </form>
      <p class="muted small">${users.length} account${users.length === 1 ? '' : 's'}</p>
      ${usersTable(users, true)}`;
    document.getElementById('uf').onsubmit = (e) => { e.preventDefault(); go('#/admin/users?' + new URLSearchParams(new FormData(e.target))); };
    bindUserQuick(reload);
    return;
  }

  if (tab === 'organizers') return adminOrganizers(body, params, reload);
  if (tab === 'venues') return adminVenues(body, params, reload);
  if (tab === 'cities') return adminCities(body, params, reload);
  if (tab === 'seating') return adminSeating(body, params, reload);

  if (tab === 'events') {
    const q = params.get('q') || '', status = params.get('status') || '';
    const { events } = await api(`/api/admin/events?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}`);
    body.innerHTML = `
      <form class="toolbar" id="ef">
        <input name="q" placeholder="Search title, venue, organizer…" value="${esc(q)}" />
        <select name="status">${[['', 'All statuses'], ['published', 'Published'], ['private', 'Private'], ['draft', 'Draft'], ['cancelled', 'Cancelled'], ['featured', '★ Featured']].map(([v, l]) => `<option value="${v}" ${v === status ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn btn-blue">Filter</button>
        <a class="btn btn-primary" href="#/create" style="margin-left:auto">+ Create event</a>
      </form>
      ${events.length ? `<div class="table-wrap"><table><thead><tr><th>Event</th><th>Organizer</th><th>Status</th><th>Sold</th><th>Revenue</th><th></th></tr></thead><tbody>
      ${events.map((e) => `<tr>
        <td><a href="#/event/${esc(e.id)}"><strong>${esc(e.title)}</strong></a>${e.featured ? ' <span class="badge feat-badge" title="Shown in the flyer slider">★ Featured</span>' : ''}<div class="muted small">${esc(fmtShort(e.startsAt))} · ${esc(e.venue)}, ${esc(e.city)}</div></td>
        <td><a href="#/admin/user/${esc(e.organizerId)}">${esc(e.organizer)}</a><div class="muted small">${esc(e.organizerEmail)}</div></td>
        <td><span class="badge ${esc(e.status)}">${esc(e.status)}</span></td>
        <td>${e.stats.sold} / ${e.stats.capacity}</td>
        <td><strong>${money(e.stats.revenue)}</strong></td>
        <td><div class="actions">
          <a class="btn btn-ghost btn-sm" href="#/edit/${esc(e.id)}">Edit</a>
          <a class="btn btn-ghost btn-sm" href="#/attendees/${esc(e.id)}">Attendees</a>
                  ${e.rsvp ? `<a class="btn btn-ghost btn-sm" href="#/rsvps/${esc(e.id)}">📩 RSVPs${e.rsvp.replies !== undefined ? ` (${e.rsvp.replies})` : ''}</a>` : ''}
          ${e.status !== 'cancelled' ? assignOrgBtn(e, e.organizerId) : ''}
          ${e.status !== 'cancelled' ? `<button class="btn btn-sm ${e.featured ? 'btn-feat on' : 'btn-ghost btn-feat'}" data-feat="${esc(e.id)}" data-on="${e.featured ? 1 : 0}" title="${e.featured ? 'Remove from the flyer slider' : 'Show this flyer in the flyer slider'}">${e.featured ? '★ Featured' : '☆ Feature'}</button>` : ''}
          ${e.status !== 'published' ? `<button class="btn btn-green btn-sm" data-st="published" data-id="${esc(e.id)}">Publish</button>` : `<button class="btn btn-ghost btn-sm" data-st="draft" data-id="${esc(e.id)}">Unpublish</button>`}
          ${e.status !== 'cancelled' ? `<button class="btn btn-danger btn-sm" data-del="${esc(e.id)}" data-sold="${e.stats.orders}">${e.stats.orders ? 'Cancel' : 'Delete'}</button>` : ''}
        </div></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><div class="big">🎪</div><h3>No events found</h3></div>'}`;
    document.getElementById('ef').onsubmit = (e) => { e.preventDefault(); go('#/admin/events?' + new URLSearchParams(new FormData(e.target))); };
    bindAssignOrg(body, reload);
    body.querySelectorAll('[data-st]').forEach((b) => (b.onclick = async () => {
      try { await api('/api/events/' + b.dataset.id, { method: 'PUT', body: { status: b.dataset.st } }); toast('Event updated'); reload(); } catch (e) { toast(e.message, true); }
    }));
    body.querySelectorAll('[data-feat]').forEach((b) => (b.onclick = async () => {
      const on = b.dataset.on !== '1';
      try { const r = await api(`/api/admin/events/${encodeURIComponent(b.dataset.feat)}/feature`, { method: 'POST', body: { featured: on } }); toast(on ? `★ Featured: this flyer is now in the slider (${r.count} featured)` : 'Removed from the flyer slider'); reload(); } catch (e) { toast(e.message, true); }
    }));
    body.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
      if (!confirm(b.dataset.sold !== '0' ? 'This event has sales. Cancel it?' : 'Delete this event permanently?')) return;
      try { const r = await api('/api/events/' + b.dataset.del, { method: 'DELETE' }); toast(r.cancelled ? 'Event cancelled' : 'Event deleted'); reload(); } catch (e) { toast(e.message, true); }
    }));
    return;
  }

  if (tab === 'orders') {
    const q = params.get('q') || '', status = params.get('status') || '';
    const { orders } = await api(`/api/admin/orders?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}`);
    body.innerHTML = `
      <form class="toolbar" id="of">
        <input name="q" placeholder="Search buyer, email, event, order ID or ticket code…" value="${esc(q)}" />
        <select name="status">${[['', 'All orders'], ['paid', 'Paid'], ['refunded', 'Refunded']].map(([v, l]) => `<option value="${v}" ${v === status ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn btn-blue">Filter</button>
      </form>
      ${ordersTable(orders)}`;
    document.getElementById('of').onsubmit = (e) => { e.preventDefault(); go('#/admin/orders?' + new URLSearchParams(new FormData(e.target))); };
    bindRefunds(reload);
    return;
  }

  if (tab === 'settings') {
    const { settings } = await api('/api/admin/settings');
    body.innerHTML = `<div class="settings-page">
      <div class="form-card" style="max-width:620px">
        <h3>Service fees (charged to ticket buyers)</h3>
        <p class="muted small">This is what TicketJunkies earns on each paid ticket. Free tickets are never charged.</p>
        ${errBox('setErr')}
        <form id="sf">
          <div class="row">
            <div class="field"><label>Percentage fee (%)</label><input name="feePercent" type="number" step="0.1" min="0" max="30" value="${round2(settings.feePercent * 100)}" /></div>
            <div class="field"><label>Fixed fee per ticket ($)</label><input name="feeFixed" type="number" step="0.01" min="0" max="20" value="${settings.feeFixed}" /></div>
          </div>
          <p class="muted small" id="feeEx"></p>
          <button class="btn btn-primary">Save settings</button>
        </form>
      </div>
      ${captchaSettingsHtml(settings)}
      ${mapsSettingsHtml(settings)}
      ${categoriesSettingsHtml()}
      ${contactsSettingsHtml(settings)}
      ${clockSettingsHtml(settings)}
      ${pageSectionsSettingsHtml(settings)}
      ${sliderSettingsHtml(settings)}
      ${pastSlideSettingsHtml(settings)}
      ${preloaderSettingsHtml(settings)}
      ${securitySettingsHtml(settings)}
      ${notifSettingsHtml(settings)}
      <div class="form-card" style="max-width:620px;margin-top:20px">
        <h3>Your administrator account</h3>
        <p class="muted small">Change your admin email or password from your own user page.</p>
        <a class="btn btn-ghost" href="#/admin/user/${esc(me.id)}">Edit my admin account</a>
      </div></div>`;
    const f = document.getElementById('sf');
    const ex = () => { const p = Number(f.feePercent.value) / 100, x = Number(f.feeFixed.value); document.getElementById('feeEx').textContent = `Example: a $25 ticket → buyer pays ${money(25 + round2(25 * p + x))}, you earn ${money(round2(25 * p + x))}.`; };
    f.oninput = ex; ex();
    f.onsubmit = async (e) => {
      e.preventDefault();
      try { const r = await api('/api/admin/settings', { method: 'PUT', body: { feePercent: Number(f.feePercent.value), feeFixed: Number(f.feeFixed.value) } }); META.feePercent = r.settings.feePercent; META.feeFixed = r.settings.feeFixed; toast('Settings saved'); }
      catch (err) { showErr('setErr', err.message); }
    };
    // each card is wired on its own: a problem in one card never stops the others from working
    for (const [name, fn] of [['categories', () => bindCategoriesSettings()], ['notifications', () => bindNotifSettings()], ['maps', () => bindMapsSettings()], ['captcha', () => bindCaptchaSettings()],
      ['preloader', () => bindPreloaderSettings(settings)], ['clock', () => bindClockSettings(settings)], ['page sections', () => bindPageSectionsSettings()], ['slider', () => bindSliderSettings()],
      ['past events', () => bindPastSlideSettings()], ['contacts', () => bindContactsSettings()], ['security', () => bindSecuritySettings(settings)]]) {
      try { const p = fn(); if (p && typeof p.catch === 'function') p.catch((err) => console.error('[TicketJunkies] settings card "' + name + '":', err)); }
      catch (err) { console.error('[TicketJunkies] settings card "' + name + '":', err); }
    }
    return;
  }

  if (tab === 'payouts') return adminPayouts(body, params, reload);
  if (tab === 'forms') return adminForms(body, params);
  if (tab === 'protect') return adminProtect(body);
  if (tab === 'ssl') return adminSsl(body);
  if (tab === 'seo') return adminSeo(body, params);
  if (tab === 'cookies') return adminCookies(body);
  if (tab === 'ticketdesign') return adminTicketDesign(body);
  if (tab === 'print') return adminPrint(body, params);
  if (tab === 'hero') return adminHero(body);
  if (tab === 'campaigns') return renderCampaigns(body);
  if (tab === 'coupons') return renderCoupons(body, params).catch((err) => { body.innerHTML = `<div class="empty"><p class="muted">${esc(err.message)}</p></div>`; });
  if (tab === 'messages') return adminMessages(body, params);
  if (tab === 'reports') return pageReports(body, params);
  body.innerHTML = '<div class="empty"><h3>Unknown section</h3></div>';
}

// ---------- Admin · Organizers ----------
async function adminOrganizers(body, params, reload) {
  const q = params.get('q') || '';
  const { organizers, accounts } = await api('/api/admin/organizers?q=' + encodeURIComponent(q));
  body.innerHTML = `
    <form class="toolbar" id="dirSearch"><input name="q" placeholder="Search organizers…" value="${esc(q)}" /><button class="btn btn-blue">Search</button>
      <button type="button" class="btn btn-primary" id="dirNew" style="margin-left:auto">+ Add organizer</button></form>
    <div class="form-card dir-form hidden" id="dirForm"></div>
    <p class="muted small">${organizers.length} organizer${organizers.length === 1 ? '' : 's'}. These are the names organizers pick from when they create an event. Renaming one here also renames it on every event that uses it.</p>
    ${organizers.length ? `<div class="table-wrap"><table><thead><tr><th>Organizer</th><th>Contact</th><th>Linked account</th><th>Events</th><th>Tickets sold</th><th></th></tr></thead><tbody>
      ${organizers.map((o) => `<tr>
        <td><strong>${esc(o.name)}</strong>${o.website ? `<div class="small"><a href="${esc(/^https?:/i.test(o.website) ? o.website : 'https://' + o.website)}" target="_blank" rel="noopener">${esc(o.website)}</a></div>` : ''}${o.notes ? `<div class="muted small">${esc(o.notes)}</div>` : ''}${extrasHtml(o.extra)}</td>
        <td class="small">${esc(o.email || '—')}<div class="muted">${esc(o.phone || '')}</div></td>
        <td class="small">${o.account ? `<a href="#/admin/user/${esc(o.account.id)}">${esc(o.account.name)}</a><div class="muted">${esc(o.account.email)}</div>` : '<span class="muted">—</span>'}</td>
        <td>${o.events}<div class="muted small">${o.upcoming} upcoming</div></td><td>${o.ticketsSold}</td>
        <td><div class="actions"><button class="btn btn-ghost btn-sm" data-edit="${esc(o.id)}">Edit</button><button class="btn btn-danger btn-sm" data-del="${esc(o.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty"><div class="big">📣</div><h3>No organizers saved yet</h3><p class="muted">They are added automatically when events are created, or add one now.</p></div>'}`;
  document.getElementById('dirSearch').onsubmit = (e) => { e.preventDefault(); go('#/admin/organizers?' + new URLSearchParams(new FormData(e.target))); };
  const form = document.getElementById('dirForm');
  const open = (o) => {
    form.classList.remove('hidden');
    form.innerHTML = `<h3 style="margin-top:0">${o ? 'Edit organizer' : 'Add organizer'}</h3>${errBox('dirErr')}
      <form id="dirF"><div class="row"><div class="field"><label>Organizer name <span class="req">*</span></label><input name="name" required maxlength="100" value="${esc(o?.name || '')}" /></div>
        <div class="field"><label>Linked account <span class="muted small">(optional)</span></label><select name="userId"><option value="">— None —</option>${accounts.map((a) => `<option value="${esc(a.id)}" ${o?.userId === a.id ? 'selected' : ''}>${esc(a.name)} · ${esc(a.email)}</option>`).join('')}</select></div></div>
      <div class="row"><div class="field"><label>Email</label><input name="email" type="email" value="${esc(o?.email || '')}" /></div><div class="field"><label>Phone</label><input name="phone" type="tel" value="${esc(o?.phone || '')}" placeholder="242-555-1234" /></div></div>
      <div class="field"><label>Website / social</label><input name="website" maxlength="200" value="${esc(o?.website || '')}" placeholder="e.g. instagram.com/djpayne242" /></div>
      <div class="field"><label>Logo <span class="muted small">(shown on event pages)</span></label><div class="org-new-logo">${o?.logoUrl ? `<img class="org-logo" id="dirLogoPrev" src="${esc(o.logoUrl)}" alt="" />` : '<span class="org-logo" id="dirLogoPrev">?</span>'}<input type="file" id="dirLogo" accept="image/png,image/jpeg,image/webp,image/gif" /><input type="hidden" name="logoUrl" id="dirLogoUrl" value="${esc(o?.logoUrl || '')}" /></div></div>
      <div class="field"><label>Description <span class="muted small">(shown on event pages)</span></label><textarea name="description" maxlength="600" style="min-height:70px">${esc(o?.description || '')}</textarea></div>
      <div class="field"><label>Notes <span class="muted small">(only admins see this)</span></label><textarea name="notes" maxlength="1000" style="min-height:70px">${esc(o?.notes || '')}</textarea></div>
      <div class="actions"><button class="btn btn-primary">${o ? 'Save changes' : 'Add organizer'}</button><button type="button" class="btn btn-ghost" id="dirCancel">Cancel</button></div></form>`;
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    document.getElementById('dirCancel').onclick = () => { form.classList.add('hidden'); form.innerHTML = ''; };
    document.getElementById('dirLogo').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { toast('Uploading logo…'); const url = await uploadLogo(f); document.getElementById('dirLogoUrl').value = url; document.getElementById('dirLogoPrev').outerHTML = `<img class="org-logo" id="dirLogoPrev" src="${esc(url)}" alt="" />`; toast('Logo uploaded'); }
      catch (err) { e.target.value = ''; showErr('dirErr', err.message); }
    };
    document.getElementById('dirF').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api(o ? '/api/admin/organizers/' + o.id : '/api/admin/organizers', { method: o ? 'PUT' : 'POST', body: Object.fromEntries(new FormData(e.target)) });
        toast(o ? `Organizer saved${r.eventsUpdated ? ` · ${r.eventsUpdated} event${r.eventsUpdated > 1 ? 's' : ''} updated` : ''}` : 'Organizer added'); reload();
      } catch (err) { showErr('dirErr', err.message); }
    };
  };
  document.getElementById('dirNew').onclick = () => open(null);
  body.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => open(organizers.find((o) => o.id === b.dataset.edit))));
  body.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    const o = organizers.find((x) => x.id === b.dataset.del);
    if (!confirm(`Remove "${o.name}" from the saved organizers list? Events that use this name keep it.`)) return;
    try { await api('/api/admin/organizers/' + o.id, { method: 'DELETE' }); toast('Organizer removed'); reload(); } catch (err) { toast(err.message, true); }
  }));
}

// ---------- Admin · Venues ----------
async function adminVenues(body, params, reload) {
  const q = params.get('q') || '';
  const { venues } = await api('/api/admin/venues?q=' + encodeURIComponent(q));
  const pinBadge = (x) => (Number.isFinite(x.lat) && Number.isFinite(x.lng) ? (x.geoPrecision === 'city' ? '<span class="badge draft">City only</span>' : '<span class="badge published">On map</span>') : '<span class="badge cancelled">No pin</span>');
  body.innerHTML = `
    <form class="toolbar" id="dirSearch"><input name="q" placeholder="Search venues, addresses, cities…" value="${esc(q)}" /><button class="btn btn-blue">Search</button>
      <button type="button" class="btn btn-primary" id="dirNew" style="margin-left:auto">+ Add venue</button></form>
    <div class="form-card dir-form hidden" id="dirForm"></div>
    <p class="muted small">${venues.length} venue${venues.length === 1 ? '' : 's'}. Organizers pick from these when they create an event, and events link to their venue page. Venues set to <strong>Show this venue on the website</strong> appear in the <strong>Venues</strong> section on the home page. Editing a venue's name or address also updates the events that use it.</p>
    ${venues.length ? `<div class="table-wrap"><table><thead><tr><th>Venue</th><th>Address</th><th>Map</th><th>Capacity</th><th>Events</th><th></th></tr></thead><tbody>
      ${venues.map((x) => `<tr>
        <td>${x.imageUrl ? `<img class="vn-tbl-img" src="${esc(x.imageUrl)}" alt="" />` : ''}<strong>${esc(x.name)}</strong>${x.listed === false ? ' <span class="badge draft">Hidden from site</span>' : ` <a class="small" href="${esc(venueHref(x))}" target="_blank" rel="noopener">Venue page ↗</a>`}${x.phone ? `<div class="muted small">${esc(x.phone)}</div>` : ''}${x.notes ? `<div class="muted small">${esc(x.notes)}</div>` : ''}</td>
        <td class="small">${esc([x.address, x.city].filter(Boolean).join(', ') || '—')}</td>
        <td>${pinBadge(x)}${Number.isFinite(x.lat) ? ` <a class="small" href="https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}" target="_blank" rel="noopener">View</a>` : ''}</td>
        <td>${x.capacity || '—'}</td><td><a href="#/admin/events?q=${encodeURIComponent(x.name)}">${x.events}</a><div class="muted small">${x.upcoming} upcoming</div></td>
        <td><div class="actions"><button class="btn btn-ghost btn-sm" data-edit="${esc(x.id)}">Edit</button><button class="btn btn-danger btn-sm" data-del="${esc(x.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty"><div class="big">📍</div><h3>No venues saved yet</h3><p class="muted">They are added automatically when events are created, or add one now.</p></div>'}`;
  document.getElementById('dirSearch').onsubmit = (e) => { e.preventDefault(); go('#/admin/venues?' + new URLSearchParams(new FormData(e.target))); };
  const form = document.getElementById('dirForm');
  const open = (x) => {
    form.classList.remove('hidden');
    const soc = x?.socials || {};
    let imageUrl = x?.imageUrl || '', gallery = [...(x?.gallery || [])];
    let geo = Number.isFinite(x?.lat) && Number.isFinite(x?.lng) ? { lat: x.lat, lng: x.lng } : null, picker = null;
    form.innerHTML = `<h3 style="margin-top:0">${x ? 'Edit venue' : 'Add venue'}</h3>${errBox('dirErr')}
      <form id="dirF">
      <label class="check"><input type="checkbox" name="listed" ${x?.listed === false ? '' : 'checked'} /> <span><strong>Show this venue on the website</strong> (Venues section and its own venue page)</span></label>
      <div class="field"><label>Venue name <span class="req">*</span></label><input name="name" required maxlength="120" value="${esc(x?.name || '')}" placeholder="e.g. Club Velocity" /></div>
      <div class="vn-form-sec"><h4>🖼️ Graphics</h4>
        <div class="field"><label>Main photo / banner <span class="muted small">(shown on the venue card and at the top of the venue page)</span></label>
          <div id="vnMain" class="vn-main-pick"></div><input type="file" id="vnMainFile" accept="image/*" hidden /></div>
        <div class="field"><label>Photo credit <span class="muted small">(shown small on the venue page; leave empty for your own photos)</span></label><input name="photoCredit" maxlength="200" value="${esc(x?.photoCredit || '')}" /></div>
        <div class="field"><label>More photos <span class="muted small">(up to 8)</span></label>
          <div id="vnGal" class="vn-gal-pick"></div><input type="file" id="vnGalFile" accept="image/*" multiple hidden /></div>
      </div>
      <div class="vn-form-sec"><h4>📍 Location</h4>
        <div class="row"><div class="field"><label>Street address</label><input name="address" maxlength="200" value="${esc(x?.address || '')}" /></div><div class="field"><label>City <span class="req">*</span></label><input name="city" required maxlength="80" value="${esc(x?.city || '')}" placeholder="e.g. Nassau" /></div></div>
        <div class="pin-head"><label style="font-weight:600;font-size:.9rem">Map pin</label><button type="button" class="btn btn-ghost btn-sm" id="vnFind">📍 Find address on map</button></div>
        <div class="pin-map" id="vnPin"></div>
        <div class="muted small" id="vnPinStatus" style="margin-top:6px"></div>
      </div>
      <div class="vn-form-sec"><h4>📝 About the venue</h4>
        <div class="field"><label>Description</label><textarea name="description" maxlength="3000" style="min-height:110px" placeholder="What makes this venue special: the vibe, the space, food & drinks, parking…">${esc(x?.description || '')}</textarea></div>
        <div class="row"><div class="field"><label>Capacity</label><input name="capacity" type="number" min="1" value="${esc(x?.capacity ?? '')}" /></div><div class="field"><label>Phone</label><input name="phone" type="tel" value="${esc(x?.phone || '')}" /></div></div>
      </div>
      <div class="vn-form-sec"><h4>🌐 Contact & social media</h4>
        <div class="row"><div class="field"><label>Email address</label><input name="email" type="email" maxlength="160" value="${esc(x?.email || '')}" placeholder="bookings@venue.com" /></div><div class="field"><label>Website</label><input name="website" maxlength="200" value="${esc(x?.website || '')}" placeholder="www.venue.com" /></div></div>
        <div class="vn-soc-grid">${VENUE_SOCIALS.map(([k, label]) => `<div class="field"><label>${esc(label)}</label><input data-soc="${k}" maxlength="200" value="${esc(soc[k] || '')}" placeholder="@handle or link" /></div>`).join('')}</div>
      </div>
      <div class="field"><label>Private notes <span class="muted small">(only admins see these: parking, entrance, contact person…)</span></label><textarea name="notes" maxlength="1000" style="min-height:70px">${esc(x?.notes || '')}</textarea></div>
      <div class="actions"><button class="btn btn-primary" id="dirSave">${x ? 'Save changes' : 'Add venue'}</button><button type="button" class="btn btn-ghost" id="dirCancel">Cancel</button>${x && x.listed !== false ? `<a class="btn btn-ghost" href="${esc(venueHref(x))}" target="_blank" rel="noopener">View venue page ↗</a>` : ''}</div></form>`;
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    // ---- graphics ----
    const upload = (file) => new Promise((resolve, reject) => {
      if (file.size > 8 * 1024 * 1024) return reject(new Error('Each image must be 8MB or smaller'));
      const reader = new FileReader();
      reader.onload = async () => { try { const data = await optimizeFlyer(reader.result, file.type); resolve((await api('/api/upload', { method: 'POST', body: { dataUrl: data } })).url); } catch (err) { reject(err); } };
      reader.onerror = () => reject(new Error('Could not read the image'));
      reader.readAsDataURL(file);
    });
    const drawMain = () => {
      document.getElementById('vnMain').innerHTML = imageUrl
        ? `<div class="vn-thumb vn-thumb-lg"><img src="${esc(imageUrl)}" alt="" /><button type="button" class="vn-x" id="vnMainRm" aria-label="Remove photo">✕</button></div><button type="button" class="btn btn-ghost btn-sm" id="vnMainBtn">Change photo</button>`
        : '<button type="button" class="btn btn-blue btn-sm" id="vnMainBtn">⬆ Upload main photo</button>';
      document.getElementById('vnMainBtn').onclick = () => document.getElementById('vnMainFile').click();
      const rm = document.getElementById('vnMainRm'); if (rm) rm.onclick = () => { imageUrl = ''; drawMain(); };
    };
    const drawGal = () => {
      document.getElementById('vnGal').innerHTML = gallery.map((u, i) => `<div class="vn-thumb"><img src="${esc(u)}" alt="" /><button type="button" class="vn-x" data-gi="${i}" aria-label="Remove photo">✕</button></div>`).join('')
        + (gallery.length < 8 ? '<button type="button" class="vn-add" id="vnGalBtn">＋<span>Add photos</span></button>' : '');
      const b = document.getElementById('vnGalBtn'); if (b) b.onclick = () => document.getElementById('vnGalFile').click();
      document.querySelectorAll('#vnGal [data-gi]').forEach((x) => (x.onclick = () => { gallery.splice(Number(x.dataset.gi), 1); drawGal(); }));
    };
    drawMain(); drawGal();
    document.getElementById('vnMainFile').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try { toast('Uploading photo…'); imageUrl = await upload(f); document.getElementById('dirF').photoCredit.value = ''; drawMain(); toast('Photo uploaded'); } catch (err) { toast(err.message, true); }
    };
    document.getElementById('vnGalFile').onchange = async (e) => {
      const files = [...e.target.files].slice(0, 8 - gallery.length); e.target.value = ''; if (!files.length) return;
      toast(`Uploading ${files.length} photo${files.length === 1 ? '' : 's'}…`);
      for (const f of files) { try { gallery.push(await upload(f)); drawGal(); } catch (err) { toast(err.message, true); } }
      toast('Photos uploaded');
    };
    // ---- map pin ----
    const pinStatus = () => { document.getElementById('vnPinStatus').innerHTML = geo ? `Pin set at ${geo.lat.toFixed(5)}, ${geo.lng.toFixed(5)}. Drag it or click the map to move it.` : 'Click <strong>Find address on map</strong>, or click the map to drop a pin. If you skip this, the address is looked up when you save.'; };
    pinStatus();
    TJGeo.pinPicker(document.getElementById('vnPin'), {
      lat: geo?.lat, lng: geo?.lng, center: META.maps?.center || { lat: 25.0582, lng: -77.3431 },
      onChange: (lat, lng) => { geo = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 }; pinStatus(); },
    }).then((p) => (picker = p)).catch(() => { document.getElementById('vnPin').innerHTML = '<div class="muted small" style="padding:20px">Map could not load. The address will be looked up automatically.</div>'; });
    document.getElementById('vnFind').onclick = async () => {
      const f = document.getElementById('dirF');
      const venue = f.name.value.trim(), address = f.address.value.trim(), city = f.city.value.trim();
      if (!city && !address) return toast('Enter the address and city first', true);
      const btn = document.getElementById('vnFind'); btn.disabled = true; btn.textContent = 'Searching…';
      try {
        const { result } = await api(`/api/geocode?venue=${encodeURIComponent(venue)}&address=${encodeURIComponent(address)}&city=${encodeURIComponent(city)}`);
        if (picker) picker.setPoint(result.lat, result.lng, result.precision); else { geo = { lat: result.lat, lng: result.lng }; pinStatus(); }
      } catch (err) { toast(err.message || 'Address not found. Click the map to drop the pin.', true); }
      btn.disabled = false; btn.textContent = '📍 Find address on map';
    };
    document.getElementById('dirCancel').onclick = () => { form.classList.add('hidden'); form.innerHTML = ''; };
    document.getElementById('dirF').onsubmit = async (e) => {
      e.preventDefault(); const btn = document.getElementById('dirSave'); btn.disabled = true; btn.textContent = 'Saving…';
      const f = e.target;
      const body = { name: f.name.value, address: f.address.value, city: f.city.value, phone: f.phone.value, capacity: f.capacity.value, notes: f.notes.value,
        description: f.description.value, photoCredit: f.photoCredit.value, email: f.email.value, website: f.website.value, listed: f.listed.checked, imageUrl, gallery,
        socials: Object.fromEntries([...f.querySelectorAll('[data-soc]')].map((i) => [i.dataset.soc, i.value.trim()])) };
      if (geo && (!x || geo.lat !== x.lat || geo.lng !== x.lng)) { body.lat = geo.lat; body.lng = geo.lng; }
      try {
        const r = await api(x ? '/api/admin/venues/' + x.id : '/api/admin/venues', { method: x ? 'PUT' : 'POST', body });
        toast(x ? `Venue saved${r.eventsUpdated ? ` · ${r.eventsUpdated} event${r.eventsUpdated > 1 ? 's' : ''} updated` : ''}` : 'Venue added'); reload();
      } catch (err) { showErr('dirErr', err.message); btn.disabled = false; btn.textContent = x ? 'Save changes' : 'Add venue'; }
    };
  };
  document.getElementById('dirNew').onclick = () => open(null);
  { const ed = params.get('edit'); const hit = ed && venues.find((x) => x.id === ed); if (hit) open(hit); }
  body.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => open(venues.find((x) => x.id === b.dataset.edit))));
  body.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    const x = venues.find((y) => y.id === b.dataset.del);
    if (!confirm(`Remove "${x.name}" from the saved venues list? Events at this venue keep their address.`)) return;
    try { await api('/api/admin/venues/' + x.id, { method: 'DELETE' }); toast('Venue removed'); reload(); } catch (err) { toast(err.message, true); }
  }));
}

function usersTable(users, withActions = false) {
  if (!users.length) return '<div class="empty"><div class="big">👥</div><h3>No accounts found</h3></div>';
  return `<div class="table-wrap"><table><thead><tr><th>Name</th><th>Organizer</th><th>Role</th><th>Status</th><th>Joined</th><th>Purchases</th><th>Events</th><th></th></tr></thead><tbody>
    ${users.map((u) => `<tr>
      <td><a href="#/admin/user/${esc(u.id)}"><strong>${esc(u.name)}</strong></a><div class="muted small">${esc(u.email)}</div></td>
      <td>${u.organization ? `<strong>${esc(u.organization)}</strong>` : '<span class="muted">—</span>'}</td>
      <td>${rolePill(u.role)}</td><td>${statusPill(u)}</td>
      <td class="small">${esc(fmtDate(u.createdAt))}</td>
      <td class="small">${u.ticketsBought} tickets<div class="muted">${money(u.spent)}</div></td>
      <td class="small">${u.events}</td>
      <td><div class="actions"><a class="btn btn-ghost btn-sm" href="#/admin/user/${esc(u.id)}">Manage</a>
        ${withActions && u.id !== me.id ? `<button class="btn btn-sm ${u.suspended ? 'btn-green' : 'btn-danger'}" data-susp="${esc(u.id)}" data-v="${u.suspended ? '0' : '1'}">${u.suspended ? 'Reactivate' : 'Suspend'}</button>` : ''}</div></td>
    </tr>`).join('')}</tbody></table></div>`;
}
function bindUserQuick(after) {
  $app.querySelectorAll('[data-susp]').forEach((b) => (b.onclick = async () => {
    const susp = b.dataset.v === '1';
    if (susp && !confirm('Suspend this account? They will be logged out and unable to sign in.')) return;
    try { await api('/api/admin/users/' + b.dataset.susp, { method: 'PUT', body: { suspended: susp } }); toast(susp ? 'Account suspended' : 'Account reactivated'); after(); }
    catch (e) { toast(e.message, true); }
  }));
}

const roleSelect = (cur) => cur === 'scanner' ? '<select disabled title="Door scanner accounts are managed by their organizer (Door Scanner Staff)"><option>Door Scanner (managed by the organizer)</option></select>' : `<select name="role">${['user', 'organizer', 'admin'].map((r) => `<option value="${r}" ${r === cur ? 'selected' : ''}>${ROLE_LABEL[r]}${r === 'user' ? ' (ticket buyer)' : r === 'organizer' ? ' (can post events)' : ' (full control)'}</option>`).join('')}</select>`;

async function adminUserDetail(id) {
  adminShell('users', '<div class="loading">Loading…</div>');
  const { user: u, orders, events } = await api('/api/admin/users/' + encodeURIComponent(id));
  const self = u.id === me.id;
  // other organizer / admin accounts an event can be assigned to
  let orgOptions = '';
  if (events.length) {
    const [o1, o2] = await Promise.all([api('/api/admin/users?role=organizer'), api('/api/admin/users?role=admin')].map((p) => p.catch(() => ({ users: [] }))));
    orgOptions = [...o1.users, ...o2.users].filter((x) => x.id !== u.id && !x.suspended).sort((a, b) => (a.organization || a.name).localeCompare(b.organization || b.name))
      .map((x) => `<option value="${esc(x.id)}">${esc(x.organization || x.name)}${x.organization ? ` (${esc(x.name)})` : ''}${x.role === 'admin' ? ' · admin' : ''}</option>`).join('');
  }
  document.getElementById('adminBody').innerHTML = `
    <a href="#/admin/users" class="small">← All users</a>
    <div class="admin-user-head">
      <div class="avatar">${esc(u.name.trim()[0] || '?').toUpperCase()}</div>
      <div><h2 style="margin:0">${esc(u.name)} ${rolePill(u.role)} ${statusPill(u)}</h2>
        <div class="muted small">${esc(u.email)} · Joined ${esc(fmtDate(u.createdAt))} · Last login ${esc(u.lastLoginAt ? fmtShort(u.lastLoginAt) : 'never')}</div></div>
    </div>
    <div class="stats">
      <div class="stat"><div class="muted small">Orders</div><div class="num">${u.orders}</div></div>
      <div class="stat"><div class="muted small">Tickets bought</div><div class="num">${u.ticketsBought}</div></div>
      <div class="stat"><div class="muted small">Total spent</div><div class="num">${money(u.spent)}</div></div>
      <div class="stat"><div class="muted small">Events posted</div><div class="num">${u.events}</div></div>
    </div>
    <div class="form-card" style="margin-bottom:24px">
      <h3>Account details</h3>
      ${errBox('uErr')}
      <form id="uForm">
        <div class="row">
          <div class="field"><label>Full name</label><input name="name" required value="${esc(u.name)}" /></div>
          <div class="field"><label>Email</label><input name="email" type="email" required value="${esc(u.email)}" /></div>
        </div>
        <div class="row">
          <div class="field"><label>Account type</label>${roleSelect(u.role)}</div>
          <div class="field"><label>Organizer name <span class="muted small">(organizer accounts)</span></label><input name="organization" value="${esc(u.organization)}" /></div>
        </div>
        <div class="row"><div class="field"><label>Mobile number</label><input name="phone" type="tel" value="${esc(u.phone || '')}" placeholder="242-555-1234" /></div><div></div></div>
        <div class="row">
          <div class="field"><label>Set new password</label><input name="password" type="password" minlength="${minPw()}" autocomplete="new-password" placeholder="Leave blank to keep current" /></div>
          <div class="field"><label>Status</label><select name="suspended" ${self ? 'disabled' : ''}><option value="0" ${!u.suspended ? 'selected' : ''}>Active</option><option value="1" ${u.suspended ? 'selected' : ''}>Suspended (can't log in)</option></select></div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn btn-primary">Save changes</button>
          ${u.suspended ? '' : '<button type="button" class="btn btn-ghost" id="sendReset">📧 Send password reset link</button>'}
          <button type="button" class="btn btn-ghost" id="kickUser">🚪 ${self ? 'Log out my other devices' : 'Log out of all devices'}</button>
          ${self ? '' : '<button type="button" class="btn btn-danger" id="delUser">Delete account</button>'}
        </div>
      </form>
    </div>
    <div class="section-head"><h2>Ticket orders</h2></div>
    ${ordersTable(orders)}
    ${events.length || u.role !== 'user' ? `<div class="section-head" style="margin-top:26px"><h2>Events posted</h2></div>
    ${events.length ? `<div class="table-wrap"><table><thead><tr><th>Event</th><th>Status</th><th>Sold</th><th>Revenue</th><th></th></tr></thead><tbody>${events.map((e) => `<tr><td><a href="#/event/${esc(e.id)}"><strong>${esc(e.title)}</strong></a><div class="muted small">${esc(fmtShort(e.startsAt))}</div></td><td><span class="badge ${esc(e.status)}">${esc(e.status)}</span></td><td>${e.stats.sold} / ${e.stats.capacity}</td><td>${money(e.stats.revenue)}</td><td><div class="actions"><a class="btn btn-ghost btn-sm" href="#/edit/${esc(e.id)}">Edit</a><a class="btn btn-ghost btn-sm" href="#/attendees/${esc(e.id)}">Attendees</a></div>${orgOptions ? `<div class="assign-row"><select data-assign-sel="${esc(e.id)}" aria-label="Assign ${esc(e.title)} to another organizer"><option value="">Assign to organizer…</option>${orgOptions}</select><button type="button" class="btn btn-blue btn-sm" data-assign="${esc(e.id)}" data-title="${esc(e.title)}" data-series="${e.seriesId ? 1 : ''}">Assign</button></div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><h3>No events yet</h3></div>'}` : ''}`;
  document.querySelectorAll('[data-assign]').forEach((b) => (b.onclick = async () => {
    const sel = document.querySelector(`[data-assign-sel="${b.dataset.assign}"]`);
    if (!sel.value) { toast('Choose an organizer first', true); sel.focus(); return; }
    const who = sel.options[sel.selectedIndex].text;
    if (!confirm(`Assign "${b.dataset.title}" to ${who}?${b.dataset.series ? '\n\nAll dates of this recurring event move together.' : ''}\n\nThey will manage the event, its sales and check-in from now on.`)) return;
    b.disabled = true;
    try { const r = await api('/api/admin/events/' + encodeURIComponent(b.dataset.assign) + '/assign', { method: 'POST', body: { organizerId: sel.value } }); toast(`Event assigned to ${r.organizer.name}${r.moved > 1 ? ` (${r.moved} dates)` : ''}`); adminUserDetail(id); }
    catch (err) { toast(err.message, true); b.disabled = false; }
  }));
  bindRefunds(() => adminUserDetail(id));
  document.getElementById('uForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const body = { name: f.name, email: f.email, role: f.role, organization: f.organization, phone: f.phone };
    if (!self) body.suspended = f.suspended === '1';
    if (f.password) body.password = f.password;
    try {
      const r = await api('/api/admin/users/' + u.id, { method: 'PUT', body });
      if (self) { me = { ...me, ...r.user }; renderNav(); }
      toast('Account updated'); adminUserDetail(id);
    } catch (err) { showErr('uErr', err.message); }
  };
  const sr = document.getElementById('sendReset');
  if (sr) sr.onclick = async () => {
    if (!confirm(`Email ${u.name} a link to choose a new password?`)) return;
    try { const r = await api('/api/admin/users/' + u.id + '/send-reset', { method: 'POST' }); toast(`Reset link sent to ${r.email}${r.valid ? ` (works for ${r.valid})` : ''}`); }
    catch (err) { toast(err.message, true); }
  };
  document.getElementById('kickUser').onclick = async () => {
    if (!confirm(self ? 'Log out your account on every other device?' : `Log ${u.name} out on every device?`)) return;
    try { await api('/api/admin/users/' + u.id + '/logout', { method: 'POST' }); toast(self ? 'Your other devices are logged out' : `${u.name} is logged out everywhere`); }
    catch (err) { toast(err.message, true); }
  };
  const del = document.getElementById('delUser');
  if (del) del.onclick = async () => {
    if (!confirm(`Permanently delete ${u.name}'s account?`)) return;
    try { await api('/api/admin/users/' + u.id, { method: 'DELETE' }); toast('Account deleted'); go('#/admin/users'); }
    catch (err) { showErr('uErr', err.message); }
  };
}

function adminNewUser() {
  adminShell('users', `
    <a href="#/admin/users" class="small">← All users</a>
    <div class="form-card" style="max-width:640px;margin-top:12px">
      <h2>Add a user</h2>
      <p class="muted small">Create an attendee, organizer or another administrator account.</p>
      ${errBox('nErr')}
      <form id="nForm">
        <div class="row"><div class="field"><label>Full name</label><input name="name" required /></div>
        <div class="field"><label>Email</label><input name="email" type="email" required /></div></div>
        <div class="row"><div class="field"><label>Account type</label>${roleSelect('user')}</div>
        <div class="field"><label>Organizer name <span class="muted small">(organizer accounts)</span></label><input name="organization" /></div></div>
        <div class="field"><label>Mobile number (optional)</label><input name="phone" type="tel" placeholder="242-555-1234" /></div>
        <div class="field"><label>Temporary password</label><input name="password" type="password" minlength="${minPw()}" required autocomplete="new-password" /></div>
        <button class="btn btn-primary">Create account</button>
      </form>
    </div>`);
  document.getElementById('nForm').onsubmit = async (e) => {
    e.preventDefault();
    try { const { user } = await api('/api/admin/users', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Account created'); go('#/admin/user/' + user.id); }
    catch (err) { showErr('nErr', err.message); }
  };
}

// ---------- maps & weather settings (admin) ----------
// same rule as the servers: Google's test keys only run on a test computer
const tjLocalHost = (h) => /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0|[^.]+|.+\.(local|test|localhost))$/i.test(String(h || ''));
function captchaSettingsHtml(settings) {
  const c = { ...settings.captcha };
  c.testKeysOff = !!c.testKeys && !tjLocalHost(location.hostname);
  const chk = (name, on, label) => `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''} /> ${label}</label>`;
  return `
  <div class="form-card" style="max-width:820px;margin-top:20px">
    <h3>🤖 Google reCAPTCHA (spam & bot protection) ${!c.enabled ? '<span class="badge draft">Off</span>' : c.testKeysOff ? '<span class="badge draft">Not protecting yet</span>' : c.testKeys ? '<span class="badge draft">Test keys</span>' : '<span class="badge published">Protected</span>'}</h3>
    <p class="muted small">Adds the "I'm not a robot" checkbox. The server double-checks every answer with Google, so bots can't skip it.</p>
    ${c.enabled && c.testKeysOff ? `<div class="notice"><strong>The robot check is hidden from visitors</strong> because it still uses Google's public <strong>test keys</strong>. On a real website those keys show a red "for testing purposes only" warning inside the box and stop no one. Add your own free keys to switch it on:<ol class="small" style="margin:8px 0 0;padding-left:20px;line-height:1.6"><li>Open <a href="https://www.google.com/recaptcha/admin/create" target="_blank" rel="noopener">google.com/recaptcha/admin/create</a> and sign in with Google.</li><li>Pick <b>reCAPTCHA v2</b> → <b>"I'm not a robot" Checkbox</b>, and add your domain <b>${esc(location.hostname.replace(/^www\./, ''))}</b>.</li><li>Copy the <b>Site key</b> and <b>Secret key</b> into the boxes below and press <b>Save reCAPTCHA settings</b>.</li></ol></div>` : c.testKeys ? `<div class="notice">You're using <strong>Google's test keys</strong>. They only work on a test computer (they always pass and show a red "for testing purposes only" note), so on your real website the robot check stays hidden until you add your own free keys from <strong>google.com/recaptcha/admin</strong> (reCAPTCHA v2, "I'm not a robot" Checkbox).</div>` : ''}
    ${errBox('cErr')}
    <form id="cf">
      <div class="checks">${chk('enabled', c.enabled, '<strong>reCAPTCHA on</strong>')}${chk('protectRegister', c.protectRegister, 'Registration (attendees & organizers)')}${chk('protectCheckout', c.protectCheckout, 'Ticket checkout')}</div>
      <div class="row" style="margin-top:10px">
        <div class="field"><label>Site key</label><input name="siteKey" value="${esc(c.siteKey)}" autocomplete="off" /></div>
        <div class="field"><label>Secret key</label><input name="secretKey" value="${esc(c.secretKey)}" autocomplete="off" /></div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn-primary">Save reCAPTCHA settings</button>
        ${c.testKeys ? '' : '<button type="button" class="btn btn-ghost" id="capTest">Switch back to test keys</button>'}
        <a class="btn btn-ghost" href="#/register" target="_blank">Preview registration page ↗</a>
      </div>
    </form>
  </div>`;
}
function bindCaptchaSettings() {
  const f = document.getElementById('cf');
  if (!f) return;
  const save = async (extra) => {
    try {
      const body = { enabled: f.enabled.checked, protectRegister: f.protectRegister.checked, protectCheckout: f.protectCheckout.checked, siteKey: f.siteKey.value.trim(), secretKey: f.secretKey.value.trim(), ...extra };
      await api('/api/admin/captcha', { method: 'PUT', body });
      META = { ...META, ...(await api('/api/meta')) };
      toast('reCAPTCHA settings saved');
      pageAdmin('settings', null, new URLSearchParams());
    } catch (err) { showErr('cErr', err.message); }
  };
  f.onsubmit = (e) => { e.preventDefault(); save({}); };
  const t = document.getElementById('capTest'); if (t) t.onclick = () => save({ useTestKeys: true });
}

function mapsSettingsHtml(settings) {
  const m = settings.maps;
  return `
  <div class="form-card" style="max-width:820px;margin-top:20px">
    <h3>🗺️ Maps & weather</h3>
    <p class="muted small">Every event page already shows a <strong>Google Map close-up</strong> of the venue with directions. The front-page map of all events uses OpenStreetMap until you add a Google Maps API key, then it switches to Google Maps automatically.</p>
    ${errBox('mErr')}
    <form id="mf">
      <div class="row">
        <div class="field"><label>Google Maps API key <span class="muted small">(optional)</span></label><input name="googleMapsKey" value="${esc(m.googleMapsKey)}" placeholder="AIza..." autocomplete="off" /><span class="muted small">Google Cloud → enable "Maps JavaScript API" → create a key restricted to ticketjunkies.com.</span></div>
        <div class="field"><label>Country (helps address lookup)</label><input name="country" value="${esc(m.country)}" /></div>
      </div>
      <div class="row">
        <div class="field"><label>Front-page weather location</label><input name="weatherPlace" value="${esc(m.weatherPlace)}" placeholder="Nassau, Bahamas" /><span class="muted small">Also the default center of the map.</span></div>
        <div></div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn-primary">Save map & weather settings</button>
        <button type="button" class="btn btn-ghost" id="locateAll">📍 Locate events missing a map pin</button>
      </div>
    </form>
  </div>`;
}
function bindMapsSettings() {
  const f = document.getElementById('mf');
  if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/admin/maps', { method: 'PUT', body: Object.fromEntries(new FormData(f)) });
      const m = r.settings.maps;
      META.maps = { googleMapsKey: m.googleMapsKey, center: { lat: m.weatherLat, lng: m.weatherLng } };
      META.weatherPlace = { name: m.weatherPlace, lat: m.weatherLat, lng: m.weatherLng };
      toast('Map & weather settings saved');
    } catch (err) { showErr('mErr', err.message); }
  };
  document.getElementById('locateAll').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Locating…';
    try { const r = await api('/api/admin/maps/locate-all', { method: 'POST' }); toast(r.checked ? `Located ${r.located} of ${r.checked} events` : 'All events already have a map pin'); }
    catch (err) { toast(err.message, true); }
    e.target.disabled = false; e.target.textContent = '📍 Locate events missing a map pin';
  };
}

// ---------- log in & security settings (admin) ----------
const HOURS_LIST = [[1, '1 hour'], [4, '4 hours'], [8, '8 hours'], [12, '12 hours'], [24, '1 day'], [72, '3 days'], [168, '1 week'], [336, '2 weeks'], [720, '30 days'], [2160, '90 days']];
const IDLE_LIST = [[0, 'Never (off)'], [5, '5 minutes'], [10, '10 minutes'], [15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours']];
const TRIES_LIST = [[0, 'Off (no limit)'], [3, '3 wrong tries'], [5, '5 wrong tries'], [10, '10 wrong tries']];
const LOCK_LIST = [[5, '5 minutes'], [15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [1440, '1 day']];
const RESET_LIST = [[15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [1440, '1 day']];
const PWLEN_LIST = [[8, '8 characters'], [10, '10 characters'], [12, '12 characters'], [16, '16 characters']];
function securitySettingsHtml(settings) {
  const s = settings.security;
  const opt = (list, v) => { const l = list.some(([k]) => k === v) ? list : [...list, [v, String(v)]]; return l.map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`).join(''); };
  const wp = !!window.TJ_CONFIG;
  return `
  <div class="form-card" style="max-width:820px;margin-top:20px">
    <h3>🔐 Log in & security</h3>
    <p class="muted small">Control how long people stay logged in, when they're logged out automatically, and how passwords are reset.${wp ? ' New time limits apply the next time someone logs in.' : ''}</p>
    ${errBox('secErr')}
    <form id="secForm">
      <h4 class="sec-sub">⏱️ Log-in timer</h4>
      <div class="row">
        <div class="field"><label>Keep people logged in for</label><select name="sessionHours">${opt(HOURS_LIST, s.sessionHours)}</select><span class="muted small">Attendees and organizers. After this they must log in again.</span></div>
        <div class="field"><label>Keep administrators logged in for</label><select name="adminSessionHours">${opt(HOURS_LIST, s.adminSessionHours)}</select><span class="muted small">A shorter time keeps the Admin Panel safer.</span></div>
      </div>
      <div class="row">
        <div class="field"><label>Log out automatically after no activity</label><select name="idleMinutes">${opt(IDLE_LIST, s.idleMinutes)}</select><span class="muted small">A 1-minute warning shows first, so people can stay logged in.</span></div>
        <div></div>
      </div>
      <h4 class="sec-sub">🚫 Wrong passwords</h4>
      <div class="row">
        <div class="field"><label>Lock the log-in after</label><select name="maxAttempts">${opt(TRIES_LIST, s.maxAttempts)}</select></div>
        <div class="field"><label>Lock it for</label><select name="lockMinutes">${opt(LOCK_LIST, s.lockMinutes)}</select><span class="muted small">Stops people guessing passwords.</span></div>
      </div>
      <h4 class="sec-sub">🔑 Passwords</h4>
      <label class="check"><input type="checkbox" name="allowReset" ${s.allowReset ? 'checked' : ''} /> Show "Forgot your password?" so people can reset it by email</label>
      <div class="row" style="margin-top:10px">
        <div class="field"><label>Reset link works for</label><select name="resetMinutes">${opt(RESET_LIST, s.resetMinutes)}</select></div>
        <div class="field"><label>Shortest password allowed</label><select name="minPassword">${opt(PWLEN_LIST, s.minPassword)}</select><span class="muted small">For new accounts and password changes.</span></div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn-primary">Save log-in settings</button>
        <button type="button" class="btn btn-danger" id="kickAll">🚪 Log everyone else out now</button>
      </div>
      <p class="muted small" style="margin-top:10px">To reset one person's password, open <a href="#/admin/users">Users</a>, pick the person and use <strong>Send password reset link</strong> or <strong>Set new password</strong>.</p>
    </form>
  </div>`;
}
function bindSecuritySettings() {
  const f = document.getElementById('secForm');
  if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const n = (k) => Number(f.elements.namedItem(k).value);
    const body = { sessionHours: n('sessionHours'), adminSessionHours: n('adminSessionHours'), idleMinutes: n('idleMinutes'), maxAttempts: n('maxAttempts'), lockMinutes: n('lockMinutes'), resetMinutes: n('resetMinutes'), minPassword: n('minPassword'), allowReset: f.elements.namedItem('allowReset').checked };
    try {
      const r = await api('/api/admin/security', { method: 'PUT', body });
      const s = r.settings.security;
      META.security = { idleMinutes: s.idleMinutes, allowReset: s.allowReset, minPassword: s.minPassword };
      toast('Log-in settings saved');
    } catch (err) { showErr('secErr', err.message); }
  };
  document.getElementById('kickAll').onclick = async () => {
    if (!confirm('Log out everyone on every device, except you on this one? They will need to log in again.')) return;
    try { const r = await api('/api/admin/logout-everyone', { method: 'POST' }); toast(r.count ? `Logged out ${r.count} ${r.count === 1 ? 'person' : 'people'}` : 'Everyone else is logged out'); }
    catch (err) { toast(err.message, true); }
  };
}

// ---------- automatic log-out after no activity ----------
(function idleLogout() {
  const KEY = 'tj_last_active';
  let last = Date.now(), wrote = 0, warned = false;
  const shared = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
  const hideWarn = () => { warned = false; const w = document.getElementById('idleWarn'); if (w) w.remove(); };
  const bump = () => {
    last = Date.now();
    if (last - wrote > 5000) { wrote = last; try { localStorage.setItem(KEY, String(last)); } catch {} }
    if (warned) hideWarn();
  };
  ['pointerdown', 'keydown', 'scroll', 'touchstart', 'mousemove', 'wheel'].forEach((ev) => window.addEventListener(ev, bump, { passive: true, capture: true }));
  setInterval(async () => {
    const mins = META.security && META.security.idleMinutes;
    if (!me || !mins || TJ_EDITING) { if (warned) hideWarn(); return; }
    const left = mins * 60000 - (Date.now() - Math.max(last, shared()));
    if (left <= 0) {
      hideWarn();
      try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
      me = null; renderNav();
      const back = location.hash && !/^#\/(login|reset|forgot)/.test(location.hash) ? '&next=' + encodeURIComponent(tjCurrentRoute()) : '';
      go('#/login?reason=idle' + back);
      if (window.TJ_CONFIG && typeof tjRouteUrl === 'function') location.href = tjRouteUrl('#/login?reason=idle' + back);
      return;
    }
    if (left <= 60000 && !warned) {
      warned = true;
      const w = document.createElement('div');
      w.id = 'idleWarn'; w.className = 'tj-root idle-warn'; w.setAttribute('role', 'alertdialog');
      w.innerHTML = '<div class="idle-box"><strong>⏳ Still there?</strong><span>You\'ll be logged out in 1 minute because there has been no activity.</span><button type="button" class="btn btn-primary btn-sm">Stay logged in</button></div>';
      w.querySelector('button').onclick = () => { bump(); api('/api/auth/me').catch(() => {}); };
      document.body.appendChild(w);
    }
  }, 5000);
})();

// ---------- preloader settings (admin) ----------
const PRE_ICON_LIST = [['logo', 'TicketJunkies'], ['ticket', 'Ticket'], ['vinyl', 'Vinyl record'], ['ring', 'Ring'], ['music', 'Music'], ['star', 'Star'], ['bolt', 'Lightning'], ['heart', 'Heart']];
const PRE_ANIM_LIST = [['spin', '🔄 Spin'], ['pulse', '💓 Pulse (grow & shrink)'], ['rumble', '📳 Rumble (shake)'], ['flash', '⚡ Flash (blink)'], ['bounce', '🏀 Bounce'], ['flip', '🪙 Flip'], ['still', '⏸️ Stand still']];
const PRE_SPEED_LIST = [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']];
const PRE_BG_LIST = [['page', 'Cover the page while it loads'], ['dim', 'See-through dim'], ['clear', 'Icon only (no background)']];
// ---------- Flyer slider (bottom of every event page; Admin → Settings → Flyer slider) ----------
const SLIDER_DEFAULTS = { enabled: true, source: 'featured', seconds: 5, autoplay: true, playButton: true, arrows: true, dots: true, showInfo: true, title: 'Featured Events', limit: 12, fit: 'auto', height: 520, width: 100, pastCount: 4 };
// fit: auto = full width, height follows the flyer (nothing cut off) · fill = fills the slider edge to edge · whole = whole flyer in the middle, blurred sides
const sliderLook = (cfg) => {
  const fit = ['auto', 'fill', 'whole'].includes(cfg.fit) ? cfg.fit : 'auto';
  const h = Math.min(900, Math.max(250, Number(cfg.height) || 520));
  const w = Math.min(100, Math.max(50, Number(cfg.width) || 100));
  return { fit, h, w };
};
const sliderCfg = () => ({ ...SLIDER_DEFAULTS, ...(META.slider || {}) });
function flyerSliderHtml(slides, cfg) {
  const n = slides.length;
  const look = sliderLook(cfg);
  const lazy = (i) => (i && look.fit !== 'auto' ? 'loading="lazy"' : '');
  return `<section class="fs fit-${look.fit}" style="--fs-h:${look.h}px;--fs-w:${look.w}%" aria-roledescription="carousel" aria-label="${esc(cfg.title || 'Featured events')}">
    ${cfg.title ? `<h2 class="fs-title">${esc(cfg.title)}</h2>` : ''}
    <div class="fs-stage">
      <div class="fs-track" aria-live="off">
        ${slides.map((s, i) => `<a class="fs-slide" href="#/event/${esc(s.id)}" role="group" aria-roledescription="slide" aria-label="${i + 1} of ${n}: ${esc(s.title)}" ${i ? 'tabindex="-1"' : ''}>
          ${look.fit === 'whole' ? `<img class="fs-bg" src="${esc(s.imageUrl)}" alt="" aria-hidden="true" ${lazy(i)} decoding="async" />` : ''}
          <img class="fs-img" src="${esc(s.imageUrl)}" alt="${esc(s.title)} flyer" ${lazy(i)} decoding="async" />
          ${cfg.showInfo ? `<span class="fs-info"><span class="fs-date">${esc(fmtShort(s.startsAt))}</span><strong>${esc(s.title)}</strong><span class="fs-where">${esc([s.venue, s.city].filter(Boolean).join(', '))}</span><span class="fs-cta">Get tickets →</span></span>` : ''}
        </a>`).join('')}
      </div>
      ${n > 1 && cfg.arrows ? `<button type="button" class="fs-arrow fs-prev" aria-label="Previous flyer">‹</button><button type="button" class="fs-arrow fs-next" aria-label="Next flyer">›</button>` : ''}
      ${n > 1 && cfg.playButton ? `<button type="button" class="fs-play" aria-label="Pause slideshow" title="Pause"><span class="fs-ico-pause" aria-hidden="true">❚❚</span><span class="fs-ico-play" aria-hidden="true">▶</span></button>` : ''}
      ${n > 1 && cfg.autoplay ? '<span class="fs-progress" aria-hidden="true"><i></i></span>' : ''}
    </div>
    ${n > 1 && cfg.dots ? `<div class="fs-dots" role="tablist" aria-label="Choose a flyer">${slides.map((s, i) => `<button type="button" role="tab" aria-label="Show ${esc(s.title)}" data-i="${i}"></button>`).join('')}</div>` : ''}
  </section>`;
}
function bindFlyerSlider(root, cfg) {
  const sec = root.querySelector('.fs'); if (!sec) return;
  const track = sec.querySelector('.fs-track'), slides = [...sec.querySelectorAll('.fs-slide')], dots = [...sec.querySelectorAll('.fs-dots button')];
  const bar = sec.querySelector('.fs-progress i'), playBtn = sec.querySelector('.fs-play');
  const n = slides.length, ms = Math.max(2, Number(cfg.seconds) || 5) * 1000;
  const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let i = 0, timer = null, playing = n > 1 && cfg.autoplay, hold = false;
  const show = (k) => {
    i = (k + n) % n;
    track.style.transform = `translateX(-${i * 100}%)`;
    slides.forEach((s, j) => { s.tabIndex = j === i ? 0 : -1; s.setAttribute('aria-hidden', j === i ? 'false' : 'true'); });
    dots.forEach((d, j) => d.setAttribute('aria-selected', j === i ? 'true' : 'false'));
    fitStage();
    restartBar();
  };
  const stage = sec.querySelector('.fs-stage');
  const fitStage = () => {
    if (!sec.classList.contains('fit-auto') || !sec.isConnected) return;
    const h = slides[i] && slides[i].offsetHeight;
    if (h) stage.style.height = h + 'px';
  };
  slides.forEach((s) => s.querySelector('.fs-img')?.addEventListener('load', fitStage));
  window.addEventListener('resize', fitStage, { passive: true });
  const restartBar = () => {
    if (!bar) return;
    bar.style.transition = 'none'; bar.style.width = '0';
    if (!playing || hold) return;
    void bar.offsetWidth; bar.style.transition = `width ${ms}ms linear`; bar.style.width = '100%';
  };
  const stop = () => { clearInterval(timer); timer = null; };
  const start = () => {
    stop();
    if (!playing || hold || n < 2) { restartBar(); return; }
    restartBar();
    timer = setInterval(() => { if (!sec.isConnected) { stop(); return; } if (!document.hidden) show(i + 1); }, ms);
  };
  const setPlaying = (p) => {
    playing = p;
    sec.classList.toggle('paused', !p);
    if (playBtn) { playBtn.setAttribute('aria-label', p ? 'Pause slideshow' : 'Play slideshow'); playBtn.title = p ? 'Pause' : 'Play'; }
    start();
  };
  sec.querySelector('.fs-prev')?.addEventListener('click', () => { show(i - 1); start(); });
  sec.querySelector('.fs-next')?.addEventListener('click', () => { show(i + 1); start(); });
  dots.forEach((d) => d.addEventListener('click', () => { show(Number(d.dataset.i)); start(); }));
  playBtn?.addEventListener('click', () => setPlaying(!playing));
  // pause while the mouse is over it or it has keyboard focus
  sec.addEventListener('mouseenter', () => { hold = true; start(); });
  sec.addEventListener('mouseleave', () => { hold = false; start(); });
  sec.addEventListener('focusin', () => { hold = true; start(); });
  sec.addEventListener('focusout', (e) => { if (!sec.contains(e.relatedTarget)) { hold = false; start(); } });
  sec.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') { show(i - 1); start(); } if (e.key === 'ArrowRight') { show(i + 1); start(); } });
  // swipe on phones
  let x0 = null, moved = false;
  track.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; moved = false; hold = true; stop(); }, { passive: true });
  track.addEventListener('touchmove', (e) => { if (x0 !== null && Math.abs(e.touches[0].clientX - x0) > 10) moved = true; }, { passive: true });
  track.addEventListener('touchend', (e) => {
    const dx = (e.changedTouches[0]?.clientX ?? x0) - x0; x0 = null; hold = false;
    if (moved && Math.abs(dx) > 40) show(i + (dx < 0 ? 1 : -1));
    start();
  });
  track.addEventListener('click', (e) => { if (moved) { e.preventDefault(); moved = false; } }, true);
  if (calm && playing) setPlaying(false); else sec.classList.toggle('paused', !playing);
  show(0); start();
}
/**
 * Puts the slider in `el`. mode: 'page' (bottom of an event page: removed when switched off or empty),
 * 'preview' (Admin → Settings: tries settings before saving), 'widget' (the [tj_flyer_slider] shortcode / Elementor widget).
 * `over` = settings that replace the saved ones for this slider only.
 */
async function mountFlyerSlider(el, excludeId = '', over = null, mode = 'page') {
  if (!el) return;
  const cfg = { ...sliderCfg(), ...(over || {}) };
  if (mode === 'page' && !cfg.enabled) { el.remove(); return; }
  let slides = [];
  try { ({ slides } = await api(`/api/slider?exclude=${encodeURIComponent(excludeId)}${over ? `&source=${encodeURIComponent(cfg.source)}&limit=${encodeURIComponent(cfg.limit)}` : ''}`)); }
  catch { if (mode === 'page') el.remove(); return; }
  if (!el.isConnected) return;
  if (!slides.length) {
    if (mode === 'widget') { el.innerHTML = typeof TJ_EDITING !== 'undefined' && TJ_EDITING ? '<div class="fs-empty">🎞️ Flyer slider: no flyers to show yet. Feature events in Admin → Events, or set it to show all upcoming events.</div>' : ''; return; }
    if (mode === 'preview') el.innerHTML = `<div class="fs-empty">${cfg.source === 'featured' ? '⭐ No featured events with a flyer yet. Feature events in <a href="#/admin/events">Admin → Events</a> (★ Feature), or choose <strong>All upcoming events</strong>.' : 'No upcoming events with a flyer yet.'}</div>`;
    else el.remove();
    return;
  }
  el.innerHTML = flyerSliderHtml(slides, cfg);
  bindFlyerSlider(el, cfg);
}
/** Shortcode / Elementor options → slider settings (anything left out uses Admin → Settings → Flyer slider). */
function sliderWidgetCfg(o = {}) {
  const c = {};
  if (['featured', 'all'].includes(o.source)) c.source = o.source;
  const sec = Number(o.seconds); if (o.seconds !== undefined && o.seconds !== '' && sec >= 2 && sec <= 30) c.seconds = sec;
  const lim = Number(o.limit); if (o.limit !== undefined && o.limit !== '' && Number.isInteger(lim) && lim >= 1 && lim <= 30) c.limit = lim;
  if (['auto', 'fill', 'whole'].includes(o.fit)) c.fit = o.fit;
  const hh = Number(o.height); if (o.height !== undefined && o.height !== '' && hh >= 250 && hh <= 900) c.height = hh;
  const ww = Number(String(o.width ?? '').replace('%', '')); if (o.width !== undefined && o.width !== '' && ww >= 50 && ww <= 100) c.width = ww;
  if (typeof o.title === 'string') c.title = o.title;
  else if (o.title === false) c.title = '';
  const flag = (v) => (v === true || v === 'true' || v === 'yes' || v === '1' ? true : v === false || v === 'false' || v === 'no' || v === '0' ? false : undefined);
  for (const [a, b] of [['autoplay', 'autoplay'], ['play', 'playButton'], ['playbutton', 'playButton'], ['playButton', 'playButton'], ['arrows', 'arrows'], ['dots', 'dots'], ['info', 'showInfo'], ['showinfo', 'showInfo'], ['showInfo', 'showInfo']]) {
    const v = flag(o[a]); if (v !== undefined) c[b] = v;
  }
  return c;
}
const SLIDER_SHORTCODE = '[tj_flyer_slider]';

// ---------- Expired events (home page, under the flyer slider) ----------
// Ticket Generator (home page, under Upcoming Events): order real printed tickets with unique QR codes
const tgImg = (n) => (typeof TJ !== 'undefined' && TJ.assets ? TJ.assets + 'img/' : '/') + 'ticketgen/ticket-' + n + '.jpg';
// o (optional, from the "TJ Ticket Generator" Elementor widget): kicker, title, text, points [{i,t,d}], button, link, note, img1, img2, badge,
// showKicker / showNote / showBadge / showArt (false hides that part)
function ticketGenHtml(s, o) {
  s = s || pageSection('home', 'ticketgen');
  o = o || {};
  const pick = (k, d) => (typeof o[k] === 'string' && o[k].trim() ? o[k] : d);
  // title / text / button: the widget's wording wins once it is changed; left as it came, Admin → Settings → Page sections decides
  const def = (PAGE_SECTIONS.home || []).find((d) => d.k === 'ticketgen') || {};
  const sec = (k) => (typeof o[k] === 'string' && o[k].trim() && o[k] !== def[k] ? o[k] : s[k]);
  const pts = Array.isArray(o.points) && (o.points.length || o.noPoints) ? o.points.map((p) => [p.i || '', p.t || '', p.d || '']).filter((p) => p[1] || p[2])
    : [['🎨', 'Designed your way', 'Your flyer, colours and logo, or build it from scratch with the drag-and-drop Designer.'],
      ['🔳', 'A unique QR code on every ticket', 'No two tickets are the same, so every one can be checked.'],
      ['🛡️', 'Security protected', 'Each code scans once. Copies and fakes get caught at the door.'],
      ['📱', 'Scan with the TicketJunkies scanner', 'Check guests in from any phone with the free Ticket Scanner.']];
  const kicker = o.showKicker === false ? '' : pick('kicker', 'Real tickets · Your design · Zero fakes');
  const note = o.showNote === false ? '' : pick('note', "Free to set up. You'll add your event first, then design and order your tickets.");
  const badge = o.showBadge === false ? '' : pick('badge', '🔳 Unique QR on every ticket');
  const href = pick('link', '#/print');
  const art = o.showArt !== false;
  return `<section class="tg${art ? '' : ' tg-noart'}" aria-labelledby="tgTitle">
    <div class="tg-copy">
      ${kicker ? `<span class="tg-kicker">${esc(kicker)}</span>` : ''}
      <h2 id="tgTitle">${esc(sec('title'))}</h2>
      <p class="tg-lead">${esc(sec('text'))}</p>
      ${pts.length ? `<ul class="tg-pts">${pts.map(([i, t, d]) => `<li>${i ? `<span class="tg-ico" aria-hidden="true">${esc(i)}</span>` : ''}<div><strong>${esc(t)}</strong><span>${esc(d)}</span></div></li>`).join('')}</ul>` : ''}
      <div class="tg-cta"><a class="btn btn-primary tg-btn" href="${esc(href)}">${esc(sec('button'))}</a>${note ? `<span class="tg-note">${esc(note)}</span>` : ''}</div>
    </div>
    ${art ? `<div class="tg-art" aria-hidden="true">
      <img class="tg-t tg-t1" src="${esc(pick('img1', tgImg(1)))}" alt="" loading="lazy" decoding="async" width="1400" height="452" />
      <img class="tg-t tg-t2" src="${esc(pick('img2', tgImg(2)))}" alt="" loading="lazy" decoding="async" width="1400" height="452" />
      ${badge ? `<span class="tg-badge">${esc(badge)}</span>` : ''}
    </div>` : ''}
  </section>`;
}
// Seated events (home page, under the Ticket Generator): organizers can sell rows, tables, booths and skyboxes
const seatPromoImg = () => (typeof TJ !== 'undefined' && TJ.assets ? TJ.assets + 'img/' : '/') + 'seating/seat-map.jpg';
const SEAT_PROMO_POINTS = [['🪑', 'Rows & sections', 'Straight, curved or round rows, grouped into areas like VIP Front, Middle and Back.'],
  ['🍾', 'Tables & booths', 'Tables with chairs around them and bottle-service booths, each with its own name.'],
  ['🏟️', 'Skyboxes & special areas', 'Draw any shape, give it its own ticket type and price, or hold seats back.'],
  ['📱', 'Guests pick their seat', 'They tap a section, it pops out, they choose. The seat is printed on their ticket.']];
// o (optional, from the "TJ Seated Events" Elementor widget): kicker, title, text, points [{i,t,d}], button, link, note, img, badge, showKicker / showNote / showBadge / showArt
function seatPromoHtml(s, o) {
  s = s || pageSection('home', 'seating');
  o = o || {};
  const pick = (k, d) => (typeof o[k] === 'string' && o[k].trim() ? o[k] : d);
  const def = (PAGE_SECTIONS.home || []).find((d) => d.k === 'seating') || {};
  const sec = (k) => (typeof o[k] === 'string' && o[k].trim() && o[k] !== def[k] ? o[k] : s[k]);
  const pts = Array.isArray(o.points) && (o.points.length || o.noPoints) ? o.points.map((p) => [p.i || '', p.t || '', p.d || '']).filter((p) => p[1] || p[2]) : SEAT_PROMO_POINTS;
  const kicker = o.showKicker === false ? '' : pick('kicker', 'Rows · Tables · Booths · Skyboxes');
  const note = o.showNote === false ? '' : pick('note', 'Free to set up. Choose Assigned seating in step 3 of Create Event.');
  const badge = o.showBadge === false ? '' : pick('badge', '💺 Guests pick their exact seat');
  const org = typeof me !== 'undefined' && me && (me.role === 'organizer' || me.role === 'admin');
  const href = pick('link', org ? '#/create' : '#/register?role=organizer');
  const art = o.showArt !== false;
  return `<section class="tg tg-seat${art ? '' : ' tg-noart'}" aria-labelledby="seatpTitle">
    ${art ? `<div class="tg-art tg-seat-art" aria-hidden="true">
      <img class="tg-map" src="${esc(pick('img', seatPromoImg()))}" alt="" loading="lazy" decoding="async" width="1400" height="875" />
      ${badge ? `<span class="tg-badge">${esc(badge)}</span>` : ''}
    </div>` : ''}
    <div class="tg-copy">
      ${kicker ? `<span class="tg-kicker">${esc(kicker)}</span>` : ''}
      <h2 id="seatpTitle">${esc(sec('title'))}</h2>
      <p class="tg-lead">${esc(sec('text'))}</p>
      ${pts.length ? `<ul class="tg-pts">${pts.map(([i, t, d]) => `<li>${i ? `<span class="tg-ico" aria-hidden="true">${esc(i)}</span>` : ''}<div><strong>${esc(t)}</strong><span>${esc(d)}</span></div></li>`).join('')}</ul>` : ''}
      <div class="tg-cta"><a class="btn btn-primary tg-btn" href="${esc(href)}">${esc(sec('button'))}</a>${note ? `<span class="tg-note">${esc(note)}</span>` : ''}</div>
    </div>
  </section>`;
}
// Upcoming Events style switch (home page): Grid · Large · List, remembered in this browser
const EV_STYLES = [['grid', 'Grid', '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/></svg>'],
  ['large', 'Large', '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="3" y="3" width="18" height="11" rx="1.8"/><rect x="3" y="16.5" width="18" height="4.5" rx="1.5"/></svg>'],
  ['list', 'List', '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="3" y="4" width="6" height="5" rx="1.2"/><rect x="11" y="5" width="10" height="3" rx="1.2"/><rect x="3" y="15" width="6" height="5" rx="1.2"/><rect x="11" y="16" width="10" height="3" rx="1.2"/></svg>']];
const evStyle = () => { let v = ''; try { v = localStorage.getItem('tj_ev_style') || ''; } catch {} return EV_STYLES.some((x) => x[0] === v) ? v : 'grid'; };
const evStyleHtml = () => `<div class="ev-style" role="group" aria-label="Choose how events are shown"><span class="ev-style-l">Style</span>${EV_STYLES.map(([k, l, ic]) => `<button type="button" class="${k === evStyle() ? 'on' : ''}" data-evstyle="${k}" aria-pressed="${k === evStyle()}" title="${l} view">${ic}<span>${l}</span></button>`).join('')}</div>`;
/** Applies a style to an events grid (a fixed column count set on a WordPress widget only applies to Grid). */
function setEvStyle(g, k) {
  if (!g) return;
  EV_STYLES.forEach(([x]) => g.classList.remove('ev-view-' + x)); g.classList.add('ev-view-' + k);
  if (g.dataset.cols) g.style.gridTemplateColumns = k === 'grid' ? `repeat(${g.dataset.cols},minmax(0,1fr))` : '';
}
function wireEvStyle(root, grid) {
  root.querySelectorAll('[data-evstyle]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.evstyle;
    try { localStorage.setItem('tj_ev_style', k); } catch {}
    setEvStyle(grid || document.getElementById('grid'), k);
    b.parentElement.querySelectorAll('button').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
  }));
}
// Events that already ended, most recent first: flyer, date, venue, who presented it and what it was about. No ticket sales.
const peDate = (iso) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' });
function pastEventCard(e) {
  const href = e.url || '#/event/' + e.id;
  const who = (e.organizers || []).filter(Boolean);
  const where = [e.venue, e.city].filter(Boolean).join(', ');
  return `<article class="pe-card">
    <a class="pe-img" href="${esc(href)}">${cover(e)}<span class="pe-badge">Event ended</span></a>
    <div class="pe-body">
      <div class="pe-date">📅 ${esc(peDate(e.startsAt))}${e.sessionLabel ? ' · ' + esc(e.sessionLabel) : ''}</div>
      <h3><a href="${esc(href)}">${esc(e.title)}</a></h3>
      ${who.length ? `<div class="pe-meta">🎤 Presented by <strong>${who.map(esc).join(', ')}</strong></div>` : ''}
      ${where ? `<div class="pe-meta">📍 ${esc(where)}</div>` : ''}
      ${e.category ? `<div><span class="tag">${esc(e.category)}</span></div>` : ''}
      ${e.description ? `<p class="pe-desc">${esc(e.description)}</p><button type="button" class="pe-more" hidden>Read more</button>` : ''}
    </div>
  </article>`;
}
/** How many expired events scroll in the home page band (Admin → Settings → Expired events slider). */
const pastCount = (n) => { const v = Number(n || (typeof META !== 'undefined' && META && META.slider && META.slider.pastCount) || 4); return Math.min(10, Math.max(2, Number.isInteger(v) ? v : 4)); };
/** Fills `el` with the Expired events section: the most recent ones slide left to right in an endless loop (removed when there are none). */
async function mountPastEvents(el, title, count) {
  if (!el) return;
  let events = [];
  try { ({ events } = await api('/api/past-events')); } catch { el.remove(); return; }
  if (!el.isConnected) return;
  if (!events.length) { el.remove(); return; }
  const list = events.slice(0, pastCount(count));
  el.innerHTML = `<section class="pe" aria-label="Expired events">
    <div class="section-head"><h2>${esc(title || pageSection('home', 'past').title)}</h2><span class="muted small">${list.length} recent event${list.length === 1 ? '' : 's'} that already happened</span></div>
    <div class="pe-marquee" tabindex="0" aria-label="Expired events, moving. Hover or focus to pause."><div class="pe-track"></div></div>
  </section>`;
  const box = el.querySelector('.pe-marquee'), track = el.querySelector('.pe-track');
  const set = list.map(pastEventCard).join('');
  // enough copies to always fill the row, then the whole thing twice so it can loop without a jump
  const build = () => {
    const w = Math.max(box.clientWidth, 320);
    track.innerHTML = '<div class="pe-group">' + set + '</div>';
    const g = track.firstChild;
    const reps = Math.max(1, Math.ceil(w / Math.max(1, g.scrollWidth)));
    g.innerHTML = set.repeat(reps);
    track.insertAdjacentHTML('beforeend', '<div class="pe-group" aria-hidden="true">' + g.innerHTML + '</div>');
    track.lastChild.querySelectorAll('a, button').forEach((x) => x.setAttribute('tabindex', '-1'));
    g.querySelectorAll('.pe-card').forEach((c, i) => { if (i >= list.length) { c.setAttribute('aria-hidden', 'true'); c.querySelectorAll('a, button').forEach((x) => x.setAttribute('tabindex', '-1')); } });
    // same speed whatever the number of cards: about 60 px a second
    track.style.setProperty('--pe-dur', Math.max(12, Math.round(g.scrollWidth / 60)) + 's');
    if (typeof tjFixLinks === 'function') tjFixLinks(track);
    track.querySelectorAll('.pe-desc').forEach((p) => { const b = p.nextElementSibling; if (b) b.remove(); });
  };
  build();
  let lastW = box.clientWidth, t = null;
  window.addEventListener('resize', () => { if (!el.isConnected) return; clearTimeout(t); t = setTimeout(() => { if (Math.abs(box.clientWidth - lastW) > 40) { lastW = box.clientWidth; build(); } }, 300); }, { passive: true });
  // images change the card widths once they load
  track.querySelectorAll('img').forEach((im) => { if (!im.complete) im.addEventListener('load', () => { clearTimeout(t); t = setTimeout(() => { const d = track.firstChild; if (d) track.style.setProperty('--pe-dur', Math.max(12, Math.round(d.scrollWidth / 60)) + 's'); }, 200); }, { once: true }); });
}
// ---------- Venues (Admin → Venues · "Venues" section on the home page · #/venue/<id>) ----------
const VENUE_SOCIALS = [['instagram', 'Instagram', 'https://instagram.com/'], ['facebook', 'Facebook', 'https://facebook.com/'], ['x', 'X (Twitter)', 'https://x.com/'], ['tiktok', 'TikTok', 'https://www.tiktok.com/@'], ['youtube', 'YouTube', 'https://www.youtube.com/@']];
/** A handle ("@clubvelocity") or a full link → the profile link. */
function venueSocialUrl(kind, v) {
  v = String(v || '').trim(); if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  if (/^(www\.)?[\w-]+\.[a-z]{2,}\//i.test(v)) return 'https://' + v;
  const base = (VENUE_SOCIALS.find((s) => s[0] === kind) || [])[2] || '';
  return base + v.replace(/^@/, '');
}
const venueHref = (v) => '#/venue/' + encodeURIComponent(v.id);
// Venues without a photo show a stage photo instead of an empty box
const VENUE_DEFAULT_IMG = typeof TJ !== 'undefined' && TJ.assets ? TJ.assets + 'seed/venues/default.jpg' : '/venues/default.jpg';
const VENUE_DEFAULT_CREDIT = "Photo: PinkBeachPlanet, CC BY-SA 4.0 (Wikimedia Commons)";
const venueImg = (v) => v.imageUrl || VENUE_DEFAULT_IMG;
function venueCard(v) {
  return `<a class="vn-card" href="${esc(venueHref(v))}">
    <span class="vn-img"><img src="${esc(venueImg(v))}" alt="${esc(v.name)}" loading="lazy" /></span>
    <span class="vn-body">
      <span class="vn-name">${esc(v.name)}</span>
      ${v.city || v.address ? `<span class="vn-meta">📍 ${esc(v.city || v.address)}</span>` : ''}
      ${v.upcoming ? `<span class="vn-up">${v.upcoming} upcoming event${v.upcoming === 1 ? '' : 's'}</span>` : ''}
    </span>
  </a>`;
}
const VN_STEP = 3;
/** Fills `el` with the Venues section (removed when no venues are shown on the site). */
/** New random order every time (Fisher–Yates). Runs in the visitor's browser, so page caching can't freeze one order. */
function shuffledCopy(list) { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
async function mountVenues(el, title) {
  if (!el) return;
  let venues = [];
  try { ({ venues } = await api('/api/venues')); } catch { el.remove(); return; }
  if (!el.isConnected) return;
  if (!venues.length) { el.remove(); return; }
  venues = shuffledCopy(venues); // a different order on every visit
  let shown = 0;
  el.innerHTML = `<section class="vn" aria-label="Venues">
    <div class="section-head"><h2>${esc(title || pageSection('home', 'venues').title)}</h2><span class="muted small">${venues.length} venue${venues.length === 1 ? '' : 's'}</span></div>
    <div class="vn-grid"></div>
    <div class="pe-foot"><button type="button" class="btn btn-ghost vn-load">Load more venues</button></div>
  </section>`;
  const grid = el.querySelector('.vn-grid'), more = el.querySelector('.vn-load');
  const add = () => {
    grid.insertAdjacentHTML('beforeend', venues.slice(shown, shown + VN_STEP).map(venueCard).join(''));
    shown = Math.min(venues.length, shown + VN_STEP);
    more.parentElement.hidden = shown >= venues.length;
    if (typeof tjFixLinks === 'function') tjFixLinks(grid);
  };
  more.onclick = add;
  add();
}
/** Public venue page: photos, description, map, contact, social links, upcoming and past events. */
async function pageVenue(id) {
  let data;
  try { data = await api('/api/venues/' + encodeURIComponent(id)); }
  catch { $app.innerHTML = '<div class="empty"><div class="big">📍</div><h3>Venue not found</h3><p class="muted">It may have been removed. <a href="#/">See all events</a></p></div>'; return; }
  const { venue: v, upcoming, past } = data;
  document.title = v.name + ' · TicketJunkies';
  const where = [v.address, v.city].filter(Boolean).join(', ');
  const socials = VENUE_SOCIALS.filter(([k]) => v.socials && v.socials[k]).map(([k, label]) => `<a class="vn-social vn-s-${k}" href="${esc(venueSocialUrl(k, v.socials[k]))}" target="_blank" rel="noopener">${esc(label)}</a>`).join('');
  const contact = [
    v.website ? `<a href="${esc(v.website)}" target="_blank" rel="noopener">🌐 ${esc(v.website.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''))}</a>` : '',
    v.email ? `<a href="mailto:${esc(v.email)}">✉️ ${esc(v.email)}</a>` : '',
    v.phone ? `<a href="tel:${esc(v.phone)}">📞 ${esc(v.phone)}</a>` : '',
  ].filter(Boolean).join('');
  $app.innerHTML = `
    <div class="vn-page">
      <div class="vn-cover"><img src="${esc(venueImg(v))}" alt="${esc(v.name)}" /></div>
      <div class="vn-head">
        <div><div class="card-date">📍 Venue</div><h1 style="font-size:2.3rem;margin:4px 0">${esc(v.name)}</h1>
          ${where ? `<div class="muted">${esc(where)}</div>` : ''}
          ${v.capacity ? `<div class="muted small">Capacity ${Number(v.capacity).toLocaleString()}</div>` : ''}</div>
        ${me?.role === 'admin' ? `<a class="btn btn-blue vn-edit" href="#/admin/venues?edit=${encodeURIComponent(v.id)}">✏️ Edit venue</a>` : ''}
      </div>
      <div class="event-layout">
        <div>
          ${v.description ? `<h2>About ${esc(v.name)}</h2><div class="desc">${esc(v.description)}</div>` : ''}
          ${(v.gallery || []).length ? `<h2 style="margin-top:28px">Photos</h2><div class="vn-gallery">${v.gallery.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="${esc(v.name)} photo ${i + 1}" loading="lazy" /></a>`).join('')}</div>` : ''}
          <h2 style="margin-top:28px" id="venue">📍 Location</h2>
          <div class="panel venue-map" id="venueMap"></div>
        </div>
        <div class="sticky side-col">
          ${contact || socials ? `<aside class="panel vn-contact"><h3 style="margin-top:0">Contact</h3>${contact ? `<div class="vn-lines">${contact}</div>` : ''}${socials ? `<div class="vn-socials">${socials}</div>` : ''}</aside>` : ''}
        </div>
      </div>
      <div class="section-head" style="margin-top:34px"><h2>Upcoming Events at ${esc(v.name)}</h2><span class="muted small">${upcoming.length} event${upcoming.length === 1 ? '' : 's'}</span></div>
      ${upcoming.length ? `<div class="grid">${upcoming.map(card).join('')}</div>` : '<div class="empty" style="box-shadow:none"><p class="muted" style="margin:0">No upcoming events here right now. Check back soon!</p></div>'}
      ${past.length ? `<div class="section-head" style="margin-top:34px"><h2>Past Events</h2><span class="muted small">${past.length} event${past.length === 1 ? '' : 's'}</span></div><div class="pe-grid">${past.slice(0, 12).map(pastEventCard).join('')}</div>` : ''}
      <p class="muted small ct-credit">${esc(v.imageUrl ? v.photoCredit || '' : VENUE_DEFAULT_CREDIT)}</p>
    </div>`;
  TJGeo.venueMap(document.getElementById('venueMap'), { venue: v.name, address: v.address, city: v.city, lat: v.lat, lng: v.lng, geoPrecision: v.geoPrecision });
  $app.querySelectorAll('.pe-desc').forEach((p) => { const b = p.nextElementSibling; if (b) b.hidden = p.scrollHeight <= p.clientHeight + 2; });
  $app.querySelector('.vn-page').addEventListener('click', (ev) => { const b = ev.target.closest('.pe-more'); if (!b) return; const c = b.closest('.pe-card'); b.textContent = c.classList.toggle('open') ? 'Show less' : 'Read more'; });
}
// ---------- Popular cities (Admin → Cities · "Popular Cities" section on the home page · #/city/<slug>) ----------
const cityHref = (c) => '#/city/' + encodeURIComponent(c.slug || c.id);
function cityTile(c) {
  return `<a class="ct-tile" href="${esc(cityHref(c))}" title="${esc(c.description || c.name)}">
    ${c.imageUrl ? `<img src="${esc(c.imageUrl)}" alt="${esc(c.name)}" loading="lazy" />` : '<span class="ct-ph" aria-hidden="true">🏙️</span>'}
    <span class="ct-info">
      <span class="ct-name">${esc(c.name)}</span>
      ${c.region ? `<span class="ct-region">${esc(c.region)}</span>` : ''}
      <span class="ct-count${c.upcoming ? ' on' : ''}">${c.upcoming ? `${c.upcoming} upcoming event${c.upcoming === 1 ? '' : 's'}` : 'Events coming soon'}</span>
    </span>
  </a>`;
}
const CT_STEP = 6;
/** Fills `el` with the Popular Cities section (removed when no cities are shown on the site). */
async function mountCities(el, title) {
  if (!el) return;
  let cities = [];
  try { ({ cities } = await api('/api/cities')); } catch { el.remove(); return; }
  if (!el.isConnected) return;
  if (!cities.length) { el.remove(); return; }
  cities = shuffledCopy(cities); // a different order on every visit
  let shown = 0;
  el.innerHTML = `<section class="ct" aria-label="Popular cities">
    <div class="section-head"><h2>${esc(title || pageSection('home', 'cities').title)}</h2><span class="muted small">Find events near you</span></div>
    <div class="ct-grid"></div>
    <div class="pe-foot"><button type="button" class="btn btn-ghost ct-load">Load more cities</button></div>
  </section>`;
  const grid = el.querySelector('.ct-grid'), more = el.querySelector('.ct-load');
  const add = () => {
    grid.insertAdjacentHTML('beforeend', cities.slice(shown, shown + CT_STEP).map(cityTile).join(''));
    shown = Math.min(cities.length, shown + CT_STEP);
    more.parentElement.hidden = shown >= cities.length;
    if (typeof tjFixLinks === 'function') tjFixLinks(grid);
  };
  more.onclick = add;
  add();
}
/** Public city page: photo, about, upcoming and past events there. */
async function pageCity(id) {
  let data;
  try { data = await api('/api/cities/' + encodeURIComponent(id)); }
  catch { $app.innerHTML = '<div class="empty"><div class="big">🏙️</div><h3>City not found</h3><p class="muted">It may have been removed. <a href="#/">See all events</a></p></div>'; return; }
  const { city: c, upcoming, past } = data;
  document.title = 'Events in ' + c.name + ' · TicketJunkies';
  $app.innerHTML = `
    <div class="ct-page">
      <div class="ct-hero">${c.imageUrl ? `<img src="${esc(c.imageUrl)}" alt="${esc(c.name)}" />` : ''}
        <div class="ct-hero-text"><div class="ct-hero-kicker">🏙️ Popular city</div><h1>${esc(c.name)}</h1>${c.region ? `<div>${esc(c.region)}</div>` : ''}</div>
        ${me?.role === 'admin' ? `<a class="btn btn-blue btn-sm ct-edit" href="#/admin/cities?edit=${encodeURIComponent(c.id)}">✏️ Edit city</a>` : ''}
      </div>
      ${c.description ? `<p class="ct-about">${esc(c.description)}</p>` : ''}
      <div class="section-head" style="margin-top:26px"><h2>Upcoming Events in ${esc(c.name)}</h2><span class="muted small">${upcoming.length} event${upcoming.length === 1 ? '' : 's'}</span></div>
      ${upcoming.length ? `<div class="grid">${upcoming.map(card).join('')}</div>` : `<div class="empty" style="box-shadow:none"><p class="muted" style="margin:0">No upcoming events in ${esc(c.name)} right now. <a href="#/">See all events</a></p></div>`}
      ${past.length ? `<div class="section-head" style="margin-top:34px"><h2>Past Events</h2><span class="muted small">${past.length} event${past.length === 1 ? '' : 's'}</span></div><div class="pe-grid">${past.slice(0, 12).map(pastEventCard).join('')}</div>` : ''}
      ${c.photoCredit ? `<p class="muted small ct-credit">${esc(c.photoCredit)}</p>` : ''}
    </div>`;
  $app.querySelectorAll('.pe-desc').forEach((p) => { const b = p.nextElementSibling; if (b) b.hidden = p.scrollHeight <= p.clientHeight + 2; });
  $app.querySelector('.ct-page').addEventListener('click', (ev) => { const b = ev.target.closest('.pe-more'); if (!b) return; const k = b.closest('.pe-card'); b.textContent = k.classList.toggle('open') ? 'Show less' : 'Read more'; });
}
// ---------- Admin · Seating (seat maps of every event; opens the seat map designer) ----------
async function adminSeating(body, params) {
  const { events } = await api('/api/admin/events');
  const showPast = params.get('past') === '1';
  const now = Date.now();
  const list = events.filter((e) => e.status !== 'cancelled' && (showPast || new Date(e.endsAt || e.startsAt).getTime() > now))
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const seatsTxt = (e) => {
    if (e.format === 'virtual') return '<span class="muted">🖥️ Virtual (no seats)</span>';
    if (!e.seating) return '<span class="muted">🎟️ General admission</span>';
    const secs = e.seating.sections || [], sold = (e.seating.taken || []).length;
    const zones = [...new Set(secs.map((s) => s.zone).filter(Boolean))];
    return `<strong>🪑 ${Number(e.seating.total || 0).toLocaleString()} seats</strong><div class="muted small">${secs.length} section${secs.length === 1 ? '' : 's'}${zones.length ? ' · ' + zones.map(esc).join(', ') : ''} · ${sold} sold${e.seating.map && e.seating.map.bg ? ' · 🖼️ venue picture' : ''}</div>`;
  };
  body.innerHTML = `
    <div class="form-card" style="max-width:none">
      <h3>🪑 Seating charts</h3>
      <p class="muted">Build the seat map for any in-person event. Organizers see the same designer in step 3 of <strong>Create Event</strong>.</p>
      <ul class="sd-how muted small">
        <li><strong>🖼️ Upload venue map:</strong> put your floor plan behind the seats.</li>
        <li><strong>🪄 Magic select:</strong> click inside an outlined area of the plan (like "Stage left") and it is filled with seats.</li>
        <li><strong>✏️ Draw a section:</strong> click the corners of any shape: curves, circles, diamonds.</li>
        <li><strong>＋ Add a section:</strong> straight or curved rows, circle, square, diamond, tables or a number of seats. <strong>＋ Group of sections</strong> makes e.g. VIP Front, Middle and Back at once.</li>
        <li>Drag sections, the stage, bars and doors to move them. Turn them, change seat size, colours and chair styles, name single seats or mark them not for sale.</li>
        <li>Buyers see the map, tap a section, it pops out, and they pick their seats.</li>
      </ul>
    </div>
    <div class="toolbar" style="margin-top:14px"><label class="check"><input type="checkbox" id="seatPast" ${showPast ? 'checked' : ''} /> <span>Show past events too</span></label><span class="muted small" style="margin-left:auto">${list.length} event${list.length === 1 ? '' : 's'}</span></div>
    ${list.length ? `<div class="table-wrap"><table class="seat-admin"><thead><tr><th>Event</th><th>When</th><th>Seating</th><th></th></tr></thead><tbody>${list.map((e) => `<tr>
      <td><a href="#/event/${esc(e.id)}"><strong>${esc(e.title)}</strong></a><div class="muted small">${esc([e.venue, e.city].filter(Boolean).join(', '))}${e.status === 'draft' ? ' · <span class="badge draft">Draft</span>' : ''}</div></td>
      <td class="small">${esc(fmtShort(e.startsAt))}</td>
      <td>${seatsTxt(e)}</td>
      <td style="text-align:right">${e.format === 'virtual' ? '' : `<button type="button" class="btn ${e.seating ? 'btn-blue' : 'btn-green'} btn-sm" data-seatdesign="${esc(e.id)}">${e.seating ? '🗺️ Open seat map designer' : '＋ Add a seat map'}</button>`}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty"><div class="big">🪑</div><h3>No upcoming events</h3></div>'}`;
  document.getElementById('seatPast').onchange = (e) => go('#/admin/seating' + (e.target.checked ? '?past=1' : ''));
  body.querySelectorAll('[data-seatdesign]').forEach((b) => (b.onclick = () => { sessionStorage.setItem('tj_seat_open', b.dataset.seatdesign); go('#/edit/' + b.dataset.seatdesign); }));
}
// ---------- Admin · Cities ----------
async function adminCities(body, params, reload) {
  const { cities } = await api('/api/admin/cities');
  body.innerHTML = `
    <div class="toolbar"><p class="muted small" style="margin:0;flex:1">The <strong>Popular Cities</strong> on the home page, in this order (lowest number first). Events show under a city when their city or address contains the city name or one of its other names.</p>
      <button type="button" class="btn btn-primary" id="ctNew">+ Add city</button></div>
    <div class="form-card dir-form hidden" id="ctForm"></div>
    ${cities.length ? `<div class="table-wrap"><table><thead><tr><th>City</th><th>Other names</th><th>Order</th><th>Events</th><th></th></tr></thead><tbody>
      ${cities.map((x) => `<tr>
        <td style="min-width:230px">${x.imageUrl ? `<img class="vn-tbl-img" src="${esc(x.imageUrl)}" alt="" />` : ''}<strong>${esc(x.name)}</strong><div class="muted small">${esc(x.region || '')}</div>${x.listed === false ? '<span class="badge draft">Hidden from site</span>' : `<a class="small" href="${esc(cityHref(x))}" target="_blank" rel="noopener">City page ↗</a>`}</td>
        <td class="small">${esc((x.matches || []).join(', ') || '—')}</td>
        <td>${x.order ?? '—'}</td><td>${x.upcoming}<div class="muted small">upcoming</div></td>
        <td><div class="actions"><button class="btn btn-ghost btn-sm" data-edit="${esc(x.id)}">Edit</button><button class="btn btn-danger btn-sm" data-del="${esc(x.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty"><div class="big">🏙️</div><h3>No cities yet</h3><p class="muted">Add the cities you want to show on the home page.</p></div>'}`;
  const form = document.getElementById('ctForm');
  const open = (x) => {
    form.classList.remove('hidden');
    let imageUrl = x?.imageUrl || '';
    form.innerHTML = `<h3 style="margin-top:0">${x ? 'Edit city' : 'Add city'}</h3>${errBox('ctErr')}
      <form id="ctF">
      <label class="check"><input type="checkbox" name="listed" ${x?.listed === false ? '' : 'checked'} /> <span><strong>Show this city on the website</strong></span></label>
      <div class="row"><div class="field"><label>City name <span class="req">*</span></label><input name="name" required maxlength="80" value="${esc(x?.name || '')}" placeholder="e.g. Miami" /></div>
        <div class="field"><label>Country / region</label><input name="region" maxlength="80" value="${esc(x?.region || '')}" placeholder="e.g. Florida, USA" /></div></div>
      <div class="field"><label>Other names <span class="muted small">(comma separated: neighbourhoods, islands, nicknames. Events with these in their city or address show under this city)</span></label><input name="matches" maxlength="1500" value="${esc((x?.matches || []).join(', '))}" placeholder="e.g. Miami Beach, Wynwood, Brickell" /></div>
      <div class="field"><label>Details</label><textarea name="description" maxlength="1000" style="min-height:80px" placeholder="A line or two about the city's events and nightlife">${esc(x?.description || '')}</textarea></div>
      <div class="field"><label>City picture</label><div id="ctImg" class="vn-main-pick"></div><input type="file" id="ctFile" accept="image/*" hidden /></div>
      <div class="row"><div class="field"><label>Photo credit <span class="muted small">(shown small on the city page)</span></label><input name="photoCredit" maxlength="200" value="${esc(x?.photoCredit || '')}" /></div>
        <div class="field"><label>Order <span class="muted small">(1 = first)</span></label><input name="order" type="number" min="0" max="999" value="${esc(x?.order ?? (cities.length + 1))}" /></div></div>
      <div class="actions"><button class="btn btn-primary" id="ctSave">${x ? 'Save changes' : 'Add city'}</button><button type="button" class="btn btn-ghost" id="ctCancel">Cancel</button>${x && x.listed !== false ? `<a class="btn btn-ghost" href="${esc(cityHref(x))}" target="_blank" rel="noopener">View city page ↗</a>` : ''}</div></form>`;
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const draw = () => {
      document.getElementById('ctImg').innerHTML = imageUrl
        ? `<div class="vn-thumb vn-thumb-lg"><img src="${esc(imageUrl)}" alt="" /><button type="button" class="vn-x" id="ctRm" aria-label="Remove picture">✕</button></div><button type="button" class="btn btn-ghost btn-sm" id="ctPick">Change picture</button>`
        : '<button type="button" class="btn btn-blue btn-sm" id="ctPick">⬆ Upload city picture</button>';
      document.getElementById('ctPick').onclick = () => document.getElementById('ctFile').click();
      const rm = document.getElementById('ctRm'); if (rm) rm.onclick = () => { imageUrl = ''; draw(); };
    };
    draw();
    document.getElementById('ctFile').onchange = (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      if (f.size > 8 * 1024 * 1024) return toast('The picture must be 8MB or smaller', true);
      const reader = new FileReader();
      reader.onload = async () => { try { toast('Uploading picture…'); const data = await optimizeFlyer(reader.result, f.type); imageUrl = (await api('/api/upload', { method: 'POST', body: { dataUrl: data } })).url; draw(); toast('Picture uploaded'); } catch (err) { toast(err.message, true); } };
      reader.readAsDataURL(f);
    };
    document.getElementById('ctCancel').onclick = () => { form.classList.add('hidden'); form.innerHTML = ''; };
    document.getElementById('ctF').onsubmit = async (e) => {
      e.preventDefault(); const btn = document.getElementById('ctSave'); btn.disabled = true; btn.textContent = 'Saving…';
      const f = e.target;
      const b = { name: f.name.value, region: f.region.value, matches: f.matches.value, description: f.description.value, photoCredit: f.photoCredit.value, order: f.order.value, listed: f.listed.checked, imageUrl };
      try { await api(x ? '/api/admin/cities/' + x.id : '/api/admin/cities', { method: x ? 'PUT' : 'POST', body: b }); toast(x ? 'City saved' : 'City added'); reload(); }
      catch (err) { showErr('ctErr', err.message); btn.disabled = false; btn.textContent = x ? 'Save changes' : 'Add city'; }
    };
  };
  document.getElementById('ctNew').onclick = () => open(null);
  { const ed = params.get('edit'); const hit = ed && cities.find((x) => x.id === ed); if (hit) open(hit); }
  body.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => open(cities.find((x) => x.id === b.dataset.edit))));
  body.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    const x = cities.find((y) => y.id === b.dataset.del);
    if (!confirm(`Delete "${x.name}" from Popular Cities? Events are not changed.`)) return;
    try { await api('/api/admin/cities/' + x.id, { method: 'DELETE' }); toast('City deleted'); reload(); } catch (err) { toast(err.message, true); }
  }));
}
// ---------- Similar Events (bottom of the single event page) ----------
const SIM_MAX = 4;
/** Upcoming events most like `ev`: same category, venue, city or organizer, and close in date. Fills up with the soonest others. */
function similarEvents(ev, all) {
  const n = (s) => String(s || '').trim().toLowerCase();
  const orgs = new Set([...(ev.organizers || []), ev.organizer].map(n).filter(Boolean));
  const start = new Date(ev.startsAt).getTime();
  const seen = new Set();
  const scored = all
    .filter((e) => e.id !== ev.id && (!ev.seriesId || e.seriesId !== ev.seriesId))
    // one card per series (the soonest date)
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt))
    .filter((e) => { const k = e.seriesId || e.id; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((e) => {
      let s = 0;
      // same kind of event counts most, then the same venue, organizer, city and nearby dates
      if (e.category && e.category === ev.category) s += 5;
      if (n(e.venue) && n(e.venue) === n(ev.venue)) s += 3;
      else if (n(e.city) && n(e.city) === n(ev.city)) s += 1;
      if ([...(e.organizers || []), e.organizer].map(n).some((o) => o && orgs.has(o))) s += 2;
      if (Math.abs(new Date(e.startsAt).getTime() - start) < 14 * 86400000) s += 1;
      return { e, s };
    });
  return scored.sort((a, b) => b.s - a.s || new Date(a.e.startsAt) - new Date(b.e.startsAt)).slice(0, SIM_MAX).map((x) => x.e);
}
function similarCard(e) {
  const href = '#/event/' + e.id;
  // built-in flyers have a light card-size copy
  const img = e.imageUrl && /^\/flyers\/[\w-]+\.jpg$/.test(e.imageUrl) && !/-(card|share)\.jpg$/.test(e.imageUrl) ? e.imageUrl.replace(/\.jpg$/, '-card.jpg') : e.imageUrl;
  return `<a class="sim-card" href="${esc(href)}">
    <span class="sim-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy" />` : '<span aria-hidden="true">🎟️</span>'}</span>
    <span class="sim-body">
      <span class="sim-date">${esc(fmtDay(e.startsAt))}</span>
      <span class="sim-title">${esc(e.title)}</span>
      <span class="sim-where">${esc([e.venue, e.city].filter(Boolean).join(' · '))}</span>
    </span>
  </a>`;
}
/** Fills `el` with the Similar Events section (removed when there is nothing to suggest). */
async function mountSimilarEvents(el, ev, title) {
  if (!el) return;
  let all = [];
  try { ({ events: all } = await api('/api/events')); } catch { el.remove(); return; }
  if (!el.isConnected) return;
  const list = similarEvents(ev, all || []);
  if (!list.length) { el.remove(); return; }
  el.innerHTML = `<section class="sim" aria-label="Similar events">
    <div class="sim-head"><h2>${esc(title || pageSection('event', 'similar').title)}</h2>
      <p class="muted">${list.length === 1 ? 'You might also want to check out this event' : 'You might also want to check out these events'}</p></div>
    <div class="sim-grid">${list.map(similarCard).join('')}</div>
  </section>`;
  if (typeof tjFixLinks === 'function') tjFixLinks(el);
}
// ---------- Page sections (Admin → Settings → Page sections): show / hide, titles and order of each part ----------
const PAGE_SECTIONS = {
  home: [
    { k: 'bar', label: '🕒 Clock & weather bar' },
    { k: 'hero', label: '🔎 Big search box', title: 'Get your ticket fix.', text: 'Discover the hottest parties, concerts, comedy shows and festivals — or launch your own event and start selling tickets in minutes.', textLabel: 'Text under the headline', titleLabel: 'Headline' },
    { k: 'chips', label: '🏷️ Category buttons' },
    { k: 'map', label: '🗺️ Events map', title: '🗺️ Live Events on the Map' },
    { k: 'calendar', label: '📅 Calendar', title: '📅 Calendar of Events' },
    { k: 'events', label: '🎟️ Upcoming events', title: 'Upcoming Events' },
    { k: 'ticketgen', label: '🖨️ Ticket Generator', title: '🎟️ Ticket Generator', text: "Promoter, party-goer or just visiting? Order real, physical tickets, printed and designed your way. Every ticket gets its own unique QR code and is security protected, so copies get caught at the door. Scan them in seconds with the TicketJunkies Ticket Scanner.", button: '🖨️ Order printed tickets' },
    { k: 'seating', label: '💺 Seated events', title: '💺 Sell Seated Events', text: "Theatres, galas, comedy clubs, arenas and lounges: let every guest pick their exact seat. Build your seat map in minutes. Draw it yourself, or upload your venue's floor plan and fill it with seats.", button: '💺 Create a seated event' },
    { k: 'slider', label: '🎞️ Flyer slider', note: 'Its title and look are set in the Flyer slider card.' },
    { k: 'past', label: '⏮️ Expired events', title: '⏮️ Expired Events' },
    { k: 'venues', label: '🏛️ Venues', title: '📍 Venues' },
    { k: 'cities', label: '🏙️ Popular cities', title: '🏙️ Popular Cities' },
    { k: 'promo', label: '📣 "Sell tickets here" band', title: 'Throw events? Sell tickets here.', text: 'Create your event page, set ticket types and prices, track sales and check guests in at the door.', button: "Start selling — it's free", note: 'Hidden from people who are already organizers.' },
  ],
  event: [
    { k: 'weather', label: '🌤️ Weather forecast' },
    { k: 'about', label: '📝 About this event', title: 'About This Event' },
    { k: 'organizers', label: '🎤 Organizers', title: 'Organizers', note: 'Logo, name, short description and contact details of each organizer (says "Organizer" when there is only one), with the venue card beside it.' },
    { k: 'venue', label: '📍 Venue map', title: '📍 Venue & Directions' },
    { k: 'slider', label: '🎞️ Flyer slider', fixed: true, note: 'Always at the bottom, under the tickets.' },
    { k: 'similar', label: '🔁 Similar events', title: 'Similar Events', fixed: true, note: 'Always the last section: up to 4 upcoming events like this one (same category, venue, city or organizer).' },
  ],
};
/** The sections of a page in the order chosen, each with on / title / text / button (an Elementor widget can override the site settings). */
function pageSections(kind, list) {
  const defs = PAGE_SECTIONS[kind] || [];
  const over = typeof window !== 'undefined' && window.TJ_PAGE_OVERRIDE && window.TJ_PAGE_OVERRIDE[kind];
  const useOver = !Array.isArray(list) && Array.isArray(over) && over.length;
  const saved = Array.isArray(list) ? list : (useOver ? over : (META.pages && META.pages[kind]) || []);
  const pick = (v, d) => (typeof v === 'string' && v.trim() ? v : d);
  const merge = (d, s) => ({ ...d, on: s.on !== false, title: pick(s.title, d.title), text: pick(s.text, d.text), button: pick(s.button, d.button) });
  const out = []; const seen = new Set();
  for (const s of saved) { const d = s && defs.find((x) => x.k === s.k); if (!d || seen.has(d.k)) continue; seen.add(d.k); out.push(merge(d, s)); }
  // a section removed from an Elementor widget's list is hidden; one missing from saved settings shows (new sections)
  defs.forEach((d, i) => { if (seen.has(d.k)) return; const at = i ? out.findIndex((x) => x.k === defs[i - 1].k) + 1 : 0; out.splice(at, 0, merge(d, useOver ? { on: false } : {})); seen.add(d.k); });
  // fixed sections (the event page slider) keep their place at the end
  return [...out.filter((x) => !x.fixed), ...out.filter((x) => x.fixed)];
}
const pageSection = (kind, k) => pageSections(kind).find((x) => x.k === k);
function pageSectionsSettingsHtml(settings) {
  const pages = settings.pages || {};
  const row = (kind, s) => `<li class="ps-row${s.on ? '' : ' off'}" data-k="${esc(s.k)}"${s.fixed ? ' data-fixed="1"' : ''}>
      <div class="ps-top">
        ${s.fixed ? '<span class="ps-move"></span>' : `<span class="ps-move"><button type="button" class="ps-btn ps-up" aria-label="Move up" title="Move up">▲</button><button type="button" class="ps-btn ps-down" aria-label="Move down" title="Move down">▼</button></span>`}
        <label class="check"><input type="checkbox" class="ps-on" ${s.on ? 'checked' : ''} /> <strong>${esc(s.label)}</strong></label>
      </div>
      ${s.title !== undefined || s.text !== undefined || s.note ? `<div class="ps-fields">
        ${s.title !== undefined ? `<div class="field"><label>${esc(s.titleLabel || 'Title')}</label><input class="ps-title" maxlength="120" value="${esc(s.title)}" placeholder="${esc(PAGE_SECTIONS[kind].find((d) => d.k === s.k).title)}" /></div>` : ''}
        ${s.text !== undefined ? `<div class="field"><label>${esc(s.textLabel || 'Text')}</label><textarea class="ps-text" rows="2" maxlength="400" placeholder="${esc(PAGE_SECTIONS[kind].find((d) => d.k === s.k).text)}">${esc(s.text)}</textarea></div>` : ''}
        ${s.button !== undefined ? `<div class="field"><label>Button text</label><input class="ps-button" maxlength="60" value="${esc(s.button)}" placeholder="${esc(PAGE_SECTIONS[kind].find((d) => d.k === s.k).button)}" /></div>` : ''}
        ${s.note ? `<div class="muted small">${esc(s.note)}</div>` : ''}
      </div>` : ''}
    </li>`;
  const block = (kind, head, help) => `<div class="ps-block"><h4>${head}</h4><p class="muted small">${help}</p>
    <ol class="ps-list" data-kind="${kind}">${pageSections(kind, pages[kind] || []).map((s) => row(kind, s)).join('')}</ol></div>`;
  return `
  <div class="form-card" style="max-width:820px;margin-top:20px" id="pagesCard">
    <h3>🧱 Page sections</h3>
    <p class="muted small">Choose which sections show, what their titles say and the order they appear in. Use <strong>▲ ▼</strong> to move a section; untick it to hide it. Leave a title empty to go back to the original wording.</p>
    ${errBox('psErr')}
    <form id="psForm">
      ${block('home', '🏠 Home page', 'The main page of the site.')}
      ${block('event', '🎫 Event page', 'Every single event page. The event name, date, tickets and share buttons always show.')}
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><button class="btn btn-primary">Save page sections</button><button type="button" class="btn btn-ghost" id="psReset">Back to the original layout</button></div>
    </form>
    ${typeof TJ !== 'undefined' && TJ.rest ? '<p class="muted small" style="margin:12px 0 0">Elementor: once saved, these settings also arrange the home page you built from separate TJ widgets (and the wording here replaces its big-box and band headings). The <strong>TJ Complete Homepage</strong> and <strong>TJ Event Details &amp; Tickets</strong> widgets follow them too, unless you switch off <em>Use the settings from Admin → Settings</em> in the widget. <strong>Back to the original layout</strong> hands control back to Elementor.</p>' : ''}
  </div>`;
}
function bindPageSectionsSettings() {
  const f = document.getElementById('psForm');
  if (!f) return;
  f.addEventListener('click', (e) => {
    const b = e.target.closest('.ps-up, .ps-down'); if (!b) return;
    const li = b.closest('.ps-row');
    if (b.classList.contains('ps-up')) { const p = li.previousElementSibling; if (p) li.parentNode.insertBefore(li, p); }
    else { const n = li.nextElementSibling; if (n && !n.dataset.fixed) li.parentNode.insertBefore(n, li); }
    b.focus();
  });
  f.addEventListener('change', (e) => { if (e.target.classList.contains('ps-on')) e.target.closest('.ps-row').classList.toggle('off', !e.target.checked); });
  const val = () => {
    const out = {};
    for (const ol of f.querySelectorAll('.ps-list')) {
      out[ol.dataset.kind] = [...ol.querySelectorAll('.ps-row')].map((li) => {
        const s = { k: li.dataset.k, on: li.querySelector('.ps-on').checked };
        for (const n of ['title', 'text', 'button']) { const i = li.querySelector('.ps-' + n); if (i) s[n] = i.value.trim(); }
        return s;
      });
    }
    return out;
  };
  const save = async (body, msg) => {
    try { const r = await api('/api/admin/pages', { method: 'PUT', body }); META.pages = r.settings.pages; toast(msg); return r; }
    catch (err) { showErr('psErr', err.message); }
  };
  f.onsubmit = (e) => { e.preventDefault(); save(val(), 'Page sections saved'); };
  document.getElementById('psReset').onclick = async () => {
    if (!confirm('Put every section back to the original order, titles and text?')) return;
    const r = await save({ home: [], event: [] }, 'Page sections reset');
    if (r) { const c = document.getElementById('pagesCard'); c.outerHTML = pageSectionsSettingsHtml(r.settings); bindPageSectionsSettings(); }
  };
}

function sliderSettingsHtml(settings) {
  const c = { ...SLIDER_DEFAULTS, ...(settings.slider || {}) };
  const chk = (k, label) => `<label class="check"><input type="checkbox" name="${k}" ${c[k] ? 'checked' : ''} /> <span>${label}</span></label>`;
  return `
  <div class="form-card" style="max-width:820px;margin-top:20px" id="sliderCard">
    <h3>🎞️ Flyer slider</h3>
    <p class="muted small">A slideshow of event flyers at the bottom of every event page. Visitors tap a flyer to open that event. Only upcoming, published events with a flyer are shown, soonest first.</p>
    ${errBox('sldErr')}
    <form id="sldForm">
      ${chk('enabled', '<strong>Show the flyer slider on event pages</strong>')}
      <div class="row">
        <div class="field"><label>Which flyers?</label><select name="source">
          <option value="featured" ${c.source === 'featured' ? 'selected' : ''}>⭐ Featured events only</option>
          <option value="all" ${c.source === 'all' ? 'selected' : ''}>All upcoming events</option></select>
          <div class="muted small" style="margin-top:4px">Feature an event in <a href="#/admin/events?status=featured">Admin → Events</a> with its <strong>☆ Feature</strong> button.</div></div>
        <div class="field"><label>Title above the slider</label><input name="title" maxlength="60" value="${esc(c.title)}" placeholder="Leave empty for no title" /></div>
      </div>
      <div class="row">
        <div class="field"><label>Time on screen for each flyer: <strong id="sldSecOut">${c.seconds}</strong> seconds</label><input name="seconds" type="range" min="2" max="30" step="0.5" value="${c.seconds}" /></div>
        <div class="field"><label>Most flyers to show</label><input name="limit" type="number" min="1" max="30" step="1" value="${c.limit}" /></div>
      </div>
      <div class="row">
        <div class="field"><label>How the flyers fit</label><select name="fit">
          <option value="auto" ${sliderLook(c).fit === 'auto' ? 'selected' : ''}>Auto fit: full width, height follows the flyer (nothing cut off)</option>
          <option value="fill" ${sliderLook(c).fit === 'fill' ? 'selected' : ''}>Fill: flyer fills the slider edge to edge (top / bottom may be trimmed)</option>
          <option value="whole" ${sliderLook(c).fit === 'whole' ? 'selected' : ''}>Whole flyer in the middle, blurred colour on both sides</option></select></div>
        <div class="field"><label>Slider width: <strong id="sldWOut">${sliderLook(c).w}</strong>% of the page</label><input name="width" type="range" min="50" max="100" step="5" value="${sliderLook(c).w}" /></div>
      </div>
      <div class="field" id="sldHField" ${sliderLook(c).fit === 'auto' ? 'hidden' : ''}><label>Slider height: <strong id="sldHOut">${sliderLook(c).h}</strong> pixels <span class="muted small">(phones use a smaller height)</span></label><input name="height" type="range" min="250" max="900" step="10" value="${sliderLook(c).h}" /></div>
      <div class="sld-checks">
        ${chk('autoplay', 'Play automatically (moves to the next flyer by itself)')}
        ${chk('playButton', 'Show the play / pause button')}
        ${chk('arrows', 'Show the ‹ › arrows')}
        ${chk('dots', 'Show the dots under the slider')}
        ${chk('showInfo', 'Show the event name, date and "Get tickets" on each flyer')}
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><button class="btn btn-primary">Save slider</button><span class="muted small">The preview below updates as you change things.</span></div>
    </form>
    <div class="sld-preview" id="sldPreview"></div>
    ${typeof TJ !== 'undefined' && TJ.rest ? `<div class="sld-code">
      <h4>🧩 Put the slider on any page</h4>
      <p class="muted small">Paste this shortcode into any page or post (or a <strong>Shortcode</strong> block / widget). In Elementor you can also drag in the <strong>TJ Flyer Slider</strong> widget. It uses the settings above.</p>
      <div class="sld-code-row"><code id="sldCode">${SLIDER_SHORTCODE}</code><button type="button" class="btn btn-blue btn-sm" id="sldCopy">Copy shortcode</button></div>
      <p class="muted small" style="margin:10px 0 4px">Want this slider to be different from the others? Add any of these (anything you leave out uses the settings above):</p>
      <div class="sld-code-row"><code>[tj_flyer_slider source="all" seconds="6" limit="8" title="Don't miss these" play="yes" arrows="yes" dots="yes" info="yes" autoplay="yes"]</code></div>
      <ul class="muted small sld-code-help">
        <li><code>source</code>: <code>featured</code> or <code>all</code></li><li><code>seconds</code>: 2 to 30 seconds per flyer</li><li><code>limit</code>: most flyers to show (1–30)</li>
        <li><code>title</code>: the title above it (<code>title=""</code> for none)</li><li><code>fit</code>: <code>auto</code>, <code>fill</code> or <code>whole</code>; <code>height</code>: 250–900 (pixels, for fill / whole); <code>width</code>: 50–100 (% of the page)</li><li><code>play</code>, <code>arrows</code>, <code>dots</code>, <code>info</code>, <code>autoplay</code>: <code>yes</code> or <code>no</code></li>
      </ul>
    </div>` : ''}
  </div>`;
}
function bindSliderSettings() {
  const f = document.getElementById('sldForm');
  if (!f) return;
  const val = () => ({ enabled: f.enabled.checked, source: f.source.value, title: f.title.value.trim(), seconds: Number(f.seconds.value), limit: Number(f.limit.value) || 12,
    autoplay: f.autoplay.checked, playButton: f.playButton.checked, arrows: f.arrows.checked, dots: f.dots.checked, showInfo: f.showInfo.checked,
    fit: f.fit.value, height: Number(f.height.value), width: Number(f.width.value) });
  const pv = document.getElementById('sldPreview');
  let t = null;
  const preview = () => { clearTimeout(t); t = setTimeout(() => mountFlyerSlider(pv, '', val(), 'preview'), 250); };
  f.seconds.oninput = () => { document.getElementById('sldSecOut').textContent = f.seconds.value; preview(); };
  f.width.oninput = () => { document.getElementById('sldWOut').textContent = f.width.value; preview(); };
  f.height.oninput = () => { document.getElementById('sldHOut').textContent = f.height.value; preview(); };
  f.fit.addEventListener('change', () => { document.getElementById('sldHField').hidden = f.fit.value === 'auto'; });
  f.oninput = (e) => { if (![f.seconds, f.width, f.height].includes(e.target)) preview(); };
  f.onchange = preview;
  preview();
  const cp = document.getElementById('sldCopy');
  if (cp) cp.onclick = async () => { await copyText(SLIDER_SHORTCODE); toast('Shortcode copied: paste it into any page'); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/api/admin/slider', { method: 'PUT', body: val() }); META.slider = r.settings.slider; toast('Flyer slider saved'); }
    catch (err) { showErr('sldErr', err.message); }
  };
}

// ---------- Expired events slider (home page; Admin → Settings → Expired events slider) ----------
function pastSlideSettingsHtml(settings) {
  const n = pastCount((settings.slider || {}).pastCount);
  return `
  <div class="form-card" style="max-width:820px;margin-top:20px" id="pastSlideCard">
    <h3>⏮️ Expired events slider</h3>
    <p class="muted small">The Expired Events cards on the home page slide from left to right and keep looping. Choose how many of the most recent expired events go round. Visitors can hover over (or tap) the row to pause it.</p>
    ${errBox('pesErr')}
    <form id="pesForm">
      <div class="field"><label>Events scrolling across: <strong id="pesOut">${n}</strong></label>
        <input type="range" name="pastCount" min="2" max="10" step="1" value="${n}" aria-label="Number of expired events scrolling" />
        <div class="pes-scale muted small"><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span><span>7</span><span>8</span><span>9</span><span>10</span></div></div>
      <button class="btn btn-primary" type="submit">Save expired events slider</button>
    </form>
  </div>`;
}
function bindPastSlideSettings() {
  const f = document.getElementById('pesForm');
  if (!f) return;
  f.pastCount.oninput = () => { document.getElementById('pesOut').textContent = f.pastCount.value; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/api/admin/slider', { method: 'PUT', body: { pastCount: Number(f.pastCount.value) } }); META.slider = r.settings.slider; toast('Expired events slider saved: ' + f.pastCount.value + ' events'); }
    catch (err) { showErr('pesErr', err.message); }
  };
}

// ---------- Countdown clock look (Admin → Settings) ----------
function clockPicksHtml(sel, seconds, name = 'style', label = '⏳ Goes live in') {
  // preview counts down to a date a few days away so every style shows real numbers
  const soon = new Date(Date.now() + ((3 * 24 + 5) * 3600 + 42 * 60 + 18) * 1000).toISOString();
  const later = new Date(Date.now() + 400 * 86400000).toISOString();
  return CLOCK_STYLES.map(([k, l]) => `<label class="clock-pick"><input type="radio" name="${name}" value="${k}" ${sel === k ? 'checked' : ''} /><span class="clock-pick-name">${esc(l)}</span>${clockHtml({ start: soon, end: later, size: 'card', label, look: { style: k, seconds } })}</label>`).join('');
}
function clockSettingsHtml(settings) {
  const saved = META.clock; META.clock = settings.clock || {};
  const ev = clockStyle('event'), tk = clockStyle('ticket');
  META.clock = saved;
  return `
  <div class="form-card" style="max-width:820px;margin-top:20px" id="clockCard">
    <h3>⏱️ Countdown clock</h3>
    <p class="muted small">Pick one look for event countdowns and another for ticket countdowns. The previews are live.</p>
    ${errBox('clkErr')}
    <form id="clkForm">
      <h4 class="clock-sec">🎪 Event clocks</h4>
      <p class="muted small clock-sec-help">The event page, the event cards on the home page and the calendar.</p>
      <div class="clock-picks" data-for="style">${clockPicksHtml(ev.style, ev.seconds, 'style', '⏳ Goes live in')}</div>
      <label class="check"><input type="checkbox" name="seconds" ${ev.seconds ? 'checked' : ''} /> Show seconds on event clocks</label>
      <h4 class="clock-sec">🎟️ Ticket clocks</h4>
      <p class="muted small clock-sec-help">The ticket types on the event page ("On sale in" and "Sales end in") and the countdown on each order in My Tickets.</p>
      <div class="clock-picks" data-for="ticketStyle">${clockPicksHtml(tk.style, tk.seconds, 'ticketStyle', '🕒 On sale in')}</div>
      <label class="check"><input type="checkbox" name="ticketSeconds" ${tk.seconds ? 'checked' : ''} /> Show seconds on ticket clocks</label>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px"><button class="btn btn-primary">Save clocks</button></div>
    </form>
  </div>`;
}
function bindClockSettings() {
  const f = document.getElementById('clkForm');
  if (!f) return;
  const pick = (n) => (f.querySelector(`input[name="${n}"]:checked`) || {}).value || 'classic';
  const val = () => ({ style: pick('style'), seconds: f.seconds.checked, ticketStyle: pick('ticketStyle'), ticketSeconds: f.ticketSeconds.checked });
  const evPicks = f.querySelector('[data-for="style"]'), tkPicks = f.querySelector('[data-for="ticketStyle"]');
  f.seconds.onchange = () => { evPicks.innerHTML = clockPicksHtml(pick('style'), f.seconds.checked, 'style', '⏳ Goes live in'); };
  f.ticketSeconds.onchange = () => { tkPicks.innerHTML = clockPicksHtml(pick('ticketStyle'), f.ticketSeconds.checked, 'ticketStyle', '🕒 On sale in'); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/api/admin/clock', { method: 'PUT', body: val() }); META.clock = r.settings.clock; toast('Clocks saved'); }
    catch (err) { showErr('clkErr', err.message); }
  };
}
function preloaderSettingsHtml(settings) {
  const p = settings.preloader;
  const opt = (list, v) => list.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
  const tile = (k, label, src, extra = '') => `<label class="pre-tile"${extra}><input type="radio" name="icon" value="${k}" ${p.icon === k ? 'checked' : ''} /><span><img src="${esc(src)}" alt="" /><em>${label}</em></span></label>`;
  return `
  <div class="form-card" style="max-width:820px;margin-top:20px" id="preCard">
    <h3>⏳ Preloader</h3>
    <p class="muted small">A small icon that appears in the middle of the screen whenever a page opens or refreshes. There is no "Loading" text, just your icon. Pick a built-in icon or upload your own, then choose its size and how it moves.</p>
    ${errBox('pErr')}
    <form id="pf">
      <label class="check"><input type="checkbox" name="enabled" ${p.enabled ? 'checked' : ''} /> Show the preloader when pages open or refresh</label>
      <div class="field" style="margin-top:12px"><label>Icon</label>
        <div class="pre-tiles">${PRE_ICON_LIST.map(([k, l]) => tile(k, l, preIconUrl({ ...p, icon: k }))).join('')}${tile('custom', 'My icon', p.customUrl || '', ` id="preCustomTile"${p.customUrl ? '' : ' hidden'}`)}</div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px">
          <button type="button" class="btn btn-ghost btn-sm" id="preUpload">⬆️ Upload my own icon</button>
          <input type="file" id="preFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden />
          <span class="muted small">A PNG with a see-through background looks best. Animated GIFs work too. Up to 2 MB.</span>
        </div>
      </div>
      <div class="row">
        <div class="field"><label>Size: <strong id="preSizeOut">${p.size}px</strong></label><input type="range" name="size" min="24" max="160" step="2" value="${p.size}" /></div>
        <div class="field"><label>Animation</label><select name="animation">${opt(PRE_ANIM_LIST, p.animation)}</select></div>
      </div>
      <div class="row">
        <div class="field"><label>Speed</label><select name="speed">${opt(PRE_SPEED_LIST, p.speed)}</select></div>
        <div class="field"><label>Background</label><select name="background">${opt(PRE_BG_LIST, p.background)}</select></div>
      </div>
      <div class="field"><label>Preview</label><div class="tj-pre pre-inline" id="prePreview"></div></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn-primary">Save preloader</button>
        <button type="button" class="btn btn-ghost" id="preTry">👀 Try it full screen</button>
      </div>
    </form>
  </div>`;
}
function bindPreloaderSettings(settings) {
  const f = document.getElementById('pf');
  if (!f) return;
  const el = (n) => f.elements.namedItem(n);
  let customUrl = settings.preloader.customUrl || '';
  const val = () => ({ enabled: el('enabled').checked, icon: (f.querySelector('input[name=icon]:checked') || {}).value || 'logo', customUrl, size: Number(el('size').value), animation: el('animation').value, speed: el('speed').value, background: el('background').value });
  const prev = () => { const v = val(); document.getElementById('preSizeOut').textContent = v.size + 'px'; preApply(document.getElementById('prePreview'), v, ' pre-inline'); };
  f.addEventListener('input', prev); f.addEventListener('change', prev); prev();
  document.getElementById('preUpload').onclick = () => document.getElementById('preFile').click();
  document.getElementById('preFile').onchange = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return toast('Please pick an image of 2 MB or less', true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        toast('Uploading icon…');
        const { url } = await api('/api/upload', { method: 'POST', body: { dataUrl: reader.result } });
        customUrl = url;
        const t = document.getElementById('preCustomTile');
        t.hidden = false; t.querySelector('img').src = url; t.querySelector('input').checked = true;
        prev(); toast('Icon uploaded. Press "Save preloader" to use it.');
      } catch (err) { toast(err.message, true); }
    };
    reader.readAsDataURL(file);
  };
  document.getElementById('preTry').onclick = () => showPreloader({ ...val(), enabled: true }, 2500);
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/api/admin/preloader', { method: 'PUT', body: val() }); META.preloader = r.settings.preloader; toast('Preloader saved'); }
    catch (err) { showErr('pErr', err.message); }
  };
}

// ---------- notifications (admin) ----------
function notifSettingsHtml(settings) {
  const n = settings.notifications;
  const a = n.adminAlerts;
  const chk = (name, on, label) => `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''} /> ${label}</label>`;
  const pill = (on, ready) => on && ready ? '<span class="badge published">Connected</span>' : '<span class="badge draft">Preview mode</span>';
  return `
  <div class="form-card" style="max-width:820px;margin-top:20px">
    <h3>✉️ Email & text notifications</h3>
    <p class="muted small">Until a provider is connected, every message is saved in <a href="#/admin/messages">Emails & Texts</a> in <strong>preview mode</strong> so you can read exactly what would be sent.</p>
    ${errBox('nErr')}
    <form id="nf">
      <div class="form-section"><h3>General</h3>
        <div class="row">
          <div class="field"><label>Website address (used in links)</label><input name="siteUrl" value="${esc(n.siteUrl)}" placeholder="https://ticketjunkies.com" /></div>
          <div class="field"><label>Admin notification email(s)</label><input name="adminEmail" value="${esc(n.adminEmail)}" placeholder="${esc(settings.defaultAdminRecipients.join(', '))}" /><span class="muted small">Blank = all admin accounts (${esc(settings.defaultAdminRecipients.join(', '))})</span></div>
        </div>
        <label style="font-weight:600;font-size:.9rem">Email me (admin) when:</label>
        <div class="checks">${chk('a_userSignup', a.userSignup, 'A user registers')}${chk('a_organizerSignup', a.organizerSignup, 'An organizer registers')}${chk('a_ticketSale', a.ticketSale, 'Tickets are sold')}${chk('a_eventCreated', a.eventCreated, 'An event is created')}</div>
      </div>
      <div class="form-section"><h3>Email — Resend ${pill(n.emailEnabled, n.resendApiKey)}</h3>
        <p class="muted small">Create a free account at <strong>resend.com</strong>, verify the ticketjunkies.com domain, then paste your API key.</p>
        <div class="row">
          <div class="field"><label>Resend API key</label><input name="resendApiKey" value="${esc(n.resendApiKey)}" placeholder="re_..." autocomplete="off" /></div>
          <div class="field"><label>From address</label><input name="emailFrom" value="${esc(n.emailFrom)}" /></div>
        </div>
        <div class="row"><div class="field"><label>Reply-to (optional)</label><input name="replyTo" value="${esc(n.replyTo)}" placeholder="support@ticketjunkies.com" /></div>
        <div class="field" style="align-self:end">${chk('emailEnabled', n.emailEnabled, '<strong>Send real emails</strong>')}</div></div>
      </div>
      <div class="form-section"><h3>Text messages — Twilio ${pill(n.smsEnabled, n.twilioSid && n.twilioToken && n.twilioFrom)}</h3>
        <p class="muted small">Create an account at <strong>twilio.com</strong>, buy a phone number that can send SMS, then paste the details from your Twilio console.</p>
        <div class="row3">
          <div class="field"><label>Account SID</label><input name="twilioSid" value="${esc(n.twilioSid)}" placeholder="AC..." autocomplete="off" /></div>
          <div class="field"><label>Auth token</label><input name="twilioToken" value="${esc(n.twilioToken)}" autocomplete="off" /></div>
          <div class="field"><label>Twilio number</label><input name="twilioFrom" value="${esc(n.twilioFrom)}" placeholder="+1..." /></div>
        </div>
        ${chk('smsEnabled', n.smsEnabled, '<strong>Send real text messages</strong>')}
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px">
        <button class="btn btn-primary">Save notification settings</button>
        <button type="button" class="btn btn-ghost" id="testEmail">Send test email</button>
        <button type="button" class="btn btn-ghost" id="testSms">Send test text</button>
      </div>
    </form>
  </div>`;
}

function bindNotifSettings() {
  const f = document.getElementById('nf');
  if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const v = (k) => f.elements[k].value;
    const c = (k) => f.elements[k].checked;
    try {
      await api('/api/admin/notifications', { method: 'PUT', body: {
        siteUrl: v('siteUrl'), adminEmail: v('adminEmail'), resendApiKey: v('resendApiKey'), emailFrom: v('emailFrom'), replyTo: v('replyTo'),
        twilioSid: v('twilioSid'), twilioToken: v('twilioToken'), twilioFrom: v('twilioFrom'),
        emailEnabled: c('emailEnabled'), smsEnabled: c('smsEnabled'),
        adminAlerts: { userSignup: c('a_userSignup'), organizerSignup: c('a_organizerSignup'), ticketSale: c('a_ticketSale'), eventCreated: c('a_eventCreated') },
      } });
      toast('Notification settings saved'); pageAdmin('settings', null, new URLSearchParams());
    } catch (err) { showErr('nErr', err.message); }
  };
  const test = async (channel) => {
    const to = prompt(channel === 'sms' ? 'Send a test text to which mobile number?' : 'Send a test email to which address?', channel === 'sms' ? (me.phone || '') : me.email);
    if (!to) return;
    try {
      const { result } = await api('/api/admin/notifications/test', { method: 'POST', body: { channel, to } });
      toast(result.status === 'sent' ? 'Test sent ✓' : result.status === 'preview' ? 'Saved in preview mode (provider not connected)' : 'Failed: ' + result.detail, result.status === 'failed');
    } catch (err) { toast(err.message, true); }
  };
  document.getElementById('testEmail').onclick = () => test('email');
  document.getElementById('testSms').onclick = () => test('sms');
}

async function adminMessages(body, params) {
  const channel = params.get('channel') || '', q = params.get('q') || '';
  const { notifications } = await api(`/api/admin/notifications?channel=${encodeURIComponent(channel)}&q=${encodeURIComponent(q)}`);
  const st = { sent: 'published', preview: 'draft', failed: 'cancelled', pending: 'draft' };
  body.innerHTML = `
    <form class="toolbar" id="mf">
      <input name="q" placeholder="Search recipient, subject or type…" value="${esc(q)}" />
      <select name="channel">${[['', 'Emails & texts'], ['email', 'Emails only'], ['sms', 'Texts only']].map(([v, l]) => `<option value="${v}" ${v === channel ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <button class="btn btn-blue">Filter</button>
      <a class="btn btn-ghost" href="#/admin/settings" style="margin-left:auto">⚙ Connect email / SMS</a>
    </form>
    <p class="muted small">Every email and text the site sends is logged here (latest 300). <strong>Preview</strong> = not sent because the provider is not connected yet.</p>
    ${notifications.length ? `<div class="table-wrap"><table><thead><tr><th>When</th><th>Type</th><th>To</th><th>Subject / message</th><th>Status</th><th></th></tr></thead><tbody>
    ${notifications.map((n) => `<tr>
      <td class="small">${esc(fmtShort(n.createdAt))}</td>
      <td>${n.channel === 'sms' ? '📱 Text' : '✉️ Email'}<div class="muted small">${esc(n.tag || '')}</div></td>
      <td class="small">${esc(n.to)}</td>
      <td>${esc(n.subject || '')}${n.attachments && n.attachments.length ? `<div class="muted small">📎 ${n.attachments.length} QR attachment${n.attachments.length > 1 ? 's' : ''}</div>` : ''}</td>
      <td><span class="badge ${st[n.status] || 'draft'}" title="${esc(n.detail || '')}">${esc(n.status)}</span></td>
      <td><button class="btn btn-ghost btn-sm" data-view="${esc(n.id)}">View</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty"><div class="big">✉️</div><h3>No messages yet</h3><p class="muted">Messages appear here when users register, events are created or tickets are sold.</p></div>'}
    <div id="msgView"></div>`;
  document.getElementById('mf').onsubmit = (e) => { e.preventDefault(); go('#/admin/messages?' + new URLSearchParams(new FormData(e.target))); };
  body.querySelectorAll('[data-view]').forEach((b) => (b.onclick = async () => {
    const { notification: n } = await api('/api/admin/notifications/' + b.dataset.view);
    const v = document.getElementById('msgView');
    v.innerHTML = `<div class="panel" style="margin-top:20px">
      <div class="section-head"><div><h3 style="margin:0">${esc(n.subject || 'Text message')}</h3><div class="muted small">To ${esc(n.to)} · ${esc(fmtShort(n.createdAt))} · ${esc(n.status)}${n.detail ? ' — ' + esc(n.detail) : ''}</div></div><button class="btn btn-ghost btn-sm" id="closeMsg">Close</button></div>
      ${n.channel === 'email' ? '<iframe id="msgFrame" sandbox="" style="width:100%;height:720px;border:1px solid #e5e7eb;border-radius:12px;background:#fff"></iframe>' : `<div class="sms-bubble">${esc(n.text)}</div>`}
    </div>`;
    if (n.channel === 'email') document.getElementById('msgFrame').srcdoc = n.html || '';
    document.getElementById('closeMsg').onclick = () => (v.innerHTML = '');
    v.scrollIntoView({ behavior: 'smooth' });
  }));
}

// ---------- sales reports (admin: all events + card data; organizer: own events) ----------
function downloadCsv(filename, header, rows) {
  const q = (x) => { const s = String(x ?? ''); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };
  const csv = '\ufeff' + [header, ...rows].map((r) => r.map(q).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function pageReports(adminBody, params) {
  const admin = !!adminBody;
  const host = adminBody || $app;
  if (!admin) $app.innerHTML = '<div class="loading">Loading report…</div>';
  else adminBody.innerHTML = '<div class="loading">Loading report…</div>';
  const qs = new URLSearchParams();
  for (const k of ['eventId', 'status', 'from', 'to']) if (params.get(k)) qs.set(k, params.get(k));
  const { report: r } = await api(`/api/${admin ? 'admin' : 'organizer'}/reports?${qs}`);
  const f = r.filters, s = r.summary;
  const base = admin ? '#/admin/reports' : '#/reports';
  const single = f.eventId ? r.byEvent[0] : null;
  const day = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
  const dt = (iso) => iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
  const cardTxt = (t) => t.cardLast4 ? `${t.cardBrand || 'Card'} •••• ${t.cardLast4}` : 'Free / no card';
  const maxDay = Math.max(1, ...r.byDay.map((d) => d.total));
  const evTitle = single ? single.title : 'All events';
  const period = f.from || f.to ? `${f.from ? day(f.from + 'T12:00') : 'start'} – ${f.to ? day(f.to + 'T12:00') : 'today'}` : 'All time';

  const html = `
    ${admin ? '' : `<div class="section-head"><div><a href="#/dashboard" class="small">← Dashboard</a><h1>📈 Sales reports</h1><div class="muted">${esc(me.organization || me.name)}</div></div></div>`}
    <form class="toolbar report-filters no-print" id="rf">
      <select name="eventId"><option value="">All events</option>${r.events.map((e) => `<option value="${esc(e.id)}" ${e.id === f.eventId ? 'selected' : ''}>${esc(e.title)} — ${esc(day(e.startsAt))}</option>`).join('')}</select>
      <label class="rf-date">From <input type="date" name="from" value="${esc(f.from)}" /></label>
      <label class="rf-date">To <input type="date" name="to" value="${esc(f.to)}" /></label>
      <select name="status">${[['paid', 'Paid orders'], ['refunded', 'Refunded only'], ['all', 'Paid + refunded']].map(([v, l]) => `<option value="${v}" ${v === f.status ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <button class="btn btn-blue">Run report</button>
    </form>

    <div class="export-panel no-print" id="exportPanel">
      <div class="export-head"><strong>⬇ Download this report</strong><span class="muted small">Uses the filters above. Pick what to include, then choose a format.</span></div>
      <div class="export-sections">
        ${[['summary', 'Summary totals'], ['days', 'Sales by day'], ['events', single ? 'Ticket types' : 'Sales by event'], ...(admin ? [['cards', 'Tickets per card']] : []), ['transactions', 'Transactions'], ['attendees', 'Attendee list']].map(([v, l]) => `<label class="check"><input type="checkbox" name="xs" value="${v}" checked /> ${l}</label>`).join('')}
      </div>
      <div class="export-buttons">
        <button type="button" class="btn btn-export x-pdf" data-fmt="pdf">📄 PDF</button>
        <button type="button" class="btn btn-export x-docx" data-fmt="docx">📝 Word</button>
        <button type="button" class="btn btn-export x-xlsx" data-fmt="xlsx">📊 Excel</button>
        <button type="button" class="btn btn-export x-csv" data-fmt="csv">🧾 CSV</button>
        <button type="button" class="btn btn-ghost" id="rPrint">🖨 Print</button>
      </div>
    </div>

    <div class="report-title"><h2 style="margin:0">${esc(evTitle)}</h2><div class="muted small">${esc(period)} · ${f.status === 'all' ? 'paid + refunded' : f.status === 'refunded' ? 'refunded orders' : 'paid orders'} · generated ${esc(dt(r.generatedAt))}</div></div>

    <div class="stats report-stats">
      <div class="stat"><div class="muted small">Tickets sold</div><div class="num">${s.tickets.toLocaleString()}</div><div class="muted small">${s.orders} orders · ${s.checkedIn} checked in${s.compTickets ? ` · 🎁 ${s.compTickets} comps` : ''}</div></div>
      <div class="stat"><div class="muted small">Ticket sales${admin ? ' (to organizers)' : ' (your revenue)'}</div><div class="num">${money(s.grossSales)}</div><div class="muted small">avg order ${money(s.avgOrder)}</div></div>
      <div class="stat"><div class="muted small">${admin ? 'Platform fees (yours)' : 'Service fees paid by buyers'}</div><div class="num">${money(s.fees)}</div><div class="muted small">total collected ${money(s.totalCollected)}</div></div>
      <div class="stat"><div class="muted small">Buyers${admin ? ' · cards' : ''}</div><div class="num">${s.buyers}${admin ? ` <span style="font-size:1rem;color:var(--muted)">· ${s.cards} cards</span>` : ''}</div><div class="muted small">${s.refundedOrders} refunded (${money(s.refundedAmount)})</div></div>
    </div>

    <div class="report-section">
      <div class="section-head"><h3>📅 Sales by day</h3></div>
      ${r.byDay.length ? `<div class="bars">${r.byDay.slice(-31).map((d) => `<div class="bar" title="${esc(day(d.date + 'T12:00'))}: ${d.tickets} tickets, ${money(d.total)}"><div class="bar-fill" style="height:${Math.max(4, Math.round((d.total / maxDay) * 100))}%"></div><span>${esc(new Date(d.date + 'T12:00').toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }))}</span><b>${d.tickets}</b></div>`).join('')}</div><div class="muted small">Bar height = money collected; number = tickets sold that day${r.byDay.length > 31 ? ' (last 31 sales days shown)' : ''}.</div>` : '<p class="muted">No sales in this period.</p>'}
    </div>

    <div class="report-section">
      <div class="section-head"><h3>🎪 ${single ? 'Ticket types' : 'Sales by event'}</h3><button class="btn btn-ghost btn-sm no-print" id="csvEvents">⬇ CSV</button></div>
      ${single ? `<div class="table-wrap"><table><thead><tr><th>Ticket type</th><th>Price</th><th>Sold (period)</th><th>Capacity</th><th>Revenue</th></tr></thead><tbody>
        ${single.tiers.map((t) => `<tr><td><strong>${esc(t.name)}</strong></td><td>${t.price ? money(t.price) : 'Free'}</td><td>${t.sold}</td><td>${t.quantity}</td><td><strong>${money(t.revenue)}</strong></td></tr>`).join('')}
        <tr class="total-row"><td>Total</td><td></td><td>${single.tickets}</td><td>${single.capacity}</td><td>${money(single.gross)}</td></tr></tbody></table></div>`
      : `<div class="table-wrap"><table><thead><tr><th>Event</th>${admin ? '<th>Organizer</th>' : ''}<th>Orders</th><th>Tickets</th><th>Sold / capacity (all time)</th><th>Ticket sales</th><th>Fees</th><th>Refunds</th><th>Checked in</th></tr></thead><tbody>
        ${r.byEvent.map((e) => `<tr><td><a href="${base}?${new URLSearchParams({ ...Object.fromEntries(qs), eventId: e.id })}"><strong>${esc(e.title)}</strong></a><div class="muted small">${esc(day(e.startsAt))} · ${esc(e.venue)}</div></td>${admin ? `<td class="small">${esc(e.organizer)}</td>` : ''}<td>${e.orders}</td><td>${e.tickets}</td><td>${e.soldAllTime} / ${e.capacity}<div class="progress"><div style="width:${e.capacity ? Math.round((e.soldAllTime / e.capacity) * 100) : 0}%"></div></div></td><td><strong>${money(e.gross)}</strong></td><td>${money(e.fees)}</td><td>${e.refunds}</td><td>${e.checkedIn}</td></tr>`).join('') || `<tr><td colspan="9" class="muted">No events</td></tr>`}
        <tr class="total-row"><td>Total</td>${admin ? '<td></td>' : ''}<td>${s.orders}</td><td>${s.tickets}</td><td></td><td>${money(s.grossSales)}</td><td>${money(s.fees)}</td><td>${s.refundedOrders}</td><td>${s.checkedIn}</td></tr></tbody></table></div>`}
    </div>

    ${admin ? `<div class="report-section">
      <div class="section-head"><h3>💳 Tickets purchased per card</h3><button class="btn btn-ghost btn-sm no-print" id="csvCards">⬇ CSV</button></div>
      <p class="muted small" style="margin-top:-6px">Grouped by a secure card fingerprint, so the same card is recognized across orders without storing the card number. Flags highlight cards worth a second look.</p>
      ${r.byCard.length ? `<div class="table-wrap"><table><thead><tr><th>Card</th><th>Name on card</th><th>Buyer email(s)</th><th>Orders</th><th>Tickets</th><th>Total spent</th><th>Events</th><th>First / last purchase</th><th>Flags</th></tr></thead><tbody>
        ${r.byCard.map((c) => `<tr><td><strong>${esc(c.brand)} •••• ${esc(c.last4)}</strong>${c.fingerprint.startsWith('legacy_') ? '<div class="muted small">older order</div>' : ''}</td><td class="small">${c.holders.map(esc).join('<br>') || '—'}</td><td class="small">${c.emails.map(esc).join('<br>')}</td><td>${c.orders}${c.refunds ? ` <span class="muted small">(+${c.refunds} refunded)</span>` : ''}</td><td><strong>${c.tickets}</strong></td><td><strong>${money(c.total)}</strong></td><td class="small">${c.events.map(esc).join('<br>')}</td><td class="small">${esc(day(c.first))}<br>${esc(day(c.last))}</td><td>${c.flags.map((x) => `<span class="badge draft" style="display:inline-block;margin:1px 0">${esc(x)}</span>`).join(' ') || '<span class="muted small">—</span>'}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">No card payments in this period.</p>'}
    </div>` : ''}

    <div class="report-section">
      <div class="section-head"><h3>🧾 Transactions & attendees (${r.transactions.length})</h3>
        <div class="actions no-print"><input class="rf-search" id="txSearch" placeholder="Filter by name, email, phone, code${admin ? ', card' : ''}…" /><button class="btn btn-ghost btn-sm" id="csvTx">⬇ Orders CSV</button><button class="btn btn-ghost btn-sm" id="csvTickets">⬇ Attendee list CSV</button></div></div>
      ${r.transactions.length ? `<div class="table-wrap"><table class="tx-table"><thead><tr><th>Sale date</th><th>Order</th>${single ? '' : '<th>Event</th>'}<th>Attendee / buyer</th>${admin ? '<th>Card</th>' : ''}<th>Tickets</th><th>Amount</th><th>Status</th></tr></thead><tbody>
        ${r.transactions.map((t) => `<tr data-search="${esc([t.buyerName, t.buyerEmail, t.buyerPhone, t.ref, t.event, ...t.codes, admin ? `${t.cardBrand} ${t.cardLast4} ${t.cardHolder}` : ''].join(' ').toLowerCase())}">
          <td class="small">${esc(dt(t.createdAt))}</td>
          <td><span class="code" style="font-size:.8rem">${esc(t.ref)}</span></td>
          ${single ? '' : `<td class="small">${esc(t.event)}</td>`}
          <td><strong>${esc(t.buyerName)}</strong><div class="muted small">${esc(t.buyerEmail)}${t.buyerPhone ? '<br>' + esc(t.buyerPhone) : ''}</div></td>
          ${admin ? `<td class="small"><strong>${esc(cardTxt(t))}</strong>${t.cardHolder ? '<br>' + esc(t.cardHolder) : ''}</td>` : ''}
          <td class="small"><strong>${t.qty}</strong> · ${t.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(', ')}<div class="muted">${t.codes.map(esc).join(', ')}</div>${t.checkedIn ? `<div class="checked">✓ ${t.checkedIn} checked in</div>` : ''}</td>
          <td><strong>${money(t.total)}</strong><div class="muted small">${money(t.subtotal)} + ${money(t.fees)} fees</div></td>
          <td>${t.status === 'refunded' ? `<span class="badge cancelled">Refunded</span><div class="muted small">${esc(day(t.refundedAt))}</div>` : t.comp ? `<span class="badge comp">🎁 Comp</span>${t.issuedBy ? `<div class="muted small">by ${esc(t.issuedBy)}</div>` : ''}` : '<span class="badge published">Paid</span>'}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty"><div class="big">🧾</div><h3>No sales match these filters</h3></div>'}
    </div>`;

  if (admin) adminBody.innerHTML = html; else $app.innerHTML = html;

  const rf = host.querySelector('#rf');
  rf.onsubmit = (e) => {
    e.preventDefault();
    const p = new URLSearchParams();
    for (const [k, v] of new FormData(rf)) if (v) p.set(k, v);
    go(`${base}?${p}`);
  };
  rf.querySelector('[name=eventId]').onchange = () => rf.requestSubmit();
  host.querySelector('#rPrint').onclick = () => window.print();
  host.querySelectorAll('.btn-export').forEach((b) => b.onclick = async () => {
    const secs = [...host.querySelectorAll('input[name=xs]:checked')].map((i) => i.value);
    if (!secs.length) return toast('Tick at least one section to include', true);
    const p = new URLSearchParams(qs); p.set('format', b.dataset.fmt); p.set('sections', secs.join(','));
    const label = b.innerHTML; b.disabled = true; b.innerHTML = '⏳ Preparing…';
    try {
      const res = await fetch(`${TJ.rest}${admin ? 'admin' : 'organizer'}/reports/export?${p}`, { credentials: 'same-origin', headers: { 'X-WP-Nonce': TJ.nonce } });
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || 'Export failed'); }
      const blob = await res.blob();
      const name = (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || `ticketjunkies-report.${b.dataset.fmt}`;
      const url = URL.createObjectURL(blob);
      const el = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.appendChild(el); el.click(); el.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(`Downloaded ${name}`);
    } catch (e) { toast(e.message, true); }
    finally { b.disabled = false; b.innerHTML = label; }
  });
  const slug = (single ? single.title : 'all-events').replace(/[^\w]+/g, '-').toLowerCase();
  const stamp = new Date().toISOString().slice(0, 10);
  const tsv = host.querySelector('#txSearch');
  if (tsv) tsv.oninput = () => { const q = tsv.value.toLowerCase().trim(); host.querySelectorAll('.tx-table tbody tr').forEach((tr) => { tr.style.display = !q || tr.dataset.search.includes(q) ? '' : 'none'; }); };
  host.querySelector('#csvTx').onclick = () => downloadCsv(`ticketjunkies-orders-${slug}-${stamp}.csv`,
    ['Sale date', 'Order #', 'Event', 'Event date', 'Buyer name', 'Email', 'Phone', ...(admin ? ['Card brand', 'Card last 4', 'Name on card', 'Card fingerprint'] : []), 'Tickets (qty)', 'Ticket types', 'Ticket codes', 'Checked in', 'Ticket sales', 'Fees', 'Total', 'Status', 'Refunded on'],
    r.transactions.map((t) => [dt(t.createdAt), t.ref, t.event, dt(t.eventDate), t.buyerName, t.buyerEmail, t.buyerPhone, ...(admin ? [t.cardBrand, t.cardLast4, t.cardHolder, t.cardFingerprint] : []), t.qty, t.items.map((i) => `${i.qty}x ${i.name}`).join('; '), t.codes.join(' '), t.checkedIn, t.subtotal.toFixed(2), t.fees.toFixed(2), t.total.toFixed(2), t.status, t.refundedAt ? dt(t.refundedAt) : '']));
  host.querySelector('#csvTickets').onclick = () => downloadCsv(`ticketjunkies-attendees-${slug}-${stamp}.csv`,
    ['Ticket code', 'Event', 'Ticket type', 'Price', 'First name', 'Last name', 'Email', 'Phone', 'Order #', 'Sale date', 'Order status', ...(admin ? ['Card'] : [])],
    r.transactions.flatMap((t) => { const types = t.items.flatMap((i) => Array(i.qty).fill(i)); return t.codes.map((c, k) => [c, t.event, types[k]?.name || '', (types[k]?.price ?? 0).toFixed(2), t.buyerFirstName, t.buyerLastName, t.buyerEmail, t.buyerPhone, t.ref, dt(t.createdAt), t.status, ...(admin ? [cardTxt(t)] : [])]); }));
  host.querySelector('#csvEvents').onclick = () => single
    ? downloadCsv(`ticketjunkies-ticket-types-${slug}-${stamp}.csv`, ['Ticket type', 'Price', 'Sold', 'Capacity', 'Revenue'], single.tiers.map((t) => [t.name, t.price.toFixed(2), t.sold, t.quantity, t.revenue.toFixed(2)]))
    : downloadCsv(`ticketjunkies-events-${stamp}.csv`, ['Event', 'Event date', 'Venue', ...(admin ? ['Organizer'] : []), 'Orders', 'Tickets', 'Sold (all time)', 'Capacity', 'Ticket sales', 'Fees', 'Total collected', 'Refunds', 'Checked in'],
      r.byEvent.map((e) => [e.title, dt(e.startsAt), e.venue, ...(admin ? [e.organizer] : []), e.orders, e.tickets, e.soldAllTime, e.capacity, e.gross.toFixed(2), e.fees.toFixed(2), e.total.toFixed(2), e.refunds, e.checkedIn]));
  const cc = host.querySelector('#csvCards');
  if (cc) cc.onclick = () => downloadCsv(`ticketjunkies-cards-${slug}-${stamp}.csv`,
    ['Card brand', 'Last 4', 'Card fingerprint', 'Name(s) on card', 'Buyer email(s)', 'Orders', 'Refunded orders', 'Tickets', 'Total spent', 'Events', 'First purchase', 'Last purchase', 'Flags'],
    r.byCard.map((c) => [c.brand, c.last4, c.fingerprint, c.holders.join('; '), c.emails.join('; '), c.orders, c.refunds, c.tickets, c.total.toFixed(2), c.events.join('; '), dt(c.first), dt(c.last), c.flags.join('; ')]));
}

// ---------- QR scanner on the attendees page (door check-in) ----------
let scanStream = null;
async function startScanner(onCode) {
  const box = document.getElementById('scanner');
  const video = document.getElementById('scanVideo');
  const msg = document.getElementById('scanMsg');
  if (scanStream) { scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; box.classList.add('hidden'); return; }
  let read;
  try { [scanStream, read] = await Promise.all([openCamera('environment'), makeQrReader()]); }
  catch (e) { if (scanStream) scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; toast(e.message, true); return; }
  const stream = scanStream;
  box.classList.remove('hidden');
  video.srcObject = stream; await video.play().catch(() => {});
  let last = '', lastAt = 0;
  const tick = async () => {
    if (scanStream !== stream) return;
    try {
      const code = video.readyState >= 2 ? ticketCodeIn(await read(video)) : '';
      if (code && (code !== last || Date.now() - lastAt > 4000)) { last = code; lastAt = Date.now(); msg.textContent = 'Scanned ' + code; onCode(code); }
    } catch {}
    setTimeout(tick, 250);
  };
  tick();
}
window.addEventListener('hashchange', () => { if (scanStream) { scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; } });

// ---------- mobile app: install (PWA), offline tickets, native app shell ----------
const TJ_HOME_PATH = (() => { try { return new URL(TJ.home, location.href).pathname; } catch { return '/'; } })();
const APP_URLS = { sw: TJ_HOME_PATH + '?tj_sw=1', swScope: TJ_HOME_PATH, manifest: TJ_HOME_PATH + '?tj_manifest=main', scannerManifest: TJ_HOME_PATH + '?tj_manifest=scanner', jsqr: TJ.assets + 'vendor/jsQR.js?v=1.4.0', appleIcon: TJ.assets + 'img/apple-touch-icon.png', scannerIcon: TJ.assets + 'img/scanner-touch.png', icon: TJ.assets + 'img/icon-192.png', scannerIconBig: TJ.assets + 'img/scanner-192.png' };
// The App Store / Google Play app adds "TicketJunkiesApp" to its browser name, so the site knows it is inside the app.
const IS_NATIVE = /TicketJunkiesApp/.test(navigator.userAgent) || !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_ANDROID = /Android/i.test(navigator.userAgent);
const isStandalone = () => IS_NATIVE || (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
if (IS_NATIVE) document.documentElement.setAttribute('data-tj-app', 'native');
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; setTimeout(maybeAppBanner, 1500); });
window.addEventListener('appinstalled', () => { installEvt = null; hideAppBanner(); toast('🎉 App installed — find it on your home screen'); });
window.addEventListener('offline', () => toast('📶 You\'re offline — your saved tickets still open', true));
window.addEventListener('online', () => toast('✓ Back online'));

// Points "Add to Home Screen" / "Install" at the right app: TicketJunkies, or TJ Scanner on the door-scanner screen.
function setAppManifest(scanner) {
  const head = document.head;
  const tag = (sel, make) => head.querySelector(sel) || head.appendChild(make());
  const link = tag('link[rel="manifest"]', () => Object.assign(document.createElement('link'), { rel: 'manifest' }));
  const href = scanner ? APP_URLS.scannerManifest : APP_URLS.manifest;
  if (link.getAttribute('href') !== href) link.setAttribute('href', href);
  const title = tag('meta[name="apple-mobile-web-app-title"]', () => Object.assign(document.createElement('meta'), { name: 'apple-mobile-web-app-title' }));
  title.setAttribute('content', scanner ? 'TJ Scanner' : 'TicketJunkies');
  const cap = tag('meta[name="apple-mobile-web-app-capable"]', () => Object.assign(document.createElement('meta'), { name: 'apple-mobile-web-app-capable' }));
  cap.setAttribute('content', 'yes');
  const icon = tag('link[rel="apple-touch-icon"]', () => Object.assign(document.createElement('link'), { rel: 'apple-touch-icon' }));
  if (!icon.dataset.tjOrig) icon.dataset.tjOrig = icon.getAttribute('href') || APP_URLS.appleIcon;
  const iconHref = scanner ? APP_URLS.scannerIcon : icon.dataset.tjOrig;
  if (icon.getAttribute('href') !== iconHref) icon.setAttribute('href', iconHref);
}

function registerAppWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  if (window.TJ_CONFIG && window.TJ_CONFIG.editor) return;
  const reg = () => navigator.serviceWorker.register(APP_URLS.sw, { scope: APP_URLS.swScope }).catch(() => {});
  if (document.readyState === 'complete') reg(); else window.addEventListener('load', reg);
}
// Saved tickets and pages are removed from this device when someone logs out.
function clearAppData() {
  try { if (window.caches) caches.keys().then((ks) => ks.filter((k) => /^tj-(data|pages)/.test(k)).forEach((k) => caches.delete(k))); } catch {}
}
// Loads every ticket QR code once, so the tickets still open with no signal at the door.
function warmTicketsOffline() {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return;
  const urls = new Set([...$app.querySelectorAll('img.stub-qr, .big-ticket img')].map((i) => i.getAttribute('src')).filter(Boolean));
  urls.forEach((u) => fetch(u, { credentials: 'same-origin' }).catch(() => {}));
}

function installHelpHtml(kind) {
  const name = kind === 'scanner' ? 'TJ Scanner' : 'TicketJunkies';
  if (isStandalone()) return `<p>✅ You're already using the ${esc(name)} app.</p>`;
  if (IS_IOS) return `<ol class="install-steps">
      <li>Open this page in your <strong>browser</strong>${kind === 'scanner' ? ' (stay on the scanner screen)' : ''}.</li>
      <li>Tap the <strong>Share</strong> button <span class="ios-share" aria-hidden="true">⬆︎</span> at the bottom (or top) of the screen.</li>
      <li>Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
    </ol><p class="muted small">The ${esc(name)} icon appears on your home screen and opens full-screen like any app.</p>`;
  if (IS_ANDROID) return `<ol class="install-steps">
      <li>Open this page in <strong>Chrome</strong>${kind === 'scanner' ? ' (stay on the scanner screen)' : ''}.</li>
      <li>Tap the <strong>⋮ menu</strong> in the top corner.</li>
      <li>Tap <strong>Install app</strong> (or <strong>Add to Home screen</strong>), then <strong>Install</strong>.</li>
    </ol>`;
  return `<ol class="install-steps">
      <li>In Chrome or Edge, click the <strong>install icon</strong> <span aria-hidden="true">⊕</span> at the right end of the address bar.</li>
      <li>Click <strong>Install</strong>.</li>
    </ol><p class="muted small">On a phone? Open this page on your phone to add it to your home screen.</p>`;
}
function openInstallHelp(kind) {
  document.getElementById('installModal')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'installModal'; wrap.className = 'modal-backdrop';
  wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Install the app">
    <div class="modal-head"><h3>📲 Install ${kind === 'scanner' ? 'TJ Scanner' : 'the TicketJunkies app'}</h3><button class="modal-x" aria-label="Close">×</button></div>
    ${installHelpHtml(kind)}
    <div style="text-align:right;margin-top:10px"><button class="btn btn-primary btn-sm" data-close>Got it</button></div></div>`;
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('.modal-x,[data-close]')) close(); });
  tjFloat().appendChild(wrap);
}
async function installApp(kind = 'main') {
  setAppManifest(kind === 'scanner');
  if (installEvt && !isStandalone()) {
    const e = installEvt; installEvt = null;
    // If the browser blocks its own install pop-up, show the written steps instead so the button always does something
    try { await e.prompt(); const r = await e.userChoice; if (r && r.outcome === 'accepted') { hideAppBanner(); return; } } catch { installEvt = e; openInstallHelp(kind); }
    return;
  }
  openInstallHelp(kind);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-install]');
  if (b) { e.preventDefault(); $nav.classList.remove('open'); installApp(b.dataset.install || 'main'); }
});

// Small "Get the app" bar for phone visitors (not inside the app, not on the scanner/admin screens, easy to dismiss)
function hideAppBanner() { document.getElementById('appBannerHost')?.remove(); }
function maybeAppBanner() {
  if (isStandalone() || document.getElementById('appBannerHost')) return;
  if (!IS_IOS && !IS_ANDROID && !installEvt) return;
  if (!installEvt && !IS_IOS) return;
  try { if (Number(localStorage.getItem('tj_app_banner_hide') || 0) > Date.now()) return; } catch {}
  if (/^#\/(scan|admin|checkout|cart|app)/.test(location.hash || '')) return;
  const host = document.createElement('div'); host.id = 'appBannerHost'; host.className = 'tj-root';
  host.innerHTML = `<div class="app-banner" role="region" aria-label="Get the app">
    <img src="${esc(APP_URLS.icon)}" alt="" width="44" height="44" />
    <div class="app-banner-text"><strong>Get the TicketJunkies app</strong><span>Your tickets on your home screen — even offline</span></div>
    <button class="btn btn-primary btn-sm" data-install="main">Install</button>
    <button class="app-banner-x" aria-label="Not now">×</button></div>`;
  host.querySelector('.app-banner-x').onclick = () => { try { localStorage.setItem('tj_app_banner_hide', String(Date.now() + 14 * 86400000)); } catch {} hideAppBanner(); };
  document.body.appendChild(host);
}

// ---------- "Get the app" page ----------
function pageApp() {
  const inApp = isStandalone();
  const canScan = me && (me.role === 'organizer' || me.role === 'admin');
  $app.innerHTML = `
    <div class="app-hero">
      <img src="${esc(APP_URLS.icon)}" alt="" width="84" height="84" />
      <h1 class="display">Take TicketJunkies with you</h1>
      <p class="muted">Install the app on your phone: one tap to open, your tickets ready at the door — even with no signal.</p>
    </div>
    <div class="app-cards">
      <div class="panel app-card">
        <div class="app-card-head"><img src="${esc(APP_URLS.icon)}" alt="" width="56" height="56" /><div><h2>TicketJunkies</h2><div class="muted small">For everyone · iPhone, Android & computer</div></div></div>
        <ul class="app-feats">
          <li>🎟️ All your tickets and QR codes in one place</li>
          <li>📶 Tickets open offline — no signal needed at the door</li>
          <li>⚡ Opens instantly, full-screen, from your home screen</li>
          <li>🛒 Browse events and check out in a few taps</li>
        </ul>
        ${inApp ? '<div class="notice">✅ You\'re using the app right now.</div>' : '<button class="btn btn-primary" data-install="main">📲 Install the app</button>'}
      </div>
      <div class="panel app-card">
        <div class="app-card-head"><img src="${esc(APP_URLS.scannerIconBig)}" alt="" width="56" height="56" style="border-radius:12px" /><div><h2>TJ Scanner</h2><div class="muted small">For promoters & door staff</div></div></div>
        <ul class="app-feats">
          <li>📷 Scan ticket QR codes with the phone camera</li>
          <li>✅ Instant green / red result with sound and vibration</li>
          <li>🚫 Stops duplicate entry — each ticket scans once</li>
          <li>📊 Live checked-in count for your event</li>
        </ul>
        ${canScan ? '<a class="btn btn-blue" href="#/scan">📷 Open the scanner</a>' : me ? '<p class="muted small">The scanner is for organizer accounts. <a href="#/register?role=organizer">Become an organizer</a></p>' : '<a class="btn btn-blue" href="#/login?next=%23%2Fscan">Log in to open the scanner</a>'}
        <p class="muted small" style="margin-top:10px">Tip: open the scanner, then install it from there — it gets its own home-screen icon.</p>
      </div>
    </div>`;
}

// ---------- QR reading (built-in detector on Android/Chrome, small JS reader on iPhone/Safari) ----------
let jsQRLoading = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  return (jsQRLoading ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = APP_URLS.jsqr; s.async = true;
    // Some WordPress themes load an AMD module loader; hide it for a moment so the reader attaches to window.
    const amd = typeof window.define === 'function' && window.define.amd ? window.define : null;
    if (amd) window.define = undefined;
    const done = () => { if (amd) window.define = amd; };
    s.onload = () => { done(); window.jsQR ? ok(window.jsQR) : no(new Error('The QR reader did not load')); };
    s.onerror = () => { done(); jsQRLoading = null; no(new Error('The QR reader did not load — check your connection')); };
    document.head.appendChild(s);
  }));
}
async function makeQrReader() {
  if ('BarcodeDetector' in window) {
    try {
      const fmts = await BarcodeDetector.getSupportedFormats();
      if (fmts.includes('qr_code')) { const d = new BarcodeDetector({ formats: ['qr_code'] }); return async (video) => { const c = await d.detect(video); return (c[0] && c[0].rawValue) || ''; }; }
    } catch {}
  }
  const jsQR = await loadJsQR();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let flip = false;
  return async (video) => {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return '';
    const s = Math.min(1, 640 / Math.max(vw, vh));
    const w = Math.round(vw * s), h = Math.round(vh * s);
    canvas.width = w; canvas.height = h;
    ctx.drawImage(video, 0, 0, w, h);
    flip = !flip; // alternate normal / inverted (white-on-black) codes between frames to stay fast
    const r = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: flip ? 'dontInvert' : 'onlyInvert' });
    return r ? r.data : '';
  };
}
const ticketCodeIn = (raw) => { const m = String(raw || '').trim().toUpperCase().match(/TJ-[0-9A-F]{8}/); return m ? m[0] : ''; };
async function openCamera(facing = 'environment') {
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('The camera needs a secure (https) connection');
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (e) {
    if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw new Error('Camera permission was denied — allow the camera in your browser/app settings, then try again');
    if (e && e.name === 'NotFoundError') throw new Error('No camera was found on this device');
    throw new Error('Could not start the camera');
  }
}


// ---------- store app (App Store / Google Play): bottom tab bar like a native app ----------
const TAB_ICONS = {
  events: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/></svg>',
  tickets: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5V6a1.5 1.5 0 0 1 1.5-1.5h15A1.5 1.5 0 0 1 21 6v2.5a3.5 3.5 0 0 0 0 7V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18v-2.5a3.5 3.5 0 0 0 0-7z"/><path d="M14.5 4.5v15" stroke-dasharray="2 2.5"/></svg>',
  scan: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M3 12h18"/></svg>',
  cart: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3.5h3l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.4a1.5 1.5 0 0 0 1.5-1.1L21 8H6.3"/></svg>',
  menu: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/></svg>',
};
function renderAppTabs() {
  if (!IS_NATIVE) return;
  let host = document.getElementById('appTabsHost');
  if (!host) {
    host = document.createElement('div'); host.id = 'appTabsHost'; host.className = 'tj-root';
    document.body.appendChild(host);
    host.addEventListener('click', (e) => {
      const m = e.target.closest('[data-tab-menu]');
      if (m) { e.preventDefault(); if (!me) return go('#/login'); $nav.classList.toggle('open'); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      if (e.target.closest('a')) $nav.classList.remove('open');
    });
  }
  const seg = parseHash().parts[0] || '';
  const organizer = me && (me.role === 'organizer' || me.role === 'admin');
  const items = me && me.role === 'scanner' ? [['scan', '#/scan', 'Ticket Scanner', seg === 'scan'], ['menu', '#', 'Account', false]] : [
    ['events', '#/', 'Events', seg === '' || seg === 'event'],
    ['tickets', me ? '#/tickets' : '#/login?next=%23%2Ftickets', 'Tickets', seg === 'tickets' || seg === 'order' || seg === 't'],
    organizer ? ['scan', '#/scan', 'Ticket Scanner', seg === 'scan'] : ['cart', '#/cart', 'Cart', seg === 'cart' || seg === 'checkout'],
    ['menu', '#', me ? 'Account' : 'Log in', ['login', 'register', 'dashboard', 'create', 'edit', 'attendees', 'reports', 'admin'].includes(seg)],
  ];
  const n = cartCount();
  host.innerHTML = '<div class="app-tabs-space" aria-hidden="true"></div><nav class="app-tabs" aria-label="App sections">' + items.map(([k, href, label, on]) =>
    `<a href="${href}" class="app-tab${on ? ' on' : ''}" ${k === 'menu' ? 'data-tab-menu' : ''} ${on ? 'aria-current="page"' : ''}>${TAB_ICONS[k]}${k === 'cart' && n ? `<b class="app-tab-badge">${n}</b>` : ''}<span>${label}</span></a>`).join('') + '</nav>';
}
window.addEventListener('storage', (e) => { if (e.key === CART_KEY) renderAppTabs(); });

// ---------- Door Scanner staff (organizer) ----------
// ---------- Admin Panel → Ticket Designs (how emailed and printed tickets look) ----------
async function adminTicketDesign(body) {
  let d = await api('/api/admin/ticket-design');
  const s = { ...d.settings };
  let saved = JSON.stringify(d.settings);
  const draw = () => {
    body.innerHTML = `
      <div class="section-head"><div><h2>🎫 Ticket Designs</h2><p class="muted">Pick how the tickets your customers get look — in their email and in the printable PDF. Every new ticket email and PDF uses the design you save here.</p></div></div>
      <div class="seo-card"><div class="pf-rows">
        <label class="pf-row"><span class="pf-sw"><input type="checkbox" id="tdFlyer" ${s.showFlyer ? 'checked' : ''} /><i></i></span><span><strong>Show the event flyer on tickets</strong><span class="small muted">Puts the event's flyer on the tickets sent to customers and in the PDF. Events without a flyer simply show the ticket.</span></span></label>
      </div></div>
      <div class="td-grid" role="radiogroup" aria-label="Ticket design">${d.designs.map((x) => `
        <div class="td-card${s.design === x.key ? ' on' : ''}" data-k="${esc(x.key)}">
          <label class="td-pick"><input type="radio" name="tdD" value="${esc(x.key)}" ${s.design === x.key ? 'checked' : ''} /><span><strong>${esc(x.name)}</strong><span class="muted small">${esc(x.desc)}</span></span><em class="td-use">✓ Selected</em></label>
          <div class="td-frame"><iframe title="${esc(x.name)} ticket preview" sandbox="allow-same-origin" scrolling="no"></iframe></div>
          <button type="button" class="btn btn-ghost btn-sm" data-pdf="${esc(x.key)}">⬇ Download sample PDF</button>
        </div>`).join('')}</div>
      <p class="muted small">${d.sample.hasFlyer ? `Previews use your upcoming event “${esc(d.sample.event)}”.` : 'Previews use a sample event (add a published upcoming event with a flyer to see your own).'}${d.sample.hasFlyer && !d.sample.pdfFlyer ? ' Its flyer isn’t a JPEG photo, so it shows in emails but not in the PDF.' : ''}</p>
      <div class="actions td-actions"><button type="button" class="btn btn-primary" id="tdSave">Save ticket design</button><span class="muted small" id="tdState"></span></div>`;
    body.querySelectorAll('input[name=tdD]').forEach((r) => (r.onchange = () => { s.design = r.value; body.querySelectorAll('.td-card').forEach((c) => c.classList.toggle('on', c.dataset.k === s.design)); mark(); }));
    body.querySelector('#tdFlyer').onchange = (e) => { s.showFlyer = e.target.checked; mark(); previews(); };
    body.querySelectorAll('[data-pdf]').forEach((b) => (b.onclick = () => samplePdf(b)));
    body.querySelector('#tdSave').onclick = save;
    mark();
    previews();
  };
  const mark = () => { const el = body.querySelector('#tdState'); if (el) el.textContent = JSON.stringify({ design: s.design, showFlyer: s.showFlyer }) === saved ? '' : 'You have unsaved changes'; };
  const previews = () => body.querySelectorAll('.td-card').forEach(async (card) => {
    const fr = card.querySelector('iframe');
    try {
      const r = await api(`/api/admin/ticket-design/preview?design=${encodeURIComponent(card.dataset.k)}&flyer=${s.showFlyer ? 1 : 0}`);
      fr.onload = () => { try { fr.style.height = fr.contentDocument.documentElement.scrollHeight + 'px'; } catch {} };
      fr.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:14px;background:#f3f4f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1b1f2a}</style></head><body>${r.html}</body></html>`;
      setTimeout(() => { try { fr.style.height = fr.contentDocument.documentElement.scrollHeight + 'px'; } catch {} }, 900);
    } catch (err) { fr.srcdoc = `<p style="font-family:Arial;padding:12px">${esc(err.message)}</p>`; }
  });
  const samplePdf = async (b) => {
    const label = b.innerHTML; b.disabled = true; b.innerHTML = '⏳ Making PDF…';
    try {
      const res = await fetch(`${TJ.rest}admin/ticket-design/sample?design=${encodeURIComponent(b.dataset.pdf)}&flyer=${s.showFlyer ? 1 : 0}`, { credentials: 'same-origin', headers: { 'X-WP-Nonce': TJ.nonce } });
      if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || e.message || 'Could not make the sample PDF'); }
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: `TicketJunkies-sample-ticket-${b.dataset.pdf}.pdf` });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) { toast(err.message, true); } finally { b.disabled = false; b.innerHTML = label; }
  };
  const save = async () => {
    const b = body.querySelector('#tdSave'); b.disabled = true;
    try {
      d = await api('/api/admin/ticket-design', { method: 'PUT', body: { design: s.design, showFlyer: s.showFlyer } });
      saved = JSON.stringify(d.settings);
      toast('✓ Ticket design saved — new tickets use it');
      mark();
    } catch (err) { toast(err.message, true); } finally { b.disabled = false; }
  };
  draw();
}

// ---------- Printed Tickets (organizers order physical tickets; TicketJunkies prints them) ----------
const PRINT_STATUS = { awaiting_payment: ['Awaiting payment', 'draft'], paid: ['Paid', 'published'], printing: ['Printing', 'published'], ready: ['Ready', 'published'], delivered: ['Delivered', 'published'], cancelled: ['Cancelled', 'cancelled'] };
const printBadge = (st) => `<span class="badge ${(PRINT_STATUS[st] || [])[1] || 'draft'}">${esc((PRINT_STATUS[st] || [st])[0])}</span>`;
const PRINT_FIELDS_UI = [['promoter', 'Promotion name'], ['event', 'Event name'], ['when', 'Date & time'], ['where', 'Location'], ['tier', 'Ticket type'], ['seat', 'Table / seat number'], ['price', 'Price'], ['number', 'Ticket number'], ['logo', 'TicketJunkies logo'], ['extra', 'Extra line']];
const PRINT_LOGO_URL = typeof TJ !== 'undefined' && TJ && TJ.assets ? TJ.assets + 'img/logo.png' : '/logo.png';
const PRINT_COLOR_SLOTS = [['mainColor', 'Ticket colour'], ['textColor', 'Text'], ['accent', 'Highlight'], ['stubColor', 'Stub colour'], ['stubText', 'Stub text']];
const PRINT_PALETTE = ['#000000', '#1b1f2a', '#374151', '#6b7280', '#d1d5db', '#ffffff', '#fff7e6', '#f5e6c8', '#7f1d1d', '#dc2626', '#f43f5e', '#ec4899', '#db2777', '#a21caf', '#7c3aed', '#4c1d95', '#1e3a8a', '#2563eb', '#0ea5e9', '#00a3b4', '#0d9488', '#14532d', '#16a34a', '#84cc16', '#39ff14', '#facc15', '#ffd100', '#d4af37', '#f59e0b', '#eb742a', '#ea580c', '#78350f'];
const PRINT_THEMES = [
  ['Night', '#1b1f2a', '#ffffff', '#eb742a', '#ffffff', '#1b1f2a'],
  ['Gold VIP', '#0b0b0b', '#f5e6c8', '#d4af37', '#d4af37', '#0b0b0b'],
  ['Junkanoo', '#00a3b4', '#ffffff', '#ffd100', '#ffd100', '#0b0b0b'],
  ['Royal', '#1e3a8a', '#ffffff', '#facc15', '#ffffff', '#1e3a8a'],
  ['Red Carpet', '#7f1d1d', '#ffffff', '#facc15', '#ffffff', '#7f1d1d'],
  ['Party Pink', '#db2777', '#ffffff', '#fde047', '#ffffff', '#831843'],
  ['Purple', '#4c1d95', '#ffffff', '#f472b6', '#ffffff', '#4c1d95'],
  ['Neon', '#0b0b0f', '#ffffff', '#39ff14', '#39ff14', '#0b0b0f'],
  ['Island Green', '#14532d', '#ffffff', '#facc15', '#ffffff', '#14532d'],
  ['Sunset', '#ea580c', '#ffffff', '#fde047', '#fff7e6', '#7c2d12'],
  ['Ocean', '#0e7490', '#ffffff', '#fde68a', '#ffffff', '#0e7490'],
  ['Clean White', '#ffffff', '#111827', '#eb742a', '#f3f4f6', '#111827'],
];
function printColorsHtml(D, slot) {
  return `<div class="field"><label>Colour themes <span class="muted small">— one click sets every colour</span></label>
    <div class="prt-themes">${PRINT_THEMES.map(([n, m, , a, s], i) => `<button type="button" class="prt-theme" data-theme="${i}" title="${esc(n)}"><i style="background:${m}"><b style="background:${a}"></b></i><i style="background:${s}"></i><span>${esc(n)}</span></button>`).join('')}</div></div>
    <div class="field"><label>Colours <span class="muted small">— tap a part of the ticket, then pick its colour</span></label>
    <div class="prt-colors">${PRINT_COLOR_SLOTS.map(([k, l]) => `<button type="button" class="prt-color${k === slot ? ' on' : ''}" data-slot="${k}"><i style="background:${esc(D[k])}"></i><span>${l}</span></button>`).join('')}</div>
    <div class="prt-palette">${PRINT_PALETTE.map((c) => `<button type="button" data-pc="${c}" class="${String(D[slot]).toLowerCase() === c ? 'on' : ''}" style="background:${c}" title="${c}" aria-label="${c}"></button>`).join('')}<label class="prt-custom" title="Any colour">🎨 Any colour<input type="color" data-d="${slot}" value="${esc(D[slot])}" /></label></div></div>`;
}
const printEach = (qty, rates) => { let each = rates[0] ? rates[0].each : 0; for (const r of rates) if (qty >= r.from) each = r.each; return each; };
const r2 = (n) => Math.round(n * 100) / 100;
function printQuote(qty, method, s) {
  const each = printEach(qty, s.rates), tickets = r2(qty * each), delivery = method === 'delivery' ? s.deliveryFee : 0;
  return { qty, each, tickets, setup: s.setupFee, delivery, total: r2(tickets + s.setupFee + delivery) };
}
const printRatesText = (s) => s.rates.map((r, i) => `<li><b>${r.from}${s.rates[i + 1] ? '–' + (s.rates[i + 1].from - 1) : '+'}</b> tickets: <b>${money(r.each)}</b> each</li>`).join('');
const fmtPrintWhen = (v) => (v ? new Date(v).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
/** Downloads a PDF from the API (GET, or POST with a body), on both the stand-alone site and WordPress. */
/** Prints a PDF from the API: loads it in a hidden frame and opens the print window (falls back to a new tab). */
async function printPdfFile(url) {
  const wp = typeof TJ !== 'undefined' && typeof tjApi === 'function';
  const res = await fetch(wp ? tjApi(url) : url, { credentials: 'same-origin', headers: wp ? { 'X-WP-Nonce': TJ.nonce } : {} });
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || d.message || 'Could not make the PDF'); }
  const href = URL.createObjectURL(await res.blob());
  const old = document.getElementById('tjPrintFrame'); if (old) old.remove();
  const fr = Object.assign(document.createElement('iframe'), { id: 'tjPrintFrame', title: 'Print tickets', src: href });
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
  document.body.appendChild(fr);
  await new Promise((r) => { fr.onload = r; setTimeout(r, 5000); });
  try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch { window.open(href, '_blank'); }
  setTimeout(() => URL.revokeObjectURL(href), 300000);
}
async function downloadPdf(url, opts = {}) {
  const wp = typeof TJ !== 'undefined' && typeof tjApi === 'function';
  const headers = {};
  if (opts.body) headers['Content-Type'] = 'application/json';
  if (wp) headers['X-WP-Nonce'] = TJ.nonce;
  const res = await fetch(wp ? tjApi(url) : url, { method: opts.method || 'GET', credentials: 'same-origin', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || d.message || 'Could not make the PDF'); }
  const name = (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || 'TicketJunkies-printed-tickets.pdf';
  const href = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}
/** One printed ticket as HTML, laid out like the PDF (sizes scale with the ticket's width). */
// Shrink a ticket's top text until it clears the bottom row (ticket type, price, number, logo) — nothing gets cut off.
function printFitTickets(root) {
  root.querySelectorAll('.ptk').forEach((tk) => {
    const foot = tk.querySelector('.ptk-foot'); const main = tk.querySelector('.ptk-main'); if (!foot || !main) return;
    const kids = [...main.children].filter((c) => c !== foot);
    for (const s of [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65]) {
      tk.style.setProperty('--pk-s', s);
      const last = kids[kids.length - 1];
      if (!last || last.getBoundingClientRect().bottom <= foot.getBoundingClientRect().top - tk.clientWidth * 0.015) break;
    }
  });
}
// ---------------------------------------------------------------- Ticket Designer (printed tickets)
// Layers (text, photo, box, TicketJunkies logo) you can add, move, resize, restyle, hide, lock and reorder on the left part of the ticket.
// Sizes are in points (1/72 inch), the same numbers the print file uses, so the PDF matches what you see.
const TJD = { W: 276, MW: 192, H: 140.8 };
const TJD_FIELDS = [['{event}', 'Event name'], ['{date}', 'Date'], ['{time}', 'Time'], ['{when}', 'Date & time'], ['{venue}', 'Venue'], ['{where}', 'Full location'], ['{city}', 'City'], ['{tier}', 'Ticket type'], ['{price}', 'Price'], ['{seat}', 'Table / seat'], ['{number}', 'Ticket number']];
const TJD_PALETTE = ['#ffffff', '#000000', '#1b1f2a', '#6b7280', '#eb742a', '#facc15', '#d4af37', '#dc2626', '#db2777', '#7c3aed', '#2563eb', '#0ea5e9', '#00a3b4', '#16a34a', '#39ff14', '#f5e6c8'];
const tjdU = (n) => `calc(${Number(n) || 0} * 100cqw / ${TJD.W})`;
function tjdFill(s, ev, t) {
  const d = ev && ev.startsAt ? new Date(ev.startsAt) : null;
  const map = {
    event: (ev && ev.title) || '', when: fmtPrintWhen(ev && ev.startsAt),
    date: d ? d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '',
    time: d ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '',
    venue: (ev && ev.venue) || '', address: (ev && ev.address) || '', city: (ev && ev.city) || '', where: ev ? [ev.venue, ev.address, ev.city].filter(Boolean).join(', ') : '',
    tier: t.tierName || '', price: Number(t.price) > 0 ? '$' + Number(t.price).toFixed(2) : 'FREE', seat: t.seat || '', number: String(t.no || 1).padStart(4, '0'),
  };
  return String(s == null ? '' : s).replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
}
function tjdItemHtml(it, ev, t, edit) {
  let style = `left:${tjdU(it.x)};top:${tjdU(it.y)};width:${tjdU(it.w)};height:${tjdU(it.h)}`, inner = '';
  if (it.type === 'text') {
    style += `;color:${it.color};font-size:${tjdU(it.size)};font-weight:${it.bold ? 700 : 400};font-style:${it.italic ? 'italic' : 'normal'};text-align:${it.align || 'left'}`;
    const s = tjdFill(it.text, ev, t);
    inner = esc(it.caps ? s.toUpperCase() : s);
  } else if (it.type === 'box') style += `;background:${it.color};opacity:${(it.opacity == null ? 100 : it.opacity) / 100}`;
  else if (it.type === 'image') inner = `<img src="${esc(it.src)}" alt="" draggable="false" style="object-fit:${it.fit === 'contain' ? 'contain' : 'cover'}" />`;
  else if (it.type === 'logo') inner = `<img src="${PRINT_LOGO_URL}" alt="TicketJunkies" draggable="false" style="object-fit:contain" />`;
  return `<div class="tjd-it tjd-${it.type}${edit && it.locked ? ' tjd-locked' : ''}" style="${style}"${edit ? ` data-li="${esc(it.id)}"` : ''}>${inner}</div>`;
}
const tjdId = () => 'l' + Math.random().toString(36).slice(2, 9);
/** The Simple layout turned into layers, so the Designer starts from a finished ticket. */
function tjdStarter(d) {
  const tx = (o) => ({ id: tjdId(), type: 'text', name: '', hidden: false, locked: false, bold: false, italic: false, caps: false, align: 'left', color: d.textColor || '#ffffff', size: 8, ...o });
  const out = [];
  if (d.promoter) out.push(tx({ name: 'Promotion name', text: d.promoter, caps: true, x: 11, y: 9, w: 170, h: 10, size: 6.8, bold: true, color: d.accent || '#eb742a' }));
  out.push(tx({ name: 'Event name', text: '{event}', x: 11, y: 21, w: 170, h: 31, size: 12.5, bold: true }));
  out.push(tx({ name: 'Date & time', text: '{when}', x: 11, y: 54, w: 170, h: 10, size: 7.4 }));
  out.push(tx({ name: 'Location', text: '{where}', x: 11, y: 65, w: 170, h: 18, size: 7 }));
  if (d.extra) out.push(tx({ name: 'Extra line', text: d.extra, x: 11, y: 84, w: 170, h: 10, size: 6.8 }));
  out.push(tx({ name: 'Ticket type', text: '{tier}', caps: true, x: 11, y: 104, w: 105, h: 11, size: 8, bold: true }));
  out.push(tx({ name: 'Table / seat', text: '{seat}', x: 11, y: 116, w: 105, h: 10, size: 7 }));
  out.push(tx({ name: 'Price', text: '{price}', x: 101, y: 100, w: 80, h: 15, size: 11, bold: true, align: 'right', color: d.accent || '#eb742a' }));
  out.push(tx({ name: 'Ticket number', text: 'TICKET NO. {number}', x: 81, y: 115, w: 100, h: 9, size: 7, bold: true, align: 'right' }));
  out.push({ id: tjdId(), type: 'logo', name: 'TicketJunkies logo', hidden: false, locked: false, x: 127, y: 126, w: 54, h: 9 });
  return out;
}
function tjdLabel(it) {
  if (it.name) return it.name;
  if (it.type === 'text') return (String(it.text || '').replace(/\s+/g, ' ').trim() || 'Text').slice(0, 26);
  return { image: 'Photo', box: 'Box', logo: 'TicketJunkies logo' }[it.type] || it.type;
}
function tjdApply(it, mode, dx, dy, s, keep) {
  const r = (n) => Math.round(n * 2) / 2;
  let { x, y, w, h } = s;
  if (mode === 'move') {
    x = s.x + dx; y = s.y + dy;
    for (const v of [0, TJD.MW - w, (TJD.MW - w) / 2]) if (Math.abs(x - v) < 2.5) { x = v; break; }
    for (const v of [0, TJD.H - h, (TJD.H - h) / 2]) if (Math.abs(y - v) < 2.5) { y = v; break; }
  } else {
    if (mode.includes('e')) w = s.w + dx;
    if (mode.includes('w')) { w = s.w - dx; x = s.x + dx; }
    if (mode.includes('s')) h = s.h + dy;
    if (mode.includes('n')) { h = s.h - dy; y = s.y + dy; }
    if (keep && s.h > 0) { h = w * (s.h / s.w); if (mode.includes('n')) y = s.y + s.h - h; }
    if (w < 2) { if (mode.includes('w')) x -= 2 - w; w = 2; }
    if (h < 2) { if (mode.includes('n')) y -= 2 - h; h = 2; }
  }
  Object.assign(it, { x: r(x), y: r(y), w: r(w), h: r(h) });
}
/**
 * Mounts the Designer in `host`. `d` is the design (its `items` array is edited in place).
 * ctx: { ev(): event, ticket(): sample ticket, onChange(), store: {} kept between redraws (selection + undo history) }
 */
function tjDesigner(host, d, ctx) {
  const st = ctx.store;
  const items = () => (d.items ||= []);
  const cur = () => items().find((x) => x.id === st.sel) || null;
  const snap = () => JSON.stringify(items());
  if (!st.hist || st.hist[st.hi] !== snap()) { st.hist = [snap()]; st.hi = 0; }
  const commit = () => { const s = snap(); if (s === st.hist[st.hi]) return; st.hist = st.hist.slice(0, st.hi + 1); st.hist.push(s); if (st.hist.length > 80) st.hist.shift(); st.hi = st.hist.length - 1; };
  const restore = (i) => { if (i < 0 || i >= st.hist.length) return; st.hi = i; d.items = JSON.parse(st.hist[i]); if (!cur()) st.sel = null; paint(); ctx.onChange(); };
  const changed = () => { commit(); paint(); ctx.onChange(); };
  host.innerHTML = `<div class="tjd">
    <div class="tjd-tools">
      <button type="button" class="btn btn-ghost btn-sm" data-tjd-add="text">＋ Text</button>
      <label class="btn btn-ghost btn-sm">＋ Photo<input type="file" accept="image/png,image/jpeg,image/webp" data-tjd-photo hidden /></label>
      <button type="button" class="btn btn-ghost btn-sm" data-tjd-add="box">＋ Box</button>
      <button type="button" class="btn btn-ghost btn-sm" data-tjd-add="logo">＋ Logo</button>
      <select class="tjd-field" data-tjd-field aria-label="Insert a field"><option value="">＋ Insert field…</option>${TJD_FIELDS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
      <span class="tjd-gap"></span>
      <button type="button" class="btn btn-ghost btn-sm" data-tjd="undo" title="Undo (Ctrl+Z)">↶ Undo</button>
      <button type="button" class="btn btn-ghost btn-sm" data-tjd="redo" title="Redo (Ctrl+Y)">↷ Redo</button>
      <button type="button" class="btn btn-ghost btn-sm" data-tjd="reset" title="Replace the design with the standard layout">Start over</button>
    </div>
    <div class="tjd-body">
      <div class="tjd-left">
        <div class="tjd-frame" tabindex="0" aria-label="Ticket design. Drag layers to move them; drag the corners to resize."></div>
        <div class="muted small tjd-help">Drag to move · drag a corner to resize (Shift keeps the shape) · arrow keys nudge (Shift = 5) · Delete removes · Ctrl+Z undo · Ctrl+D duplicate. Fields like <code>{event}</code> fill in for each ticket. The stub with the QR code stays fixed so every ticket scans.</div>
      </div>
      <div class="tjd-side"><div class="tjd-props"></div><div class="tjd-layers"></div></div>
    </div>
  </div>`;
  const frame = host.querySelector('.tjd-frame'), props = host.querySelector('.tjd-props'), layers = host.querySelector('.tjd-layers');
  const paintSel = () => {
    const over = frame.querySelector('.tjd-over'); if (!over) return;
    const it = cur();
    over.innerHTML = it && !it.hidden ? `<div class="tjd-sel${it.locked ? ' locked' : ''}" style="left:${tjdU(it.x)};top:${tjdU(it.y)};width:${tjdU(it.w)};height:${tjdU(it.h)}">${it.locked ? '' : ['nw', 'ne', 'sw', 'se'].map((h) => `<i data-h="${h}"></i>`).join('')}</div>` : '';
  };
  const paintStage = () => {
    const ev = ctx.ev(); if (!ev) { frame.innerHTML = ''; return; }
    frame.innerHTML = printTicketHtml(ctx.ticket(), ev, { ...d, mode: 'custom' }, { edit: true }) + '<div class="tjd-over"></div>';
    paintSel();
  };
  const paintLive = (it) => {
    const el = frame.querySelector(`[data-li="${CSS.escape(it.id)}"]`);
    if (el) Object.assign(el.style, { left: tjdU(it.x), top: tjdU(it.y), width: tjdU(it.w), height: tjdU(it.h) });
    paintSel();
  };
  const num = (it, k, label, step = 0.5) => `<label class="tjd-num"><span>${label}</span><input type="number" step="${step}" data-p="${k}" value="${it[k]}" /></label>`;
  const swatches = (it) => `<div class="tjd-pal">${TJD_PALETTE.map((c) => `<button type="button" data-tjc="${c}" class="${String(it.color).toLowerCase() === c ? 'on' : ''}" style="background:${c}" title="${c}" aria-label="${c}"></button>`).join('')}<input type="color" data-p="color" value="${esc(it.color || '#ffffff')}" title="Any colour" /></div>`;
  const paintProps = () => {
    const it = cur();
    if (!it) { props.innerHTML = `<div class="tjd-empty muted small">Click a layer on the ticket or in the list to edit it. Add text, photos, boxes or the logo with the buttons above.</div>`; return; }
    props.innerHTML = `<div class="tjd-ph"><strong>${esc({ text: '🔤 Text', image: '🖼️ Photo', box: '▭ Box', logo: '🎟️ Logo' }[it.type])}</strong>${it.locked ? '<span class="muted small">🔒 Locked</span>' : ''}</div>
      ${it.type === 'text' ? `<textarea data-p="text" rows="3" maxlength="500" placeholder="Type here. Use fields like {event} or {price}.">${esc(it.text)}</textarea>
        <div class="tjd-row">${num(it, 'size', 'Size', 0.5)}
          <span class="tjd-tgs"><button type="button" class="tjd-tg${it.bold ? ' on' : ''}" data-tg="bold" title="Bold"><b>B</b></button><button type="button" class="tjd-tg${it.italic ? ' on' : ''}" data-tg="italic" title="Italic"><i>I</i></button><button type="button" class="tjd-tg${it.caps ? ' on' : ''}" data-tg="caps" title="CAPITALS">AA</button></span>
          <span class="tjd-tgs">${[['left', '⟸'], ['center', '≡'], ['right', '⟹']].map(([a, l]) => `<button type="button" class="tjd-tg${(it.align || 'left') === a ? ' on' : ''}" data-al="${a}" title="Align ${a}">${l}</button>`).join('')}</span></div>
        <div class="tjd-lbl">Colour</div>${swatches(it)}` : ''}
      ${it.type === 'box' ? `<div class="tjd-lbl">Colour</div>${swatches(it)}<label class="tjd-num tjd-wide"><span>See-through</span><input type="range" min="0" max="100" step="5" data-p="opacity" value="${it.opacity == null ? 100 : it.opacity}" /><b>${it.opacity == null ? 100 : it.opacity}%</b></label>` : ''}
      ${it.type === 'image' ? `<div class="tjd-row"><label class="btn btn-ghost btn-sm">Replace photo<input type="file" accept="image/png,image/jpeg,image/webp" data-tjd-replace hidden /></label>
        <label class="tjd-num"><span>Fit</span><select data-p="fit"><option value="cover"${it.fit !== 'contain' ? ' selected' : ''}>Fill the box</option><option value="contain"${it.fit === 'contain' ? ' selected' : ''}>Show whole photo</option></select></label></div>` : ''}
      <div class="tjd-lbl">Position & size <span class="muted small">(points, ticket area is ${TJD.MW} × ${TJD.H})</span></div>
      <div class="tjd-row">${num(it, 'x', 'X')}${num(it, 'y', 'Y')}${num(it, 'w', 'W')}${num(it, 'h', 'H')}</div>
      <div class="tjd-acts">
        <button type="button" data-act="hcenter" title="Centre left to right">⇔ Centre</button><button type="button" data-act="vcenter" title="Centre top to bottom">⇕ Middle</button>
        <button type="button" data-act="front" title="Bring to front">⤒ Front</button><button type="button" data-act="forward" title="Bring forward">↑ Forward</button><button type="button" data-act="backward" title="Send backward">↓ Back</button><button type="button" data-act="back" title="Send to back">⤓ Bottom</button>
        <button type="button" data-act="dup" title="Duplicate (Ctrl+D)">⧉ Duplicate</button><button type="button" data-act="del" class="tjd-del" title="Delete">🗑 Delete</button>
      </div>`;
  };
  const paintLayers = () => {
    const list = items().slice().reverse();
    layers.innerHTML = `<div class="tjd-lh"><strong>Layers</strong><span class="muted small">top first · drag to reorder</span></div>
      ${list.length ? list.map((it) => `<div class="tjd-layer${it.id === st.sel ? ' on' : ''}${it.hidden ? ' off' : ''}" draggable="true" data-layer="${esc(it.id)}">
        <span class="tjd-li">${{ text: '🔤', image: '🖼️', box: '▭', logo: '🎟️' }[it.type]}</span><span class="tjd-ln">${esc(tjdLabel(it))}</span>
        <button type="button" data-vis="${esc(it.id)}" title="${it.hidden ? 'Show' : 'Hide'}">${it.hidden ? '🙈' : '👁️'}</button><button type="button" data-lock="${esc(it.id)}" title="${it.locked ? 'Unlock' : 'Lock'}">${it.locked ? '🔒' : '🔓'}</button>
        <button type="button" data-up="${esc(it.id)}" title="Move up">▲</button><button type="button" data-down="${esc(it.id)}" title="Move down">▼</button></div>`).join('') : '<div class="muted small">No layers yet.</div>'}`;
  };
  const paint = () => { paintStage(); paintProps(); paintLayers(); };
  const select = (id) => { st.sel = id; paintSel(); paintProps(); paintLayers(); };
  const move = (id, to) => { const a = items(); const i = a.findIndex((x) => x.id === id); if (i < 0) return; const [it] = a.splice(i, 1); a.splice(Math.max(0, Math.min(a.length, to)), 0, it); };
  const add = (type, extra = {}) => {
    const base = { id: tjdId(), type, name: '', hidden: false, locked: false };
    const it = type === 'text' ? { ...base, text: 'Your text', x: 36, y: 55, w: 120, h: 16, size: 11, bold: true, italic: false, caps: false, align: 'center', color: d.textColor || '#ffffff' }
      : type === 'box' ? { ...base, x: 0, y: 0, w: TJD.MW, h: 34, color: '#000000', opacity: 50 }
      : type === 'logo' ? { ...base, x: 127, y: 126, w: 54, h: 9 } : { ...base };
    Object.assign(it, extra);
    items().push(it); st.sel = it.id; changed();
    return it;
  };
  const upload = async (file) => {
    if (!file) return null;
    if (file.size > 20 * 1024 * 1024) { toast('That picture is too big (20 MB max)', true); return null; }
    toast('Uploading photo…');
    const raw = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('Could not read the picture')); fr.readAsDataURL(file); });
    const jpg = await toJpeg(raw);
    const dim = await new Promise((res) => { const im = new Image(); im.onload = () => res([im.naturalWidth || 4, im.naturalHeight || 3]); im.onerror = () => res([4, 3]); im.src = jpg; });
    const url = (await api('/api/upload', { method: 'POST', body: { dataUrl: jpg } })).url;
    return { url, dim };
  };
  // ---- pointer: select, move, resize
  frame.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    const hEl = e.target.closest('[data-h]'), el = e.target.closest('[data-li]');
    if (!hEl && !el) { if (e.target.closest('.ptk-main')) select(null); return; }
    const it = hEl ? cur() : items().find((x) => x.id === el.dataset.li);
    if (!it) return;
    if (st.sel !== it.id) select(it.id);
    if (it.locked) return;
    e.preventDefault(); frame.focus({ preventScroll: true });
    const k = TJD.W / frame.getBoundingClientRect().width;
    const s0 = { x: it.x, y: it.y, w: it.w, h: it.h }, px = e.clientX, py = e.clientY, mode = hEl ? hEl.dataset.h : 'move';
    let moved = false;
    try { frame.setPointerCapture(e.pointerId); } catch {}
    const mv = (m) => {
      const dx = (m.clientX - px) * k, dy = (m.clientY - py) * k;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 0.8) return;
      moved = true; tjdApply(it, mode, dx, dy, s0, m.shiftKey || (mode !== 'move' && it.type === 'logo')); paintLive(it);
    };
    const up = (u) => {
      frame.removeEventListener('pointermove', mv); frame.removeEventListener('pointerup', up); frame.removeEventListener('pointercancel', up);
      try { frame.releasePointerCapture(u.pointerId); } catch {}
      if (moved) { commit(); paintProps(); ctx.onChange(); }
    };
    frame.addEventListener('pointermove', mv); frame.addEventListener('pointerup', up); frame.addEventListener('pointercancel', up);
  });
  frame.addEventListener('dblclick', (e) => { if (e.target.closest('[data-li]')) { const ta = props.querySelector('textarea[data-p="text"]'); if (ta) { ta.focus(); ta.select(); } } });
  // ---- keyboard on the ticket
  frame.addEventListener('keydown', (e) => {
    const it = cur(), mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (mod && key === 'z') { e.preventDefault(); restore(e.shiftKey ? st.hi + 1 : st.hi - 1); return; }
    if (mod && key === 'y') { e.preventDefault(); restore(st.hi + 1); return; }
    if (!it) return;
    if (mod && key === 'd') { e.preventDefault(); act('dup'); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); act('del'); return; }
    if (e.key === 'Escape') { select(null); return; }
    const step = e.shiftKey ? 5 : 1, dir = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (dir && !it.locked) { e.preventDefault(); it.x += dir[0]; it.y += dir[1]; paintLive(it); clearTimeout(st.nt); st.nt = setTimeout(() => { commit(); paintProps(); ctx.onChange(); }, 350); }
  });
  const act = (a) => {
    const it = cur(); if (!it) return;
    const arr = items(), i = arr.indexOf(it);
    if (a === 'hcenter') it.x = Math.round(((TJD.MW - it.w) / 2) * 2) / 2;
    else if (a === 'vcenter') it.y = Math.round(((TJD.H - it.h) / 2) * 2) / 2;
    else if (a === 'front') move(it.id, arr.length);
    else if (a === 'back') move(it.id, 0);
    else if (a === 'forward') move(it.id, i + 1);
    else if (a === 'backward') move(it.id, i - 1);
    else if (a === 'dup') { const c = { ...JSON.parse(JSON.stringify(it)), id: tjdId(), x: it.x + 6, y: it.y + 6, locked: false }; arr.splice(i + 1, 0, c); st.sel = c.id; }
    else if (a === 'del') { arr.splice(i, 1); st.sel = null; }
    changed();
  };
  // ---- toolbar, properties and layers
  host.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b || !host.contains(b)) return;
    const it = cur();
    if (b.dataset.tjdAdd) { add(b.dataset.tjdAdd); return; }
    if (b.dataset.tjd === 'undo') { restore(st.hi - 1); return; }
    if (b.dataset.tjd === 'redo') { restore(st.hi + 1); return; }
    if (b.dataset.tjd === 'reset') { if (!confirm('Replace your design with the standard layout? You can undo this.')) return; d.items = tjdStarter(d); st.sel = null; changed(); return; }
    if (b.dataset.act) { act(b.dataset.act); return; }
    if (b.dataset.tg && it) { it[b.dataset.tg] = !it[b.dataset.tg]; changed(); return; }
    if (b.dataset.al && it) { it.align = b.dataset.al; changed(); return; }
    if (b.dataset.tjc && it) { it.color = b.dataset.tjc; changed(); return; }
    const id = b.dataset.vis || b.dataset.lock || b.dataset.up || b.dataset.down;
    if (id) {
      const L = items().find((x) => x.id === id); if (!L) return;
      if (b.dataset.vis) L.hidden = !L.hidden;
      else if (b.dataset.lock) L.locked = !L.locked;
      else { const i = items().indexOf(L); move(id, b.dataset.up ? i + 1 : i - 1); }
      changed(); return;
    }
  });
  layers.addEventListener('click', (e) => { const row = e.target.closest('[data-layer]'); if (row && !e.target.closest('button')) select(row.dataset.layer); });
  layers.addEventListener('dragstart', (e) => { const row = e.target.closest('[data-layer]'); if (row) { e.dataTransfer.setData('text/plain', row.dataset.layer); e.dataTransfer.effectAllowed = 'move'; } });
  layers.addEventListener('dragover', (e) => { if (e.target.closest('[data-layer]')) e.preventDefault(); });
  layers.addEventListener('drop', (e) => {
    const row = e.target.closest('[data-layer]'); if (!row) return; e.preventDefault();
    const from = e.dataTransfer.getData('text/plain'), to = row.dataset.layer; if (!from || from === to) return;
    const a = items(), ti = a.findIndex((x) => x.id === to), fi = a.findIndex((x) => x.id === from); if (ti < 0 || fi < 0) return;
    const after = e.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2; // lower half = below in the list = further back
    move(from, (after ? ti : ti + 1) - (fi < ti ? 1 : 0)); changed();
  });
  host.addEventListener('input', (e) => {
    const t = e.target, it = cur(); if (!it || !t.dataset.p) return;
    const k = t.dataset.p;
    it[k] = ['x', 'y', 'w', 'h', 'size', 'opacity'].includes(k) ? (t.value === '' ? it[k] : Number(t.value)) : t.value;
    if (k === 'w' || k === 'h' || k === 'size') it[k] = Math.max(k === 'size' ? 3 : 1, it[k]);
    if (k === 'opacity') { const o = t.parentElement.querySelector('b'); if (o) o.textContent = it.opacity + '%'; }
    paintStage(); if (k === 'text') paintLayers(); ctx.onChange();
  });
  host.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.p) { commit(); if (t.dataset.p === 'color') paintProps(); return; }
    if (t.dataset.tjdField !== undefined && t.value) {
      const f = t.value; t.value = '';
      const it = cur();
      if (it && it.type === 'text') { it.text = (it.text ? it.text + ' ' : '') + f; changed(); }
      else add('text', { text: f, w: 150, x: 21, size: 10, bold: false, align: 'left' });
      return;
    }
    if (t.dataset.tjdPhoto !== undefined || t.dataset.tjdReplace !== undefined) {
      const file = t.files && t.files[0]; t.value = '';
      try {
        const up = await upload(file); if (!up) return;
        const it = cur();
        if (t.dataset.tjdReplace !== undefined && it && it.type === 'image') { it.src = up.url; changed(); }
        else { let w = 90, h = (w * up.dim[1]) / up.dim[0]; if (h > 120) { h = 120; w = (h * up.dim[0]) / up.dim[1]; } const r = (n) => Math.round(n * 2) / 2; add('image', { src: up.url, fit: 'cover', w: r(w), h: r(h), x: r((TJD.MW - w) / 2), y: r((TJD.H - h) / 2) }); }
        toast('✓ Photo added');
      } catch (er) { toast(er.message, true); }
    }
  });
  host.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); });
  paint();
  return { refresh: () => { paintStage(); } };
}
function printTicketHtml(t, ev, d, opts = {}) {
  const custom = d.mode === 'custom';
  const show = (k) => !d.show || d.show[k] !== false;
  const where = [ev.venue, ev.address, ev.city].filter(Boolean).join(', ');
  const sh = (Number(d.bgShade) || 0) / 100;
  const bg = d.bgImage ? `background-image:linear-gradient(rgba(0,0,0,${sh}),rgba(0,0,0,${sh})),url('${esc(d.bgImage)}');` : '';
  const bottom = [show('tier') ? String(t.tierName || '').toUpperCase() : '', show('seat') && t.seat ? t.seat : ''].filter(Boolean);
  return `<div class="ptk" style="--pk-main:${esc(d.mainColor)};--pk-text:${esc(d.textColor)};--pk-accent:${esc(d.accent)};--pk-stub:${esc(d.stubColor)};--pk-stubtext:${esc(d.stubText)}">
    <div class="ptk-main${custom ? ' ptk-free' : ''}" style="${bg}">${custom ? (d.items || []).filter((i) => !i.hidden).map((i) => tjdItemHtml(i, ev, t, opts.edit)).join('') : `
      ${show('promoter') && d.promoter ? `<div class="ptk-promo">${esc(d.promoter)}</div>` : ''}
      ${show('event') ? `<div class="ptk-title">${esc(ev.title)}</div>` : ''}
      ${show('when') ? `<div class="ptk-line">${esc(fmtPrintWhen(ev.startsAt))}</div>` : ''}
      ${show('where') && where ? `<div class="ptk-line">${esc(where)}</div>` : ''}
      ${show('extra') && d.extra ? `<div class="ptk-line">${esc(d.extra)}</div>` : ''}
      <div class="ptk-foot"><div class="ptk-bottom"><span>${bottom.map(esc).join(' · ')}</span>${show('price') ? `<b>${Number(t.price) > 0 ? money(t.price) : 'FREE'}</b>` : ''}</div>${show('number') ? `<div class="ptk-num">TICKET NO. ${String(t.no).padStart(4, '0')}</div>` : ''}${show('logo') ? `<img class="ptk-logo" src="${PRINT_LOGO_URL}" alt="TicketJunkies" />` : ''}</div>`}
    </div>
    <div class="ptk-stub"><div class="ptk-admit">ADMIT ONE</div><img class="ptk-qr" src="${TJ.rest}qr/${esc(t.code)}.svg" alt="" /><div class="ptk-code">${esc(t.code)}</div><div class="ptk-no">No. ${String(t.no).padStart(4, '0')}</div>${t.seat ? `<div class="ptk-seat">${esc(t.seat)}</div>` : ''}</div>
  </div>`;
}
const printSampleTickets = (lines) => { const out = []; let no = 1; for (const l of lines) for (let i = 0; i < l.qty && out.length < 2; i++) out.push({ code: 'TJ-' + (0x5A3F00 + no).toString(16).toUpperCase().padStart(8, '0'), no: no++, tierName: l.tierName, price: l.price, seat: l.seatLabel ? `${l.seatLabel} ${l.seatStart + i}` : '' }); return out; };
/** Any picture → JPEG (max 1600 px) so it prints and fits in the PDF. */
function toJpeg(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1600 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
      const cx = cv.getContext('2d'); cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
      resolve(cv.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => reject(new Error('That picture could not be opened. Try a JPG or PNG.'));
    img.src = dataUrl;
  });
}
function printIntro(s, why) {
  $app.innerHTML = `
    <div class="section-head"><div><a href="#/" class="small">← Home</a><h1>🖨️ Printed Tickets</h1><div class="muted">Real paper tickets for your event, designed your way, each with its own QR code.</div></div></div>
    <div class="prt-intro">
      <h2>How it works</h2>
      <p class="muted">Sell tickets on paper too. TicketJunkies prints real tickets with your design, and every ticket has its own QR code that works once at the door with the Ticket Scanner.</p>
      ${s ? `<ul class="prt-rates">${printRatesText(s)}</ul>` : ''}
      <div class="notice">${why}</div>
      <ol class="prt-steps"><li><b>Create your free organizer account</b></li><li><b>Add your event</b> (make it <i>Private</i> if you only sell on paper)</li><li><b>Design and order</b> your printed tickets</li></ol>
      <div class="actions" style="justify-content:center">${me ? '' : '<a class="btn btn-primary" href="#/register?role=organizer&next=%23%2Fcreate%3Fthen%3Dprint">Create a free organizer account</a><a class="btn btn-ghost" href="#/login?next=%23%2Fprint">Log in</a>'}</div>
    </div>`;
}
async function pagePrint(params) {
  if (!me) return printIntro(null, 'To order printed tickets, create a free <b>organizer account</b> and add your event. If you only sell on paper, make the event <b>Private</b> so it isn\'t listed online.');
  if (me.role !== 'organizer' && me.role !== 'admin') return printIntro(null, 'Printed tickets are for <b>organizer accounts</b>. Your account is an attendee account. Contact TicketJunkies to switch it to an organizer account, or log out and create one.');
  const free = params.get('free') === '1' && me.role === 'admin'; // admin free batch
  loading();
  let d = await api(free ? '/api/admin/print/free' : '/api/organizer/print');
  const s = d.settings;
  if (!s.enabled && !free) return printIntro(null, 'Printed tickets are not available right now. Please check back soon.');
  const woo = d.payment === 'woocommerce';
  const f = {
    eventId: params.get('event') && d.events.some((e) => e.id === params.get('event')) ? params.get('event') : (d.events[0] || {}).id || '',
    qty: {}, num: {},
    design: { mode: 'simple', items: [], bgImage: '', bgShade: 45, mainColor: '#1b1f2a', textColor: '#ffffff', accent: '#eb742a', stubColor: '#ffffff', stubText: '#1b1f2a', promoter: d.org || '', extra: '', show: {} },
    fulfil: { method: s.pickup ? 'pickup' : 'delivery', name: me.name || '', phone: me.phone || '', address: '', note: '' },
  };
  const evOf = () => d.events.find((e) => e.id === f.eventId);
  const lines = () => { const ev = evOf(); if (!ev) return []; return ev.tiers.filter((t) => (f.qty[t.id] || 0) > 0).map((t) => { const n = f.num[t.id] || {}; const pv = (f.price || {})[t.id]; return { tierId: t.id, tierName: t.name, price: pv !== undefined && pv !== '' && Number(pv) >= 0 ? Math.round(Number(pv) * 100) / 100 : t.price, qty: f.qty[t.id], seatLabel: n.on ? (n.label || '').trim() : '', seatStart: n.on ? Number(n.start) || 1 : 1 }; }); };
  const total = () => lines().reduce((a, l) => a + l.qty, 0);
  const orderCard = (o) => `<div class="prt-ord">
      <div class="prt-ord-main"><div><strong>${esc(o.ref)}</strong> · ${esc(o.eventTitle)} ${printBadge(o.status)}</div>
        <div class="muted small">${o.price.qty} tickets · <b>${money(o.price.total)}</b> · ${o.fulfil.method === 'delivery' ? 'Delivery' : 'Pickup'} · requested ${esc(fmtShort(o.createdAt))}</div>
        <div class="small">${o.lines.map((l) => `${l.qty} × ${esc(l.tierName)} @ ${Number(l.price) > 0 ? money(l.price) : 'Free'}${l.seatLabel ? ` (${esc(l.seatLabel)} ${l.seatStart}–${l.seatStart + l.qty - 1})` : ''}`).join(' · ')}</div>
        ${o.issued ? printNumbersLine(o) : ''}
        ${o.status === 'awaiting_payment' && !woo ? '<div class="small prt-wait">TicketJunkies will contact you to take payment. Printing starts once it is paid.</div>' : ''}</div>
      <div class="actions">${o.status === 'awaiting_payment' && woo ? `<button type="button" class="btn btn-primary btn-sm" data-pay="${esc(o.id)}">💳 Pay ${money(o.price.total)}</button>` : ''}
        ${printBypassBtn(o)}
        <button type="button" class="btn btn-ghost btn-sm" data-oproof="${esc(o.id)}">⬇ Proof (PDF)</button>
        ${o.status === 'awaiting_payment' ? `<button type="button" class="btn btn-ghost btn-sm" data-ocancel="${esc(o.id)}">Cancel</button>` : ''}</div>
    </div>`;
  const draw = () => {
    const ev = evOf();
    const D = f.design;
    const back = me.role === 'admin' ? '<a href="#/admin/print" class="small">← Admin · Printed Tickets</a>' : '<a href="#/dashboard" class="small">← My Events</a>';
    $app.innerHTML = `<div id="prtPage" class="prt-page">
      ${free ? `<div class="section-head"><div>${back}<h1>🎁 Free batch</h1><div class="muted">Admin only. Make printed tickets for any event at no charge: no payment and no smallest order. The tickets are created right away (each with its own QR code that scans once) and the print file downloads. The batch is listed under <a href="#/admin/print">Admin Panel → Printed Tickets</a>.</div></div></div>` : `<div class="section-head"><div>${back}<h1>🖨️ Printed Tickets</h1><div class="muted">Order real paper tickets for your event. We print them with your design, 10 to a page, and every ticket has its own QR code that scans once at the door.</div></div></div>`}
      ${free ? '' : `<div class="prt-top${d.orders.length ? '' : ' prt-top-solo'}">
        <div class="seo-card prt-pricebox"><h3 class="pf-h" style="margin-top:0">💲 Prices${me.role === 'admin' ? ' <a class="small" href="#/admin/print?tab=prices">✏️ Edit prices</a>' : ''}</h3><ul class="prt-rates">${printRatesText(s)}</ul>
          <div class="muted small">Smallest order ${s.minQty} tickets${s.setupFee ? ` · setup ${money(s.setupFee)}` : ''}${s.delivery ? ` · delivery ${money(s.deliveryFee)}${s.deliveryNote ? ' (' + esc(s.deliveryNote) + ')' : ''}` : ''}${s.turnaround ? ` · ready in ${esc(s.turnaround)}` : ''}</div></div>
        ${d.orders.length ? `<div class="prt-orders"><h3 class="pf-h" style="margin-top:0">Your requests</h3>${d.orders.map(orderCard).join('')}</div>` : ''}
      </div>`}
      <h2 class="prt-h2">${free ? '🎁 New free batch' : '➕ New request'}</h2>
      ${!d.events.length ? '<div class="empty"><p class="muted">You have no upcoming events. <a href="#/create?then=print">Create an event</a> first, then you come straight back here to order its tickets. If you only sell on paper, set its status to <b>Private</b>.</p></div>' : `
      <div class="prt-make">
        <form class="prt-form" id="prtForm" novalidate autocomplete="off">
          <div class="seo-card">
            <h3 class="pf-h" style="margin-top:0">1. Event</h3>
            <div class="field"><select name="eventId">${d.events.map((e) => `<option value="${esc(e.id)}" ${e.id === f.eventId ? 'selected' : ''}>${esc(e.title)} — ${esc(fmtShort(e.startsAt))}${e.orgName ? ' · ' + esc(e.orgName) : ''}${e.status === 'private' ? ' (private)' : e.status === 'draft' ? ' (draft)' : ''}</option>`).join('')}</select></div>
            <p class="muted small" style="margin:0">${ev && ev.status === 'private' ? '🔒 This event is <b>private</b>: it isn\'t listed online, so it is sold on paper only.' : `Selling only on paper? Set the event's status to <b>Private</b> in <a href="#/edit/${esc(f.eventId)}">Edit event</a> so it isn't listed online.`}</p>
          </div>
          <div class="seo-card">
            <h3 class="pf-h" style="margin-top:0">2. How many of each ticket</h3>
            ${ev ? `<div class="prt-tiers">${ev.tiers.map((t) => { const n = f.num[t.id] || {}; return `<div class="prt-tier">
                <div class="prt-tier-row"><div><strong>${esc(t.name)}</strong><div class="muted small">${t.price > 0 ? money(t.price) : 'Free'} · ${t.left} left</div></div>
                  <input type="number" min="0" max="${t.left}" step="1" inputmode="numeric" data-qty="${esc(t.id)}" value="${f.qty[t.id] || ''}" placeholder="0" aria-label="How many ${esc(t.name)}" /></div>
                <div class="prt-price-row"><label for="prtp-${esc(t.id)}">Price on the ticket</label><span class="prt-money">$<input id="prtp-${esc(t.id)}" type="number" min="0" step="0.01" inputmode="decimal" data-price="${esc(t.id)}" value="${esc((f.price || {})[t.id] ?? '')}" placeholder="${Number(t.price).toFixed(2)}" /></span><span class="muted small">Online price ${t.price > 0 ? money(t.price) : 'Free'}. Type 0 to print FREE.</span></div>
                ${t.seated ? '<div class="muted small prt-num">🪑 Each ticket prints its own seat from your seat map (best free seats first). Those seats are then taken online too.</div>' : `<label class="prt-num"><input type="checkbox" data-numon="${esc(t.id)}" ${n.on ? 'checked' : ''} /> Number them (tables or seats)</label>`}
                ${n.on && !t.seated ? `<div class="prt-num-row"><input data-numlabel="${esc(t.id)}" maxlength="20" value="${esc(n.label || '')}" placeholder="Table, Seat, Booth…" /><span class="muted small">starting at</span><input type="number" min="0" step="1" data-numstart="${esc(t.id)}" value="${esc(n.start || 1)}" /></div>` : ''}
              </div>`; }).join('')}</div>${ev.tiers.length ? '' : '<p class="muted">This event has no ticket types yet.</p>'}` : ''}
            <div class="muted small" id="prtQtyNote"></div>
          </div>
          <div class="seo-card">
            <h3 class="pf-h" style="margin-top:0">3. Design</h3>
            <div class="tjd-mode"><button type="button" class="${D.mode !== 'custom' ? 'on' : ''}" data-mode="simple">Simple</button><button type="button" class="${D.mode === 'custom' ? 'on' : ''}" data-mode="custom">🎨 Designer</button><span class="muted small">${D.mode === 'custom' ? 'Move, resize and layer everything on the ticket. The colours and graphic below are the background.' : 'Fill in a few fields, or open the Designer for full control.'}</span></div>
            <div class="field"><label>Background graphic <span class="muted small">— on the left part only</span></label>
              <div class="bdg-photo"><label class="btn btn-ghost btn-sm">🖼️ ${D.bgImage ? 'Change graphic' : 'Upload graphic'}<input type="file" accept="image/png,image/jpeg,image/webp" id="prtBg" hidden /></label>${D.bgImage ? '<button type="button" class="btn btn-ghost btn-sm" id="prtNoBg">Remove</button>' : ''}<span class="muted small">A wide picture works best (about 2 × 1).</span></div></div>
            ${D.bgImage ? `<div class="field"><label>Darken the graphic so text is easy to read: <b id="prtShadeV">${D.bgShade}%</b></label><input type="range" min="0" max="80" step="5" data-d="bgShade" value="${D.bgShade}" /></div>` : ''}
            <div id="prtColorBox">${printColorsHtml(D, f.slot || 'mainColor')}</div>
            ${D.mode === 'custom' ? '<div id="tjdHost"></div>' : `<div class="row prt-row2">
              <div class="field"><label>Promotion name</label><input data-d="promoter" maxlength="60" value="${esc(D.promoter)}" placeholder="e.g. Dj Payne Events presents" /></div>
              <div class="field"><label>Extra line <span class="muted small">— optional</span></label><input data-d="extra" maxlength="80" value="${esc(D.extra)}" placeholder="e.g. Doors 8 PM · No re-entry" /></div>
            </div>
            <div class="field"><label>Show on the ticket</label><div class="prt-show">${PRINT_FIELDS_UI.map(([k, l]) => `<label class="chip-check"><input type="checkbox" data-show="${k}" ${D.show[k] !== false ? 'checked' : ''} /> ${l}</label>`).join('')}</div></div>`}
          </div>
          ${free ? '' : `<div class="seo-card">
            <h3 class="pf-h" style="margin-top:0">4. Pickup or delivery</h3>
            <div class="prt-method">
              ${s.pickup ? `<label class="prt-opt"><input type="radio" name="method" value="pickup" ${f.fulfil.method === 'pickup' ? 'checked' : ''} /><span><strong>Pickup — free</strong><span class="muted small">${esc(s.pickupPlace)}</span></span></label>` : ''}
              ${s.delivery ? `<label class="prt-opt"><input type="radio" name="method" value="delivery" ${f.fulfil.method === 'delivery' ? 'checked' : ''} /><span><strong>Delivery — ${money(s.deliveryFee)}</strong><span class="muted small">${esc(s.deliveryNote)}</span></span></label>` : ''}
            </div>
            <div class="row prt-row2">
              <div class="field"><label>Contact name *</label><input data-f="name" maxlength="80" value="${esc(f.fulfil.name)}" /></div>
              <div class="field"><label>Phone *</label><input data-f="phone" type="tel" maxlength="30" value="${esc(f.fulfil.phone)}" placeholder="242-555-1234" /></div>
            </div>
            ${f.fulfil.method === 'delivery' ? `<div class="field"><label>Delivery address *</label><textarea data-f="address" rows="2" maxlength="300">${esc(f.fulfil.address)}</textarea></div>` : ''}
            <div class="field"><label>Note for us <span class="muted small">— optional</span></label><textarea data-f="note" rows="2" maxlength="500">${esc(f.fulfil.note)}</textarea></div>
          </div>`}
          <div class="error" id="prtErr" hidden></div>
        </form>
        <aside class="prt-side">
          <div class="prt-prevbox"><div class="muted small">Live preview</div><div id="prtPrev"></div>
            <button type="button" class="btn btn-ghost btn-sm" id="prtProof">⬇ Download proof (PDF)</button>
            <div class="muted small">The proof shows a full page (10 tickets) with sample codes.</div></div>
          <div class="seo-card prt-sum" id="prtSum"></div>
        </aside>
      </div>`}</div>`;
    wire();
    mountDesigner();
  };
  let designer = null;
  const sampleTicket = () => {
    const ev = evOf(); let ls = lines();
    if (!ls.length && ev && ev.tiers[0]) ls = [{ tierName: ev.tiers[0].name, price: ev.tiers[0].price, qty: 1, seatLabel: '', seatStart: 1 }];
    return printSampleTickets(ls)[0] || { code: 'TJ-005A3F01', no: 1, tierName: 'General Admission', price: 0, seat: '' };
  };
  const mountDesigner = () => { const host = document.getElementById('tjdHost'); designer = host ? tjDesigner(host, f.design, { ev: evOf, ticket: sampleTicket, onChange: sidePreview, store: (f.tjd ||= {}) }) : null; };
  const preview = () => { if (designer) designer.refresh(); sidePreview(); };
  const sidePreview = () => {
    const el = document.getElementById('prtPrev'); if (!el) return;
    const ev = evOf();
    let ls = lines();
    if (!ls.length && ev && ev.tiers[0]) ls = [{ tierName: ev.tiers[0].name, price: ev.tiers[0].price, qty: 2, seatLabel: '', seatStart: 1 }];
    el.innerHTML = ev ? printSampleTickets(ls).map((t) => printTicketHtml(t, ev, f.design)).join('') : '';
    printFitTickets(el);
  };
  const summary = () => {
    const el = document.getElementById('prtSum'); if (!el) return;
    const n = total(), q = printQuote(n, f.fulfil.method, s);
    if (free) {
      el.innerHTML = `<h3 class="pf-h" style="margin-top:0">Free batch</h3>
        <div class="prt-sumrow"><span>${n} tickets</span><b>Free</b></div>
        <div class="prt-sumrow prt-total"><span>Total</span><b>${money(0)}</b></div>
        <button type="button" class="btn btn-primary" id="prtSend" ${n ? '' : 'disabled'}>🎁 Create & download print file</button>
        <div class="muted small">The tickets are created right away and count against each ticket type's quantity. No emails are sent.</div>`;
      document.getElementById('prtSend').onclick = send;
      return;
    }
    const short = n < s.minQty;
    el.innerHTML = `<h3 class="pf-h" style="margin-top:0">Your price</h3>
      <div class="prt-sumrow"><span>${n} tickets × ${money(q.each)}</span><b>${money(q.tickets)}</b></div>
      ${q.setup ? `<div class="prt-sumrow"><span>Setup</span><b>${money(q.setup)}</b></div>` : ''}
      ${f.fulfil.method === 'delivery' ? `<div class="prt-sumrow"><span>Delivery</span><b>${money(q.delivery)}</b></div>` : ''}
      <div class="prt-sumrow prt-total"><span>Total</span><b>${money(q.total)}</b></div>
      ${(() => { const nx = s.rates.find((r) => r.from > n); return nx && n >= s.minQty ? `<div class="muted small">Order ${nx.from - n} more for ${money(nx.each)} each.</div>` : ''; })()}
      ${short ? `<div class="small prt-short">Add ${s.minQty - n} more — the smallest order is ${s.minQty} tickets.</div>` : ''}
      <button type="button" class="btn btn-primary" id="prtSend" ${short ? 'disabled' : ''}>${woo ? '💳 Continue to payment' : '📨 Send request'}</button>
      <div class="muted small">${woo ? 'You pay securely on the next page. We start printing once it is paid.' : 'We will contact you to take payment. We start printing once it is paid.'}</div>
      ${me.role === 'admin' ? `<div class="prt-admin-box">
        <div class="prt-admin-h">🛡️ Admin only · no payment</div>
        <button type="button" class="btn btn-green prt-bypass prt-direct" data-direct="download" ${n ? '' : 'disabled'}>⬇ Bypass pay & download</button>
        <button type="button" class="btn btn-ghost prt-direct" data-direct="email" ${n ? '' : 'disabled'}>✉️ Email tickets</button>
        <button type="button" class="btn btn-ghost prt-direct" data-direct="print" ${n ? '' : 'disabled'}>🖨️ Print tickets</button>
        <div class="muted small">Creates the ${n || ''} tickets now, marked "Payment waived". No minimum order and no emails to the organizer.</div>
      </div>` : ''}`;
    document.getElementById('prtSend').onclick = send;
  };
  // Admin: create the tickets with payment bypassed, then download, email or print the print file
  const adminDirect = async (b) => {
    const kind = b.dataset.direct, n = total(), ev = evOf();
    if (!n || !ev) { toast('Type how many tickets you need first', true); return; }
    let to = '';
    if (kind === 'email') { to = await askPrintEmail(ev.orgEmail || me.email || '', n, ev.title); if (!to) return; }
    const verb = kind === 'email' ? 'email the print file to ' + to : kind === 'print' ? 'print them' : 'download the print file';
    let numbering = 'continue';
    if (ev.printed && ev.printed.prevCount) {
      numbering = await askNumbering({ ref: '', eventTitle: ev.title, price: { qty: n } }, ev.printed, `No payment is taken: the tickets are created now, marked "Payment waived", and then you ${esc(verb)}.`);
      if (!numbering) return;
    } else if (kind !== 'email' && !confirm(`Create ${n} tickets for ${ev.title} without payment and ${verb}? They will be marked "Payment waived".`)) return;
    const label = b.innerHTML, all = [...document.querySelectorAll('[data-direct]')];
    all.forEach((x) => { x.disabled = true; });
    let made = null;
    try {
      b.textContent = '⏳ Creating tickets…';
      made = (await api('/api/admin/print/direct', { method: 'POST', body: { eventId: f.eventId, lines: payload().lines, design: f.design, numbering } })).order;
      const pdf = '/api/admin/print/' + encodeURIComponent(made.id) + '/pdf';
      const nums = made.numbering && made.numbering.first ? ` (No. ${n4(made.numbering.first)}–${n4(made.numbering.last)})` : '';
      if (kind === 'email') { b.textContent = '⏳ Sending email…'; const r = await api('/api/admin/print/' + encodeURIComponent(made.id) + '/email', { method: 'POST', body: { to } }); toast(`✓ ${made.ref}: ${n} tickets${nums} emailed to ${r.to.join(', ')}`); }
      else if (kind === 'print') { b.textContent = '⏳ Opening print…'; await printPdfFile(pdf); toast(`✓ ${made.ref}: ${n} tickets${nums} ready to print`); }
      else { b.textContent = '⏳ Making PDF…'; await downloadPdf(pdf); toast(`✓ ${made.ref}: ${n} tickets${nums} created and downloaded`); }
    } catch (er) { toast(made ? `${made.ref} was created, but: ${er.message} Use its buttons under Your requests.` : er.message, true); }
    if (made) { d = await api('/api/organizer/print'); f.qty = {}; f.num = {}; f.price = {}; draw(); }
    else { all.forEach((x) => { x.disabled = false; }); b.innerHTML = label; }
  };
  const payload = () => ({ eventId: f.eventId, lines: lines().map(({ tierId, qty, seatLabel, seatStart, price }) => ({ tierId, qty, seatLabel, seatStart, price })), design: f.design, fulfil: f.fulfil });
  const send = async () => {
    const err = document.getElementById('prtErr'); err.hidden = true;
    const b = document.getElementById('prtSend'); b.disabled = true;
    try {
      if (free) {
        const ev0 = evOf();
        const numbering = await askNumbering({ ref: 'Free batch', eventTitle: ev0 ? ev0.title : '', price: { qty: total() } }, ev0 && ev0.printed);
        if (!numbering) { b.disabled = false; return; }
        const r = await api('/api/admin/print/free', { method: 'POST', body: { eventId: f.eventId, lines: payload().lines, design: f.design, numbering } });
        toast(`✓ Free batch ${r.order.ref} created (${r.order.price.qty} tickets). Downloading the print file…`);
        b.textContent = '⏳ Making PDF…';
        try { await downloadPdf('/api/admin/print/' + encodeURIComponent(r.order.id) + '/pdf'); } catch (er) { toast(er.message, true); }
        location.hash = '#/admin/print';
        return;
      }
      const r = await api('/api/organizer/print', { method: 'POST', body: payload() });
      if (woo) { const p = await api('/api/organizer/print/' + encodeURIComponent(r.order.id) + '/pay', { method: 'POST' }); location.href = p.url; return; }
      toast(`✓ Request ${r.order.ref} sent. We'll be in touch about payment.`);
      d = await api('/api/organizer/print');
      f.qty = {}; f.num = {}; f.price = {};
      draw(); window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { err.textContent = e.message; err.hidden = false; err.scrollIntoView({ block: 'center' }); b.disabled = false; }
  };
  const wire = () => {
    document.getElementById('prtPage').onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.pay) { b.disabled = true; try { location.href = (await api('/api/organizer/print/' + encodeURIComponent(b.dataset.pay) + '/pay', { method: 'POST' })).url; } catch (er) { toast(er.message, true); b.disabled = false; } return; }
      if (b.dataset.bypass) { const o = d.orders.find((x) => x.id === b.dataset.bypass); if (o && await printBypass(b, o)) { d = await api('/api/organizer/print'); draw(); } return; }
      if (b.dataset.direct && me.role === 'admin') { await adminDirect(b); return; }
      if (b.dataset.oproof) { const o = d.orders.find((x) => x.id === b.dataset.oproof); b.disabled = true; try { await downloadPdf('/api/organizer/print/proof', { method: 'POST', body: { eventId: o.eventId, lines: o.lines, design: o.design } }); } catch (er) { toast(er.message, true); } b.disabled = false; return; }
      if (b.dataset.ocancel) { if (!confirm('Cancel this printed tickets request?')) return; try { await api('/api/organizer/print/' + encodeURIComponent(b.dataset.ocancel) + '/cancel', { method: 'POST' }); d = await api('/api/organizer/print'); draw(); toast('Request cancelled'); } catch (er) { toast(er.message, true); } return; }
      if (b.id === 'prtProof') { b.disabled = true; try { await downloadPdf('/api/organizer/print/proof', { method: 'POST', body: payload() }); } catch (er) { toast(er.message, true); } b.disabled = false; return; }
      if (b.dataset.mode) { f.design.mode = b.dataset.mode === 'custom' ? 'custom' : 'simple'; if (f.design.mode === 'custom' && !(f.design.items || []).length) f.design.items = tjdStarter(f.design); draw(); return; }
      if (b.id === 'prtNoBg') { f.design.bgImage = ''; draw(); }
      const paint = () => { const box = document.getElementById('prtColorBox'); if (box) box.innerHTML = printColorsHtml(f.design, f.slot || 'mainColor'); preview(); };
      if (b.dataset.theme) { const t = PRINT_THEMES[Number(b.dataset.theme)]; if (t) PRINT_COLOR_SLOTS.forEach(([k], i) => { f.design[k] = t[i + 1]; }); paint(); return; }
      if (b.dataset.slot) { f.slot = b.dataset.slot; paint(); return; }
      if (b.dataset.pc) { f.design[f.slot || 'mainColor'] = b.dataset.pc; paint(); return; }
    };
    const form = document.getElementById('prtForm'); if (!form) return;
    form.oninput = (e) => {
      const t = e.target;
      if (t.dataset.qty) { f.qty[t.dataset.qty] = Math.max(0, Math.floor(Number(t.value) || 0)); summary(); preview(); qtyNote(); return; }
      if (t.dataset.price) { (f.price ||= {})[t.dataset.price] = t.value; preview(); return; }
      if (t.dataset.numlabel) { (f.num[t.dataset.numlabel] ||= {}).label = t.value; preview(); return; }
      if (t.dataset.numstart) { (f.num[t.dataset.numstart] ||= {}).start = t.value; preview(); return; }
      if (t.dataset.d) { f.design[t.dataset.d] = t.dataset.d === 'bgShade' ? Number(t.value) : t.value; if (t.dataset.d === 'bgShade') document.getElementById('prtShadeV').textContent = t.value + '%'; preview(); return; }
      if (t.dataset.f) { f.fulfil[t.dataset.f] = t.value; }
    };
    form.onchange = async (e) => {
      const t = e.target;
      if (t.name === 'eventId') { f.eventId = t.value; f.qty = {}; f.num = {}; f.price = {}; draw(); return; }
      if (t.dataset.numon) { const n = (f.num[t.dataset.numon] ||= { label: '', start: 1 }); n.on = t.checked; if (t.checked && !n.label) { const ev = evOf(); const tier = ev && ev.tiers.find((x) => x.id === t.dataset.numon); n.label = tier && /table/i.test(tier.name) ? 'Table' : 'Seat'; } draw(); return; }
      if (t.dataset.show) { f.design.show[t.dataset.show] = t.checked; preview(); return; }
      if (t.type === 'color' && t.dataset.d) { const box = document.getElementById('prtColorBox'); if (box) box.innerHTML = printColorsHtml(f.design, f.slot || 'mainColor'); return; }
      if (t.name === 'method') { f.fulfil.method = t.value; draw(); return; }
      if (t.id === 'prtBg') {
        const file = t.files[0]; if (!file) return;
        if (file.size > 20 * 1024 * 1024) return toast('That picture is too big (20 MB max)', true);
        try {
          toast('Uploading graphic…');
          const raw = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the picture')); r.readAsDataURL(file); });
          f.design.bgImage = (await api('/api/upload', { method: 'POST', body: { dataUrl: await toJpeg(raw) } })).url;
          draw(); toast('✓ Graphic added');
        } catch (er) { toast(er.message, true); }
      }
    };
    preview(); summary(); qtyNote();
  };
  const qtyNote = () => { const el = document.getElementById('prtQtyNote'); if (el) el.textContent = total() ? `${total()} tickets in total.` : `Type how many you need. The smallest order is ${s.minQty} tickets in total.`; };
  draw();
}

// Ticket numbers across batches: when an event already has printed tickets, the admin chooses whether a new batch
// continues the numbering (No. 0051 …) or starts over at No. 0001. QR codes are always new and never repeat.
const n4 = (x) => String(x).padStart(4, '0');
/** "Ticket No. 0051–0150 · continues from earlier batches" line for a request card ('' before the tickets exist). */
function printNumbersLine(o) {
  const n = o.numbering || {};
  if (o.issued && n.first) return `<div class="small prt-nums">🔢 Ticket No. <b>${n4(n.first)}–${n4(n.last)}</b>${n.mode === 'restart' && n.prevCount ? ' · numbering started over' : n.prevCount ? ' · continues from earlier batches' : ''}</div>`;
  if (!o.issued && n.prevCount && o.status !== 'cancelled') return `<div class="small prt-nums">🔢 This event already has <b>${n.prevCount}</b> printed ticket${n.prevCount === 1 ? '' : 's'} (up to No. ${n4(n.prevLast)}). You will be asked how to number this batch.</div>`;
  return '';
}
/**
 * The pop-up. o: { ref, eventTitle, price: { qty } }, prev: { prevCount, prevBatches, prevLast }.
 * Resolves 'continue' or 'restart' (straight away with 'continue' when the event has no earlier printed tickets), or null when closed.
 */
function askNumbering(o, prev, note = '') {
  if (!prev || !prev.prevCount) return Promise.resolve('continue');
  const qty = o.price.qty, last = prev.prevLast, b = prev.prevBatches;
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.id = 'numModal'; wrap.className = 'modal-backdrop tj-root';
    wrap.innerHTML = `<div class="modal num-pop" role="dialog" aria-modal="true" aria-label="Ticket numbers">
      <div class="modal-head"><h3>🔢 Ticket numbers${o.ref ? ' · ' + esc(o.ref) : ''}</h3><button class="modal-x" aria-label="Close">×</button></div>
      <p style="margin:0 0 12px"><b>${esc(o.eventTitle || 'This event')}</b> already has <b>${prev.prevCount}</b> printed ticket${prev.prevCount === 1 ? '' : 's'} from ${b} earlier batch${b === 1 ? '' : 'es'}, numbered up to <b>No. ${n4(last)}</b>. How should the <b>${qty}</b> new ticket${qty === 1 ? '' : 's'} be numbered?</p>
      <div class="num-choices">
        <button type="button" class="num-choice num-continue" data-num="continue"><strong>➡️ Continue the numbering</strong><span class="num-range">No. ${n4(last + 1)} – ${n4(last + qty)}</span><small>Recommended: every ticket for this event keeps its own number, so they are easy to keep track of.</small></button>
        <button type="button" class="num-choice num-restart" data-num="restart"><strong>🔁 Start over at No. 0001</strong><span class="num-range">No. 0001 – ${n4(qty)}</span><small>The numbers repeat the earlier batch${b === 1 ? '' : 'es'}.</small></button>
      </div>
      <p class="muted small num-qr">🔒 Either way, every ticket gets its own brand-new QR code. QR codes never repeat, so each ticket still scans only once at the door.</p>
      ${note ? `<p class="muted small" style="margin:6px 0 0">${note}</p>` : ''}
      <div class="actions" style="justify-content:flex-end;margin-top:12px"><button type="button" class="btn btn-ghost" data-x>Cancel</button></div>
    </div>`;
    tjFloat().appendChild(wrap);
    const done = (v) => { wrap.remove(); document.removeEventListener('keydown', key); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') done(null); };
    document.addEventListener('keydown', key);
    wrap.onclick = (e) => { const c = e.target.closest('[data-num]'); if (c) return done(c.dataset.num); if (e.target === wrap || e.target.closest('.modal-x,[data-x]')) done(null); };
    wrap.querySelector('.num-continue').focus();
  });
}
/** Admin: who gets the emailed print file. Resolves the address(es), or '' when closed. */
function askPrintEmail(def, qty, title) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.id = 'prtEmailModal'; wrap.className = 'modal-backdrop tj-root';
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Email tickets">
      <div class="modal-head"><h3>✉️ Email tickets</h3><button class="modal-x" aria-label="Close">×</button></div>
      <p style="margin:0 0 12px">The print file for <b>${qty}</b> ticket${qty === 1 ? '' : 's'} for <b>${esc(title)}</b> is attached to the email (PDF, 10 tickets per page).</p>
      <div class="field"><label for="prtEmailTo">Send to</label><input id="prtEmailTo" type="text" inputmode="email" autocomplete="email" value="${esc(def)}" placeholder="name@example.com" /></div>
      <p class="muted small" style="margin:6px 0 0">Separate up to 5 addresses with commas. The tickets are created now, marked "Payment waived".</p>
      <div class="actions" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn btn-ghost" data-x>Cancel</button><button type="button" class="btn btn-primary" id="prtEmailGo">✉️ Create & email</button></div>
    </div>`;
    tjFloat().appendChild(wrap);
    const inp = wrap.querySelector('#prtEmailTo');
    const done = (v) => { wrap.remove(); resolve(v); };
    const go = () => { const v = inp.value.trim(); if (!/@/.test(v)) { toast('Type an email address', true); inp.focus(); return; } done(v); };
    wrap.onclick = (e) => { if (e.target.closest('#prtEmailGo')) return go(); if (e.target === wrap || e.target.closest('.modal-x,[data-x]')) done(''); };
    wrap.onkeydown = (e) => { if (e.key === 'Enter') go(); if (e.key === 'Escape') done(''); };
    inp.focus(); inp.select();
  });
}
/** Tickets created automatically (e.g. paid online) without anyone choosing: ask once, before the first download. */
const printNumAsk = (o) => !!(o.issued && o.numbering && o.numbering.mode && !o.numbering.set && o.status === 'paid' && o.numbering.prevCount > 0);
/** Asks (if needed) and saves the numbering of tickets that already exist. false = the admin closed the pop-up. */
async function printNumFix(o) {
  if (!printNumAsk(o)) return true;
  const n = o.numbering;
  // the earlier batches are what came before this request, so the pop-up shows those numbers
  const mode = await askNumbering(o, n);
  if (!mode) return false;
  const r = await api('/api/admin/print/' + encodeURIComponent(o.id) + '/numbering', { method: 'POST', body: { numbering: mode } });
  Object.assign(o, r.order);
  toast(`${o.ref}: ticket No. ${n4(o.numbering.first)}–${n4(o.numbering.last)}`);
  return true;
}
// Admin only: the green "Bypass pay & download" button on every printed tickets request.
// Not paid yet: the tickets are created without payment (marked "Payment waived") and the print file downloads.
// Already created (paid, waived or free): the print file downloads straight away.
function printBypassBtn(o) {
  if (!me || me.role !== 'admin' || o.status === 'cancelled') return '';
  return o.issued
    ? `<button type="button" class="btn btn-green btn-sm prt-bypass" data-bypass="${esc(o.id)}" title="Download the print file (no payment needed)">⬇ Download tickets</button>`
    : `<button type="button" class="btn btn-green btn-sm prt-bypass" data-bypass="${esc(o.id)}" title="Create the tickets without payment and download the print file">⬇ Bypass pay &amp; download</button>`;
}
/** Runs the green button. Returns true when the request changed (the list should be reloaded). */
async function printBypass(b, o) {
  const label = b.innerHTML;
  const prev = o.numbering || {};
  let numbering = null, renumbered = false;
  if (!o.issued) {
    if (prev.prevCount) { numbering = await askNumbering(o, prev, 'No payment is taken: the request will be marked "Payment waived" and the print file downloads.'); if (!numbering) return false; }
    else if (!confirm(`Create the ${o.price.qty} tickets for ${o.ref} and download the print file without payment? The request will be marked "Payment waived".`)) return false;
  } else if (printNumAsk(o)) {
    try { if (!(await printNumFix(o))) return false; renumbered = true; } catch (er) { toast(er.message, true); return false; }
  }
  b.disabled = true;
  try {
    if (!o.issued) { b.textContent = '⏳ Creating tickets…'; await api('/api/admin/print/' + encodeURIComponent(o.id) + '/waive', { method: 'POST', body: numbering ? { numbering } : {} }); }
    b.textContent = '⏳ Making PDF…';
    await downloadPdf('/api/admin/print/' + encodeURIComponent(o.id) + '/pdf');
    toast(o.issued ? `✓ ${o.ref}: print file downloaded` : `✓ ${o.ref}: payment bypassed, tickets created and downloaded`);
    return !o.issued || renumbered;
  } catch (er) { toast(er.message, true); return renumbered; }
  finally { b.disabled = false; b.innerHTML = label; }
}
// Admin Panel → Printed Tickets: requests, the print file, and prices
/** Download a big print file in batches: pages 1–10, 11–20, … or any range. */
function printPagesHtml(o) {
  const n = Math.ceil((o.price.qty || 0) / 10); if (n < 2) return '';
  const chunks = []; for (let a = 1; a <= n; a += 10) chunks.push([a, Math.min(n, a + 9)]);
  return `<details class="prt-pages"><summary>📄 Pages… (${n})</summary><div class="prt-pagebox">
    ${n > 10 ? chunks.map(([a, b]) => `<button type="button" class="btn btn-ghost btn-sm" data-pr="${esc(o.id)}" data-a="${a}" data-b="${b}">Pages ${a}–${b}</button>`).join('') : ''}
    <span class="small">Pages</span><input type="number" min="1" max="${n}" value="1" data-pfrom aria-label="First page" /><span class="small">to</span><input type="number" min="1" max="${n}" value="${n}" data-pto aria-label="Last page" />
    <button type="button" class="btn btn-primary btn-sm" data-prange="${esc(o.id)}">⬇ Download</button></div></details>`;
}
async function adminPrint(body, params) {
  let d = await api('/api/admin/print');
  let tab = params && params.get('tab') === 'prices' ? 'prices' : 'orders', filter = 'open';
  const NEXT = { awaiting_payment: ['paid', '✓ Mark paid'], paid: ['printing', '🖨️ Printing'], printing: ['ready', '📦 Ready'], ready: ['delivered', '✅ Delivered'] };
  const isOpen = (o) => !['delivered', 'cancelled'].includes(o.status);
  let s = JSON.parse(JSON.stringify(d.settings));
  const draw = () => {
    const list = d.orders.filter((o) => filter === 'all' || (filter === 'open' ? isOpen(o) : o.status === filter));
    body.innerHTML = `
      <div class="section-head"><div><h2>🖨️ Printed Tickets</h2><p class="muted">Organizers order paper tickets here. When a request is paid, its tickets are created (each with its own QR code) and you can download the print file: 10 tickets per Letter page, ready to print and cut.</p></div></div>
      <div class="prt-freebar"><a class="btn btn-primary btn-sm" href="#/print?free=1">🎁 Free batch</a><span class="muted small">Make printed tickets for any event at no charge and download the print file.</span></div>
      <nav class="ck-tabs" role="tablist"><button type="button" class="${tab === 'orders' ? 'on' : ''}" data-tab="orders">📋 Requests</button><button type="button" class="${tab === 'prices' ? 'on' : ''}" data-tab="prices">💲 Prices & delivery</button></nav>
      ${tab === 'orders' ? `
        <div class="prt-filters">${[['open', 'Open', d.orders.filter(isOpen).length], ['awaiting_payment', 'Awaiting payment'], ['paid', 'Paid'], ['printing', 'Printing'], ['ready', 'Ready'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled'], ['all', 'All', d.orders.length]].map(([k, l, n]) => `<button type="button" class="chip${filter === k ? ' active' : ''}" data-filter="${k}">${l} <b>${n ?? d.counts[k] ?? 0}</b></button>`).join('')}</div>
        ${list.length ? list.map((o) => `<div class="prt-ord prt-adm">
          <div class="prt-ord-main"><div><strong>${esc(o.ref)}</strong> · ${esc(o.eventTitle)} ${printBadge(o.status)}${o.free ? ' <span class="badge prt-free">🎁 Free batch</span>' : ''}${o.waived ? ' <span class="badge prt-free">Payment waived</span>' : ''}${o.design && o.design.mode === 'custom' ? ' <span class="badge">🎨 Designer</span>' : ''}</div>
            <div class="muted small">${esc(o.orgName)} · ${esc(o.orgEmail)} · requested ${esc(fmtShort(o.createdAt))}${o.paidAt ? ' · paid ' + esc(fmtShort(o.paidAt)) : ''}</div>
            <div class="small"><b>${o.price.qty} tickets</b>: ${o.lines.map((l) => `${l.qty} × ${esc(l.tierName)} @ ${Number(l.price) > 0 ? money(l.price) : 'Free'}${l.seatLabel ? ` (${esc(l.seatLabel)} ${l.seatStart}–${l.seatStart + l.qty - 1})` : ''}`).join(' · ')}</div>
            ${o.free ? '<div class="small">🎁 <b>Free</b>, no charge</div>' : `<div class="small">${o.price.qty} × ${money(o.price.each)} = ${money(o.price.tickets)}${o.price.setup ? ` + setup ${money(o.price.setup)}` : ''}${o.price.delivery ? ` + delivery ${money(o.price.delivery)}` : ''} = <b>${money(o.price.total)}</b></div>`}
            ${printNumbersLine(o)}
            <div class="small">${o.fulfil.method === 'delivery' ? `🚚 Deliver to <b>${esc(o.fulfil.address)}</b>` : '🏪 Pickup'} · ${esc(o.fulfil.name)} · <a href="tel:${esc(o.fulfil.phone)}">${esc(o.fulfil.phone)}</a>${o.fulfil.note ? `<br>📝 ${esc(o.fulfil.note)}` : ''}</div>
            <div class="prt-swatches" title="Ticket colours">${['mainColor', 'textColor', 'accent', 'stubColor', 'stubText'].map((k) => `<i style="background:${esc(o.design[k])}"></i>`).join('')}${o.design.bgImage ? ' <span class="small muted">+ background graphic</span>' : ''}</div>
            <div class="prt-note"><textarea rows="1" maxlength="1000" placeholder="Private note (only admins see it)" data-note="${esc(o.id)}">${esc(o.adminNote)}</textarea></div>
          </div>
          <div class="actions prt-acts">
            ${printBypassBtn(o)}${o.issued && o.status !== 'cancelled' ? printPagesHtml(o) : ''}
            <button type="button" class="btn btn-ghost btn-sm" data-proof="${esc(o.id)}">Proof</button>
            ${NEXT[o.status] ? `<button type="button" class="btn btn-green btn-sm" data-st="${esc(o.id)}" data-to="${NEXT[o.status][0]}">${NEXT[o.status][1]}</button>` : ''}
            ${o.status !== 'cancelled' && o.status !== 'delivered' ? `<button type="button" class="btn btn-danger btn-sm" data-st="${esc(o.id)}" data-to="cancelled">Cancel</button>` : ''}
          </div></div>`).join('') : '<div class="empty"><p class="muted">No requests here.</p></div>'}` : `
        <div class="seo-card"><div class="pf-rows">
          <label class="pf-row"><span class="pf-sw"><input type="checkbox" data-s="enabled" ${s.enabled ? 'checked' : ''} /><i></i></span><span><strong>Organizers can order printed tickets</strong><span class="small muted">Switch off to stop new requests (open requests stay).</span></span></label>
        </div></div>
        <h3 class="pf-h">💲 Price per ticket</h3>
        <div class="seo-card">
          <p class="muted small" style="margin-top:0">The price per ticket drops as the order grows, so 100 tickets never cost double 50. Each step applies from that number of tickets up.</p>
          <div class="prt-rate-rows">${s.rates.map((r, i) => `<div class="prt-rate-row"><label>From <input type="number" min="1" step="1" data-rate="${i}" data-k="from" value="${r.from}" /> tickets</label><label>$ <input type="number" min="0" step="0.01" data-rate="${i}" data-k="each" value="${r.each}" /> each</label>${s.rates.length > 1 ? `<button type="button" class="gl-del" data-delrate="${i}" aria-label="Remove step">✕</button>` : ''}</div>`).join('')}</div>
          <button type="button" class="btn btn-ghost btn-sm" id="prtAddRate">+ Add a price step</button>
          <div class="prt-examples" id="prtEx"></div>
          <div class="row prt-row3">
            <div class="field"><label>Smallest order</label><input type="number" min="1" data-s="minQty" value="${s.minQty}" /></div>
            <div class="field"><label>Biggest order</label><input type="number" min="1" data-s="maxQty" value="${s.maxQty}" /></div>
            <div class="field"><label>Setup fee ($, per order)</label><input type="number" min="0" step="0.01" data-s="setupFee" value="${s.setupFee}" /></div>
          </div>
        </div>
        <h3 class="pf-h">📦 Pickup & delivery</h3>
        <div class="seo-card">
          <div class="pf-rows"><label class="pf-row"><span class="pf-sw"><input type="checkbox" data-s="pickup" ${s.pickup ? 'checked' : ''} /><i></i></span><span><strong>Pickup (free)</strong></span></label></div>
          <div class="field"><label>Where they pick up</label><input data-s="pickupPlace" maxlength="200" value="${esc(s.pickupPlace)}" /></div>
          <div class="pf-rows"><label class="pf-row"><span class="pf-sw"><input type="checkbox" data-s="delivery" ${s.delivery ? 'checked' : ''} /><i></i></span><span><strong>Delivery</strong></span></label></div>
          <div class="row prt-row2"><div class="field"><label>Delivery fee ($)</label><input type="number" min="0" step="0.01" data-s="deliveryFee" value="${s.deliveryFee}" /></div><div class="field"><label>Delivery note</label><input data-s="deliveryNote" maxlength="200" value="${esc(s.deliveryNote)}" placeholder="e.g. New Providence only" /></div></div>
          <div class="field"><label>Printing time (shown to organizers)</label><input data-s="turnaround" maxlength="120" value="${esc(s.turnaround)}" /></div>
        </div>
        <div class="actions"><button type="button" class="btn btn-primary" id="prtSave">Save prices</button></div>`}`;
    if (tab === 'prices') examples();
  };
  const examples = () => {
    const el = document.getElementById('prtEx'); if (!el) return;
    const rates = s.rates.map((r) => ({ from: Number(r.from) || 0, each: Number(r.each) || 0 })).sort((a, b) => a.from - b.from);
    el.innerHTML = 'Examples: ' + [50, 100, 150, 250, 500].map((n) => `<span><b>${n}</b> = ${money(r2(n * printEach(n, rates)) + (Number(s.setupFee) || 0))}</span>`).join('');
  };
  body.oninput = (e) => {
    const t = e.target;
    if (t.dataset.rate != null) { s.rates[Number(t.dataset.rate)][t.dataset.k] = t.value; examples(); }
    else if (t.dataset.s && t.type !== 'checkbox') { s[t.dataset.s] = t.value; if (t.dataset.s === 'setupFee') examples(); }
  };
  body.onchange = async (e) => {
    const t = e.target;
    if (t.dataset.s && t.type === 'checkbox') s[t.dataset.s] = t.checked;
    if (t.dataset.note) { try { await api('/api/admin/print/' + encodeURIComponent(t.dataset.note), { method: 'PUT', body: { adminNote: t.value } }); toast('Note saved'); } catch (er) { toast(er.message, true); } }
  };
  body.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tab) { tab = b.dataset.tab; draw(); return; }
    if (b.dataset.filter) { filter = b.dataset.filter; draw(); return; }
    if (b.id === 'prtAddRate') { const last = s.rates[s.rates.length - 1] || { from: 0, each: 1 }; s.rates.push({ from: Number(last.from) + 50, each: Math.max(0, r2(Number(last.each) - 0.05)) }); draw(); return; }
    if (b.dataset.delrate != null) { s.rates.splice(Number(b.dataset.delrate), 1); draw(); return; }
    if (b.id === 'prtSave') {
      b.disabled = true;
      try { d.settings = (await api('/api/admin/print/settings', { method: 'PUT', body: { ...s, rates: s.rates.map((r) => ({ from: Number(r.from), each: Number(r.each) })), minQty: Number(s.minQty), maxQty: Number(s.maxQty), setupFee: Number(s.setupFee), deliveryFee: Number(s.deliveryFee) } })).settings; s = JSON.parse(JSON.stringify(d.settings)); toast('✓ Prices saved'); draw(); }
      catch (er) { toast(er.message, true); b.disabled = false; }
      return;
    }
    if (b.dataset.pr || b.dataset.prange) {
      const box = b.closest('.prt-pagebox');
      const a = b.dataset.pr ? Number(b.dataset.a) : Number(box.querySelector('[data-pfrom]').value), z = b.dataset.pr ? Number(b.dataset.b) : Number(box.querySelector('[data-pto]').value);
      if (!(a >= 1) || !(z >= a)) { toast('Choose a first page and a last page', true); return; }
      const po = d.orders.find((x) => x.id === (b.dataset.pr || b.dataset.prange));
      if (po && printNumAsk(po)) { try { if (!(await printNumFix(po))) return; } catch (er) { toast(er.message, true); return; } }
      const l = b.innerHTML; b.disabled = true; b.innerHTML = '⏳ Making PDF…';
      try { await downloadPdf('/api/admin/print/' + encodeURIComponent(b.dataset.pr || b.dataset.prange) + '/pages/' + a + '-' + z); } catch (er) { toast(er.message, true); }
      b.disabled = false; b.innerHTML = l; return;
    }
    if (b.dataset.bypass) {
      const o = d.orders.find((x) => x.id === b.dataset.bypass);
      if (o && await printBypass(b, o)) { d = await api('/api/admin/print'); draw(); }
      return;
    }
    if (b.dataset.pdf || b.dataset.proof) { const id = b.dataset.pdf || b.dataset.proof; const l = b.innerHTML; b.disabled = true; b.innerHTML = '⏳ Making PDF…'; try { await downloadPdf('/api/admin/print/' + encodeURIComponent(id) + (b.dataset.pdf ? '/pdf' : '/proof')); } catch (er) { toast(er.message, true); } b.disabled = false; b.innerHTML = l; return; }
    if (b.dataset.st) {
      const to = b.dataset.to, o = d.orders.find((x) => x.id === b.dataset.st);
      if (to === 'cancelled' && !confirm(`Cancel ${o.ref}?${o.issued ? ' Its printed tickets will stop working at the door.' : ''}`)) return;
      let numbering = null;
      if (to === 'paid' && !o.issued && o.numbering && o.numbering.prevCount) { numbering = await askNumbering(o, o.numbering, `Marks ${esc(o.ref)} as paid (${money(o.price.total)}) and creates its tickets.`); if (!numbering) return; }
      else if (to === 'paid' && !confirm(`Mark ${o.ref} as paid (${money(o.price.total)})? Its ${o.price.qty} tickets will be created.`)) return;
      b.disabled = true;
      try { await api('/api/admin/print/' + encodeURIComponent(o.id), { method: 'PUT', body: numbering ? { status: to, numbering } : { status: to } }); d = await api('/api/admin/print'); toast(`${o.ref}: ${PRINT_STATUS[to][0]}`); draw(); }
      catch (er) { toast(er.message, true); b.disabled = false; }
    }
  };
  draw();
}

// ---------- Staff Badges (organizers): printable ID badges with a QR code that scans once ----------
const BADGE_STYLES = [['classic', 'Classic'], ['bold', 'Bold'], ['night', 'Night'], ['minimal', 'Minimal']];
const BADGE_ROLES = ['Security', 'Door', 'Bar', 'Promoter', 'Crew', 'Manager', 'VIP Host', 'Medic', 'Photographer', 'DJ'];
const badgeQrSrc = (code) => TJ.rest + 'qr/' + code + '.svg';
const badgeCodeIn = (raw) => { const m = String(raw || '').trim().toUpperCase().match(/TJB-[0-9A-F]{10}/); return m ? m[0] : ''; };
/** One badge at real ID-card size (54 × 86 mm), all styles inline so the preview, the list and the printout match. */
function badgeHtml(b, org, abs = (u) => u) {
  const c = /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : '#eb742a';
  const n = parseInt(c.slice(1), 16), lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  const on = lum > 0.62 ? '#111111' : '#ffffff';
  const name = String(b.name || '').trim() || 'Staff Name', role = String(b.role || '').trim() || 'Role';
  const nameMm = name.length > 24 ? 3.3 : name.length > 16 ? 4 : 4.9;
  const orgName = b.showOrg !== false && org ? org : 'STAFF';
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const photo = (size, radius, ring, bg) => b.photo
    ? `<img src="${esc(abs(b.photo))}" alt="" style="display:block;width:${size}mm;height:${size}mm;object-fit:cover;border-radius:${radius};${ring ? `border:0.8mm solid ${ring};` : ''}box-sizing:border-box;flex:none">`
    : `<div style="width:${size}mm;height:${size}mm;border-radius:${radius};${ring ? `border:0.8mm solid ${ring};` : ''}box-sizing:border-box;background:${bg};color:#9aa3b2;display:flex;align-items:center;justify-content:center;font-size:${size / 3}mm;font-weight:800;flex:none">${esc(initials || '?')}</div>`;
  const qr = (size, pad) => b.code
    ? `<div style="background:#fff;padding:${pad}mm;border-radius:1.2mm;flex:none;line-height:0"><img src="${esc(abs(badgeQrSrc(b.code)))}" alt="QR ${esc(b.code)}" style="display:block;width:${size}mm;height:${size}mm"></div>`
    : `<div style="background:#fff;padding:${pad}mm;border-radius:1.2mm;flex:none"><div style="width:${size}mm;height:${size}mm;background:repeating-conic-gradient(#1b1f2a 0 25%,#fff 0 50%) 0 0/3mm 3mm;opacity:.25"></div></div>`;
  const code = (color) => `<div style="font:700 1.9mm/1 Menlo,Consolas,monospace;letter-spacing:.2mm;color:${color};margin-top:1mm">${esc(b.code || 'TJB-··········')}</div>`;
  const clip = (lines) => `overflow:hidden;display:-webkit-box;-webkit-line-clamp:${lines};-webkit-box-orient:vertical;word-break:break-word`;
  const base = 'width:54mm;height:86mm;box-sizing:border-box;overflow:hidden;position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;font-family:Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;';
  const style = BADGE_STYLES.some(([k]) => k === b.style) ? b.style : 'classic';
  if (style === 'bold') {
    const roleMm = role.length > 12 ? 4.4 : role.length > 8 ? 5.6 : 7.2;
    return `<div class="bdg-card" style="${base}background:#fff;border:0.3mm solid #d1d5db;border-radius:3mm">
      <div style="width:100%;padding:2.6mm 3mm 0;box-sizing:border-box;font-size:2.2mm;font-weight:800;letter-spacing:.3mm;color:#1b1f2a;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(orgName)}</div>
      <div style="margin-top:2.4mm">${photo(27, '2mm', '', '#eef0f4')}</div>
      <div style="width:100%;margin-top:3mm;background:${c};color:${on};padding:2mm 2mm;box-sizing:border-box;font-size:${roleMm}mm;font-weight:900;line-height:1;text-transform:uppercase;letter-spacing:.2mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(role)}</div>
      <div style="margin-top:2.2mm;padding:0 3mm;font-size:${nameMm}mm;font-weight:800;line-height:1.12;color:#111;${clip(2)}">${esc(name)}</div>
      <div style="margin-top:auto;margin-bottom:2.6mm;display:flex;flex-direction:column;align-items:center">${qr(17, 0.6)}${code('#6b7280')}</div>
    </div>`;
  }
  if (style === 'night') {
    return `<div class="bdg-card" style="${base}background:#12161f;border:0.7mm solid ${c};border-radius:3mm;color:#fff">
      <div style="width:100%;padding:3mm 3mm 0;box-sizing:border-box;font-size:2.2mm;font-weight:800;letter-spacing:.35mm;color:${c};text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(orgName)}</div>
      <div style="margin-top:3mm">${photo(24, '50%', c, '#1f2633')}</div>
      <div style="margin-top:2.6mm;padding:0 3mm;font-size:${nameMm}mm;font-weight:800;line-height:1.12;color:#fff;${clip(2)}">${esc(name)}</div>
      <div style="margin-top:1.2mm;padding:0 3mm;font-size:3mm;font-weight:800;letter-spacing:.3mm;text-transform:uppercase;color:${c};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;box-sizing:border-box">${esc(role)}</div>
      <div style="margin-top:auto;margin-bottom:2.8mm;display:flex;flex-direction:column;align-items:center">${qr(18, 1)}${code('#9aa3b2')}</div>
    </div>`;
  }
  if (style === 'minimal') {
    return `<div class="bdg-card" style="${base}background:#fff;border:0.3mm solid #111;border-radius:2mm;color:#111;align-items:stretch;text-align:left;padding:3.5mm">
      <div style="font-size:2mm;font-weight:700;letter-spacing:.3mm;color:#6b7280;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(orgName)}</div>
      <div style="margin-top:3mm">${photo(22, '1.5mm', '', '#f3f4f6')}</div>
      <div style="margin-top:3mm;font-size:${nameMm}mm;font-weight:800;line-height:1.12;${clip(2)}">${esc(name)}</div>
      <div style="margin-top:1mm;font-size:2.9mm;color:#4b5563;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span style="display:inline-block;width:2mm;height:2mm;border-radius:50%;background:${c};margin-right:1mm;vertical-align:middle"></span>${esc(role)}</div>
      <div style="margin-top:auto;display:flex;align-items:flex-end;justify-content:space-between;gap:2mm"><div style="font:700 1.9mm/1.3 Menlo,Consolas,monospace;color:#9aa3b2">STAFF<br>${esc(b.code || 'TJB-··········')}</div>${qr(15, 0)}</div>
    </div>`;
  }
  return `<div class="bdg-card" style="${base}background:#fff;border:0.3mm solid #d1d5db;border-radius:3mm;color:#1b1f2a">
    <div style="width:100%;height:11mm;background:${c};color:${on};display:flex;align-items:center;justify-content:center;padding:0 3mm;box-sizing:border-box;font-size:2.6mm;font-weight:800;letter-spacing:.3mm;text-transform:uppercase;flex:none"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(orgName)}</span></div>
    <div style="margin-top:-4mm;background:#fff;border-radius:50%;padding:0.8mm;flex:none">${photo(24, '50%', c, '#eef0f4')}</div>
    <div style="margin-top:2mm;padding:0 3mm;font-size:${nameMm}mm;font-weight:800;line-height:1.12;${clip(2)}">${esc(name)}</div>
    <div style="margin-top:1.4mm;background:${c};color:${on};border-radius:99px;padding:0.9mm 3mm;font-size:2.7mm;font-weight:800;text-transform:uppercase;letter-spacing:.2mm;max-width:46mm;box-sizing:border-box;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(role)}</div>
    <div style="margin-top:auto;margin-bottom:2.6mm;display:flex;flex-direction:column;align-items:center">${qr(18, 0)}${code('#6b7280')}</div>
  </div>`;
}
/** Opens a print-ready sheet: badges at real size, 3 across, 9 per Letter page, with light cut lines. */
function printBadges(list, org) {
  if (!list.length) return toast('Choose at least one badge to print', true);
  const w = window.open('', '_blank');
  if (!w) return toast('Your browser blocked the print window. Allow pop-ups for this site and try again.', true);
  const abs = (u) => { try { return new URL(u, location.href).href; } catch { return u; } };
  const cards = list.map((b) => `<div class="cut">${badgeHtml(b, org, abs)}</div>`).join('');
  w.document.open();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Staff badges (${list.length})</title><style>
    @page { size: letter; margin: 7mm; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; background: #fff; }
    .tip { margin: 10px auto 14px; max-width: 170mm; padding: 10px 14px; border-radius: 8px; background: #fff7ed; border: 1px solid #fdba74; font-size: 13px; color: #7c2d12; }
    .sheet { display: grid; grid-template-columns: repeat(3, 54mm); gap: 3mm; justify-content: center; }
    .cut { width: 54mm; height: 86mm; outline: 0.2mm dashed #c9ced8; break-inside: avoid; page-break-inside: avoid; }
    @media print { .tip { display: none; } }
  </style></head><body><div class="tip">🖨️ Print at <b>100% / Actual size</b> on Letter paper — each badge is a standard ID card (54 × 86 mm). Cut along the dashed lines and slide into a badge holder.</div><div class="sheet">${cards}</div></body></html>`);
  w.document.close();
  const go = () => { try { w.focus(); w.print(); } catch {} };
  const imgs = [...w.document.images];
  let left = imgs.length;
  if (!left) return setTimeout(go, 200);
  const done = () => { if (--left === 0) setTimeout(go, 150); };
  imgs.forEach((i) => { if (i.complete) done(); else { i.onload = done; i.onerror = done; } });
  setTimeout(() => { if (left > 0) { left = 0; go(); } }, 8000);
}
function shrinkPhoto(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 700 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
      const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
      try { resolve(cv.toDataURL('image/jpeg', 0.86)); } catch { resolve(dataUrl); }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
// ---------- TicketJunkies POS (organizers and admins) ----------
// Sell tickets and physical products in person: tap tiles or scan a barcode, take cash / card / split payments,
// print an 80 mm receipt and the tickets (each with its own QR code that scans once), refund, and see the day's sales.
const POS = { data: null, cart: [], discount: { type: 'percent', value: '' }, customer: { name: '', email: '', phone: '' }, emailTickets: true, note: '', eventId: '', cat: 'all', q: '', range: 'today', from: '', to: '' };
const posR2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const posHeldKey = () => 'tj_pos_held_' + (me ? me.id : '');
const posHeld = () => { try { return JSON.parse(localStorage.getItem(posHeldKey()) || '[]'); } catch { return []; } };
const posSetHeld = (l) => { try { localStorage.setItem(posHeldKey(), JSON.stringify(l.slice(0, 30))); } catch {} };
const posMethodLabel = (m, S) => (m === 'cash' ? '💵 Cash' : m === 'card' ? '💳 ' + ((S && S.cardLabel) || 'Card') : '🔀 ' + ((S && S.otherLabel) || 'Other'));
function posTotals() {
  const S = (POS.data && POS.data.settings) || { taxRate: 0, taxTickets: false };
  const sub = posR2(POS.cart.reduce((a, l) => a + l.price * l.qty, 0));
  const dv = Number(POS.discount.value) || 0;
  const disc = Math.min(sub, posR2(POS.discount.type === 'percent' ? sub * Math.min(100, dv) / 100 : dv));
  const taxable = POS.cart.filter((l) => (l.kind === 'ticket' ? S.taxTickets : l.taxable)).reduce((a, l) => a + l.price * l.qty, 0) * (sub > 0 ? (sub - disc) / sub : 0);
  const tax = posR2(taxable * (Number(S.taxRate) || 0) / 100);
  return { sub, disc, tax, total: posR2(sub - disc + tax), count: POS.cart.reduce((a, l) => a + l.qty, 0) };
}
async function pagePos(params) {
  const tab = ['sell', 'sales', 'products', 'settings'].includes(params.get('tab')) ? params.get('tab') : 'sell';
  if (!POS.data || tab === 'sell' || tab === 'products') { loading(); POS.data = await api('/api/pos'); }
  const d = POS.data;
  if (!POS.eventId || !d.events.some((e) => e.id === POS.eventId)) POS.eventId = (d.events[0] || {}).id || '';
  const tabs = [['sell', '🛒 Sell'], ['sales', '📊 Sales'], ['products', '📦 Products'], ['settings', '⚙️ Settings']];
  $app.innerHTML = `<div class="pos-page">
    <div class="section-head"><div><a href="${me.role === 'admin' ? '#/admin' : '#/dashboard'}" class="small">← ${me.role === 'admin' ? 'Admin Panel' : 'My Events'}</a><h1>🧾 TicketJunkies POS</h1>
      <div class="muted">Sell tickets and products in person. Every ticket prints with its own QR code that scans once at the door.</div></div></div>
    <nav class="pos-tabs" aria-label="POS sections">${tabs.map(([k, l]) => `<a href="#/pos?tab=${k}" class="${k === tab ? 'active' : ''}">${l}</a>`).join('')}</nav>
    <div id="posBody"></div></div>`;
  const body = document.getElementById('posBody');
  if (tab === 'sell') {
    posSell(body);
    const paid = params.get('paid');
    if (paid) history.replaceState(null, '', location.pathname + location.search + '#/pos');
    posCardResume(body, paid);
  }
  else if (tab === 'sales') await posSales(body);
  else if (tab === 'products') posProducts(body);
  else posSettingsPage(body);
}
// ---------------- Sell (register) ----------------
function posTiles() {
  const d = POS.data; const q = POS.q.trim().toLowerCase();
  const ev = d.events.find((e) => e.id === POS.eventId);
  const tickets = ev && (POS.cat === 'all' || POS.cat === '__tickets') ? ev.tiers.map((t) => ({ kind: 'ticket', key: `t:${ev.id}:${t.id}`, name: t.name, sub: ev.title, price: t.price, left: t.left, ev, t })) : [];
  const prods = POS.cat === '__tickets' ? [] : d.products.filter((p) => p.active && (POS.cat === 'all' || (p.category || 'Other') === POS.cat))
    .map((p) => ({ kind: 'product', key: 'p:' + p.id, name: p.name, sub: p.category || '', price: p.price, p }));
  return [...tickets, ...prods].filter((x) => !q || (x.name + ' ' + x.sub + ' ' + ((x.p && (x.p.sku + ' ' + x.p.barcode)) || '')).toLowerCase().includes(q));
}
function posTileHtml(x) {
  if (x.kind === 'ticket') {
    const out = x.left <= 0;
    return `<button type="button" class="pos-tile pos-tile-t" data-add="${esc(x.key)}" ${out ? 'disabled' : ''}><span class="pos-tile-top">🎟️ Ticket</span><strong>${esc(x.name)}</strong><span class="pos-tile-sub">${esc(x.sub)}</span>
      <span class="pos-tile-foot"><b>${x.price > 0 ? money(x.price) : 'Free'}</b><span class="pos-badge ${out ? 'out' : x.left <= 10 ? 'low' : ''}">${out ? 'Sold out' : x.left + ' left'}</span></span></button>`;
  }
  const p = x.p; const out = p.track && p.stock <= 0; const low = p.track && !out && p.stock <= p.lowStock;
  return `<button type="button" class="pos-tile" data-add="${esc(x.key)}" style="--tile:${esc(p.color || '#eb742a')}"><span class="pos-tile-top">${esc(p.category || 'Product')}</span><strong>${esc(p.name)}</strong><span class="pos-tile-sub">${esc(p.sku || '')}</span>
    <span class="pos-tile-foot"><b>${money(p.price)}</b>${p.track ? `<span class="pos-badge ${out ? 'out' : low ? 'low' : ''}">${out ? 'Out of stock' : p.stock + ' in stock'}</span>` : ''}</span></button>`;
}
function posAdd(key, qty = 1) {
  const d = POS.data;
  let line = POS.cart.find((l) => l.key === key);
  if (key.startsWith('t:')) {
    const [, eid, tid] = key.split(':');
    const ev = d.events.find((e) => e.id === eid); const t = ev && ev.tiers.find((x) => x.id === tid);
    if (!t) return;
    const inCart = line ? line.qty : 0;
    if (inCart + qty > t.left) return toast(`Only ${t.left} "${t.name}" tickets left`, true);
    if (line) line.qty += qty; else POS.cart.push({ key, kind: 'ticket', eventId: eid, tierId: tid, name: t.name, sub: ev.title, price: t.price, qty });
  } else if (key.startsWith('p:')) {
    const p = d.products.find((x) => x.id === key.slice(2));
    if (!p) return;
    if (p.track && (line ? line.qty : 0) + qty > p.stock) toast(`Heads up: only ${Math.max(0, p.stock)} "${p.name}" in stock`, true);
    if (line) line.qty += qty; else POS.cart.push({ key, kind: 'product', productId: p.id, name: p.name, sub: p.sku || '', price: p.price, taxable: p.taxable, qty });
  }
  posDrawCart();
}
function posSell(body) {
  const d = POS.data;
  const cats = [...new Set(d.products.filter((p) => p.active).map((p) => p.category || 'Other'))].sort();
  const held = posHeld();
  body.innerHTML = `<div class="pos">
    <section class="pos-left">
      <div class="pos-bar">
        <input id="posSearch" type="search" placeholder="🔎 Search, or scan a barcode / SKU and press Enter" value="${esc(POS.q)}" autocomplete="off" aria-label="Search or scan" />
        ${d.events.length ? `<select id="posEvent" aria-label="Event for tickets">${d.events.map((e) => `<option value="${esc(e.id)}" ${e.id === POS.eventId ? 'selected' : ''}>🎟️ ${esc(e.title)} · ${esc(fmtShort(e.startsAt))}${e.status !== 'published' ? ' (' + esc(e.status) + ')' : ''}</option>`).join('')}</select>` : ''}
      </div>
      <div class="pos-cats">${[['all', 'All'], ...(d.events.length ? [['__tickets', '🎟️ Tickets']] : []), ...cats.map((c) => [c, c])].map(([k, l]) => `<button type="button" class="chip ${POS.cat === k ? 'active' : ''}" data-cat="${esc(k)}">${esc(l)}</button>`).join('')}</div>
      <div class="pos-grid" id="posGrid"></div>
      ${!d.events.length && !d.products.length ? `<div class="pos-empty"><p><b>Nothing to sell yet.</b></p><p class="muted">Add products in <a href="#/pos?tab=products">📦 Products</a>, or <a href="#/create">create an event</a> to sell its tickets here.</p></div>` : ''}
    </section>
    <aside class="pos-cart" aria-label="Current sale">
      <div class="pos-cart-head"><h3>Current sale</h3><div class="pos-cart-tools">
        <button type="button" class="btn btn-ghost btn-sm" id="posHold" title="Put this sale on hold and start another">⏸ Hold</button>
        <button type="button" class="btn btn-ghost btn-sm" id="posHeldBtn" ${held.length ? '' : 'disabled'}>📂 Held (${held.length})</button>
        <button type="button" class="btn btn-ghost btn-sm" id="posClear" title="Empty the cart">🗑</button></div></div>
      <div id="posLines" class="pos-lines"></div>
      <button type="button" class="link small pos-custom" id="posCustom">➕ Custom item / amount</button>
      <details class="pos-more" ${POS.customer.name || POS.customer.email ? 'open' : ''}><summary>👤 Customer <span class="muted small">— optional</span></summary>
        <div class="pos-cust"><input data-c="name" placeholder="Name" maxlength="80" value="${esc(POS.customer.name)}" /><input data-c="email" type="email" placeholder="Email (gets the tickets)" maxlength="120" value="${esc(POS.customer.email)}" /><input data-c="phone" type="tel" placeholder="Phone" maxlength="30" value="${esc(POS.customer.phone)}" /></div>
        <label class="chip-check"><input type="checkbox" id="posEmailT" ${POS.emailTickets ? 'checked' : ''} /> Email the tickets to the customer</label>
      </details>
      <div class="pos-disc"><span>🏷️ Discount</span><div class="seg"><button type="button" data-dt="percent" class="${POS.discount.type === 'percent' ? 'active' : ''}">%</button><button type="button" data-dt="fixed" class="${POS.discount.type === 'fixed' ? 'active' : ''}">$</button></div>
        <input id="posDisc" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(POS.discount.value)}" placeholder="0" aria-label="Discount" /></div>
      <div id="posTot" class="pos-tot"></div>
      <div class="pos-pay">
        <button type="button" class="btn btn-green pos-paybtn" data-pay="cash">💵 Cash</button>
        <button type="button" class="btn btn-blue pos-paybtn" data-pay="card">💳 ${esc(d.settings.cardLabel)}</button>
        <button type="button" class="btn btn-ghost pos-paybtn" data-pay="split">🔀 Split / ${esc(d.settings.otherLabel)}</button>
      </div>
      <div class="muted small pos-keys">Shortcuts: <kbd>F2</kbd> search · <kbd>F9</kbd> cash · <kbd>F10</kbd> card</div>
    </aside>
  </div>
  <button type="button" class="pos-jump" id="posJump" hidden></button>`;
  const grid = document.getElementById('posGrid');
  const drawGrid = () => { const t = posTiles(); grid.innerHTML = t.length ? t.map(posTileHtml).join('') : (d.events.length || d.products.length ? '<p class="muted">Nothing matches.</p>' : ''); };
  drawGrid();
  posDrawCart();
  const search = document.getElementById('posSearch');
  search.oninput = () => { POS.q = search.value; drawGrid(); };
  search.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = search.value.trim().toLowerCase(); if (!v) return;
    const hit = d.products.find((p) => p.active && ((p.barcode && p.barcode.toLowerCase() === v) || (p.sku && p.sku.toLowerCase() === v)));
    const list = posTiles().filter((x) => x.kind === 'product' || x.left > 0);
    if (hit) posAdd('p:' + hit.id); else if (list.length === 1) posAdd(list[0].key); else return toast('No product with that barcode or SKU', true);
    search.value = ''; POS.q = ''; drawGrid(); search.focus();
  };
  const evSel = document.getElementById('posEvent');
  if (evSel) evSel.onchange = () => { POS.eventId = evSel.value; drawGrid(); };
  body.querySelector('.pos-cats').onclick = (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; POS.cat = b.dataset.cat; body.querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('active', x === b)); drawGrid(); };
  grid.onclick = (e) => { const b = e.target.closest('[data-add]'); if (b) posAdd(b.dataset.add); };
  body.querySelectorAll('[data-c]').forEach((i) => { i.oninput = () => { POS.customer[i.dataset.c] = i.value; }; });
  document.getElementById('posEmailT').onchange = (e) => { POS.emailTickets = e.target.checked; };
  body.querySelectorAll('[data-dt]').forEach((b) => { b.onclick = () => { POS.discount.type = b.dataset.dt; body.querySelectorAll('[data-dt]').forEach((x) => x.classList.toggle('active', x === b)); posDrawCart(); }; });
  document.getElementById('posDisc').oninput = (e) => { POS.discount.value = e.target.value; posDrawTotals(); };
  document.getElementById('posClear').onclick = () => { if (!POS.cart.length || confirm('Empty this sale?')) { posReset(); posSell(body); } };
  document.getElementById('posHold').onclick = () => {
    if (!POS.cart.length) return toast('The cart is empty', true);
    const l = posHeld(); l.unshift({ at: Date.now(), cart: POS.cart, discount: POS.discount, customer: POS.customer, total: posTotals().total }); posSetHeld(l);
    posReset(); toast('Sale on hold. Open 📂 Held to bring it back.'); posSell(body);
  };
  document.getElementById('posHeldBtn').onclick = () => posHeldModal(body);
  document.getElementById('posCustom').onclick = () => posCustomModal();
  body.querySelectorAll('[data-pay]').forEach((b) => { b.onclick = () => posPayModal(b.dataset.pay, body); });
  POS.body = body;
  if (!POS.keys) {
    POS.keys = true;
    // shortcuts only while the register is on screen and no pop-up is open
    document.addEventListener('keydown', (e) => {
      const grid = document.getElementById('posGrid');
      if (!grid || document.querySelector('.modal-backdrop') || !['F2', 'F9', 'F10'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'F2') { const s2 = document.getElementById('posSearch'); if (s2) s2.focus(); }
      else posPayModal(e.key === 'F9' ? 'cash' : 'card', POS.body);
    });
  }
  if (matchMedia('(pointer: fine)').matches) search.focus();
}
function posReset() { POS.cart = []; POS.discount = { type: 'percent', value: '' }; POS.customer = { name: '', email: '', phone: '' }; POS.note = ''; POS.emailTickets = true; }
function posDrawCart() {
  const box = document.getElementById('posLines'); if (!box) return;
  box.innerHTML = POS.cart.length ? POS.cart.map((l, i) => `<div class="pos-line">
      <div class="pos-line-main"><strong>${l.kind === 'ticket' ? '🎟️ ' : ''}${esc(l.name)}</strong><span class="muted small">${esc(l.sub || '')}${l.sub ? ' · ' : ''}${l.price > 0 ? money(l.price) : 'Free'} each</span></div>
      <div class="pos-qty"><button type="button" data-q="${i}" data-d="-1" aria-label="One less">−</button><input type="number" min="1" max="500" value="${l.qty}" data-qi="${i}" aria-label="Quantity" /><button type="button" data-q="${i}" data-d="1" aria-label="One more">+</button></div>
      <b class="pos-line-tot">${money(l.price * l.qty)}</b><button type="button" class="pos-x" data-rm="${i}" aria-label="Remove">×</button></div>`).join('')
    : '<div class="pos-cart-empty muted">Tap a ticket or product to add it, or scan a barcode.</div>';
  box.onclick = (e) => {
    const q = e.target.closest('[data-q]'); const rm = e.target.closest('[data-rm]');
    if (q) { const l = POS.cart[+q.dataset.q]; const d = +q.dataset.d; if (d > 0 && l.kind === 'ticket') { posAdd(l.key, 1); return; } l.qty += d; if (l.qty < 1) POS.cart.splice(+q.dataset.q, 1); posDrawCart(); }
    if (rm) { POS.cart.splice(+rm.dataset.rm, 1); posDrawCart(); }
  };
  box.querySelectorAll('[data-qi]').forEach((i) => { i.onchange = () => { const l = POS.cart[+i.dataset.qi]; const n = Math.max(1, Math.min(500, Math.floor(Number(i.value)) || 1)); if (l.kind === 'ticket') { const ev = POS.data.events.find((e) => e.id === l.eventId); const t = ev && ev.tiers.find((x) => x.id === l.tierId); if (t && n > t.left) { toast(`Only ${t.left} "${t.name}" tickets left`, true); l.qty = t.left; } else l.qty = n; } else l.qty = n; posDrawCart(); }; });
  posDrawTotals();
}
function posDrawTotals() {
  const box = document.getElementById('posTot'); if (!box) return;
  const T = posTotals(); const S = POS.data.settings;
  box.innerHTML = `<div><span>Subtotal (${T.count} item${T.count === 1 ? '' : 's'})</span><span>${money(T.sub)}</span></div>
    ${T.disc ? `<div class="pos-neg"><span>Discount</span><span>−${money(T.disc)}</span></div>` : ''}
    ${S.taxRate ? `<div><span>${esc(S.taxName)} ${S.taxRate}%</span><span>${money(T.tax)}</span></div>` : ''}
    <div class="pos-grand"><span>Total</span><span>${money(T.total)}</span></div>`;
  document.querySelectorAll('.pos-paybtn').forEach((b) => { b.disabled = !POS.cart.length; });
  // phones and tablets: the cart sits under the tiles, so a floating bar jumps to it
  const j = document.getElementById('posJump');
  if (j) { j.hidden = !POS.cart.length; j.innerHTML = `🛒 ${T.count} item${T.count === 1 ? '' : 's'} · <b>${money(T.total)}</b> &nbsp;— Pay`; j.onclick = () => document.querySelector('.pos-cart').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
}
function posModal(label, inner) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop tj-root pos-modal';
  wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(label)}"><div class="modal-head"><h3>${label}</h3><button class="modal-x" aria-label="Close">×</button></div>${inner}</div>`;
  tjFloat().appendChild(wrap);
  const close = () => wrap.remove();
  wrap.onclick = (e) => { if (e.target === wrap || e.target.closest('.modal-x,[data-x]')) close(); };
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return { wrap, close };
}
function posCustomModal() {
  const { wrap, close } = posModal('➕ Custom item', `<div class="field"><label>Name</label><input id="pcName" maxlength="80" placeholder="e.g. Coat check, Parking" /></div>
    <div class="row"><div class="field"><label>Price</label><input id="pcPrice" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" /></div><div class="field"><label>Quantity</label><input id="pcQty" type="number" min="1" value="1" /></div></div>
    <label class="chip-check"><input type="checkbox" id="pcTax" checked /> Add tax</label>
    <div class="actions" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn btn-ghost" data-x>Cancel</button><button type="button" class="btn btn-primary" id="pcAdd">Add to sale</button></div>`);
  wrap.querySelector('#pcName').focus();
  wrap.querySelector('#pcAdd').onclick = () => {
    const price = Number(wrap.querySelector('#pcPrice').value); const qty = Math.max(1, Math.floor(Number(wrap.querySelector('#pcQty').value)) || 1);
    if (!Number.isFinite(price) || price < 0 || wrap.querySelector('#pcPrice').value === '') return toast('Enter a price', true);
    POS.cart.push({ key: 'c:' + Date.now(), kind: 'custom', name: wrap.querySelector('#pcName').value.trim() || 'Custom item', sub: '', price: posR2(price), taxable: wrap.querySelector('#pcTax').checked, qty });
    close(); posDrawCart();
  };
}
function posHeldModal(body) {
  const l = posHeld();
  const { wrap, close } = posModal('📂 Sales on hold', l.length ? `<div class="pos-heldlist">${l.map((h, i) => `<div class="pos-held"><div><strong>${money(h.total)}</strong> · ${h.cart.reduce((a, x) => a + x.qty, 0)} items${h.customer && h.customer.name ? ' · ' + esc(h.customer.name) : ''}<div class="muted small">${esc(new Date(h.at).toLocaleString())} · ${esc(h.cart.map((x) => x.name).slice(0, 3).join(', '))}</div></div>
    <div class="actions"><button type="button" class="btn btn-primary btn-sm" data-open="${i}">Open</button><button type="button" class="btn btn-ghost btn-sm" data-del="${i}">Delete</button></div></div>`).join('')}</div>` : '<p class="muted">No sales on hold.</p>');
  wrap.onclick = (e) => {
    if (e.target === wrap || e.target.closest('.modal-x')) return close();
    const o = e.target.closest('[data-open]'); const del = e.target.closest('[data-del]');
    if (o) {
      const list = posHeld(); const h = list.splice(+o.dataset.open, 1)[0];
      if (POS.cart.length) list.unshift({ at: Date.now(), cart: POS.cart, discount: POS.discount, customer: POS.customer, total: posTotals().total });
      posSetHeld(list); POS.cart = h.cart; POS.discount = h.discount || { type: 'percent', value: '' }; POS.customer = h.customer || { name: '', email: '', phone: '' };
      close(); posSell(body);
    }
    if (del) { const list = posHeld(); list.splice(+del.dataset.del, 1); posSetHeld(list); close(); posSell(body); }
  };
}
function posPayModal(kind, body) {
  if (!POS.cart.length) return toast('The cart is empty', true);
  const T = posTotals(); const S = POS.data.settings;
  const quick = [...new Set([T.total, Math.ceil(T.total / 5) * 5, Math.ceil(T.total / 10) * 10, Math.ceil(T.total / 20) * 20, 50, 100].filter((v) => v >= T.total))].slice(0, 5);
  const inner = kind === 'cash' ? `<div class="pos-due">Total <b>${money(T.total)}</b></div>
      <div class="field"><label for="ppCash">Cash received</label><input id="ppCash" type="number" min="0" step="0.01" inputmode="decimal" value="${T.total.toFixed(2)}" /></div>
      <div class="pos-quick">${quick.map((v) => `<button type="button" class="chip" data-v="${v}">${v === T.total ? 'Exact' : money(v)}</button>`).join('')}</div>
      <div class="pos-change" id="ppChange"></div>`
    : kind === 'card' ? `<div class="pos-due">Total <b>${money(T.total)}</b></div><p class="muted">Press <b>Complete sale</b> to open the card checkout and enter the customer's credit or debit card details.</p>`
    : `<div class="pos-due">Total <b>${money(T.total)}</b></div>
      <div class="pos-split">${['cash', 'card', 'other'].map((m) => `<div class="field"><label>${posMethodLabel(m, S)}</label><input type="number" min="0" step="0.01" inputmode="decimal" data-m="${m}" placeholder="0.00" /></div>`).join('')}</div>
      <div class="pos-change" id="ppChange"></div>`;
  const { wrap, close } = posModal(kind === 'cash' ? '💵 Cash payment' : kind === 'card' ? '💳 ' + esc(S.cardLabel) + ' payment' : '🔀 Split payment', inner + `<div class="error hidden" id="ppErr"></div>
    <div class="actions" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn btn-ghost" data-x>Back</button><button type="button" class="btn btn-primary" id="ppGo">✅ Complete sale</button></div>`);
  const payments = () => {
    if (kind === 'cash') return [{ method: 'cash', amount: posR2(wrap.querySelector('#ppCash').value) }];
    if (kind === 'card') return [{ method: 'card', amount: T.total }];
    return [...wrap.querySelectorAll('[data-m]')].map((i) => ({ method: i.dataset.m, amount: posR2(i.value) })).filter((p) => p.amount > 0);
  };
  const upd = () => {
    const box = wrap.querySelector('#ppChange'); if (!box) return;
    const paid = posR2(payments().reduce((a, p) => a + p.amount, 0));
    box.innerHTML = paid + 0.001 < T.total ? `<span class="pos-left-due">Still to pay: <b>${money(T.total - paid)}</b></span>` : `Change due: <b>${money(paid - T.total)}</b>`;
  };
  wrap.querySelectorAll('input').forEach((i) => { i.oninput = upd; });
  wrap.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => { wrap.querySelector('#ppCash').value = Number(b.dataset.v).toFixed(2); upd(); }; });
  if (kind === 'split') { const c = wrap.querySelector('[data-m="card"]'); c.value = ''; }
  upd();
  const first = wrap.querySelector('input'); if (first) { first.focus(); first.select && first.select(); } else wrap.querySelector('#ppGo').focus();
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); wrap.querySelector('#ppGo').click(); } });
  // Card: Complete sale opens the card checkout screen
  if (kind === 'card') { wrap.querySelector('#ppGo').onclick = () => { close(); posCardCheckout(body, T); }; return; }
  wrap.querySelector('#ppGo').onclick = async () => {
    const btn = wrap.querySelector('#ppGo'); btn.disabled = true; btn.textContent = 'Saving…';
    try {
      const r = await api('/api/pos/sales', { method: 'POST', body: {
        lines: POS.cart.map((l) => (l.kind === 'ticket' ? { kind: 'ticket', eventId: l.eventId, tierId: l.tierId, qty: l.qty } : l.kind === 'product' ? { kind: 'product', productId: l.productId, qty: l.qty } : { kind: 'custom', name: l.name, price: l.price, taxable: l.taxable, qty: l.qty })),
        discount: { type: POS.discount.type, value: Number(POS.discount.value) || 0 }, payments: payments(), customer: POS.customer, emailTickets: POS.emailTickets, allowNegative: true } });
      close();
      posReset();
      POS.data = await api('/api/pos').catch(() => POS.data);
      posSell(body);
      posDoneModal(r.sale, r.settings);
    } catch (err) { const e = wrap.querySelector('#ppErr'); e.textContent = err.message; e.classList.remove('hidden'); btn.disabled = false; btn.textContent = '✅ Complete sale'; }
  };
}
// ---------------- Card checkout (Card → Complete sale) ----------------
// WordPress: the sale becomes a WooCommerce order and the cashier types the customer's card on the store's secure
// payment page (the same payment company as online checkout). When it is paid the POS finishes the sale.
// Stand-alone site: a card form right in the POS (demo payments, no real charge).
const POS_CARD_KEY = () => 'tj_pos_card_' + (me ? me.id : '');
const posSaleBody = () => ({
  lines: POS.cart.map((l) => (l.kind === 'ticket' ? { kind: 'ticket', eventId: l.eventId, tierId: l.tierId, qty: l.qty } : l.kind === 'product' ? { kind: 'product', productId: l.productId, qty: l.qty } : { kind: 'custom', name: l.name, price: l.price, taxable: l.taxable, qty: l.qty })),
  discount: { type: POS.discount.type, value: Number(POS.discount.value) || 0 }, customer: POS.customer, emailTickets: POS.emailTickets, allowNegative: true,
});
const posCardBrand = (n) => (/^4/.test(n) ? 'Visa' : /^(5[1-5]|2[2-7])/.test(n) ? 'Mastercard' : /^3[47]/.test(n) ? 'Amex' : /^(6011|65|64[4-9])/.test(n) ? 'Discover' : /^35/.test(n) ? 'JCB' : '');
async function posFinished(body, r) {
  posReset();
  POS.data = await api('/api/pos').catch(() => POS.data);
  if (body && document.body.contains(body)) posSell(body);
  posDoneModal(r.sale, r.settings);
}
function posCardCheckout(body, T) {
  const prov = payProvider();
  if (prov === 'none') return toast('Card payments are not set up yet. Add a payment method in WooCommerce → Settings → Payments.', true);
  if (prov === 'woocommerce') {
    const { wrap } = posModal('💳 Card checkout', `<div class="pos-due">Amount to charge <b>${money(T.total)}</b></div>
      <p class="muted" id="pcMsg">Opening the secure card checkout…</p><div class="error hidden" id="pcErr"></div>
      <div class="actions" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn btn-ghost" data-x>Back</button></div>`);
    (async () => {
      try {
        const r = await api('/api/pos/card', { method: 'POST', body: posSaleBody() });
        try { localStorage.setItem(POS_CARD_KEY(), JSON.stringify({ id: r.id, at: Date.now(), total: r.total, cart: POS.cart, discount: POS.discount, customer: POS.customer, emailTickets: POS.emailTickets })); } catch {}
        location.href = r.payUrl;
      } catch (err) { wrap.querySelector('#pcMsg').remove(); const e = wrap.querySelector('#pcErr'); e.textContent = err.message; e.classList.remove('hidden'); }
    })();
    return;
  }
  const { wrap, close } = posModal('💳 Card checkout', `<div class="pos-ck">
      <div class="pos-due">Amount to charge <b>${money(T.total)}</b></div>
      ${prov === 'demo' ? '<div class="notice small">Demo mode — no real charge. Use a test card, e.g. 4242 4242 4242 4242.</div>' : ''}
      <div class="field"><label for="pcName">Name on card</label><input id="pcName" maxlength="80" autocomplete="off" value="${esc(POS.customer.name || '')}" /></div>
      <div class="field"><label for="pcNum">Card number <span class="pos-ck-brand" id="pcBrand"></span></label><input id="pcNum" inputmode="numeric" maxlength="23" autocomplete="off" placeholder="1234 5678 9012 3456" /></div>
      <div class="row"><div class="field"><label for="pcExp">Expiry</label><input id="pcExp" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="MM/YY" /></div>
      <div class="field"><label for="pcCvc">CVC</label><input id="pcCvc" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="123" /></div></div>
      <p class="small muted pos-ck-safe">🔒 Credit or debit card. Only the card type and last 4 digits are kept with the sale.</p>
    </div><div class="error hidden" id="pcErr"></div>
    <div class="actions" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn btn-ghost" data-x>Back</button><button type="button" class="btn btn-primary" id="pcGo">🔒 Process payment · ${money(T.total)}</button></div>`);
  wrap.querySelector('.modal').classList.add('pos-ck-modal');
  const $ = (s) => wrap.querySelector(s);
  wrap.querySelectorAll('.pos-ck input').forEach((i) => i.addEventListener('input', () => $('#pcErr').classList.add('hidden')));
  $('#pcNum').oninput = (e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 19); e.target.value = d.replace(/(.{4})/g, '$1 ').trim(); $('#pcBrand').textContent = posCardBrand(d); };
  $('#pcExp').oninput = (e) => { let d = e.target.value.replace(/\D/g, '').slice(0, 4); if (d.length > 2) d = d.slice(0, 2) + '/' + d.slice(2); e.target.value = d; };
  $('#pcCvc').oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); };
  (POS.customer.name ? $('#pcNum') : $('#pcName')).focus();
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); $('#pcGo').click(); } });
  $('#pcGo').onclick = async () => {
    const btn = $('#pcGo'), err = $('#pcErr');
    const show = (m) => { err.textContent = m; err.classList.remove('hidden'); btn.disabled = false; btn.textContent = '🔒 Process payment · ' + money(T.total); };
    if (!$('#pcName').value.trim()) return show('Enter the name on the card');
    if ($('#pcNum').value.replace(/\D/g, '').length < 13) return show('Enter the card number');
    if (!/^\d\d\/\d\d$/.test($('#pcExp').value)) return show('Enter the expiry as MM/YY');
    if (!/^\d{3,4}$/.test($('#pcCvc').value)) return show('Enter the CVC (3 or 4 digits on the card)');
    err.classList.add('hidden'); btn.disabled = true; btn.textContent = 'Processing…';
    try {
      const r = await api('/api/pos/sales', { method: 'POST', body: { ...posSaleBody(), payments: [{ method: 'card', amount: T.total }], cardCheckout: true,
        card: { cardHolder: $('#pcName').value.trim(), cardNumber: $('#pcNum').value, expiry: $('#pcExp').value, cvc: $('#pcCvc').value } } });
      close();
      await posFinished(body, r);
    } catch (e) { show(e.message); }
  };
}
// Back from the WooCommerce card checkout (or the POS was opened while a card payment was still waiting)
async function posCardResume(body, fromPay) {
  let p = null; try { p = JSON.parse(localStorage.getItem(POS_CARD_KEY()) || 'null'); } catch {}
  const id = Number(fromPay) || (p && p.id);
  if (!id || document.querySelector('.pos-card-wait')) return;
  const forget = () => { try { localStorage.removeItem(POS_CARD_KEY()); } catch {} };
  const { wrap, close } = posModal('💳 Card payment', '<div id="pcrBox"><p class="muted">Checking the card payment…</p></div>');
  wrap.classList.add('pos-card-wait');
  const box = wrap.querySelector('#pcrBox');
  let r = null;
  for (let i = 0; i < (fromPay ? 20 : 1); i++) {
    try { r = await api('/api/pos/card/' + id); } catch (e) { box.innerHTML = `<div class="error">${esc(e.message)}</div>`; if (/not found/i.test(e.message)) forget(); return; }
    if (r.status !== 'pending') break;
    if (fromPay) await new Promise((res) => setTimeout(res, 3000));
  }
  if (!document.body.contains(wrap)) return;
  if (r.status === 'paid') { forget(); close(); await posFinished(body, r); return; }
  const restore = () => { if (p && Array.isArray(p.cart)) { POS.cart = p.cart; POS.discount = p.discount || POS.discount; POS.customer = p.customer || POS.customer; POS.emailTickets = p.emailTickets !== false; } forget(); close(); if (document.body.contains(body)) posSell(body); };
  if (r.status === 'failed') {
    forget();
    box.innerHTML = `<div class="error">The card was charged (${money(r.total)}) but the sale could not be finished: ${esc(r.error || 'unknown problem')}.</div>
      <p class="small">Refund the customer in <b>WooCommerce → Orders → #${r.id}</b>, then sell again.</p>
      <div class="actions" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn btn-primary" data-x>OK</button></div>`;
    return;
  }
  if (r.status === 'cancelled') { restore(); toast('The card payment was cancelled. The cart is back so you can try again.'); return; }
  box.innerHTML = `<div class="pos-due">Card payment <b>${money(r.total)}</b></div>
    <p class="muted">${r.declined ? '❌ <b>The card was declined.</b> Try another card, or cancel and take another payment.' : 'This card payment has not gone through yet.'}</p>
    <div class="pos-done-btns"><a class="btn btn-primary" href="${esc(r.payUrl)}">💳 Back to card checkout</a><button type="button" class="btn btn-ghost" id="pcrAgain">↻ Check again</button></div>
    <p style="margin:12px 0 0"><button type="button" class="link" id="pcrCancel">Cancel this card payment and go back to the cart</button></p>`;
  box.querySelector('#pcrAgain').onclick = () => { close(); posCardResume(body, id); };
  box.querySelector('#pcrCancel').onclick = async () => {
    try { const c = await api('/api/pos/card/' + id + '/cancel', { method: 'POST', body: {} }); if (c.status === 'paid') { forget(); close(); await posFinished(body, c); return; } } catch (e) { return toast(e.message, true); }
    restore();
  };
}
function posDoneModal(s, S) {
  const n = s.tickets.length;
  const { wrap } = posModal('✅ Sale complete', `<p class="muted" style="margin-top:-6px">${esc(s.ref)} · ${money(s.total)}</p>
    ${s.change > 0 ? `<div class="pos-changebig">Change due<b>${money(s.change)}</b></div>` : ''}
    ${n && s.customer.email ? `<p class="small">📧 The tickets were emailed to <b>${esc(s.customer.email)}</b>.</p>` : ''}
    <div class="pos-done-btns">
      <button type="button" class="btn btn-ghost" id="pdRec">🧾 Print receipt</button>
      ${n ? `<button type="button" class="btn btn-primary" id="pdTk">🎟️ Print ${n} ticket${n === 1 ? '' : 's'}</button>` : ''}
    </div>
    ${n ? `<div class="pos-fmt"><span class="small muted">Ticket paper:</span><label class="chip-check"><input type="radio" name="pdFmt" value="roll" checked /> Receipt printer (${prnCfg().width} mm)</label><label class="chip-check"><input type="radio" name="pdFmt" value="letter" /> Letter paper</label></div>` : ''}
    <div class="actions" style="justify-content:flex-end;margin-top:16px"><button type="button" class="btn btn-green" data-x>➕ New sale</button></div>`);
  wrap.querySelector('#pdRec').onclick = () => posPrintReceipt(s, S);
  const tk = wrap.querySelector('#pdTk');
  if (tk) tk.onclick = () => posPrintTickets(s, (wrap.querySelector('[name="pdFmt"]:checked') || {}).value || 'roll');
  wrap.querySelector('[data-x]').focus();
}
// ---------------- Receipt printer (POS → Settings → Receipt printer) ----------------
// Thermal receipt printers (58 / 80 mm, ESC/POS) connected straight from the browser: USB (WebUSB) or Bluetooth (Web Bluetooth).
// Chrome / Edge on a computer or Android. Only receipt printers are offered: USB by receipt-printer makers, Bluetooth by the
// printing service receipt printers use. The printer is remembered on this device (each till can have its own).
const PRN_KEY = 'tj_pos_printer';
const PRN = { dev: null, kind: '', ep: 0, ch: null };
const PRN_USB_VENDORS = [0x04b8, 0x0519, 0x1504, 0x1d90, 0x2730, 0x0dd4, 0x154f, 0x0fe6, 0x0416, 0x0483, 0x1fc9, 0x28e9, 0x6868, 0x20d1];
const PRN_BT_SERVICES = ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '49535343-fe7d-4ae5-8fa9-9fafd205e455', '0000ff00-0000-1000-8000-00805f9b34fb'];
const PRN_BT_NAMES = ['Printer', 'BlueTooth Printer', 'Bluetooth Printer', 'PT-', 'MTP', 'RPP', 'XP-', 'POS', 'TM-', 'Star', 'mC-Print', 'MPT', 'GOOJPRT', 'HM-', 'ZJ-', 'SP-', 'RT-', 'InnerPrinter', 'IposPrinter', 'Rongta', 'Xprinter', 'BIXOLON', 'SPP-R', 'P58', 'P80'];
function prnCfg() {
  const d = { kind: '', name: '', vid: 0, pid: 0, sn: '', id: '', width: 80, cut: true };
  try { return Object.assign(d, JSON.parse(localStorage.getItem(PRN_KEY) || '{}')); } catch { return d; }
}
const prnSave = (c) => { try { localStorage.setItem(PRN_KEY, JSON.stringify(c)); } catch {} };
const prnCanUsb = () => !!(navigator.usb && window.isSecureContext);
const prnCanBt = () => !!(navigator.bluetooth && window.isSecureContext);
if (navigator.usb && navigator.usb.addEventListener) navigator.usb.addEventListener('disconnect', (e) => { if (PRN.kind === 'usb' && e.device === PRN.dev) PRN.dev = null; });
// ---- connect
function prnUsbLooksOk(d) {
  const name = `${d.manufacturerName || ''} ${d.productName || ''}`;
  if (/ink|laser|deskjet|officejet|laserjet|label|zebra|dymo|scanner|scale/i.test(name)) return false;
  // Epson also makes office printers: only its TM receipt models
  if (d.vendorId === 0x04b8 && !/TM[-\s]?|receipt|POS/i.test(name)) return false;
  return true;
}
async function prnUsbOpen(d) {
  if (!prnUsbLooksOk(d)) throw new Error(`"${d.productName || 'This printer'}" is not a receipt printer. Only receipt printers (58 / 80 mm) can be used.`);
  if (!d.opened) await d.open();
  if (d.configuration === null) await d.selectConfiguration(1);
  let pick = null;
  for (const itf of d.configuration.interfaces) for (const alt of itf.alternates) {
    const out = alt.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');
    if (out && (!pick || alt.interfaceClass === 7)) pick = { itf: itf.interfaceNumber, alt: alt.alternateSetting, ep: out.endpointNumber };
  }
  if (!pick) throw new Error(`"${d.productName || 'This device'}" can't take print jobs. Only receipt printers can be used.`);
  try { await d.claimInterface(pick.itf); }
  catch { throw new Error('The printer is being used by another program or by the computer\'s own printer driver. Close other POS apps and see "Printer not showing up?" below.'); }
  if (pick.alt) await d.selectAlternateInterface(pick.itf, pick.alt);
  Object.assign(PRN, { dev: d, kind: 'usb', ep: pick.ep, ch: null });
}
async function prnBtPick() {
  return navigator.bluetooth.requestDevice({ filters: [...PRN_BT_SERVICES.map((s) => ({ services: [s] })), ...PRN_BT_NAMES.map((n) => ({ namePrefix: n }))], optionalServices: PRN_BT_SERVICES });
}
async function prnBtOpen(dev) {
  const server = dev.gatt.connected ? dev.gatt : await dev.gatt.connect();
  for (const uuid of PRN_BT_SERVICES) {
    let svc; try { svc = await server.getPrimaryService(uuid); } catch { continue; }
    const chars = await svc.getCharacteristics();
    const c = chars.find((x) => x.properties.writeWithoutResponse) || chars.find((x) => x.properties.write);
    if (c) { Object.assign(PRN, { dev, kind: 'bt', ch: c, ep: 0 }); return; }
  }
  try { dev.gatt.disconnect(); } catch {}
  throw new Error(`"${dev.name || 'This device'}" is not a receipt printer. Only Bluetooth receipt printers can be used.`);
}
async function prnConnect(kind) {
  const c = prnCfg();
  if (kind === 'usb') {
    if (!prnCanUsb()) throw new Error('This browser can\'t connect USB printers. Use Google Chrome or Microsoft Edge on a computer.');
    let d;
    try { d = await navigator.usb.requestDevice({ filters: PRN_USB_VENDORS.map((v) => ({ vendorId: v })) }); }
    catch (e) { if (e && e.name === 'NotFoundError') return null; throw e; }
    await prnUsbOpen(d);
    prnSave({ ...c, kind: 'usb', name: [d.manufacturerName, d.productName].filter(Boolean).join(' ') || 'USB receipt printer', vid: d.vendorId, pid: d.productId, sn: d.serialNumber || '', id: '' });
  } else {
    if (!prnCanBt()) throw new Error('This browser can\'t connect Bluetooth printers. Use Google Chrome or Microsoft Edge on a computer or Android tablet.');
    let dev;
    try { dev = await prnBtPick(); }
    catch (e) { if (e && e.name === 'NotFoundError') return null; throw e; }
    await prnBtOpen(dev);
    prnSave({ ...c, kind: 'bt', name: dev.name || 'Bluetooth receipt printer', id: dev.id || '', vid: 0, pid: 0, sn: '' });
  }
  return prnCfg();
}
async function prnForget() {
  try { if (PRN.kind === 'usb' && PRN.dev) { if (PRN.dev.forget) await PRN.dev.forget(); else await PRN.dev.close(); } } catch {}
  try { if (PRN.kind === 'bt' && PRN.dev) { PRN.dev.gatt.disconnect(); if (PRN.dev.forget) await PRN.dev.forget(); } } catch {}
  Object.assign(PRN, { dev: null, kind: '', ep: 0, ch: null });
  const c = prnCfg(); prnSave({ width: c.width, cut: c.cut });
}
// the saved printer, connected again (USB: when plugged in; Bluetooth: may ask once to pick it again)
async function prnReady() {
  const c = prnCfg();
  if (!c.kind) throw new Error('No receipt printer is set up');
  if (c.kind === 'epos' || c.kind === 'system') return;
  if (PRN.dev && PRN.kind === c.kind && (c.kind === 'usb' ? PRN.dev.opened : PRN.dev.gatt && PRN.dev.gatt.connected && PRN.ch)) return;
  if (c.kind === 'usb') {
    if (!prnCanUsb()) throw new Error('This browser can\'t reach the USB printer');
    const d = (await navigator.usb.getDevices()).find((x) => x.vendorId === c.vid && x.productId === c.pid && (!c.sn || x.serialNumber === c.sn));
    if (!d) throw new Error(`${c.name} is not plugged in or switched on`);
    await prnUsbOpen(d);
    return;
  }
  if (!prnCanBt()) throw new Error('This browser can\'t reach the Bluetooth printer');
  let dev = PRN.kind === 'bt' ? PRN.dev : null;
  if (!dev && navigator.bluetooth.getDevices) dev = (await navigator.bluetooth.getDevices()).find((x) => (c.id && x.id === c.id) || x.name === c.name) || null;
  if (!dev) dev = await prnBtPick();
  await prnBtOpen(dev);
}
async function prnWrite(bytes) {
  if (prnCfg().kind === 'epos') return prnEposSend(bytes);
  if (PRN.kind === 'usb') {
    for (let i = 0; i < bytes.length; i += 16384) { const r = await PRN.dev.transferOut(PRN.ep, bytes.slice(i, i + 16384)); if (r && r.status && r.status !== 'ok') throw new Error('The printer did not accept the print job'); }
    return;
  }
  const ch = PRN.ch, nr = ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse;
  let size = 100;
  for (let i = 0; i < bytes.length;) {
    const part = bytes.slice(i, i + size);
    try { if (nr) { await ch.writeValueWithoutResponse(part); await new Promise((r) => setTimeout(r, 12)); } else await (ch.writeValueWithResponse ? ch.writeValueWithResponse(part) : ch.writeValue(part)); i += part.length; }
    catch (e) { if (size > 20) { size = 20; continue; } throw e; }
  }
}
/** Sends ESC/POS bytes to the saved printer. false = not printed (the caller then opens the normal print window). */
async function prnPrint(bytes) {
  const c = prnCfg();
  if (!c.kind || c.kind === 'system') return false; // Wi-Fi / AirPrint printers: the print window (already sized to the paper)
  try { await prnReady(); await prnWrite(bytes); toast('🖨️ Printing on ' + c.name); return true; }
  catch (e) { if (e && e.name === 'NotFoundError') return false; toast(`🖨️ ${e.message || 'Printer problem'}. Opening the print window instead.`, true); return false; }
}
// ---- ESC/POS
const prnAscii = (s) => String(s == null ? '' : s).replace(/[×✕]/g, 'x').replace(/[−–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...').replace(/[•·]/g, '-')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e\n]/g, '');
function prnDoc(width) {
  const cols = Number(width) === 58 ? 32 : 48, b = [];
  let big = false;
  const push = (...a) => a.forEach((x) => (Array.isArray(x) ? x.forEach((y) => b.push(y)) : b.push(x)));
  const enc = (s) => [...prnAscii(s)].map((ch) => ch.charCodeAt(0)); // keeps spaces (columns line up)
  const wrap = (s, w) => {
    const out = [];
    for (const para of prnAscii(s).split('\n')) {
      let line = '';
      for (const word of para.split(' ').filter(Boolean)) {
        line = !line ? word : (line + ' ' + word).length <= w ? line + ' ' + word : (out.push(line), word);
        while (line.length > w) { out.push(line.slice(0, w)); line = line.slice(w); }
      }
      out.push(line.trim());
    }
    return out;
  };
  const d = {
    cols,
    init() { push(0x1b, 0x40, 0x1b, 0x74, 0x00); return d; },
    align(a) { push(0x1b, 0x61, a === 'center' ? 1 : a === 'right' ? 2 : 0); return d; },
    bold(on) { push(0x1b, 0x45, on ? 1 : 0); return d; },
    size(n) { big = n === 2; push(0x1d, 0x21, big ? 0x11 : 0x00); return d; },
    line(s = '') { for (const l of wrap(s, big ? Math.floor(cols / 2) : cols)) push(enc(l), 0x0a); return d; },
    ind(s = '') { for (const l of wrap(s, cols - 2)) push(enc('  ' + l), 0x0a); return d; },
    lr(l, r) {
      r = prnAscii(r);
      const lines = wrap(l, cols);
      const last = lines.pop();
      lines.forEach((t) => push(enc(t), 0x0a));
      if (last.length + r.length + 1 <= cols) push(enc(last + ' '.repeat(cols - last.length - r.length) + r), 0x0a);
      else push(enc(last), 0x0a, enc(' '.repeat(Math.max(0, cols - r.length)) + r), 0x0a);
      return d;
    },
    hr(ch = '-') { push(enc(ch.repeat(cols)), 0x0a); return d; },
    qr(data, mod) {
      const t = enc(data), n = t.length + 3;
      push(0x1d, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0, 0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x43, mod, 0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31,
        0x1d, 0x28, 0x6b, n & 255, n >> 8, 0x31, 0x50, 0x30, t, 0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30, 0x0a);
      return d;
    },
    feed(n) { push(0x1b, 0x64, n); return d; },
    cut() { push(0x1d, 0x56, 0x42, 0x00); return d; },
    end(cut) { d.feed(4); if (cut) d.cut(); else d.hr('.'); return d; },
    bytes() { return new Uint8Array(b); },
  };
  return d;
}
function posReceiptEsc(s, S) {
  const c = prnCfg();
  const d = prnDoc(c.width).init().align('center').bold(true).size(2).line(S.businessName).size(1).bold(false);
  if (S.receiptHeader) d.line(S.receiptHeader);
  d.line(new Date(s.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })).line(`Receipt ${s.ref} - Cashier: ${s.cashierName}`);
  if (s.status === 'refunded') d.bold(true).size(2).line('*** REFUNDED ***').size(1).bold(false);
  d.align('left').hr();
  for (const l of s.lines) {
    d.lr(`${l.qty} x ${l.kind === 'ticket' ? 'Ticket: ' : ''}${l.name}`, money(l.total));
    if (l.eventTitle) d.ind(l.eventTitle);
    if (l.qty > 1) d.ind('@ ' + money(l.price));
  }
  d.hr().lr('Subtotal', money(s.subtotal));
  if (s.discount.amount) d.lr(`Discount${s.discount.type === 'percent' ? ' ' + s.discount.value + '%' : ''}`, '-' + money(s.discount.amount));
  if (s.tax.amount) d.lr(`${s.tax.name} ${s.tax.rate}%`, money(s.tax.amount));
  d.bold(true).lr('TOTAL', money(s.total)).bold(false).hr();
  for (const p of s.payments) d.lr(p.method === 'cash' ? 'Cash' : p.method === 'card' ? S.cardLabel + (s.card && s.card.last4 ? ` (${s.card.brand} **** ${s.card.last4})` : s.card && s.card.brand ? ` (${s.card.brand})` : '') : S.otherLabel, money(p.method === 'cash' ? s.cashTendered : p.amount));
  if (s.change) d.bold(true).lr('Change', money(s.change)).bold(false);
  d.align('center');
  if (s.tickets.length) d.hr().line(`${s.tickets.length} ticket${s.tickets.length === 1 ? '' : 's'} - each QR code works once at the door`);
  if (s.customer && s.customer.name) d.line('Customer: ' + s.customer.name);
  if (S.receiptFooter) d.hr().line(S.receiptFooter);
  return d.end(c.cut).bytes();
}
function posTicketsEsc(s) {
  const c = prnCfg();
  const when = (v) => (v ? new Date(v).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const d = prnDoc(c.width).init();
  s.tickets.forEach((t, i) => {
    d.align('center').bold(true).line('TICKETJUNKIES - ADMIT ONE').size(2).line(t.eventTitle).size(1).bold(false).line(when(t.startsAt));
    if (t.venue) d.line(t.venue);
    d.bold(true).line(`${t.tierName} - ${t.price > 0 ? money(t.price) : 'Free'}`).bold(false).feed(1).qr(t.code, Number(c.width) === 58 ? 6 : 8).bold(true).line(t.code).bold(false)
      .line(`${s.ref} - ticket ${i + 1} of ${s.tickets.length}${s.customer && s.customer.name ? ' - ' + s.customer.name : ''}`).line('Scans once at the door. Copies are refused.');
    d.end(c.cut);
  });
  return d.bytes();
}
function prnTestEsc() {
  const c = prnCfg(), S = (POS.data && POS.data.settings) || {};
  const d = prnDoc(c.width).init().align('center').bold(true).size(2).line('TicketJunkies POS').size(1).line('Printer test').bold(false)
    .line(S.businessName || '').line(new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })).align('left').hr()
    .lr('Printer', c.name).lr('Paper', c.width + ' mm').lr('Connection', PRN_LINK[c.kind] || c.kind).hr()
    .lr('1 x Sample item', money(5)).bold(true).lr('TOTAL', money(5)).bold(false).hr().align('center').line('Ticket QR codes print like this:').qr('TJ-00000000', Number(c.width) === 58 ? 6 : 8)
    .line('If you can read this, the printer is ready.');
  return d.end(c.cut).bytes();
}
// ---- POS → Settings card
const PRN_LINK = { usb: 'USB', bt: 'Bluetooth', epos: 'Wi-Fi', system: 'Wi-Fi (print window)' };
// ---- Wi-Fi printing
// Epson TM receipt printers (Wi-Fi or network cable) have a built-in print service (ePOS-Print): the POS sends the
// receipt to it straight from the browser. Any other Wi-Fi / AirPrint receipt printer: added to the computer or tablet,
// then picked once in the print window (receipts are already sized to the paper).
// an IP address (or printer-name.local), optionally with a port, e.g. 192.168.1.50 or 192.168.1.50:8008
const prnIpOk = (ip) => { const m = String(ip).match(/^(.+?)(?::(\d{2,5}))?$/); if (!m || (m[2] && +m[2] > 65535)) return false; const h = m[1]; return /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/.test(h) || /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.local$/i.test(h); };
const prnEposUrl = (c) => `${c.https ? 'https' : 'http'}://${c.ip}/cgi-bin/epos/service.cgi?devid=${encodeURIComponent(c.devid || 'local_printer')}&timeout=20000`;
const EPOS_ERR = {
  EPTR_COVER_OPEN: 'The printer cover is open', EPTR_REC_EMPTY: 'The printer is out of paper', EPTR_AUTOCUTTER: 'The paper cutter is jammed',
  EPTR_MECHANICAL: 'The printer has a mechanical error', EPTR_UNRECOVERABLE: 'The printer needs to be switched off and on again',
  DeviceNotFound: 'The printer\'s Device ID is wrong (it is usually "local_printer")', EX_TIMEOUT: 'The printer did not answer in time', SchemaError: 'The printer did not understand the print job',
  PrintSystemError: 'The printer is busy or switched off', EX_BADPORT: 'The printer is not connected to its network port',
};
async function prnEposSend(bytes) {
  const c = prnCfg();
  if (location.protocol === 'https:' && !c.https) throw new Error('This website is secure (https), so the printer must use a secure connection too. Tick "Secure connection (https)" in the Wi-Fi printer settings');
  let hex = ''; for (const x of bytes) hex += (x < 16 ? '0' : '') + x.toString(16);
  const xml = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>'
    + '<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print"><command>' + hex + '</command></epos-print></s:Body></s:Envelope>';
  let res;
  try {
    res = await fetch(prnEposUrl(c), { method: 'POST', mode: 'cors', headers: { 'Content-Type': 'text/xml; charset=utf-8', 'If-Modified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT', SOAPAction: '""' }, body: xml });
  } catch {
    throw new Error(`Can't reach the printer at ${c.ip}. Check that it is switched on and on the same Wi-Fi as this device${c.https ? `, and that you opened https://${c.ip} once and accepted its security certificate` : ''}. If Chrome asks to allow access to devices on your network, click Allow`);
  }
  const t = await res.text().catch(() => '');
  if (/success\s*=\s*"true"/.test(t)) return;
  const code = (t.match(/code\s*=\s*"([^"]*)"/) || [])[1] || '';
  throw new Error(EPOS_ERR[code] || (code ? 'The printer said: ' + code : `The printer answered with an error (${res.status})`));
}
function prnWifiForm(c) {
  const epos = c.kind !== 'system';
  return `<div class="prn-wifi" id="prnWifi">
    <div class="prn-wifi-kinds">
      <label class="prn-kind${epos ? ' on' : ''}"><input type="radio" name="prnWk" value="epos" ${epos ? 'checked' : ''} /><b>Epson TM receipt printer</b><span>Wi-Fi or network cable · prints straight away</span></label>
      <label class="prn-kind${epos ? '' : ' on'}"><input type="radio" name="prnWk" value="system" ${epos ? '' : 'checked'} /><b>Other Wi-Fi / AirPrint receipt printer</b><span>Star, Xprinter, Rongta… through this device's printers</span></label>
    </div>
    <div class="prn-wk-epos" ${epos ? '' : 'hidden'}>
      <div class="row">
        <div class="field"><label for="prnIp">Printer IP address</label><input id="prnIp" inputmode="decimal" autocomplete="off" placeholder="e.g. 192.168.1.50" value="${esc(c.kind === 'epos' ? c.ip : '')}" />
          <div class="muted small">Hold the printer's feed button while switching it on (or press it once on newer models) to print its network sheet with the IP address.</div></div>
        <div class="field"><label for="prnDev">Device ID</label><input id="prnDev" autocomplete="off" value="${esc(c.kind === 'epos' && c.devid ? c.devid : 'local_printer')}" />
          <div class="muted small">Leave as <code>local_printer</code> unless you changed it.</div></div>
      </div>
      <label class="check prn-https"><input type="checkbox" id="prnHttps" ${c.kind === 'epos' ? (c.https ? 'checked' : '') : location.protocol === 'https:' ? 'checked' : ''} ${location.protocol === 'https:' ? 'disabled' : ''} /> Secure connection (https)${location.protocol === 'https:' ? ' <span class="muted small">— needed because this website is secure</span>' : ''}</label>
      <p class="small prn-trust" id="prnTrust"></p>
    </div>
    <div class="prn-wk-system" ${epos ? 'hidden' : ''}>
      <ol class="small prn-steps">
        <li>Connect the receipt printer to your Wi-Fi (see its manual) and add it to this computer or tablet: <b>Windows</b> Settings → Printers, <b>Mac</b> System Settings → Printers, <b>iPad / iPhone</b> AirPrint finds it by itself.</li>
        <li>Press <b>Print test receipt</b> below. In the print window, pick the receipt printer, set paper to ${c.width || 80} mm and margins to <b>None</b>, and untick <b>Headers and footers</b>. The browser remembers it next time.</li>
      </ol>
    </div>
    <div class="prn-btns"><button type="button" class="btn btn-primary" id="prnWSave">Save Wi-Fi printer</button><button type="button" class="btn btn-ghost" id="prnWCancel">Cancel</button></div>
  </div>`;
}
function prnWifiWire(card, redraw, err) {
  const w = card.querySelector('#prnWifi'); if (!w) return;
  const trust = () => { const t = w.querySelector('#prnTrust'), ip = w.querySelector('#prnIp').value.trim(), https = w.querySelector('#prnHttps').checked; t.innerHTML = https && prnIpOk(ip) ? `First time only: <a href="https://${esc(ip)}/" target="_blank" rel="noopener">open https://${esc(ip)}</a>, choose <b>Advanced → Proceed</b> to trust the printer's security certificate, then come back.` : ''; };
  w.querySelectorAll('[name="prnWk"]').forEach((r) => { r.onchange = () => { const e = r.value === 'epos'; w.querySelector('.prn-wk-epos').hidden = !e; w.querySelector('.prn-wk-system').hidden = e; w.querySelectorAll('.prn-kind').forEach((k) => k.classList.toggle('on', k.contains(r))); }; });
  w.querySelector('#prnIp').oninput = trust; w.querySelector('#prnHttps').onchange = trust; trust();
  w.querySelector('#prnWCancel').onclick = redraw;
  w.querySelector('#prnWSave').onclick = async () => {
    const kind = w.querySelector('[name="prnWk"]:checked').value, c = prnCfg();
    const base = { width: c.width, cut: c.cut };
    if (kind === 'system') { await prnForget(); prnSave({ ...base, kind: 'system', name: 'Wi-Fi / AirPrint receipt printer' }); toast('🖨️ Wi-Fi printer saved'); return redraw(); }
    const ip = w.querySelector('#prnIp').value.trim().toLowerCase(), devid = w.querySelector('#prnDev').value.trim() || 'local_printer';
    if (!prnIpOk(ip)) return err('Enter the printer\'s IP address, e.g. 192.168.1.50');
    if (!/^[A-Za-z0-9_-]{1,30}$/.test(devid)) return err('The Device ID can only use letters, numbers, - and _');
    await prnForget();
    prnSave({ ...base, kind: 'epos', name: 'Epson TM · Wi-Fi ' + ip, ip, devid, https: w.querySelector('#prnHttps').checked });
    toast('🖨️ Wi-Fi printer saved. Press Print test receipt to check it.');
    redraw();
  };
}
function prnCardHtml() {
  const c = prnCfg(), usb = prnCanUsb(), bt = prnCanBt();
  return `<div class="form-card prn-card" id="prnCard"><h3>🖨️ Receipt printer</h3>
    <p class="muted small">Connect a thermal <b>receipt printer</b> (58 mm or 80 mm) by USB cable, Bluetooth or Wi-Fi. Only receipt printers are listed. Receipts and tickets then print on it straight away. The printer is remembered on this computer or tablet, so each till can have its own.</p>
    ${!usb && !bt ? `<div class="notice small">This browser can't connect USB or Bluetooth printers. ${/iPad|iPhone|iPod/.test(navigator.userAgent) ? 'On iPhone and iPad, use <b>Set up Wi-Fi printer</b> (Epson TM or any AirPrint receipt printer).' : 'Use <b>Google Chrome</b> or <b>Microsoft Edge</b> for those, or set up a Wi-Fi printer.'}</div>` : ''}
    <div class="prn-status ${c.kind ? 'on' : ''}">${c.kind ? `✅ <b>${esc(c.name)}</b> <span class="muted small">· ${PRN_LINK[c.kind] || ''}</span>` : '<span class="muted">No receipt printer connected. Receipts open in the normal print window.</span>'}</div>
    <div class="prn-btns">
      <button type="button" class="btn ${c.kind ? 'btn-ghost' : 'btn-primary'}" id="prnUsb" ${usb ? '' : 'disabled'}>🔌 ${c.kind === 'usb' ? 'Change' : 'Connect'} USB printer</button>
      <button type="button" class="btn ${c.kind ? 'btn-ghost' : 'btn-primary'}" id="prnBt" ${bt ? '' : 'disabled'}>🔵 ${c.kind === 'bt' ? 'Change' : 'Connect'} Bluetooth printer</button>
      <button type="button" class="btn ${c.kind ? 'btn-ghost' : 'btn-primary'}" id="prnWifiBtn">📶 ${c.kind === 'epos' || c.kind === 'system' ? 'Change' : 'Set up'} Wi-Fi printer</button>
      ${c.kind ? '<button type="button" class="btn btn-green" id="prnTest">🧾 Print test receipt</button><button type="button" class="btn btn-ghost" id="prnForget">Forget printer</button>' : ''}
    </div>
    <div class="error hidden" id="prnErr"></div>
    <div class="row prn-opts">
      <div class="field"><label>Paper width</label><div class="prn-width">${[80, 58].map((w) => `<label class="chip-check"><input type="radio" name="prnWidth" value="${w}" ${Number(c.width) === w ? 'checked' : ''} /> ${w} mm</label>`).join('')}</div></div>
      <div class="field"><label>&nbsp;</label><label class="check" style="display:flex"><input type="checkbox" id="prnCut" ${c.cut ? 'checked' : ''} /> Cut the paper after each receipt and ticket</label></div>
    </div>
    <details class="prn-help"><summary>Printer not showing up?</summary><ul class="small">
      <li>Switch the printer on. For USB, plug the cable straight into this computer. For Bluetooth, keep the printer close by.</li>
      <li>Only receipt printers are listed. Regular office, ink and label printers can't be picked.</li>
      <li><b>Windows + USB:</b> if Windows already installed its own driver for the printer, it can block the browser. Close other POS apps, or replace the driver with "WinUSB" using the free Zadig tool. You can also keep using the normal print window.</li>
      <li><b>Bluetooth:</b> the printer must support Bluetooth Low Energy (most newer receipt printers do). Older "classic Bluetooth only" printers: pair them in your computer's settings and use the normal print window.</li>
      <li><b>Wi-Fi, Epson TM:</b> the printer and this device must be on the same Wi-Fi. Print the printer's network sheet for its IP address. On a secure (https) website, open <code>https://</code> + the printer's IP once and accept its certificate.</li>
      <li><b>Wi-Fi, other makes:</b> add the printer to the computer or tablet first (AirPrint on iPhone and iPad), then pick it in the print window.</li>
      <li>iPhone and iPad can't use USB or Bluetooth printers from a website. Use a Wi-Fi printer instead.</li>
    </ul></details></div>`;
}
function prnWire(body) {
  const card = body.querySelector('#prnCard'); if (!card) return;
  const redraw = () => { card.outerHTML = prnCardHtml(); prnWire(body); };
  const err = (m) => { const e = card.querySelector('#prnErr'); e.textContent = m; e.classList.remove('hidden'); };
  const go = (kind) => async () => { try { const c = await prnConnect(kind); if (c) { toast('🖨️ ' + c.name + ' connected'); redraw(); } } catch (e) { err(e.message || 'The printer could not be connected'); } };
  card.querySelector('#prnUsb').onclick = go('usb');
  card.querySelector('#prnBt').onclick = go('bt');
  card.querySelector('#prnWifiBtn').onclick = () => { card.querySelector('#prnErr').classList.add('hidden'); const b = card.querySelector('.prn-btns'); if (card.querySelector('#prnWifi')) return; b.insertAdjacentHTML('afterend', prnWifiForm(prnCfg())); b.hidden = true; prnWifiWire(card, redraw, err); card.querySelector('#prnWifi').scrollIntoView({ block: 'nearest' }); };
  const t = card.querySelector('#prnTest'); if (t) t.onclick = async () => {
    if (prnCfg().kind === 'system') { const S = (POS.data && POS.data.settings) || {}; posPrintWindow('Printer test', prnPaperCss(POS_RECEIPT_CSS), `<div class="rc"><div class="c b big">TicketJunkies POS</div><div class="c">Printer test</div><div class="c sm">${esc(S.businessName || '')}</div><hr><table><tr><td>1 × Sample item</td><td class="r">${money(5)}</td></tr><tr class="b big"><td>TOTAL</td><td class="r">${money(5)}</td></tr></table><hr><div class="c sm">If this fits the paper, the printer is ready.</div></div>`); return; }
    t.disabled = true; try { await prnReady(); await prnWrite(prnTestEsc()); toast('🖨️ Test receipt sent'); } catch (e) { err(e.message || 'Printing failed'); } t.disabled = false;
  };
  const f = card.querySelector('#prnForget'); if (f) f.onclick = async () => { await prnForget(); toast('Printer forgotten'); redraw(); };
  card.querySelectorAll('[name="prnWidth"]').forEach((r) => { r.onchange = () => prnSave({ ...prnCfg(), width: Number(r.value) }); });
  card.querySelector('#prnCut').onchange = (e) => prnSave({ ...prnCfg(), cut: e.target.checked });
}
const prnPaperCss = (css) => (Number(prnCfg().width) === 58 ? css.replace(/80mm/g, '58mm').replace(/72mm/g, '50mm') : css);
// ---------------- printing ----------------
function posPrintWindow(title, css, html) {
  const w = window.open('', '_blank');
  if (!w) { toast('Your browser blocked the print window. Allow pop-ups for this site and try again.', true); return; }
  w.document.open();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>* { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; } body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #111; background: #fff; } ${css}</style></head><body>${html}</body></html>`);
  w.document.close();
  const go = () => { try { w.focus(); w.print(); } catch {} };
  const imgs = [...w.document.images]; let left = imgs.length;
  if (!left) return setTimeout(go, 200);
  const done = () => { if (--left === 0) setTimeout(go, 150); };
  imgs.forEach((i) => { if (i.complete) done(); else { i.onload = done; i.onerror = done; } });
}
function posReceiptHtml(s, S) {
  const when = new Date(s.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const row = (a, b, cls = '') => `<tr class="${cls}"><td>${a}</td><td class="r">${b}</td></tr>`;
  return `<div class="rc">
    <div class="c b big">${esc(S.businessName)}</div>${S.receiptHeader ? `<div class="c pre">${esc(S.receiptHeader)}</div>` : ''}
    <div class="c sm">${esc(when)}<br>Receipt ${esc(s.ref)} · Cashier: ${esc(s.cashierName)}</div>
    ${s.status === 'refunded' ? '<div class="c b big">*** REFUNDED ***</div>' : ''}
    <hr><table>${s.lines.map((l) => row(`${l.qty} × ${l.kind === 'ticket' ? 'Ticket: ' : ''}${esc(l.name)}${l.eventTitle ? `<br><span class="sm">${esc(l.eventTitle)}</span>` : ''}${l.qty > 1 ? `<br><span class="sm">@ ${money(l.price)}</span>` : ''}`, money(l.total))).join('')}</table><hr>
    <table>${row('Subtotal', money(s.subtotal))}${s.discount.amount ? row(`Discount${s.discount.type === 'percent' ? ' ' + s.discount.value + '%' : ''}`, '−' + money(s.discount.amount)) : ''}${s.tax.amount ? row(`${esc(s.tax.name)} ${s.tax.rate}%`, money(s.tax.amount)) : ''}${row('TOTAL', money(s.total), 'b big')}</table><hr>
    <table>${s.payments.map((p) => row(p.method === 'cash' ? 'Cash' : p.method === 'card' ? esc(S.cardLabel) + (s.card && s.card.last4 ? ` (${esc(s.card.brand)} •••• ${esc(s.card.last4)})` : s.card && s.card.brand ? ` (${esc(s.card.brand)})` : '') : esc(S.otherLabel), money(p.method === 'cash' ? s.cashTendered : p.amount))).join('')}${s.change ? row('Change', money(s.change), 'b') : ''}</table>
    ${s.tickets.length ? `<hr><div class="c sm">${s.tickets.length} ticket${s.tickets.length === 1 ? '' : 's'} — each QR code works once at the door</div>` : ''}
    ${s.customer && s.customer.name ? `<div class="c sm">Customer: ${esc(s.customer.name)}</div>` : ''}
    ${S.receiptFooter ? `<hr><div class="c pre sm">${esc(S.receiptFooter)}</div>` : ''}</div>`;
}
const POS_RECEIPT_CSS = `@page { size: 80mm auto; margin: 3mm; } .rc { width: 72mm; margin: 0 auto; font-size: 12px; line-height: 1.35; } .c { text-align: center; } .b { font-weight: 700; } .big { font-size: 15px; } .sm { font-size: 10.5px; color: #333; } .pre { white-space: pre-line; }
  table { width: 100%; border-collapse: collapse; } td { vertical-align: top; padding: 1px 0; } td.r { text-align: right; white-space: nowrap; padding-left: 6px; } hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }`;
// a connected receipt printer prints straight away; otherwise (or if it fails) the normal print window opens
async function posPrintReceipt(s, S) { if (prnCfg().kind && await prnPrint(posReceiptEsc(s, S))) return; posPrintWindow('Receipt ' + s.ref, prnPaperCss(POS_RECEIPT_CSS), posReceiptHtml(s, S)); }
async function posPrintTickets(s, fmt) {
  if (fmt !== 'letter' && prnCfg().kind && await prnPrint(posTicketsEsc(s))) return;
  const abs = (u) => { try { return new URL(u, location.href).href; } catch { return u; } };
  const when = (v) => (v ? new Date(v).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const tk = s.tickets.map((t, i) => `<div class="tk"><div class="tk-brand">TICKETJUNKIES · ADMIT ONE</div><div class="tk-ev">${esc(t.eventTitle)}</div><div class="tk-when">${esc(when(t.startsAt))}</div>${t.venue ? `<div class="tk-where">${esc(t.venue)}</div>` : ''}
    <div class="tk-tier">${esc(t.tierName)} · ${t.price > 0 ? money(t.price) : 'Free'}</div><img class="tk-qr" src="${esc(abs(badgeQrSrc(t.code)))}" alt="" /><div class="tk-code">${esc(t.code)}</div>
    <div class="tk-foot">${esc(s.ref)} · ticket ${i + 1} of ${s.tickets.length}${s.customer && s.customer.name ? ' · ' + esc(s.customer.name) : ''}<br>Scans once at the door. Copies are refused.</div></div>`).join('');
  const css = fmt === 'letter'
    ? `@page { size: letter; margin: 10mm; } .sheet { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6mm; } .tk { border: 0.3mm dashed #9aa3b2; padding: 6mm; break-inside: avoid; page-break-inside: avoid; text-align: center; }`
    : prnPaperCss`@page { size: 80mm auto; margin: 3mm; } .sheet { width: 72mm; margin: 0 auto; } .tk { padding: 2mm 0 4mm; text-align: center; border-bottom: 0.3mm dashed #000; break-after: page; page-break-after: always; } .tk:last-child { break-after: auto; page-break-after: auto; }`;
  posPrintWindow(`Tickets ${s.ref}`, css + ` .tk-brand { font-size: 10px; font-weight: 700; letter-spacing: 1px; color: #eb742a; } .tk-ev { font-size: 17px; font-weight: 800; margin: 2mm 0 1mm; line-height: 1.2; } .tk-when, .tk-where { font-size: 11.5px; } .tk-tier { margin: 2mm 0; font-size: 13px; font-weight: 700; }
    .tk-qr { width: 42mm; height: 42mm; image-rendering: pixelated; } .tk-code { font-family: 'Courier New', monospace; font-weight: 700; font-size: 13px; letter-spacing: 1px; } .tk-foot { margin-top: 2mm; font-size: 9.5px; color: #444; }`, `<div class="sheet">${tk}</div>`);
}
// ---------------- Sales history, end of day ----------------
function posRange() {
  const d0 = (dt) => { const x = new Date(dt); x.setHours(0, 0, 0, 0); return x; };
  const today = d0(Date.now());
  if (POS.range === 'yesterday') return [new Date(today - 864e5), today];
  if (POS.range === 'week') return [new Date(today - 6 * 864e5), new Date(+today + 864e5)];
  if (POS.range === 'month') return [new Date(today.getFullYear(), today.getMonth(), 1), new Date(+today + 864e5)];
  if (POS.range === 'custom' && POS.from) { const a = d0(POS.from + 'T00:00'); const b = POS.to ? new Date(+d0(POS.to + 'T00:00') + 864e5) : new Date(+a + 864e5); return [a, b]; }
  return [today, new Date(+today + 864e5)];
}
async function posSales(body) {
  const [a, b] = posRange();
  body.innerHTML = loadingHtml();
  const r = await api(`/api/pos/sales?since=${+a}&until=${+b}`);
  const S = r.settings; const m = r.summary;
  const label = { today: 'Today', yesterday: 'Yesterday', week: 'Last 7 days', month: 'This month', custom: 'Custom dates' };
  const stat = (t, v, s = '') => `<div class="stat"><div class="muted small">${t}</div><div class="num">${v}</div>${s ? `<div class="muted small">${s}</div>` : ''}</div>`;
  body.innerHTML = `<div class="pos-range">${Object.entries(label).map(([k, l]) => `<button type="button" class="chip ${POS.range === k ? 'active' : ''}" data-r="${k}">${l}</button>`).join('')}
      <span class="pos-dates" ${POS.range === 'custom' ? '' : 'hidden'}><input type="date" id="psFrom" value="${esc(POS.from)}" aria-label="From" /> – <input type="date" id="psTo" value="${esc(POS.to)}" aria-label="To" /><button type="button" class="btn btn-ghost btn-sm" id="psGo">Show</button></span>
      <span class="pos-range-r"><button type="button" class="btn btn-ghost btn-sm" id="psCsv">⬇ CSV</button><button type="button" class="btn btn-primary btn-sm" id="psZ">🖨️ End-of-day report</button></span></div>
    <div class="stats pos-stats">${stat('Total sales', money(m.gross), `${m.sales} sale${m.sales === 1 ? '' : 's'}`)}${stat('💵 Cash', money(m.byMethod.cash || 0))}${stat('💳 ' + esc(S.cardLabel), money(m.byMethod.card || 0))}${stat('🔀 ' + esc(S.otherLabel), money(m.byMethod.other || 0))}
      ${stat('🎟️ Tickets sold', m.tickets)}${stat('📦 Products sold', m.products)}${stat(esc(S.taxName) + ' collected', money(m.tax))}${stat('Discounts / refunds', money(m.discounts), `${money(m.refunds)} refunded (${m.refunded})`)}</div>
    ${m.top.length ? `<div class="seo-card pos-top"><h3 class="pf-h" style="margin-top:0">🏆 Best sellers</h3><ol>${m.top.map((t) => `<li><span>${esc(t.name)}</span><span class="muted">× ${t.qty}</span><b>${money(t.total)}</b></li>`).join('')}</ol></div>` : ''}
    <div class="table-wrap"><table><thead><tr><th>Time</th><th>Receipt</th><th>Items</th>${r.isAdmin ? '<th>Cashier</th>' : ''}<th>Paid with</th><th style="text-align:right">Total</th><th></th></tr></thead><tbody>
      ${r.sales.length ? r.sales.map((s) => `<tr class="${s.status === 'refunded' ? 'pos-refunded' : ''}"><td class="small">${esc(new Date(s.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td>
        <td><b>${esc(s.ref)}</b>${s.status === 'refunded' ? ' <span class="pos-badge out">Refunded</span>' : ''}${s.customer && s.customer.name ? `<div class="muted small">${esc(s.customer.name)}</div>` : ''}</td>
        <td class="small pos-items">${esc(s.lines.map((l) => `${l.qty}× ${l.name}`).join(', ').slice(0, 140))}</td>${r.isAdmin ? `<td class="small">${esc(s.cashierName)}</td>` : ''}
        <td class="small">${s.payments.map((p) => posMethodLabel(p.method, S)).join(' + ')}</td><td style="text-align:right"><b>${money(s.total)}</b></td>
        <td><div class="actions pos-row-act"><button type="button" class="btn btn-ghost btn-sm" data-rc="${esc(s.id)}" title="Print receipt">🧾</button>${s.tickets.length ? `<button type="button" class="btn btn-ghost btn-sm" data-tk="${esc(s.id)}" title="Print tickets">🎟️</button>` : ''}${s.status === 'completed' ? `<button type="button" class="btn btn-ghost btn-sm" data-rf="${esc(s.id)}" title="Refund this sale">↩</button>` : ''}</div></td></tr>`).join('')
      : `<tr><td colspan="7" class="muted" style="text-align:center;padding:26px">No sales ${label[POS.range].toLowerCase()}.</td></tr>`}
    </tbody></table></div>`;
  const find = (id) => r.sales.find((s) => s.id === id);
  body.querySelectorAll('[data-r]').forEach((x) => { x.onclick = () => { POS.range = x.dataset.r; if (POS.range === 'custom') { body.querySelector('.pos-dates').hidden = false; body.querySelectorAll('[data-r]').forEach((y) => y.classList.toggle('active', y === x)); return; } posSales(body); }; });
  body.querySelector('#psGo').onclick = () => { POS.from = body.querySelector('#psFrom').value; POS.to = body.querySelector('#psTo').value; if (!POS.from) return toast('Pick a start date', true); posSales(body); };
  body.querySelector('table').onclick = async (e) => {
    const rc = e.target.closest('[data-rc]'); const tk = e.target.closest('[data-tk]'); const rf = e.target.closest('[data-rf]');
    if (rc) posPrintReceipt(find(rc.dataset.rc), S);
    if (tk) posPrintTickets(find(tk.dataset.tk), 'roll');
    if (rf) posRefundModal(find(rf.dataset.rf), () => posSales(body));
  };
  body.querySelector('#psCsv').onclick = () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Date', 'Receipt', 'Status', 'Cashier', 'Customer', 'Items', 'Subtotal', 'Discount', 'Tax', 'Total', 'Cash', 'Card', 'Other', 'Change', 'Tickets']]
      .concat(r.sales.map((s) => { const pm = (k) => s.payments.filter((p) => p.method === k).reduce((x, p) => x + p.amount, 0).toFixed(2); return [new Date(s.createdAt).toLocaleString(), s.ref, s.status, s.cashierName, (s.customer && s.customer.name) || '', s.lines.map((l) => `${l.qty}x ${l.name}`).join('; '), s.subtotal.toFixed(2), s.discount.amount.toFixed(2), s.tax.amount.toFixed(2), s.total.toFixed(2), pm('cash'), pm('card'), pm('other'), s.change.toFixed(2), s.tickets.map((t) => t.code).join(' ')]; }));
    const blob = new Blob(['\ufeff' + rows.map((x) => x.map(q).join(',')).join('\r\n')], { type: 'text/csv' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `pos-sales-${new Date(a).toISOString().slice(0, 10)}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 4000);
  };
  body.querySelector('#psZ').onclick = () => {
    const rows = (l) => `<table>${l.map(([x, y, c]) => `<tr class="${c || ''}"><td>${x}</td><td class="r">${y}</td></tr>`).join('')}</table>`;
    const period = `${a.toLocaleDateString('en-US', { dateStyle: 'medium' })}${+b - +a > 864e5 ? ' – ' + new Date(+b - 1).toLocaleDateString('en-US', { dateStyle: 'medium' }) : ''}`;
    posPrintWindow('End-of-day report', POS_RECEIPT_CSS, `<div class="rc"><div class="c b big">${esc(S.businessName)}</div><div class="c b">END-OF-DAY REPORT</div><div class="c sm">${esc(period)}<br>Printed ${esc(new Date().toLocaleString())} by ${esc(me.name)}</div><hr>
      ${rows([['Sales', m.sales], ['Refunded sales', m.refunded], ['Tickets sold', m.tickets], ['Products sold', m.products]])}<hr>
      ${rows([['Cash', money(m.byMethod.cash || 0)], [esc(S.cardLabel), money(m.byMethod.card || 0)], [esc(S.otherLabel), money(m.byMethod.other || 0)], ['Discounts given', money(m.discounts)], [esc(S.taxName) + ' collected', money(m.tax)], ['Refunds', money(m.refunds)], ['TOTAL SALES', money(m.gross), 'b big']])}
      ${m.top.length ? `<hr><div class="b">Best sellers</div>${rows(m.top.map((t) => [`${t.qty} × ${esc(t.name)}`, money(t.total)]))}` : ''}<hr><div class="c sm">Count the cash drawer: it should hold your starting float + ${money(m.byMethod.cash || 0)}.</div></div>`);
  };
}
function posRefundModal(s, after) {
  const hasProd = s.lines.some((l) => l.kind === 'product');
  const { wrap, close } = posModal('↩ Refund sale', `<p><b>${esc(s.ref)}</b> · ${money(s.total)} · ${esc(new Date(s.createdAt).toLocaleString())}</p>
    <p class="muted small">Give the customer back <b>${money(s.total)}</b> the way they paid (${s.payments.map((p) => posMethodLabel(p.method, POS.data && POS.data.settings)).join(' + ')}).${s.tickets.length ? ` Its ${s.tickets.length} ticket${s.tickets.length === 1 ? '' : 's'} stop working at the door and go back on sale.` : ''}</p>
    ${hasProd ? '<label class="chip-check"><input type="checkbox" id="rfStock" checked /> Put the products back in stock</label>' : ''}
    <div class="field" style="margin-top:10px"><label>Reason <span class="muted small">— optional</span></label><input id="rfNote" maxlength="300" /></div>
    <div class="error hidden" id="rfErr"></div>
    <div class="actions" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn btn-ghost" data-x>Cancel</button><button type="button" class="btn btn-primary" id="rfGo">Refund ${money(s.total)}</button></div>`);
  wrap.querySelector('#rfGo').onclick = async () => {
    const btn = wrap.querySelector('#rfGo'); btn.disabled = true;
    try { await api(`/api/pos/sales/${s.id}/refund`, { method: 'POST', body: { restock: hasProd ? wrap.querySelector('#rfStock').checked : true, note: wrap.querySelector('#rfNote').value } }); close(); toast('Sale refunded'); POS.data = null; after(); }
    catch (err) { const e = wrap.querySelector('#rfErr'); e.textContent = err.message; e.classList.remove('hidden'); btn.disabled = false; }
  };
}
// ---------------- Products & stock ----------------
function posProducts(body) {
  const d = POS.data;
  const low = d.products.filter((p) => p.active && p.track && p.stock <= p.lowStock);
  body.innerHTML = `<div class="pos-ptools"><input type="search" id="ppQ" placeholder="🔎 Search products" aria-label="Search products" /><button type="button" class="btn btn-primary" id="ppAdd">+ Add product</button></div>
    ${low.length ? `<div class="notice">⚠️ <b>Low stock:</b> ${low.map((p) => `${esc(p.name)} (${p.stock})`).join(', ')}</div>` : ''}
    <div class="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>SKU / barcode</th><th style="text-align:right">Price</th><th style="text-align:right">Stock</th><th></th></tr></thead><tbody id="ppRows"></tbody></table></div>`;
  const rows = body.querySelector('#ppRows');
  const draw = () => {
    const q = body.querySelector('#ppQ').value.trim().toLowerCase();
    const list = d.products.filter((p) => !q || `${p.name} ${p.category} ${p.sku} ${p.barcode}`.toLowerCase().includes(q));
    rows.innerHTML = list.length ? list.map((p) => `<tr class="${p.active ? '' : 'pos-off'}"><td><span class="pos-dot" style="background:${esc(p.color)}"></span><b>${esc(p.name)}</b>${p.active ? '' : ' <span class="pos-badge">Off</span>'}${p.taxable ? '' : ' <span class="muted small">· no tax</span>'}</td>
      <td class="small">${esc(p.category || '—')}</td><td class="small">${esc(p.sku || '')}${p.sku && p.barcode ? '<br>' : ''}${esc(p.barcode || '')}</td><td style="text-align:right">${money(p.price)}</td>
      <td style="text-align:right">${p.track ? `<span class="pos-badge ${p.stock <= 0 ? 'out' : p.stock <= p.lowStock ? 'low' : ''}">${p.stock}</span>` : '<span class="muted small">not tracked</span>'}</td>
      <td><div class="actions pos-row-act"><button type="button" class="btn btn-ghost btn-sm" data-st="${esc(p.id)}">± Stock</button><button type="button" class="btn btn-ghost btn-sm" data-ed="${esc(p.id)}">Edit</button><button type="button" class="btn btn-ghost btn-sm" data-dl="${esc(p.id)}" aria-label="Delete">🗑</button></div></td></tr>`).join('')
      : `<tr><td colspan="6" class="muted" style="text-align:center;padding:26px">${d.products.length ? 'Nothing matches.' : 'No products yet. Add drinks, merch, food or anything else you sell at the door.'}</td></tr>`;
  };
  draw();
  body.querySelector('#ppQ').oninput = draw;
  body.querySelector('#ppAdd').onclick = () => posProductModal(null, body);
  rows.onclick = async (e) => {
    const ed = e.target.closest('[data-ed]'); const dl = e.target.closest('[data-dl]'); const st = e.target.closest('[data-st]');
    if (ed) posProductModal(d.products.find((p) => p.id === ed.dataset.ed), body);
    if (st) posStockModal(d.products.find((p) => p.id === st.dataset.st), body);
    if (dl) { const p = d.products.find((x) => x.id === dl.dataset.dl); if (!confirm(`Delete "${p.name}"? Past sales keep their receipts.`)) return; try { await api('/api/pos/products/' + p.id, { method: 'DELETE' }); d.products = d.products.filter((x) => x.id !== p.id); toast('Product deleted'); posProducts(body); } catch (err) { toast(err.message, true); } }
  };
}
function posProductModal(p, body) {
  const d = POS.data; const v = p || { name: '', price: '', category: '', sku: '', barcode: '', track: false, stock: 0, lowStock: 5, taxable: true, active: true, color: '#eb742a' };
  const cats = [...new Set(d.products.map((x) => x.category).filter(Boolean))];
  const { wrap, close } = posModal(p ? '✏️ Edit product' : '➕ New product', `<form id="pfForm" novalidate>
    <div class="field"><label>Name *</label><input name="name" maxlength="80" value="${esc(v.name)}" placeholder="e.g. Bottled water, T-shirt (L)" required /></div>
    <div class="row"><div class="field"><label>Price *</label><input name="price" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(v.price)}" placeholder="0.00" /></div>
      <div class="field"><label>Category</label><input name="category" maxlength="40" list="pfCats" value="${esc(v.category)}" placeholder="Drinks, Merch, Food…" /><datalist id="pfCats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div></div>
    <div class="row"><div class="field"><label>SKU</label><input name="sku" maxlength="40" value="${esc(v.sku)}" /></div><div class="field"><label>Barcode</label><input name="barcode" maxlength="64" value="${esc(v.barcode)}" placeholder="Scan it here" /></div></div>
    <div class="row"><div class="field"><label>Tile colour</label><input name="color" type="color" value="${esc(v.color)}" /></div>
      <div class="field"><label>&nbsp;</label><div class="pos-checks"><label class="chip-check"><input type="checkbox" name="taxable" ${v.taxable ? 'checked' : ''} /> Add tax</label><label class="chip-check"><input type="checkbox" name="active" ${v.active ? 'checked' : ''} /> On sale</label></div></div></div>
    <label class="chip-check"><input type="checkbox" name="track" ${v.track ? 'checked' : ''} /> Track stock</label>
    <div class="row pf-stock" ${v.track ? '' : 'hidden'}><div class="field"><label>In stock</label><input name="stock" type="number" step="1" value="${esc(v.stock)}" /></div><div class="field"><label>Warn me when it drops to</label><input name="lowStock" type="number" min="0" step="1" value="${esc(v.lowStock)}" /></div></div>
    <div class="error hidden" id="pfErr"></div>
    <div class="actions" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn btn-ghost" data-x>Cancel</button><button type="submit" class="btn btn-primary">${p ? 'Save' : 'Add product'}</button></div></form>`);
  const f = wrap.querySelector('#pfForm');
  f.track.onchange = () => { wrap.querySelector('.pf-stock').hidden = !f.track.checked; };
  f.name.focus();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = { name: f.name.value, price: f.price.value === '' ? NaN : Number(f.price.value), category: f.category.value, sku: f.sku.value, barcode: f.barcode.value, color: f.color.value, taxable: f.taxable.checked, active: f.active.checked, track: f.track.checked, stock: Number(f.stock.value), lowStock: Number(f.lowStock.value) };
    if (!b.name.trim()) { showErr('pfErr', 'Enter a product name'); return; }
    if (!Number.isFinite(b.price)) { showErr('pfErr', 'Enter a price'); return; }
    try {
      const r = await api(p ? '/api/pos/products/' + p.id : '/api/pos/products', { method: p ? 'PUT' : 'POST', body: b });
      if (p) d.products = d.products.map((x) => (x.id === p.id ? r.product : x)); else d.products.push(r.product);
      close(); toast(p ? 'Product saved' : 'Product added'); posProducts(body);
    } catch (err) { showErr('pfErr', err.message); }
  };
}
function posStockModal(p, body) {
  const { wrap, close } = posModal('± Stock: ' + esc(p.name), `<p class="muted small">Now in stock: <b>${p.track ? p.stock : 'not tracked'}</b></p>
    <div class="seg" style="margin-bottom:10px"><button type="button" class="active" data-sm="add">Add / remove</button><button type="button" data-sm="set">Set count</button></div>
    <div class="field"><label id="smLbl">How many to add (use − to remove)</label><input id="smQty" type="number" step="1" placeholder="e.g. 24 or -3" /></div>
    <div class="error hidden" id="smErr"></div>
    <div class="actions" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn btn-ghost" data-x>Cancel</button><button type="button" class="btn btn-primary" id="smGo">Save</button></div>`);
  let mode = 'add';
  wrap.querySelectorAll('[data-sm]').forEach((b) => { b.onclick = () => { mode = b.dataset.sm; wrap.querySelectorAll('[data-sm]').forEach((x) => x.classList.toggle('active', x === b)); wrap.querySelector('#smLbl').textContent = mode === 'set' ? 'Count on the shelf right now' : 'How many to add (use − to remove)'; }; });
  wrap.querySelector('#smQty').focus();
  wrap.querySelector('#smGo').onclick = async () => {
    const q = wrap.querySelector('#smQty').value;
    if (q === '' || !Number.isFinite(Number(q))) { showErr('smErr', 'Enter a whole number'); return; }
    try { const r = await api(`/api/pos/products/${p.id}/stock`, { method: 'POST', body: { qty: Number(q), mode } }); POS.data.products = POS.data.products.map((x) => (x.id === p.id ? r.product : x)); close(); toast('Stock updated'); posProducts(body); }
    catch (err) { showErr('smErr', err.message); }
  };
}
// ---------------- Settings ----------------
function posSettingsPage(body) {
  const S = POS.data.settings;
  body.innerHTML = `<div class="settings-page"><div class="form-card"><h3>⚙️ POS settings</h3><p class="muted small">These show on your receipts and set the tax for your sales.</p>
    <form id="psForm" novalidate>
      <div class="row"><div class="field"><label>Business name on receipts</label><input name="businessName" maxlength="80" value="${esc(S.businessName)}" /></div>
        <div class="field"><label>Receipt header <span class="muted small">— address, phone, tax number</span></label><textarea name="receiptHeader" rows="2" maxlength="300">${esc(S.receiptHeader)}</textarea></div></div>
      <div class="field"><label>Receipt footer</label><textarea name="receiptFooter" rows="2" maxlength="300">${esc(S.receiptFooter)}</textarea></div>
      <div class="row"><div class="field"><label>Tax name</label><input name="taxName" maxlength="20" value="${esc(S.taxName)}" placeholder="VAT" /></div>
        <div class="field"><label>Tax rate %</label><input name="taxRate" type="number" min="0" max="50" step="0.01" value="${esc(S.taxRate)}" /></div></div>
      <label class="check" style="display:flex"><input type="checkbox" name="taxTickets" ${S.taxTickets ? 'checked' : ''} /> Add tax to tickets too <span class="muted small">(off: tickets are sold at their listed price)</span></label>
      <div class="row"><div class="field"><label>Name for card payments</label><input name="cardLabel" maxlength="30" value="${esc(S.cardLabel)}" placeholder="Card" /></div>
        <div class="field"><label>Name for other payments</label><input name="otherLabel" maxlength="30" value="${esc(S.otherLabel)}" placeholder="Other (e.g. Bank transfer, Mobile money)" /></div></div>
      <div class="error hidden" id="psErr"></div><button type="submit" class="btn btn-primary">Save settings</button></form></div>${prnCardHtml()}</div>`;
  prnWire(body);
  const f = body.querySelector('#psForm');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(f)); b.taxTickets = f.taxTickets.checked; b.taxRate = Number(b.taxRate) || 0;
    try { const r = await api('/api/pos/settings', { method: 'PUT', body: b }); POS.data.settings = r.settings; toast('POS settings saved'); }
    catch (err) { showErr('psErr', err.message); }
  };
}
async function pageBadges() {
  loading();
  let d = await api('/api/organizer/badges');
  const blank = () => ({ id: '', name: '', role: '', photo: '', eventId: '', style: 'classic', color: '#eb742a', showOrg: true });
  let f = blank();
  const picked = new Set();
  const evLabel = (b) => (b.eventId ? b.eventTitle || 'One event' : 'All my events');
  const status = (b) => (b.usedAt ? `<span class="bdg-used">✓ Used ${esc(fmtTime(b.usedAt))}${b.usedEventTitle ? ' · ' + esc(b.usedEventTitle) : ''}${b.usedBy ? ' · by ' + esc(b.usedBy) : ''}</span>` : '<span class="bdg-new">Not used yet</span>');
  const draw = () => {
    const upcoming = d.events.filter((e) => !e.ended), past = d.events.filter((e) => e.ended);
    const opt = (e) => `<option value="${esc(e.id)}" ${f.eventId === e.id ? 'selected' : ''}>${esc(e.title)} — ${esc(fmtShort(e.startsAt))}</option>`;
    $app.innerHTML = `
      <div class="section-head"><div><h1>🪪 Staff Badges</h1><div class="muted">Make ID badges for your workers, print them, and scan them at the door. Each badge's QR code works <b>once</b> — a second scan is refused as already used.</div></div>
        <div class="actions"><a class="btn btn-ghost" href="#/scan">📷 Ticket Scanner</a></div></div>
      <div class="bdg-make">
        <form class="seo-card bdg-form" id="bdgForm" novalidate autocomplete="off">
          <h3 class="pf-h" style="margin-top:0">${f.id ? '✏️ Edit badge' : '➕ New badge'}</h3>
          <div class="row">
            <div class="field"><label>Name *</label><input name="name" maxlength="60" required value="${esc(f.name)}" placeholder="e.g. Marcus Rolle" /></div>
            <div class="field"><label>Role *</label><input name="role" maxlength="40" required list="bdgRoles" value="${esc(f.role)}" placeholder="e.g. Security" /></div>
          </div>
          <datalist id="bdgRoles">${BADGE_ROLES.map((r) => `<option value="${esc(r)}"></option>`).join('')}</datalist>
          <div class="bdg-roles" aria-label="Quick roles">${BADGE_ROLES.map((r) => `<button type="button" class="chip${f.role === r ? ' on' : ''}" data-role="${esc(r)}">${esc(r)}</button>`).join('')}</div>
          <div class="field"><label>Staff photo</label>
            <div class="bdg-photo"><label class="btn btn-ghost btn-sm">📷 ${f.photo ? 'Change photo' : 'Upload photo'}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" id="bdgPhoto" hidden /></label>${f.photo ? '<button type="button" class="btn btn-ghost btn-sm" id="bdgNoPhoto">Remove photo</button>' : ''}<span class="muted small">A clear face photo works best. JPG, PNG or WEBP.</span></div></div>
          <div class="field"><label>Event</label><select name="eventId"><option value="">All my events</option>${upcoming.length ? `<optgroup label="Upcoming">${upcoming.map(opt).join('')}</optgroup>` : ''}${past.length ? `<optgroup label="Past">${past.map(opt).join('')}</optgroup>` : ''}</select>
            <div class="muted small">Pick one event if the badge should only work at that event's door.</div></div>
          <div class="field"><label>Badge style</label><div class="bdg-styles" role="radiogroup">${BADGE_STYLES.map(([k, l]) => `<label class="bdg-style${f.style === k ? ' on' : ''}"><input type="radio" name="style" value="${k}" ${f.style === k ? 'checked' : ''} /><span class="bdg-mini" data-mini="${k}">${badgeHtml({ ...f, style: k, name: f.name || 'Name', role: f.role || 'Role' }, d.org)}</span><b>${l}</b></label>`).join('')}</div></div>
          <div class="row">
            <div class="field"><label>Accent colour</label><div class="bdg-colors">${['#eb742a', '#376eb8', '#84d65f', '#e53935', '#8e44ad', '#f5b700', '#111111'].map((c) => `<button type="button" class="bdg-sw${f.color === c ? ' on' : ''}" data-color="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}<input type="color" name="color" value="${esc(f.color)}" aria-label="Custom colour" /></div></div>
          </div>
          <label class="pf-row"><span class="pf-sw"><input type="checkbox" name="showOrg" ${f.showOrg ? 'checked' : ''} /><i></i></span><span><strong>Show my organizer name</strong><span class="small muted">${esc(d.org || '')} — printed at the top of the badge.</span></span></label>
          <div class="error" id="bdgErr" hidden></div>
          <div class="actions" style="margin-top:14px"><button class="btn btn-primary" id="bdgSave">${f.id ? 'Save changes' : '🪪 Create badge'}</button>${f.id ? '<button type="button" class="btn btn-ghost" id="bdgCancel">Cancel</button>' : ''}</div>
        </form>
        <div class="bdg-preview"><div class="muted small" style="margin-bottom:8px">Live preview · real size</div><div id="bdgLive">${badgeHtml(f, d.org)}</div><div class="muted small" style="margin-top:8px">The QR code appears once the badge is created.</div></div>
      </div>
      <div class="section-head bdg-listhead"><div><h2>Your badges <span class="muted">(${d.badges.length})</span></h2></div>
        <div class="actions"><button type="button" class="btn btn-ghost btn-sm" id="bdgPrintSel" ${d.badges.length ? '' : 'disabled'}>🖨️ Print selected</button><button type="button" class="btn btn-primary btn-sm" id="bdgPrintAll" ${d.badges.length ? '' : 'disabled'}>🖨️ Print all</button></div></div>
      ${d.badges.length ? `<div class="bdg-list">${d.badges.map((b) => `
        <div class="bdg-item${b.usedAt ? ' used' : ''}">
          <label class="bdg-check"><input type="checkbox" data-pick="${esc(b.id)}" ${picked.has(b.id) ? 'checked' : ''} /> Select</label>
          <div class="bdg-thumb">${badgeHtml(b, d.org)}</div>
          <div class="bdg-meta"><strong>${esc(b.name)}</strong><div class="muted small">${esc(b.role)} · ${esc(evLabel(b))}</div><div class="small">${status(b)}</div>
            <div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-print="${esc(b.id)}">🖨️ Print</button><button type="button" class="btn btn-ghost btn-sm" data-edit="${esc(b.id)}">Edit</button><button type="button" class="btn btn-danger btn-sm" data-del="${esc(b.id)}">Delete</button></div></div>
        </div>`).join('')}</div>` : '<div class="empty"><div class="big">🪪</div><p class="muted">No badges yet. Fill in the form above to make your first one.</p></div>'}`;
    wire();
  };
  const live = () => {
    document.getElementById('bdgLive').innerHTML = badgeHtml(f, d.org);
    document.querySelectorAll('[data-mini]').forEach((m) => { m.innerHTML = badgeHtml({ ...f, style: m.dataset.mini, name: f.name || 'Name', role: f.role || 'Role' }, d.org); });
  };
  const wire = () => {
    const form = document.getElementById('bdgForm');
    form.oninput = (e) => {
      const t = e.target;
      if (t.name === 'name' || t.name === 'role') f[t.name] = t.value;
      if (t.name === 'color') { f.color = t.value; form.querySelectorAll('.bdg-sw').forEach((s) => s.classList.toggle('on', s.dataset.color === f.color)); }
      if (t.name === 'role') form.querySelectorAll('[data-role]').forEach((c) => c.classList.toggle('on', c.dataset.role === t.value));
      live();
    };
    form.onchange = (e) => {
      const t = e.target;
      if (t.name === 'style') { f.style = t.value; form.querySelectorAll('.bdg-style').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked)); live(); }
      if (t.name === 'eventId') f.eventId = t.value;
      if (t.name === 'showOrg') { f.showOrg = t.checked; live(); }
    };
    form.onclick = (e) => {
      const r = e.target.closest('[data-role]');
      if (r) { f.role = r.dataset.role; form.elements.role.value = f.role; form.querySelectorAll('[data-role]').forEach((c) => c.classList.toggle('on', c === r)); live(); return; }
      const sw = e.target.closest('[data-color]');
      if (sw) { f.color = sw.dataset.color; form.elements.color.value = f.color; form.querySelectorAll('.bdg-sw').forEach((s) => s.classList.toggle('on', s === sw)); live(); }
    };
    document.getElementById('bdgPhoto').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      if (file.size > 15 * 1024 * 1024) return toast('That photo is too big (15 MB max)', true);
      try {
        toast('Uploading photo…');
        const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the photo')); r.readAsDataURL(file); });
        const { url } = await api('/api/upload', { method: 'POST', body: { dataUrl: /gif/i.test(file.type) ? data : await shrinkPhoto(data) } });
        f.photo = url; keep(); draw(); toast('✓ Photo added');
      } catch (err) { toast(err.message, true); }
    };
    const np = document.getElementById('bdgNoPhoto'); if (np) np.onclick = () => { keep(); f.photo = ''; draw(); };
    const cancel = document.getElementById('bdgCancel'); if (cancel) cancel.onclick = () => { f = blank(); draw(); };
    form.onsubmit = async (e) => {
      e.preventDefault(); keep();
      const err = document.getElementById('bdgErr'); err.hidden = true;
      const problem = !f.name.trim() ? 'Type the staff member’s name' : !f.role.trim() ? 'Type their role, like Security or Bar' : '';
      if (problem) { err.textContent = problem; err.hidden = false; return; }
      const btn = document.getElementById('bdgSave'); btn.disabled = true;
      try {
        const payload = { name: f.name.trim(), role: f.role.trim(), photo: f.photo, eventId: f.eventId || null, style: f.style, color: f.color, showOrg: f.showOrg };
        const r = f.id ? await api('/api/organizer/badges/' + encodeURIComponent(f.id), { method: 'PUT', body: payload }) : await api('/api/organizer/badges', { method: 'POST', body: payload });
        toast(f.id ? '✓ Badge saved' : `✓ Badge made for ${r.badge.name}`);
        const was = f.id; f = blank();
        d = await api('/api/organizer/badges');
        draw();
        if (!was) { const el = document.querySelector('.bdg-list'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; }
    };
    const list = document.querySelector('.bdg-list');
    if (list) {
      list.onchange = (e) => { const c = e.target.closest('[data-pick]'); if (c) { if (c.checked) picked.add(c.dataset.pick); else picked.delete(c.dataset.pick); } };
      list.onclick = async (e) => {
        const b = e.target.closest('button'); if (!b) return;
        const badge = d.badges.find((x) => x.id === (b.dataset.print || b.dataset.edit || b.dataset.del)); if (!badge) return;
        if (b.dataset.print) return printBadges([badge], d.org);
        if (b.dataset.edit) { f = { id: badge.id, name: badge.name, role: badge.role, photo: badge.photo, eventId: badge.eventId || '', style: badge.style, color: badge.color, showOrg: badge.showOrg }; draw(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
        if (b.dataset.del) {
          if (!confirm(`Delete ${badge.name}'s badge? Its QR code will stop working.`)) return;
          try { await api('/api/organizer/badges/' + encodeURIComponent(badge.id), { method: 'DELETE' }); picked.delete(badge.id); if (f.id === badge.id) f = blank(); keep(); d = await api('/api/organizer/badges'); draw(); toast('Badge deleted'); } catch (err) { toast(err.message, true); }
        }
      };
    }
    document.getElementById('bdgPrintSel').onclick = () => printBadges(d.badges.filter((b) => picked.has(b.id)), d.org);
    document.getElementById('bdgPrintAll').onclick = () => printBadges(d.badges, d.org);
  };
  // keep what's typed when the page redraws
  const keep = () => { const form = document.getElementById('bdgForm'); if (!form) return; f.name = form.elements.name.value; f.role = form.elements.role.value; f.eventId = form.elements.eventId.value; };
  draw();
}

async function pageScanners(params) {
  loading();
  let d = await api('/api/organizer/scanners');
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');
  const evTitle = (id) => (d.events.find((e) => e.id === id) || {}).title || '';
  const accessLabel = (s) => (s.access === 'all' ? 'All my events (also new ones)' : s.events.length === 1 ? s.events[0].title : `${s.events.length} events`);
  const accessForm = (pre, s) => {
    const acc = s ? s.access : 'one', ids = s ? s.eventIds : [];
    const upcoming = d.events.filter((e) => !e.ended), past = d.events.filter((e) => e.ended);
    const opt = (e) => `<option value="${esc(e.id)}" ${ids[0] === e.id ? 'selected' : ''}>${esc(e.title)} — ${esc(fmtShort(e.startsAt))}</option>`;
    const box = (e) => `<label class="ss-ev"><input type="checkbox" name="${pre}ev" value="${esc(e.id)}" ${ids.includes(e.id) ? 'checked' : ''} /><span><strong>${esc(e.title)}</strong><span class="muted small">${esc(fmtShort(e.startsAt))}${e.ended ? ' · ended' : ''}</span></span></label>`;
    return `<div class="ss-access" data-pre="${pre}">
      <div class="ss-choice" role="radiogroup" aria-label="Events this person can scan">
        <label><input type="radio" name="${pre}acc" value="one" ${acc === 'one' ? 'checked' : ''} /><span><strong>One event</strong><span class="muted small">Just the event you pick</span></span></label>
        <label><input type="radio" name="${pre}acc" value="some" ${acc === 'some' ? 'checked' : ''} /><span><strong>Selected events</strong><span class="muted small">Tick the events</span></span></label>
        <label><input type="radio" name="${pre}acc" value="all" ${acc === 'all' ? 'checked' : ''} /><span><strong>All my events</strong><span class="muted small">Including events you create later</span></span></label>
      </div>
      <div class="ss-one field" ${acc === 'one' ? '' : 'hidden'}><select name="${pre}one"><option value="">Choose an event…</option>${upcoming.length ? `<optgroup label="Upcoming">${upcoming.map(opt).join('')}</optgroup>` : ''}${past.length ? `<optgroup label="Past">${past.map(opt).join('')}</optgroup>` : ''}</select></div>
      <div class="ss-some" ${acc === 'some' ? '' : 'hidden'}>${d.events.length ? [...upcoming, ...past].map(box).join('') : '<p class="muted small">You have no events yet.</p>'}</div>
    </div>`;
  };
  const readAccess = (root, pre) => {
    const access = (root.querySelector(`[name="${pre}acc"]:checked`) || {}).value;
    const eventIds = access === 'one' ? [root.querySelector(`[name="${pre}one"]`).value].filter(Boolean) : access === 'some' ? [...root.querySelectorAll(`[name="${pre}ev"]:checked`)].map((i) => i.value) : [];
    return { access, eventIds };
  };
  const wireAccess = (root) => root.querySelectorAll('.ss-access').forEach((a) => a.querySelectorAll('input[type=radio]').forEach((r) => (r.onchange = () => {
    a.querySelector('.ss-one').hidden = r.value !== 'one'; a.querySelector('.ss-some').hidden = r.value !== 'some';
  })));
  let editing = params.get('edit') || '';
  const card = (s) => {
    const status = !s.active ? ['off', 'Inactive'] : s.status === 'joined' ? ['on', 'Active'] : s.status === 'expired' ? ['exp', 'Invite expired'] : ['inv', 'Invite sent'];
    return `<div class="ss-card${s.active ? '' : ' off'}" data-id="${esc(s.id)}">
      <div class="ss-top">
        <div class="ss-who"><span class="ss-av" aria-hidden="true">${esc((s.name || s.email).slice(0, 1).toUpperCase())}</span><div><strong>${esc(s.name || s.email)}</strong>
          <div class="muted small">${esc(s.email)}${s.username ? ` · username <b>${esc(s.username)}</b>` : ''}</div></div></div>
        <span class="ss-badge ${status[0]}">${status[1]}</span>
      </div>
      <div class="ss-meta small"><span>🎟️ <b>${esc(accessLabel(s))}</b></span>
        ${s.status === 'joined' ? `<span class="muted">Joined ${esc(day(s.joinedAt))}${s.lastScanAt ? ' · last scanned ' + esc(day(s.lastScanAt)) : ''}</span>` : `<span class="muted">Invited ${esc(day(s.invitedAt))}${s.status === 'invited' ? ' · link works until ' + esc(day(s.expires)) : ''}</span>`}</div>
      ${editing === s.id ? `<div class="ss-edit">${accessForm('e_', s)}<div class="ss-btns"><button type="button" class="btn btn-primary btn-sm" data-save="${esc(s.id)}">Save events</button><button type="button" class="btn btn-ghost btn-sm" data-cancel>Cancel</button></div></div>` : ''}
      <div class="ss-btns">
        <label class="ss-sw" title="${s.active ? 'Turn off: this person is logged out and can no longer scan' : 'Turn on: this person can scan again'}"><span class="pf-sw"><input type="checkbox" data-active="${esc(s.id)}" ${s.active ? 'checked' : ''} /><i></i></span><span>${s.active ? 'Active' : 'Inactive'}</span></label>
        ${editing === s.id ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-edit="${esc(s.id)}">✏️ Change events</button>`}
        ${s.status !== 'joined' ? `<button type="button" class="btn btn-ghost btn-sm" data-resend="${esc(s.id)}">✉️ Resend invite</button>` : ''}
        <button type="button" class="btn btn-ghost btn-sm ss-del" data-del="${esc(s.id)}">Remove</button>
      </div>
    </div>`;
  };
  const render = () => {
    $app.innerHTML = `<div class="ss-page">
      <div class="section-head"><div><h1>👥 Door Scanner Staff</h1><p class="muted">Invite people to scan tickets at your door. Their account can <b>only</b> open the ticket scanner, for the events you choose — no sales, settings or guest details beyond names.</p></div>
        <a class="btn btn-ghost" href="#/scan">📷 Open scanner</a></div>
      <form class="ss-invite" id="ssInvite" autocomplete="off">
        <h3>✉️ Invite a door scanner</h3>
        <div class="row"><div class="field"><label>Email address *</label><input name="email" type="email" required maxlength="160" placeholder="name@example.com" /></div>
          <div class="field"><label>Name <span class="muted small">(optional)</span></label><input name="name" maxlength="80" placeholder="e.g. Marcus at the front door" /></div></div>
        <label class="ss-lbl">Which events can they scan?</label>
        ${accessForm('i_', null)}
        <div class="ss-btns"><button class="btn btn-primary">Send invite</button><span class="muted small">They get an email with a link to create their username and password. The link works for 7 days.</span></div>
      </form>
      <h3 class="ss-h">Your door scanners <span class="muted">(${d.scanners.length})</span></h3>
      <div class="ss-list">${d.scanners.length ? d.scanners.map(card).join('') : '<div class="empty small"><div class="big">🚪</div><p class="muted">No door scanners yet. Invite your first one above.</p></div>'}</div>
    </div>`;
    wireAccess($app);
    const f = document.getElementById('ssInvite');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const btn = f.querySelector('.btn-primary'); btn.disabled = true;
      try {
        const r = await api('/api/organizer/scanners', { method: 'POST', body: { email: f.elements.email.value, name: f.elements.name.value, ...readAccess(f, 'i_') } });
        d.scanners.push(r.scanner); toast(`Invite sent to ${r.scanner.email}`); render();
      } catch (err) { toast(err.message, true); btn.disabled = false; }
    };
    $app.querySelector('.ss-list').onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const id = b.dataset.edit || b.dataset.save || b.dataset.resend || b.dataset.del;
      const i = d.scanners.findIndex((x) => x.id === id);
      if (b.dataset.edit) { editing = id; render(); return; }
      if (b.hasAttribute('data-cancel')) { editing = ''; render(); return; }
      try {
        if (b.dataset.save) { const r = await api('/api/organizer/scanners/' + encodeURIComponent(id), { method: 'PUT', body: readAccess(b.closest('.ss-card'), 'e_') }); d.scanners[i] = r.scanner; editing = ''; toast('Events updated'); render(); }
        else if (b.dataset.resend) { b.disabled = true; const r = await api('/api/organizer/scanners/' + encodeURIComponent(id) + '/resend', { method: 'POST' }); d.scanners[i] = r.scanner; toast(`New invite sent to ${r.scanner.email}`); render(); }
        else if (b.dataset.del) {
          if (!confirm(`Remove ${d.scanners[i].name || d.scanners[i].email}? Their scanner account is deleted and they are logged out.`)) return;
          await api('/api/organizer/scanners/' + encodeURIComponent(id), { method: 'DELETE' }); d.scanners.splice(i, 1); toast('Door scanner removed'); render();
        }
      } catch (err) { toast(err.message, true); b.disabled = false; }
    };
    $app.querySelectorAll('[data-active]').forEach((c) => (c.onchange = async () => {
      const id = c.dataset.active, i = d.scanners.findIndex((x) => x.id === id);
      try { const r = await api('/api/organizer/scanners/' + encodeURIComponent(id), { method: 'PUT', body: { active: c.checked } }); d.scanners[i] = r.scanner; toast(c.checked ? 'Active — they can scan again' : 'Inactive — they were logged out and can no longer scan'); render(); }
      catch (err) { c.checked = !c.checked; toast(err.message, true); }
    }));
    if (editing) { const el = $app.querySelector(`.ss-card[data-id="${CSS.escape(editing)}"]`); if (el) el.scrollIntoView({ block: 'center' }); }
  };
  render();
}

// ---------- Door Scanner invite link: create username + password ----------
async function pageScannerInvite(params) {
  const token = params.get('token') || '';
  loading();
  let inv;
  try { inv = (await api('/api/scanner-invite?token=' + encodeURIComponent(token))).invite; }
  catch (e) { $app.innerHTML = `<div class="empty"><div class="big">⌛</div><h2>This invite link doesn't work</h2><p class="muted">${esc(e.message)}</p><a class="btn btn-primary" href="#/login">Log in</a></div>`; return; }
  const which = inv.access === 'all' ? `all of <b>${esc(inv.organizer)}</b>'s events` : inv.events.length === 1 ? `<b>${esc(inv.events[0].title)}</b>` : `${inv.events.length} events`;
  $app.innerHTML = `<div class="auth-card ss-join">
    <h1>🎟️ Become a Door Scanner</h1>
    <p class="muted"><b>${esc(inv.organizer)}</b> invited you to scan tickets for ${which}. Create your username and password to get started.</p>
    ${inv.access === 'some' ? `<ul class="ss-joinlist small">${inv.events.map((e) => `<li>${esc(e.title)} <span class="muted">· ${esc(fmtShort(e.startsAt))}</span></li>`).join('')}</ul>` : ''}
    <form id="ssJoin" autocomplete="on">
      <div class="field"><label>Email</label><input value="${esc(inv.email)}" disabled /></div>
      <div class="field"><label>Your name</label><input name="name" required maxlength="80" autocomplete="name" value="${esc(inv.name)}" /></div>
      <div class="field"><label>Username</label><input name="username" required maxlength="30" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="e.g. marcus.door" pattern="[A-Za-z0-9][A-Za-z0-9._\\-]{2,29}" title="3–30 letters or numbers; you can also use . _ -" />
        <div class="muted small">3–30 letters or numbers. You can also use . _ -</div></div>
      <div class="field"><label>Password</label><input name="password" type="password" required minlength="${inv.minPassword}" autocomplete="new-password" />
        <div class="muted small" id="ssPwHint">At least ${inv.minPassword} characters, with a letter and a number.</div></div>
      <div class="field"><label>Confirm password</label><input name="password2" type="password" required autocomplete="new-password" /></div>
      <button class="btn btn-primary btn-block">Create my scanner account</button>
    </form>
    <p class="muted small" style="margin-top:14px">This account can only open the ticket scanner. You'll log in with your username (or email) and password.</p>
  </div>`;
  const f = document.getElementById('ssJoin');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    if (v.password !== v.password2) return toast("The passwords don't match", true);
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      const r = await api('/api/scanner-invite', { method: 'POST', body: { token, name: v.name, username: v.username, password: v.password } });
      me = r.user;
      toast('Welcome! Your scanner account is ready.');
      renderNav(); go('#/scan');
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}

// ---------- door scanner (TJ Scanner) ----------
// Ticket Junkies ticket icon shown next to the scanner heading (WordPress serves it from the plugin's assets)
const TJ_ICON_URL = typeof TJ !== 'undefined' && TJ && TJ.assets ? TJ.assets + 'img/tj-icon.png' : '/tj-icon.png';
let scanSession = null;
function stopScanSession() {
  if (!scanSession) return;
  scanSession.stop = true;
  if (scanSession.stream) scanSession.stream.getTracks().forEach((t) => t.stop());
  if (scanSession.lock) scanSession.lock.release().catch(() => {});
  scanSession = null;
}
window.addEventListener('hashchange', stopScanSession);
// Phone locked or app switched: turn the camera off; one tap resumes.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden || !scanSession) return;
  stopScanSession();
  const idle = document.getElementById('scanIdle'), b = document.getElementById('scanStart');
  if (idle) idle.classList.remove('hidden');
  if (b) { b.disabled = false; b.textContent = '📷 Resume scanning'; }
});

function scanFeedback(kind, soundOn) {
  try { if (navigator.vibrate) navigator.vibrate(kind === 'ok' ? 90 : [220, 90, 220]); } catch {}
  if (!soundOn || !scanSession || !scanSession.audio) return;
  try {
    const ac = scanSession.audio, t = ac.currentTime;
    const tone = (f, at, len) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.35, t + at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + at + len); o.connect(g).connect(ac.destination); o.start(t + at); o.stop(t + at + len + 0.02); };
    if (kind === 'ok') { tone(880, 0, 0.12); tone(1320, 0.12, 0.16); } else { tone(220, 0, 0.22); tone(180, 0.26, 0.3); }
  } catch {}
}

async function pageScan(eventId) {
  loading();
  setAppManifest(true);
  const { events } = await api('/api/organizer/events');
  const staff = me && me.role === 'scanner';
  let last = ''; try { last = localStorage.getItem('tj_scan_event') || ''; } catch {}
  if (!eventId) {
    const now = Date.now();
    const live = events.filter((e) => e.status !== 'cancelled');
    const soon = live.filter((e) => new Date(e.endsAt || e.startsAt).getTime() > now - 6 * 3600000).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const past = live.filter((e) => !soon.includes(e)).sort((a, b) => b.startsAt.localeCompare(a.startsAt)).slice(0, 10);
    const card = (e) => `<a class="scan-pick${e.id === last ? ' last' : ''}" href="#/scan/${esc(e.id)}">
        <div><strong>${esc(e.title)}</strong><div class="muted small">${esc(fmtShort(e.startsAt))}${e.venue ? ' · ' + esc(e.venue) : ''}</div>${e.status === 'draft' ? '<span class="badge draft">draft</span>' : e.status === 'private' ? '<span class="badge private">private</span>' : ''}</div>
        <div class="scan-pick-num"><b>${e.stats.checkedIn}</b><span>/ ${e.stats.sold} in</span></div></a>`;
    $app.innerHTML = `
      <div class="scan-app">
        <div class="section-head"><div><h1 class="scan-brand"><img src="${esc(TJ_ICON_URL)}" alt="" width="44" height="44" />Ticket Junkies Scanner</h1><div class="muted">Choose the event you're checking guests into.${staff && me.scannerFor ? ` Scanning for <b>${esc(me.scannerFor)}</b>.` : ''}</div></div>${staff ? '' : '<div class="scan-head-btns"><a class="btn btn-green scan-staff-btn" href="#/scanners">👥 Door Scanner Staff</a><a class="btn btn-primary scan-staff-btn scan-badge-btn" href="#/badges">🪪 Staff Badges</a></div>'}</div>
        ${soon.length ? `<h3 class="scan-h">Today & upcoming</h3><div class="scan-picks">${soon.map(card).join('')}</div>` : ''}
        ${past.length ? `<h3 class="scan-h">Past events</h3><div class="scan-picks">${past.map(card).join('')}</div>` : ''}
        ${!live.length ? (staff ? '<div class="empty"><div class="big">🎟️</div><h2>No events to scan</h2><p class="muted">The organizer hasn\'t given you any events yet. Ask them to add one in <b>Door Scanner Staff</b>.</p></div>' : '<div class="empty"><div class="big">🎟️</div><h2>No events yet</h2><p class="muted">Create an event, sell tickets, then scan guests in here.</p><a class="btn btn-primary" href="#/create">+ Create Event</a></div>') : ''}
      </div>`;
    return;
  }
  const ev = events.find((e) => e.id === eventId);
  if (!ev) { $app.innerHTML = '<div class="empty"><div class="big">🔒</div><h2>Event not found</h2><p class="muted">You can only scan tickets for your own events.</p><a class="btn btn-primary" href="#/scan">Choose an event</a></div>'; return; }
  try { localStorage.setItem('tj_scan_event', ev.id); } catch {}
  let soundOn = true; try { soundOn = localStorage.getItem('tj_scan_sound') !== 'off'; } catch {}
  // Everyone expected at the door: every valid ticket (paid, complimentary and test) plus the names on the guest list
  const evPath = '/api/organizer/events/' + encodeURIComponent(ev.id);
  let people = [];
  const loadPeople = async () => {
    const [a, g] = await Promise.all([api(evPath + '/attendees'), api(evPath + '/guests').catch(() => ({ guests: [] }))]);
    people = [
      ...a.attendees.map((t) => ({ kind: 'ticket', key: 't:' + t.code, code: t.code, name: t.holderName || t.buyerName || 'Guest', email: t.holderEmail || t.buyerEmail || '', sub: t.tierName + (t.comp ? ' · complimentary' : '') + (t.test ? ' · test' : ''), checkedIn: !!t.checkedIn, checkedInAt: t.checkedInAt, undoneAt: t.undoneAt || null, undoneBy: t.undoneBy || '', undoReason: t.undoReason || '', count: 1 })),
      ...g.guests.map(guestPerson),
    ].sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }));
  };
  function guestPerson(g) {
    return { kind: 'guest', key: 'g:' + g.id, id: g.id, code: '', name: g.name, email: g.email, note: g.note, plus: g.plus, sub: 'Guest list' + (g.plus ? ` · +${g.plus} guest${g.plus > 1 ? 's' : ''}` : '') + (g.note ? ' · ' + g.note : ''), checkedIn: g.checkedIn, checkedInAt: g.checkedInAt, count: 1 + (g.plus || 0) };
  }
  try { await loadPeople(); } catch {}
  const tally = () => ({ inn: people.reduce((a, p) => a + (p.checkedIn ? p.count : 0), 0), total: people.reduce((a, p) => a + p.count, 0) });
  let { inn: checkedIn, total } = people.length ? tally() : { inn: ev.stats.checkedIn, total: ev.stats.sold };
  $app.innerHTML = `
    <div class="scan-app scanning"><div class="scan-main">
      <div class="scan-top">
        <a href="#/scan" class="scan-back" aria-label="Choose another event">←</a>
        <div class="scan-title"><strong>${esc(ev.title)}</strong><div class="muted small">${esc(fmtShort(ev.startsAt))}${ev.venue ? ' · ' + esc(ev.venue) : ''}</div></div>
        <div class="scan-count" aria-live="polite"><b id="scIn">${checkedIn}</b><span>/ <span id="scTot">${total}</span> in</span></div>
      </div>
      <div class="scan-stage">
        <video id="scanVideo" playsinline muted autoplay></video>
        <div class="scan-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        <div class="scan-idle" id="scanIdle"><button class="btn btn-primary" id="scanStart">📷 Start scanning</button><p class="small">Allow camera access when your phone asks.</p></div>
      </div>
      <div class="scan-result idle" id="scanResult" aria-live="assertive"><div class="sr-icon">🎟️</div><div><div class="sr-title">Ready to scan</div><div class="sr-sub">Point the camera at a ticket QR code</div></div></div>
      <form id="scanManual" class="scan-manual" autocomplete="off">
        <input name="code" placeholder="Or type a ticket code, e.g. TJ-1A2B3C4D" autocapitalize="characters" spellcheck="false" />
        <button class="btn btn-green">Check in</button>
      </form>
      <div class="scan-tools">
        <button type="button" class="btn btn-ghost btn-sm" id="scanSound">${soundOn ? '🔊 Sound on' : '🔇 Sound off'}</button>
        <button type="button" class="btn btn-ghost btn-sm" id="scanFlip">🔄 Switch camera</button>
        ${staff ? '' : `<a class="btn btn-ghost btn-sm" href="#/attendees/${esc(ev.id)}">📋 Attendee page</a>`}
      </div>
      </div>
      <section class="gl" aria-label="Guest list and check-ins">
        <div class="gl-head"><h3 class="scan-h">👥 Guest list & check-ins</h3><button type="button" class="btn btn-primary btn-sm" id="glAddBtn" ${staff ? 'hidden' : ''}>+ Add name</button></div>
        <form id="glAdd" class="gl-add" autocomplete="off" hidden>
          <input name="name" placeholder="Full name *" maxlength="80" required />
          <input name="email" type="email" placeholder="Email (optional)" maxlength="160" />
          <div class="gl-add-row">
            <label class="small">Extra guests <input name="plus" type="number" min="0" max="20" value="0" inputmode="numeric" /></label>
            <input name="note" placeholder="Note, e.g. VIP, DJ, press (optional)" maxlength="120" />
          </div>
          <div class="gl-add-row"><button class="btn btn-green">Add to guest list</button><button type="button" class="btn btn-ghost" id="glAddCancel">Cancel</button></div>
        </form>
        <input type="search" id="glSearch" class="gl-search" placeholder="🔍 Search name, email or ticket code" autocomplete="off" />
        <div class="gl-tabs" role="tablist">
          <button type="button" role="tab" data-f="out" class="on">Not checked in <b id="glNOut">0</b></button>
          <button type="button" role="tab" data-f="in">Checked in <b id="glNIn">0</b></button>
          <button type="button" role="tab" data-f="all">Everyone <b id="glNAll">0</b></button>
        </div>
        <ul class="gl-list" id="glList"></ul>
      </section>
      <div class="scan-recent"><h3 class="scan-h">Recent scans</h3>
      <ul class="scan-log" id="scanLog"><li class="muted small">Scans from this phone show up here.</li></ul></div>
    </div>`;
  // ----- guest list & check-ins (search, filter, tap to check in, manual names) -----
  const $gl = document.getElementById('glList');
  let glFilter = 'out', glQuery = '';
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const renderList = () => {
    const t = tally(); checkedIn = t.inn; total = t.total;
    document.getElementById('scIn').textContent = checkedIn;
    document.getElementById('scTot').textContent = total;
    const nIn = people.filter((p) => p.checkedIn).length;
    document.getElementById('glNIn').textContent = nIn;
    document.getElementById('glNOut').textContent = people.length - nIn;
    document.getElementById('glNAll').textContent = people.length;
    const q = norm(glQuery.trim());
    const rows = people.filter((p) => (glFilter === 'all' || (glFilter === 'in') === p.checkedIn) && (!q || norm(p.name + ' ' + p.email + ' ' + p.code + ' ' + (p.note || '')).includes(q)));
    if (!rows.length) {
      $gl.innerHTML = `<li class="gl-empty muted">${q ? 'Nobody matches “' + esc(glQuery.trim()) + '”.' : glFilter === 'in' ? 'Nobody has checked in yet.' : glFilter === 'out' && people.length ? '🎉 Everyone is checked in!' : 'No tickets sold or names added yet. Tap <strong>+ Add name</strong> to start a guest list.'}</li>`;
      return;
    }
    const shown = rows.slice(0, 300);
    $gl.innerHTML = shown.map((p) => `<li class="gl-row ${p.checkedIn ? 'in' : 'out'}">
        <div class="gl-main"><strong>${esc(p.name)}</strong>${p.kind === 'guest' ? ' <span class="gl-badge">Guest list</span>' : ''}
          <div class="muted small">${esc(p.kind === 'guest' ? p.sub : p.sub + ' · ' + p.code)}${p.email ? ' · ' + esc(p.email) : ''}</div>${p.kind === 'ticket' ? undoNote(p) : ''}</div>
        <div class="gl-act">${p.checkedIn
          ? `<span class="checked">✓ In${p.checkedInAt ? ' ' + esc(fmtTime(p.checkedInAt)) : ''}</span>${p.kind === 'guest' || !staff ? `<button type="button" class="btn btn-ghost btn-sm" data-glundo="${esc(p.key)}">Undo</button>` : ''}`
          : `<button type="button" class="btn btn-green btn-sm" data-glin="${esc(p.key)}">Check in</button>`}
          ${p.kind === 'guest' && !staff ? `<button type="button" class="gl-del" data-gldel="${esc(p.key)}" title="Remove from guest list" aria-label="Remove ${esc(p.name)}">✕</button>` : ''}</div>
      </li>`).join('') + (rows.length > shown.length ? `<li class="gl-empty muted small">Showing 300 of ${rows.length}. Search to find someone.</li>` : '');
  };
  const markIn = (key, at) => { const p = people.find((x) => x.key === key); if (p && !p.checkedIn) { p.checkedIn = true; p.checkedInAt = at || new Date().toISOString(); } renderList(); };
  const guestCall = async (p, undo) => {
    const r = await api(evPath + '/guests/' + encodeURIComponent(p.id) + '/checkin', { method: 'POST', body: undo ? { undo: true } : {} });
    Object.assign(p, guestPerson(r.guest));
    renderList();
    return r.guest;
  };
  document.getElementById('glSearch').oninput = (e) => { glQuery = e.target.value; if (glQuery.trim() && glFilter !== 'all') { glFilter = 'all'; document.querySelectorAll('.gl-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.f === 'all')); } renderList(); };
  document.querySelectorAll('.gl-tabs button').forEach((b) => (b.onclick = () => { glFilter = b.dataset.f; document.querySelectorAll('.gl-tabs button').forEach((x) => x.classList.toggle('on', x === b)); renderList(); }));
  const $add = document.getElementById('glAdd');
  document.getElementById('glAddBtn').onclick = () => { $add.hidden = !$add.hidden; if (!$add.hidden) $add.elements.name.focus(); };
  document.getElementById('glAddCancel').onclick = () => { $add.hidden = true; $add.reset(); };
  $add.onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData($add));
    const btn = $add.querySelector('.btn-green'); btn.disabled = true;
    try {
      const r = await api(evPath + '/guests', { method: 'POST', body: { name: f.name, email: f.email, note: f.note, plus: Number(f.plus) || 0 } });
      people.push(guestPerson(r.guest));
      people.sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }));
      $add.reset(); $add.elements.name.focus();
      toast(`✓ ${r.guest.name} added to the guest list`);
      renderList();
    } catch (err) { toast(err.message, true); } finally { btn.disabled = false; }
  };
  $gl.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const key = b.dataset.glin || b.dataset.glundo || b.dataset.gldel; if (!key) return;
    const p = people.find((x) => x.key === key); if (!p) return;
    if (b.dataset.glin) {
      if (p.kind === 'ticket') return checkin(p.code);
      b.disabled = true;
      try {
        const g = await guestCall(p, false);
        show('ok', 'Admit ' + g.name, 'Guest list' + (g.plus ? ` · +${g.plus} (${1 + g.plus} people)` : '') + (g.note ? ' · ' + g.note : ''));
        addLog('ok', 'GUEST', g.name + (g.plus ? ` +${g.plus}` : ''));
        scanFeedback('ok', soundOn);
      } catch (err) { show(err.status === 409 ? 'warn' : 'bad', err.status === 409 ? 'Already checked in' : 'Not checked in', err.message); scanFeedback('bad', soundOn); if (err.status === 409) markIn(key); else b.disabled = false; }
    } else if (b.dataset.glundo && p.kind === 'ticket') {
      await undoTicket(p.code);
    } else if (b.dataset.glundo) {
      if (!confirm(`Mark ${p.name} as NOT checked in?`)) return;
      try { await guestCall(p, true); toast(`${p.name} marked as not checked in`); } catch (err) { toast(err.message, true); }
    } else if (b.dataset.gldel) {
      if (!confirm(`Remove ${p.name} from the guest list?`)) return;
      try { await api(evPath + '/guests/' + encodeURIComponent(p.id), { method: 'DELETE' }); people = people.filter((x) => x !== p); renderList(); toast(`${p.name} removed`); } catch (err) { toast(err.message, true); }
    }
  };
  renderList();
  // Keep the list fresh when several people check guests in at the same door
  const glTimer = setInterval(async () => {
    if (!document.body.contains($gl)) { clearInterval(glTimer); return; }
    if (document.hidden || busy) return;
    try { await loadPeople(); if (document.body.contains($gl)) renderList(); } catch {}
  }, 30000);
  const $res = document.getElementById('scanResult');
  const $log = document.getElementById('scanLog');
  let facing = 'environment', busy = false, lastCode = '', lastAt = 0, resetTimer = 0, logged = 0;
  const show = (kind, title, sub) => {
    $res.className = 'scan-result ' + kind;
    $res.innerHTML = `<div class="sr-icon">${kind === 'ok' ? '✓' : kind === 'warn' ? '!' : kind === 'bad' ? '✕' : '🎟️'}</div><div><div class="sr-title">${esc(title)}</div><div class="sr-sub">${esc(sub || '')}</div></div>`;
    clearTimeout(resetTimer);
    if (kind !== 'idle') resetTimer = setTimeout(() => show('idle', 'Ready for the next guest', 'Point the camera at a ticket QR code'), kind === 'ok' ? 2600 : 4200);
  };
  const addLog = (kind, code, text) => {
    if (!logged++) $log.innerHTML = '';
    const li = document.createElement('li'); li.className = 'sl-' + kind;
    li.innerHTML = `<span class="sl-dot"></span><span class="code">${esc(code)}</span><span class="sl-text">${esc(text)}</span><span class="muted small">${esc(fmtTime(new Date().toISOString()))}</span>`;
    $log.prepend(li);
    while ($log.children.length > 25) $log.lastChild.remove();
  };
  const checkin = async (code) => {
    if (busy) return;
    busy = true;
    show('idle', 'Checking ' + code + '…', 'One moment');
    try {
      const r = await api('/api/organizer/checkin', { method: 'POST', body: { code, eventId: ev.id } });
      markIn('t:' + code);
      show('ok', 'Admit ' + r.ticket.buyerName, r.ticket.tierName + (r.ticket.seat ? ' · 🪑 ' + r.ticket.seat : '') + ' · ' + code);
      addLog('ok', code, r.ticket.buyerName + ' — ' + r.ticket.tierName);
      scanFeedback('ok', soundOn);
    } catch (e) {
      const offline = !e.status || e.status === 503;
      const kind = e.status === 409 && /already/i.test(e.message) ? 'warn' : 'bad';
      const title = offline ? 'No connection' : kind === 'warn' ? 'Already checked in' : e.status === 404 ? 'Not a ticket for this event' : 'Do not admit';
      const sub = offline ? 'This ticket was NOT checked in. Check your signal and scan again.' : e.message;
      show(offline ? 'bad' : kind, title, sub);
      addLog(offline ? 'bad' : kind, code, title);
      if (kind === 'warn' && !offline) {
        markIn('t:' + code);
        if (!staff) { $res.querySelector('div:last-child').insertAdjacentHTML('beforeend', `<button type="button" class="btn btn-ghost btn-sm sr-undo" data-srundo="${esc(code)}">↩ Undo check-in</button>`); clearTimeout(resetTimer); resetTimer = setTimeout(() => show('idle', 'Ready for the next guest', 'Point the camera at a ticket QR code'), 9000); }
      }
      scanFeedback('bad', soundOn);
    } finally { busy = false; }
  };
  // Organizer only: undo a ticket check-in with a reason (Door Scanner staff never see this)
  const undoTicket = async (code) => {
    if (staff) return;
    const p = people.find((x) => x.key === 't:' + code);
    const reason = await askUndoReason(p ? p.name : 'This ticket', code);
    if (!reason) return;
    try {
      const r = await api('/api/organizer/checkin/undo', { method: 'POST', body: { code, eventId: ev.id, reason } });
      if (p) Object.assign(p, { checkedIn: false, checkedInAt: null, undoneAt: r.ticket.undo.at, undoneBy: r.ticket.undo.by, undoReason: r.ticket.undo.reason });
      renderList();
      if (lastCode === code) lastCode = '';
      show('warn', 'Check-in undone', r.ticket.buyerName + ' · ' + code + ' can be scanned again');
      addLog('warn', code, 'Check-in undone: ' + reason);
      toast(`↩ ${r.ticket.buyerName} marked as not checked in`);
    } catch (err) { toast(err.message, true); }
  };
  $res.onclick = (e) => { const b = e.target.closest('[data-srundo]'); if (b) { clearTimeout(resetTimer); undoTicket(b.dataset.srundo); } };
  // Staff badges (Staff Badges page): each QR code checks the worker in once; later scans are refused
  const checkBadge = async (code) => {
    if (busy) return;
    busy = true;
    show('idle', 'Checking staff badge…', code);
    try {
      const r = await api('/api/organizer/badges/scan', { method: 'POST', body: { code, eventId: ev.id } });
      show('ok', 'Staff: ' + r.badge.name + ' — ' + r.badge.role, 'Staff badge · ' + code + ' · first scan, now used');
      if (r.badge.photo) { const ic = $res.querySelector('.sr-icon'); ic.classList.add('sr-photo'); ic.innerHTML = `<img src="${esc(r.badge.photo)}" alt="" />`; }
      clearTimeout(resetTimer); resetTimer = setTimeout(() => show('idle', 'Ready for the next guest', 'Point the camera at a ticket QR code'), 5000);
      addLog('ok', code, 'Staff: ' + r.badge.name + ' — ' + r.badge.role);
      scanFeedback('ok', soundOn);
    } catch (e) {
      const offline = !e.status || e.status === 503;
      const used = e.status === 409 && /already used/i.test(e.message);
      const title = offline ? 'No connection' : used ? 'Badge already used' : e.status === 409 ? 'Wrong event for this badge' : e.status === 404 ? 'Not a valid staff badge' : 'Do not admit';
      show(offline ? 'bad' : used ? 'warn' : 'bad', title, offline ? 'This badge was NOT checked. Check your signal and scan again.' : used ? e.message.replace(/^Badge already used\s*/i, 'First scanned ') + ' · ' + code : e.message);
      addLog(offline ? 'bad' : used ? 'warn' : 'bad', code, title);
      scanFeedback('bad', soundOn);
    } finally { busy = false; }
  };
  const onRaw = (raw) => {
    const bcode = badgeCodeIn(raw);
    if (bcode) { if (bcode === lastCode && Date.now() - lastAt < 3500) return; lastCode = bcode; lastAt = Date.now(); checkBadge(bcode); return; }
    const code = ticketCodeIn(raw);
    if (!code) { if (raw && Date.now() - lastAt > 2500) { lastAt = Date.now(); show('bad', 'Not a TicketJunkies ticket', 'This QR code is not a ticket'); scanFeedback('bad', soundOn); } return; }
    if (code === lastCode && Date.now() - lastAt < 3500) return;
    lastCode = code; lastAt = Date.now();
    checkin(code);
  };
  const start = async () => {
    stopScanSession();
    const sess = scanSession = { stop: false, stream: null, lock: null, audio: null };
    try { const AC = window.AudioContext || window.webkitAudioContext; if (AC) { sess.audio = new AC(); sess.audio.resume && sess.audio.resume(); } } catch {}
    const btn = document.getElementById('scanStart');
    if (btn) { btn.disabled = true; btn.textContent = 'Starting camera…'; }
    try {
      const [stream, read] = await Promise.all([openCamera(facing), makeQrReader()]);
      if (sess.stop) { stream.getTracks().forEach((t) => t.stop()); return; }
      sess.stream = stream;
      const video = document.getElementById('scanVideo');
      video.srcObject = stream; video.classList.toggle('mirror', facing === 'user');
      await video.play().catch(() => {});
      document.getElementById('scanIdle').classList.add('hidden');
      try { if (navigator.wakeLock) sess.lock = await navigator.wakeLock.request('screen'); } catch {}
      const tick = async () => {
        if (sess.stop || scanSession !== sess) return;
        if (!busy && video.readyState >= 2) { try { const raw = await read(video); if (raw) onRaw(raw); } catch {} }
        setTimeout(tick, 160);
      };
      tick();
    } catch (e) {
      stopScanSession();
      if (btn) { btn.disabled = false; btn.textContent = '📷 Start scanning'; }
      show('bad', 'Camera not available', e.message + ' You can still type ticket codes below.');
    }
  };
  document.getElementById('scanStart').onclick = start;
  document.getElementById('scanFlip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; if (scanSession && scanSession.stream) start(); else toast(facing === 'user' ? 'Front camera selected' : 'Back camera selected'); };
  document.getElementById('scanSound').onclick = (e) => { soundOn = !soundOn; try { localStorage.setItem('tj_scan_sound', soundOn ? 'on' : 'off'); } catch {} e.target.textContent = soundOn ? '🔊 Sound on' : '🔇 Sound off'; };
  document.getElementById('scanManual').onsubmit = (e) => {
    e.preventDefault();
    const inp = e.target.elements.code; const raw = inp.value.trim();
    if (!raw) return;
    const bcode = badgeCodeIn(raw);
    if (bcode) { inp.value = ''; lastCode = bcode; lastAt = Date.now(); checkBadge(bcode); return; }
    const code = ticketCodeIn(raw) || raw.toUpperCase();
    inp.value = ''; lastCode = code; lastAt = Date.now();
    checkin(code);
  };
}

// ---------- public ticket page (link from text/email) ----------
async function pagePublicTickets(id, key) {
  loading();
  const { order } = await api(`/api/tickets/${encodeURIComponent(id)}?k=${encodeURIComponent(key)}`);
  const ev = order.event || { title: 'Event' };
  $app.innerHTML = `
    <div class="confirm-hero">
      <div class="big">🎟️</div>
      <h1 class="display" style="font-size:2rem">${esc(ev.title)}</h1>
      <p class="muted">${ev.startsAt ? esc(fmtLong(ev.startsAt)) : ''}<br>${esc([ev.venue, ev.address, ev.city].filter(Boolean).join(', '))}</p>
      ${order.status === 'refunded' ? '<div class="error">This order was refunded — these tickets are no longer valid.</div>' : ''}
      ${ev.status === 'cancelled' ? '<div class="error">This event has been cancelled.</div>' : ''}
      <p><strong>${esc(order.buyerName)}</strong> · ${order.tickets.length} ticket${order.tickets.length > 1 ? 's' : ''} · Order ${esc(order.id.slice(-8).toUpperCase())}</p>
      <p class="muted small">Show these QR codes at the door. Each code admits one person.</p>
      ${order.status !== 'refunded' ? `<a class="btn btn-primary" href="${TJ.rest}tickets/${esc(order.id)}/pdf?k=${esc(key)}" download>⬇ Download tickets (PDF)</a>` : ''}
    </div>
    <div class="big-tickets">${order.tickets.map((t) => `
      <div class="big-ticket">
        <div class="tier-name" style="color:var(--orange-d);text-transform:uppercase;font-size:.85rem">${esc(t.tierName)}</div>
        <img loading="lazy" decoding="async" src="${TJ.rest}qr/${esc(t.code)}.svg" alt="QR ${esc(t.code)}" />
        <div class="code">${esc(t.code)}</div>
        ${t.checkedIn ? '<div class="checked">✓ Already checked in</div>' : ''}
      </div>`).join('')}</div>`;
  warmTicketsOffline();
}

// ---------- boot ----------
(async function boot() {
  const y = document.getElementById('year'); if (y) y.textContent = new Date().getFullYear();
  await Promise.all([api('/api/meta').then((m) => { META = m; }, () => {}), api('/api/auth/me').then((r) => { me = r.user; }, () => {})]);
  renderNav();
  tjMountAll(document);
  tjBooted = true;
  registerAppWorker();
  setTimeout(maybeAppBanner, 4000);
})();

// ---------- mobile: label table cells so tables become cards on phones ----------
(function mobileTables() {
  const label = () => {
    document.querySelectorAll('.table-wrap table, .report-section table').forEach((tbl) => {
      const heads = [...tbl.querySelectorAll('thead th')].map((th) => th.textContent.trim());
      if (!heads.length) return;
      tbl.classList.add('mtable');
      tbl.querySelectorAll('tbody tr').forEach((tr) => {
        [...tr.children].forEach((td, i) => { if (!td.hasAttribute('data-label')) td.setAttribute('data-label', heads[i] || ''); });
      });
    });
  };
  let t;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(label, 30); }).observe(document.body, { childList: true, subtree: true });
  label();
})();

// ---------- homepage clock (visitor's own browser time zone) ----------
let homeClockTimer = null;
function startHomeClock(h24) {
  clearInterval(homeClockTimer);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const tick = () => {
    const el = document.getElementById('homeClock');
    if (!el) { clearInterval(homeClockTimer); homeClockTimer = null; return; }
    const now = new Date();
    const parts = new Intl.DateTimeFormat(undefined, { hour: h24 ? '2-digit' : 'numeric', minute: '2-digit', second: '2-digit', ...(h24 ? { hourCycle: 'h23' } : {}) }).formatToParts(now);
    const get = (t) => parts.filter((p) => p.type === t).map((p) => p.value).join('');
    const ampm = get('dayPeriod');
    document.getElementById('hcTime').textContent = `${get('hour')}:${get('minute')}`;
    document.getElementById('hcSec').textContent = ':' + get('second');
    document.getElementById('hcAmpm').textContent = ampm ? ' ' + ampm : '';
    document.getElementById('hcDate').textContent = now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const abbr = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(now).find((p) => p.type === 'timeZoneName')?.value || '';
    const z = document.getElementById('hcZone');
    if (z) { z.textContent = abbr || tz.replace(/_/g, ' '); z.title = 'Your time · ' + tz.replace(/_/g, ' '); }
  };
  tick();
  homeClockTimer = setInterval(tick, 1000);
}


// ---------- Elementor / shortcode widgets ----------
// Each widget prints <div class="tj-root tj-widget" data-tj-widget="..." data-tj-opts='{...}'></div>; this mounts them.
const tjHomeQuery = () => searchValues(new URLSearchParams(location.search));
const tjEventsCache = {};
function tjEvents(params) {
  const p = searchParams(searchValues(params));
  const k = p.toString();
  return (tjEventsCache[k] ||= api('/api/events?' + p).then((r) => r.events));
}
const tjOpts = (el) => { try { return JSON.parse(el.getAttribute('data-tj-opts') || '{}'); } catch { return {}; } };
const tjHomeUrl = (params) => { const s = searchParams(searchValues(params)).toString(); return (TJ.pages.home || TJ.home) + (s ? '?' + s : ''); };
const tjGoSearch = (p) => { if (TJ_EDITING) return; const s = p.toString(); location.href = (TJ.pages.home || TJ.home) + (s ? '?' + s : ''); };

const TJ_WIDGETS = {
  // "TJ Ticket Generator" Elementor widget: every word, point, picture and colour set in Elementor
  ticketgen(el, o) { el.innerHTML = `<div class="tg-wrap">${ticketGenHtml(null, o)}</div>`; if (typeof tjFixLinks === 'function') tjFixLinks(el); },
  // "TJ Seated Events" Elementor widget: seat maps, tables, booths and skyboxes (wording, points and picture set in Elementor)
  seating(el, o) { el.innerHTML = `<div class="seatp-wrap">${seatPromoHtml(null, o)}</div>`; if (typeof tjFixLinks === 'function') tjFixLinks(el); },
  // [tj_flyer_slider] shortcode / "TJ Flyer Slider" Elementor widget
  slider(el, o) { return mountFlyerSlider(el, '', sliderWidgetCfg(o), 'widget'); },
  // Full routed screens (event page, checkout, dashboards, admin …)
  screen(el, o) {
    if (TJ_SCREEN) { el.innerHTML = '<div class="notice">Only one TicketJunkies screen can be used per page.</div>'; return; }
    const key = o.screen || 'home';
    el.classList.add('tj-screen');
    TJ_SCREEN = { el, key, routed: false };
    // Elementor "own sections" for the Complete Homepage / Event Details widgets
    if (o.sections && typeof o.sections === 'object') window.TJ_PAGE_OVERRIDE = o.sections;
    window.addEventListener('hashchange', route);
    route();
  },
  search(el, o) {
    const v = tjHomeQuery();
    el.innerHTML = searchFormHtml(v, o);
    wireSearchForm(el.querySelector('form'), v, tjGoSearch);
  },
  // Look and behaviour come from Admin → Settings → Event categories → Category buttons.
  // o (all optional, from the widget): items [{ cat, label, icon }] = which categories and in which order, allLabel, showAll:false, showIcons, layout (scroll | center, used while the site layout is the default)
  chips(el, o) {
    const sv = tjHomeQuery(); const { category } = sv;
    const own = Array.isArray(o.items) ? o.items.filter((x) => x && x.cat && META.categories.includes(x.cat)) : [];
    const items = own.length ? own : META.categories.map((c) => ({ cat: c }));
    const d = catDisplayNow();
    if (o.showAll === false) d.showAll = false;
    if (o.allLabel) d.allLabel = o.allLabel;
    if (o.showIcons) d.showIcons = true;
    if (d.layout === 'wrap' && o.layout === 'scroll') d.layout = 'row';
    if (d.align === 'left' && o.layout === 'center') d.align = 'center';
    el.innerHTML = catButtonsHtml({ items, active: category || '', hrefFor: (c) => tjHomeUrl({ ...sv, category: c }), display: d });
    catNavAfterRender();
  },
  async map(el, o) {
    const query = o.category ? { q: '', category: o.category } : tjHomeQuery();
    const filtered = searchActive(searchValues(query));
    el.innerHTML = `<div class="area-host"></div><section class="map-section">
      ${o.showTitle === false ? '' : `<div class="section-head"><h2>${esc(filtered ? (o.titleFiltered || '🗺️ These events on the map') : (o.title || pageSection('home', 'map').title))}</h2><span class="muted small tj-map-count">Tap a pin to see the event</span></div>`}
      <div class="events-map" style="${o.height ? `height:${Number(o.height)}px` : ''}"><div class="loading">Loading map…</div></div></section>`;
    // Elementor "TJ Live Event Map": a fixed starting place (name or latitude/longitude) instead of the visitor's area
    const fixedCenter = async () => {
      if (Number.isFinite(parseFloat(o.lat)) && Number.isFinite(parseFloat(o.lng))) return { lat: parseFloat(o.lat), lng: parseFloat(o.lng) };
      if (o.place) { try { const p = await TJGeo.findPlace(String(o.place)); if (p) return { lat: p.lat, lng: p.lng }; } catch {} }
      return null;
    };
    const mapEl = el.querySelector('.events-map');
    try {
      const sv = searchValues(query);
      const [all, area] = await Promise.all([tjEvents(query), TJArea.current()]);
      const { events, searched } = await TJArea.filter(all, sv);
      TJArea.fillBar({ ...area, searched });
      const where = area.place && area.scope !== 'all' && !searched ? ' in ' + TJArea.label(area.scope, area.place) : '';
      const pinned = events.filter((e) => Number.isFinite(e.lat));
      const c = el.querySelector('.tj-map-count');
      if (c) c.textContent = pinned.length ? `${pinned.length} event${pinned.length === 1 ? '' : 's'}${where} · tap a pin to see the event` : `No mapped events${where} yet`;
      const fc = o.centerMode === 'fixed' ? await fixedCenter() : null;
      await TJGeo.eventsMap(mapEl, events, { googleKey: META.maps?.googleMapsKey, center: fc || await TJArea.center(), allEvents: all,
        zoom: Number(o.zoom) || 0, fit: o.fit !== false, type: o.mapType || '', showTypes: o.showTypes, showSearch: o.showSearch, pinColor: o.pinColor || '' });
    } catch { mapEl.innerHTML = '<div class="empty" style="box-shadow:none">Map could not be loaded right now.</div>'; }
  },
  async grid(el, o) {
    const query = o.category ? { q: '', category: o.category } : tjHomeQuery();
    const filtered = !o.category && searchActive(searchValues(query));
    el.innerHTML = `<div class="area-host"></div>${o.showTitle === false ? '' : `<div class="section-head ev-head"><h2>${esc(filtered ? (o.titleFiltered || 'Search results') : (o.title || pageSection('home', 'events').title))}</h2><div class="ev-head-r">${o.showCount === false ? '' : '<span class="muted small tj-count"></span>'}${o.styleSwitch === false ? '' : evStyleHtml()}</div></div>`}
      <div class="grid ev-view-${o.styleSwitch === false ? (o.view || 'grid') : evStyle()}${(Array.isArray(o.hide) ? o.hide : []).map((k) => ' tj-hide-' + String(k).replace(/[^a-z]/g, '')).join('')}"${o.columns ? ` data-cols="${Number(o.columns)}"` : ''}><div class="loading">Loading events…</div></div>`;
    { const g = el.querySelector('.grid'); setEvStyle(g, o.styleSwitch === false ? (o.view || 'grid') : evStyle()); wireEvStyle(el, g); }
    // Ticket Generator right under the events (once per page)
    if (o.ticketgen !== false && !document.querySelector('.tg-wrap, [data-tj-widget="ticketgen"]')) {
      const tw = document.createElement('div'); tw.className = 'tg-wrap'; tw.innerHTML = ticketGenHtml(); el.appendChild(tw);
      if (typeof tjFixLinks === 'function') tjFixLinks(tw);
    }
    // Flyer slider underneath the events (Admin → Settings → Flyer slider). Skipped if this page already has a slider widget/shortcode.
    if (o.slider !== false && !document.querySelector('[data-tj-widget="slider"]')) {
      const sw = document.createElement('div'); sw.className = 'fs-wrap'; el.appendChild(sw);
      mountFlyerSlider(sw);
    }
    // Expired events underneath (once per page)
    if (o.past !== false && !document.querySelector('.pe-wrap')) {
      const pw = document.createElement('div'); pw.className = 'pe-wrap'; el.appendChild(pw);
      mountPastEvents(pw, o.pastTitle);
    }
    // Venues underneath (once per page)
    if (o.venues !== false && !document.querySelector('.vn-wrap')) {
      const vw = document.createElement('div'); vw.className = 'vn-wrap'; el.appendChild(vw);
      mountVenues(vw, o.venuesTitle);
    }
    // Popular cities underneath (once per page)
    if (o.cities !== false && !document.querySelector('.ct-wrap')) {
      const cw = document.createElement('div'); cw.className = 'ct-wrap'; el.appendChild(cw);
      mountCities(cw, o.citiesTitle);
    }
    try {
      const sv = searchValues(query);
      const [all, area] = await Promise.all([tjEvents(query), TJArea.current()]);
      let { events, searched } = await TJArea.filter(all, sv);
      TJArea.fillBar({ ...area, searched });
      const where = area.place && area.scope !== 'all' && !searched ? ' in ' + TJArea.label(area.scope, area.place) : '';
      if (o.sort) events = tjSortEvents(events, o.sort);
      if (o.limit) events = events.slice(0, Number(o.limit));
      const c = el.querySelector('.tj-count'); if (c) c.textContent = `${events.length} event${events.length === 1 ? '' : 's'}${where}`;
      // Elementor "TJ Event Grid": events per page with a "Show more" button
      const per = Number(o.perPage) > 0 ? Number(o.perPage) : 0;
      let shown = per && per < events.length ? per : events.length;
      const g = el.querySelector('.grid');
      g.innerHTML = events.length ? events.slice(0, shown).map((e) => card(e, o)).join('')
        : all.length && where ? TJArea.emptyHtml(area)
        : `<div class="empty" style="grid-column:1/-1"><div class="big">🔍</div><h3>${esc(o.emptyTitle || 'No events found')}</h3><p class="muted">${esc(o.emptyText || 'Try another search or category.')}</p></div>`;
      const oldMore = el.querySelector(':scope > .ev-more'); if (oldMore) oldMore.remove();
      if (shown < events.length) {
        const more = document.createElement('div'); more.className = 'ev-more';
        more.innerHTML = `<button type="button" class="btn btn-ghost ev-more-btn">${esc(o.moreText || 'Show more events')}</button>`;
        g.after(more);
        more.querySelector('button').onclick = () => {
          const next = events.slice(shown, shown + per); shown += next.length;
          g.insertAdjacentHTML('beforeend', next.map((e) => card(e, o)).join(''));
          if (typeof tjFixLinks === 'function') tjFixLinks(g);
          if (shown >= events.length) more.remove();
        };
      }
    } catch (e) { el.querySelector('.grid').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
  },
  weather(el, o) {
    el.innerHTML = infoBarHtml(o);
    const bar = el.querySelector('.info-bar');
    if (bar) { bar.classList.toggle('tj-ib-nosec', o.showSeconds === false); bar.classList.toggle('tj-ib-nodate', o.showDate === false); bar.classList.toggle('tj-ib-nozone', o.showZone === false); }
    // A fixed place set in the widget wins (latitude/longitude, or just a town name that is looked up); otherwise the weather follows the visitor's location
    const fixed = o.place && o.lat && o.lng ? Promise.resolve({ name: o.place, lat: Number(o.lat), lng: Number(o.lng) })
      : o.place && o.fixedPlace ? TJGeo.findPlace(String(o.place)).then((p) => (p ? { name: String(o.place), lat: p.lat, lng: p.lng } : TJArea.weatherPlace())).catch(() => TJArea.weatherPlace()) : null;
    if (o.showWeather !== false) (fixed || TJArea.weatherPlace()).then((pl) => { const w = el.querySelector('#homeWx'); if (pl && w) TJGeo.homeWeather(w, pl, o); });
    if (o.showClock !== false) startHomeClock(o.clock24 === true);
  },
  // Slim clock & weather bar above the orange & blue "Get your ticket fix." box (search inside)
  hero(el, o) {
    const sv = tjHomeQuery();
    const bar = infoBarHtml(o);
    const cta = o.showCta === false ? '' : (me?.role === 'organizer'
      ? '<a class="btn btn-green" href="#/create">+ Create an event</a>'
      : `<span>${esc(o.ctaText || 'Hosting an event?')}</span><a class="link" href="#/register?role=organizer">${esc(o.ctaLink || 'Become an organizer →')}</a>`);
    el.innerHTML = `${bar}<section class="hero tj-hero no-side">
      <h1 class="display">${esc(o.title || 'Get your ticket fix.')}</h1>
      ${o.subtitle === '' ? '' : `<p>${esc(o.subtitle || 'Discover the hottest parties, concerts, comedy shows and festivals — or launch your own event and start selling tickets in minutes.')}</p>`}
      ${searchFormHtml(sv, o)}
      ${cta ? `<div class="hero-cta">${cta}</div>` : ''}
    </section>`;
    wireSearchForm(el.querySelector('form.search-adv'), sv, tjGoSearch);
    if (o.carousel !== false) mountHeroBg(el.querySelector('section.hero'));
    if (o.showWeather !== false) TJArea.weatherPlace().then((pl) => { const w = el.querySelector('#homeWx'); if (pl && w) TJGeo.homeWeather(w, pl); });
    if (o.showClock !== false) startHomeClock();
  },
  // Month calendar with event days highlighted
  calendar(el, o) {
    el.innerHTML = calendarHtml(o);
    mountCalendar(el.querySelector('.cal-section'));
  },
  // [ticketjunkies widget="past" title="Expired Events"] / "TJ Expired Events" Elementor widget
  past(el, o) {
    el.innerHTML = '<div class="pe-wrap"></div>';
    mountPastEvents(el.firstChild, o.title, o.count);
  },
  // [ticketjunkies widget="venues" title="Venues"] / "TJ Venues" Elementor widget
  venues(el, o) {
    el.innerHTML = '<div class="vn-wrap"></div>';
    mountVenues(el.firstChild, o.title);
  },
  // [ticketjunkies widget="cities" title="Popular Cities"] / "TJ Popular Cities" Elementor widget
  cities(el, o) {
    el.innerHTML = '<div class="ct-wrap"></div>';
    mountCities(el.firstChild, o.title);
  },
  // [ticketjunkies widget="promo"] / "TJ Sell Tickets Band" Elementor widget (hidden from organizers)
  promo(el, o) {
    if (me?.role === 'organizer' && o.hideForOrganizers !== false) { el.innerHTML = ''; return; }
    const s = pageSection('home', 'promo');
    el.innerHTML = `<section class="promo-band">
      <div><h2 class="display">${esc(o.title || s.title)}</h2><p class="muted" style="margin:0">${esc(o.text || s.text)}</p></div>
      <a class="btn btn-primary" href="#/register?role=organizer">${esc(o.button || s.button)}</a>
    </section>`;
  },
  cta(el, o) {
    if (me?.role === 'organizer' && o.hideForOrganizers !== false) { el.innerHTML = '<a class="btn btn-green" href="#/create">+ Create an event</a>'; return; }
    el.innerHTML = `<div class="hero-cta"><span>${esc(o.text || 'Hosting an event?')}</span><a class="link" href="#/register?role=organizer">${esc(o.link || 'Become an organizer →')}</a></div>`;
  },
};

// A page with the separate search + weather blocks but no hero box gets the
// orange & blue "Get your ticket fix." box back automatically (search, weather and
// clock move inside it). Turn off with: add_filter('tj_auto_hero', '__return_false');
function tjAutoHero(root) {
  if (!window.TJ_CONFIG || TJ_CONFIG.autoHero === false || !root.querySelectorAll) return;
  if (document.querySelector('[data-tj-widget="hero"], .tj-hero-box')) return;
  const search = root.querySelector('[data-tj-widget="search"]:not([data-tj-mounted])');
  if (!search) return;
  const weather = [...root.querySelectorAll('[data-tj-widget="weather"]:not([data-tj-mounted])')];
  const so = tjOpts(search);
  search.setAttribute('data-tj-widget', 'hero');
  search.setAttribute('data-tj-opts', JSON.stringify({ placeholder: so.placeholder, button: so.button, showWeather: weather.length ? undefined : false, showClock: weather.length ? undefined : false }));
  for (const w of weather) {
    w.dataset.tjMounted = '1'; w.style.display = 'none'; w.innerHTML = '';
    const br = w.nextSibling; if (br && br.nodeName === 'BR') br.remove();
  }
}

// Pages that have the events map but no calendar get the "Calendar of events" right under the map.
// Turn off with: add_filter('tj_auto_calendar', '__return_false');
function tjAutoCalendar(root) {
  if (!window.TJ_CONFIG || TJ_CONFIG.autoCalendar === false || !root.querySelectorAll) return;
  if (document.querySelector('[data-tj-widget="calendar"], .cal-section')) return;
  const map = root.querySelector('[data-tj-widget="map"]:not([data-tj-mounted])');
  if (!map) return;
  const cal = document.createElement('div');
  cal.className = 'tj-root tj-widget';
  cal.setAttribute('data-tj-widget', 'calendar');
  cal.setAttribute('data-tj-opts', '{}');
  map.parentNode.insertBefore(cal, map.nextSibling);
}

// The visitor picked another area (or shared their exact location): redraw the weather, map, events and calendar
function tjAreaChanged() {
  document.querySelectorAll('[data-tj-widget]').forEach((el) => {
    const t = el.dataset.tjWidget;
    if (!el.dataset.tjMounted) return;
    if (t === 'map' || t === 'grid' || t === 'calendar') { try { const r = TJ_WIDGETS[t](el, tjOpts(el)); if (r && r.catch) r.catch(() => {}); } catch {} }
  });
  const w = document.getElementById('homeWx');
  if (w) TJArea.weatherPlace().then((pl) => { if (pl) TJGeo.homeWeather(w, pl); });
  if (TJ_SCREEN && TJ_SCREEN.key === 'home' && !parseHash().parts[0]) route();
}

function tjMountAll(root) {
  tjAutoHero(root);
  tjAutoCalendar(root);
  const els = [...(root.querySelectorAll ? root.querySelectorAll('[data-tj-widget]') : [])];
  // screens first so links on the same page are recognised
  els.sort((a, b) => (a.dataset.tjWidget === 'screen' ? -1 : 0) - (b.dataset.tjWidget === 'screen' ? -1 : 0));
  for (const el of els) {
    if (el.dataset.tjMounted) continue;
    el.dataset.tjMounted = '1';
    const fn = TJ_WIDGETS[el.dataset.tjWidget];
    if (!fn) continue;
    try { const r = fn(el, tjOpts(el)); if (r && r.catch) r.catch((e) => { el.innerHTML = `<div class="error">${esc(e.message)}</div>`; }); }
    catch (e) { el.innerHTML = `<div class="error">${esc(e.message)}</div>`; }
  }
  tjArrangeHome();
  tjHeroBoxes(root);
  tjFixLinks(document);
}
// Elementor home pages: the orange & blue box (container with the CSS class tj-hero-box) gets the hero carousel too.
function tjHeroBoxes(root) {
  const boxes = root.querySelectorAll ? [...root.querySelectorAll('.tj-hero-box')] : [];
  if (root.classList && root.classList.contains('tj-hero-box')) boxes.push(root);
  for (const b of boxes) {
    if (b.closest('.tj-root') || b.querySelector('[data-tj-widget="hero"]')) continue;
    // a picture chosen in Elementor (Style → Background → Image) is used instead of the Admin Panel → Hero carousel,
    // with a soft tint so the white text stays readable (Elementor's Box Shadow / Background Overlay settings can change it)
    const img = /url\(/.test(getComputedStyle(b).backgroundImage || '');
    b.classList.toggle('tj-hero-img', img);
    if (b.dataset.tjHero || img) continue;
    b.dataset.tjHero = '1';
    mountHeroBg(b);
  }
}

// Home page built from separate Elementor widgets: Admin → Settings → Page sections can hide, retitle and
// reorder them too (only once those settings have been saved, and never inside the Elementor editor).
function tjArrangeHome() {
  if (TJ_EDITING || !TJ.isFront || TJ_SCREEN || !(META.pages && Array.isArray(META.pages.home) && META.pages.home.length)) return;
  if (document.querySelector('[class*="elementor-widget-tje_"]')) return; // laid out with the Ticket Junkies Elementor Widgets: Elementor decides
  const grid = document.querySelector('[data-tj-widget="grid"]');
  const gridEl = grid && grid.closest('.elementor-element');
  const P = gridEl && gridEl.parentElement;
  if (!P || P.dataset.tjArranged) return;
  P.dataset.tjArranged = '1';
  const unit = (el) => { while (el && el.parentElement !== P) el = el.parentElement; return el || null; };
  // the slider / expired events the grid adds underneath become their own blocks so they can move too
  const lift = (sel) => {
    const w = grid.querySelector(':scope > ' + sel); if (!w) return null;
    const box = document.createElement('div'); box.className = 'tj-root tj-widget tj-lifted'; box.appendChild(w);
    gridEl.after(box);
    new MutationObserver(() => { if (!box.firstElementChild) box.remove(); }).observe(box, { childList: true });
    return box;
  };
  const liftedCities = lift('.ct-wrap'), liftedVenues = lift('.vn-wrap'), liftedPast = lift('.pe-wrap'), liftedSlider = lift('.fs-wrap'), liftedTg = lift('.tg-wrap');
  const q = (sel) => unit(document.querySelector(sel));
  const promo = q('[data-tj-widget="promo"]') || [...P.children].find((c) => c.querySelector('a.elementor-button[href*="role=organizer"]')) || null;
  const units = {
    bar: q('[data-tj-widget="weather"]'), hero: q('[data-tj-widget="hero"]') || q('[data-tj-widget="search"]'), chips: q('[data-tj-widget="chips"]'),
    map: q('[data-tj-widget="map"]'), calendar: q('[data-tj-widget="calendar"]'), events: gridEl, ticketgen: q('[data-tj-widget="ticketgen"]') || liftedTg, seating: q('[data-tj-widget="seating"]'),
    slider: q('[data-tj-widget="slider"]') || liftedSlider, past: q('[data-tj-widget="past"]') || liftedPast, venues: q('[data-tj-widget="venues"]') || liftedVenues, cities: q('[data-tj-widget="cities"]') || liftedCities, promo,
  };
  const saved = (k) => META.pages.home.find((s) => s.k === k) || {};
  const defs = (k) => PAGE_SECTIONS.home.find((d) => d.k === k);
  const changed = (k, f) => { const v = saved(k)[f]; return typeof v === 'string' && v.trim() && v !== defs(k)[f] ? v : ''; };
  // wording typed in the settings replaces the Elementor heading / text / button of the big box and the band
  for (const k of ['hero', 'promo']) {
    const u = units[k]; if (!u || u.querySelector('[data-tj-widget="hero"]')) continue;
    const h = u.querySelector('.elementor-heading-title'), t = u.querySelector('.elementor-widget-text-editor .elementor-widget-container, .elementor-widget-text-editor'), b = u.querySelector('.elementor-button-text');
    if (h && changed(k, 'title')) h.textContent = changed(k, 'title');
    if (t && changed(k, 'text')) t.innerHTML = `<p>${esc(changed(k, 'text'))}</p>`;
    if (b && changed(k, 'button')) b.textContent = changed(k, 'button');
  }
  const secs = pageSections('home');
  const list = secs.map((s) => ({ s, u: units[s.k] })).filter((x) => x.u && x.u.parentElement === P);
  for (const { s, u } of list) u.style.display = s.on ? '' : 'none';
  // put the blocks into the chosen order, using the places they already take on the page (other Elementor blocks stay put)
  const slots = list.map((x) => x.u).sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1)).map((u) => { const m = document.createComment('tj'); P.insertBefore(m, u); return m; });
  list.forEach(({ u }, i) => slots[i].replaceWith(u));
}
// Elementor editor: re-mount widgets when they are (re)rendered in the preview
window.addEventListener('elementor/frontend/init', () => {
  if (!window.elementorFrontend || !elementorFrontend.hooks) return;
  elementorFrontend.hooks.addAction('frontend/element_ready/global', ($scope) => {
    const node = $scope && $scope[0];
    // only in the Elementor editor: on the live site Elementor also announces every block once when the page opens
    if (!node || !tjBooted || !TJ_EDITING) return;
    node.querySelectorAll('[data-tj-widget]').forEach((el) => {
      if (el.dataset.tjWidget === 'screen' && TJ_SCREEN && TJ_SCREEN.el !== el) { TJ_SCREEN = null; }
      delete el.dataset.tjMounted;
    });
    tjMountAll(node);
  });
});

// "Forgot your password?" link under the log-in form (uses WordPress's own reset email)
(function () {
  const add = () => {
    const f = document.getElementById('loginForm');
    if (!f || f.dataset.tjLost || f.querySelector('.forgot-link') || !(window.TJ_CONFIG && TJ_CONFIG.lostPassword)) return;
    f.dataset.tjLost = '1';
    const p = document.createElement('p');
    p.className = 'muted small';
    p.style.cssText = 'text-align:center;margin:12px 0 0';
    p.innerHTML = '<a href="' + TJ_CONFIG.lostPassword + '">Forgot your password?</a>';
    f.appendChild(p);
  };
  new MutationObserver(add).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', add);
})();
