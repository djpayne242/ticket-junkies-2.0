// RSVP for events: the organizer's settings and the guest's reply form.
// Same rules as class-tj-rsvp.php (WordPress plugin).
// Free plan: up to RSVP_FREE replies per event. Unlimited RSVP: RSVP_PRICE for RSVP_DAYS days (paid like a pass).
// v3.0.10: Admin → RSVP settings (site-wide switches, see RSVP_GLOBAL_DEFAULT). The defaults keep the old behaviour.

export const RSVP_FREE = 20;
export const RSVP_PRICE = 30;
export const RSVP_DAYS = 30;
export const RSVP_MAX_GUESTS = 10;
// optional questions on the form: off | optional | required
export const RSVP_ASK = ['phone', 'dietary', 'accessibility', 'note'];
const ASK_MODES = ['off', 'optional', 'required'];
export const RSVP_ASK_DEFAULT = { phone: 'optional', dietary: 'optional', accessibility: 'optional', note: 'optional' };
export const RSVP_RESPONSES = ['yes', 'maybe', 'no'];
export const RSVP_GROUPS = ['all', 'yes', 'maybe', 'no', 'waitlist'];

// ---------- v3.0.10: site-wide RSVP settings (Admin → RSVP) ----------
export const RSVP_GLOBAL_DEFAULT = {
  on: true, // RSVP on the whole site
  answerMaybe: true, answerNo: true, // which answers guests can pick (Yes is always there)
  plusOnes: true, maxPlusOnes: RSVP_MAX_GUESTS, defaultMaxGuests: 0, // extra guests per reply
  defaultCapacity: 0, // guest limit for new RSVPs (people saying Yes, 0 = no limit)
  waitlist: false, // when an RSVP is full, new Yes replies go on a waitlist instead of being refused
  deadlineHours: 0, // RSVPs without an "RSVP by" date close this many hours before the start (0 = when the event ends)
  allowChange: true, // guests can change their reply with the same email
  requirePhone: false, // every RSVP form asks for a phone number (email is always asked)
  customQuestion: false, // organizers can add one question of their own
  reminder: false, reminderHours: 24, reminderSms: true, // automatic reminder before the event
  messaging: true, messageLimit: 3, messageSms: true, // organizers can send updates to their guests (per event, per 24 hours)
  planOn: true, freeReplies: RSVP_FREE, price: RSVP_PRICE, days: RSVP_DAYS, // the free plan and Unlimited RSVP
  flyerLook: 'fill', // v3.0.11: how the flyer shows on the guest RSVP page (organizers can change it per event)
};
// v3.0.11: flyer looks on the guest RSVP page. fill = the flyer fills the whole area in its own shape (whole flyer, soft blurred
// flyer at the sides only when it is taller than the space); whole = the whole flyer in a wide box with a blurred copy behind; banner = short wide strip (the only look that trims the flyer);
// side = flyer on the left next to the form; hidden = no flyer.
export const RSVP_LOOKS = ['fill', 'whole', 'banner', 'side', 'hidden'];
const lookOk = (v) => RSVP_LOOKS.includes(v);
const BOOL_KEYS = ['on', 'answerMaybe', 'answerNo', 'plusOnes', 'waitlist', 'allowChange', 'requirePhone', 'customQuestion', 'reminder', 'reminderSms', 'messaging', 'messageSms', 'planOn'];
const NUM_KEYS = [
  ['maxPlusOnes', 0, RSVP_MAX_GUESTS, 'Most extra guests per reply'], ['defaultMaxGuests', 0, RSVP_MAX_GUESTS, 'Extra guests for new RSVPs'],
  ['defaultCapacity', 0, 100000, 'Guest limit for new RSVPs'], ['deadlineHours', 0, 720, 'Close RSVPs before the start (hours)'],
  ['reminderHours', 1, 336, 'Reminder (hours before the start)'], ['messageLimit', 1, 50, 'Updates per event per day'],
  ['freeReplies', 1, 100000, 'Free replies per event'], ['days', 1, 365, 'Unlimited RSVP days'],
];
/** Admin → RSVP settings. Unknown keys are dropped; missing ones keep the old (or default) value. */
export function cleanRsvpGlobal(v, old, fail = (s, m) => { throw Object.assign(new Error(m), { status: s }); }) {
  const base = { ...RSVP_GLOBAL_DEFAULT, ...(old && typeof old === 'object' ? old : {}) };
  v = v && typeof v === 'object' ? v : {};
  const out = {};
  for (const k of BOOL_KEYS) out[k] = v[k] === undefined ? !!base[k] : !!v[k];
  for (const [k, min, max, label] of NUM_KEYS) {
    const raw = v[k] === undefined ? base[k] : v[k];
    const n = raw === '' || raw === null ? NaN : Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) { if (v[k] === undefined) { out[k] = RSVP_GLOBAL_DEFAULT[k]; continue; } fail(400, `${label} must be a whole number from ${min} to ${max}`); }
    out[k] = n;
  }
  const p = v.price === undefined ? base.price : v.price;
  const price = Math.round(Number(p) * 100) / 100;
  if (!Number.isFinite(price) || price < 0 || price > 10000) fail(400, 'Unlimited RSVP price must be from $0 to $10,000');
  out.price = price;
  if (out.defaultMaxGuests > out.maxPlusOnes) out.defaultMaxGuests = out.maxPlusOnes;
  const lk = v.flyerLook === undefined ? base.flyerLook : v.flyerLook;
  if (!lookOk(lk)) { if (v.flyerLook !== undefined) fail(400, 'Choose a flyer look'); out.flyerLook = 'fill'; } else out.flyerLook = lk;
  return out;
}
/** What the browser needs (META.rsvp). */
export function rsvpMetaOut(g) {
  return { on: g.on, answers: rsvpAnswers(g), plusOnes: g.plusOnes, maxPlusOnes: g.plusOnes ? g.maxPlusOnes : 0, defaultMaxGuests: g.plusOnes ? Math.min(g.defaultMaxGuests, g.maxPlusOnes) : 0,
    defaultCapacity: g.defaultCapacity, waitlist: g.waitlist, deadlineHours: g.deadlineHours, allowChange: g.allowChange, requirePhone: g.requirePhone, customQuestion: g.customQuestion,
    reminder: g.reminder, reminderHours: g.reminderHours, messaging: g.messaging, messageLimit: g.messageLimit, messageSms: g.messageSms,
    planOn: g.planOn, free: g.freeReplies, price: g.price, days: g.days, flyerLook: lookOk(g.flyerLook) ? g.flyerLook : 'fill' };
}
export const rsvpAnswers = (g) => ['yes', ...(!g || g.answerMaybe ? ['maybe'] : []), ...(!g || g.answerNo ? ['no'] : [])];
const guestCap = (g) => (g ? (g.plusOnes ? g.maxPlusOnes : 0) : RSVP_MAX_GUESTS);

