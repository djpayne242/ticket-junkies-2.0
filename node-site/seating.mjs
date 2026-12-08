// Assigned seating for events: the organizer's seating chart (sections of seats) and which seats are taken.
// A chart is a list of sections. Each section is linked to one ticket type (or to all of them) and is laid out as
//   count:  just a number of seats (Seat 1, Seat 2 …)
//   rows:   rows × seats per row (Row A Seat 1 …)
//   tables: tables × seats per table (Table 1 Seat 1 …)
// Every seat has a fixed id "<sectionId>.<key>" (key s3, r2c5 or t4s2) and a printed label such as
// "VIP Lounge · Table 4 · Seat 2". Organizers can rename rows, tables and single seats.
// Each ticket type has an "Assigned seat" switch (tier.seated, on unless it is false). Ticket types with it off are general
// admission: they never get a seat, can't be linked to a section and are shown as the "General admission" area on the map.
// The same rules live in includes/class-tj-seating.php (WordPress) and in the seat map in public/app.js.

export const SEAT_LIMITS = { sections: 40, count: 2000, rows: 80, cols: 80, tables: 150, perTable: 20, total: 5000, name: 40, poly: 80, objects: 60 };
// the seat map is drawn on a 1000 × 625 board (16:10); positions, shapes and the venue picture use these units
export const MAP_W = 1000, MAP_H = 625;
export const SEAT_FORMS = ['rect', 'arc', 'circle', 'diamond', 'poly'];
export const MAP_OBJECTS = ['stage', 'screen', 'bar', 'dj', 'dance', 'door', 'restroom', 'food', 'label', 'shape', 'ga'];
/** Does this ticket type take a seat? Only on events with a seating chart, and only when its Assigned seat switch is on. */
export const tierSeated = (ev, tierId) => { if (!ev || !ev.seating) return false; const t = (ev.tiers || []).find((x) => x.id === tierId); return !t || t.seated !== false; };
export const OBJ_SHAPES = ['rect', 'round', 'diamond', 'arc'];
export const SEAT_LAYOUTS = ['count', 'rows', 'tables'];
export const SEAT_LOOKS = ['chair', 'lounge', 'stool', 'accessible'];
export const TABLE_SHAPES = ['round', 'square', 'long'];

