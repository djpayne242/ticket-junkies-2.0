// RSVP for events: the organizer's settings and the guest's reply form.
// Same rules as class-tj-rsvp.php (WordPress plugin).
// Free plan: up to RSVP_FREE replies per event. Unlimited RSVP: RSVP_PRICE for RSVP_DAYS days (paid like a pass).

export const RSVP_FREE = 20;
export const RSVP_PRICE = 30;
export const RSVP_DAYS = 30;
export const RSVP_MAX_GUESTS = 10;
// optional questions on the form: off | optional | required
export const RSVP_ASK = ['phone', 'dietary', 'accessibility', 'note'];
const ASK_MODES = ['off', 'optional', 'required'];
export const RSVP_ASK_DEFAULT = { phone: 'optional', dietary: 'optional', accessibility: 'optional', note: 'optional' };
export const RSVP_RESPONSES = ['yes', 'maybe', 'no'];

const s = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max + 1);
const emailOk = (e) => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(e) && e.length <= 160;

/** Organizer's RSVP settings from the event form. Off → null. Keeps the invite key (never taken from the browser). */
export function cleanRsvpSettings(v, old, endIso, fail, newKey) {
  if (!v || typeof v !== 'object' || !v.on) return null;
  let deadline = null;
  if (v.deadline !== undefined && v.deadline !== null && String(v.deadline).trim() !== '') {
    const d = new Date(v.deadline);
    if (isNaN(d)) fail(400, 'The "RSVP by" date is not a valid date');
    if (endIso && d > new Date(endIso)) fail(400, 'The "RSVP by" date must be before the event ends');
    deadline = d.toISOString();
  }
  const maxGuests = v.maxGuests === undefined || v.maxGuests === null || v.maxGuests === '' ? 0 : Number(v.maxGuests);
  if (!Number.isInteger(maxGuests) || maxGuests < 0 || maxGuests > RSVP_MAX_GUESTS) fail(400, `Extra guests per reply must be a whole number from 0 to ${RSVP_MAX_GUESTS}`);
  const ask = {};
  const src = v.ask && typeof v.ask === 'object' ? v.ask : {};
  for (const k of RSVP_ASK) ask[k] = ASK_MODES.includes(src[k]) ? src[k] : RSVP_ASK_DEFAULT[k];
  const key = old && /^[0-9a-f]{16}$/.test(old.key || '') ? old.key : newKey();
  return { on: true, deadline, maxGuests, ask, key };
}

/** Settings the public RSVP form needs (no invite key). */
export function rsvpSettingsOut(r) {
  return { deadline: r.deadline || null, maxGuests: r.maxGuests || 0, ask: { ...RSVP_ASK_DEFAULT, ...(r.ask || {}) } };
}

/** Why the form is closed right now ('' = open). Does not include the free-plan limit (the server adds 'full'). */
export function rsvpClosed(ev, now = Date.now()) {
  if (!ev.rsvp || !ev.rsvp.on) return 'off';
  if (ev.status === 'cancelled') return 'cancelled';
  if (new Date(ev.endsAt || ev.startsAt).getTime() <= now) return 'ended';
  if (ev.rsvp.deadline && new Date(ev.rsvp.deadline).getTime() <= now) return 'deadline';
  return '';
}
export const RSVP_CLOSED_TEXT = {
  off: 'RSVP is turned off for this event.',
  cancelled: 'This event has been cancelled.',
  ended: 'This event has already ended.',
  deadline: 'RSVPs for this event are closed.',
  full: "This event isn't taking more RSVPs right now. Please contact the host.",
};

/** A guest's reply, checked against the organizer's settings. */
export function rsvpInput(b, cfg, fail) {
  b = b && typeof b === 'object' ? b : {};
  const ask = { ...RSVP_ASK_DEFAULT, ...((cfg && cfg.ask) || {}) };
  const response = RSVP_RESPONSES.includes(b.response) ? b.response : fail(400, 'Choose Yes, Maybe or No');
  const firstName = s(b.firstName, 60), lastName = s(b.lastName, 60);
  if (!firstName) fail(400, 'First name is required');
  if (!lastName) fail(400, 'Last name is required');
  if (firstName.length > 60 || lastName.length > 60) fail(400, 'Names must be 60 characters or fewer');
  const email = s(b.email, 160).toLowerCase();
  if (!email) fail(400, 'Email is required');
  if (!emailOk(email)) fail(400, 'Enter a valid email address');
  const field = (key, label, max) => {
    if (ask[key] === 'off') return '';
    const v = s(b[key], max);
    if (v.length > max) fail(400, `${label} must be ${max} characters or fewer`);
    if (!v && ask[key] === 'required') fail(400, `${label} is required`);
    return v;
  };
  const phone = field('phone', 'Phone number', 30);
  if (phone && !/^[+()\d\s.-]{7,30}$/.test(phone)) fail(400, 'Enter a valid phone number');
  const coming = response !== 'no';
  const max = (cfg && cfg.maxGuests) || 0;
  let guests = coming ? Number(b.guests === undefined || b.guests === '' || b.guests === null ? 0 : b.guests) : 0;
  if (!Number.isInteger(guests) || guests < 0) fail(400, 'Number of guests is not valid');
  if (guests > max) fail(400, max ? `You can bring up to ${max} guest${max === 1 ? '' : 's'}` : "This RSVP is just for you (no extra guests)");
  const rawNames = Array.isArray(b.guestNames) ? b.guestNames : [];
  const guestNames = [];
  for (let i = 0; i < guests; i++) {
    const n = s(rawNames[i], 80);
    if (!n) fail(400, `Enter the name of guest ${i + 1}`);
    if (n.length > 80) fail(400, `Guest ${i + 1}'s name must be 80 characters or fewer`);
    guestNames.push(n);
  }
  const dietary = coming ? field('dietary', 'Dietary needs', 200) : '';
  const accessibility = coming ? field('accessibility', 'Accessibility needs', 200) : '';
  const note = field('note', 'Note to the host', 500);
  return { response, firstName, lastName, email, phone, guests, guestNames, dietary, accessibility, note };
}