const s = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max + 1);
const emailOk = (e) => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(e) && e.length <= 160;

/** Organizer's RSVP settings from the event form. Off → null. Keeps the invite key (never taken from the browser). */
export function cleanRsvpSettings(v, old, endIso, fail, newKey, g = null) {
  if (!v || typeof v !== 'object' || !v.on) return null;
  let deadline = null;
  if (v.deadline !== undefined && v.deadline !== null && String(v.deadline).trim() !== '') {
    const d = new Date(v.deadline);
    if (isNaN(d)) fail(400, 'The "RSVP by" date is not a valid date');
    if (endIso && d > new Date(endIso)) fail(400, 'The "RSVP by" date must be before the event ends');
    deadline = d.toISOString();
  }
  let maxGuests = v.maxGuests === undefined || v.maxGuests === null || v.maxGuests === '' ? (old ? old.maxGuests || 0 : g ? rsvpMetaOut(g).defaultMaxGuests : 0) : Number(v.maxGuests);
  if (!Number.isInteger(maxGuests) || maxGuests < 0 || maxGuests > RSVP_MAX_GUESTS) fail(400, `Extra guests per reply must be a whole number from 0 to ${RSVP_MAX_GUESTS}`);
  maxGuests = Math.min(maxGuests, guestCap(g));
  const ask = {};
  const src = v.ask && typeof v.ask === 'object' ? v.ask : (old && old.ask) || {};
  for (const k of RSVP_ASK) ask[k] = ASK_MODES.includes(src[k]) ? src[k] : RSVP_ASK_DEFAULT[k];
  // v3.0.10: guest limit (people saying Yes, 0 = no limit), one question of the organizer's own, tell guests about changes
  const capRaw = v.capacity === undefined ? (old ? old.capacity || 0 : g ? g.defaultCapacity : 0) : v.capacity === '' || v.capacity === null ? 0 : Number(v.capacity);
  if (!Number.isInteger(capRaw) || capRaw < 0 || capRaw > 100000) fail(400, 'Guest limit must be a whole number from 0 (no limit) to 100,000');
  const qSrc = v.question === undefined ? (old && old.question) || null : v.question;
  let question = null;
  if (qSrc && typeof qSrc === 'object' && ASK_MODES.includes(qSrc.mode) && qSrc.mode !== 'off') {
    const label = s(qSrc.label, 120);
    if (label.length > 120) fail(400, 'Your question must be 120 characters or fewer');
    if (label) question = { label, mode: qSrc.mode };
  }
  const notifyChanges = v.notifyChanges === undefined ? !(old && old.notifyChanges === false) : v.notifyChanges !== false;
  const key = old && /^[0-9a-f]{16}$/.test(old.key || '') ? old.key : newKey();
  // v3.0.11: flyer look for this event ('' = the site default from Admin → RSVP settings)
  const lkRaw = v.flyerLook === undefined ? (old && old.flyerLook) || '' : v.flyerLook || '';
  if (lkRaw && !lookOk(lkRaw)) fail(400, 'Choose a flyer look');
  const out = { on: true, deadline, maxGuests, ask, key, capacity: capRaw, question, notifyChanges, flyerLook: lkRaw };
  if (old && old.remindedAt) out.remindedAt = old.remindedAt;
  return out;
}