export function rowLetter(i) { // 1 → A, 26 → Z, 27 → AA
  let s = '';
  for (let n = i; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
/** Seats in one row (rows can be shorter than the widest row, e.g. curved, round or drawn sections). */
export const rowLen = (sec, r) => (sec.rowSeats && sec.rowSeats[r - 1]) || sec.cols;
const clip = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Every seat of a chart, in "best seat first" order (section order, then row/table order). */
export function expandSeats(seating) {
  const out = [];
  if (!seating || !Array.isArray(seating.sections)) return out;
  for (const sec of seating.sections) {
    const names = sec.seatNames || {};
    const blocked = new Set(sec.blocked || []);
    const push = (key, group, n) => {
      if (blocked.has(key)) return;   // not for sale (house seats, camera spots …)
      const seatName = names[key] || `Seat ${n}`;
      out.push({ id: `${sec.id}.${key}`, sectionId: sec.id, tierId: sec.tierId || '', label: [sec.zone, sec.name, group, seatName].filter(Boolean).join(' · ') });
    };
    if (sec.layout === 'rows') {
      for (let r = 1; r <= sec.rows; r++) {
        const row = (sec.rowNames && sec.rowNames[r - 1]) || rowLetter(r);
        for (let c = 1; c <= rowLen(sec, r); c++) push(`r${r}c${c}`, `Row ${row}`, c);
      }
    } else if (sec.layout === 'tables') {
      for (let t = 1; t <= sec.tables; t++) {
        const tb = (sec.tableNames && sec.tableNames[t - 1]) || `Table ${t}`;
        for (let s = 1; s <= sec.perTable; s++) push(`t${t}s${s}`, tb, s);
      }
    } else {
      for (let s = 1; s <= sec.count; s++) push(`s${s}`, '', s);
    }
  }
  return out;
}

const seatKeyOk = (sec, key) => {
  let m;
  if (sec.layout === 'rows') return !!(m = /^r(\d+)c(\d+)$/.exec(key)) && +m[1] >= 1 && +m[1] <= sec.rows && +m[2] >= 1 && +m[2] <= rowLen(sec, +m[1]);
  if (sec.layout === 'tables') return !!(m = /^t(\d+)s(\d+)$/.exec(key)) && +m[1] >= 1 && +m[1] <= sec.tables && +m[2] >= 1 && +m[2] <= sec.perTable;
  return !!(m = /^s(\d+)$/.exec(key)) && +m[1] >= 1 && +m[1] <= sec.count;
};

/**
 * Checks the chart sent by the event form. tiers = the event's checked ticket types (same order as the form sent them);
 * a section names its ticket type by tierRef (index in that list), by tierId, or neither (= every ticket type).
 * taken = seat ids already sold (they must stay in the chart). Returns null when seating is off.
 */
/** A number kept inside lo..hi (rounded to `dp` decimals); `def` when it is not a number. */
function num(v, lo, hi, def, dp = 0) { const n = Number(v); if (v === '' || v === null || v === undefined || !Number.isFinite(n)) return def; const f = 10 ** dp; return Math.round(Math.min(hi, Math.max(lo, n)) * f) / f; }
/** The seat map board: the venue picture behind it and the things drawn on it (stage, bar, doors, labels …). */
function cleanMap(raw, fail) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  const bg = String(raw.bg || '').trim().slice(0, 500);
  if (bg) { if (!/^(\/uploads\/[\w.-]+|https?:\/\/[^\s"'()\\<>]+)$/.test(bg)) fail(400, 'The venue map picture link is not valid'); out.bg = bg; out.bgOpacity = num(raw.bgOpacity, 0.1, 1, 0.6, 2); }
  const ids = new Set();
  const objs = (Array.isArray(raw.objects) ? raw.objects : []).slice(0, SEAT_LIMITS.objects).map((o) => {
    if (!o || typeof o !== 'object' || !MAP_OBJECTS.includes(o.type)) return null;
    let id = String(o.id || ''); if (!/^ob_[a-z0-9]{4,20}$/.test(id) || ids.has(id)) id = 'ob_' + Math.random().toString(36).slice(2, 10); ids.add(id);
    const x = { id, type: o.type, label: clip(o.label, 30), x: num(o.x, 0, MAP_W, MAP_W / 2, 1), y: num(o.y, 0, MAP_H, MAP_H / 2, 1), w: num(o.w, 10, MAP_W, 120, 1), h: num(o.h, 10, MAP_H, 50, 1), rot: num(o.rot, -180, 180, 0), shape: OBJ_SHAPES.includes(o.shape) ? o.shape : 'rect' };
    if (/^#[0-9a-f]{6}$/i.test(String(o.color || ''))) x.color = String(o.color).toLowerCase();
    return x;
  }).filter(Boolean);
  if (objs.length) out.objects = objs;
  return Object.keys(out).length ? out : null;
}

export function cleanSeating(raw, tiers, taken, fail) {
  const on = raw && typeof raw === 'object' && raw.enabled !== false && Array.isArray(raw.sections) && raw.sections.length;
  if (!on) {
    if (taken.size) fail(400, 'Seats are already sold for this event, so assigned seating can\'t be turned off');
    return null;
  }
  if (!tiers.some((t) => !t.deleted && t.seated !== false)) fail(400, 'Turn on 🪑 Assigned seat for at least one ticket, or choose General admission for the whole event');
  if (raw.sections.length > SEAT_LIMITS.sections) fail(400, `A seating chart can have up to ${SEAT_LIMITS.sections} sections`);
  const int = (v, lo, hi, what) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) fail(400, `${what} must be a whole number from ${lo} to ${hi}`); return n; };
  const ids = new Set();
  const sections = raw.sections.map((s, i) => {
    s = s && typeof s === 'object' ? s : {};
    const name = clip(s.name, SEAT_LIMITS.name) || fail(400, `Seating section #${i + 1} needs a name`);
    let id = String(s.id || '');
    if (!/^sec_[a-z0-9]{4,20}$/.test(id) || ids.has(id)) id = 'sec_' + Math.random().toString(36).slice(2, 10);
    ids.add(id);
    let tierId = '';
    if (Number.isInteger(s.tierRef) && s.tierRef >= 0) tierId = (tiers[s.tierRef] || {}).id || fail(400, `"${name}": choose a ticket type that is in the list`);
    else if (s.tierId) tierId = tiers.some((t) => t.id === s.tierId) ? s.tierId : fail(400, `"${name}": choose a ticket type that is in the list`);
    if (tierId) { const lt = tiers.find((t) => t.id === tierId); if (lt && lt.seated === false) fail(400, `"${name}" is linked to "${lt.name}", which is a general admission ticket (no seat). Link the section to a ticket with 🪑 Assigned seat turned on, or turn it on for "${lt.name}".`); }
    const layout = SEAT_LAYOUTS.includes(s.layout) ? s.layout : 'count';
    const look = SEAT_LOOKS.includes(s.look) ? s.look : 'chair';
    const sec = { id, name, tierId, layout, look };
    const zone = clip(s.zone, SEAT_LIMITS.name); if (zone) sec.zone = zone;
    if (layout === 'rows') {
      sec.rows = int(s.rows, 1, SEAT_LIMITS.rows, `"${name}": number of rows`);
      sec.cols = int(s.cols, 1, SEAT_LIMITS.cols, `"${name}": seats per row`);
      const rn = Array.isArray(s.rowNames) ? s.rowNames.slice(0, sec.rows).map((x) => clip(x, 12)) : [];
      if (rn.some(Boolean)) sec.rowNames = rn;
      if (Array.isArray(s.rowSeats)) {
        const rs = Array.from({ length: sec.rows }, (_, k) => { const n = Number(s.rowSeats[k]); return Number.isInteger(n) && n >= 1 && n <= sec.cols ? n : sec.cols; });
        if (rs.some((n) => n !== sec.cols)) sec.rowSeats = rs;
      }
      sec.form = SEAT_FORMS.includes(s.form) ? s.form : 'rect';
      if (sec.form === 'rect') delete sec.form;
      if (sec.form === 'arc') sec.curve = num(s.curve, 10, 300, 90);
      if (sec.form === 'poly') {
        const pts = Array.isArray(s.poly) ? s.poly.slice(0, SEAT_LIMITS.poly).map((p) => (Array.isArray(p) ? [num(p[0], 0, MAP_W, 0, 1), num(p[1], 0, MAP_H, 0, 1)] : null)).filter(Boolean) : [];
        if (pts.length < 3) fail(400, `"${name}": draw at least 3 corners for its shape`);
        sec.poly = pts;
      }
    } else if (layout === 'tables') {
      sec.tables = int(s.tables, 1, SEAT_LIMITS.tables, `"${name}": number of tables`);
      sec.perTable = int(s.perTable, 1, SEAT_LIMITS.perTable, `"${name}": seats per table`);
      sec.shape = TABLE_SHAPES.includes(s.shape) ? s.shape : 'round';
      const tn = Array.isArray(s.tableNames) ? s.tableNames.slice(0, sec.tables).map((x) => clip(x, 30)) : [];
      if (tn.some(Boolean)) sec.tableNames = tn;
    } else {
      sec.count = int(s.count, 1, SEAT_LIMITS.count, `"${name}": number of seats`);
    }
    // where it sits on the seat map and how it looks there
    if (s.x !== undefined && s.y !== undefined && s.x !== null && s.y !== null) { sec.x = num(s.x, 0, MAP_W, MAP_W / 2, 1); sec.y = num(s.y, 0, MAP_H, MAP_H / 2, 1); }
    const rot = num(s.rot, -180, 180, 0); if (rot) sec.rot = rot;
    if (s.gap !== undefined) sec.gap = num(s.gap, 6, 60, 16, 1);
    if (/^#[0-9a-f]{6}$/i.test(String(s.color || ''))) sec.color = String(s.color).toLowerCase();
    const lk = {};
    if (s.seatLooks && typeof s.seatLooks === 'object') for (const [k, v] of Object.entries(s.seatLooks).slice(0, SEAT_LIMITS.total)) if (SEAT_LOOKS.includes(v) && v !== look && seatKeyOk(sec, k)) lk[k] = v;
    if (Object.keys(lk).length) sec.seatLooks = lk;
    const bl = Array.isArray(s.blocked) ? [...new Set(s.blocked.map(String))].filter((k) => seatKeyOk(sec, k)).slice(0, SEAT_LIMITS.total) : [];
    if (bl.length) sec.blocked = bl;
    const sn = {};
    if (s.seatNames && typeof s.seatNames === 'object') {
      for (const [k, v] of Object.entries(s.seatNames).slice(0, SEAT_LIMITS.total)) { const nm = clip(v, 30); if (nm && seatKeyOk(sec, k)) sn[k] = nm; }
    }
    if (Object.keys(sn).length) sec.seatNames = sn;
    return sec;
  });
  const names = new Set();
  for (const s of sections) { const full = [s.zone, s.name].filter(Boolean).join(' · '); const k = full.toLowerCase(); if (names.has(k)) fail(400, `Two seating sections are called "${full}". Give each section its own name.`); names.add(k); }
  const seating = { sections };
  const map = cleanMap(raw.map, fail); if (map) seating.map = map;
  const seats = expandSeats(seating);
  if (seats.length > SEAT_LIMITS.total) fail(400, `A seating chart can have up to ${SEAT_LIMITS.total.toLocaleString('en-US')} seats (this one has ${seats.length.toLocaleString('en-US')})`);
  if (!seats.length) fail(400, 'The seating chart needs at least one seat for sale');
  const have = new Set(seats.map((x) => x.id));
  for (const id of taken) if (!have.has(id)) fail(400, `A seat that is already sold (${id.split('.')[1]}) would be removed from the chart or marked not for sale. Sold seats must stay.`);
  return seating;
}

const seatOk = (t, o) => !!t.seatId && !t.refunded && !t.void && o.status !== 'refunded';
/** Seat ids already sold for an event (refunded orders free their seats again). */
export function takenSeats(orders, eventId) {
  const s = new Set();
  for (const o of orders) if (o.eventId === eventId) for (const t of o.tickets || []) if (seatOk(t, o)) s.add(t.seatId);
  return s;
}
/** Free seats one ticket type can use. */
export function freeSeatsFor(seats, tierId, taken) {
  return seats.filter((x) => (!x.tierId || x.tierId === tierId) && !taken.has(x.id));
}

/**
 * Seats for new tickets. tierIds = ticket type of each new ticket (in order); wanted = seat id the buyer picked for each (or '').
 * strict: a picked seat that is gone fails (the buyer chooses again); otherwise the best free seat is given instead.
 */
export function assignSeats(ev, orders, tierIds, wanted, { strict = true, fail }) {
  if (!ev.seating) return tierIds.map(() => null);
  const ga = tierIds.map((tid) => !tierSeated(ev, tid)); // general admission tickets never get a seat
  const seats = expandSeats(ev.seating);
  const byId = new Map(seats.map((x) => [x.id, x]));
  const taken = takenSeats(orders, ev.id);
  const out = tierIds.map(() => null);
  const tierName = (id) => (ev.tiers.find((t) => t.id === id) || {}).name || 'this ticket';
  // seats the buyer picked first, so automatic picks never take them
  tierIds.forEach((tid, i) => {
    const want = String((wanted && wanted[i]) || '');
    if (!want || ga[i]) return;
    const s = byId.get(want);
    const ok = s && (!s.tierId || s.tierId === tid) && !taken.has(want);
    if (!ok) {
      if (!strict) return;
      if (!s) fail(400, 'One of the seats you picked is not in this event\'s seating chart. Please pick your seats again.');
      if (s.tierId && s.tierId !== tid) fail(400, `${s.label} is not a "${tierName(tid)}" seat. Please pick a seat in the right section.`);
      fail(409, `Sorry, ${s.label} was just taken. Please pick another seat.`);
    }
    taken.add(want); out[i] = s;
  });
  tierIds.forEach((tid, i) => {
    if (out[i] || ga[i]) return;
    const s = seats.find((x) => (!x.tierId || x.tierId === tid) && !taken.has(x.id));
    if (!s) fail(409, `No seats are left for "${tierName(tid)}"`);
    taken.add(s.id); out[i] = s;
  });
  return out.map((s) => (s ? { seatId: s.id, seat: s.label } : null));
}

/** What the event page needs: the chart and the seats already sold. */
export function publicSeating(ev, orders) {
  if (!ev.seating) return null;
  const taken = takenSeats(orders, ev.id);
  return { sections: ev.seating.sections, ...(ev.seating.map ? { map: ev.seating.map } : {}), taken: [...taken], total: expandSeats(ev.seating).length };
}
/** Tickets of a ticket type that can still be sold: its own stock, and free seats when the event has a chart. */
export function seatCapFor(ev, tier, orders, cache) {
  if (!ev.seating || tier.seated === false) return Infinity; // general admission: only its own quantity counts
  const c = cache || {};
  c.seats ||= expandSeats(ev.seating);
  c.taken ||= takenSeats(orders, ev.id);
  return freeSeatsFor(c.seats, tier.id, c.taken).length;
}
