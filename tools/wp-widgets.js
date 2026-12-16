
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
  slider(el, o) {
    if (document.body.classList.contains('home') && !document.getElementById('homeOrgs')) { const oc = document.createElement('div'); oc.id = 'homeOrgs'; oc.className = 'oc-wrap tj-root'; el.parentNode.insertBefore(oc, el); mountOrgCarousel(oc); }
    return mountFlyerSlider(el, '', sliderWidgetCfg(o), 'widget');
  },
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
  // [ticketjunkies widget="town"] / "TJ What's Happening in Your Town" Elementor widget (v3.0.37)
  town(el) {
    el.innerHTML = '<div class="tw-wrap"></div>';
    mountTown(el.firstChild);
  },
  // [ticketjunkies widget="sponsors" title="Our Sponsors"] / "TJ Sponsors" Elementor widget (v3.0.31)
  sponsors(el, o) {
    el.innerHTML = '<div class="sp-wrap"></div>';
    mountSponsors(el.firstChild, o.title || pageSection('home', 'sponsors').title);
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
    map: q('[data-tj-widget="map"]'), calendar: q('[data-tj-widget="calendar"]'), sponsors: q('[data-tj-widget="sponsors"]'), events: gridEl, ticketgen: q('[data-tj-widget="ticketgen"]') || liftedTg, town: q('[data-tj-widget="town"]'), seating: q('[data-tj-widget="seating"]'),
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