/** "RSVP by" in force: the organizer's date, else the admin's "close N hours before the start". */
export function rsvpDeadline(r, ev, g) {
  if (r && r.deadline) return r.deadline;
  if (g && g.deadlineHours > 0 && ev && ev.startsAt) return new Date(new Date(ev.startsAt).getTime() - g.deadlineHours * 3600000).toISOString();
  return null;
}

/** Settings the public RSVP form needs (no invite key). */
export function rsvpSettingsOut(r, g = null, ev = null) {
  const ask = { ...RSVP_ASK_DEFAULT, ...(r.ask || {}) };
  if (g && g.requirePhone) ask.phone = 'required';
  return { deadline: rsvpDeadline(r, ev, g), maxGuests: Math.min(r.maxGuests || 0, guestCap(g)), ask, answers: rsvpAnswers(g), capacity: r.capacity || 0,
    question: g && g.customQuestion && r.question && r.question.label ? r.question : null, allowChange: !g || g.allowChange, waitlist: !!(g && g.waitlist),
    flyerLook: lookOk(r.flyerLook) ? r.flyerLook : g && lookOk(g.flyerLook) ? g.flyerLook : 'fill' };
}

/** Why the form is closed right now ('' = open). Does not include the free-plan limit (the server adds 'full'). */
export function rsvpClosed(ev, now = Date.now(), g = null) {
  if (!ev.rsvp || !ev.rsvp.on) return 'off';
  if (g && !g.on) return 'off';
  if (ev.status === 'cancelled') return 'cancelled';
  if (new Date(ev.endsAt || ev.startsAt).getTime() <= now) return 'ended';
  const dl = rsvpDeadline(ev.rsvp, ev, g);
  if (dl && new Date(dl).getTime() <= now) return 'deadline';
  return '';
}
export const RSVP_CLOSED_TEXT = {
  off: 'RSVP is turned off for this event.',
  cancelled: 'This event has been cancelled.',
  ended: 'This event has already ended.',
  deadline: 'RSVPs for this event are closed.',
  full: "This event isn't taking more RSVPs right now. Please contact the host.",
  capacity: 'Sorry, this event is full.',
  nochange: "You've already replied to this RSVP. Please contact the host if you need to change it.",
};

