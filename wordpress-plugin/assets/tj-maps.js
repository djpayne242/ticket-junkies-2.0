// TicketJunkies — maps (Google Maps / OpenStreetMap) and weather widgets
'use strict';

const TJGeo = (() => {
  const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CAT = {
    'Music': ['#376eb8', '🎵'], 'Nightlife': ['#6d28d9', '🪩'], 'Comedy': ['#eb742a', '🎤'], 'Food & Drink': ['#c0392b', '🍹'],
    'Sports': ['#1d7a46', '🏆'], 'Arts': ['#9b2c6e', '🎨'], 'Business': ['#1b2a41', '💼'], 'Community': ['#3e7f22', '🥁'],
  };
  const catOf = (c) => { const s = typeof META !== 'undefined' && META && META.categoryStyles && META.categoryStyles[c]; return s ? [s[0], s[2]] : CAT[c] || ['#eb742a', '🎟️']; };

  // ---------- script loaders ----------
  const once = {};
  function loadLeaflet() {
    return (once.leaflet ||= new Promise((resolve, reject) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(css);
      const s = document.createElement('script');
      s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      s.onload = () => resolve(window.L); s.onerror = () => reject(new Error('Map library failed to load'));
      document.head.appendChild(s);
    }));
  }
  function loadGoogle(key) {
    return (once.google ||= new Promise((resolve, reject) => {
      window.__tjGmapsReady = () => resolve(window.google.maps);
      window.gm_authFailure = () => { console.warn('Google Maps key rejected — falling back to OpenStreetMap'); };
      const s = document.createElement('script');
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&callback=__tjGmapsReady&loading=async`;
      s.async = true; s.onerror = () => reject(new Error('Google Maps failed to load'));
      document.head.appendChild(s);
    }));
  }

  // ---------- shared bits ----------
  const fmtWhen = (iso) => new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  function priceLabel(ev) {
    const open = ev.tiers.filter((t) => t.remaining > 0);
    if (!open.length) return 'Sold out';
    const min = Math.min(...open.map((t) => t.price));
    return min === 0 ? 'Free' : 'From $' + min.toFixed(2);
  }
  const popupHtml = (ev) => `
    <a class="map-pop" href="#/event/${escH(ev.id)}">
      ${ev.imageUrl ? `<span class="map-pop-img" style="background-image:url(&quot;${escH(ev.imageUrl)}&quot;)"></span>` : `<span class="map-pop-img" style="background:${catOf(ev.category)[0]}"><b>${catOf(ev.category)[1]}</b></span>`}
      <span class="map-pop-body">
        <span class="map-pop-date">${escH(fmtWhen(ev.startsAt))}</span>
        <strong>${escH(ev.title)}</strong>
        <span class="map-pop-venue">📍 ${escH(ev.venue)}</span>
        <span class="map-pop-foot"><span>${escH(priceLabel(ev))}</span><span class="map-pop-cta">View event →</span></span>
      </span>
    </a>`;

  // Events at the exact same spot are fanned out slightly so every pin is clickable.
  function spread(events) {
    const groups = new Map();
    for (const e of events) {
      const k = `${e.lat.toFixed(5)},${e.lng.toFixed(5)}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    }
    const out = [];
    for (const list of groups.values()) {
      list.forEach((e, i) => {
        if (list.length === 1) return out.push({ ev: e, lat: e.lat, lng: e.lng });
        const ang = (2 * Math.PI * i) / list.length, r = 0.00035 * (1 + Math.floor(i / 8));
        out.push({ ev: e, lat: e.lat + r * Math.sin(ang), lng: e.lng + r * Math.cos(ang) / Math.cos((e.lat * Math.PI) / 180) });
      });
    }
    return out;
  }

  // ---------- front-page map of all live events ----------
  // Road / Satellite / Hybrid / Terrain views (the visitor's choice is remembered) and a search box for events or places.
  const MAP_TYPES = [['road', 'Road'], ['satellite', 'Satellite'], ['hybrid', 'Hybrid'], ['terrain', 'Terrain']];
  const MAP_TYPE_KEY = 'tj_map_type';
  const normT = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const evText = (e) => ' ' + normT([e.title, e.venue, e.city, e.address, e.category, e.organizer, e.organizerName, ...(Array.isArray(e.organizers) ? e.organizers : []), ...(Array.isArray(e.extraVenues) ? e.extraVenues.map((v) => (v && v.name) || v) : [])].join(' ')) + ' ';
  const kmBetween = (a, b) => { const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r; const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
  async function findPlace(q) {
    const home = typeof META !== 'undefined' && META && META.maps && META.maps.country ? String(META.maps.country) : '';
    if (home && !normT(q).includes(normT(home))) { const hit = await findPlace1(q + ', ' + home); if (hit) return hit; }
    return findPlace1(q, true); // anywhere else: towns, islands and regions only, not shops or clubs with that name
  }
  async function findPlace1(q, placesOnly) {
    try {
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const t = ctl ? setTimeout(() => ctl.abort(), 7000) : 0;
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=en&q=${encodeURIComponent(q)}`, { credentials: 'omit', signal: ctl ? ctl.signal : undefined }).finally(() => clearTimeout(t));
      const h = r.ok ? (await r.json())[0] : null;
      if (!h || (placesOnly && !['place', 'boundary', 'natural'].includes(h.category))) return null;
      const kind = h.addresstype || h.type || '';
      const zoom = kind === 'country' ? 6 : ['state', 'region', 'island', 'archipelago'].includes(kind) ? 9 : ['city', 'town', 'municipality', 'county'].includes(kind) ? 12 : 14;
      return { name: String(h.display_name || q).split(',').slice(0, 2).join(','), lat: Number(h.lat), lng: Number(h.lon), zoom };
    } catch { return null; }
  }
  // Optional (Elementor "TJ Live Event Map"): zoom (start zoom / closest zoom when fitting), fit (false = keep the start zoom),
  // type (road | satellite | hybrid | terrain), showTypes, showSearch, pinColor
  async function eventsMap(el, events, { googleKey, center, allEvents, ...mo }) {
    const pool = Array.isArray(allEvents) && allEvents.length ? allEvents : events;
    const pinsOf = (list) => spread(list.filter((e) => Number.isFinite(e.lat) && Number.isFinite(e.lng)));
    const fitAll = mo.fit !== false;
    let type = 'road';
    if (MAP_TYPES.some(([k]) => k === mo.type)) type = mo.type;
    else try { const t = localStorage.getItem(MAP_TYPE_KEY); if (MAP_TYPES.some(([k]) => k === t)) type = t; } catch {}
    el.innerHTML = `<form class="em-search" role="search" novalidate${mo.showSearch === false ? ' style="display:none"' : ''}>
        <input type="search" class="em-q" placeholder="Search events, venues or places…" aria-label="Search the map for events" maxlength="80" autocomplete="off" />
        <button type="button" class="em-clear" aria-label="Clear the search" hidden>✕</button>
        <button type="button" class="em-fbtn" aria-expanded="false" aria-label="Filters" title="Filters">⚙️<span class="em-fcount" hidden></span></button>
        <button type="submit" class="em-go">🔍 <span>Search</span></button>
      </form>
      <div class="em-fpanel" hidden>
        <label><span>Price</span><select class="em-price"><option value="">Any price</option>${(typeof PRICE_OPTS !== 'undefined' ? PRICE_OPTS : []).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <label><span>Category</span><select class="em-cat"><option value="">All categories</option>${[...new Set(pool.map((e) => e.category).filter(Boolean))].sort().map((c) => `<option>${escH(c)}</option>`).join('')}</select></label>
        <button type="button" class="em-freset">Clear filters</button>
      </div>
      <div class="em-types" role="group" aria-label="Map view"${mo.showTypes === false ? ' style="display:none"' : ''}>${MAP_TYPES.map(([k, l]) => `<button type="button" class="em-type" data-type="${k}" aria-pressed="false">${l}</button>`).join('')}</div>
      <div class="em-msg" role="status" hidden></div>
      <div class="em-canvas"></div>`;
    const canvas = el.querySelector('.em-canvas');
    let ctl = null;
    if (googleKey) {
      try { ctl = await googleEventsMap(canvas, center, googleKey, mo); }
      catch (e) { console.warn(e); canvas.innerHTML = ''; }
    }
    if (!ctl) ctl = await leafletEventsMap(canvas, center, mo);
    const typeBtns = [...el.querySelectorAll('.em-type')];
    const markType = () => typeBtns.forEach((b) => { const on = b.dataset.type === type; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    ctl.setType(type); markType();
    typeBtns.forEach((b) => { b.onclick = () => { type = b.dataset.type; try { localStorage.setItem(MAP_TYPE_KEY, type); } catch {} ctl.setType(type); markType(); }; });
    ctl.show(pinsOf(events), fitAll);
    // search
    const form = el.querySelector('.em-search'), input = el.querySelector('.em-q'), clear = el.querySelector('.em-clear'), go = el.querySelector('.em-go'), msg = el.querySelector('.em-msg');
    const say = (html) => { msg.hidden = !html; msg.innerHTML = html || ''; };
    let seq = 0;
    // v3.0.16: ⚙️ filters (price, category) apply to the pins and to searches
    const fbtn = el.querySelector('.em-fbtn'), fpanel = el.querySelector('.em-fpanel'), fPrice = el.querySelector('.em-price'), fCat = el.querySelector('.em-cat'), fCount = el.querySelector('.em-fcount');
    const flt = (list) => list.filter((e) => (!fCat.value || e.category === fCat.value) && (typeof priceMatch !== 'function' || priceMatch(e, fPrice.value)));
    const fN = () => (fPrice.value ? 1 : 0) + (fCat.value ? 1 : 0);
    fbtn.onclick = () => { fpanel.hidden = !fpanel.hidden; fbtn.setAttribute('aria-expanded', String(!fpanel.hidden)); };
    const refilter = () => {
      const n = fN(); fCount.hidden = !n; fCount.textContent = n || ''; fbtn.classList.toggle('on', !!n);
      if (input.value.trim()) { form.requestSubmit ? form.requestSubmit() : form.onsubmit(new Event('submit')); return; }
      const shown = flt(events); ctl.show(pinsOf(shown), fitAll);
      say(n ? `<b>${shown.length}</b> event${shown.length === 1 ? '' : 's'} match your filters${[fPrice.value ? fPrice.options[fPrice.selectedIndex].text : '', fCat.value].filter(Boolean).map((x) => ' · ' + escH(x)).join('')}` : '');
    };
    fPrice.onchange = refilter; fCat.onchange = refilter;
    el.querySelector('.em-freset').onclick = () => { fPrice.value = ''; fCat.value = ''; refilter(); };
    const reset = () => { seq++; input.value = ''; clear.hidden = true; go.disabled = false; say(''); ctl.show(pinsOf(flt(events)), fitAll); if (fN()) refilter(); };
    clear.onclick = () => { reset(); input.focus(); };
    input.addEventListener('input', () => { clear.hidden = !input.value; if (!input.value) reset(); });
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const q = input.value.trim().slice(0, 80);
      if (!q) { reset(); return; }
      const my = ++seq;
      clear.hidden = false;
      const words = normT(q).split(' ').filter(Boolean);
      const hits = flt(pool).filter((e) => { const t = evText(e); return words.every((w) => t.includes(' ' + w) || (w.length > 3 && t.includes(w))); });
      const pinned = pinsOf(hits);
      const s = (n) => (n === 1 ? '' : 's');
      if (pinned.length) {
        ctl.show(pinned, true);
        say(`<b>${hits.length}</b> event${s(hits.length)} match “${escH(q)}”${hits.length > pinned.length ? ` · ${hits.length - pinned.length} without a map pin` : ''}`);
        return;
      }
      if (hits.length) { ctl.show([], false); say(`${hits.length} event${s(hits.length)} match “${escH(q)}”, but ${hits.length === 1 ? 'it has' : 'they have'} no map pin yet.`); return; }
      // No event matches: treat it as a place (town, island, area) and show the events around it
      say('Looking for that place…'); go.disabled = true;
      const place = await findPlace(q);
      if (my !== seq) return;
      go.disabled = false;
      if (!place) { say(`Nothing found for “${escH(q)}”. Try an event name, venue, category or town.`); return; }
      const all = pinsOf(pool);
      ctl.show(all, false);
      ctl.goTo(place.lat, place.lng, place.zoom);
      const near = all.filter((p) => kmBetween(p, place) <= (place.zoom <= 9 ? 250 : 40)).length;
      say(`No events named “${escH(q)}”. Showing <b>${escH(place.name)}</b> · ${near ? `${near} event${s(near)} nearby` : 'no events there yet'}`);
    };
    return ctl.map;
  }

  async function leafletEventsMap(canvas, center, mo = {}) {
    const L = await loadLeaflet();
    const z0 = Number(mo.zoom) > 0 ? Number(mo.zoom) : 12;
    const map = L.map(canvas, { scrollWheelZoom: false, zoomControl: false }).setView([center.lat, center.lng], z0);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    const esri = (p) => `https://server.arcgisonline.com/ArcGIS/rest/services/${p}/MapServer/tile/{z}/{y}/{x}`;
    const esriAttr = 'Imagery &copy; Esri, Maxar, Earthstar Geographics';
    const LAYERS = {
      road: () => [L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' })],
      satellite: () => [L.tileLayer(esri('World_Imagery'), { maxZoom: 19, attribution: esriAttr })],
      hybrid: () => [L.tileLayer(esri('World_Imagery'), { maxZoom: 19, attribution: esriAttr }), L.tileLayer(esri('Reference/World_Transportation'), { maxZoom: 19 }), L.tileLayer(esri('Reference/World_Boundaries_and_Places'), { maxZoom: 19, attribution: 'Labels &copy; Esri' })],
      terrain: () => [L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: 'Map data &copy; OpenStreetMap contributors, SRTM · Style &copy; OpenTopoMap (CC-BY-SA)' })],
    };
    let base = [];
    const group = L.featureGroup().addTo(map);
    canvas.addEventListener('click', () => map.scrollWheelZoom.enable(), { once: true });
    setTimeout(() => map.invalidateSize(), 50);
    return {
      map,
      setType(t) {
        base.forEach((l) => map.removeLayer(l));
        base = (LAYERS[t] || LAYERS.road)();
        base.forEach((l, i) => l.addTo(map).setZIndex(i + 1));
        map.setMaxZoom(t === 'terrain' ? 17 : 19);
      },
      show(pts, fit) {
        group.clearLayers();
        for (const { ev, lat, lng } of pts) {
          const [c0, icon] = catOf(ev.category);
          const color = mo.pinColor || c0;
          L.marker([lat, lng], {
            title: ev.title, riseOnHover: true,
            icon: L.divIcon({ className: 'tj-pin-wrap', html: `<div class="tj-pin" style="--c:${color}"><span>${icon}</span></div>`, iconSize: [40, 48], iconAnchor: [20, 46], popupAnchor: [0, -42] }),
          }).addTo(group).bindPopup(popupHtml(ev), { minWidth: 260, maxWidth: 280, className: 'tj-popup', autoPanPaddingTopLeft: [16, 120], autoPanPaddingBottomRight: [16, 50] });
        }
        if (fit && pts.length) map.fitBounds(group.getBounds().pad(0.25), { maxZoom: Number(mo.zoom) > 0 ? Math.max(Number(mo.zoom), 3) : 15 });
      },
      goTo(lat, lng, zoom) { map.setView([lat, lng], zoom); },
    };
  }

  async function googleEventsMap(canvas, center, key, mo = {}) {
    const gm = await loadGoogle(key);
    const map = new gm.Map(canvas, { center, zoom: Number(mo.zoom) > 0 ? Number(mo.zoom) : 12, mapTypeControl: false, streetViewControl: false, fullscreenControl: true, fullscreenControlOptions: { position: gm.ControlPosition.RIGHT_BOTTOM }, gestureHandling: 'cooperative' });
    const info = new gm.InfoWindow();
    const TYPES = { road: 'roadmap', satellite: 'satellite', hybrid: 'hybrid', terrain: 'terrain' };
    let markers = [];
    return {
      map,
      setType(t) { map.setMapTypeId(TYPES[t] || 'roadmap'); },
      show(pts, fit) {
        info.close();
        markers.forEach((m) => m.setMap(null));
        const bounds = new gm.LatLngBounds();
        markers = pts.map(({ ev, lat, lng }) => {
          const [c0, icon] = catOf(ev.category);
          const color = mo.pinColor || c0;
          const marker = new gm.Marker({
            map, position: { lat, lng }, title: ev.title,
            icon: { path: gm.SymbolPath.CIRCLE, scale: 17, fillColor: color, fillOpacity: 1, strokeColor: '#ffffff', strokeWeight: 3 },
            label: { text: icon, fontSize: '16px' },
          });
          marker.addListener('click', () => { info.setContent(popupHtml(ev)); info.open({ map, anchor: marker }); });
          bounds.extend({ lat, lng });
          return marker;
        });
        if (!fit) return;
        if (pts.length > 1) map.fitBounds(bounds, 60);
        else if (pts.length === 1) { map.setCenter(bounds.getCenter()); map.setZoom(Number(mo.zoom) > 0 ? Number(mo.zoom) : 15); }
      },
      goTo(lat, lng, zoom) { map.setCenter({ lat, lng }); map.setZoom(zoom); },
    };
  }

  // ---------- single event: Google close-up of the venue ----------
  function venueMap(el, ev) {
    const hasPin = Number.isFinite(ev.lat) && Number.isFinite(ev.lng);
    const placeQ = [ev.venue, ev.address, ev.city].filter(Boolean).join(', ');
    const q = hasPin ? `${ev.lat},${ev.lng}` : placeQ;
    const src = (type) => `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=${type === 'k' ? 18 : 17}&t=${type}&output=embed&hl=en`;
    const dest = hasPin ? `${ev.lat},${ev.lng}` : placeQ;
    const directions = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
    const open = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(hasPin ? `${ev.lat},${ev.lng}` : placeQ)}`;
    const street = hasPin ? `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ev.lat},${ev.lng}` : '';
    el.innerHTML = `
      <div class="venue-map-head">
        <div><strong>${escH(ev.venue)}</strong><div class="muted small">${escH([ev.address, ev.city].filter(Boolean).join(', '))}</div></div>
        <div class="seg"><button class="active" data-t="m">Map</button><button data-t="k">Satellite</button></div>
      </div>
      <div class="venue-map-frame"><iframe title="Map of ${escH(ev.venue)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen src="${src('m')}"></iframe></div>
      ${hasPin && ev.geoPrecision === 'city' ? '<div class="muted small" style="margin-top:6px">📍 Approximate location (city area). Check the address above.</div>' : ''}
      <div class="venue-map-actions">
        <a class="btn btn-primary btn-sm" href="${directions}" target="_blank" rel="noopener">🧭 Get directions</a>
        ${street ? `<a class="btn btn-ghost btn-sm" href="${street}" target="_blank" rel="noopener">👀 Street View</a>` : ''}
        <a class="btn btn-ghost btn-sm" href="${open}" target="_blank" rel="noopener">Open in Google Maps ↗</a>
      </div>`;
    const frame = el.querySelector('iframe');
    el.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => {
      el.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('active', x === b));
      frame.src = src(b.dataset.t);
    }));
  }

  // ---------- event form: drag-the-pin location picker ----------
  async function pinPicker(el, { lat, lng, center, onChange }) {
    const L = await loadLeaflet();
    const start = Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : [center.lat, center.lng];
    const map = L.map(el, { scrollWheelZoom: false }).setView(start, Number.isFinite(lat) ? 17 : 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
    const icon = L.divIcon({ className: 'tj-pin-wrap', html: '<div class="tj-pin" style="--c:#eb742a"><span>📍</span></div>', iconSize: [40, 48], iconAnchor: [20, 46] });
    let marker = null;
    const place = (ll, source, zoom) => {
      if (!marker) {
        marker = L.marker(ll, { draggable: true, icon }).addTo(map);
        marker.on('dragend', () => { const p = marker.getLatLng(); onChange(p.lat, p.lng, 'pin'); });
      } else marker.setLatLng(ll);
      if (zoom) map.setView(ll, zoom);
      onChange(ll[0] ?? ll.lat, ll[1] ?? ll.lng, source);
    };
    if (Number.isFinite(lat) && Number.isFinite(lng)) { marker = L.marker(start, { draggable: true, icon }).addTo(map); marker.on('dragend', () => { const p = marker.getLatLng(); onChange(p.lat, p.lng, 'pin'); }); }
    map.on('click', (e) => place([e.latlng.lat, e.latlng.lng], 'pin'));
    el.addEventListener('click', () => map.scrollWheelZoom.enable(), { once: true });
    setTimeout(() => map.invalidateSize(), 60);
    return { setPoint: (la, ln, source) => place([la, ln], source, source === 'city' ? 13 : 17) };
  }

  // ---------- weather ----------
  const WX = (code, isDay = true) => {
    if (code === 0) return [isDay ? '☀️' : '🌙', 'Clear'];
    if (code === 1) return [isDay ? '🌤️' : '🌙', 'Mostly clear'];
    if (code === 2) return ['⛅', 'Partly cloudy'];
    if (code === 3) return ['☁️', 'Cloudy'];
    if (code === 45 || code === 48) return ['🌫️', 'Fog'];
    if (code >= 51 && code <= 57) return ['🌦️', 'Drizzle'];
    if (code >= 61 && code <= 67) return ['🌧️', code >= 65 ? 'Heavy rain' : 'Rain'];
    if (code >= 71 && code <= 77) return ['❄️', 'Snow'];
    if (code >= 80 && code <= 82) return ['🌦️', 'Rain showers'];
    if (code === 85 || code === 86) return ['🌨️', 'Snow showers'];
    if (code >= 95) return ['⛈️', 'Thunderstorms'];
    return ['🌡️', '—'];
  };
  const deg = (n) => `${Math.round(n)}°`;
  const inTz = (unix, tz, opts) => new Date(unix * 1000).toLocaleString(undefined, { timeZone: tz, ...opts });
  // One weather request per place: the weather bar, calendar and event page share it (kept for 10 minutes)
  const wxCache = new Map();
  const getForecast = (lat, lng) => {
    const k = Number(lat).toFixed(3) + ',' + Number(lng).toFixed(3);
    const hit = wxCache.get(k);
    if (hit && Date.now() - hit.at < 600000) return hit.p;
    const p = fetch(`${(window.TJ_CONFIG || {}).rest || '/wp-json/tj/v1/'}weather?lat=${lat}&lng=${lng}`).then((r) => r.ok ? r.json() : Promise.reject(new Error('Weather unavailable'))).then((d) => d.forecast);
    p.catch(() => wxCache.delete(k));
    wxCache.set(k, { p, at: Date.now() });
    return p;
  };

  // o (optional, Elementor "TJ Weather"): units 'C' | 'F', days 0-5, showPlace, showCondition
  async function homeWeather(el, place, o = {}) {
    const C = o.units === 'C';
    const deg = (n) => `${Math.round(C ? (n - 32) * 5 / 9 : n)}°`;
    const nDays = Number.isFinite(Number(o.days)) && o.days !== '' && o.days !== null && o.days !== undefined ? Math.max(0, Math.min(5, Number(o.days))) : 5;
    try {
      const f = await getForecast(place.lat, place.lng);
      const [icon, label] = WX(f.current.code, f.current.isDay);
      const days = f.daily.slice(0, nDays).map((d, i) => {
        const [di] = WX(d.code);
        return `<div class="wx-mini-day" title="${escH(WX(d.code)[1])}, ${d.rain ?? 0}% rain"><span>${i === 0 ? 'Today' : escH(inTz(d.time + 43200, f.timezone, { weekday: 'short' }))}</span><b>${di}</b><span>${deg(d.max)}<small> ${deg(d.min)}</small></span></div>`;
      }).join('');
      el.innerHTML = `
        <div class="wx-mini-now"><span class="wx-mini-icon">${icon}</span><div><div class="wx-mini-temp">${deg(f.current.temp)}${C ? 'C' : 'F'}</div>${o.showPlace === false && o.showCondition === false ? '' : `<div class="wx-mini-place">${[o.showPlace === false ? '' : escH(place.name.split(',')[0]), o.showCondition === false ? '' : escH(label)].filter(Boolean).join(' · ')}</div>`}</div></div>
        ${days ? `<div class="wx-mini-days">${days}</div>` : ''}`;
      el.classList.remove('hidden');
    } catch { el.classList.add('hidden'); }
  }

  async function eventWeather(el, ev) {
    if (!Number.isFinite(ev.lat) || !Number.isFinite(ev.lng)) { el.classList.add('hidden'); return; }
    el.innerHTML = '<div class="muted small">Loading forecast…</div>';
    let f;
    try { f = await getForecast(ev.lat, ev.lng); } catch { el.innerHTML = '<div class="muted small">Weather forecast is temporarily unavailable.</div>'; return; }
    const tz = f.timezone;
    const start = Math.floor(new Date(ev.startsAt).getTime() / 1000);
    const end = Math.floor(new Date(ev.endsAt).getTime() / 1000);
    const now = Date.now() / 1000;
    const lastHour = f.hourly.length ? f.hourly[f.hourly.length - 1].time : 0;
    const [cIcon, cLabel] = WX(f.current.code, f.current.isDay);
    const nowLine = `<div class="wx-now-line">Right now at the venue: <strong>${cIcon} ${deg(f.current.temp)}F</strong> · ${escH(cLabel)}</div>`;

    if (end < now) { el.innerHTML = `<h3>🌤️ Weather</h3><div class="muted">This event has ended.</div>`; return; }
    if (start > lastHour) {
      const avail = new Date((start - 15 * 86400) * 1000);
      el.innerHTML = `<h3>🌤️ Weather forecast</h3>
        <div class="wx-later"><span class="wx-big-icon">📅</span><div><strong>Forecast coming soon</strong><div class="muted small">Detailed forecasts are available about 2 weeks ahead. Check back from <strong>${escH(avail.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))}</strong>.</div></div></div>
        ${nowLine}`;
      return;
    }
    const nearest = f.hourly.reduce((best, h) => Math.abs(h.time - start) < Math.abs(best.time - start) ? h : best, f.hourly[0]);
    const day = f.daily.find((d) => start >= d.time && start < d.time + 86400) || f.daily[0];
    const [icon, label] = WX(nearest.code, nearest.isDay);
    const span = f.hourly.filter((h) => h.time >= start - 1800 && h.time <= Math.min(end, start + 10 * 3600));
    const step = span.length > 6 ? 2 : 1;
    const hours = span.filter((_, i) => i % step === 0).slice(0, 6).map((h) => {
      const [hi] = WX(h.code, h.isDay);
      return `<div class="wx-hour"><span>${escH(inTz(h.time, tz, { hour: 'numeric' }))}</span><b>${hi}</b><span>${deg(h.temp)}</span><small>${h.rain ?? 0}%</small></div>`;
    }).join('');
    const rainMax = Math.max(nearest.rain ?? 0, ...span.map((h) => h.rain ?? 0));
    const tips = [];
    if (rainMax >= 50) tips.push('☔ Good chance of rain. Bring an umbrella or rain jacket.');
    else if (rainMax >= 25) tips.push('🌂 Some chance of showers. Keep an umbrella handy.');
    if (nearest.temp >= 88) tips.push('🥵 Hot one! Stay hydrated and wear sunscreen.');
    if (nearest.wind >= 20) tips.push('💨 Breezy conditions expected.');
    const sunset = day?.sunset ? inTz(day.sunset, tz, { hour: 'numeric', minute: '2-digit' }) : '';
    el.innerHTML = `
      <h3>🌤️ Weather forecast</h3>
      <div class="wx-main">
        <span class="wx-big-icon">${icon}</span>
        <div class="wx-main-info">
          <div class="muted small">At start time · ${escH(inTz(start, tz, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</div>
          <div class="wx-main-temp">${deg(nearest.temp)}F <span>${escH(label)}</span></div>
          <div class="wx-stats"><span>🌧️ ${nearest.rain ?? 0}% rain</span><span>💨 ${Math.round(nearest.wind)} mph</span>${day ? `<span>🌡️ High ${deg(day.max)} / Low ${deg(day.min)}</span>` : ''}${sunset ? `<span>🌅 Sunset ${escH(sunset)}</span>` : ''}</div>
        </div>
      </div>
      ${hours ? `<div class="wx-hours">${hours}</div>` : ''}
      ${tips.length ? `<div class="wx-tips">${tips.map((t) => `<div>${escH(t)}</div>`).join('')}</div>` : ''}
      ${start - now > 86400 ? nowLine : ''}
      <div class="muted small" style="margin-top:8px">Forecast by Open-Meteo, updated every 30 min. Forecasts can change. Check again closer to the date.</div>`;
  }

  // Daily forecast for the calendar: { 'YYYY-MM-DD': { icon, label, max, min, rain } } (about 16 days ahead)
  async function calendarWeather(lat, lng) {
    const f = await getForecast(lat, lng);
    const out = {};
    for (const d of f.daily || []) {
      let key;
      try {
        const p = {}; new Intl.DateTimeFormat('en-US', { timeZone: f.timezone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date((d.time + 43200) * 1000)).forEach((x) => { p[x.type] = x.value; });
        key = `${p.year}-${p.month}-${p.day}`;
      } catch { key = new Date((d.time + 43200) * 1000).toISOString().slice(0, 10); }
      if (!Number.isFinite(d.max)) continue;
      const [icon, label] = WX(d.code);
      out[key] = { icon, label, max: Math.round(d.max), min: Math.round(d.min), rain: Number.isFinite(d.rain) ? Math.round(d.rain) : null };
    }
    return out;
  }

  return { eventsMap, venueMap, pinPicker, homeWeather, eventWeather, calendarWeather, findPlace };
})();