/** A guest's reply, checked against the organizer's settings (cfg = rsvpSettingsOut). opts.organizer: the organizer edits a reply (nothing is required). */
export function rsvpInput(b, cfg, fail, opts = {}) {
  b = b && typeof b === 'object' ? b : {};
  const org = !!opts.organizer;
  const ask = { ...RSVP_ASK_DEFAULT, ...((cfg && cfg.ask) || {}) };
  const answers = org || !cfg || !cfg.answers ? RSVP_RESPONSES : cfg.answers;
  const response = answers.includes(b.response) ? b.response : fail(400, answers.length === 3 ? 'Choose Yes, Maybe or No' : `Choose ${answers.map((x) => ({ yes: 'Yes', maybe: 'Maybe', no: 'No' }[x])).join(' or ')}`);
  const firstName = s(b.firstName, 60), lastName = s(b.lastName, 60);
  if (!firstName) fail(400, 'First name is required');
  if (!lastName) fail(400, 'Last name is required');
  if (firstName.length > 60 || lastName.length > 60) fail(400, 'Names must be 60 characters or fewer');
  const email = s(b.email, 160).toLowerCase();
  if (!email) fail(400, 'Email is required');
  if (!emailOk(email)) fail(400, 'Enter a valid email address');
  const field = (key, label, max) => {
    if (ask[key] === 'off' && !org) return '';
    const v = s(b[key], max);
    if (v.length > max) fail(400, `${label} must be ${max} characters or fewer`);
    if (!v && ask[key] === 'required' && !org) fail(400, `${label} is required`);
    return v;
  };
  const phone = field('phone', 'Phone number', 30);
  if (phone && !/^[+()\d\s.-]{7,30}$/.test(phone)) fail(400, 'Enter a valid phone number');
  const coming = response !== 'no';
  const max = org ? RSVP_MAX_GUESTS : (cfg && cfg.maxGuests) || 0;
  let guests = coming ? Number(b.guests === undefined || b.guests === '' || b.guests === null ? 0 : b.guests) : 0;
  if (!Number.isInteger(guests) || guests < 0) fail(400, 'Number of guests is not valid');
  if (guests > max) fail(400, max ? `You can bring up to ${max} guest${max === 1 ? '' : 's'}` : "This RSVP is just for you (no extra guests)");
  const rawNames = Array.isArray(b.guestNames) ? b.guestNames : [];
  const guestNames = [];
  for (let i = 0; i < guests; i++) {
    const n = s(rawNames[i], 80) || (org ? `Guest ${i + 1}` : '');
    if (!n) fail(400, `Enter the name of guest ${i + 1}`);
    if (n.length > 80) fail(400, `Guest ${i + 1}'s name must be 80 characters or fewer`);
    guestNames.push(n);
  }
  const dietary = coming ? field('dietary', 'Dietary needs', 200) : '';
  const accessibility = coming ? field('accessibility', 'Accessibility needs', 200) : '';
  const note = field('note', 'Note to the host', 500);
  // v3.0.10: the organizer's own question
  let answer = '';
  const q = cfg && cfg.question;
  if (q || (org && b.answer)) {
    answer = s(b.answer, 300);
    if (answer.length > 300) fail(400, 'Your answer must be 300 characters or fewer');
    if (!answer && q && q.mode === 'required' && !org) fail(400, `Please answer: ${q.label}`);
  }
  return { response, firstName, lastName, email, phone, guests, guestNames, dietary, accessibility, note, answer };
}
