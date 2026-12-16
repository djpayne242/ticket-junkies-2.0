// TicketJunkies.com — event ticketing platform server
// Zero-dependency Node.js server: JSON API + static frontend + JSON file database.
// Run:  node server.mjs [port]      (default port 4321)

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { qrPng, qrSvg, qrMatrix } from './qr.mjs';
import { geocodePlace, forecast, validLatLng, publicHolidays } from './geo.mjs';
import { cleanSeating, takenSeats, assignSeats, publicSeating, seatCapFor, tierSeated } from './seating.mjs';
import { CF_API, cleanPpvSettings, ppvSettingsView, ppvMissing, cleanEventPpv, ppvGate, ppvWindow, deviceHash, validDevice, signStreamToken, cfClient, inputOut, testInput, playerUrl, customerCodeOf, PPV_CODE_RE, cleanCode, BAD_ORDER } from './ppv.mjs';
import { cleanRsvpSettings, rsvpSettingsOut, rsvpClosed, rsvpInput, RSVP_CLOSED_TEXT, cleanRsvpGlobal, rsvpMetaOut, RSVP_GROUPS, RSVP_GLOBAL_DEFAULT } from './rsvp.mjs';
import { toPdf, toDocx, toXlsx, toCsv, ticketsPdf, jpegInfo, printSheetPdf } from './exporters.mjs';
import { createNotifier, emailLayout, detailTable, escHtml as h, normalizePhone, ticketEmailBlock, TICKET_DESIGNS } from './notify.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const UPLOADS = path.join(PUBLIC, 'uploads');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PORT = Number(process.argv[2] || process.env.PORT || 4321);
const MAX_BODY = 8 * 1024 * 1024;
const SESSION_DAYS = 30;

// The built-in categories (Admin → Settings → Event categories can add, rename and reorder them: categoryNames())
export const CATEGORIES = ['Music', 'Nightlife', 'Comedy', 'Food & Drink', 'Sports', 'Arts', 'Business', 'Community'];
const FEE_PERCENT = 0.035;   // service fee: 3.5% + $0.99 per paid ticket
const FEE_FIXED = 0.99;
const RAW_SENT = Symbol('raw response already sent');
const RECAPTCHA_TEST_SITE = '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI';   // Google's public test keys
const RECAPTCHA_TEST_SECRET = '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe';

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS, { recursive: true });

// ---------- helpers ----------
const newId = (p) => `${p}_${crypto.randomBytes(8).toString('hex')}`;
const round2 = (n) => Math.round(n * 100) / 100;
// Draft and private events are never shown to the public (private = sold only as printed tickets)
const hiddenStatus = (s) => s === 'draft' || s === 'private';
const ticketFee = (price) => {
  const s = (db && db.settings) || { feePercent: FEE_PERCENT, feeFixed: FEE_FIXED };
  return price > 0 ? round2(price * s.feePercent + s.feeFixed) : 0;
};
// v3.0.20: service fee per event. An admin can switch the fee off for one event (ev.feeOff).
// The organizer picks who pays it (ev.feePayer): 'buyer' = added on top of the ticket price (default),
// 'organizer' = buyers pay exactly the ticket price and the fee comes out of the organizer's ticket money.
const feePayerOf = (ev) => (ev && ev.feePayer === 'organizer' ? 'organizer' : 'buyer');
const evTicketFee = (ev, price) => (ev && ev.feeOff ? 0 : ticketFee(price));
const buyerFee = (ev, price) => (feePayerOf(ev) === 'organizer' ? 0 : evTicketFee(ev, price));
const orgFee = (ev, price) => (feePayerOf(ev) === 'organizer' ? evTicketFee(ev, price) : 0);

function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const ref = Buffer.from(hash, 'hex');
  return ref.length === test.length && crypto.timingSafeEqual(test, ref);
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, msg) => { throw new HttpError(status, msg); };

function str(v, { name, max = 200, required = false } = {}) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) fail(400, `${name} is required`);
  if (s.length > max) fail(400, `${name} must be ${max} characters or fewer`);
  return s;
}

// ---------- pretty event addresses: /event/<slug>/ ----------
function slugify(title) {
  let s = String(title || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '');
  s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (s.length > 70) s = s.slice(0, 70).replace(/-+$/, '');
  return s || 'event';
}
/** Every event gets a unique slug from its title; fixed once published (so shared links keep working). Oldest first. */
function ensureSlugs() {
  if (!db || !Array.isArray(db.events)) return;
  const evs = [...db.events].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  for (const ev of evs) {
    const base = slugify(ev.title);
    if (ev.slug && (ev.status !== 'draft' || new RegExp('^' + base + '(-\\d+)?$').test(ev.slug))) continue;
    const taken = new Set(db.events.filter((o) => o !== ev && o.slug).map((o) => o.slug));
    let slug = base, n = 2;
    while (taken.has(slug) || slug.startsWith('evt_')) slug = base + '-' + n++;
    ev.slug = slug;
  }
}
const eventPath = (ev) => (ev && ev.slug ? `/event/${ev.slug}/` : `/#/event/${ev ? ev.id : ''}`);
// v3.0.15: event-name links: https://afro-nights-party.ticketjunkies.com/ (Admin → Settings → 🔗 Event links).
// Needs a wildcard DNS record + certificate for *.domain at the host; off until the admin switches it on.
// Opening such a link sends the visitor to the event's page (/event/<slug>/); the /event/<slug>/ links keep working.
const evLinks = () => (db.settings.eventLinks ||= { subdomains: false, domain: '' });
const siteHost = () => { try { return new URL(site()).hostname.toLowerCase(); } catch { return ''; } };
const baseDomain = () => String(evLinks().domain || siteHost()).replace(/^www\./i, '').toLowerCase();
const subLabel = (slug) => String(slug || '').toLowerCase().slice(0, 63).replace(/-+$/, '');
function eventSubUrl(ev) {
  if (!ev || !ev.slug || !evLinks().subdomains || hiddenStatus(ev.status) || !baseDomain()) return '';
  let u; try { u = new URL(site()); } catch { return ''; }
  return `${u.protocol}//${subLabel(ev.slug)}.${baseDomain()}${u.port ? ':' + u.port : ''}/`;
}
/** A request for <event-name>.domain → that event's page (or the home page). ?tj_sub_ping=1 answers the setup test. */
function subdomainGate(req, res) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().split(':')[0].toLowerCase();
  const dom = baseDomain();
  if (!dom || !host.endsWith('.' + dom)) return false;
  const label = host.slice(0, -dom.length - 1);
  if (!label || label.includes('.') || label === 'www') return false;
  if (/[?&]tj_sub_ping=1(&|$)/.test(req.url || '')) { res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); res.end('tj-sub-ok'); return true; }
  const ev = db.events.find((e) => e.slug && subLabel(e.slug) === label && !hiddenStatus(e.status));
  res.writeHead(302, { Location: site() + (ev ? eventPath(ev) : '/'), 'Cache-Control': 'no-store' });
  res.end();
  return true;
}
const findEvent = (idOrSlug) => db.events.find((e) => e.id === idOrSlug) || (/^[a-z0-9][a-z0-9-]*$/.test(String(idOrSlug)) ? db.events.find((e) => e.slug === idOrSlug) : undefined);

// ---------- database ----------
let db;
function saveDb() {
  ensureSlugs();
  const tmp = DB_FILE + '.tmp';
  // Compact JSON: noticeably faster to write as the number of orders grows.
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
function loadDb() {
  if (fs.existsSync(DB_FILE)) {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } else {
    db = { users: [], events: [], orders: [], sessions: {} };
    seed();
  }
  migrate();
  applyBundledFlyers();
  saveDb();
}

// Ready-made flyers for the demo events (public/flyers). Added once per event, only when it has no picture yet,
// so a flyer the organizer uploads is never replaced.
const BUNDLED_FLYERS = {
  'Friday Night Afrobeats Takeover': 'friday-night-afrobeats-takeover',
  'Island Vibes Summer Fest': 'island-vibes-summer-fest',
  'Startup Pitch Night': 'startup-pitch-night',
  'Laugh Out Loud Comedy Night': 'laugh-out-loud-comedy-night',
  'Taste of the Islands Food Festival': 'taste-of-the-islands-food-festival',
  'Junkanoo Rush Experience': 'junkanoo-rush-experience',
};
function applyBundledFlyers() {
  db.settings.bundledFlyers ||= {};
  for (const e of db.events) {
    const slug = BUNDLED_FLYERS[String(e.title || '').trim()];
    if (!slug || e.imageUrl || db.settings.bundledFlyers[e.id]) continue;
    if (!fs.existsSync(path.join(PUBLIC, 'flyers', slug + '.jpg'))) continue;
    e.imageUrl = `/flyers/${slug}.jpg`;
    e.imageShareUrl = `/flyers/${slug}-share.jpg`;
    db.settings.bundledFlyers[e.id] = slug;
  }
}

// Upgrades older databases and guarantees an administrator account exists.
function migrate() {
  // The admin Sandbox was removed: clear any simulated test orders and test messages it left behind
  // (they never counted toward sales or ticket inventory).
  if (Array.isArray(db.orders) && db.orders.some((o) => o.test)) db.orders = db.orders.filter((o) => !o.test);
  if (Array.isArray(db.notifications) && db.notifications.some((n) => n.test)) db.notifications = db.notifications.filter((n) => !n.test);
  // "Promoter" was renamed to "Organizer": upgrade older saved data once.
  for (const u of db.users || []) { if (u.role === 'promoter') u.role = 'organizer'; if (u.name === 'Demo Promoter') u.name = 'Demo Organizer'; }
  for (const e of db.events || []) if (e.promoterId !== undefined) { e.organizerId ??= e.promoterId; delete e.promoterId; }
  const aa = db.settings?.notifications?.adminAlerts;
  if (aa && aa.promoterSignup !== undefined) { aa.organizerSignup ??= aa.promoterSignup; delete aa.promoterSignup; }
  // Demo account login and saved message history: replace the old wording too.
  const oldDemo = (db.users || []).find((u) => u.email === 'promoter@ticketjunkies.com');
  if (oldDemo && !(db.users || []).some((u) => u.email === 'organizer@ticketjunkies.com')) {
    oldDemo.email = 'organizer@ticketjunkies.com';
    oldDemo.passwordHash = hashPassword('organizer123');
  }
  const reword = (v) => typeof v !== 'string' ? v : v
    .replace(/promoter@ticketjunkies\.com/g, 'organizer@ticketjunkies.com')
    .replace(/\bPROMOTERS?\b/g, (w) => w.replace('PROMOTER', 'ORGANIZER'))
    .replace(/\bPromoter/g, 'Organizer')
    .replace(/\bpromoter/g, 'organizer');
  for (const n of db.notifications || []) for (const k of ['tag', 'to', 'subject', 'html', 'text', 'detail']) if (n[k] !== undefined) n[k] = reword(n[k]);
  for (const o of db.orders || []) for (const k of ['buyerEmail', 'issuedBy', 'compNote']) if (o[k] !== undefined) o[k] = reword(o[k]);
  for (const e of db.events || []) if (!e.organizerName) { const o = (db.users || []).find((u) => u.id === e.organizerId); if (o) e.organizerName = o.organization || o.name; }
  for (const e of db.events || []) if (!Array.isArray(e.organizers) && e.organizerName) e.organizers = [e.organizerName];
  if (!Array.isArray(db.organizers) || !Array.isArray(db.venues)) {
    db.organizers = Array.isArray(db.organizers) ? db.organizers : [];
    db.venues = Array.isArray(db.venues) ? db.venues : [];
    for (const u of db.users || []) if (u.role === 'organizer' && (u.organization || u.name) && !db.organizers.some((o) => norm(o.name) === norm(u.organization || u.name)))
      db.organizers.push({ id: newId('org'), name: u.organization || u.name, email: u.email, phone: u.phone || '', website: '', notes: '', userId: u.id, createdById: null, createdAt: u.createdAt || new Date().toISOString() });
    for (const e of db.events || []) syncDirectory(e, db.users.find((u) => u.id === e.organizerId));
  }
  for (const o of db.organizers || []) if (!o.userId) { const u = (db.users || []).find((x) => (x.role === 'organizer' || x.role === 'admin') && x.organization && norm(x.organization) === norm(o.name)); if (u) { o.userId = u.id; o.email ||= u.email; o.phone ||= u.phone || ''; } }
  // v3.0.5: organizer accounts that signed up before were missing from the Organizers list
  for (const u of db.users || []) if (u.role === 'organizer') orgForUser(u, true);
  for (const e of db.events || []) {
    if (!e.imageUrl || !/^\/uploads\/[\w-]+\.(png|jpe?g)$/.test(e.imageUrl)) continue;
    const opt = e.imageUrl.replace(/\.(png|jpe?g)$/, '-opt.jpg');
    if (fs.existsSync(path.join(PUBLIC, opt))) e.imageUrl = opt;
  }
  db.settings ||= { feePercent: FEE_PERCENT, feeFixed: FEE_FIXED };
  db.settings.notifications = {
    siteUrl: `http://localhost:${PORT}`, adminEmail: '', emailFrom: 'TicketJunkies <tickets@ticketjunkies.com>', replyTo: '',
    emailEnabled: false, resendApiKey: '', smsEnabled: false, twilioSid: '', twilioToken: '', twilioFrom: '',
    adminAlerts: { userSignup: true, organizerSignup: true, ticketSale: true, eventCreated: true },
    organizerWelcome: true, organizerWelcomeSubject: '', organizerWelcomeIntro: '', // v3.0.11: welcome email for new organizers (blank = default text)
    ...(db.settings.notifications || {}),
  };
  db.notifications ||= [];
  // Google reCAPTCHA v2 ("I'm not a robot"). Starts with Google's public TEST keys, which always pass
  // and show a red "for testing purposes only" notice. Replace them with real keys in Admin → Settings.
  db.settings.cardHashKey ||= crypto.randomBytes(32).toString('hex'); // secret for card fingerprints
  db.settings.captcha = {
    enabled: true, protectRegister: true, protectCheckout: true,
    siteKey: RECAPTCHA_TEST_SITE, secretKey: RECAPTCHA_TEST_SECRET,
    ...(db.settings.captcha || {}),
  };
  db.settings.maps = {
    googleMapsKey: '', country: 'Bahamas',
    weatherPlace: 'Nassau, Bahamas', weatherLat: 25.0582, weatherLng: -77.3431,
    ...(db.settings.maps || {}),
  };
  db.settings.security = { sessionHours: 720, adminSessionHours: 720, idleMinutes: 0, maxAttempts: 5, lockMinutes: 15, allowReset: true, resetMinutes: 60, minPassword: 8, ...(db.settings.security || {}) };
  db.resets ||= [];
  db.settings.preloader = { enabled: true, icon: 'logo', customUrl: '', size: 56, animation: 'pulse', speed: 'normal', background: 'page', ...(db.settings.preloader || {}) };
  db.settings.clock = { style: 'classic', seconds: true, ...(db.settings.clock || {}) };
  for (const u of db.users) u.phone ??= '';
  for (const o of db.orders) {
    o.key ||= crypto.randomBytes(12).toString('hex'); o.buyerPhone ??= '';
    // orders placed before card reporting existed: best-effort details from the last 4 digits
    o.cardBrand ??= o.cardLast4 ? (o.cardLast4 === '4242' ? 'Visa' : 'Card') : '';
    o.cardHolder ??= o.cardLast4 ? o.buyerName : '';
    o.cardFingerprint ??= o.cardLast4 ? 'legacy_' + o.cardLast4 : '';
  }
  for (const u of db.users) if (u.suspended === undefined) u.suspended = false;
  for (const o of db.orders) o.status ||= 'paid';
  if (!db.users.some((u) => u.role === 'admin')) {
    db.users.push({
      id: newId('usr'), name: 'Site Administrator', email: 'admin@ticketjunkies.com',
      passwordHash: hashPassword('admin12345'), role: 'admin', organization: 'TicketJunkies.com',
      suspended: false, createdAt: new Date().toISOString(),
    });
    console.log('Created administrator account: admin@ticketjunkies.com / admin12345 (change this password!)');
  }
}

function seed() {
  const now = Date.now();
  const day = 86400000;
  const organizer = {
    id: newId('usr'), name: 'Demo Organizer', email: 'organizer@ticketjunkies.com',
    passwordHash: hashPassword('organizer123'), role: 'organizer',
    organization: 'Junkie Nights Entertainment', createdAt: new Date().toISOString(),
  };
  const fan = {
    id: newId('usr'), name: 'Demo Fan', email: 'fan@ticketjunkies.com',
    passwordHash: hashPassword('fan12345'), role: 'user', organization: '',
    createdAt: new Date().toISOString(),
  };
  db.users.push(organizer, fan);
  const at = (d, h) => { const x = new Date(now + d * day); x.setHours(h, 0, 0, 0); return x.toISOString(); };
  const tier = (name, price, quantity) => ({ id: newId('tier'), name, price, quantity, sold: 0 });
  const samples = [
    ['Island Vibes Summer Fest', 'Music', 'An all-day open-air festival with live bands, DJs, food vendors and island vibes until sunset. Bring your crew!', 9, 14, 23, 'Paradise Beach Grounds', '1 Ocean Drive', 'Nassau', [tier('General Admission', 45, 800, 312), tier('VIP Lounge', 120, 120, 64)]],
    ['Friday Night Afrobeats Takeover', 'Nightlife', 'The hottest Afrobeats, Amapiano and Dancehall all night long with special guest DJs.', 4, 22, 4, 'Club Velocity', '88 Bay Street', 'Nassau', [tier('Early Bird', 20, 150, 150), tier('Regular', 30, 300, 121), tier('VIP Table (6 ppl)', 400, 10, 3)]],
    ['Laugh Out Loud Comedy Night', 'Comedy', 'Five of the funniest comedians in the Caribbean on one stage. 18+ show.', 15, 20, 23, 'The Grand Theatre', '12 Shirley Street', 'Nassau', [tier('Standard Seat', 35, 250, 98), tier('Front Row', 65, 30, 12)]],
    ['Taste of the Islands Food Festival', 'Food & Drink', 'Sample dishes from 40+ local chefs, rum tastings, cooking demos and live music.', 21, 12, 20, 'Arawak Cay', 'West Bay Street', 'Nassau', [tier('Day Pass', 25, 1000, 220), tier('Tasting Pass + Drinks', 60, 200, 41)]],
    ['Startup Pitch Night', 'Business', 'Local founders pitch to investors. Networking, drinks and inspiration.', 12, 18, 21, 'Innovation Hub', '45 East Street', 'Nassau', [tier('Free RSVP', 0, 120, 37)]],
    ['Junkanoo Rush Experience', 'Community', 'Feel the rhythm of cowbells and goatskin drums. A family-friendly celebration of culture.', 35, 16, 22, 'Rawson Square', 'Bay Street', 'Nassau', [tier('Bleacher Seat', 15, 2000, 410), tier('Premium Stand', 50, 300, 88)]],
  ];
  for (const [title, category, description, d, h1, h2, venue, address, city, tiers] of samples) {
    db.events.push({
      id: newId('evt'), organizerId: organizer.id, title, category, description,
      startsAt: at(d, h1), endsAt: at(h2 < h1 ? d + 1 : d, h2),
      venue, address, city, imageUrl: '', status: 'published', tiers,
      createdAt: new Date().toISOString(),
    });
  }
}

// ---------- sessions ----------
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
// Log-in & security settings (Admin → Settings → Log in & security)
const SEC = () => db.settings.security;
const sessionMs = (user) => (user.role === 'admin' ? SEC().adminSessionHours : SEC().sessionHours) * 3600000;
// v3.0.36: the page checks in while someone is using it (mouse, keys, scrolling), so this grace only covers the gap between check-ins
const IDLE_GRACE_MS = 150000;
let sessSaveT = null;
const saveSessionsSoon = () => { if (!sessSaveT) sessSaveT = setTimeout(() => { sessSaveT = null; saveDb(); }, 10000); };
function currentUser(req) {
  const token = parseCookies(req).tj_session;
  const s = token && db.sessions[token];
  if (!s) return null;
  const now = Date.now();
  const user = db.users.find((u) => u.id === s.userId);
  const created = s.created || s.expires - SESSION_DAYS * 86400000;
  const idle = SEC().idleMinutes * 60000;
  // Ends the session when it is past its time limit, or nobody used it for longer than the idle limit.
  if (!user || s.expires < now || created + Math.min(s.ms || Infinity, sessionMs(user)) < now || (idle && s.lastSeen && now - s.lastSeen > idle + IDLE_GRACE_MS)) { delete db.sessions[token]; saveSessionsSoon(); return null; }
  if (!s.lastSeen || now - s.lastSeen > 60000) { s.lastSeen = now; saveSessionsSoon(); }
  // Door scanner accounts stop working the moment their organizer turns them off
  return !user.suspended && (user.role !== 'scanner' || scannerUsable(user)) ? user : null;
}
// v3.0.15: each person chooses how long they stay logged in (never longer than the site limit in Admin → Settings)
// and whether closing the browser logs them out (a cookie without Max-Age ends with the browser).
const KEEP_HOURS = [0, 1, 8, 24, 168, 720];
const loginPrefs = (u) => ({ keepHours: KEEP_HOURS.includes(Number(u.loginKeep)) ? Number(u.loginKeep) : 0, closeOnExit: !!u.loginClose });
const sessionLen = (user) => { const max = sessionMs(user), k = loginPrefs(user).keepHours; return k ? Math.min(max, k * 3600000) : max; };
function setLoginPrefs(u, body) {
  if (body.keepHours !== undefined && body.keepHours !== '') { const k = Number(body.keepHours); if (!KEEP_HOURS.includes(k)) fail(400, 'Choose how long to stay logged in'); u.loginKeep = k; }
  if (body.closeOnExit !== undefined) u.loginClose = body.closeOnExit === true || body.closeOnExit === 'true' || body.closeOnExit === '1' || body.closeOnExit === 'on' || body.closeOnExit === 1;
}
function sessionCookie(res, token, s) {
  // Secure: on https the log-in cookie is never sent over a plain http connection.
  const secure = res.req && requestOrigin(res.req).startsWith('https:') ? '; Secure' : '';
  const age = s.close ? '' : `; Max-Age=${Math.max(1, Math.round((s.created + s.ms - Date.now()) / 1000))}`;
  res.setHeader('Set-Cookie', `tj_session=${token}; HttpOnly; Path=/; SameSite=Lax${age}${secure}`);
}
function startSession(res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now(), ms = sessionLen(user);
  db.sessions[token] = { userId: user.id, created: now, lastSeen: now, expires: now + ms, ms, close: loginPrefs(user).closeOnExit };
  sessionCookie(res, token, db.sessions[token]);
}
function checkPassword(pw, label = 'Password') {
  const n = SEC().minPassword;
  if (pw.length < n) fail(400, `${label} must be at least ${n} characters`);
  if (pw.length > 200) fail(400, `${label} is too long`);
}
const durLabel = (min) => min % 1440 === 0 ? `${min / 1440} day${min === 1440 ? '' : 's'}` : min % 60 === 0 ? `${min / 60} hour${min === 60 ? '' : 's'}` : `${min} minute${min === 1 ? "" : "s"}`;
const sha256 = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const loginFails = new Map(); // email -> { count, until }
const publicUser = (u) => u && ({ id: u.id, name: u.name, email: u.email, phone: u.phone || '', role: u.role, organization: u.organization, suspended: !!u.suspended, dashLayout: u.dashLayout || '', adminLayout: u.adminLayout || '', ...(u.role === 'scanner' ? { username: u.username || '', scannerFor: (() => { const r = scannerRec(u); const o = scannerOrg(r); return o ? o.organization || o.name : ''; })() } : {}) });
const requireUser = (req) => currentUser(req) || fail(401, 'Please log in first');
function requireOrganizer(req) {
  const u = requireUser(req);
  if (u.role !== 'organizer' && u.role !== 'admin') fail(403, 'Only organizer accounts can do this');
  return u;
}
function requireAdmin(req) {
  const u = requireUser(req);
  if (u.role !== 'admin') fail(403, 'Administrator access required');
  return u;
}

// ---------- event shaping & validation ----------
// Every date/time in a recurring series (organizers and admins also see drafts and cancelled dates).
function seriesDates(ev, viewer) {
  const owner = !!viewer && (viewer.id === ev.organizerId || viewer.role === 'admin');
  return db.events
    .filter((e) => e.seriesId === ev.seriesId && (owner || e.status === 'published'))
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt))
    .map((e) => ({ id: e.id, startsAt: e.startsAt, endsAt: e.endsAt, status: e.status, sessionLabel: e.sessionLabel || '',
      soldOut: e.tiers.filter((t) => isPublicTier(t)).every((t) => t.quantity - t.sold <= 0) }));
}
function publicEvent(ev, viewer) {
  const organizer = db.users.find((u) => u.id === ev.organizerId);
  const mine = boughtBy(viewer, ev.id);
  const own = !!viewer && (viewer.id === ev.organizerId || viewer.role === 'admin');
  const seatCache = {};
  const seatCap = (t) => seatCapFor(ev, t, db.orders, seatCache);
  return {
    id: ev.id, title: ev.title, category: ev.category, tags: Array.isArray(ev.tags) ? ev.tags : [], description: ev.description,
    startsAt: ev.startsAt, endsAt: ev.endsAt, venue: ev.venue, address: ev.address, city: ev.city,
    format: ev.format === 'virtual' ? 'virtual' : 'in_person',
    // the join link is only for the organizer and people with tickets
    onlineUrl: ev.format === 'virtual' && (own || Object.values(mine).some((n) => n > 0)) ? ev.onlineUrl || '' : '',
    seating: publicSeating(ev, db.orders),
    rsvp: rsvpPublic(ev, own),
    ppv: ppvPublic(ev, own),
    imageUrl: ev.imageUrl, imageShareUrl: ev.imageShareUrl || '', flyers: Array.isArray(ev.flyers) ? ev.flyers : [], imageLabel: ev.imageLabel || '', status: ev.status, featured: !!ev.featured, slug: ev.slug || '', url: eventPath(ev), shareUrl: eventSubUrl(ev), views: ev.views || 0, venueId: venueIdFor(ev.venue, ev.city),
    lat: Number.isFinite(ev.lat) ? ev.lat : null, lng: Number.isFinite(ev.lng) ? ev.lng : null, geoPrecision: ev.geoPrecision || null,
    postponed: ev.postponed && typeof ev.postponed === 'object' ? { from: ev.postponed.from || '', tba: !!ev.postponed.tba, note: ev.postponed.note || '', at: ev.postponed.at || '' } : null,
    organizer: ev.organizerName || (organizer ? (organizer.organization || organizer.name) : 'Unknown'),
    organizers: eventOrganizers(ev), organizerProfiles: organizerProfiles(ev), extraVenues: ev.extraVenues || [],
    schedule: ev.schedule || 'single', seriesId: ev.seriesId || null, sessionLabel: ev.sessionLabel || '',
    series: ev.seriesId ? seriesDates(ev, viewer) : [],
    organizerName: ev.organizerName || (organizer ? (organizer.organization || organizer.name) : ''),
    isOwner: !!viewer && (viewer.id === ev.organizerId || viewer.role === 'admin'),
    feePayer: feePayerOf(ev), feeOff: !!ev.feeOff,
    sponsors: Array.isArray(ev.sponsors) ? ev.sponsors : [],
    // Private ticket types (comps, guest list, staff…) are only visible to the event's organizer and admins.
    // Cancelled ticket types are shown like private ones (owner and admins only); deleted ones are never shown.
    tiers: ev.tiers.filter((t) => !t.deleted && (isPublicTier(t) || (!!viewer && (viewer.id === ev.organizerId || viewer.role === 'admin'))))
      .map((t) => ({ id: t.id, name: t.name, description: t.description || '', visibility: t.visibility === 'private' || t.cancelled ? 'private' : 'public', cancelled: !!t.cancelled, kind: tierKind(t), price: t.price, suggested: t.suggested ?? null, salesStart: t.salesStart || null, salesEnd: t.salesEnd || null, saleState: tierSaleState(t), onSale: tierOnSale(t), maxPerPerson: t.maxPerPerson || null, boughtByYou: mine[t.id] || 0, remaining: Math.max(0, Math.min(t.quantity - t.sold, seatCap(t))), seated: !!ev.seating && t.seated !== false, fee: buyerFee(ev, t.price), addons: publicAddons(t), addonPick: t.addonPick === 'one' ? 'one' : 'many' })),
  };
}
// Cancelled ticket types (sales stopped) and deleted ones are never for sale; tickets already sold stay valid.
const isPublicTier = (t) => t.visibility !== 'private' && !t.cancelled && !t.deleted;
const TICKET_KINDS = ['paid', 'free', 'donation'];
// Older ticket types have no kind: $0 = free, anything else = paid
function tierKind(t) { return TICKET_KINDS.includes(t.kind) ? t.kind : (t.price > 0 ? 'paid' : 'free'); }
// ---------- products sold with a ticket type (e.g. a T-shirt or a hat), each with optional choices such as sizes ----------
const publicAddons = (t) => (Array.isArray(t.addons) ? t.addons : []).map((a) => ({ id: a.id, name: a.name, price: a.price, choiceLabel: a.choiceLabel || '', choices: Array.isArray(a.choices) ? a.choices : [] }));
function cleanAddons(list, tierName, oldList) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) fail(400, `Products for "${tierName}" are not valid`);
  if (list.length > 10) fail(400, `"${tierName}" can have up to 10 products`);
  const old = Array.isArray(oldList) ? oldList : [];
  return list.map((a, k) => {
    if (!a || typeof a !== 'object') a = {};
    const name = str(a.name, { name: `Product #${k + 1} name for "${tierName}"`, max: 60, required: true });
    const price = round2(Number(a.price === '' || a.price === undefined || a.price === null ? NaN : a.price));
    if (!Number.isFinite(price) || price < 0 || price > 10000) fail(400, `Price for the product "${name}" must be between 0 and 10,000`);
    const choiceLabel = str(a.choiceLabel, { name: `Choice name for "${name}"`, max: 30 });
    const raw = Array.isArray(a.choices) ? a.choices : [];
    const choices = [...new Set(raw.map((c) => String(c ?? '').trim()).filter(Boolean))];
    if (choices.length > 30) fail(400, `"${name}" can have up to 30 choices`);
    if (choices.some((c) => c.length > 40)) fail(400, `Each choice for "${name}" must be 40 characters or fewer`);
    const keep = a.id && old.find((o) => o.id === a.id);
    return { id: keep ? keep.id : newId('addon'), name, price, choiceLabel, choices };
  });
}
// Products the buyer added: [{ tierId, addonId, choice, qty }] → checked lines (only for ticket types in this order)
function orderExtras(ev, body, lines, force = false) {
  const list = Array.isArray(body.extras) ? body.extras.slice(0, 200) : [];
  const out = [];
  for (const x of list) {
    if (!x || typeof x !== 'object') continue;
    const qty = Number(x.qty);
    if (!qty) continue;
    if (!Number.isInteger(qty) || qty < 0 || qty > 50) fail(400, 'You can add up to 50 of each product');
    const line = lines.find((l) => l.tier.id === x.tierId);
    if (!line) fail(400, 'Products can only be bought together with their ticket');
    const ad = (line.tier.addons || []).find((a) => a.id === x.addonId);
    if (!ad) fail(400, 'One of the products you picked is no longer available. Please pick it again.');
    let choice = '';
    if (ad.choices && ad.choices.length) {
      choice = String(x.choice ?? '').trim();
      if (!ad.choices.includes(choice)) fail(400, `Choose a ${(ad.choiceLabel || 'option').toLowerCase()} for "${ad.name}"`);
    }
    const same = out.find((e) => e.tierId === line.tier.id && e.addonId === ad.id && e.choice === choice);
    if (same) same.qty += qty;
    else out.push({ tierId: line.tier.id, tierName: line.tier.name, addonId: ad.id, name: ad.name, choiceLabel: ad.choiceLabel || '', choice, price: ad.price, qty });
  }
  if (!force) for (const e of out) if (e.qty > 50) fail(400, `You can add up to 50 of "${e.name}"`);
  // "Only one product" ticket types: one product in total for that ticket
  if (!force) for (const l of lines) if (l.tier.addonPick === 'one' && out.filter((e) => e.tierId === l.tier.id).reduce((a, e) => a + e.qty, 0) > 1) fail(400, `You can choose only one product with "${l.tier.name}"`);
  return out;
}
const extraLabel = (x) => `${x.qty} × ${x.name}${x.choice ? ` (${x.choiceLabel || 'Option'}: ${x.choice})` : ''}`;
// soon = sales not started · open = can be bought · closed = sales end has passed
function tierSaleState(t) {
  const now = Date.now();
  if (t.salesStart && new Date(t.salesStart).getTime() > now) return 'soon';
  if (t.salesEnd && new Date(t.salesEnd).getTime() <= now) return 'closed';
  return 'open';
}
const tierOnSale = (t) => tierSaleState(t) === 'open';
// tickets of each type this person already bought for the event (refunded and complimentary orders don't count)
function boughtBy(user, eventId) {
  const out = {};
  if (!user) return out;
  for (const o of db.orders) {
    if (o.userId !== user.id || o.eventId !== eventId || o.status === 'refunded' || o.comp) continue;
    for (const i of o.items) out[i.tierId] = (out[i.tierId] || 0) + i.qty;
  }
  return out;
}
// Lowest open public price, for "From $X" labels
function lowestPrice(tiers) {
  const avail = tiers.filter((t) => isPublicTier(t) && t.quantity - t.sold > 0);
  const open = avail.filter(tierOnSale);
  if (!open.length) {
    const next = avail.filter((t) => tierSaleState(t) === 'soon').map((t) => t.salesStart).sort()[0] || null;
    const closed = !next && avail.length > 0 && avail.every((t) => tierSaleState(t) === 'closed');
    return { priceFrom: null, priceKind: null, soldOut: !next && !closed, salesStart: next, salesClosed: closed };
  }
  const best = open.reduce((a, t) => (t.price < a.price || (t.price === a.price && tierKind(t) === 'paid') ? t : a), open[0]);
  return { priceFrom: best.price, priceKind: tierKind(best), soldOut: false };
}

// Extra flyers after the main one (the event page shows all of them as a slideshow). Up to 9 more, 10 in all.
const FLYERS_MAX = 9;
function cleanFlyers(list) {
  const out = [];
  for (const f of (Array.isArray(list) ? list : []).slice(0, 30)) {
    const url = cleanImageUrl(f && typeof f === 'object' ? f.url : f);
    if (!url || out.some((x) => x.url === url)) continue;
    const shareUrl = f && typeof f === 'object' && f.shareUrl ? cleanImageUrl(f.shareUrl) : '';
    const label = f && typeof f === 'object' ? String(f.label ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    out.push({ url, ...(shareUrl ? { shareUrl } : {}), ...(label ? { label } : {}) });
    if (out.length > FLYERS_MAX) fail(400, 'An event can have up to 10 flyers');
  }
  return out;
}
function cleanImageUrl(v) {
  const s = str(v, { name: 'Image URL', max: 500 });
  if (!s) return '';
  if (!/^(\/(uploads|cities|venues|flyers)\/[\w.-]+|https?:\/\/[^\s"'()\\<>]+)$/.test(s)) fail(400, 'Image URL is not valid');
  return s;
}

// ---------- Organizers & venues directory ----------
function norm(x) { return String(x || '').trim().toLowerCase().replace(/\s+/g, ' '); }
function joinNames(list) { return list.length <= 2 ? list.join(' & ') : list.slice(0, -1).join(', ') + ' & ' + list[list.length - 1]; }
function cleanOrganizers(list) {
  const out = [];
  for (const raw of (Array.isArray(list) ? list : []).slice(0, 20)) {
    const n = String(raw ?? '').trim().replace(/\s+/g, ' ');
    if (!n) continue;
    if (n.length > 100) fail(400, 'Each organizer name must be 100 characters or less');
    if (!out.some((x) => norm(x) === norm(n))) out.push(n);
  }
  if (out.length > 10) fail(400, 'An event can have at most 10 organizers');
  return out;
}
function cleanExtraVenues(list) {
  if (!Array.isArray(list)) return [];
  if (list.length > 9) fail(400, 'An event can have at most 10 venues');
  return list.map((v, i) => {
    const name = str(v?.name, { name: `Venue #${i + 2} name`, max: 120, required: true });
    const address = str(v?.address, { name: `Venue #${i + 2} address`, max: 200 });
    const city = str(v?.city, { name: `Venue #${i + 2} city`, max: 80 });
    const lat = Number(v?.lat), lng = Number(v?.lng);
    const ok = v?.lat != null && v?.lng != null && validLatLng(lat, lng);
    return { name, address, city, lat: ok ? Math.round(lat * 1e6) / 1e6 : null, lng: ok ? Math.round(lng * 1e6) / 1e6 : null };
  });
}
function eventOrganizers(e) { return Array.isArray(e.organizers) && e.organizers.length ? e.organizers : (e.organizerName ? [e.organizerName] : []); }
// Saved organizer details shown on the event page (logo, name, short description, contact).
function organizerProfiles(e) {
  return eventOrganizers(e).map((n) => {
    const o = (db.organizers || []).find((x) => norm(x.name) === norm(n)) || {};
    return { id: o.id || '', name: n, logoUrl: o.logoUrl || '', description: o.description || '', email: o.email || '', phone: o.phone || '', website: o.website || '', socials: o.socials || {} };
  });
}
function cleanLogoUrl(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (s.length > 500 || !(/^\/uploads\/[\w.-]+$/.test(s) || /^\/sponsors\/[\w.-]+$/.test(s) || /^https?:\/\/\S+$/i.test(s))) fail(400, 'Please upload the logo again');
  return s;
}
function eventVenueNames(e) { return [e.venue, ...(e.extraVenues || []).map((v) => v.name)].filter(Boolean); }
// Adds organizers / venues used on an event to the saved lists, so they can be picked next time.
function syncDirectory(ev, user) {
  db.organizers ||= []; db.venues ||= [];
  const now = new Date().toISOString();
  for (const n of eventOrganizers(ev)) {
    if (!db.organizers.some((o) => norm(o.name) === norm(n))) db.organizers.push({ id: newId('org'), name: n, email: '', phone: '', website: '', notes: '', userId: (user?.role === 'organizer' || user?.role === 'admin') && norm(user.organization || user.name) === norm(n) ? user.id : null, createdById: user?.id || null, createdAt: now });
  }
  const all = ev.format === 'virtual' ? [] : [{ name: ev.venue, address: ev.address, city: ev.city, lat: ev.lat, lng: ev.lng, geoPrecision: ev.geoPrecision }, ...(ev.extraVenues || [])];
  for (const v of all) {
    if (!v.name) continue;
    const hit = db.venues.find((x) => norm(x.name) === norm(v.name) && (!v.city || !x.city || norm(x.city) === norm(v.city)));
    if (!hit) db.venues.push({ id: newId('ven'), name: v.name, address: v.address || '', city: v.city || '', lat: validLatLng(v.lat, v.lng) ? v.lat : null, lng: validLatLng(v.lat, v.lng) ? v.lng : null, geoPrecision: validLatLng(v.lat, v.lng) ? (v.geoPrecision || 'pin') : null, phone: '', notes: '', createdById: user?.id || null, createdAt: now });
    else if (!validLatLng(hit.lat, hit.lng) && validLatLng(v.lat, v.lng)) { hit.lat = v.lat; hit.lng = v.lng; hit.geoPrecision = v.geoPrecision || 'pin'; }
  }
}

// The organizer account behind an organizer name: the saved organizer's linked account,
// else an account with the saved organizer's email, else an organizer account with that organization / name.
function accountForOrganizer(name) {
  const ok = (u) => u && u.role === 'organizer' && !u.suspended;
  const o = (db.organizers || []).find((x) => norm(x.name) === norm(name));
  let u = o && o.userId ? db.users.find((x) => x.id === o.userId) : null;
  if (ok(u)) return u;
  if (o && o.email) { u = db.users.find((x) => String(x.email || '').toLowerCase() === String(o.email).toLowerCase()); if (ok(u)) return u; }
  return db.users.find((x) => ok(x) && norm(x.organization || x.name) === norm(name)) || null;
}
// When an admin saves an event, it belongs to the account of its main (first) organizer,
// so it shows on that organizer's My Events. Returns { to, from } when the owner changed.
function followLeadOrganizer(list, actor) {
  if (!actor || actor.role !== 'admin' || !list.length) return null;
  const lead = eventOrganizers(list[0])[0];
  const to = lead ? accountForOrganizer(lead) : null;
  if (!to || to.id === list[0].organizerId) return null;
  const from = db.users.find((u) => u.id === list[0].organizerId) || null;
  for (const e of list) e.organizerId = to.id;
  const o = (db.organizers || []).find((x) => norm(x.name) === norm(lead));
  if (o && !o.userId) o.userId = to.id;
  return { to, from };
}
function assignedMail(ev, to, from, admin) {
  for (const [u, msg] of [[to, `"${ev.title}" was assigned to your account by a TicketJunkies administrator. You can now edit it, see sales and check guests in.`], [from, `"${ev.title}" was moved to another organizer by a TicketJunkies administrator.`]]) {
    if (u && u.email && u.id !== admin.id) mail(u.email, `Event ${u === to ? 'assigned to you' : 'moved'}: ${ev.title}`, { tag: 'organizer.eventAssigned', heading: u === to ? 'An event was assigned to you' : 'An event was moved', preheader: msg, body: `<p>${h(msg)}</p>`, cta: { label: 'Open dashboard', url: `${site()}/#/dashboard` } });
  }
}
/** Event tags: a list or "a, b, c". Leading # removed, spaces tidied, no repeats (any case); up to 10 tags of up to 30 characters. */
function cleanTags(v) {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
  const out = [], seen = new Set();
  for (const x of raw) {
    const t = String(x ?? '').replace(/^#+/, '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    if (t.length > 30) fail(400, `The tag "${t.slice(0, 30)}…" is too long. Tags can be up to 30 characters.`);
    if (seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase()); out.push(t);
  }
  if (out.length > 10) fail(400, 'Add up to 10 tags');
  return out;
}
function validateEvent(b, existing) {
  const title = str(b.title, { name: 'Title', max: 120, required: true });
  const category = categoryNames().includes(b.category) || (existing && b.category === existing.category) ? b.category : fail(400, 'Choose a valid category');
  const tags = cleanTags(b.tags);
  const description = str(b.description, { name: 'Description', max: 5000, required: true });
  const start = new Date(b.startsAt);
  if (isNaN(start)) fail(400, 'Start date/time is required');
  let end = b.endsAt ? new Date(b.endsAt) : new Date(start.getTime() + 3 * 3600000);
  if (isNaN(end) || end < start) fail(400, 'End time must be after the start time');
  const organizers = cleanOrganizers(Array.isArray(b.organizers) && b.organizers.length ? b.organizers : [b.organizerName]);
  if (!organizers.length) fail(400, 'Organizer is required');
  const organizerName = joinNames(organizers);
  const extraVenues = cleanExtraVenues(b.extraVenues);
  const schedule = ['single', 'multi', 'series'].includes(b.schedule) ? b.schedule : 'single';
  const sessionLabel = str(b.sessionLabel, { name: 'Session name', max: 60 });
  // In person (venue + city required) or virtual (online, with an optional join link for ticket holders)
  const isPpv = !!(b.ppv && b.ppv.on) || !!(existing && existing.ppv && existing.ppv.on);
  const format = b.format === 'virtual' || isPpv ? 'virtual' : 'in_person';
  const online = format === 'virtual';
  const venue = str(b.venue, { name: 'Venue', max: 120, required: !online }) || (online ? 'Online event' : '');
  const address = online ? '' : str(b.address, { name: 'Address', max: 200 });
  const city = online ? str(b.city, { name: 'City', max: 80 }) : str(b.city, { name: 'City', max: 80, required: true });
  let onlineUrl = online && !isPpv ? str(b.onlineUrl, { name: 'Online link', max: 500 }) : '';
  if (onlineUrl && !/^https?:\/\/[^\s"'<>]+$/i.test(onlineUrl)) {
    if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(onlineUrl)) onlineUrl = 'https://' + onlineUrl;
    else fail(400, 'The online link must be a web address, like https://zoom.us/j/123456');
  }
  const imageUrl = cleanImageUrl(b.imageUrl);
  const imageShareUrl = imageUrl ? cleanImageUrl(b.imageShareUrl) : '';
  const flyers = imageUrl ? cleanFlyers(b.flyers).filter((x) => x.url !== imageUrl) : [];
  const imageLabel = imageUrl && flyers.length ? String(b.imageLabel ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  const allowed = existing ? ['published', 'private', 'draft', 'cancelled'] : ['published', 'private', 'draft'];
  const status = allowed.includes(b.status) ? b.status : 'draft';

  // RSVP (optional): guests reply Yes / Maybe / No. With RSVP on, an event doesn't need ticket types.
  const rsvp = cleanRsvpSettings(b.rsvp, existing ? existing.rsvp : null, end.toISOString(), fail, () => crypto.randomBytes(8).toString('hex'), rsvpG());
  if (rsvp && !rsvpG().on && !(existing && existing.rsvp)) fail(400, 'RSVP is turned off on this site right now');
  // Pay-per-view: codes are sold like tickets (one ticket = one watch code)
  const ppvCfgNow = ppvCfg();
  if (isPpv && !existing?.ppv && !ppvCfgNow.on) fail(400, 'Pay-per-view is turned off on this site. The admin can turn it on in Admin → Settings → Pay-per-view.');
  const ppv = isPpv ? cleanEventPpv(b.ppv || (existing && existing.ppv), existing ? existing.ppv : null, ppvCfgNow, fail) : null;
  if (ppv && rsvp) fail(400, "A pay-per-view event can't collect RSVPs");
  if (!Array.isArray(b.tiers)) b = { ...b, tiers: [] };
  if (ppv && b.tiers.filter((t) => !t.deleted).length < 1) fail(400, 'Set the price of a watch code');
  if (b.tiers.length < 1 && !rsvp) fail(400, 'Add at least one ticket type, or turn on 📩 RSVP');
  if (b.tiers.length > 10) fail(400, 'Maximum 10 ticket types');
  const oldTiers = existing ? existing.tiers : [];
  const tiers = b.tiers.map((t, i) => {
    const name = str(t.name, { name: `Ticket type #${i + 1} name`, max: 60, required: true });
    // Paid = fixed price · Free = $0 · Donation = buyer chooses the amount (price is the minimum)
    const kind = TICKET_KINDS.includes(t.kind) ? t.kind : (Number(t.price) > 0 ? 'paid' : 'free');
    const price = kind === 'free' ? 0 : round2(Number(t.price || 0));
    if (!Number.isFinite(price) || price < 0 || price > 10000) fail(400, `${kind === 'donation' ? 'Minimum donation' : 'Price'} for "${name}" must be between 0 and 10,000`);
    if (kind === 'paid' && price <= 0) fail(400, `"${name}" is a paid ticket, so it needs a price above $0. Choose "Free" for free tickets.`);
    let suggested = null;
    if (kind === 'donation' && t.suggested !== undefined && t.suggested !== null && String(t.suggested).trim() !== '') {
      suggested = round2(Number(t.suggested));
      if (!Number.isFinite(suggested) || suggested < price || suggested > 10000) fail(400, `Suggested donation for "${name}" must be at least the minimum (${money(price)}) and at most 10,000`);
    }
    const quantity = Number(t.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) fail(400, `Quantity for "${name}" must be a whole number from 1 to 100,000`);
    const old = t.id && oldTiers.find((o) => o.id === t.id);
    if (old && quantity < old.sold) fail(400, `"${name}" already sold ${old.sold}; quantity can't be lower`);
    if (old && old.sold - (old.comped || 0) > 0 && kind !== tierKind(old)) fail(400, `"${name}" has sales; it can't be changed between paid, free and donation`);
    const description = str(t.description, { name: `Description for "${name}"`, max: 300 });
    const visibility = t.visibility === 'private' ? 'private' : 'public';
    // optional: when this ticket type goes on sale (a countdown shows until then)
    let salesStart = null;
    if (t.salesStart !== undefined && t.salesStart !== null && String(t.salesStart).trim() !== '') {
      const d = new Date(t.salesStart);
      if (isNaN(d)) fail(400, `Sales start for "${name}" is not a valid date and time`);
      if (d >= end) fail(400, `Sales for "${name}" must start before the event ends`);
      salesStart = d.toISOString();
    }
    // optional: when this ticket type stops selling (a countdown shows while it is on sale)
    let salesEnd = null;
    if (t.salesEnd !== undefined && t.salesEnd !== null && String(t.salesEnd).trim() !== '') {
      const d = new Date(t.salesEnd);
      if (isNaN(d)) fail(400, `Sales end for "${name}" is not a valid date and time`);
      if (salesStart && d <= new Date(salesStart)) fail(400, `Sales end for "${name}" must be after its sales start`);
      if (d > end) fail(400, `Sales for "${name}" must end by the time the event ends`);
      salesEnd = d.toISOString();
    }
    // optional: most tickets of this type one person (account) can buy, across all their orders
    let maxPerPerson = null;
    if (t.maxPerPerson !== undefined && t.maxPerPerson !== null && String(t.maxPerPerson).trim() !== '') {
      maxPerPerson = Number(t.maxPerPerson);
      if (!Number.isInteger(maxPerPerson) || maxPerPerson < 1 || maxPerPerson > 100) fail(400, `Max per person for "${name}" must be a whole number from 1 to 100`);
    }
    const addons = cleanAddons(t.addons, name, old ? old.addons : []);
    const cancelled = !!t.cancelled;
    // Assigned seat switch (only matters on events with a seating chart): off = general admission, no seat
    const seatedOff = t.seated === false || (t.seated === undefined && old && old.seated === false);
    return { id: old ? old.id : newId('tier'), name, description, visibility, ...(cancelled ? { cancelled: true } : {}), ...(seatedOff ? { seated: false } : {}), kind, price, ...(kind === 'donation' ? { suggested } : {}), salesStart, salesEnd, maxPerPerson, quantity, addons, addonPick: t.addonPick === 'one' ? 'one' : 'many', sold: old ? old.sold : 0, comped: old ? (old.comped || 0) : 0 };
  });
  // A ticket type with sales that is deleted is kept out of sight (no longer sold or shown) so its sold tickets stay valid and in reports.
  for (const o of oldTiers) {
    if (o.sold > 0 && !tiers.some((t) => t.id === o.id)) tiers.push({ ...o, cancelled: true, deleted: true, deletedAt: o.deletedAt || new Date().toISOString() });
  }
  const lat = b.lat === null || b.lat === '' || b.lat === undefined ? NaN : Number(b.lat);
  const lng = b.lng === null || b.lng === '' || b.lng === undefined ? NaN : Number(b.lng);
  // Assigned seating (in-person events only): sold seats must stay in the chart
  const taken = existing ? takenSeats(db.orders, existing.id) : new Set();
  const seating = online ? (taken.size ? fail(400, 'Seats are already sold for this event, so it can\'t be changed to virtual') : null) : cleanSeating(b.seating, tiers, taken, fail);
  if (seating && existing) {
    // a ticket type's Assigned seat switch can't change once its tickets were sold that way
    const seatedSold = new Set();
    for (const o of db.orders) if (o.eventId === existing.id && o.status !== 'refunded') for (const tk of o.tickets || []) if (tk.seatId && !tk.refunded && !tk.void) seatedSold.add(tk.tierId);
    for (const t of tiers) {
      const old = oldTiers.find((o) => o.id === t.id);
      if (!old || t.deleted) continue;
      if (t.seated === false && seatedSold.has(t.id)) fail(400, `"${t.name}" already sold tickets with seats, so 🪑 Assigned seat can't be turned off for it`);
      if (existing.seating && old.seated === false && t.seated !== false && old.sold > 0) fail(400, `"${t.name}" already sold ${old.sold} general admission ticket${old.sold === 1 ? '' : 's'} without seats, so 🪑 Assigned seat can't be turned on for it. Add a new ticket type for seated tickets instead.`);
    }
  }
  const geo = online ? { lat: null, lng: null, geoPrecision: null } : validLatLng(lat, lng)
    ? { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, geoPrecision: b.geoPrecision === 'pin' ? 'pin' : (['venue', 'address', 'city'].includes(b.geoPrecision) ? b.geoPrecision : 'pin') }
    : { lat: null, lng: null, geoPrecision: null };
  if (ppv) for (const t of tiers) t.maxPerPerson = Math.min(Number(t.maxPerPerson) || ppv.maxPerOrder, ppv.maxPerOrder);
  return { title, organizerName, organizers, extraVenues, schedule, sessionLabel, category, tags, description, startsAt: start.toISOString(), endsAt: end.toISOString(), venue, address, city, format, onlineUrl, seating: ppv ? null : seating, imageUrl, imageShareUrl, imageLabel, flyers, status, tiers, rsvp, ppv, feePayer: b.feePayer === 'organizer' ? 'organizer' : 'buyer', sponsors: cleanSponsors(b.sponsors), ...geo };
}

// Looks up map coordinates for an event that has none (never overrides an organizer's pin).
async function ensureGeo(ev) {
  if (ev.format === 'virtual' || validLatLng(ev.lat, ev.lng)) return;
  const hit = await geocodePlace({ venue: ev.venue, address: ev.address, city: ev.city, country: db.settings.maps.country });
  const live = db.events.find((e) => e.id === ev.id);
  if (hit && live && !validLatLng(live.lat, live.lng)) {
    Object.assign(live, { lat: Math.round(hit.lat * 1e6) / 1e6, lng: Math.round(hit.lng * 1e6) / 1e6, geoPrecision: hit.precision });
    saveDb();
  }
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);

function ownedEvent(user, id) {
  const ev = db.events.find((e) => e.id === id);
  if (!ev || (ev.organizerId !== user.id && user.role !== 'admin')) fail(404, 'Event not found');
  return ev;
}

function eventStats(ev) {
  const orders = db.orders.filter((o) => o.eventId === ev.id && o.status !== 'refunded' && !o.test);
  const sold = ev.tiers.reduce((a, t) => a + t.sold, 0);
  const capacity = ev.tiers.reduce((a, t) => a + t.quantity, 0);
  const comped = ev.tiers.reduce((a, t) => a + (t.comped || 0), 0);
  // donation tickets count what buyers actually gave, not the minimum
  const donated = (t) => orders.filter((o) => !o.comp).reduce((a, o) => a + o.items.filter((i) => i.tierId === t.id).reduce((x, i) => x + i.price * i.qty, 0), 0);
  // revenue = what buyers actually paid (prices can change after sales start)
  const revenue = round2(ev.tiers.reduce((a, t) => a + donated(t), 0));
  const checkedIn = orders.reduce((a, o) => a + o.tickets.filter((t) => t.checkedIn).length, 0);
  const extrasSold = orders.reduce((a, o) => a + (o.extras || []).reduce((x, e) => x + e.qty, 0), 0);
  const extrasRevenue = round2(orders.reduce((a, o) => a + (o.extras || []).reduce((x, e) => x + e.price * e.qty, 0), 0));
  const orgFees = round2(orders.reduce((a, o) => a + (o.orgFees || 0), 0)); // service fees the organizer paid
  return { extrasSold, extrasRevenue, sold, capacity, comped, paidSold: sold - comped, revenue, orgFees, net: round2(revenue - orgFees), orders: orders.filter((o) => !o.comp).length, compOrders: orders.filter((o) => o.comp).length, checkedIn, shareViews: ev.shareViews || 0 };
}

// First/last name for any order (older orders only stored a full name)
function splitName(o) {
  if (o.buyerFirstName || o.buyerLastName) return { buyerFirstName: o.buyerFirstName || '', buyerLastName: o.buyerLastName || '' };
  const p = String(o.buyerName || '').trim().split(/\s+/);
  return { buyerFirstName: p.length > 1 ? p.slice(0, -1).join(' ') : (p[0] || ''), buyerLastName: p.length > 1 ? p[p.length - 1] : '' };
}
function orderView(o) {
  const ev = db.events.find((e) => e.id === o.eventId);
  const { cardFingerprint, ...rest } = o;
  return {
    ...rest,
    event: ev ? { id: ev.id, title: ev.title, startsAt: ev.startsAt, venue: ev.venue, address: ev.address, city: ev.city, imageUrl: ev.imageUrl, category: ev.category, status: ev.status,
      format: ev.format === 'virtual' ? 'virtual' : 'in_person', onlineUrl: ev.format === 'virtual' && o.status !== 'refunded' ? ev.onlineUrl || '' : '', ppv: !!(ev.ppv && ev.ppv.on) } : null,
  };
}

// ---------- notifications ----------
const notifier = createNotifier({
  getSettings: () => db.settings, getLog: () => db.notifications, save: () => saveDb(),
});
const N = () => db.settings.notifications;
const site = () => N().siteUrl.replace(/\/+$/, '');
const money = (n) => '$' + Number(n).toFixed(2);
// v3.0.11: welcome email for new organizers: a warm welcome + a short "How Ticket Junkies works" breakdown.
// Sent once per organizer (u.orgWelcomeAt), when they sign up as an organizer or an admin makes them one. Admin → Settings →
// Email & text notifications: on/off switch, own subject and welcome line (blank = default), preview and Send test.
const ORG_WELCOME_SUBJECT = 'Welcome to Ticket Junkies — here is how it works';
const ORG_WELCOME_INTRO = "Thanks for joining Ticket Junkies as an organizer! Your account is ready, and we're excited to help you fill your next event. Here is a quick look at how everything works.";
function orgWelcomeParts(u, over = null) {
  const n = { ...N(), ...(over ? { organizerWelcomeSubject: String(over.subject ?? '').slice(0, 150), organizerWelcomeIntro: String(over.intro ?? '').replace(/\s+/g, ' ').slice(0, 1000) } : {}) };
  const p = Number(db.settings.feePercent) || 0, x = Number(db.settings.feeFixed) || 0;
  const pct = +(p * 100).toFixed(2) + '%';
  const fee = x ? `${pct} + ${money(x)}` : pct;
  const first = String(u.name || '').trim().split(/\s+/)[0] || 'there';
  const org = u.organization || '';
  const fill = (t) => String(t).replace(/\{name\}/g, first).replace(/\{organizer\}/g, org || first);
  const intro = fill(String(n.organizerWelcomeIntro || '').trim() || ORG_WELCOME_INTRO);
  const subject = fill(String(n.organizerWelcomeSubject || '').trim() || ORG_WELCOME_SUBJECT);
  const L = (hash) => `${site()}/${hash}`;
  // the stand-alone site has no FAQ or Contact page: Contact goes to the reply-to / admin email
  const contact = 'mailto:' + (n.replyTo || adminRecipients()[0] || '').replace(/^.*<|>.*$/g, '');
  const links = [['Organizer Dashboard', L('#/dashboard'), '#376eb8'], ['Contact us', contact, '#6b7280']];
  const steps = [
    ['🗓️', 'Create your event in 3 steps', 'Details and flyer → date and place → tickets, then publish. Your event page is ready to share.'],
    ['🎟️', 'Sell tickets', `Buyers get QR tickets by email and text, saved in My Tickets. You set the price. There is a small service fee (${fee} per paid ticket): buyers can pay it on top, or you can pay it yourself so buyers pay exactly your price. Free tickets have no fee.`],
    ['📩', 'RSVP events', 'Guests reply Yes, Maybe or No. Use a guest limit with a waitlist, and Notify guests from 📩 RSVP in your menu.'],
    ['📺', 'Pay-Per-View', 'Stream your event online. Viewers buy a watch code that works on one device.'],
    ['📷', 'Door check-in', 'Scan tickets with the Ticket Scanner on any phone (green = admitted) and add door staff.'],
    ['🖨️', 'Printed tickets & POS', 'Order numbered printed tickets with QR codes, and sell at the door with the POS.'],
    ['💸', 'Get paid', 'See your sales in Reports and request your money from Payouts.'],
  ];
  const html = `<p>${h(intro)}</p>${org ? `<p style="margin:0 0 14px;color:#6b7280">Organizer account: <strong style="color:#1f2937">${h(org)}</strong></p>` : ''}
<h2 style="margin:22px 0 10px;font-size:18px;color:#376eb8">How Ticket Junkies works</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${steps.map(([ico, t, d], i) => `<tr><td style="width:40px;padding:8px 10px 8px 0;vertical-align:top"><div style="width:34px;height:34px;line-height:34px;border-radius:10px;background:${['#fdeee4', '#e8f0fa', '#edf9e6'][i % 3]};text-align:center;font-size:18px">${ico}</div></td><td style="padding:8px 0;vertical-align:top;border-bottom:1px solid #eef0f3"><strong style="color:#1f2937">${i + 1}. ${h(t)}</strong><div style="color:#4b5563;font-size:14px;line-height:1.5">${h(d)}</div></td></tr>`).join('')}</table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 6px"><tr>${links.map(([t, u2, c]) => `<td style="padding:0 8px 8px 0"><a href="${h(u2)}" style="display:inline-block;border:2px solid ${c};color:${c === '#84d65f' ? '#3d7a22' : c};text-decoration:none;font-weight:700;padding:9px 14px;border-radius:10px;font-size:14px">${t}</a></td>`).join('')}</tr></table>`;
  const text = [`Welcome, ${first}!`, '', intro, org ? `Organizer account: ${org}` : '', '', 'HOW TICKET JUNKIES WORKS', ...steps.map(([, t, d], i) => `${i + 1}. ${t}: ${d}`), '',
    `Create your first event: ${L('#/create')}`, `Organizer Dashboard: ${L('#/dashboard')}`, `Contact us: ${contact.replace(/^mailto:/, '')}`, '', 'Questions? Just reply to this email.', '', 'Welcome aboard,', 'The Ticket Junkies Team'].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
  return { subject, html, text, first };
}
function sendOrgWelcome(u, { force = false, to = '', over = null } = {}) {
  if (!u || (!force && (u.role !== 'organizer' || u.orgWelcomeAt || N().organizerWelcome === false))) return false;
  const w = orgWelcomeParts(u, over);
  notifier.email({ to: to || u.email, subject: (force ? '[Test] ' : '') + w.subject, tag: force ? 'test' : 'organizer.welcome', replyTo: N().replyTo || '', text: w.text,
    html: emailLayout({ siteUrl: site(), heading: `Welcome, ${w.first}!`, preheader: 'Your organizer account is ready. Here is how Ticket Junkies works.', bodyHtml: w.html, cta: { label: '+ Create your first event', url: `${site()}/#/create` }, afterHtml: '<p>Questions? Just reply to this email.</p><p>Welcome aboard,<br><strong>The Ticket Junkies Team</strong></p>' }) });
  if (!force) { u.orgWelcomeAt = new Date().toISOString(); saveDb(); }
  return true;
}
const when = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const adminRecipients = () => (N().adminEmail ? N().adminEmail.split(/[,;\s]+/).filter(Boolean) : activeAdmins().map((u) => u.email));
const organizerOf = (ev) => db.users.find((u) => u.id === ev.organizerId);
// v3.0.22: no "#" in ticket links (some phones / SMS apps cut it off); the app turns ?order=…&k=… into the ticket viewer
const ticketLink = (o) => `${site()}/?order=${encodeURIComponent(o.id)}&k=${encodeURIComponent(o.key)}`;
const ticketKey = (o, code) => crypto.createHmac('sha256', o.key).update(code).digest('hex').slice(0, 20);
const ticketPdfLink = (o, t) => `${site()}/api/tickets/${o.id}/pdf?code=${encodeURIComponent(t.code)}&tk=${ticketKey(o, t.code)}`;
const orderPdfLink = (o) => `${site()}/api/tickets/${o.id}/pdf?k=${o.key}`;
const ticketPdfName = (ev, o, suffix = '') => `TicketJunkies-${String(ev.title || 'Event').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}-${suffix || o.id.slice(-8).toUpperCase()}.pdf`;
// v3.0.23: one person's ticket. Opens without logging in: QR code, details and a PDF download (links in texts and emails)
const passLink = (o, t) => `${site()}/?order=${encodeURIComponent(o.id)}&code=${encodeURIComponent(t.code)}&tk=${ticketKey(o, t.code)}`;
const qrPngUrl = (t) => `${site()}/qr/${t.code}.png`;
// v3.0.24: short links for texts. Phones cut long links at "_" (order numbers have one), so texts use /tk/<token>,
// which forwards to the ticket page. Ticket: /tk/<code without TJ->-<ticket key>; order: /tk/o<order number>-<order key>.
const shortTicketLink = (o, t) => `${site()}/tk/${t.code.replace(/^TJ-/, '')}-${ticketKey(o, t.code)}`;
const shortOrderLink = (o) => `${site()}/tk/o${o.id.replace(/^ord_/, '')}-${o.key}`;
const loginLink = () => `${site()}/#/tickets`;
function shortLinkTarget(token) {
  let m = /^o([0-9a-f]+)-([0-9a-f]+)$/i.exec(token);
  if (m) { const o = db.orders.find((x) => x.id === 'ord_' + m[1]); return o && o.key === m[2] ? ticketLink(o) : null; }
  m = /^([0-9A-F]{8})-([0-9a-f]{20})$/i.exec(token);
  if (!m) return null;
  const code = 'TJ-' + m[1].toUpperCase();
  const o = db.orders.find((x) => x.tickets.some((t) => t.code === code));
  return o && ticketKey(o, code) === m[2].toLowerCase() ? passLink(o, o.tickets.find((t) => t.code === code)) : null;
}
const samePhone = (a, b) => { const x = String(a || '').replace(/\D/g, ''), y = String(b || '').replace(/\D/g, ''); return !!x && !!y && x.slice(-10) === y.slice(-10); };
// The text an attendee gets: their own ticket link(s), the PDF and the QR code as a picture
function ticketTextFor(o, ev, tickets, { name = '', from = '' } = {}) {
  const n = tickets.length, first = String(name || '').trim().split(/\s+/)[0];
  const head = `TicketJunkies: ${first ? 'Hi ' + first + '! ' : ''}${from ? from + ' sent you' : 'Here is'} ${n > 1 ? n + ' tickets' : 'your ticket'} for ${ev.title}, ${when(ev.startsAt)} @ ${ev.venue}.`;
  // v3.0.24: one short link per ticket (view, download or save the ticket and QR code). No PDF link, no picture (MMS turned it into another link).
  const links = n === 1 ? ` Your ticket & QR code (view, download or save, no account needed): ${shortTicketLink(o, tickets[0])}`
    : ' Your tickets & QR codes (view, download or save, no account needed): ' + tickets.map((t, i) => `Ticket ${i + 1}: ${shortTicketLink(o, t)}`).join(' ');
  return { body: head + links };
}
const pdfAttachment = (o, ev, tickets, suffix = '') => ({ filename: ticketPdfName(ev, o, suffix), content: ticketPdfBuf({ ...o, tickets }, ev) });
// Table of every ticket on an order and who it belongs to (organizer + admin sale emails)
function attendeeTable(o) {
  const th = 'style="text-align:left;padding:8px 10px;border-bottom:2px solid #e5e7eb;font-size:11px;color:#6b7280;text-transform:uppercase"';
  const td = 'style="padding:8px 10px;border-bottom:1px solid #eef0f3;vertical-align:top"';
  const rows = o.tickets.map((t, i) => `<tr><td ${td}>${i + 1}</td><td ${td}><strong>${h(t.holderName || o.buyerName)}</strong><br><span style="color:#6b7280">${h(t.holderEmail || o.buyerEmail)}</span></td><td ${td}>${h(t.tierName)}<br><span style="color:#6b7280">${t.price ? money(t.price) : o.comp ? 'Comp' : 'Free'}</span></td><td style="padding:8px 10px;border-bottom:1px solid #eef0f3;vertical-align:top;font-family:Menlo,Consolas,monospace;font-weight:700;color:#376eb8">${h(t.code)}</td></tr>`).join('');
  return `<h3 style="font-size:15px;margin:20px 0 8px">👥 Attendees (${o.tickets.length})</h3><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px"><tr><th ${th}>#</th><th ${th}>Attendee</th><th ${th}>Ticket</th><th ${th}>Code</th></tr>${rows}</table>`;
}
const eventLink = (ev) => `${site()}/#/event/${ev.id}`;
// v3.0.14: the one link of an event to share / put in its QR code. Private RSVPs use their invite link, other private events their event page.
function eventShareLink(ev, base = site()) {
  if (ev.status === 'private') return ev.rsvp && ev.rsvp.on && ev.rsvp.key ? `${base}/#/rsvp/${ev.id}/${ev.rsvp.key}` : `${base}/#/event/${ev.id}`;
  return eventSubUrl(ev) || base + (ev.slug ? eventPath(ev) : `/e/${ev.id}`); // same address as the Share link
}
const eventQrQuery = (ev) => `id=${ev.id}${ev.status === 'private' && ev.rsvp && ev.rsvp.key ? '&k=' + ev.rsvp.key : ''}`;
const eventQrName = (ev) => `${String(ev.title || 'event').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'event'}-QR`;
/** Email block: the event's link and QR code (the PNG is attached too). */
function eventQrMail(ev) {
  const link = eventShareLink(ev);
  const note = ev.status === 'draft' ? ' It starts working when you publish the event.' : ev.status === 'private' ? (ev.rsvp && ev.rsvp.on ? ' This is your private invite link: only people with it can RSVP.' : ' Your event is private, so this link opens it only for you.') : '';
  return {
    html: `<div style="margin:18px 0;padding:18px;border:2px dashed #376eb8;border-radius:14px;text-align:center;background:#f4f8fd">
      <div style="font:700 13px Arial,sans-serif;letter-spacing:.08em;color:#376eb8;text-transform:uppercase">Your event link &amp; QR code</div>
      <img src="${site()}/qr/event.png?${eventQrQuery(ev)}" width="220" height="220" alt="QR code for ${h(ev.title)}" style="display:block;margin:12px auto;width:220px;height:220px;border:0" />
      <div style="font:700 15px Arial,sans-serif;word-break:break-all"><a href="${h(link)}" style="color:#376eb8">${h(link)}</a></div>
      <div style="font:13px Arial,sans-serif;color:#4b5563;margin-top:8px">Share the link, or put the QR code on flyers, posters and screens. Anyone who scans it with a phone camera lands on your event.${note} The QR code is attached as an image, and you can download it any time from <strong>🔗 Link &amp; QR</strong> in My Events.</div></div>`,
    attachments: [{ filename: eventQrName(ev) + '.png', content: qrPng(link, 12) }],
  };
}
const evRows = (ev) => [['Event', `<strong>${h(ev.title)}</strong>`], ['When', h(when(ev.startsAt))], ['Where', h([ev.venue, ev.address, ev.city].filter(Boolean).join(', '))]];

function mail(to, subject, { heading, preheader, body, cta, footerNote, tag, attachments, after, replyTo }) {
  notifier.email({ to, subject, tag, attachments, replyTo: replyTo || '', html: emailLayout({ siteUrl: site(), heading, preheader, bodyHtml: body, cta, footerNote, afterHtml: after || '' }), text: `${heading}\n\n${preheader || ''}\n\n${cta ? cta.label + ': ' + cta.url : ''}` });
}
function alertAdmin(kind, subject, opts) {
  if (!N().adminAlerts[kind]) return;
  mail(adminRecipients(), `[Admin] ${subject}`, { ...opts, tag: `admin.${kind}`, footerNote: 'You receive this because you are a TicketJunkies administrator.' });
}

const Notify = {
  passwordReset(u, link, valid) {
    mail(u.email, 'Reset your TicketJunkies password', {
      tag: 'user.passwordReset',
      heading: 'Reset your password',
      preheader: `Choose a new password. This link works for ${valid}.`,
      body: `<p>Hi ${h(u.name.split(' ')[0])},</p><p>We got a request to reset the password for your TicketJunkies account. Tap the button below to choose a new one. The link works for <strong>${h(valid)}</strong> and can be used only once.</p><p>If you didn't ask for this, you can ignore this email. Your password won't change.</p>`,
      cta: { label: 'Choose a new password', url: link },
    });
  },
  payoutRequested(p) {
    mail(adminRecipients(), `[Admin] Payout request: ${money(p.amount)} from ${p.firstName} ${p.lastName}`, {
      tag: 'admin.payoutRequest', heading: 'New payout request',
      preheader: `${p.firstName} ${p.lastName} asked for a payout of ${money(p.amount)}.`,
      body: detailTable([['Name', h(`${p.firstName} ${p.lastName}`.trim() || '—')], ['Email', h(p.email)], p.organization && ['Organizer account', h(p.organization)], ['Amount', `<strong>${money(p.amount)}</strong>`], p.description && ['Description', h(p.description)], ...(p.extra || []).map(([l, v]) => [h(l), h(v)]), p.idFile && ['ID file', h(p.idFile.name) + ' (open it in the Admin Panel)']]),
      cta: { label: 'Review in Admin Panel', url: `${site()}/#/admin/payouts` },
      footerNote: 'You receive this because you are a TicketJunkies administrator.',
    });
  },
  registered(u) {
    const organizer = u.role === 'organizer';
    alertAdmin(organizer ? 'organizerSignup' : 'userSignup', organizer ? `New organizer: ${u.organization || u.name}` : `New user: ${u.name}`, {
      heading: organizer ? 'New organizer registered' : 'New user registered',
      preheader: `${u.name} (${u.email}) just created an account.`,
      body: detailTable([['Name', h(u.name)], ['Email', h(u.email)], u.phone && ['Phone', h(u.phone)], ['Account type', organizer ? 'Organizer' : 'Attendee'], organizer && ['Organizer name', h(u.organization)], ['Joined', h(when(u.createdAt))]]),
      cta: { label: 'View in Admin Panel', url: `${site()}/#/admin/user/${u.id}` },
    });
    if (organizer) { sendOrgWelcome(u); return; } // v3.0.11: the organizer welcome (once, admin switch)
    mail(u.email, 'Welcome to TicketJunkies!', {
      tag: 'user.welcome',
      heading: `Welcome, ${u.name.split(' ')[0]}!`,
      preheader: 'Your account is ready.',
      body: '<p>Your TicketJunkies account is ready. Discover parties, concerts, comedy shows and festivals, and get your tickets in seconds.</p>',
      cta: { label: 'Browse events', url: site() },
    });
  },

  eventCreated(ev, actor) {
    const p = organizerOf(ev);
    const live = ev.status === 'published';
    alertAdmin('eventCreated', `New event: ${ev.title}`, {
      heading: 'New event created',
      preheader: `${(ev?.organizerName || p?.organization || p?.name)} created "${ev.title}".`,
      body: detailTable([...evRows(ev), ['Organizer', `${h((ev?.organizerName || p?.organization || p?.name))}<br><span style="color:#6b7280;font-weight:400">${h(p?.email)}</span>`], ['Status', live ? 'Published' : 'Draft'], ['Tickets', ev.tiers.map((t) => `${h(t.name)} — ${t.price ? money(t.price) : 'Free'} × ${t.quantity}`).join('<br>')]]),
      cta: { label: 'Review event', url: eventLink(ev) },
    });
    const qrm = eventQrMail(ev);
    if (p && ev.status === 'private') mail(p.email, `Private event saved: ${ev.title}`, {
      tag: 'organizer.eventCreated', heading: 'Your private event is saved',
      preheader: 'It is not listed on the site. Sell it with printed tickets.',
      body: `<p>Your event is <strong>private</strong>: it is not listed on TicketJunkies.com and is not sold online. Order printed tickets for it from <strong>Printed Tickets</strong> in your dashboard.</p>${qrm.html}${detailTable(evRows(ev))}`, attachments: qrm.attachments,
      cta: { label: 'Order printed tickets', url: `${site()}/#/print?event=${ev.id}` },
    });
    else if (p) mail(p.email, live ? `Your event is live: ${ev.title}` : `Draft saved: ${ev.title}`, {
      tag: 'organizer.eventCreated',
      heading: live ? 'Your event is live! 🎉' : 'Your event draft is saved',
      preheader: live ? 'Tickets are now on sale.' : 'Publish it when you are ready to sell.',
      body: `<p>${live ? 'Tickets for your event are now on sale on TicketJunkies.com. Share the link with your fans!' : 'Your event is saved as a draft and is only visible to you. Publish it from your dashboard to start selling.'}</p>${qrm.html}${detailTable(evRows(ev))}${actor && actor.id !== ev.organizerId ? '<p style="color:#6b7280">This event was created for you by a TicketJunkies administrator.</p>' : ''}`,
      cta: live ? { label: 'View event page', url: eventLink(ev) } : { label: 'Open dashboard', url: `${site()}/#/dashboard` },
      attachments: qrm.attachments,
    });
  },

  eventChanged(ev, before, actor) {
    const p = organizerOf(ev);
    if (!p) return;
    const byAdmin = actor && actor.id !== ev.organizerId;
    const statusMsg = { published: ['Your event is live', 'Tickets are now on sale.'], draft: ['Your event was unpublished', 'It is hidden from the public and tickets are not on sale.'], private: ['Your event is now private', 'It is not listed on the site and not sold online. Sell it with printed tickets.'], cancelled: ['Your event was cancelled', 'Ticket sales have stopped.'] };
    if (before.status !== ev.status) {
      const [heading, msg] = statusMsg[ev.status];
      mail(p.email, `${heading}: ${ev.title}`, { tag: 'organizer.eventStatus', heading, preheader: msg, body: `<p>${msg}${byAdmin ? ' This change was made by a TicketJunkies administrator.' : ''}</p>${detailTable(evRows(ev))}`, cta: { label: 'Open dashboard', url: `${site()}/#/dashboard` } });
      if (ev.status === 'cancelled') Notify.eventCancelledBuyers(ev);
    } else {
      mail(p.email, `Event updated: ${ev.title}`, { tag: 'organizer.eventUpdated', heading: 'Your event was updated', preheader: `Changes to "${ev.title}" were saved.`, body: `<p>Changes to your event were saved${byAdmin ? ' by a TicketJunkies administrator' : ''}.</p>${detailTable(evRows(ev))}`, cta: { label: 'View event page', url: eventLink(ev) } });
    }
  },

  // v3.0.8: postponed / moved to a new date → organizer, ticket holders (email + text) and RSVP guests are told
  eventPostponed(ev, from, actor) {
    const pp = ev.postponed || {};
    const tba = !!pp.tba;
    const heading = tba ? 'This event has been postponed' : 'This event has a new date';
    const pre = tba ? `"${ev.title}" is postponed. A new date is coming soon.` : `"${ev.title}" is now on ${when(ev.startsAt)}.`;
    const note = pp.note ? `<p><strong>Message from the organizer:</strong> ${h(pp.note)}</p>` : '';
    const rows = [['Event', `<strong>${h(ev.title)}</strong>`], ['Was', h(when(from))], ['Now', `<strong>${tba ? 'New date to be announced' : h(when(ev.startsAt))}</strong>`], ['Where', h([ev.venue, ev.address, ev.city].filter(Boolean).join(', '))]];
    const subj = `${tba ? 'Postponed' : 'New date'}: ${ev.title}`;
    const p = organizerOf(ev);
    if (p) mail(p.email, subj, { tag: 'organizer.eventPostponed', heading, preheader: pre, body: `<p>Your ticket holders and RSVP guests have been told${actor && actor.id !== ev.organizerId ? ' (this change was made by a TicketJunkies administrator)' : ''}.</p>${note}${detailTable(rows)}`, cta: { label: 'Open dashboard', url: `${site()}/#/dashboard` } });
    const seen = new Set();
    const keep = tba ? 'Your tickets stay valid and we will email you as soon as the new date is set.' : "Your tickets stay valid for the new date, so you don't need to do anything.";
    for (const o of db.orders.filter((x) => x.eventId === ev.id && x.status !== 'refunded' && !x.test && x.buyerEmail)) {
      const e = String(o.buyerEmail).toLowerCase(); if (seen.has(e)) continue; seen.add(e);
      mail(o.buyerEmail, subj, { tag: 'buyer.eventPostponed', heading, preheader: pre, body: `<p>Hi ${h(String(o.buyerName || '').split(' ')[0] || 'there')}, the organizer has ${tba ? 'postponed this event' : 'moved this event to a new date'}. ${keep} If you can't make it, contact us within 14 days to ask for a refund.</p>${note}${detailTable(rows)}`, cta: { label: 'View event', url: eventLink(ev) } });
      if (o.buyerPhone) notifier.sms({ to: o.buyerPhone, tag: 'buyer.eventPostponed', body: `TicketJunkies: "${ev.title}" ${tba ? 'has been POSTPONED. New date coming soon' : `has MOVED to ${when(ev.startsAt)}`}. Your tickets stay valid.` });
    }
    for (const r of rsvpReplies(ev.id).filter((x) => x.response !== 'no' && x.email)) {
      const e = String(r.email).toLowerCase(); if (seen.has(e)) continue; seen.add(e);
      mail(r.email, subj, { tag: 'rsvp.eventPostponed', heading, preheader: pre, body: `<p>Hi ${h(r.firstName || 'there')}, you RSVP'd to this event. The organizer has ${tba ? 'postponed it; we will email you when the new date is set' : 'moved it to a new date'}. Your RSVP still counts.</p>${note}${detailTable(rows)}`, cta: { label: 'View event', url: eventLink(ev) } });
    }
  },

  eventDeleted(ev, actor) {
    const p = organizerOf(ev);
    if (p) mail(p.email, `Event deleted: ${ev.title}`, { tag: 'organizer.eventDeleted', heading: 'Your event was deleted', preheader: `"${ev.title}" has been removed.`, body: `<p>"${h(ev.title)}" was deleted${actor && actor.id !== ev.organizerId ? ' by a TicketJunkies administrator' : ''}. ${actor && actor.forced ? 'Its orders stay on file in Orders and reports.' : 'It had no ticket sales.'}</p>`, cta: { label: 'Open dashboard', url: `${site()}/#/dashboard` } });
  },

  eventCancelledBuyers(ev) {
    for (const o of db.orders.filter((x) => x.eventId === ev.id && x.status !== 'refunded' && !x.test && !x.printed && x.buyerEmail)) {
      mail(o.buyerEmail, `Event cancelled: ${ev.title}`, { tag: 'buyer.eventCancelled', heading: 'Your event has been cancelled', preheader: `"${ev.title}" will not go ahead.`, body: `<p>Hi ${h(o.buyerName.split(' ')[0])}, we're sorry — the organizer has cancelled this event. Your order (${o.tickets.length} ticket${o.tickets.length > 1 ? 's' : ''}, ${money(o.total)}) will be refunded.</p>${detailTable(evRows(ev))}` });
      if (o.buyerPhone) notifier.sms({ to: o.buyerPhone, tag: 'buyer.eventCancelled', body: `TicketJunkies: "${ev.title}" on ${when(ev.startsAt)} has been CANCELLED. Your order of ${money(o.total)} will be refunded.` });
    }
  },

  // opts: { buyerOnly, email, sms } — buyerOnly is used when a customer asks to resend their tickets
  /** v3.0.23: one ticket sent to its holder (My Dashboard → 📤 Send a ticket): email with the ticket + PDF, and/or a text. */
  ticketSent(o, ev, t, { name = '', email = '', phone = '' } = {}) {
    const first = String(name || '').trim().split(/\s+/)[0] || 'there';
    if (email) mail(email, `Your ticket: ${ev.title}`, {
      tag: 'buyer.attendee',
      heading: `You're going, ${h(first)}! 🎟️`,
      preheader: `${o.buyerName} sent you a ticket for ${ev.title}.`,
      body: `<p>Hi ${h(first)}, <strong>${h(o.buyerName)}</strong> sent you a ticket for <strong>${h(ev.title)}</strong>. Show the QR code below at the door, on your phone or printed. It admits one person and can be scanned once.</p>
        ${ticketBlockFor(t, ev)}
        <p style="margin:0 0 16px"><a href="${ticketPdfLink(o, t)}" style="display:inline-block;background:#376eb8;color:#ffffff;font-weight:700;text-decoration:none;padding:10px 16px;border-radius:10px">⬇ Download my ticket (PDF)</a></p>
        ${detailTable([...evRows(ev), ['Ticket', h(t.tierName)], ['From', h(o.buyerName)]])}
        <p style="font-size:13px;color:#6b7280">Your ticket is attached as a PDF you can save, print or share, plus a QR image. No account or login needed.</p>`,
      cta: { label: 'Open my ticket', url: passLink(o, t) },
      attachments: [pdfAttachment(o, ev, [t], t.code), { filename: `${t.code}.png`, content: qrPng(t.code, 10) }],
    });
    if (phone) notifier.sms({ to: phone, tag: 'buyer.attendee', ...ticketTextFor(o, ev, [t], { name, from: o.buyerName }) });
  },
  orderPlaced(o, ev, opts = {}) {
    const sendEmail = opts.email !== false, sendSms = opts.sms !== false;
    const p = organizerOf(ev);
    const qty = o.tickets.length;
    const itemsHtml0 = o.items.map((i) => `${i.qty} × ${h(i.tierName)} (${o.comp ? 'Complimentary' : i.price ? money(i.price) : 'Free'})`).join('<br>');
    const itemsHtml = itemsHtml0 + (o.extras || []).map((x) => `<br>🛍️ ${h(extraLabel(x))} (${x.price ? money(x.price) : 'Free'})`).join('');

    // Buyer: email with a QR code for every ticket
    // Each ticket in the chosen design (Admin Panel → Ticket Designs), with the event flyer when that is switched on
    const qrBlock = (t) => ticketBlockFor(t, ev);
    const qrBlocks = o.tickets.map(qrBlock).join('');
    const pngs = (list) => list.map((t) => ({ filename: `${t.code}.png`, content: qrPng(t.code, 10) }));
    const buyerMail = String(o.buyerEmail || '').toLowerCase();
    // Tickets for other people with their own email address, grouped per person
    const guests = new Map();
    if (!o.comp) for (const t of o.tickets) if (t.holderEmail && t.holderEmail !== buyerMail) { const g = guests.get(t.holderEmail) || { name: t.holderName, email: t.holderEmail, tickets: [] }; g.tickets.push(t); guests.set(t.holderEmail, g); }
    if (o.comp) {
      const from = h((ev?.organizerName || p?.organization || p?.name) || 'The organizer');
      if (sendEmail) mail(o.buyerEmail, `Complimentary tickets: ${ev.title}`, {
        tag: 'buyer.comp',
        heading: "You're on the list! 🎟️",
        preheader: `${from} sent you ${qty} complimentary ticket${qty > 1 ? 's' : ''} for ${ev.title}.`,
        body: `<p>Hi ${h(o.buyerName.split(' ')[0])}, <strong>${from}</strong> has sent you ${qty} complimentary ticket${qty > 1 ? 's' : ''} — no payment needed. Show the QR code below at the door, on your phone or printed. Each ticket admits one person and can be scanned once.</p>
          ${o.compNote ? `<p style="background:#fdeee4;border-radius:10px;padding:12px 14px;margin:0 0 14px"><strong>Message:</strong> ${h(o.compNote)}</p>` : ''}
          ${qrBlocks}
          ${detailTable([...evRows(ev), ['Tickets', itemsHtml], ['Price', '<strong>Complimentary — $0.00</strong>'], ['Order #', h(o.id.slice(-8).toUpperCase())]])}
          <p style="font-size:13px;color:#6b7280">QR codes are also attached as images, and you can always open your tickets from the button below.</p>`,
        cta: { label: 'View my tickets', url: ticketLink(o) },
        attachments: o.tickets.map((t) => ({ filename: `${t.code}.png`, content: qrPng(t.code, 10) })),
      });
      if (sendSms && o.buyerPhone) notifier.sms({ to: o.buyerPhone, tag: 'buyer.comp', body: `TicketJunkies: ${(ev?.organizerName || p?.organization || p?.name) || 'The organizer'} sent you ${qty} complimentary ticket${qty > 1 ? 's' : ''} for ${ev.title}, ${when(ev.startsAt)} @ ${ev.venue}. Your ticket${o.tickets.length > 1 ? 's' : ''} & QR code${o.tickets.length > 1 ? 's' : ''} (view, download or save, no account needed): ${shortOrderLink(o)} My tickets (log in): ${loginLink()}` });
      return; // comps are not sales: no sale emails to the organizer or admin
    }
    if (sendEmail && ev.ppv && ev.ppv.on) {
      const w = ppvWindow(ev, ppvCfg());
      mail(o.buyerEmail, `Your watch codes: ${ev.title}`, {
        tag: 'buyer.tickets', heading: 'Your pay-per-view codes 📺',
        preheader: `${qty} watch code${qty > 1 ? 's' : ''} for ${ev.title}. Each code works on one device.`,
        body: `<p>Hi ${h(o.buyerName.split(' ')[0])}, thanks for your order! Open the watch page and type a code to watch.</p>
          <div style="background:#0d1017;color:#ffffff;border-radius:12px;padding:16px 18px;margin:0 0 16px;font-family:Menlo,Consolas,monospace;font-size:20px;letter-spacing:1px;line-height:1.7">${o.tickets.map((t) => h(t.code)).join('<br>')}</div>
          <p style="margin:0 0 12px"><strong>How the codes work</strong></p>
          <ul style="margin:0 0 16px;padding-left:18px"><li>Each code works on <strong>one device</strong> (one phone, computer or TV browser). The first device that uses a code keeps it.</li><li>On that device you can refresh or come back any time.</li><li>Bought more than one? Give each person their own code.</li>${w.replayHours ? `<li>Missed it live? Watch the replay until <strong>${h(when(w.replayUntil))}</strong>.</li>` : ''}</ul>
          ${detailTable([...evRows(ev), ['Codes', itemsHtml], ['Subtotal', money(o.subtotal)], ['Service fees', money(o.fees)], ['Total paid', `<strong>${money(o.total)}</strong>`], ['Order #', h(o.id.slice(-8).toUpperCase())]])}`,
        cta: { label: '📺 Open the watch page', url: ppvWatchLink(ev) },
      });
    }
    if (sendEmail && !(ev.ppv && ev.ppv.on)) mail(o.buyerEmail, `Your tickets: ${ev.title}`, {
      tag: 'buyer.tickets',
      heading: "You're going! 🎟️",
      preheader: `${qty} ticket${qty > 1 ? 's' : ''} for ${ev.title} — show the QR code at the door.`,
      body: `<p>Hi ${h(o.buyerName.split(' ')[0])}, thanks for your order! Show the QR code below at the door — on your phone or printed. Each ticket admits one person and can be scanned once.</p>
        ${qrBlocks}
        <p style="margin:0 0 16px"><a href="${orderPdfLink(o)}" style="display:inline-block;background:#376eb8;color:#ffffff;font-weight:700;text-decoration:none;padding:10px 16px;border-radius:10px">⬇ Download tickets (PDF)</a></p>
        ${guests.size ? `<p style="background:#eef7e9;border-radius:10px;padding:12px 14px;margin:0 0 14px">📧 We also emailed each guest their own ticket: ${[...guests.values()].map((g) => `<strong>${h(g.name)}</strong> (${h(g.email)})`).join(', ')}.</p>` : ''}
        ${detailTable([...evRows(ev), ['Tickets', itemsHtml], ['Subtotal', money(o.subtotal)], ['Service fees', money(o.fees)], ['Total paid', `<strong>${money(o.total)}</strong>${o.cardLast4 ? ` <span style="color:#6b7280;font-weight:400">(card •••• ${h(o.cardLast4)})</span>` : ''}`], ['Order #', h(o.id.slice(-8).toUpperCase())]])}
        <p style="font-size:13px;color:#6b7280">Your tickets are attached as a PDF (easy to print, save or share) and as QR images. You can always open them from the button below.</p>`,
      cta: { label: 'View my tickets', url: ticketLink(o) },
      attachments: [pdfAttachment(o, ev, o.tickets), ...pngs(o.tickets)],
    });

    // Buyer: text message
    if (sendSms && o.buyerPhone) notifier.sms({ to: o.buyerPhone, tag: 'buyer.tickets', body: `TicketJunkies: You're going to ${ev.title}! ${qty} ticket${qty > 1 ? 's' : ''}, ${when(ev.startsAt)} @ ${ev.venue}. Order ${o.id.slice(-8).toUpperCase()}, total ${money(o.total)}. Your ticket${o.tickets.length > 1 ? 's' : ''} & QR code${o.tickets.length > 1 ? 's' : ''} (view, download or save, no account needed): ${shortOrderLink(o)} My tickets (log in): ${loginLink()}` });
    if (opts.buyerOnly) return;

    // Each guest: their own ticket(s) + a PDF they can download or share
    const buyerFirst = h(o.buyerName.split(' ')[0]);
    for (const g of guests.values()) {
      const n = g.tickets.length;
      mail(g.email, `Your ticket${n > 1 ? 's' : ''}: ${ev.title}`, {
        tag: 'buyer.attendee',
        heading: `You're going, ${g.name.split(' ')[0]}! 🎟️`,
        preheader: `${o.buyerName} got you ${n > 1 ? n + ' tickets' : 'a ticket'} for ${ev.title}.`,
        body: `<p>Hi ${h(g.name.split(' ')[0])}, <strong>${h(o.buyerName)}</strong> got you ${n > 1 ? n + ' tickets' : 'a ticket'} for <strong>${h(ev.title)}</strong>. Show the QR code below at the door, on your phone or printed. Each ticket admits one person and can be scanned once.</p>
          ${g.tickets.map(qrBlock).join('')}
          <p style="margin:0 0 16px">${g.tickets.map((t) => `<a href="${ticketPdfLink(o, t)}" style="display:inline-block;background:#376eb8;color:#ffffff;font-weight:700;text-decoration:none;padding:10px 16px;border-radius:10px;margin:0 6px 6px 0">⬇ Download ticket ${h(t.code)} (PDF)</a>`).join('')}</p>
          ${detailTable([...evRows(ev), ['Ticket', g.tickets.map((t) => h(t.tierName)).join('<br>')], ['From', `${buyerFirst} (${h(o.buyerEmail)})`]])}
          <p style="font-size:13px;color:#6b7280">Your ticket is attached as a PDF you can save, print or share, plus a QR image.</p>`,
        cta: { label: `Download my ticket${n > 1 ? 's' : ''} (PDF)`, url: ticketPdfLink(o, g.tickets[0]) },
        attachments: [pdfAttachment(o, ev, g.tickets, n > 1 ? `${o.id.slice(-8).toUpperCase()}-${g.name.replace(/[^\w]+/g, '-').slice(0, 20)}` : g.tickets[0].code), ...pngs(g.tickets)],
      });
    }

    // v3.0.23: each attendee with their own mobile number also gets their ticket by text (link, PDF and QR picture)
    if (sendSms) {
      const byPhone = new Map();
      for (const t of o.tickets) if (t.holderPhone && !samePhone(t.holderPhone, o.buyerPhone)) { const g = byPhone.get(t.holderPhone) || { name: t.holderName, tickets: [] }; g.tickets.push(t); byPhone.set(t.holderPhone, g); }
      for (const [phone, g] of byPhone) notifier.sms({ to: phone, tag: 'buyer.attendee', ...ticketTextFor(o, ev, g.tickets, { name: g.name, from: o.buyerName }) });
    }

    // Organizer: sale notification + sold-out alerts
    const buyerCell = `<strong>${h(o.buyerName)}</strong><br><span style="color:#6b7280;font-weight:400">${h(o.buyerEmail)}${o.buyerPhone ? '<br>' + h(o.buyerPhone) : ''}</span>`;
    if (p) {
      const stats = eventStats(ev);
      mail(p.email, `🎟️ ${qty} ticket${qty > 1 ? 's' : ''} sold — ${ev.title}`, {
        tag: 'organizer.sale',
        heading: `You sold ${qty} ticket${qty > 1 ? 's' : ''}!`,
        preheader: `${o.buyerName} bought ${qty} ticket${qty > 1 ? 's' : ''} for ${ev.title}.`,
        body: `${detailTable([['Event', `<strong>${h(ev.title)}</strong>`], ['When', h(when(ev.startsAt))], ['Order #', `${h(o.id.slice(-8).toUpperCase())} · ${h(when(o.createdAt))}`], ['Buyer', buyerCell], ['Tickets', itemsHtml], ['Your revenue (this order)', o.orgFees ? `<strong>${money(round2(o.subtotal - o.orgFees))}</strong><br><span style="color:#6b7280;font-weight:400">${money(o.subtotal)} ticket sales − ${money(o.orgFees)} service fee (you chose to pay it)</span>` : `<strong>${money(o.subtotal)}</strong>`], ['Total sold', `${stats.sold} / ${stats.capacity}`], ['Total revenue to date', money(stats.orgFees ? stats.net : stats.revenue)]])}${attendeeTable(o)}`,
        cta: { label: 'View attendees', url: `${site()}/#/attendees/${ev.id}` },
      });
      for (const it of o.items) {
        const tier = ev.tiers.find((t) => t.id === it.tierId);
        if (tier && tier.sold >= tier.quantity) mail(p.email, `Sold out: ${tier.name} — ${ev.title}`, { tag: 'organizer.soldOut', heading: `"${tier.name}" is sold out! 🔥`, preheader: `All ${tier.quantity} ${tier.name} tickets are gone.`, body: `<p>All <strong>${tier.quantity}</strong> "${h(tier.name)}" tickets for <strong>${h(ev.title)}</strong> have been sold. You can add more tickets or a new ticket type from your dashboard.</p>`, cta: { label: 'Edit event', url: `${site()}/#/edit/${ev.id}` } });
      }
    }

    // Admin: sale alert
    alertAdmin('ticketSale', `Sale: ${qty} × ${ev.title} (${money(o.total)})`, {
      heading: 'New ticket sale',
      preheader: `${o.buyerName} paid ${money(o.total)} for ${ev.title}.`,
      body: detailTable([
        ...evRows(ev),
        ['Organizer', `${h((ev?.organizerName || p?.organization || p?.name) || '')}${p ? `<br><span style="color:#6b7280;font-weight:400">${h(p.email)}${p.phone ? ' · ' + h(p.phone) : ''}</span>` : ''}`],
        ['Order #', `${h(o.id.slice(-8).toUpperCase())} · ${h(when(o.createdAt))}`],
        ['Buyer', buyerCell],
        ['Tickets', itemsHtml],
        ['Ticket sales', money(o.subtotal)],
        ['Platform fees (yours)', `<strong>${money(round2(o.fees + (o.orgFees || 0)))}</strong>${o.orgFees ? ` <span style="color:#6b7280;font-weight:400">(${money(o.orgFees)} paid by the organizer)</span>` : ''}`],
        ['Total collected', `<strong>${money(o.total)}</strong>`],
        o.cardLast4 && ['Payment', `${h(o.cardBrand || 'Card')} •••• ${h(o.cardLast4)}${o.cardHolder ? ` · ${h(o.cardHolder)}` : ''}`],
        guests.size && ['Guest emails sent', String(guests.size)],
      ]) + attendeeTable(o),
      cta: { label: 'View orders', url: `${site()}/#/admin/orders` },
    });
  },

  orderRefunded(o) {
    const ev = db.events.find((e) => e.id === o.eventId);
    const title = ev ? ev.title : 'your event';
    mail(o.buyerEmail, `Refund issued: ${title}`, { tag: 'buyer.refund', heading: 'Your order was refunded', preheader: `${money(o.total)} is on its way back to you.`, body: `<p>Hi ${h(o.buyerName.split(' ')[0])}, your order for <strong>${h(title)}</strong> has been refunded (${money(o.total)}). The tickets on this order are no longer valid.</p>${detailTable([['Order #', h(o.id.slice(-8).toUpperCase())], ['Tickets', o.tickets.map((t) => t.code).join(', ')]])}` });
    if (o.buyerPhone) notifier.sms({ to: o.buyerPhone, tag: 'buyer.refund', body: `TicketJunkies: Your order ${o.id.slice(-8).toUpperCase()} for ${title} was refunded (${money(o.total)}). Those tickets are no longer valid.` });
    const p = ev && organizerOf(ev);
    if (p) mail(p.email, `Order refunded — ${title}`, { tag: 'organizer.refund', heading: 'An order was refunded', preheader: `${o.tickets.length} ticket(s) went back on sale.`, body: `<p>A TicketJunkies administrator refunded an order for <strong>${h(title)}</strong>. The ${o.tickets.length} ticket${o.tickets.length > 1 ? 's are' : ' is'} back on sale.</p>${detailTable([['Buyer', `${h(o.buyerName)} · ${h(o.buyerEmail)}`], ['Tickets', o.items.map((i) => `${i.qty} × ${h(i.tierName)}`).join('<br>')], ['Amount removed from your sales', money(o.subtotal)]])}`, cta: { label: 'Open dashboard', url: `${site()}/#/dashboard` } });
  },
};

// ---------- card helpers ----------
function luhnOk(num) {
  let sum = 0, alt = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = num.charCodeAt(i) - 48;
    if (alt) { d *= 2; if (d > 9) d -= 9; }
    sum += d; alt = !alt;
  }
  return sum % 10 === 0;
}
function cardBrandOf(num) {
  if (/^4/.test(num)) return 'Visa';
  if (/^(5[1-5]|2(2[2-9][1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720))/.test(num)) return 'Mastercard';
  if (/^3[47]/.test(num)) return 'Amex';
  if (/^(6011|65|64[4-9])/.test(num)) return 'Discover';
  if (/^35(2[89]|[3-8])/.test(num)) return 'JCB';
  if (/^3(0[0-5]|[68])/.test(num)) return 'Diners';
  return 'Card';
}
// Same card → same fingerprint, but the number can't be recovered from it.
function cardInfo(num, holder) {
  return {
    cardLast4: num.slice(-4), cardBrand: cardBrandOf(num), cardHolder: holder || '',
    cardFingerprint: 'fp_' + crypto.createHmac('sha256', db.settings.cardHashKey).update(num).digest('hex').slice(0, 20),
  };
}

// DEMO PAYMENT: checks the card's format only (online checkout and the POS card checkout). Replace with Stripe/PayPal before going live.
function demoCardCheck(p) {
  const num = String(p.cardNumber || '').replace(/\D/g, '');
  if (num.length < 13 || num.length > 19 || !luhnOk(num)) fail(400, 'Enter a valid card number');
  const exp = String(p.expiry || '').trim();
  if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(exp)) fail(400, 'Expiry must be MM/YY');
  const [mm, yy] = exp.split('/').map(Number);
  const now = new Date();
  if (2000 + yy < now.getFullYear() || (2000 + yy === now.getFullYear() && mm < now.getMonth() + 1)) fail(400, 'This card has expired');
  if (!/^\d{3,4}$/.test(String(p.cvc || '').trim())) fail(400, 'Enter a valid CVC');
  const cardHolder = str(p.cardHolder, { name: 'Name on card', max: 80, required: true });
  return cardInfo(num, cardHolder);
}

// ---------- Google reCAPTCHA ----------
// Google's public test keys show a red "testing only" warning and let everyone through, so they only run on a test computer.
const localHost = (h) => /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0|[^.]+|.+\.(local|test|localhost))$/i.test(String(h || '').replace(/:\d+$/, ''));
function captchaPublic(req) {
  const c = db.settings.captcha;
  const test = c.siteKey === RECAPTCHA_TEST_SITE;
  const testKeysOff = test && !localHost(req && req.headers && req.headers.host);
  const on = c.enabled && c.siteKey && c.secretKey && !testKeysOff;
  return { siteKey: on ? c.siteKey : '', register: !!(on && c.protectRegister), checkout: !!(on && c.protectCheckout), testKeys: test, testKeysOff };
}
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
async function requireCaptcha(req, body, where) {
  const pub = captchaPublic(req);
  if (!pub[where]) return;
  const token = typeof body.captcha === 'string' ? body.captcha : '';
  if (!token || token.length > 4000) fail(400, 'Please tick "I\'m not a robot" to continue');
  let result;
  try {
    const res = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: db.settings.captcha.secretKey, response: token, remoteip: clientIp(req) }),
      signal: AbortSignal.timeout(8000),
    });
    result = await res.json();
  } catch (e) {
    // If Google can't be reached, don't block real customers — log it and continue.
    console.error('[captcha] verification service unreachable, allowing request:', e.message);
    return;
  }
  if (!result.success) {
    const codes = result['error-codes'] || [];
    if (codes.includes('invalid-input-secret')) console.error('[captcha] secret key rejected by Google — check Admin → Settings');
    fail(400, codes.includes('timeout-or-duplicate') ? 'The robot check expired. Please tick "I\'m not a robot" again.' : 'Robot check failed. Please try again.');
  }
}

// ---------- request plumbing ----------
function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, limit >= MAX_BODY ? 'Upload too large (max 8MB)' : 'Request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new HttpError(400, 'Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}
// Picks the best compression the browser supports (Brotli, then gzip).
function pickEncoding(req) {
  const ae = String(req?.headers?.['accept-encoding'] || '');
  return /\bbr\b/.test(ae) ? 'br' : /\bgzip\b/.test(ae) ? 'gzip' : null;
}
function compress(buf, enc) {
  return enc === 'br'
    ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })
    : zlib.gzipSync(buf, { level: 6 });
}
const SECURITY_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
// Sent with every response: stop other sites framing the pages (clickjacking), switch off browser features the
// site never uses, and keep plugins/<base> tricks out. Camera (QR check-in) and location (weather) stay allowed for this site.
const BASE_HEADERS = {
  ...SECURITY_HEADERS,
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=(), usb=(self), bluetooth=(self)',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'Content-Security-Policy': "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'",
};
// Simple per-visitor speed limits for the forms bots like to hammer (log in, sign up, password reset, uploads, checkout).
const RATE_LIMITS = {
  'POST /api/auth/login': [20, 10 * 60000],
  'POST /api/payouts': [10, 60 * 60000],
  'POST /api/auth/register': [10, 60 * 60000],
  'POST /api/auth/forgot': [5, 15 * 60000],
  'POST /api/auth/reset': [10, 15 * 60000],
  'POST /api/upload': [60, 60 * 60000],
  'POST /api/cart/checkout': [20, 10 * 60000],
  'GET /api/scanner-invite': [30, 15 * 60000],
  'POST /api/scanner-invite': [10, 15 * 60000],
  'POST /api/organizer/scanners': [30, 60 * 60000],
};
const rateHits = new Map(); // "rule|ip" -> [timestamps]
function rateLimit(req, rule, [max, windowMs]) {
  const key = rule + '|' + clientIp(req);
  const now = Date.now();
  const hits = (rateHits.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= max) fail(429, `Too many attempts. Please wait ${Math.max(1, Math.ceil((windowMs - (now - hits[0])) / 60000))} minute(s) and try again.`);
  hits.push(now);
  rateHits.set(key, hits);
  if (rateHits.size > 20000) rateHits.clear();
}
// Real image check: the file's first bytes must match its type (a renamed script or web page is refused).
function imageBytesOk(buf, type) {
  if (type === 'png') return buf.length > 8 && buf[0] === 0x89 && buf.slice(1, 4).toString('latin1') === 'PNG';
  if (type === 'jpg' || type === 'jpeg') return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (type === 'gif') return buf.length > 6 && buf.slice(0, 4).toString('latin1') === 'GIF8';
  if (type === 'webp') return buf.length > 12 && buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP';
  return false;
}
function send(res, status, obj) {
  let body = Buffer.from(JSON.stringify(obj));
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Vary': 'Accept-Encoding', ...SECURITY_HEADERS };
  const enc = body.length > 1024 ? pickEncoding(res.req) : null;
  if (enc) { body = compress(body, enc); headers['Content-Encoding'] = enc; }
  headers['Content-Length'] = body.length;
  res.writeHead(status, headers);
  res.end(body);
}

// ---------- API routes ----------
const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler });
};

route('GET', '/api/meta', ({ req }) => {
  const m = db.settings.maps;
  return {
    categories: categoryNames(), categoryStyles: categoryStyles(), categoryDisplay: catDisplay(), categoryCounts: liveCategoryCounts(), feePercent: db.settings.feePercent, feeFixed: db.settings.feeFixed,
    maps: { googleMapsKey: m.googleMapsKey, center: { lat: m.weatherLat, lng: m.weatherLng }, country: m.country || '' },
    captcha: captchaPublic(req),
    preloader: db.settings.preloader,
    clock: db.settings.clock,
    slider: sliderSettings(),
    sponsors: sponsorsPublic(),
    scanner: scannerSettings(),
    hero: heroSettings(),
    pages: pagesSettings(),
    forms: formsPublic(),
    security: { idleMinutes: SEC().idleMinutes, allowReset: SEC().allowReset, minPassword: SEC().minPassword, landing: SEC().landing || {} },
    ppv: (() => { const c = ppvCfg(); return { on: c.on, test: c.mode === 'test', replayHours: c.replayHours, maxReplayHours: c.maxReplayHours, maxPerOrder: c.maxPerOrder, requireApproval: c.requireApproval }; })(),
    rsvp: rsvpMetaOut(rsvpG()),
    weatherPlace: { name: m.weatherPlace, lat: m.weatherLat, lng: m.weatherLng },
  };
});

// Weather forecast for any location (cached 30 min per spot)
route('GET', '/api/weather', async ({ query }) => {
  const lat = Number(query.get('lat')), lng = Number(query.get('lng'));
  if (!validLatLng(lat, lng)) fail(400, 'Invalid location');
  try { return { forecast: await forecast(lat, lng) }; }
  catch (e) { fail(503, 'Weather is temporarily unavailable'); }
});

// Address lookup for the event form's map pin
route('GET', '/api/geocode', async ({ req, query }) => {
  requireOrganizer(req);
  const hit = await geocodePlace({ venue: query.get('venue') || '', address: query.get('address') || '', city: query.get('city') || '', country: db.settings.maps.country });
  if (!hit) fail(404, "Couldn't find that address — drag the pin to the venue instead");
  return { result: hit };
});

/** v3.0.5: the Organizers list entry of an organizer account (found by link, then by name; made when missing). */
function orgForUser(u, create = true) {
  if (!u) return null;
  db.organizers ||= [];
  let o = db.organizers.find((x) => x.userId && x.userId === u.id);
  if (o) return o;
  const name = String(u.organization || u.name || '').trim();
  if (!name) return null;
  o = db.organizers.find((x) => !x.userId && norm(x.name) === norm(name));
  if (o) { o.userId = u.id; o.email ||= u.email; o.phone ||= u.phone || ''; return o; }
  if (!create || db.organizers.some((x) => norm(x.name) === norm(name))) return null;
  o = { id: newId('org'), name, email: u.email, phone: u.phone || '', website: '', notes: '', logoUrl: '', description: '', userId: u.id, createdById: u.id, createdAt: new Date().toISOString() };
  db.organizers.push(o);
  return o;
}
// v3.0.8: social handles (same five networks as venue pages)
function orgSocials(sIn) {
  const out = {}; sIn = sIn && typeof sIn === 'object' ? sIn : {};
  for (const k of VENUE_SOCIALS) { const v = str(sIn[k], { name: 'Social handle', max: 200 }); if (v) { if (/[\s"'<>]/.test(v)) fail(400, 'Social handles and links cannot contain spaces'); out[k] = v; } }
  return out;
}
const orgProfileView = (o, u) => ({ socials: (o && o.socials) || {}, id: o ? o.id : null, name: o ? o.name : u.organization || u.name, email: o ? o.email || '' : u.email, phone: o ? o.phone || '' : u.phone || '', website: o ? o.website || '' : '', logoUrl: o ? o.logoUrl || '' : '', description: o ? o.description || '' : '' });
// v3.0.5: organizers see and edit their own organizer / promoter details (name, logo, description, contact)
route('GET', '/api/organizer/profile', ({ req }) => {
  const u = requireOrganizer(req);
  const o = orgForUser(u, u.role === 'organizer');
  if (o) saveDb();
  return { profile: orgProfileView(o, u) };
});
route('PUT', '/api/organizer/profile', ({ req, body }) => {
  const u = requireOrganizer(req);
  const o = orgForUser(u, true) || fail(409, 'Another organizer already uses the name "' + (u.organization || u.name) + '". Ask the admin to link it to your account.');
  const data = organizerInput({ ...o, name: body.name, email: body.email, phone: body.phone, website: body.website, logoUrl: body.logoUrl, description: body.description, userId: u.id });
  if (db.organizers.some((x) => x.id !== o.id && norm(x.name) === norm(data.name))) fail(409, 'Another organizer already has this name');
  const old = o.name;
  Object.assign(o, { name: data.name, email: data.email, phone: data.phone, website: data.website, logoUrl: data.logoUrl, description: data.description, updatedAt: new Date().toISOString() });
  if (body.socials !== undefined) o.socials = orgSocials(body.socials);
  const changed = old !== o.name ? renameOnEvents('organizer', old, o) : 0;
  u.organization = o.name;
  saveDb();
  return { profile: orgProfileView(o, u), eventsUpdated: changed, user: publicUser(u) };
});

route('POST', '/api/auth/register', async ({ req, body, res }) => {
  await requireCaptcha(req, body, 'register');
  const name = str(body.name, { name: 'Name', max: 80, required: true });
  const email = str(body.email, { name: 'Email', max: 160, required: true }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address');
  const password = typeof body.password === 'string' ? body.password : '';
  checkPassword(password);
  const role = ['organizer', 'promoter'].includes(body.role) ? 'organizer' : 'user';
  const organization = str(body.organization, { name: 'Organizer name', max: 100, required: role === 'organizer' });
  if (db.users.some((u) => u.email === email)) fail(409, 'An account with this email already exists');
  const phone = normalizePhone(body.phone);
  if (phone === null) fail(400, 'Enter a valid mobile number, e.g. 242-555-1234 or +1 242 555 1234');
  if (!phone) fail(400, 'Mobile number is required');
  const user = { id: newId('usr'), name, email, phone, passwordHash: hashPassword(password), role, organization, suspended: false, createdAt: new Date().toISOString() };
  db.users.push(user);
  if (role === 'organizer') orgForUser(user, true); // v3.0.5: shows in Admin → Organizers straight away
  // Complimentary tickets sent to this email before the person had an account now appear in their dashboard.
  for (const o of db.orders) if (!o.userId && String(o.buyerEmail || '').toLowerCase() === email) o.userId = user.id;
  startSession(res, user);
  saveDb();
  Notify.registered(user);
  return { user: publicUser(user) };
});

route('POST', '/api/auth/login', ({ body, res }) => {
  const email = str(body.email, { name: 'Email or username', max: 160, required: true }).toLowerCase();
  // Email, or the username of a Door Scanner account
  const user = db.users.find((u) => u.email === email) || db.users.find((u) => u.username && u.username === email);
  const sec = SEC(), now = Date.now();
  let lf = loginFails.get(email);
  if (lf && lf.until && lf.until <= now) { loginFails.delete(email); lf = null; }
  const lockMsg = (until) => `Too many wrong tries. Please wait ${Math.max(1, Math.ceil((until - Date.now()) / 60000))} minute(s) and try again${sec.allowReset ? ', or reset your password' : ''}.`;
  if (sec.maxAttempts && lf && lf.until) fail(429, lockMsg(lf.until));
  if (!user || !verifyPassword(String(body.password || ''), user.passwordHash)) {
    if (sec.maxAttempts) {
      lf = lf || { count: 0, until: 0 };
      lf.count++;
      if (loginFails.size > 5000) loginFails.clear();
      loginFails.set(email, lf);
      if (lf.count >= sec.maxAttempts) { lf.until = now + sec.lockMinutes * 60000; fail(429, lockMsg(lf.until)); }
      const left = sec.maxAttempts - lf.count;
      if (left <= 2) fail(401, `Incorrect email or password (${left} ${left === 1 ? 'try' : 'tries'} left)`);
    }
    fail(401, 'Incorrect email, username or password');
  }
  loginFails.delete(email);
  if (user.suspended) fail(403, 'This account has been suspended. Please contact support.');
  if (user.role === 'scanner' && !scannerUsable(user)) fail(403, 'This door scanner account is turned off. Please contact the event organizer.');
  user.lastLoginAt = new Date().toISOString();
  for (const o of db.orders) if (!o.userId && String(o.buyerEmail || '').toLowerCase() === email) o.userId = user.id;
  setLoginPrefs(user, body);
  startSession(res, user);
  saveDb();
  return { user: publicUser(user) };
});

route('POST', '/api/auth/logout', ({ req, res }) => {
  const token = parseCookies(req).tj_session;
  if (token) delete db.sessions[token];
  res.setHeader('Set-Cookie', 'tj_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
  saveDb();
  return { ok: true };
});

route('GET', '/api/auth/me', ({ req }) => ({ user: publicUser(currentUser(req)) }));
// v3.0.36: "still here" check-in from an open page while the person is active: keeps the no-activity timer in step
route('GET', '/api/auth/ping', ({ req }) => ({ in: !!currentUser(req) }));
// v3.0.15: Log in & log out settings (#/login-settings)
function loginPrefsView(req, u) {
  const token = parseCookies(req).tj_session, s = token && db.sessions[token];
  const ends = s ? (s.created || Date.now()) + Math.min(s.ms || Infinity, sessionMs(u)) : 0;
  return { ...loginPrefs(u), siteMaxHours: Math.round(sessionMs(u) / 3600000), idleMinutes: SEC().idleMinutes,
    session: s ? { endsAt: new Date(ends).toISOString(), closeOnExit: !!s.close } : null,
    otherSessions: Object.entries(db.sessions).filter(([t, x]) => x.userId === u.id && t !== token && x.expires > Date.now()).length };
}
route('GET', '/api/auth/login-prefs', ({ req }) => { const u = currentUser(req) || fail(401, 'Please log in first'); return { prefs: loginPrefsView(req, u) }; });
route('PUT', '/api/auth/login-prefs', ({ req, res, body }) => {
  const u = currentUser(req) || fail(401, 'Please log in first');
  setLoginPrefs(u, body || {});
  // the new choice also applies to this log-in straight away
  const token = parseCookies(req).tj_session, s = token && db.sessions[token];
  if (s) { s.ms = sessionLen(u); s.close = loginPrefs(u).closeOnExit; s.expires = (s.created || Date.now()) + s.ms; if (s.expires <= Date.now()) s.expires = Date.now() + 60000; sessionCookie(res, token, s); }
  saveDb();
  return { prefs: loginPrefsView(req, u) };
});
route('POST', '/api/auth/logout-others', ({ req }) => {
  const u = currentUser(req) || fail(401, 'Please log in first');
  const token = parseCookies(req).tj_session;
  const n = Object.entries(db.sessions).filter(([t, x]) => x.userId === u.id && t !== token).length;
  killSessions(u.id, token); saveDb();
  return { ok: true, loggedOut: n };
});
// v3.0.12: each organizer / admin picks the layout style of their dashboard (saved on the account)
const DASH_LAYOUTS = ['big', 'tiles', 'compact', 'side'], ADMIN_LAYOUTS = ['cards', 'tiles', 'compact', 'side'];
route('PUT', '/api/auth/layout', ({ req, body }) => {
  const u = currentUser(req) || fail(401, 'Please log in first');
  const which = body.which === 'admin' ? 'admin' : 'dash', v = String(body.layout || '');
  if (which === 'admin' ? u.role !== 'admin' : (u.role !== 'organizer' && u.role !== 'admin')) fail(403, 'Not allowed');
  if (!(which === 'admin' ? ADMIN_LAYOUTS : DASH_LAYOUTS).includes(v)) fail(400, 'Unknown layout');
  u[which === 'admin' ? 'adminLayout' : 'dashLayout'] = v; saveDb();
  return { user: publicUser(u) };
});

// ---------- password reset ----------
function sendReset(u, byAdmin = false) {
  const now = Date.now();
  db.resets = db.resets.filter((r) => r.expires > now);
  if (!byAdmin && db.resets.filter((r) => r.userId === u.id).length >= 3) return false; // at most 3 open links per person
  const token = crypto.randomBytes(32).toString('hex');
  const minutes = SEC().resetMinutes;
  db.resets.push({ hash: sha256(token), userId: u.id, expires: now + minutes * 60000, createdAt: new Date().toISOString() });
  saveDb();
  Notify.passwordReset(u, `${site()}/#/reset?token=${token}`, durLabel(minutes));
  return true;
}
route('POST', '/api/auth/forgot', ({ body }) => {
  if (!SEC().allowReset) fail(403, 'Password resets are turned off. Please contact support.');
  const email = str(body.email, { name: 'Email', max: 160, required: true }).toLowerCase();
  const u = db.users.find((x) => x.email === email);
  if (u && !u.suspended) sendReset(u);
  // Same answer whether or not the account exists, so nobody can test which emails are registered.
  return { ok: true, valid: durLabel(SEC().resetMinutes) };
});
route('POST', '/api/auth/reset', ({ body, res }) => {
  const token = String(body.token || '');
  const now = Date.now();
  const r = /^[a-f0-9]{64}$/.test(token) && db.resets.find((x) => x.hash === sha256(token) && x.expires > now);
  const u = r && db.users.find((x) => x.id === r.userId);
  if (!u || u.suspended) fail(400, 'This reset link has expired or was already used. Please ask for a new one.');
  const password = String(body.password || '');
  checkPassword(password, 'New password');
  u.passwordHash = hashPassword(password);
  u.lastLoginAt = new Date().toISOString();
  db.resets = db.resets.filter((x) => x.userId !== u.id);
  killSessions(u.id);
  loginFails.delete(u.email);
  startSession(res, u);
  saveDb();
  return { user: publicUser(u) };
});

// ---------- homepage search filters (organizer, venue, date, year, time of day) ----------
const SITE_TZ = 'America/Nassau';
const siteDtf = new Intl.DateTimeFormat('en-CA', { timeZone: SITE_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
function siteParts(iso) {
  const p = Object.fromEntries(siteDtf.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, year: p.year, hour: Number(p.hour) % 24 };
}
const TIME_SLOTS = { morning: (h) => h >= 5 && h < 12, afternoon: (h) => h >= 12 && h < 17, evening: (h) => h >= 17 && h < 21, night: (h) => h >= 21 || h < 5 };
function searchFilters(query) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(query.get('date') || '') ? query.get('date') : '';
  const year = /^\d{4}$/.test(query.get('year') || '') ? query.get('year') : '';
  const time = TIME_SLOTS[query.get('time')] ? query.get('time') : '';
  // v3.0.16: price range "free" | "<min>-<max>"
  const pv = String(query.get('price') || ''); const pm = /^(\d+(?:\.\d+)?)?-(\d+(?:\.\d+)?)?$/.exec(pv);
  const price = pv === 'free' ? [0, 0] : pm && (pm[1] || pm[2]) ? [pm[1] ? Number(pm[1]) : 0, pm[2] ? Number(pm[2]) : Infinity] : null;
  return { ev: norm(query.get('ev')), organizer: norm(query.get('organizer')), venue: norm(query.get('venue')), date, year, time, price };
}
function matchesFilters(e, f) {
  if (f.ev && norm(e.title) !== f.ev) return false; // v3.0.17: event name (all dates of a series)
  if (f.organizer && !eventOrganizers(e).some((n) => norm(n) === f.organizer)) return false;
  if (f.venue && !eventVenueNames(e).some((n) => norm(n) === f.venue)) return false;
  if (f.price) { const ts = (e.tiers || []).filter(isPublicTier); const ps = ts.length ? ts.map((t) => Number(t.price) || 0) : [0]; if (!ps.some((p) => p >= f.price[0] && p <= f.price[1])) return false; }
  if (f.date || f.year || f.time) {
    const s = siteParts(e.startsAt);
    if (f.year && s.year !== f.year) return false;
    if (f.time && !TIME_SLOTS[f.time](s.hour)) return false;
    if (f.date) { const end = siteParts(new Date(new Date(e.endsAt).getTime() - 1)).date; if (f.date < s.date || f.date > end) return false; }
  }
  return true;
}
const upcomingPublished = () => db.events.filter((e) => e.status === 'published' && new Date(e.endsAt).getTime() > Date.now());
// Choices for the search dropdowns, taken from events people can buy tickets for right now
route('GET', '/api/search-options', () => {
  const orgs = new Map(), venues = new Map(), years = new Set([String(new Date().getFullYear())]), evs = new Map();
  for (const e of upcomingPublished()) {
    if (e.visibility !== 'private' && e.title && !evs.has(norm(e.title))) evs.set(norm(e.title), e.title.trim());
    for (const n of eventOrganizers(e)) if (!orgs.has(norm(n))) orgs.set(norm(n), n);
    for (const n of eventVenueNames(e)) if (!venues.has(norm(n))) venues.set(norm(n), n);
    years.add(siteParts(e.startsAt).year);
  }
  const abc = (a, b) => a.localeCompare(b);
  return { events: [...evs.values()].sort(abc), organizers: [...orgs.values()].sort(abc), venues: [...venues.values()].sort(abc), years: [...years].sort() };
});

// Calendar of events: every published event on the days it takes place (Nassau time).
// An overnight party that ends before 6 AM only counts on the day it starts.
const siteTimeFmt = new Intl.DateTimeFormat('en-US', { timeZone: SITE_TZ, hour: 'numeric', minute: '2-digit' });
function calendarDays(e) {
  const start = siteParts(e.startsAt).date;
  let end = siteParts(new Date(new Date(e.endsAt).getTime() - 6 * 3600e3)).date;
  if (end < start) end = start;
  const out = []; const d = new Date(start + 'T00:00:00Z');
  for (let i = 0; i < 62; i++) { const k = d.toISOString().slice(0, 10); if (k > end) break; out.push(k); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}
function shortText(s, n = 170) { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t; }
route('GET', '/api/calendar', async ({ req, query }) => {
  const viewer = currentUser(req);
  const today = siteParts(new Date()).date;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.get('month') || '') ? query.get('month') : today.slice(0, 7);
  const now = Date.now();
  const events = [];
  for (const e of db.events) {
    if (e.status !== 'published') continue;
    const all = calendarDays(e);
    const days = all.filter((k) => k.startsWith(month));
    if (!days.length) continue;
    const pe = publicEvent(e, viewer);
    const lp = lowestPrice(e.tiers);
    events.push({ id: e.id, title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, venue: e.venue || '', city: e.city || '', address: e.address || '', lat: Number.isFinite(e.lat) ? e.lat : null, lng: Number.isFinite(e.lng) ? e.lng : null, category: e.category, sessionLabel: e.sessionLabel || '',
      time: siteTimeFmt.format(new Date(e.startsAt)), endTime: siteTimeFmt.format(new Date(e.endsAt)), startDay: all[0], days, ended: new Date(e.endsAt).getTime() < now,
      imageUrl: e.imageUrl || '', summary: shortText(e.description), organizer: pe.organizer,
      ...lp });
  }
  events.sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const hol = await publicHolidays(db.settings.maps?.country || 'Bahamas', Number(month.slice(0, 4)));
  return { month, today, events, holidayCountry: hol.country, holidays: hol.holidays.filter((x) => x.date.startsWith(month)) };
});

route('GET', '/api/events', ({ req, query }) => {
  const viewer = currentUser(req);
  const q = (query.get('q') || '').toLowerCase().trim();
  const category = query.get('category') || '';
  const city = (query.get('city') || '').toLowerCase().trim();
  const filters = searchFilters(query);
  const list = upcomingPublished()
    .filter((e) => !category || e.category === category)
    .filter((e) => !city || e.city.toLowerCase().includes(city))
    .filter((e) => matchesFilters(e, filters))
    .filter((e) => {
      if (!q) return true;
      const p = db.users.find((u) => u.id === e.organizerId);
      return [e.title, e.description, e.venue, ...eventVenueNames(e), e.city, e.category, ...(e.tags || []), e.organizerName, p?.organization, p?.name].join(' ').toLowerCase().includes(q);
    })
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const seen = new Map();
  const out = [];
  for (const e of list) {
    if (e.seriesId) {
      if (seen.has(e.seriesId)) { seen.get(e.seriesId).moreDates++; continue; }
      const pe = { ...publicEvent(e, viewer), moreDates: 0 };
      seen.set(e.seriesId, pe); out.push(pe);
    } else out.push(publicEvent(e, viewer));
  }
  return { events: out };
});

// Expired events (already ended), most recent first: for the "Expired events" section on the home page. No ticket info.
route('GET', '/api/past-events', () => {
  const now = Date.now();
  const list = db.events.filter((e) => e.status === 'published' && new Date(e.endsAt).getTime() <= now)
    .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt)).slice(0, 200);
  return { events: list.map((e) => ({
    id: e.id, url: eventPath(e), title: e.title, category: e.category, description: e.description,
    startsAt: e.startsAt, endsAt: e.endsAt, venue: e.venue, city: e.city, imageUrl: e.imageUrl || '', sessionLabel: e.sessionLabel || '',
    organizers: eventOrganizers(e).length ? eventOrganizers(e) : [(db.users.find((u) => u.id === e.organizerId) || {}).organization || (db.users.find((u) => u.id === e.organizerId) || {}).name].filter(Boolean),
  })) };
});
// Page views of a single event page (shown on the page). Not counted: the event's organizer, admins, search bots.
route('POST', '/api/events/:id/view', ({ req, params }) => {
  const ev = findEvent(params.id);
  if (!ev || hiddenStatus(ev.status)) fail(404, 'Event not found');
  const viewer = currentUser(req);
  const bot = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|lighthouse|curl|wget|python|node-fetch/i.test(String(req.headers['user-agent'] || ''));
  if (!bot && !(viewer && (viewer.id === ev.organizerId || viewer.role === 'admin'))) {
    rateLimit(req, 'view', [120, 10 * 60000]);
    ev.views = (ev.views || 0) + 1;
    saveSessionsSoon();
  }
  return { views: ev.views || 0 };
});
route('GET', '/api/events/:id', ({ req, params }) => {
  const viewer = currentUser(req);
  const ev = findEvent(params.id);
  if (!ev || (hiddenStatus(ev.status) && ev.organizerId !== viewer?.id && viewer?.role !== 'admin')) fail(404, 'Event not found');
  return { event: { ...publicEvent(ev, viewer), venueInfo: eventVenueInfo(ev) } };
});
// Venue card on the event page (next to the organizer): photo, short description and phone of a saved venue
function eventVenueInfo(ev) {
  const id = venueIdFor(ev.venue, ev.city);
  const v = id && (db.venues || []).find((x) => x.id === id);
  if (!v) return null;
  applyVenuePhotos();
  return { id: v.id, imageUrl: v.imageUrl || '', description: String(v.description || '').slice(0, 220), phone: v.phone || '', website: v.website || '' };
}

route('POST', '/api/events', async ({ req, body }) => {
  const user = requireOrganizer(req);
  const base = { ...body, organizerName: String(body.organizerName || '').trim() || user.organization || user.name };
  if (base.schedule === 'series' && base.ppv && base.ppv.on) fail(400, 'A pay-per-view event has one date and time. Create one pay-per-view for each show.');
  if (base.schedule === 'series') {
    const sessions = Array.isArray(body.sessions) ? body.sessions : [];
    if (sessions.length < 2) fail(400, 'Add at least 2 dates/times for a recurring event (or choose One-day event)');
    if (sessions.length > 60) fail(400, 'A recurring event can have at most 60 dates/times');
    const now = new Date().toISOString();
    const seriesId = newId('ser');
    const made = sessions.map((sn, i) => {
      const label = `Date #${i + 1}`;
      if (!sn || isNaN(new Date(sn.startsAt))) fail(400, `${label}: start date/time is required`);
      if (!sn.endsAt || isNaN(new Date(sn.endsAt)) || new Date(sn.endsAt) <= new Date(sn.startsAt)) fail(400, `${label}: end time must be after the start time`);
      const own = sn.imageUrl ? { imageUrl: sn.imageUrl, imageShareUrl: sn.imageShareUrl || '', imageLabel: sn.imageLabel || '', flyers: [...(base.imageUrl ? [{ url: base.imageUrl, shareUrl: base.imageShareUrl || '', label: base.imageLabel || '' }] : []), ...(Array.isArray(base.flyers) ? base.flyers : [])] } : {};
      const data = validateEvent({ ...base, ...own, startsAt: sn.startsAt, endsAt: sn.endsAt, sessionLabel: sn.label || '' }, null);
      return { id: newId('evt'), organizerId: user.id, ...data, ...(user.role === 'admin' && body.feeOff ? { feeOff: true } : {}), seriesId, createdAt: now };
    });
    const seen = new Set();
    for (const e of made) { if (seen.has(e.startsAt)) fail(400, 'Two dates/times start at exactly the same moment. Change or remove one.'); seen.add(e.startsAt); }
    made.sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
    db.events.push(...made);
    followLeadOrganizer(made, user);
    syncDirectory(made[0], db.users.find((u) => u.id === made[0].organizerId) || user);
    saveDb();
    await withTimeout(ensureGeo(made[0]), 10000);
    const first = db.events.find((e) => e.id === made[0].id) || made[0];
    if (validLatLng(first.lat, first.lng)) { for (const e of made) { if (e.id === first.id) continue; e.lat = first.lat; e.lng = first.lng; e.geoPrecision = first.geoPrecision; } saveDb(); }
    Notify.eventCreated(first, user);
    return { event: publicEvent(first, user), created: made.length };
  }
  if (base.schedule === 'series') base.schedule = 'single';
  const data = validateEvent(base, null);
  const ppvNote = ppvGate(data, user, ppvCfg());
  const ev = { id: newId('evt'), organizerId: user.id, ...data, ...(user.role === 'admin' && body.feeOff ? { feeOff: true } : {}), createdAt: new Date().toISOString() };
  db.events.push(ev);
  followLeadOrganizer([ev], user);
  syncDirectory(ev, db.users.find((u) => u.id === ev.organizerId) || user);
  saveDb();
  await withTimeout(ensureGeo(ev), 10000);
  Notify.eventCreated(ev, user);
  if (ppvNote === 'pending') mail(adminRecipients(), `[Admin] Pay-per-view to approve: ${ev.title}`, { tag: 'admin.ppvReview', heading: 'A pay-per-view is waiting for approval', preheader: `${user.organization || user.name} created "${ev.title}".`, body: `<p>${h(user.organization || user.name)} created the pay-per-view <strong>${h(ev.title)}</strong> (${h(when(ev.startsAt))}). It stays hidden until you approve it.</p>`, cta: { label: 'Review pay-per-views', url: `${site()}/#/admin/ppv` } });
  return { event: publicEvent(ev, user), created: 1, ...(ppvNote ? { ppvNote } : {}) };
});

route('PUT', '/api/events/:id', async ({ req, body, params }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id);
  const merged = { ...publicEvent(ev, user), tiers: ev.tiers, ...body };
  if (body.organizerName !== undefined && body.organizers === undefined) merged.organizers = [body.organizerName];
  const moved = ['venue', 'address', 'city'].some((k) => body[k] !== undefined && String(body[k]).trim() !== ev[k]);
  if (moved && body.lat === undefined) { merged.lat = null; merged.lng = null; }
  const before = { status: ev.status };
  const was = { startsAt: ev.startsAt, endsAt: ev.endsAt, venue: ev.venue, address: ev.address, city: ev.city };
  const data = validateEvent(merged, ev);
  const ppvNote = ppvGate(data, user, ppvCfg());
  Object.assign(ev, data, { updatedAt: new Date().toISOString() });
  if (user.role === 'admin' && body.feeOff !== undefined) { if (body.feeOff) ev.feeOff = true; else delete ev.feeOff; }
  const rsvpMoved = rsvpWhatChanged(was, ev);
  if (rsvpMoved.length && ev.rsvp && was.startsAt !== ev.startsAt) delete ev.rsvp.remindedAt;
  const moved2 = followLeadOrganizer([ev], user);
  syncDirectory(ev, moved2 ? moved2.to : user);
  saveDb();
  await withTimeout(ensureGeo(ev), 10000);
  if (moved2) assignedMail(ev, moved2.to, moved2.from, user);
  Notify.eventChanged(ev, before, user);
  const rsvpNotified = rsvpMoved.length && ev.rsvp && ev.rsvp.notifyChanges !== false && ev.status !== 'cancelled' && ev.status !== 'draft' ? rsvpChangedMail(ev, was, rsvpMoved) : 0;
  return { event: publicEvent(ev, user), ...(rsvpNotified ? { rsvpNotified } : {}), ...(moved2 ? { assignedTo: { id: moved2.to.id, name: moved2.to.organization || moved2.to.name } } : {}), ...(ppvNote ? { ppvNote } : {}) };
});

// v3.0.8: postpone (new date or "to be announced") for every kind of event
route('POST', '/api/events/:id/postpone', ({ req, body, params }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id);
  if (body.clear) { delete ev.postponed; ev.updatedAt = new Date().toISOString(); saveDb(); return { event: publicEvent(ev, user) }; }
  if (ev.status === 'cancelled') fail(400, 'This event is cancelled. Publish it again before giving it a new date.');
  const tba = !!body.tba;
  const note = str(body.note, { name: 'Message', max: 500 });
  const from = ev.startsAt;
  if (!tba) {
    const s = new Date(body.startsAt || '');
    if (isNaN(s)) fail(400, 'Choose the new date and start time');
    if (s.getTime() < Date.now() - 60000) fail(400, 'The new date must be in the future');
    const dur = Math.max(0, new Date(ev.endsAt) - new Date(ev.startsAt)) || 3 * 3600000;
    let e = body.endsAt ? new Date(body.endsAt) : new Date(s.getTime() + dur);
    if (isNaN(e)) e = new Date(s.getTime() + dur);
    if (e <= s) fail(400, 'The end time must be after the start time');
    ev.startsAt = s.toISOString(); ev.endsAt = e.toISOString();
  }
  ev.postponed = { at: new Date().toISOString(), from: (ev.postponed && ev.postponed.from) || from, tba, note };
  ev.updatedAt = new Date().toISOString();
  saveDb();
  Notify.eventPostponed(ev, from, user);
  return { event: publicEvent(ev, user) };
});

route('DELETE', '/api/events/:id', ({ req, params, query }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id);
  const sold = db.orders.some((o) => o.eventId === ev.id && !o.test);
  // v3.0.8: admins can delete an event that has sales. It is cancelled first (ticket holders told); orders stay on file.
  const force = sold && user.role === 'admin' && query.get('force') === '1';
  if (force) {
    if (ev.status !== 'cancelled') { ev.status = 'cancelled'; Notify.eventCancelledBuyers(ev); }
    db.events = db.events.filter((e) => e.id !== ev.id);
    if (db.guests) db.guests = db.guests.filter((g) => g.eventId !== ev.id);
    if (db.rsvps) db.rsvps = db.rsvps.filter((r) => r.eventId !== ev.id);
    saveDb();
    Notify.eventDeleted(ev, { ...user, forced: true });
    return { ok: true, deleted: true };
  }
  if (sold) {
    const before = { status: ev.status };
    ev.status = 'cancelled';
    saveDb();
    if (before.status !== 'cancelled') Notify.eventChanged(ev, before, user);
    return { ok: true, cancelled: true, message: 'Event has ticket sales, so it was cancelled instead of deleted.' };
  }
  db.events = db.events.filter((e) => e.id !== ev.id);
  if (db.guests) db.guests = db.guests.filter((g) => g.eventId !== ev.id);
  if (db.rsvps) db.rsvps = db.rsvps.filter((r) => r.eventId !== ev.id);
  saveDb();
  Notify.eventDeleted(ev, user);
  return { ok: true, deleted: true };
});

// Optional name + email for each ticket ("Who's coming?"). Each person with an email gets their own ticket email + PDF.
// Attendee details for every ticket: first name, last name, email and mobile number are all required.
function ticketHolders(list, count) {
  const att = Array.isArray(list) ? list : [];
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = att[i] && typeof att[i] === 'object' ? att[i] : {};
    const T = `Ticket ${i + 1}`;
    let first = str(a.firstName, { name: `${T} first name`, max: 40 });
    let last = str(a.lastName, { name: `${T} last name`, max: 40 });
    if (!first && !last && a.name) { const p = str(a.name, { name: `${T} name`, max: 80 }).split(/\s+/); first = p.length > 1 ? p.slice(0, -1).join(' ') : p[0]; last = p.length > 1 ? p[p.length - 1] : ''; }
    if (!first) fail(400, `${T}: enter the attendee's first name`);
    if (!last) fail(400, `${T}: enter the attendee's last name`);
    const email = str(a.email, { name: `${T} email`, max: 160 }).toLowerCase();
    if (!email) fail(400, `${T}: enter the attendee's email`);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, `${T}: enter a valid email address`);
    const phone = normalizePhone(a.phone);
    if (!phone) fail(400, `${T}: enter a valid mobile number`);
    out.push({ holderName: `${first} ${last}`, holderFirstName: first, holderLastName: last, holderEmail: email, holderPhone: phone });
  }
  return out;
}

route('POST', '/api/events/:id/checkout', async ({ req, body, params }) => {
  const user = requireUser(req);
  // Verified first: everything after this point runs without pausing, so ticket counts can't be oversold.
  await requireCaptcha(req, body, 'checkout');
  const ev = db.events.find((e) => e.id === params.id);
  const coupon = body.coupon ? cpnFind(body.coupon) : null;
  if (coupon && ev && !cpnFits(coupon, ev)) fail(400, `Coupon "${coupon.code}" doesn't apply to this event`);
  const order = placeOrder(user, ev, body, { coupon });
  if (coupon && order.discount) { coupon.used = (coupon.used || 0) + 1; saveDb(); }
  Notify.orderPlaced(order, ev);
  return { order: orderView(order) };
});

// Shopping cart: tickets for several events paid in one go. Every event is checked first,
// so either the whole cart is bought or nothing is (no awaits in between, so nothing can sell out halfway).
route('POST', '/api/cart/checkout', async ({ req, body }) => {
  const user = requireUser(req);
  const carts = (Array.isArray(body.carts) ? body.carts : []).filter((c) => c && typeof c === 'object');
  if (!carts.length) fail(400, 'Your cart is empty');
  if (carts.length > 20) fail(400, 'Your cart can hold tickets for up to 20 events at a time');
  const ids = carts.map((c) => String(c.eventId || ''));
  if (new Set(ids).size !== ids.length) fail(400, 'Each event can only be in your cart once');
  await requireCaptcha(req, body, 'checkout');
  const shared = { buyerFirstName: body.buyerFirstName, buyerLastName: body.buyerLastName, buyerName: body.buyerName, buyerEmail: body.buyerEmail, buyerPhone: body.buyerPhone, payment: body.payment };
  const jobs = carts.map((c, i) => {
    const ev = db.events.find((e) => e.id === ids[i]);
    if (!ev) fail(404, 'One of the events in your cart is no longer available. Please remove it and try again.');
    return { ev, b: { ...shared, items: c.items, attendees: c.attendees, extras: c.extras } };
  });
  const coupon = body.coupon ? cpnFind(body.coupon) : null;
  if (coupon && !jobs.some((j) => cpnFits(coupon, j.ev))) fail(400, `Coupon "${coupon.code}" doesn't apply to the tickets in your cart`);
  for (const j of jobs) {
    try { placeOrder(user, j.ev, j.b, { dry: true, coupon }); }
    catch (e) { if (e instanceof HttpError && jobs.length > 1) e.message = `${j.ev.title}: ${e.message}`; throw e; }
  }
  const cartId = newId('cart');
  const orders = jobs.map((j) => placeOrder(user, j.ev, j.b, { cartId, coupon }));
  if (coupon && orders.some((o) => o.discount)) { coupon.used = (coupon.used || 0) + 1; saveDb(); }
  orders.forEach((o, i) => Notify.orderPlaced(o, jobs[i].ev));
  return { cartId, orders: orders.map(orderView) };
});

// Checks one event's tickets + buyer + payment and creates the order (dry: check only, change nothing).
function placeOrder(user, ev, body, { dry = false, cartId = '', coupon = null } = {}) {
  if (!ev || ev.status !== 'published') fail(404, 'This event is not available for purchase');
  if (new Date(ev.endsAt).getTime() < Date.now()) fail(400, 'This event has already ended');
  const items = Array.isArray(body.items) ? body.items : [];
  const lines = [];
  for (const it of items) {
    const qty = Number(it.qty);
    if (!qty) continue;
    if (!Number.isInteger(qty) || qty < 0 || qty > 100) fail(400, 'You can buy up to 100 of each ticket type');
    const tier = ev.tiers.find((t) => t.id === it.tierId && isPublicTier(t)) || fail(400, ev.tiers.some((t) => t.id === it.tierId && (t.cancelled || t.deleted)) ? 'This ticket type is no longer on sale' : 'Unknown ticket type');
    if (tier.quantity - tier.sold < qty) fail(409, `Only ${tier.quantity - tier.sold} "${tier.name}" tickets left`);
    if (tier.maxPerPerson) {
      const have = boughtBy(user, ev.id)[tier.id] || 0;
      if (have + qty > tier.maxPerPerson) fail(400, have ? `"${tier.name}" is limited to ${tier.maxPerPerson} per person and you already have ${have}` : `"${tier.name}" is limited to ${tier.maxPerPerson} per person`);
    } else if (qty > 10) fail(400, 'You can buy up to 10 of each ticket type');
    if (tierSaleState(tier) === 'soon') fail(400, `"${tier.name}" tickets are not on sale yet`);
    if (tierSaleState(tier) === 'closed') fail(400, `Sales for "${tier.name}" have ended`);
    // Donation tickets: the buyer picks the amount (per ticket), at least the organizer's minimum
    let unit = tierKind(tier) === 'free' ? 0 : tier.price;
    if (tierKind(tier) === 'donation') {
      unit = round2(Number(it.amount));
      if (!Number.isFinite(unit) || unit < tier.price) fail(400, `Enter a donation of at least ${money(tier.price)} for "${tier.name}"`);
      if (unit > 10000) fail(400, `Donations are limited to ${money(10000)} per ticket`);
    }
    lines.push({ tier, qty, unit });
  }
  if (!lines.length) fail(400, 'Select at least one ticket');
  // products added to the tickets (no service fee on products)
  const extras = orderExtras(ev, body, lines);

  // Attendee first + last name are both required (older clients that only send buyerName are split on the last space)
  const legacy = String(body.buyerName || '').trim().split(/\s+/);
  const buyerFirstName = str(body.buyerFirstName ?? (legacy.length > 1 ? legacy.slice(0, -1).join(' ') : legacy[0]), { name: 'Attendee first name', max: 40, required: true });
  const buyerLastName = str(body.buyerLastName ?? (legacy.length > 1 ? legacy[legacy.length - 1] : ''), { name: 'Attendee last name', max: 40, required: true });
  const buyerName = `${buyerFirstName} ${buyerLastName}`;
  const buyerEmail = str(body.buyerEmail, { name: 'Email', max: 160, required: true });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) fail(400, 'Enter a valid email address');
  const buyerPhone = normalizePhone(body.buyerPhone);
  if (!buyerPhone) fail(400, 'Enter a valid mobile number so we can text your tickets');

  const holders = ticketHolders(body.attendees, lines.reduce((a, l) => a + l.qty, 0));
  // assigned seating: each attendee's picked seat (or the best free seat if none was picked)
  const tierOfTicket = lines.flatMap((l) => Array(l.qty).fill(l.tier.id));
  const wantSeat = (Array.isArray(body.attendees) ? body.attendees : []).map((a) => (a && typeof a === 'object' ? String(a.seatId || '') : ''));
  const seats = assignSeats(ev, db.orders, tierOfTicket, wantSeat, { strict: true, fail });

  // a coupon comes off the ticket price; the service fee stays. subtotal = what the organizer earns.
  const gross = round2(lines.reduce((a, l) => a + l.unit * l.qty, 0));
  const discount = cpnDiscount(coupon, ev, lines);
  const extrasTotal = round2(extras.reduce((a, x) => a + x.price * x.qty, 0));
  const subtotal = round2(gross - discount + extrasTotal);
  const fees = round2(lines.reduce((a, l) => a + buyerFee(ev, l.unit) * l.qty, 0));
  const orgFees = round2(lines.reduce((a, l) => a + orgFee(ev, l.unit) * l.qty, 0)); // fee the organizer pays out of the ticket money
  const total = round2(subtotal + fees);

  // DEMO PAYMENT: validates card format only. Replace with Stripe/PayPal before going live.
  // Card data: only brand, last 4, name on card and a one-way fingerprint are kept (PCI-DSS: never store full numbers or CVC).
  let card = { cardLast4: '', cardBrand: '', cardHolder: '', cardFingerprint: '' };
  if (total > 0) {
    const p = body.payment || {};
    card = demoCardCheck(p);
  }

  if (dry) return null;
  const tickets = [];
  for (const l of lines) {
    l.tier.sold += l.qty;
    for (let i = 0; i < l.qty; i++) {
      tickets.push({ code: 'TJ-' + crypto.randomBytes(4).toString('hex').toUpperCase(), tierId: l.tier.id, tierName: l.tier.name, price: l.unit, checkedIn: false, ...holders[tickets.length], ...(seats[tickets.length] || {}) });
    }
  }
  const order = {
    id: newId('ord'), userId: user.id, eventId: ev.id,
    items: lines.map((l) => ({ tierId: l.tier.id, tierName: l.tier.name, price: l.unit, qty: l.qty, ...(tierKind(l.tier) === 'donation' ? { donation: true } : {}) })),
    ...(extras.length ? { extras } : {}),
    tickets, buyerName, buyerFirstName, buyerLastName, buyerEmail, buyerPhone, subtotal, fees, ...(orgFees ? { orgFees } : {}), total, ...(discount ? { discount, coupon: coupon.code } : {}), ...card, status: 'paid',
    key: crypto.randomBytes(12).toString('hex'), createdAt: new Date().toISOString(),
  };
  if (cartId) order.cartId = cartId;
  db.orders.push(order);
  if (!user.phone) user.phone = buyerPhone;
  saveDb();
  return order;
}

// v3.0.20: Admin → Events: turn the service fee on or off for one event
route('PUT', '/api/admin/events/:id/fee', ({ req, body, params }) => {
  requireAdmin(req);
  const ev = db.events.find((e) => e.id === params.id) || fail(404, 'Event not found');
  if (body.feeOff) ev.feeOff = true; else delete ev.feeOff;
  ev.updatedAt = new Date().toISOString();
  saveDb();
  return { id: ev.id, feeOff: !!ev.feeOff, feePayer: feePayerOf(ev) };
});

// Complimentary tickets: organizer (own events) or admin issues free tickets from any ticket type, public or private.
route('POST', '/api/events/:id/comp', ({ req, body, params }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id);
  if (ev.status === 'cancelled') fail(400, 'This event is cancelled');
  const tier = ev.tiers.find((t) => t.id === body.tierId && !t.deleted) || fail(400, 'Choose a ticket type');
  const qty = Number(body.qty);
  if (!Number.isInteger(qty) || qty < 1 || qty > 50) fail(400, 'Quantity must be 1–50');
  if (tier.quantity - tier.sold < qty) fail(409, `Only ${tier.quantity - tier.sold} "${tier.name}" tickets left — raise its quantity first`);
  const buyerName = str(body.name, { name: 'Guest name', max: 80, required: true });
  const buyerEmail = str(body.email, { name: 'Guest email', max: 160, required: true });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) fail(400, 'Enter a valid email address');
  const buyerPhone = body.phone ? (normalizePhone(body.phone) || fail(400, 'Enter a valid mobile number, or leave it blank')) : '';
  const compNote = str(body.note, { name: 'Message', max: 300 });
  const guest = db.users.find((u) => u.email.toLowerCase() === buyerEmail.toLowerCase());
  const compSeats = assignSeats(ev, db.orders, Array(qty).fill(tier.id), [], { strict: false, fail });
  tier.sold += qty;
  tier.comped = (tier.comped || 0) + qty;
  const tickets = Array.from({ length: qty }, (_, i) => ({ code: 'TJ-' + crypto.randomBytes(4).toString('hex').toUpperCase(), tierId: tier.id, tierName: tier.name, price: 0, checkedIn: false, ...(compSeats[i] || {}) }));
  const order = {
    id: newId('ord'), userId: guest ? guest.id : null, eventId: ev.id, comp: true, compNote, issuedBy: user.organization || user.name, issuedById: user.id,
    items: [{ tierId: tier.id, tierName: tier.name, price: 0, qty }],
    tickets, buyerName, buyerEmail, buyerPhone, subtotal: 0, fees: 0, total: 0,
    cardLast4: '', cardBrand: '', cardHolder: '', cardFingerprint: '', status: 'paid',
    key: crypto.randomBytes(12).toString('hex'), createdAt: new Date().toISOString(),
  };
  db.orders.push(order);
  saveDb();
  Notify.orderPlaced(order, ev);
  return { order: { ...orderView(order), link: `/#/t/${order.id}/${order.key}` }, stats: eventStats(ev) };
});

route('GET', '/api/orders', ({ req }) => {
  const user = requireUser(req);
  const orders = db.orders.filter((o) => o.userId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { orders: orders.map(orderView) };
});

route('GET', '/api/orders/:id', ({ req, params }) => {
  const user = requireUser(req);
  const o = db.orders.find((x) => x.id === params.id && x.userId === user.id) || fail(404, 'Order not found');
  return { order: orderView(o) };
});

route('GET', '/api/organizer/events', ({ req }) => {
  const me = requireUser(req);
  if (me.role === 'scanner') {
    // Door scanner: only the events its organizer allowed, without sales figures
    const list = scannerEvents(scannerRec(me)).filter((e) => e.status !== 'draft').sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
    return { events: list.map((e) => { const st = eventStats(e); return { ...publicEvent(e, me), tiers: [], stats: { sold: st.sold, checkedIn: st.checkedIn } }; }) };
  }
  const user = requireOrganizer(req);
  const list = db.events.filter((e) => e.organizerId === user.id).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  return { events: list.map((e) => ({ ...publicEvent(e, user), tiers: e.tiers, stats: eventStats(e) })) };
});

route('GET', '/api/organizer/events/:id', ({ req, params }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id);
  return { event: { ...publicEvent(ev, user), tiers: ev.tiers, stats: eventStats(ev) } };
});

// The most recent "check-in undone" note on a ticket (organizer view only)
const lastUndo = (t) => { const u = Array.isArray(t.checkinUndos) && t.checkinUndos.length ? t.checkinUndos[t.checkinUndos.length - 1] : null; return u ? { undoneAt: u.at, undoneBy: u.by || '', undoReason: u.reason || '' } : {}; };
route('GET', '/api/organizer/events/:id/attendees', ({ req, params }) => {
  const { user, ev, scanner } = scanEvent(req, params.id);
  const attendees = [];
  for (const o of db.orders.filter((x) => x.eventId === ev.id && x.status !== 'refunded')) {
    for (const t of o.tickets) {
      attendees.push({ code: t.code, tierName: t.tierName, price: t.price, ...(t.seatId ? { seat: t.seat || '', seatId: t.seatId } : {}), checkedIn: t.checkedIn, checkedInAt: t.checkedInAt || null, holderName: t.holderName || '', holderEmail: t.holderEmail || '', holderPhone: t.holderPhone || '', buyerName: o.buyerName, ...splitName(o), buyerEmail: o.buyerEmail, buyerPhone: o.buyerPhone || '', orderId: o.id, purchasedAt: o.createdAt, test: !!o.test, comp: !!o.comp, compNote: o.compNote || '', issuedBy: o.issuedBy || '', ...lastUndo(t) });
    }
  }
  const extras = db.orders.filter((x) => x.eventId === ev.id && x.status !== 'refunded' && (x.extras || []).length)
    .map((o) => ({ orderId: o.id, buyerName: o.buyerName, buyerEmail: o.buyerEmail, buyerPhone: o.buyerPhone || '', purchasedAt: o.createdAt, test: !!o.test, items: o.extras }));
  // Door scanners see who is expected at the door, not phone numbers, prices or orders
  if (scanner) return { event: { ...publicEvent(ev, user), stats: { sold: eventStats(ev).sold, checkedIn: eventStats(ev).checkedIn } }, attendees: attendees.map((a) => ({ code: a.code, tierName: a.tierName, checkedIn: a.checkedIn, checkedInAt: a.checkedInAt, holderName: a.holderName, holderEmail: a.holderEmail, buyerName: a.buyerName, buyerEmail: a.buyerEmail, comp: a.comp, test: a.test })), extras: [] };
  return { event: { ...publicEvent(ev, user), stats: eventStats(ev) }, attendees, extras };
});

route('POST', '/api/organizer/checkin', ({ req, body }) => {
  const code = str(body.code, { name: 'Ticket code', max: 20, required: true }).toUpperCase();
  const { user, ev } = scanEvent(req, String(body.eventId || ''));
  // v3.0.13: RSVP QR codes (TJR-…) check that guest in on the door guest list
  if (/^TJR-[0-9A-F]{8}$/.test(code)) {
    const g = (db.guests ||= []).find((x) => x.eventId === ev.id && x.code === code);
    if (!g) { const r = rsvpList().find((x) => x.eventId === ev.id && x.code === code); fail(r ? 409 : 404, r ? `${r.firstName} ${r.lastName} replied ${r.response === 'yes' ? 'Yes but is on the waitlist' : r.response === 'maybe' ? 'Maybe' : 'No'}, so they are not on the guest list` : `No RSVP ${code} for this event`); }
    if (g.checkedIn) fail(409, `${g.name} (RSVP ${code}) was already checked in`);
    g.checkedIn = true; g.checkedInAt = new Date().toISOString();
    if (user.role === 'scanner') g.checkedInBy = user.name;
    saveDb();
    return { ok: true, guestId: g.id, ticket: { code, tierName: 'RSVP guest' + (g.plus ? ` · +${g.plus} guest${g.plus > 1 ? 's' : ''}` : ''), buyerName: g.name, seat: '' } };
  }
  for (const o of db.orders.filter((x) => x.eventId === ev.id)) {
    const t = o.tickets.find((x) => x.code === code);
    if (!t) continue;
    if (o.status === 'refunded') fail(409, `Ticket ${code} was refunded and is no longer valid`);
    if (t.checkedIn) fail(409, `Ticket ${code} was already checked in`);
    t.checkedIn = true;
    t.checkedInAt = new Date().toISOString();
    if (user.role === 'scanner') t.checkedInBy = user.name;
    saveDb();
    return { ok: true, ticket: { code, tierName: t.tierName, buyerName: t.holderName || o.buyerName, seat: t.seatId ? t.seat || '' : '' } };
  }
  fail(404, `No ticket ${code} for this event`);
});

// Undo a check-in (organizer or admin only, never Door Scanner staff). A reason is required and kept on the ticket.
route('POST', '/api/organizer/checkin/undo', ({ req, body }) => {
  const code = str(body.code, { name: 'Ticket code', max: 20, required: true }).toUpperCase();
  const reason = str(body.reason, { name: 'Reason', max: 200, required: true });
  if (reason.length < 3) fail(400, 'Please give a reason (at least 3 characters)');
  const { user, ev, scanner } = scanEvent(req, String(body.eventId || ''));
  if (scanner || user.role === 'scanner') fail(403, 'Only the event organizer can undo a check-in');
  for (const o of db.orders.filter((x) => x.eventId === ev.id)) {
    const t = o.tickets.find((x) => x.code === code);
    if (!t) continue;
    if (!t.checkedIn) fail(409, `Ticket ${code} is not checked in`);
    t.checkinUndos = [...(Array.isArray(t.checkinUndos) ? t.checkinUndos : []), { at: new Date().toISOString(), by: user.name, reason, was: t.checkedInAt || null }].slice(-10);
    t.checkedIn = false;
    t.checkedInAt = null;
    delete t.checkedInBy;
    saveDb();
    return { ok: true, ticket: { code, tierName: t.tierName, buyerName: t.holderName || o.buyerName, undo: t.checkinUndos[t.checkinUndos.length - 1] } };
  }
  fail(404, `No ticket ${code} for this event`);
});

// ---------- Door Scanner staff (organizer invites people who may only use the ticket scanner) ----------
// db.scanners: { id, orgId, email, name, access: 'one'|'some'|'all', eventIds, active, userId, tokenHash, expires, invitedAt, joinedAt, lastScanAt }
// The Door Scanner account (role 'scanner') logs in with a username or email; it can only open the scanner for the events allowed here.
const SCANNER_INVITE_DAYS = 7;
const scannerRec = (u) => (u && u.role === 'scanner' ? (db.scanners ||= []).find((s) => s.id === u.scannerId) || null : null);
function scannerOrg(rec) { const o = rec && db.users.find((x) => x.id === rec.orgId); return o && !o.suspended && (o.role === 'organizer' || o.role === 'admin') ? o : null; }
/** Events this door scanner may scan (never more than its organizer's own events). */
function scannerEvents(rec) {
  if (!rec) return [];
  const mine = db.events.filter((e) => e.organizerId === rec.orgId);
  return rec.access === 'all' ? mine : mine.filter((e) => (rec.eventIds || []).includes(e.id));
}
const scannerUsable = (u) => { const rec = scannerRec(u); return !!(rec && rec.active && scannerOrg(rec)); };
/** Event + user for the scanner screens: the organizer (or admin) for their own events, or a door scanner for its allowed events. */
function scanEvent(req, id) {
  const user = requireUser(req);
  if (user.role === 'scanner') {
    const rec = scannerRec(user);
    const ev = scannerEvents(rec).find((e) => e.id === String(id || ''));
    if (!ev) fail(404, 'Event not found');
    rec.lastScanAt = new Date().toISOString();
    return { user, ev, scanner: true };
  }
  if (user.role !== 'organizer' && user.role !== 'admin') fail(403, 'Only organizer accounts can do this');
  return { user, ev: ownedEvent(user, String(id || '')), scanner: false };
}
// Door scanner accounts may call only these (everything else answers 403).
const SCANNER_API = [/^GET \/api\/(meta|auth\/me)$/, /^POST \/api\/auth\/(logout|login)$/, /^GET \/api\/organizer\/events$/, /^GET \/api\/organizer\/events\/[^/]+\/(attendees|guests)$/,
  /^POST \/api\/organizer\/checkin$/, /^POST \/api\/organizer\/badges\/scan$/, /^POST \/api\/organizer\/events\/[^/]+\/guests\/[^/]+\/checkin$/, /^(GET|POST) \/api\/scanner-invite$/, /^GET \/api\/(events|settings|cities|venues|hero)(\/|$)/];
function scannerGuard(req, pathname) {
  const u = currentUser(req);
  if (!u || u.role !== 'scanner') return;
  const k = `${req.method} ${pathname}`;
  if (!SCANNER_API.some((re) => re.test(k))) fail(403, 'Door scanner accounts can only use the ticket scanner.');
}
const usernameOk = (n) => /^[a-z0-9][a-z0-9._-]{2,29}$/.test(n);
const usernameTaken = (n, exceptId) => db.users.some((u) => u.id !== exceptId && (String(u.username || '').toLowerCase() === n || u.email === n));
function scannerOut(s) {
  const u = s.userId && db.users.find((x) => x.id === s.userId);
  const evs = scannerEvents(s);
  return {
    id: s.id, email: s.email, name: (u && u.name) || s.name || '', username: (u && u.username) || '', access: s.access, eventIds: (s.eventIds || []).filter((id) => evs.some((e) => e.id === id)),
    events: evs.map((e) => ({ id: e.id, title: e.title })), active: !!s.active, status: s.userId ? 'joined' : s.expires < Date.now() ? 'expired' : 'invited',
    invitedAt: s.invitedAt, joinedAt: s.joinedAt || null, expires: s.userId ? null : new Date(s.expires).toISOString(), lastScanAt: s.lastScanAt || null, lastLoginAt: (u && u.lastLoginAt) || null,
  };
}
function scannerAccessInput(user, body) {
  const access = ['one', 'some', 'all'].includes(body.access) ? body.access : fail(400, 'Choose which events this person can scan');
  const mine = new Set(db.events.filter((e) => e.organizerId === user.id).map((e) => e.id));
  const ids = access === 'all' ? [] : [...new Set((Array.isArray(body.eventIds) ? body.eventIds : []).map(String))].filter((id) => mine.has(id));
  if (access === 'one' && ids.length !== 1) fail(400, 'Choose the event this person can scan');
  if (access === 'some' && !ids.length) fail(400, 'Tick at least one event this person can scan');
  return { access, eventIds: ids };
}
function sendScannerInvite(s, org) {
  const token = crypto.randomBytes(32).toString('hex');
  s.tokenHash = sha256(token);
  s.expires = Date.now() + SCANNER_INVITE_DAYS * 86400000;
  const orgName = org.organization || org.name;
  const evs = scannerEvents(s);
  const which = s.access === 'all' ? 'all of their events' : evs.length === 1 ? `<strong>${h(evs[0].title)}</strong>` : `${evs.length} events: ${evs.map((e) => `<strong>${h(e.title)}</strong>`).join(', ')}`;
  mail(s.email, `${orgName} invited you to scan tickets on TicketJunkies`, {
    tag: 'scanner.invite', heading: 'You are invited to scan tickets',
    preheader: `${orgName} wants you to check guests in at the door.`,
    body: `<p>Hi${s.name ? ' ' + h(s.name.split(' ')[0]) : ''},</p><p><strong>${h(orgName)}</strong> invited you to be a <strong>Door Scanner</strong> on TicketJunkies, so you can scan tickets and check guests in for ${which}.</p><p>Tap the button to create your username and password. The link works for <strong>${SCANNER_INVITE_DAYS} days</strong> and can be used once.</p><p class="muted">This account can only open the ticket scanner. If you weren't expecting this, you can ignore this email.</p>`,
    cta: { label: 'Create my scanner account', url: `${site()}/#/scanner-invite?token=${token}` },
  });
}
function ownedScanner(user, id) {
  const s = (db.scanners ||= []).find((x) => x.id === id && (x.orgId === user.id || user.role === 'admin'));
  if (!s) fail(404, 'That door scanner was not found');
  return s;
}
function removeScannerAccount(s) {
  if (s.userId) { killSessions(s.userId); db.users = db.users.filter((u) => u.id !== s.userId); }
  db.scanners = db.scanners.filter((x) => x !== s);
}
route('GET', '/api/organizer/scanners', ({ req }) => {
  const user = requireOrganizer(req);
  const evs = db.events.filter((e) => e.organizerId === user.id && e.status !== 'cancelled').sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return { scanners: (db.scanners ||= []).filter((s) => s.orgId === user.id).map(scannerOut), events: evs.map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt, ended: new Date(e.endsAt).getTime() < Date.now() })) };
});
route('POST', '/api/organizer/scanners', ({ req, body }) => {
  const user = requireOrganizer(req);
  const email = str(body.email, { name: 'Email', max: 160, required: true }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address');
  const name = str(body.name, { name: 'Name', max: 80 });
  const acc = scannerAccessInput(user, body);
  const list = (db.scanners ||= []);
  if (list.some((s) => s.email === email && s.orgId === user.id)) fail(409, 'This person is already on your door scanner list. Use Resend invite instead.');
  if (db.users.some((u) => u.email === email) || list.some((s) => s.email === email)) fail(409, 'That email already has a TicketJunkies account. Please use a different email for door staff.');
  if (list.filter((s) => s.orgId === user.id).length >= 100) fail(400, 'You can have up to 100 door scanners');
  const s = { id: newId('scn'), orgId: user.id, email, name, ...acc, active: true, userId: null, tokenHash: '', expires: 0, invitedAt: new Date().toISOString(), joinedAt: null, lastScanAt: null };
  list.push(s);
  sendScannerInvite(s, user);
  saveDb();
  return { scanner: scannerOut(s) };
});
route('PUT', '/api/organizer/scanners/:id', ({ req, params, body }) => {
  const user = requireOrganizer(req);
  const s = ownedScanner(user, params.id);
  if ('access' in body) Object.assign(s, scannerAccessInput(db.users.find((u) => u.id === s.orgId) || user, body));
  if ('active' in body) {
    s.active = !!body.active;
    if (!s.active && s.userId) killSessions(s.userId); // logged out straight away
  }
  if ('name' in body && !s.userId) s.name = str(body.name, { name: 'Name', max: 80 });
  saveDb();
  return { scanner: scannerOut(s) };
});
route('POST', '/api/organizer/scanners/:id/resend', ({ req, params }) => {
  const user = requireOrganizer(req);
  const s = ownedScanner(user, params.id);
  if (s.userId) fail(400, 'This person already created their account');
  sendScannerInvite(s, db.users.find((u) => u.id === s.orgId) || user);
  saveDb();
  return { scanner: scannerOut(s) };
});
route('DELETE', '/api/organizer/scanners/:id', ({ req, params }) => {
  const user = requireOrganizer(req);
  removeScannerAccount(ownedScanner(user, params.id));
  saveDb();
  return { ok: true };
});
// The invite link: shows who invited you, then creates the Door Scanner account.
function inviteByToken(token) {
  const s = /^[a-f0-9]{64}$/.test(String(token || '')) && (db.scanners ||= []).find((x) => !x.userId && x.tokenHash === sha256(token));
  if (!s || s.expires < Date.now()) fail(400, 'This invite link has expired or was already used. Ask the organizer to send a new one.');
  const org = scannerOrg(s);
  if (!org) fail(400, 'This invite is no longer valid.');
  return { s, org };
}
route('GET', '/api/scanner-invite', ({ query }) => {
  const { s, org } = inviteByToken(query.get('token'));
  const evs = scannerEvents(s);
  return { invite: { email: s.email, name: s.name || '', organizer: org.organization || org.name, access: s.access, events: evs.map((e) => ({ title: e.title, startsAt: e.startsAt })), minPassword: SEC().minPassword } };
});
route('POST', '/api/scanner-invite', ({ body, res }) => {
  const { s } = inviteByToken(body.token);
  const name = str(body.name, { name: 'Your name', max: 80, required: true });
  const username = str(body.username, { name: 'Username', max: 30, required: true }).toLowerCase();
  if (!usernameOk(username)) fail(400, 'Username: 3–30 letters or numbers (you can also use . _ -), starting with a letter or number');
  if (usernameTaken(username)) fail(409, 'That username is taken. Please choose another one.');
  const password = String(body.password || '');
  checkPassword(password);
  if (!/[a-z]/i.test(password) || !/[0-9]/.test(password)) fail(400, 'Password must include at least one letter and one number');
  if (password.toLowerCase().includes(username)) fail(400, "Password can't contain your username");
  if (db.users.some((u) => u.email === s.email)) fail(409, 'That email already has a TicketJunkies account.');
  const now = new Date().toISOString();
  const user = { id: newId('usr'), name, email: s.email, username, passwordHash: hashPassword(password), role: 'scanner', scannerId: s.id, organization: '', createdAt: now, lastLoginAt: now };
  db.users.push(user);
  Object.assign(s, { userId: user.id, tokenHash: '', joinedAt: now, name });
  startSession(res, user);
  saveDb();
  return { user: publicUser(user) };
});

// ---------- guest list (names the organizer types in, checked in by tapping at the door) ----------
function guestOut(g) {
  return { id: g.id, name: g.name, email: g.email || '', note: g.note || '', plus: g.plus || 0, addedAt: g.addedAt, addedBy: g.addedBy || '', checkedIn: !!g.checkedIn, checkedInAt: g.checkedInAt || null };
}
function guestInput(body) {
  const name = str(body.name, { name: 'Name', max: 80, required: true });
  const email = str(body.email, { name: 'Email', max: 160 }).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address (or leave it empty)');
  const note = str(body.note, { name: 'Note', max: 120 });
  const plus = Math.round(Number(body.plus) || 0);
  if (plus < 0 || plus > 20) fail(400, 'Extra guests must be between 0 and 20');
  return { name, email, note, plus };
}
route('GET', '/api/organizer/events/:id/guests', ({ req, params }) => {
  const { ev } = scanEvent(req, params.id);
  return { guests: (db.guests ||= []).filter((g) => g.eventId === ev.id).map(guestOut) };
});
route('POST', '/api/organizer/events/:id/guests', ({ req, params, body }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id);
  const list = (db.guests ||= []);
  if (list.filter((g) => g.eventId === ev.id).length >= 2000) fail(400, 'The guest list is full (2,000 names)');
  const g = { id: newId('gst'), eventId: ev.id, ...guestInput(body), addedAt: new Date().toISOString(), addedBy: user.name, checkedIn: false, checkedInAt: null };
  list.push(g);
  saveDb();
  return { guest: guestOut(g) };
});
const ownedGuest = (user, params) => {
  const ev = ownedEvent(user, params.id);
  const g = (db.guests ||= []).find((x) => x.id === params.gid && x.eventId === ev.id);
  if (!g) fail(404, 'That name is not on the guest list');
  return g;
};
route('DELETE', '/api/organizer/events/:id/guests/:gid', ({ req, params }) => {
  const user = requireOrganizer(req);
  const g = ownedGuest(user, params);
  db.guests = db.guests.filter((x) => x !== g);
  saveDb();
  return { ok: true };
});
route('POST', '/api/organizer/events/:id/guests/:gid/checkin', ({ req, params, body }) => {
  const { ev } = scanEvent(req, params.id);
  const g = (db.guests ||= []).find((x) => x.id === params.gid && x.eventId === ev.id);
  if (!g) fail(404, 'That name is not on the guest list');
  if (body.undo) { g.checkedIn = false; g.checkedInAt = null; }
  else {
    if (g.checkedIn) fail(409, `${g.name} was already checked in`);
    g.checkedIn = true; g.checkedInAt = new Date().toISOString();
  }
  saveDb();
  return { guest: guestOut(g) };
});

// ---------- RSVP (guests reply Yes / Maybe / No; Yes replies go on the door guest list) ----------
// Free: up to RSVP_FREE replies per event. Unlimited RSVP: RSVP_PRICE for RSVP_DAYS days (user.rsvpUntil).
// Private events (status 'private') are invite only: the reply form needs the event's invite key.
const rsvpList = () => (db.rsvps ||= []);
const rsvpReplies = (eventId) => rsvpList().filter((r) => r.eventId === eventId);
const rsvpOwner = (ev) => db.users.find((u) => u.id === ev.organizerId);
// v3.0.10: Admin → RSVP settings (site-wide)
function rsvpG() { try { return cleanRsvpGlobal({}, db.settings.rsvp); } catch { return { ...RSVP_GLOBAL_DEFAULT }; } }
function rsvpPlan(u) {
  const g = rsvpG();
  const until = u && u.rsvpUntil && new Date(u.rsvpUntil).getTime() > Date.now() ? u.rsvpUntil : null;
  const admin = !!(u && u.role === 'admin');
  return { free: g.freeReplies, price: g.price, days: g.days, unlimited: admin || !!until || !g.planOn, until, admin, planOn: g.planOn };
}
const rsvpFull = (ev) => !rsvpPlan(rsvpOwner(ev)).unlimited && rsvpReplies(ev.id).length >= rsvpG().freeReplies;
const rsvpKeyOk = (ev, k) => { const key = (ev.rsvp && ev.rsvp.key) || ''; k = String(k || ''); return !!key && k.length === key.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(key)); };
const rsvpCfg = (ev) => rsvpSettingsOut(ev.rsvp, rsvpG(), ev);
const rsvpIsClosed = (ev) => rsvpClosed(ev, Date.now(), rsvpG()) || (rsvpFull(ev) ? 'full' : '');
/** People coming (Yes, not on the waitlist, plus their extra guests); leave out one reply when it is being changed. */
const rsvpPeople = (eventId, skipId) => rsvpReplies(eventId).reduce((n, r) => n + (r.id !== skipId && r.response === 'yes' && !r.waitlist ? 1 + (r.guests || 0) : 0), 0);
function rsvpCounts(list) {
  const c = { total: list.length, yes: 0, maybe: 0, no: 0, waitlist: 0, people: 0, maybePeople: 0, waitlistPeople: 0 };
  for (const r of list) {
    if (r.response === 'yes' && r.waitlist) { c.waitlist++; c.waitlistPeople += 1 + (r.guests || 0); continue; }
    c[r.response]++;
    if (r.response === 'yes') c.people += 1 + (r.guests || 0);
    if (r.response === 'maybe') c.maybePeople += 1 + (r.guests || 0);
  }
  return c;
}
/** RSVP info on the event (publicEvent). The invite key only for the organizer. */
function rsvpPublic(ev, own) {
  if (!ev.rsvp || !ev.rsvp.on) return null;
  const n = rsvpReplies(ev.id).length;
  return { on: true, ...rsvpCfg(ev), closed: rsvpIsClosed(ev), ...(own ? { key: ev.rsvp.key, replies: n, notifyChanges: ev.rsvp.notifyChanges !== false, ownQuestion: ev.rsvp.question || null, ownDeadline: ev.rsvp.deadline || null, maxGuestsSet: ev.rsvp.maxGuests || 0, ownLook: ev.rsvp.flyerLook || '' } : {}) };
}
function rsvpOut(r) {
  return { id: r.id, response: r.response, waitlist: !!r.waitlist, firstName: r.firstName, lastName: r.lastName, email: r.email, phone: r.phone || '', guests: r.guests || 0, guestNames: r.guestNames || [],
    dietary: r.dietary || '', accessibility: r.accessibility || '', note: r.note || '', answer: r.answer || '', createdAt: r.createdAt, updatedAt: r.updatedAt || r.createdAt,
    checkedIn: !!(r.guestId && (db.guests || []).some((g) => g.id === r.guestId && g.checkedIn)), code: rsvpIn(r) ? r.code || '' : '' };
}
function rsvpEventOut(ev) {
  const o = rsvpOwner(ev);
  return { id: ev.id, title: ev.title, description: ev.description, category: ev.category, startsAt: ev.startsAt, endsAt: ev.endsAt, venue: ev.venue, address: ev.address, city: ev.city,
    format: ev.format === 'virtual' ? 'virtual' : 'in_person', imageUrl: ev.imageUrl || '', status: ev.status, url: eventPath(ev),
    organizer: ev.organizerName || (o ? o.organization || o.name : '') };
}
// Who may open the reply form: published events; private ones only with the invite link; drafts only the organizer.
function rsvpEvent(req, id, k) {
  const ev = findEvent(String(id || ''));
  const viewer = currentUser(req);
  const own = !!ev && !!viewer && (viewer.id === ev.organizerId || viewer.role === 'admin');
  if (!ev || !ev.rsvp || !ev.rsvp.on) fail(404, 'RSVP not found');
  if (ev.status === 'draft' && !own) fail(404, 'RSVP not found');
  if (ev.status === 'private' && !own && !rsvpKeyOk(ev, k)) fail(404, 'This RSVP is by invitation only. Please use the link the host sent you.');
  return { ev, own };
}
// Yes → on the door guest list (with extra guests); Maybe / No / waitlist → taken off it (unless already checked in).
function rsvpGuestSync(ev, r) {
  const gl = (db.guests ||= []);
  const g = r.guestId ? gl.find((x) => x.id === r.guestId && x.eventId === ev.id) : null;
  if (r.response === 'yes' && !r.waitlist) {
    rsvpCode(r);
    const note = ['RSVP', r.dietary && 'Diet: ' + r.dietary, r.accessibility && 'Access: ' + r.accessibility].filter(Boolean).join(' · ').slice(0, 120);
    const fields = { name: `${r.firstName} ${r.lastName}`.trim().slice(0, 80), email: r.email, note, plus: Math.min(20, r.guests || 0), code: r.code };
    if (g) Object.assign(g, fields);
    else { const ng = { id: newId('gst'), eventId: ev.id, ...fields, addedAt: new Date().toISOString(), addedBy: 'RSVP', checkedIn: false, checkedInAt: null, rsvpId: r.id }; gl.push(ng); r.guestId = ng.id; }
  } else if (g && !g.checkedIn) { db.guests = gl.filter((x) => x !== g); r.guestId = null; }
}
// v3.0.13: every Yes reply gets its own door code (TJR-XXXXXXXX), shown as a QR code in the confirmation email, text and page
function rsvpCode(r) {
  if (r.code) return r.code;
  let c; do c = 'TJR-' + crypto.randomBytes(4).toString('hex').toUpperCase(); while (rsvpList().some((x) => x.code === c));
  return (r.code = c);
}
const rsvpIn = (r) => r.response === 'yes' && !r.waitlist;
function rsvpQrHtml(ev, r) {
  const code = rsvpCode(r);
  return `<div style="margin:18px 0;padding:18px;border:2px dashed #84d65f;border-radius:14px;text-align:center;background:#f7fbf4">
    <div style="font:700 13px Arial,sans-serif;letter-spacing:.08em;color:#376eb8;text-transform:uppercase">Your RSVP pass</div>
    <img src="${site()}/qr/${code}.png" width="200" height="200" alt="RSVP QR code ${h(code)}" style="display:block;margin:10px auto;width:200px;height:200px;border:0" />
    <div style="font:700 18px Menlo,Consolas,monospace;letter-spacing:.1em;color:#111827">${h(code)}</div>
    <div style="font:13px Arial,sans-serif;color:#4b5563;margin-top:6px">Admits ${h(`${r.firstName} ${r.lastName}`.trim())}${r.guests ? ` + ${r.guests} guest${r.guests === 1 ? '' : 's'}` : ''} · scan once at the door</div></div>`;
}
const rsvpQrFile = (r) => [{ filename: `${rsvpCode(r)}.png`, content: qrPng(rsvpCode(r), 10) }];
/** Text message confirming a Yes reply, with the QR code link. */
function rsvpConfirmSms(ev, r) {
  if (!r.phone || !rsvpIn(r)) return;
  const code = rsvpCode(r);
  notifier.sms({ to: r.phone, tag: 'rsvp.confirm', body: rsvpSmsText(`TicketJunkies: You're on the list for "${ev.title}" - ${when(ev.startsAt)} at ${[ev.venue, ev.address, ev.city].filter(Boolean).join(', ')}.${r.guests ? ` You + ${r.guests} guest${r.guests === 1 ? '' : 's'}.` : ''} RSVP code ${code}. Show this QR at the door: ${site()}/qr/${code}.png`) });
}
const rsvpLink = (ev) => `${site()}/#/rsvp/${ev.id}${ev.status === 'private' && ev.rsvp && ev.rsvp.key ? '/' + ev.rsvp.key : ''}`;
const RSVP_WORD = { yes: "Yes, I'll be there", maybe: 'Maybe', no: "No, I can't make it" };
function rsvpMail(ev, r, updated, byHost = false) {
  const wl = r.response === 'yes' && r.waitlist;
  const heading = wl ? "You're on the waitlist" : r.response === 'yes' ? "You're on the list! 🎉" : r.response === 'maybe' ? 'Thanks — we noted you as a maybe' : 'Thanks for letting us know';
  const rows = [...evRows(ev), ['Your reply', `<strong>${h(wl ? 'Yes · on the waitlist' : RSVP_WORD[r.response])}</strong>`], ['Name', h(`${r.firstName} ${r.lastName}`)],
    r.guests ? ['Guests', h(r.guestNames.join(', '))] : null, r.dietary ? ['Dietary needs', h(r.dietary)] : null, r.accessibility ? ['Accessibility', h(r.accessibility)] : null, r.note ? ['Note to host', h(r.note)] : null,
    r.answer && ev.rsvp && ev.rsvp.question ? [ev.rsvp.question.label, h(r.answer)] : null].filter(Boolean);
  const lead = wl ? "This event is full right now, so you're on the waitlist. We'll email you if a place opens up and the host moves you in."
    : r.response === 'yes' ? `You're on the guest list${r.guests ? ` with ${r.guests} guest${r.guests === 1 ? '' : 's'}` : ''}. Show the QR code below at the door (on your phone or printed), or just give your name.`
    : rsvpG().allowChange ? 'Your reply was saved. You can change it any time before the RSVP closes.' : 'Your reply was saved.';
  mail(r.email, `RSVP ${updated ? 'updated' : 'received'}: ${ev.title}`, {
    tag: 'rsvp.reply', heading,
    preheader: wl ? `You're on the waitlist for ${ev.title}.` : r.response === 'yes' ? `You're on the guest list for ${ev.title}. Your RSVP QR code is inside.` : `Your reply for ${ev.title} was saved.`,
    body: `<p>Hi ${h(r.firstName)},</p>${byHost ? '<p>The host updated your RSVP.</p>' : ''}<p>${lead}</p>${rsvpIn(r) ? rsvpQrHtml(ev, r) : ''}${detailTable(rows)}${rsvpIn(r) ? '<p style="font-size:13px;color:#6b7280">Your QR code is also attached as an image.</p>' : ''}`,
    attachments: rsvpIn(r) ? rsvpQrFile(r) : undefined,
    cta: rsvpG().allowChange ? { label: 'Change my RSVP', url: rsvpLink(ev) } : { label: 'View my RSVP', url: rsvpLink(ev) },
  });
}
function rsvpLimitMail(ev, u) {
  if (!u || !u.email) return;
  const g = rsvpG();
  mail(u.email, `RSVP limit reached: ${ev.title}`, {
    tag: 'organizer.rsvpLimit', heading: `${g.freeReplies} free RSVPs used`,
    preheader: `"${ev.title}" has ${g.freeReplies} RSVP replies, the most on the free plan.`,
    body: `<p>"${h(ev.title)}" now has ${g.freeReplies} RSVP replies, the most the free plan allows per event. New guests can't RSVP until you get <strong>Unlimited RSVP</strong> (${money(g.price)} for ${g.days} days, every event).</p>`,
    cta: { label: 'Get Unlimited RSVP', url: `${site()}/#/rsvps/${ev.id}` },
  });
}
// v3.0.10: who an update goes to
function rsvpGroup(list, group) {
  return list.filter((r) => group === 'all' || (group === 'waitlist' ? r.response === 'yes' && r.waitlist : r.response === group && !(group === 'yes' && r.waitlist)));
}
const rsvpMsgs = () => (db.rsvpMsgs ||= []);
const rsvpSentToday = (eventId) => rsvpMsgs().filter((m) => m.eventId === eventId && Date.now() - new Date(m.at).getTime() < 86400000).length;
const rsvpSmsText = (t) => String(t).replace(/\s+/g, ' ').trim();
function rsvpWhatChanged(was, ev) {
  const out = [];
  if (was.startsAt !== ev.startsAt || was.endsAt !== ev.endsAt) out.push('date');
  if (['venue', 'address', 'city'].some((k) => String(was[k] || '') !== String(ev[k] || ''))) out.push('place');
  return out;
}
/** Date / time / place changed → every guest still coming (Yes, Maybe, waitlist) gets an email, plus a text when they gave a phone number. */
function rsvpChangedMail(ev, was, what) {
  const place = (x) => [x.venue, x.address, x.city].filter(Boolean).join(', ');
  const rows = [['Event', `<strong>${h(ev.title)}</strong>`], ['When', `<strong>${h(when(ev.startsAt))}</strong>${was.startsAt !== ev.startsAt ? ` <span style="color:#868e96">(was ${h(when(was.startsAt))})</span>` : ''}`],
    ['Where', `<strong>${h(place(ev))}</strong>${what.includes('place') ? ` <span style="color:#868e96">(was ${h(place(was))})</span>` : ''}`]];
  const subj = `Event update: ${ev.title}`;
  const lead = what.length === 2 ? 'the date, time and place' : what[0] === 'date' ? 'the date or time' : 'the place';
  let n = 0;
  for (const r of rsvpReplies(ev.id).filter((x) => x.response !== 'no' && x.email)) {
    mail(r.email, subj, { tag: 'rsvp.eventChanged', heading: 'Your RSVP event has changed', preheader: `The host changed ${lead} of ${ev.title}.`,
      body: `<p>Hi ${h(r.firstName || 'there')}, the host changed ${lead} of an event you RSVP'd to. Your RSVP still counts.</p>${detailTable(rows)}`, cta: { label: 'View my RSVP', url: rsvpLink(ev) } });
    if (r.phone) notifier.sms({ to: r.phone, tag: 'rsvp.eventChanged', body: rsvpSmsText(`TicketJunkies: "${ev.title}" has changed. Now ${when(ev.startsAt)} at ${place(ev)}.`) });
    n++;
  }
  return n;
}
// Automatic reminder before the event (Admin → RSVP → Reminder), once per event, to Yes and Maybe guests
function rsvpReminderTick() {
  const g = rsvpG();
  if (!g.on || !g.reminder) return;
  const now = Date.now();
  let changed = false;
  for (const ev of db.events) {
    if (!ev.rsvp || !ev.rsvp.on || ev.rsvp.remindedAt || !['published', 'private'].includes(ev.status)) continue;
    const start = new Date(ev.startsAt).getTime();
    if (!(start > now && start - now <= g.reminderHours * 3600000)) continue;
    ev.rsvp.remindedAt = new Date().toISOString(); changed = true;
    for (const r of rsvpReplies(ev.id).filter((x) => (x.response === 'yes' && !x.waitlist) || x.response === 'maybe')) {
      mail(r.email, `Reminder: ${ev.title}`, { tag: 'rsvp.reminder', heading: r.response === 'yes' ? 'See you soon! 🎉' : 'Are you coming?', preheader: `${ev.title} is on ${when(ev.startsAt)}.`,
        body: `<p>Hi ${h(r.firstName || 'there')}, this is a reminder about an event you RSVP'd ${r.response === 'yes' ? 'Yes' : 'Maybe'} to.${r.response === 'yes' ? " You're on the guest list: just give your name at the door." : g.allowChange ? ' Please let the host know if you can make it.' : ''}</p>${detailTable(evRows(ev))}`,
        cta: { label: 'View my RSVP', url: rsvpLink(ev) } });
      if (g.reminderSms && r.phone) notifier.sms({ to: r.phone, tag: 'rsvp.reminder', body: rsvpSmsText(`TicketJunkies reminder: "${ev.title}" is on ${when(ev.startsAt)} at ${[ev.venue, ev.city].filter(Boolean).join(', ')}.`) });
    }
  }
  if (changed) saveDb();
}
setInterval(() => { try { rsvpReminderTick(); } catch (e) { console.error('[rsvp reminders]', e); } }, 60000).unref();
/** One RSVP event in the organizer's RSVP list (#/rsvp-manager) and Admin → RSVP */
function rsvpListItem(ev) {
  const list = rsvpReplies(ev.id);
  const o = rsvpOwner(ev);
  return { id: ev.id, title: ev.title, startsAt: ev.startsAt, endsAt: ev.endsAt, status: ev.status, venue: ev.venue, city: ev.city, organizer: ev.organizerName || (o ? o.organization || o.name : ''), organizerId: ev.organizerId,
    on: !!(ev.rsvp && ev.rsvp.on), deadline: ev.rsvp ? rsvpSettingsOut(ev.rsvp, rsvpG(), ev).deadline : null, capacity: (ev.rsvp && ev.rsvp.capacity) || 0, closed: ev.rsvp ? rsvpIsClosed(ev) : 'off', counts: rsvpCounts(list),
    lastReplyAt: list.reduce((m, r) => (String(r.updatedAt || r.createdAt) > m ? String(r.updatedAt || r.createdAt) : m), '') };
}

// ---------- 📺 Pay-per-view (see ppv.mjs) ----------
const ppvCfg = () => cleanPpvSettings(db.settings.ppv);
const ppvApiBase = () => (typeof db.settings.ppvApiBase === 'string' && /^https?:\/\//.test(db.settings.ppvApiBase) ? db.settings.ppvApiBase : CF_API); // test hook only, not in the Admin
const ppvStore = (eid) => { db.ppvData ||= {}; return (db.ppvData[eid] ||= { locks: {}, free: [] }); };
const ppvWatchLink = (ev) => `${site()}/#/watch/${ev.id}`;
const ppvIsTest = (ev, cfg) => cfg.mode === 'test' || !ev.ppv || !ev.ppv.input || !!ev.ppv.input.test;
function ppvPublic(ev, own) {
  const p = ev.ppv; if (!p || !p.on) return null;
  return { on: true, replayHours: p.replayHours, maxPerOrder: p.maxPerOrder, review: p.review, approved: !!p.approved, stopped: !!p.stopped, ...(own ? { reviewNote: p.reviewNote || '', wantStatus: p.wantStatus || '' } : {}) };
}
/** Every code of a PPV event: the tickets people bought (or were given) plus free codes made by the organizer / admin. */
function ppvCodes(ev) {
  const st = ppvStore(ev.id), out = [];
  for (const o of db.orders.filter((x) => x.eventId === ev.id)) for (const t of o.tickets || []) {
    out.push({ code: t.code, kind: o.comp ? 'comp' : 'ticket', orderId: o.id, buyerName: t.holderName || o.buyerName || '', buyerEmail: o.buyerEmail || '', void: BAD_ORDER.includes(o.status), test: !!o.test, createdAt: o.createdAt });
  }
  for (const f of st.free) out.push({ code: f.code, kind: 'free', orderId: '', buyerName: f.note || 'Free code', buyerEmail: '', void: false, createdAt: f.at, by: f.by || '' });
  return out.map((c) => { const l = st.locks[c.code]; return { ...c, inUse: !!(l && l.device), linkedAt: l ? l.at || null : null, lastSeen: l ? l.lastSeen || null : null, device: l && l.ua ? l.ua : '', blocked: !!(l && l.blocked), resets: l ? l.resets || 0 : 0 }; });
}
async function ppvEnsureInput(ev, renew) {
  const cfg = ppvCfg();
  if (ev.ppv.input && !renew) return ev.ppv.input;
  let input;
  if (cfg.mode === 'test') input = testInput();
  else {
    const miss = ppvMissing(cfg); if (miss.length) fail(400, 'Pay-per-view is not connected to Cloudflare yet. Missing in Admin → Settings → Pay-per-view: ' + miss.join(', '));
    input = inputOut(await cfClient(cfg, ppvApiBase()).createInput(`TicketJunkies: ${ev.title} (${ev.id})`.slice(0, 120)));
  }
  if (ev.ppv.input && !ev.ppv.input.test) ev.ppv.oldInputs = [...(ev.ppv.oldInputs || []), ev.ppv.input.uid].slice(-10);
  ev.ppv.input = input; ev.ppv.test = !!input.test;
  saveDb();
  return input;
}
const ppvCache = new Map();
async function ppvCached(key, ms, fn) {
  const hit = ppvCache.get(key); if (hit && Date.now() - hit.t < ms) return hit.v;
  const v = await fn(); ppvCache.set(key, { t: Date.now(), v }); if (ppvCache.size > 2000) ppvCache.clear(); return v;
}
/** Is the organizer's stream reaching Cloudflare right now? */
async function ppvLive(ev) {
  const cfg = ppvCfg();
  if (ppvIsTest(ev, cfg)) return { state: 'test' };
  try { const r = await ppvCached('in|' + ev.ppv.input.uid, 15000, () => cfClient(cfg, ppvApiBase()).getInput(ev.ppv.input.uid)); return { state: r && r.status && r.status.current && r.status.current.state === 'connected' ? 'connected' : 'waiting' }; }
  catch (e) { return { state: 'unknown', error: e.message }; }
}
/** Signed player link for this viewer (live stream, or the newest recording for replay). */
async function ppvPlayback(ev, win) {
  const cfg = ppvCfg();
  if (ppvIsTest(ev, cfg)) return { test: true };
  const cf = cfClient(cfg, ppvApiBase());
  try {
    let uid = ev.ppv.input.uid;
    const live = await ppvLive(ev);
    if (win.state === 'replay' || (win.state === 'live' && live.state !== 'connected')) {
      const vids = [];
      for (const id of [uid, ...(ev.ppv.oldInputs || [])]) { try { vids.push(...(await ppvCached('vid|' + id, 30000, () => cf.inputVideos(id))) || []); } catch {} }
      const ready = vids.filter((v) => v && v.uid && (!v.status || v.status.state === 'ready')).sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')));
      if (ready[0] && win.state === 'replay') uid = ready[0].uid;
    }
    const until = new Date(win.state === 'replay' ? win.replayUntil : win.endsAt).getTime() + 3600000;
    const exp = Math.floor(Math.min(Date.now() + 6 * 3600000, until) / 1000);
    const token = cfg.keyId && cfg.keyPem ? signStreamToken(uid, cfg.keyId, cfg.keyPem, exp) : (await cf.token(uid, exp)).token;
    return { iframe: playerUrl(cfg.customerCode, token), live: live.state === 'connected' };
  } catch (e) { console.error('[ppv] playback', e.message); return { error: 'The video player could not be loaded. Please try again in a minute.' }; }
}
function ppvEvent(id) { const ev = db.events.find((e) => e.id === id); if (!ev || !ev.ppv || !ev.ppv.on) fail(404, 'Pay-per-view event not found'); return ev; }
const ppvEventInfo = (ev) => ({ id: ev.id, title: ev.title, startsAt: ev.startsAt, endsAt: ev.endsAt, status: ev.status, imageUrl: ev.imageUrl || '', imageLabel: ev.imageLabel || '', flyers: ev.flyers || [], category: ev.category, organizer: ev.organizerName || '', description: String(ev.description || '').slice(0, 600), price: lowestPrice(ev.tiers || []) });
function ppvMailOrganizer(ev, heading, msg) {
  const p = db.users.find((u) => u.id === ev.organizerId); if (!p || !p.email) return;
  mail(p.email, `${heading}: ${ev.title}`, { tag: 'organizer.ppvReview', heading, preheader: msg, body: `<p>${h(msg)}</p>`, cta: { label: 'Open stream setup', url: `${site()}/#/ppv/${ev.id}` } });
}

route('GET', '/api/admin/ppv-settings', ({ req }) => { requireAdmin(req); const c = ppvCfg(); return { settings: ppvSettingsView(c, ppvApiBase()), missing: ppvMissing(c) }; });
const ppvSaveSettings = ({ req, body }) => {
  requireAdmin(req);
  db.settings.ppv = cleanPpvSettings(body || {}, db.settings.ppv);
  saveDb();
  const c = ppvCfg(); return { settings: ppvSettingsView(c, ppvApiBase()), missing: ppvMissing(c) };
};
route('PUT', '/api/admin/ppv-settings', ppvSaveSettings);
route('POST', '/api/admin/ppv-settings', ppvSaveSettings);
route('POST', '/api/admin/ppv-settings/check', async ({ req }) => {
  requireAdmin(req);
  const c = ppvCfg();
  if (!c.accountId || !c.apiToken) fail(400, 'Enter the Cloudflare Account ID and API token first, then save.');
  const cf = cfClient(c, ppvApiBase());
  const inputs = await cf.check();
  let found = '';
  if (!c.customerCode) { try { const v = await cf.videos1(); const hls = v && v[0] && v[0].playback && v[0].playback.hls; found = customerCodeOf(hls || ''); } catch {} }
  if (found) { db.settings.ppv = cleanPpvSettings({ customerCode: found }, db.settings.ppv); saveDb(); }
  const n = Array.isArray(inputs) ? inputs.length : 0;
  return { ok: true, message: `✓ Connected to Cloudflare Stream (${n} live input${n === 1 ? '' : 's'} on the account).${found ? ' Customer code found and saved.' : ''}`, settings: ppvSettingsView(ppvCfg(), ppvApiBase()), missing: ppvMissing(ppvCfg()) };
});
route('POST', '/api/admin/ppv-settings/key', async ({ req }) => {
  requireAdmin(req);
  const c = ppvCfg();
  if (!c.accountId || !c.apiToken) fail(400, 'Enter the Cloudflare Account ID and API token first, then save.');
  const k = await cfClient(c, ppvApiBase()).createKey();
  if (!k || !k.id || !k.pem) fail(502, 'Cloudflare did not send a signing key back. Try again.');
  db.settings.ppv = cleanPpvSettings({ keyId: k.id, keyPem: k.pem }, db.settings.ppv); saveDb();
  return { ok: true, message: '✓ Signing key created and saved. Player links are now signed on your site.', settings: ppvSettingsView(ppvCfg(), ppvApiBase()) };
});
// Admin: every PPV event, waiting for approval first
route('GET', '/api/admin/ppv', ({ req }) => {
  requireAdmin(req);
  const cfg = ppvCfg();
  const list = db.events.filter((e) => e.ppv && e.ppv.on).map((e) => {
    const codes = ppvCodes(e);
    const p = db.users.find((u) => u.id === e.organizerId);
    return { ...ppvEventInfo(e), organizerId: e.organizerId, organizerEmail: p ? p.email : '', ppv: ppvPublic(e, true), window: ppvWindow(e, cfg), test: ppvIsTest(e, cfg), hasInput: !!e.ppv.input,
      counts: { codes: codes.filter((c) => !c.void).length, inUse: codes.filter((c) => c.inUse && !c.void).length, blocked: codes.filter((c) => c.blocked).length, free: codes.filter((c) => c.kind === 'free').length }, stats: eventStats(e) };
  });
  const rank = (e) => (e.ppv.review === 'pending' ? 0 : e.window.state === 'live' ? 1 : e.window.state === 'over' ? 3 : 2);
  list.sort((a, b) => rank(a) - rank(b) || new Date(a.startsAt) - new Date(b.startsAt));
  return { events: list, settings: ppvSettingsView(cfg, ppvApiBase()), missing: ppvMissing(cfg) };
});
route('POST', '/api/admin/ppv/:id/review', ({ req, params, body }) => {
  requireAdmin(req);
  const ev = ppvEvent(params.id), p = ev.ppv;
  const action = String(body.action || ''), note = str(body.note, { name: 'Note', max: 500 });
  if (action === 'approve') {
    p.approved = true; p.review = 'approved'; p.reviewNote = note;
    if (ev.status === 'draft') ev.status = p.wantStatus === 'private' ? 'private' : 'published';
    p.wantStatus = '';
    ppvMailOrganizer(ev, 'Pay-per-view approved ✅', `Your pay-per-view "${ev.title}" was approved and is now ${ev.status === 'private' ? 'saved as private (sold by link only)' : 'live on TicketJunkies'}. Codes can be sold now.${note ? ' Note from the admin: ' + note : ''}`);
  } else if (action === 'reject') {
    if (!note) fail(400, 'Tell the organizer why (a short note) so they can fix it.');
    p.approved = false; p.review = 'rejected'; p.reviewNote = note; ev.status = 'draft';
    ppvMailOrganizer(ev, 'Pay-per-view needs changes', `Your pay-per-view "${ev.title}" was not approved yet. Note from the admin: ${note}. Make the changes and publish it again to send it back for review.`);
  } else if (action === 'stop') { p.stopped = true; }
  else if (action === 'resume') { p.stopped = false; }
  else fail(400, 'Unknown action');
  ev.updatedAt = new Date().toISOString();
  saveDb();
  return { ok: true, ppv: ppvPublic(ev, true), status: ev.status };
});
// Organizer (own event) or admin: stream setup, live status and every code
route('GET', '/api/ppv/:id/manage', async ({ req, params }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id); if (!ev.ppv || !ev.ppv.on) fail(404, 'Pay-per-view event not found');
  const cfg = ppvCfg();
  const codes = ppvCodes(ev).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return {
    event: ppvEventInfo(ev), ppv: ppvPublic(ev, true), window: ppvWindow(ev, cfg), test: ppvIsTest(ev, cfg), mode: cfg.mode,
    setup: ev.ppv.input ? { ...ev.ppv.input } : null, live: ev.ppv.input ? await ppvLive(ev) : { state: 'none' }, missing: ppvMissing(cfg),
    codes, counts: { codes: codes.filter((c) => !c.void).length, inUse: codes.filter((c) => c.inUse && !c.void).length, blocked: codes.filter((c) => c.blocked).length, free: codes.filter((c) => c.kind === 'free').length },
    watchUrl: ppvWatchLink(ev), admin: user.role === 'admin',
  };
});
route('POST', '/api/ppv/:id/stream', async ({ req, params, body }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id); if (!ev.ppv || !ev.ppv.on) fail(404, 'Pay-per-view event not found');
  if (!ev.ppv.approved && user.role !== 'admin') fail(403, 'Your stream details appear once an admin approves this pay-per-view.');
  const action = String(body.action || 'setup');
  if (action === 'status') { ppvCache.delete('in|' + (ev.ppv.input ? ev.ppv.input.uid : '')); return { live: ev.ppv.input ? await ppvLive(ev) : { state: 'none' } }; }
  if (!['setup', 'renew'].includes(action)) fail(400, 'Unknown action');
  const input = await ppvEnsureInput(ev, action === 'renew');
  return { setup: { ...input }, live: await ppvLive(ev), test: ppvIsTest(ev, ppvCfg()) };
});
route('POST', '/api/ppv/:id/codes', ({ req, params, body }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id); if (!ev.ppv || !ev.ppv.on) fail(404, 'Pay-per-view event not found');
  const st = ppvStore(ev.id), action = String(body.action || '');
  if (action === 'free') {
    const count = Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > 100) fail(400, 'Make from 1 to 100 free codes at a time');
    if (st.free.length + count > 1000) fail(400, 'An event can have up to 1,000 free codes');
    const note = str(body.note, { name: 'Note', max: 80 }) || 'Free code';
    const used = new Set(ppvCodes(ev).map((c) => c.code)); const made = [];
    while (made.length < count) { const c = 'TJ-' + crypto.randomBytes(4).toString('hex').toUpperCase(); if (used.has(c)) continue; used.add(c); made.push(c); st.free.push({ code: c, note, at: new Date().toISOString(), by: user.name }); }
    saveDb();
    return { ok: true, made };
  }
  const code = cleanCode(body.code);
  const known = ppvCodes(ev).find((c) => c.code === code); if (!known) fail(404, 'Code not found for this event');
  const l = st.locks[code] || (st.locks[code] = {});
  if (action === 'reset') { delete l.device; delete l.ua; l.at = null; l.lastSeen = null; l.resets = (l.resets || 0) + 1; }
  else if (action === 'block') l.blocked = true;
  else if (action === 'unblock') l.blocked = false;
  else if (action === 'delete' && known.kind === 'free') { st.free = st.free.filter((f) => f.code !== code); delete st.locks[code]; }
  else fail(400, 'Unknown action');
  saveDb();
  return { ok: true };
});
// Watch page
route('GET', '/api/ppv/:id', ({ req, params }) => {
  const ev = ppvEvent(params.id), user = currentUser(req);
  const own = user && (user.id === ev.organizerId || user.role === 'admin');
  if ((!ev.ppv.approved || ev.status === 'draft') && !own) fail(404, 'This pay-per-view is not open yet.');
  const cfg = ppvCfg();
  return { event: ppvEventInfo(ev), window: ppvWindow(ev, cfg), approved: !!ev.ppv.approved, stopped: !!ev.ppv.stopped, cancelled: ev.status === 'cancelled', test: ppvIsTest(ev, cfg), own: !!own };
});
route('POST', '/api/ppv/:id/watch', async ({ req, params, body }) => {
  rateLimit(req, 'ppvwatch', [90, 10 * 60000]);
  const ev = ppvEvent(params.id), cfg = ppvCfg();
  if (!ev.ppv.approved || ev.status === 'draft') fail(404, 'This pay-per-view is not open yet.');
  const code = cleanCode(body.code);
  if (!PPV_CODE_RE.test(code)) fail(400, 'Type the code from your ticket, like TJ-1A2B3C4D');
  if (!validDevice(body.device)) fail(400, 'This browser could not be recognised. Turn on cookies / site data and reload the page.');
  const found = ppvCodes(ev).find((c) => c.code === code);
  if (!found) { rateLimit(req, 'ppvbad', [12, 15 * 60000]); fail(404, 'That code is not valid for this event. Check it and try again.'); }
  if (found.void) fail(410, 'This code was refunded or cancelled and no longer works.');
  const st = ppvStore(ev.id), dh = deviceHash(body.device), now = new Date().toISOString();
  const l = st.locks[code];
  if (l && l.blocked) fail(403, 'This code was turned off by the organizer. Contact them for help.');
  if (l && l.device && l.device !== dh) fail(409, 'This code is already linked to another device. Each code works on one device only. If you changed phone or browser, ask the organizer to reset it.');
  const first = !(l && l.device);
  const ua = String(req.headers['user-agent'] || '');
  const dev = /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : 'Device';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  if (first) st.locks[code] = { ...(l || {}), device: dh, at: now, lastSeen: now, ua: `${dev} · ${br}` };
  else l.lastSeen = now;
  saveDb();
  const win = ppvWindow(ev, cfg);
  const base = { code, linked: first, window: win, test: ppvIsTest(ev, cfg), event: ppvEventInfo(ev) };
  if (ev.status === 'cancelled') return { ...base, state: 'cancelled' };
  if (ev.ppv.stopped) return { ...base, state: 'stopped' };
  if (win.state === 'soon' || win.state === 'over') return { ...base, state: win.state };
  return { ...base, state: win.state, playback: await ppvPlayback(ev, win) };
});

route('GET', '/api/rsvp/:id', ({ req, params, query }) => {
  const { ev } = rsvpEvent(req, params.id, query.get('k'));
  return { event: rsvpEventOut(ev), rsvp: { ...rsvpCfg(ev), closed: rsvpIsClosed(ev), private: ev.status === 'private' } };
});
route('POST', '/api/rsvp/:id', ({ req, params, body }) => {
  rateLimit(req, 'rsvp', [20, 10 * 60000]);
  const { ev } = rsvpEvent(req, params.id, body.k);
  const g = rsvpG();
  const closed = rsvpClosed(ev, Date.now(), g);
  if (closed) fail(409, RSVP_CLOSED_TEXT[closed]);
  const cfg = rsvpCfg(ev);
  const data = rsvpInput(body, cfg, fail);
  const list = rsvpList();
  const now = new Date().toISOString();
  let r = list.find((x) => x.eventId === ev.id && x.email === data.email);
  const updated = !!r;
  if (updated && !g.allowChange) fail(409, RSVP_CLOSED_TEXT.nochange);
  if (!r && rsvpFull(ev)) fail(409, RSVP_CLOSED_TEXT.full);
  // v3.0.10: guest limit → waitlist (when the admin turned it on) or "full"
  let waitlist = false;
  if (data.response === 'yes' && cfg.capacity > 0) {
    const keep = r && r.response === 'yes' && !r.waitlist && (r.guests || 0) >= data.guests; // already in, not asking for more places
    if (!keep && rsvpPeople(ev.id, r && r.id) + 1 + data.guests > cfg.capacity) { if (g.waitlist) waitlist = true; else fail(409, RSVP_CLOSED_TEXT.capacity); }
  }
  const wasIn = !!r && rsvpIn(r);
  if (!r) { r = { id: newId('rsv'), eventId: ev.id, createdAt: now, guestId: null }; list.push(r); }
  Object.assign(r, data, { waitlist, updatedAt: now });
  rsvpGuestSync(ev, r);
  saveDb();
  rsvpMail(ev, r, updated);
  if (!wasIn) rsvpConfirmSms(ev, r);
  if (!updated && rsvpReplies(ev.id).length === g.freeReplies && !rsvpPlan(rsvpOwner(ev)).unlimited) rsvpLimitMail(ev, rsvpOwner(ev));
  return { rsvp: rsvpOut(r), updated };
});
route('GET', '/api/organizer/events/:id/rsvps', ({ req, params }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id);
  const list = rsvpReplies(ev.id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map(rsvpOut);
  const g = rsvpG();
  const messages = rsvpMsgs().filter((m) => m.eventId === ev.id).slice(-20).reverse().map(({ message, ...m }) => ({ ...m, preview: String(message).slice(0, 140) }));
  return { event: { ...rsvpEventOut(ev), rsvp: rsvpPublic(ev, true) }, rsvps: list, counts: rsvpCounts(list), plan: rsvpPlan(rsvpOwner(ev)), mine: rsvpOwner(ev)?.id === user.id,
    messaging: { on: g.messaging || user.role === 'admin', limit: g.messageLimit, sentToday: rsvpSentToday(ev.id), sms: g.messageSms, admin: user.role === 'admin' }, messages, customQuestion: g.customQuestion };
});
route('DELETE', '/api/organizer/events/:id/rsvps/:rid', ({ req, params }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id);
  const r = rsvpList().find((x) => x.id === params.rid && x.eventId === ev.id) || fail(404, 'That reply was not found');
  const g = r.guestId && (db.guests || []).find((x) => x.id === r.guestId);
  if (g && !g.checkedIn) db.guests = db.guests.filter((x) => x !== g);
  db.rsvps = rsvpList().filter((x) => x !== r);
  saveDb();
  return { ok: true };
});
// v3.0.10: the organizer changes a guest's reply (answer, extra guests, contact …) or moves a waitlist guest in
route('PUT', '/api/organizer/events/:id/rsvps/:rid', ({ req, params, body }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id);
  const r = rsvpList().find((x) => x.id === params.rid && x.eventId === ev.id) || fail(404, 'That reply was not found');
  const wasWait = r.response === 'yes' && !!r.waitlist, wasIn = rsvpIn(r);
  let waitlist = !!r.waitlist;
  const b = { ...rsvpOut(r), ...(body && typeof body === 'object' ? body : {}) };
  if (body.admit) { b.response = 'yes'; waitlist = false; }
  else if (b.response === 'waitlist') { b.response = 'yes'; waitlist = true; }
  else if (body.response !== undefined) waitlist = false;
  const data = rsvpInput(b, { ...rsvpCfg(ev), question: (ev.rsvp && ev.rsvp.question) || null }, fail, { organizer: true });
  if (data.email !== r.email && rsvpReplies(ev.id).some((x) => x !== r && x.email === data.email)) fail(400, 'Another reply already uses that email');
  if (data.response !== 'yes') waitlist = false;
  Object.assign(r, data, { waitlist, updatedAt: new Date().toISOString(), editedBy: user.id });
  rsvpGuestSync(ev, r);
  saveDb();
  const admitted = wasWait && r.response === 'yes' && !r.waitlist;
  if (admitted) {
    mail(r.email, `You're in: ${ev.title}`, { tag: 'rsvp.admitted', heading: "Good news — you're in! 🎉", preheader: `A place opened up for ${ev.title}.`,
      body: `<p>Hi ${h(r.firstName)}, a place opened up and the host moved you off the waitlist. You're on the guest list${r.guests ? ` with ${r.guests} guest${r.guests === 1 ? '' : 's'}` : ''}: show the QR code below at the door, or just give your name.</p>${rsvpQrHtml(ev, r)}${detailTable(evRows(ev))}`, attachments: rsvpQrFile(r), cta: { label: 'View my RSVP', url: rsvpLink(ev) } });
    if (r.phone) notifier.sms({ to: r.phone, tag: 'rsvp.admitted', body: rsvpSmsText(`TicketJunkies: good news! You're off the waitlist for "${ev.title}" on ${when(ev.startsAt)}. RSVP code ${rsvpCode(r)}. Show this QR at the door: ${site()}/qr/${rsvpCode(r)}.png`) });
  } else if (body.tell) { rsvpMail(ev, r, true, true); if (!wasIn) rsvpConfirmSms(ev, r); }
  return { rsvp: rsvpOut(r), admitted };
});
// v3.0.10: the organizer changes the RSVP details (RSVP by, extra guests, guest limit, questions, tell guests about changes)
route('PUT', '/api/organizer/events/:id/rsvp', ({ req, params, body }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id);
  if (!ev.rsvp || !ev.rsvp.on) fail(400, 'RSVP is turned off for this event. Turn it on in Edit event.');
  const v = { ...ev.rsvp, ...(body && typeof body === 'object' ? body : {}), on: true };
  ev.rsvp = cleanRsvpSettings(v, ev.rsvp, ev.endsAt, fail, () => crypto.randomBytes(8).toString('hex'), rsvpG());
  ev.updatedAt = new Date().toISOString();
  saveDb();
  return { rsvp: rsvpPublic(ev, true) };
});
// v3.0.10: send an update to the guests (all, or one answer group) by email, plus a text to guests with a phone number
route('POST', '/api/organizer/events/:id/rsvp-notify', ({ req, params, body }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, params.id);
  const g = rsvpG();
  const admin = user.role === 'admin';
  if (!g.messaging && !admin) fail(403, 'Sending updates to RSVP guests is turned off on this site');
  rateLimit(req, 'rsvpNotify', [20, 10 * 60000]);
  if (!admin && rsvpSentToday(ev.id) >= g.messageLimit) fail(429, `You can send ${g.messageLimit} update${g.messageLimit === 1 ? '' : 's'} per event a day. Please try again tomorrow.`);
  const group = RSVP_GROUPS.includes(body.group) ? body.group : fail(400, 'Choose who gets the update');
  const subject = str(body.subject, { name: 'Subject', max: 120, required: true });
  const message = String(body.message ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (!message) fail(400, 'Write your message');
  if (message.length > 2000) fail(400, 'The message must be 2,000 characters or fewer');
  const to = rsvpGroup(rsvpReplies(ev.id), group).filter((r) => r.email);
  if (!to.length) fail(400, 'Nobody in that group yet');
  const sms = !!body.sms && (g.messageSms || admin);
  const o = rsvpOwner(ev);
  const host = ev.organizerName || (o ? o.organization || o.name : 'The host');
  let texts = 0;
  for (const r of to) {
    mail(r.email, `${subject} · ${ev.title}`, { tag: 'rsvp.update', heading: subject, preheader: message.slice(0, 120), replyTo: o && o.email ? o.email : undefined,
      body: `<p>Hi ${h(r.firstName || 'there')},</p><p>${h(message).replace(/\n/g, '<br>')}</p><p style="color:#868e96">— ${h(host)}</p>${detailTable(evRows(ev))}`, cta: { label: 'View my RSVP', url: rsvpLink(ev) } });
    if (sms && r.phone) { notifier.sms({ to: r.phone, tag: 'rsvp.update', body: rsvpSmsText(`${ev.title}: ${subject}. ${message}`).slice(0, 300) }); texts++; }
  }
  const rec = { id: newId('rmg'), eventId: ev.id, at: new Date().toISOString(), by: user.id, byName: user.name, group, subject, message, emails: to.length, texts };
  rsvpMsgs().push(rec);
  if (rsvpMsgs().length > 2000) db.rsvpMsgs = rsvpMsgs().slice(-2000);
  saveDb();
  return { sent: to.length, texts, sentToday: rsvpSentToday(ev.id), limit: g.messageLimit };
});
// v3.0.10: the organizer's RSVP events with their totals (#/rsvp-manager). Admins see every organizer's RSVP events.
route('GET', '/api/organizer/rsvp-events', ({ req }) => {
  const user = requireOrganizer(req);
  const admin = user.role === 'admin';
  const ids = new Set(rsvpList().map((r) => r.eventId));
  const evs = db.events.filter((e) => (admin || e.organizerId === user.id) && ((e.rsvp && e.rsvp.on) || ids.has(e.id)));
  const now = Date.now();
  const up = (e) => new Date(e.endsAt || e.startsAt).getTime() > now;
  evs.sort((a, b) => (up(b) - up(a)) || (up(a) ? new Date(a.startsAt) - new Date(b.startsAt) : new Date(b.startsAt) - new Date(a.startsAt)));
  const events = evs.map(rsvpListItem);
  const totals = events.reduce((t, e) => { for (const k of ['total', 'yes', 'maybe', 'no', 'waitlist', 'people']) t[k] += e.counts[k]; return t; }, { total: 0, yes: 0, maybe: 0, no: 0, waitlist: 0, people: 0 });
  return { events, totals, plan: rsvpPlan(user), admin, settings: rsvpMetaOut(rsvpG()) };
});
// v3.0.10: Admin → RSVP settings
route('GET', '/api/admin/rsvp-settings', ({ req }) => { requireAdmin(req); return { settings: rsvpG(), defaults: RSVP_GLOBAL_DEFAULT }; });
route('PUT', '/api/admin/rsvp-settings', ({ req, body }) => {
  requireAdmin(req);
  db.settings.rsvp = cleanRsvpGlobal(body, rsvpG(), fail);
  saveDb();
  return { settings: rsvpG(), meta: rsvpMetaOut(rsvpG()) };
});
// Unlimited RSVP pass: the admin's price for the admin's number of days on all the organizer's events (buying again adds more days)
route('GET', '/api/organizer/rsvp-plan', ({ req }) => {
  const user = requireOrganizer(req);
  return { plan: rsvpPlan(user), payments: (db.rsvpPasses || []).filter((p) => p.userId === user.id).slice(-10).reverse() };
});
route('POST', '/api/organizer/rsvp-plan', ({ req, body }) => {
  const user = requireOrganizer(req);
  if (user.role === 'admin') fail(400, 'Administrators already have unlimited RSVP');
  const g = rsvpG();
  if (!g.planOn) fail(400, 'Every event already takes unlimited RSVP replies');
  rateLimit(req, 'rsvpPlan', [10, 10 * 60000]);
  const card = demoCardCheck(body); // DEMO: replace with a real payment processor before going live
  const from = Math.max(Date.now(), user.rsvpUntil ? new Date(user.rsvpUntil).getTime() : 0);
  user.rsvpUntil = new Date(from + g.days * 86400000).toISOString();
  const pass = { id: newId('rsp'), userId: user.id, amount: g.price, days: g.days, paidAt: new Date().toISOString(), until: user.rsvpUntil, cardLast4: card.cardLast4, cardBrand: card.cardBrand };
  (db.rsvpPasses ||= []).push(pass);
  saveDb();
  mail(user.email, 'Unlimited RSVP is on', { tag: 'organizer.rsvpPlan', heading: 'Unlimited RSVP is on ♾️', preheader: `Your events take unlimited RSVPs until ${when(user.rsvpUntil)}.`,
    body: `<p>Thanks! Your events now take unlimited RSVP replies until <strong>${h(when(user.rsvpUntil))}</strong>.</p>${detailTable([['Plan', `Unlimited RSVP · ${g.days} days`], ['Paid', `<strong>${money(g.price)}</strong> (${h(card.cardBrand)} •••• ${h(card.cardLast4)})`], ['Good until', h(when(user.rsvpUntil))]])}<p>Unlimited RSVP doesn't renew by itself. Buy it again before it ends to keep going.</p>`,
    cta: { label: 'Open My Events', url: `${site()}/#/dashboard` } });
  return { plan: rsvpPlan(user) };
});

// ---------- Ticket Designs (Admin Panel → Ticket Designs): how emailed and printed (PDF) tickets look ----------
// db.settings.ticketDesign: { design: 'classic'|'flyer'|'night'|'minimal', showFlyer: true }
const TD_KEYS = TICKET_DESIGNS.map((d) => d.key);
function ticketDesign() {
  const s = db.settings.ticketDesign && typeof db.settings.ticketDesign === 'object' ? db.settings.ticketDesign : {};
  return { design: TD_KEYS.includes(s.design) ? s.design : 'classic', showFlyer: s.showFlyer !== false };
}
const absUrl = (u, base = site()) => (/^https?:\/\//i.test(u) ? u : base + (u.startsWith('/') ? u : '/' + u));
const flyerUrlOf = (ev, base) => (ev && typeof ev.imageUrl === 'string' && /^(https?:\/\/|\/)[^\s"'<>]+$/i.test(ev.imageUrl) ? absUrl(ev.imageUrl, base) : '');
/** The ticket block inside customer ticket emails (also the Admin Panel preview). */
function ticketBlockFor(t, ev, { design, showFlyer, base } = {}) {
  const td = ticketDesign();
  const b = base || site();
  return ticketEmailBlock(t, ev, { design: design || td.design, flyerUrl: (showFlyer ?? td.showFlyer) ? flyerUrlOf(ev, b) : '', qrUrl: `${b}/qr/${t.code}.png`, whenText: when(ev.startsAt) });
}
/** The event flyer as a JPEG file on this server, for the PDF tickets (prefers the '-opt.jpg' copy; PNG/WebP/GIF without a JPEG copy → null). Never fetched from the web. */
function flyerJpeg(ev) {
  const m = /^\/(uploads|flyers)\/([\w.-]+?)\.(png|jpe?g|webp|gif)$/i.exec(String((ev && ev.imageUrl) || ''));
  if (!m) return null;
  const files = [...(/-opt$/.test(m[2]) ? [] : [`${m[2]}-opt.jpg`]), ...(/^jpe?g$/i.test(m[3]) ? [`${m[2]}.${m[3]}`] : [])];
  for (const f of files) {
    try { const info = jpegInfo(fs.readFileSync(path.join(PUBLIC, m[1], f))); if (info) return info; } catch {}
  }
  return null;
}
function ticketPdfBuf(o, ev, td = ticketDesign()) {
  return ticketsPdf(o, ev, qrMatrix, { site: site(), design: td.design, flyer: td.showFlyer ? flyerJpeg(ev) : null });
}
// A sample ticket for the Admin Panel previews: the next upcoming event with a flyer (or any upcoming event, or made-up text)
function tdSample(withFlyer) {
  const now = Date.now();
  const up = db.events.filter((e) => e.status === 'published' && new Date(e.endsAt || e.startsAt).getTime() > now).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const real = up.find((e) => e.imageUrl) || up[0];
  const ev = real ? { title: real.title, startsAt: real.startsAt, venue: real.venue, address: real.address, city: real.city, imageUrl: withFlyer ? real.imageUrl || '' : '' }
    : { title: 'Sample Event Night', startsAt: new Date(now + 14 * 86400000).toISOString(), venue: 'Your Venue', address: '', city: 'Nassau', imageUrl: '' };
  const t = { code: 'TJ-1A2B3C4D', tierName: 'General Admission', holderName: 'Sample Guest', price: 25 };
  return { ev, t, order: { id: 'ord_sample_SAMPLE01', buyerName: 'Sample Guest', tickets: [t], status: 'paid', comp: false } };
}
const tdPick = (query) => (TD_KEYS.includes(query.get('design')) ? query.get('design') : ticketDesign().design);
const tdPayload = () => { const { ev } = tdSample(true); return { settings: ticketDesign(), designs: TICKET_DESIGNS, sample: { event: ev.title, hasFlyer: !!ev.imageUrl, pdfFlyer: !!flyerJpeg(ev) } }; };
route('GET', '/api/admin/ticket-design', ({ req }) => { requireAdmin(req); return tdPayload(); });
route('PUT', '/api/admin/ticket-design', ({ req, body }) => {
  requireAdmin(req);
  const cur = ticketDesign();
  if ('design' in body) { if (!TD_KEYS.includes(body.design)) fail(400, 'Choose one of the ticket designs'); cur.design = body.design; }
  if ('showFlyer' in body) cur.showFlyer = !!body.showFlyer;
  db.settings.ticketDesign = cur;
  saveDb();
  return tdPayload();
});
route('GET', '/api/admin/ticket-design/preview', ({ req, query }) => {
  requireAdmin(req);
  const design = tdPick(query), flyer = query.get('flyer') !== '0';
  const { ev, t } = tdSample(flyer);
  return { design, html: ticketBlockFor(t, ev, { design, showFlyer: flyer, base: requestOrigin(req) }), event: ev.title, hasFlyer: !!ev.imageUrl };
});
route('GET', '/api/admin/ticket-design/sample', ({ req, res, query }) => {
  requireAdmin(req);
  const design = tdPick(query), flyer = query.get('flyer') !== '0';
  const { ev, order } = tdSample(flyer);
  const buf = ticketPdfBuf(order, ev, { design, showFlyer: flyer });
  res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': buf.length, 'Content-Disposition': `attachment; filename="TicketJunkies-sample-ticket-${design}.pdf"`, 'Cache-Control': 'no-store' });
  res.end(buf);
  return RAW_SENT;
});

// ---------- Staff Badges (organizer): printable ID badges with a QR code that can be scanned once ----------
// db.badges: { id, orgId, eventId|null, name, role, photo, style, color, showOrg, code: 'TJB-' + 10 hex, usedAt, usedEventId, usedBy, createdAt }
const BADGE_STYLES = ['classic', 'bold', 'night', 'minimal'];
function badgeCode() {
  let c;
  do c = 'TJB-' + crypto.randomBytes(5).toString('hex').toUpperCase(); while ((db.badges ||= []).some((b) => b.code === c));
  return c;
}
const badgeEvents = (orgId) => db.events.filter((e) => e.organizerId === orgId && e.status !== 'cancelled').sort((a, b) => a.startsAt.localeCompare(b.startsAt));
function badgeOut(b) {
  const ev = b.eventId && db.events.find((e) => e.id === b.eventId);
  const uev = b.usedEventId && db.events.find((e) => e.id === b.usedEventId);
  return { id: b.id, eventId: b.eventId || null, eventTitle: ev ? ev.title : '', name: b.name, role: b.role, photo: b.photo || '', style: b.style, color: b.color, showOrg: b.showOrg !== false,
    code: b.code, usedAt: b.usedAt || null, usedEventId: b.usedEventId || null, usedEventTitle: uev ? uev.title : '', usedBy: b.usedBy || null, createdAt: b.createdAt };
}
function badgeInput(orgId, body) {
  const name = str(body.name, { name: 'Name', max: 60, required: true });
  const role = str(body.role, { name: 'Role', max: 40, required: true });
  const style = BADGE_STYLES.includes(body.style) ? body.style : fail(400, 'Choose a badge style');
  const color = /^#[0-9a-f]{6}$/i.test(String(body.color || '')) ? String(body.color).toLowerCase() : fail(400, 'Choose an accent colour, like #eb742a');
  const photo = String(body.photo || '').trim();
  if (photo && !(/^\/uploads\/[\w-]+\.(png|jpe?g|webp|gif)$/i.test(photo) && fs.existsSync(path.join(UPLOADS, path.basename(photo))))) fail(400, 'Upload the photo with the Upload photo button');
  const eventId = body.eventId ? String(body.eventId) : null;
  if (eventId && !badgeEvents(orgId).some((e) => e.id === eventId)) fail(400, 'Choose one of your events, or All my events');
  return { name, role, style, color, photo, eventId, showOrg: body.showOrg !== false };
}
function ownedBadge(user, id) {
  const b = (db.badges ||= []).find((x) => x.id === id && (x.orgId === user.id || user.role === 'admin'));
  if (!b) fail(404, 'That badge was not found');
  return b;
}
route('GET', '/api/organizer/badges', ({ req }) => {
  const user = requireOrganizer(req);
  return {
    badges: (db.badges ||= []).filter((b) => b.orgId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(badgeOut),
    events: badgeEvents(user.id).map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt, ended: new Date(e.endsAt).getTime() < Date.now() })),
    org: user.organization || user.name, styles: BADGE_STYLES,
  };
});
route('POST', '/api/organizer/badges', ({ req, body }) => {
  const user = requireOrganizer(req);
  const list = (db.badges ||= []);
  if (list.filter((b) => b.orgId === user.id).length >= 500) fail(400, 'You can have up to 500 staff badges');
  const b = { id: newId('bdg'), orgId: user.id, ...badgeInput(user.id, body), code: badgeCode(), usedAt: null, usedEventId: null, usedBy: null, createdAt: new Date().toISOString() };
  list.push(b);
  saveDb();
  return { badge: badgeOut(b) };
});
route('PUT', '/api/organizer/badges/:id', ({ req, params, body }) => {
  const user = requireOrganizer(req);
  const b = ownedBadge(user, params.id);
  Object.assign(b, badgeInput(b.orgId, body));
  saveDb();
  return { badge: badgeOut(b) };
});
route('DELETE', '/api/organizer/badges/:id', ({ req, params }) => {
  const user = requireOrganizer(req);
  const b = ownedBadge(user, params.id);
  db.badges = db.badges.filter((x) => x !== b);
  saveDb();
  return { ok: true };
});
// Scan once at the door (organizer, admin or Door Scanner staff). Never changes ticket check-in counts.
route('POST', '/api/organizer/badges/scan', ({ req, body }) => {
  const code = String(body.code || '').trim().toUpperCase().slice(0, 20);
  const { user, ev } = scanEvent(req, String(body.eventId || ''));
  const orgId = user.role === 'scanner' ? (scannerRec(user) || {}).orgId : user.id;
  const b = /^TJB-[0-9A-F]{10}$/.test(code) && (db.badges ||= []).find((x) => x.code === code && (user.role === 'admin' || x.orgId === orgId));
  if (!b) fail(404, 'Not a staff badge for this organizer');
  if (b.eventId && b.eventId !== ev.id) { const be = db.events.find((e) => e.id === b.eventId); fail(409, `This badge is for ${be ? be.title : 'another event'}`); }
  if (b.usedAt) fail(409, `Badge already used ${when(b.usedAt)}`);
  b.usedAt = new Date().toISOString(); b.usedEventId = ev.id; b.usedBy = user.name;
  saveDb();
  return { badge: { name: b.name, role: b.role, photo: b.photo || '', style: b.style, color: b.color } };
});

// ---------- Printed Tickets: organizers order physical tickets; TicketJunkies prints them (Admin Panel → Printed Tickets) ----------
// db.settings.printTickets: price per ticket by quantity, pickup/delivery.  db.printOrders: one per request.
// Each paid request issues real tickets (one order, printed: true) so every printed QR code works once in the Ticket Scanner.
const PRINT_STATUSES = ['awaiting_payment', 'paid', 'printing', 'ready', 'delivered', 'cancelled'];
const PRINT_FIELDS = ['promoter', 'event', 'when', 'where', 'tier', 'seat', 'price', 'number', 'logo', 'extra'];
const PRINT_DEFAULTS = {
  enabled: true, minQty: 50, maxQty: 5000,
  rates: [{ from: 50, each: 0.8 }, { from: 100, each: 0.7 }, { from: 150, each: 0.6 }, { from: 250, each: 0.5 }],
  setupFee: 0, pickup: true, pickupPlace: 'TicketJunkies, Nassau. We will message you when your tickets are ready.',
  delivery: true, deliveryFee: 15, deliveryNote: 'New Providence only', turnaround: '3-5 business days after payment',
};
const hexOk = (v) => /^#[0-9a-f]{6}$/i.test(String(v || ''));
function printSettings() {
  const s = { ...PRINT_DEFAULTS, ...(db.settings.printTickets && typeof db.settings.printTickets === 'object' ? db.settings.printTickets : {}) };
  s.rates = (Array.isArray(s.rates) && s.rates.length ? s.rates : PRINT_DEFAULTS.rates).map((r) => ({ from: Math.max(1, Math.round(Number(r.from) || 1)), each: round2(Math.max(0, Number(r.each) || 0)) })).sort((a, b) => a.from - b.from);
  return s;
}
/** Price of a request: the per-ticket rate of the biggest quantity step reached, plus setup and delivery. */
function printPrice(qty, method, s = printSettings()) {
  let each = s.rates[0].each;
  for (const r of s.rates) if (qty >= r.from) each = r.each;
  const tickets = round2(qty * each), setup = round2(s.setupFee || 0), delivery = method === 'delivery' ? round2(s.deliveryFee || 0) : 0;
  return { qty, each, tickets, setup, delivery, total: round2(tickets + setup + delivery) };
}
const printPublicSettings = (s = printSettings()) => ({ enabled: s.enabled, minQty: s.minQty, maxQty: s.maxQty, rates: s.rates, setupFee: s.setupFee, pickup: s.pickup, pickupPlace: s.pickupPlace, delivery: s.delivery, deliveryFee: s.deliveryFee, deliveryNote: s.deliveryNote, turnaround: s.turnaround });
/** A JPEG uploaded to this site (/uploads/…jpg) for the PDF, or null. */
function uploadJpeg(url) {
  const m = /^\/uploads\/([\w-]+\.jpe?g)$/i.exec(String(url || ''));
  if (!m) return null;
  try { return jpegInfo(fs.readFileSync(path.join(UPLOADS, m[1]))); } catch { return null; }
}
// Designer layers: text, photo (an uploaded JPEG), box, TicketJunkies logo. Positions/sizes in points on the 192 x 140.8 ticket area.
const PRINT_LAYER_TYPES = ['text', 'image', 'box', 'logo'];
function printItems(list) {
  if (list == null) return [];
  if (!Array.isArray(list)) fail(400, 'The design layers are not valid');
  if (list.length > 60) fail(400, 'A ticket design can have up to 60 layers');
  const num = (v, lo, hi, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n * 10) / 10)) : def; };
  const color = (v, def) => (hexOk(v) ? String(v).toLowerCase() : def);
  const ids = new Set();
  return list.map((o, i) => {
    o = o && typeof o === 'object' ? o : {};
    if (!PRINT_LAYER_TYPES.includes(o.type)) fail(400, 'Unknown layer type in the design');
    let id = String(o.id || '').replace(/[^\w-]/g, '').slice(0, 24) || 'l' + i;
    if (ids.has(id)) id += '_' + i;
    ids.add(id);
    const it = { id, type: o.type, name: String(o.name || '').slice(0, 40), x: num(o.x, -400, 600, 0), y: num(o.y, -400, 600, 0), w: num(o.w, 1, 800, 40), h: num(o.h, 1, 800, 20), hidden: !!o.hidden, locked: !!o.locked };
    if (o.type === 'text') Object.assign(it, { text: String(o.text == null ? '' : o.text).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').slice(0, 500), size: num(o.size, 3, 96, 10), bold: !!o.bold, italic: !!o.italic, caps: !!o.caps, color: color(o.color, '#ffffff'), align: ['left', 'center', 'right'].includes(o.align) ? o.align : 'left' });
    else if (o.type === 'box') Object.assign(it, { color: color(o.color, '#000000'), opacity: num(o.opacity, 0, 100, 100) });
    else if (o.type === 'image') { const src = String(o.src || '').trim(); if (!uploadJpeg(src)) fail(400, 'Upload the photo again (JPG or PNG)'); Object.assign(it, { src, fit: o.fit === 'contain' ? 'contain' : 'cover' }); }
    return it;
  });
}
const printImages = (design) => { const out = {}; for (const it of (design && design.mode === 'custom' && design.items) || []) if (it.type === 'image' && !it.hidden && !out[it.src]) { const j = uploadJpeg(it.src); if (j) out[it.src] = j; } return out; };
function printDesign(b) {
  const d = b && typeof b === 'object' ? b : {};
  const bgImage = String(d.bgImage || '').trim();
  if (bgImage && !uploadJpeg(bgImage)) fail(400, 'Upload the background graphic again (JPG or PNG)');
  const color = (v, def, name) => { if (v == null || v === '') return def; if (!hexOk(v)) fail(400, `${name} must be a colour like #1b1f2a`); return String(v).toLowerCase(); };
  const showIn = d.show && typeof d.show === 'object' ? d.show : {};
  const show = {}; for (const k of PRINT_FIELDS) show[k] = showIn[k] !== false;
  const shade = Number(d.bgShade);
  return {
    mode: d.mode === 'custom' ? 'custom' : 'simple', items: printItems(d.items),
    bgImage, bgShade: Number.isFinite(shade) ? Math.max(0, Math.min(80, Math.round(shade))) : 45,
    mainColor: color(d.mainColor, '#1b1f2a', 'Ticket colour'), textColor: color(d.textColor, '#ffffff', 'Text colour'), accent: color(d.accent, '#eb742a', 'Highlight colour'),
    stubColor: color(d.stubColor, '#ffffff', 'Stub colour'), stubText: color(d.stubText, '#1b1f2a', 'Stub text colour'),
    promoter: str(d.promoter, { name: 'Promotion name', max: 60 }), extra: str(d.extra, { name: 'Extra line', max: 80 }), show,
  };
}
const printEvents = (user) => db.events.filter((e) => (e.organizerId === user.id || user.role === 'admin') && e.status !== 'cancelled' && new Date(e.endsAt).getTime() > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
const tierLeft = (t) => Math.max(0, t.quantity - t.sold);
/** Tickets of a type that can still be issued anywhere (online, printed, POS): its quantity, and free seats when it takes a seat. */
const tierAvail = (ev, t) => Math.max(0, Math.min(tierLeft(t), seatCapFor(ev, t, db.orders)));
function printLines(ev, list, s) {
  if (!Array.isArray(list)) fail(400, 'Choose how many tickets you need');
  const lines = [];
  for (const it of list.slice(0, 30)) {
    const qty = Number(it && it.qty);
    if (!qty) continue;
    if (!Number.isInteger(qty) || qty < 0) fail(400, 'Ticket quantities must be whole numbers');
    const tier = ev.tiers.find((t) => t.id === it.tierId && !t.deleted && !t.cancelled) || fail(400, 'Choose one of this event\'s ticket types');
    if (lines.some((l) => l.tierId === tier.id)) fail(400, 'Each ticket type can only be listed once');
    if (qty > tierAvail(ev, tier)) fail(409, `Only ${tierAvail(ev, tier)} "${tier.name}" tickets are left. ${tierSeated(ev, tier.id) && tierAvail(ev, tier) < tierLeft(tier) ? 'Add seats for it on your seat map first.' : 'Raise its quantity in your event first.'}`);
    // seated tickets print the seat from the seat map, so they are not numbered by hand
    const seatLabel = tierSeated(ev, tier.id) ? '' : str(it.seatLabel, { name: 'Numbering label', max: 20 });
    const start = seatLabel ? Number(it.seatStart || 1) : 1;
    if (seatLabel && (!Number.isInteger(start) || start < 0 || start > 99999)) fail(400, 'The first number must be a whole number');
    let price = tier.price;
    if (it.price !== undefined && it.price !== null && it.price !== '') {
      const p = Number(it.price);
      if (!Number.isFinite(p) || p < 0 || p > 100000) fail(400, `Enter a price of 0 or more for "${tier.name}"`);
      price = round2(p);
    }
    lines.push({ tierId: tier.id, tierName: tier.name, price, qty, seatLabel, seatStart: start });
  }
  const total = lines.reduce((a, l) => a + l.qty, 0);
  if (!total) fail(400, 'Choose how many tickets you need');
  if (total < s.minQty) fail(400, `The smallest order is ${s.minQty} printed tickets`);
  if (total > s.maxQty) fail(400, `The biggest order is ${s.maxQty} printed tickets. Send us a message for more.`);
  return lines;
}
function printFulfil(b, s) {
  const f = b && typeof b === 'object' ? b : {};
  const method = f.method === 'delivery' ? 'delivery' : 'pickup';
  if (method === 'delivery' && !s.delivery) fail(400, 'Delivery is not available. Please choose pickup.');
  if (method === 'pickup' && !s.pickup) fail(400, 'Pickup is not available. Please choose delivery.');
  const name = str(f.name, { name: 'Contact name', max: 80, required: true });
  const phone = str(f.phone, { name: 'Phone', max: 30, required: true });
  const address = str(f.address, { name: 'Delivery address', max: 300, required: method === 'delivery' });
  const note = str(f.note, { name: 'Note', max: 500 });
  return { method, name, phone, address: method === 'delivery' ? address : '', note };
}
const printRef = (po) => 'PRT-' + po.id.slice(-6).toUpperCase();
/** Tickets for the PDF: every printed ticket in order, numbered 1…n, with its table/seat label. */
function printTicketsOf(po) {
  const o = po.orderId && db.orders.find((x) => x.id === po.orderId);
  return o ? o.tickets.map((t) => ({ code: t.code, no: t.printNo, tierName: t.tierName, price: t.price, seat: t.seat || '' })) : [];
}
function printSample(lines) {
  const out = []; let no = 1;
  for (const l of lines) for (let i = 0; i < l.qty && out.length < 10; i++) out.push({ code: 'TJ-' + (0x5A3F00 + no).toString(16).toUpperCase().padStart(8, '0'), no: no++, tierName: l.tierName, price: l.price, seat: l.seatLabel ? `${l.seatLabel} ${l.seatStart + i}` : '' });
  return out;
}
// Ticket numbers across batches: the printed tickets of one event can continue the numbering (No. 51, 52 …) or start
// again at No. 1. QR codes are always new and never repeat, whichever is chosen.
/** Earlier printed batches of the same event (tickets created before this request's; cancelled ones don't count). */
function printBatchesBefore(po) {
  let batches = 0, count = 0, last = 0;
  for (const p of db.printOrders || []) {
    if (p.id === po.id || p.eventId !== po.eventId || !p.orderId) continue;
    if (po.orderId && (p.issuedSeq || 0) >= (po.issuedSeq || 0)) continue;
    const o = db.orders.find((x) => x.id === p.orderId);
    if (!o || o.status === 'refunded') continue;
    batches++; count += o.tickets.length;
    for (const t of o.tickets) if ((t.printNo || 0) > last) last = t.printNo;
  }
  return { batches, count, last };
}
/** Numbers this request's tickets: 'continue' after the earlier batches, or 'restart' at 1. */
function printNumber(po, mode) {
  const o = po.orderId && db.orders.find((x) => x.id === po.orderId);
  if (!o) return;
  let no = mode === 'restart' ? 1 : printBatchesBefore(po).last + 1;
  for (const t of o.tickets) {
    t.printNo = no;
    if (/^Printed ticket #\d+/.test(t.holderName || '')) t.holderName = `Printed ticket #${no}${t.seat ? ' · ' + t.seat : ''}`;
    no++;
  }
  po.numbering = mode === 'restart' ? 'restart' : 'continue';
}
function printNumberingOut(po) {
  const prev = printBatchesBefore(po);
  const o = po.orderId && db.orders.find((x) => x.id === po.orderId);
  const t = o ? o.tickets : [];
  return { prevBatches: prev.batches, prevCount: prev.count, prevLast: prev.last, first: t.length ? t[0].printNo : null, last: t.length ? t[t.length - 1].printNo : null, mode: po.numbering || null, set: !!po.numberingSet };
}
const printNumMode = (v) => (v === 'restart' || v === 'continue' ? v : null);
function printOut(po, admin = false) {
  const ev = db.events.find((e) => e.id === po.eventId);
  const org = db.users.find((u) => u.id === po.orgId);
  return { id: po.id, ref: printRef(po), eventId: po.eventId, eventTitle: ev ? ev.title : '(deleted event)', eventStartsAt: ev ? ev.startsAt : null, status: po.status, lines: po.lines, design: po.design, fulfil: po.fulfil,
    price: po.price, createdAt: po.createdAt, paidAt: po.paidAt || null, issued: !!po.orderId, free: !!po.free, waived: !!po.waived, statusLog: po.statusLog || [], payUrl: '', numbering: printNumberingOut(po),
    ...(admin ? { orgName: org ? org.organization || org.name : '', orgEmail: org ? org.email : '', adminNote: po.adminNote || '' } : {}) };
}
/** Payment received: create the real tickets (once). numbering: 'continue' | 'restart' | null (not asked: continue) */
function printIssue(po, by, numbering) {
  if (po.orderId) return;
  const ev = db.events.find((e) => e.id === po.eventId) || fail(409, 'The event for this request was deleted');
  for (const l of po.lines) { const t = ev.tiers.find((x) => x.id === l.tierId); if (!t) fail(409, `Ticket type "${l.tierName}" no longer exists`); if (l.qty > tierAvail(ev, t)) fail(409, `Only ${tierAvail(ev, t)} "${t.name}" tickets are left. Raise its quantity first.`); }
  // seated ticket types get real seats from the seat map (best free seats first), so online buyers can't take them too
  const printSeats = assignSeats(ev, db.orders, po.lines.flatMap((l) => Array(l.qty).fill(l.tierId)), [], { strict: false, fail });
  let seatAt = 0;
  const used = new Set(db.orders.flatMap((o) => o.tickets.map((t) => t.code)));
  const code = () => { let c; do c = 'TJ-' + crypto.randomBytes(4).toString('hex').toUpperCase(); while (used.has(c)); used.add(c); return c; };
  const tickets = []; let no = 1;
  for (const l of po.lines) {
    const t = ev.tiers.find((x) => x.id === l.tierId);
    t.sold += l.qty; t.printed = (t.printed || 0) + l.qty;
    for (let i = 0; i < l.qty; i++) {
      const chart = printSeats[seatAt++];
      const seat = chart ? chart.seat : l.seatLabel ? `${l.seatLabel} ${l.seatStart + i}` : '';
      tickets.push({ code: code(), tierId: t.id, tierName: t.name, price: l.price ?? t.price, checkedIn: false, printNo: no, seat, ...(chart ? { seatId: chart.seatId } : {}), holderName: `Printed ticket #${no}${seat ? ' · ' + seat : ''}` });
      no++;
    }
  }
  const order = { id: newId('ord'), userId: null, eventId: ev.id, printed: true, printOrderId: po.id, comp: false, issuedBy: by || 'TicketJunkies',
    items: po.lines.map((l) => ({ tierId: l.tierId, tierName: l.tierName, price: 0, qty: l.qty })), tickets,
    buyerName: 'Printed tickets (' + printRef(po) + ')', buyerEmail: '', buyerPhone: '', subtotal: 0, fees: 0, total: 0,
    cardLast4: '', cardBrand: '', cardHolder: '', cardFingerprint: '', status: 'paid', key: crypto.randomBytes(12).toString('hex'), createdAt: new Date().toISOString() };
  db.orders.push(order);
  po.orderId = order.id;
  po.issuedSeq = db.printSeq = (db.printSeq || 0) + 1;
  printNumber(po, printNumMode(numbering) || 'continue');
  po.numberingSet = !!printNumMode(numbering);
}
const PRINT_LABEL = { awaiting_payment: 'Awaiting payment', paid: 'Paid', printing: 'Printing', ready: 'Ready', delivered: 'Delivered', cancelled: 'Cancelled' };
function printStatusMail(po) {
  if (po.free) return; // free batches are made by an admin: no emails to the organizer
  const org = db.users.find((u) => u.id === po.orgId);
  const ev = db.events.find((e) => e.id === po.eventId);
  if (!org || !ev) return;
  const ready = po.status === 'ready';
  const msg = { paid: po.waived ? 'Your printed tickets request was approved. Your tickets are now in line for printing.' : 'We received your payment. Your tickets are now in line for printing.', printing: 'Your tickets are being printed.',
    ready: po.fulfil.method === 'delivery' ? 'Your printed tickets are ready and on their way to you.' : `Your printed tickets are ready for pickup: ${printSettings().pickupPlace}`,
    delivered: 'Your printed tickets were delivered. Have a great event!', cancelled: 'Your printed tickets request was cancelled. Reply to this email if you have questions.' }[po.status];
  if (!msg) return;
  mail(org.email, `Printed tickets ${printRef(po)}: ${PRINT_LABEL[po.status]}`, {
    tag: 'organizer.printStatus', heading: ready ? 'Your printed tickets are ready 🎟️' : `Printed tickets: ${PRINT_LABEL[po.status]}`, preheader: msg,
    body: `<p>${h(msg)}</p>${detailTable([...evRows(ev), ['Request', h(printRef(po))], ['Tickets', po.lines.map((l) => `${l.qty} × ${h(l.tierName)} (${Number(l.price) > 0 ? money(l.price) : 'Free'} on the ticket)`).join('<br>')], ['Total', `<strong>${money(po.price.total)}</strong>`]])}`,
    cta: { label: 'See your request', url: `${site()}/#/print` },
  });
}
function printSetStatus(po, status, by, numbering) {
  if (!PRINT_STATUSES.includes(status)) fail(400, 'Choose a status');
  if (status === po.status) return false;
  if (po.status === 'cancelled') fail(409, 'This request was cancelled. Ask the organizer to send a new one.');
  if (status === 'awaiting_payment' && po.orderId) fail(409, 'The tickets for this request were already created, so it can\'t go back to Awaiting payment');
  if (status !== 'cancelled' && status !== 'awaiting_payment') { printIssue(po, by, numbering); if (!po.paidAt) po.paidAt = new Date().toISOString(); }
  if (status === 'cancelled' && po.orderId) {
    const o = db.orders.find((x) => x.id === po.orderId);
    if (o && o.tickets.some((t) => t.checkedIn)) fail(409, 'Some of these tickets were already scanned at the door, so the request can\'t be cancelled');
    if (o && o.status !== 'refunded') {
      const ev = db.events.find((e) => e.id === o.eventId);
      for (const it of o.items) { const t = ev && ev.tiers.find((x) => x.id === it.tierId); if (t) { t.sold = Math.max(0, t.sold - it.qty); t.printed = Math.max(0, (t.printed || 0) - it.qty); } }
      o.status = 'refunded'; o.refundedAt = new Date().toISOString();
    }
  }
  po.status = status;
  po.statusLog = [...(po.statusLog || []), { status, at: new Date().toISOString(), by: by || '' }].slice(-30);
  return true;
}
function printPdfSend(res, buf, name) {
  res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': buf.length, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  res.end(buf);
  return RAW_SENT;
}
const printFileName = (ev, suffix) => `TicketJunkies-printed-${String(ev.title || 'event').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}-${suffix}.pdf`;

route('GET', '/api/organizer/print', ({ req }) => {
  const user = requireOrganizer(req);
  const s = printSettings();
  return {
    settings: printPublicSettings(s), org: user.organization || user.name,
    orders: (db.printOrders ||= []).filter((p) => p.orgId === user.id && !p.free).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((p) => printOut(p)),
    events: printEvents(user).map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt, venue: e.venue, address: e.address, city: e.city, status: e.status,
      tiers: e.tiers.filter((t) => !t.deleted && !t.cancelled).map((t) => ({ id: t.id, name: t.name, price: t.price, left: tierAvail(e, t), seated: tierSeated(e, t.id) })),
      ...(user.role === 'admin' ? { printed: (({ batches, count, last }) => ({ prevBatches: batches, prevCount: count, prevLast: last }))(printBatchesBefore({ id: '', eventId: e.id })),
        orgEmail: (db.users.find((u) => u.id === e.organizerId) || {}).email || '' } : {}) })),
    payment: 'invoice',
  };
});
// A one-page proof (sample codes, marked PROOF) of the design before ordering
route('POST', '/api/organizer/print/proof', ({ req, res, body }) => {
  const user = requireOrganizer(req);
  const ev = ownedEvent(user, String(body.eventId || ''));
  const design = printDesign(body.design);
  let lines;
  try { lines = printLines(ev, body.lines, { ...printSettings(), minQty: 1, maxQty: 1e9 }); }
  catch { const t = ev.tiers.find((x) => !x.deleted && !x.cancelled); lines = t ? [{ tierId: t.id, tierName: t.name, price: t.price, qty: 10, seatLabel: '', seatStart: 1 }] : []; }
  const sample = printSample(lines);
  return printPdfSend(res, printSheetPdf(sample, ev, design, qrMatrix, uploadJpeg(design.bgImage), { images: printImages(design), proof: true, total: sample.length }), printFileName(ev, 'PROOF'));
});
route('POST', '/api/organizer/print', ({ req, body }) => {
  const user = requireOrganizer(req);
  const s = printSettings();
  if (!s.enabled) fail(403, 'Printed tickets are not available right now');
  const ev = ownedEvent(user, String(body.eventId || ''));
  if (ev.status === 'cancelled' || new Date(ev.endsAt).getTime() < Date.now()) fail(400, 'Choose an upcoming event');
  const lines = printLines(ev, body.lines, s);
  const design = printDesign(body.design);
  const fulfil = printFulfil(body.fulfil, s);
  const qty = lines.reduce((a, l) => a + l.qty, 0);
  const list = (db.printOrders ||= []);
  if (list.filter((p) => p.orgId === user.id && p.status === 'awaiting_payment').length >= 10) fail(429, 'You have 10 unpaid requests. Pay or cancel some first.');
  const po = { id: newId('prt'), orgId: user.id, eventId: ev.id, status: 'awaiting_payment', lines, design, fulfil, price: printPrice(qty, fulfil.method, s),
    orderId: null, paidAt: null, adminNote: '', createdAt: new Date().toISOString(), statusLog: [{ status: 'awaiting_payment', at: new Date().toISOString(), by: user.name }] };
  list.push(po);
  saveDb();
  mail(adminRecipients(), `[Admin] Printed tickets request ${printRef(po)}: ${qty} tickets for ${ev.title}`, {
    tag: 'admin.printRequest', heading: 'New printed tickets request',
    preheader: `${user.organization || user.name} asked for ${qty} printed tickets (${money(po.price.total)}).`,
    body: detailTable([...evRows(ev), ['Organizer', `${h(user.organization || user.name)}<br><span style="color:#6b7280;font-weight:400">${h(user.email)}</span>`], ['Tickets', lines.map((l) => `${l.qty} × ${h(l.tierName)}${l.seatLabel ? ` (${h(l.seatLabel)} ${l.seatStart}–${l.seatStart + l.qty - 1})` : ''}`).join('<br>')], ['Total', `<strong>${money(po.price.total)}</strong>`], ['Pickup or delivery', fulfil.method === 'delivery' ? `Delivery to ${h(fulfil.address)}` : 'Pickup'], ['Contact', `${h(fulfil.name)} · ${h(fulfil.phone)}`]]),
    cta: { label: 'Open Printed Tickets', url: `${site()}/#/admin/print` },
    footerNote: 'You receive this because you are a TicketJunkies administrator.',
  });
  return { order: printOut(po) };
});
route('POST', '/api/organizer/print/:id/cancel', ({ req, params }) => {
  const user = requireOrganizer(req);
  const po = (db.printOrders ||= []).find((p) => p.id === params.id && p.orgId === user.id) || fail(404, 'Request not found');
  if (po.status !== 'awaiting_payment') fail(409, 'Paid requests can only be cancelled by TicketJunkies. Send us a message.');
  printSetStatus(po, 'cancelled', user.name);
  saveDb();
  return { order: printOut(po) };
});
route('GET', '/api/admin/print', ({ req }) => {
  requireAdmin(req);
  const list = (db.printOrders ||= []).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const counts = {}; for (const st of PRINT_STATUSES) counts[st] = list.filter((p) => p.status === st).length;
  return { settings: printSettings(), orders: list.map((p) => printOut(p, true)), counts };
});
route('PUT', '/api/admin/print/settings', ({ req, body }) => {
  requireAdmin(req);
  const cur = printSettings();
  const num = (v, name, lo, hi) => { const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) fail(400, `${name} must be between ${lo} and ${hi}`); return n; };
  if ('enabled' in body) cur.enabled = !!body.enabled;
  if ('minQty' in body) cur.minQty = Math.round(num(body.minQty, 'Smallest order', 1, 100000));
  if ('maxQty' in body) cur.maxQty = Math.round(num(body.maxQty, 'Biggest order', 1, 100000));
  if (cur.maxQty < cur.minQty) fail(400, 'The biggest order must be at least the smallest order');
  if ('rates' in body) {
    if (!Array.isArray(body.rates) || !body.rates.length || body.rates.length > 20) fail(400, 'Add between 1 and 20 price steps');
    const rates = body.rates.map((r) => ({ from: Math.round(num(r && r.from, 'Quantity', 1, 100000)), each: round2(num(r && r.each, 'Price per ticket', 0, 1000)) })).sort((a, b) => a.from - b.from);
    if (new Set(rates.map((r) => r.from)).size !== rates.length) fail(400, 'Each price step needs a different quantity');
    cur.rates = rates;
  }
  if ('setupFee' in body) cur.setupFee = round2(num(body.setupFee, 'Setup fee', 0, 10000));
  if ('pickup' in body) cur.pickup = !!body.pickup;
  if ('delivery' in body) cur.delivery = !!body.delivery;
  if (!cur.pickup && !cur.delivery) fail(400, 'Keep pickup or delivery switched on');
  if ('deliveryFee' in body) cur.deliveryFee = round2(num(body.deliveryFee, 'Delivery fee', 0, 10000));
  if ('pickupPlace' in body) cur.pickupPlace = str(body.pickupPlace, { name: 'Pickup place', max: 200 });
  if ('deliveryNote' in body) cur.deliveryNote = str(body.deliveryNote, { name: 'Delivery note', max: 200 });
  if ('turnaround' in body) cur.turnaround = str(body.turnaround, { name: 'Printing time', max: 120 });
  db.settings.printTickets = cur;
  saveDb();
  return { settings: printSettings() };
});
// Free batch (admin): printed tickets for any event at no charge. The tickets are created at once; no payment, no smallest order.
route('GET', '/api/admin/print/free', ({ req }) => {
  requireAdmin(req);
  const s = printSettings();
  const events = db.events.filter((e) => e.status !== 'cancelled' && new Date(e.endsAt).getTime() > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((e) => {
    const o = db.users.find((u) => u.id === e.organizerId);
    const pr = printBatchesBefore({ id: '', eventId: e.id });
    return { id: e.id, title: e.title, startsAt: e.startsAt, venue: e.venue, address: e.address, city: e.city, status: e.status, orgName: e.organizerName || (o ? o.organization || o.name : ''),
      printed: { prevBatches: pr.batches, prevCount: pr.count, prevLast: pr.last },
      tiers: e.tiers.filter((t) => !t.deleted && !t.cancelled).map((t) => ({ id: t.id, name: t.name, price: t.price, left: tierAvail(e, t), seated: tierSeated(e, t.id) })) };
  });
  return { settings: { ...printPublicSettings(s), enabled: true }, org: '', orders: [], events, payment: 'free' };
});
// Admin, Printed Tickets page: create the tickets straight away with payment bypassed (no minimum, no emails), then download / email / print
route('POST', '/api/admin/print/direct', ({ req, body }) => {
  const admin = requireAdmin(req);
  const ev = db.events.find((e) => e.id === String(body.eventId || '')) || fail(404, 'Event not found');
  if (ev.status === 'cancelled') fail(400, 'This event is cancelled');
  const s = printSettings();
  const lines = printLines(ev, body.lines, { ...s, minQty: 1, maxQty: 100000 });
  const design = printDesign(body.design);
  const qty = lines.reduce((a, l) => a + l.qty, 0);
  const now = new Date().toISOString();
  const po = { id: newId('prt'), orgId: admin.id, eventId: ev.id, status: 'awaiting_payment', lines, design,
    fulfil: { method: 'pickup', name: admin.name, phone: '', address: '', note: 'Made by an admin on the Printed Tickets page (payment bypassed)' },
    price: printPrice(qty, 'pickup', s), orderId: null, paidAt: null, adminNote: '', createdAt: now, statusLog: [{ status: 'awaiting_payment', at: now, by: admin.name }] };
  printSetStatus(po, 'paid', `${admin.name} (payment waived)`, body.numbering); // creates the tickets
  po.waived = true;
  (db.printOrders ||= []).push(po);
  saveDb();
  return { order: printOut(po, true) };
});
// Admin: email the print file (PDF attached) to up to 5 addresses
route('POST', '/api/admin/print/:id/email', ({ req, params, body }) => {
  requireAdmin(req);
  const po = (db.printOrders ||= []).find((p) => p.id === params.id) || fail(404, 'Request not found');
  const ev = db.events.find((e) => e.id === po.eventId) || fail(404, 'The event was deleted');
  const to = [...new Set(String((body && body.to) || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  if (!to.length) fail(400, 'Type an email address');
  if (to.length > 5) fail(400, 'Send to 5 email addresses or fewer');
  const bad = to.find((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)); if (bad) fail(400, `"${bad}" is not an email address`);
  const tickets = printTicketsOf(po);
  if (!tickets.length) fail(409, 'The tickets for this request are not created yet');
  const pdf = printSheetPdf(tickets, ev, po.design, qrMatrix, uploadJpeg(po.design.bgImage), { images: printImages(po.design), ref: printRef(po), total: tickets.length });
  if (pdf.length > 20 * 1024 * 1024) fail(413, `The print file is too big to email (${(pdf.length / 1048576).toFixed(1)} MB). Download it instead.`);
  const nums = tickets[0].no && tickets[tickets.length - 1].no ? ` (No. ${String(tickets[0].no).padStart(4, '0')}–${String(tickets[tickets.length - 1].no).padStart(4, '0')})` : '';
  mail(to, `Printed tickets ${printRef(po)}: ${tickets.length} tickets for ${ev.title}`, {
    tag: 'print.email', heading: 'Your printed tickets', preheader: `The print file for ${tickets.length} tickets${nums} is attached.`,
    body: `<p>The print file for <strong>${tickets.length} tickets</strong>${h(nums)} for <strong>${h(ev.title)}</strong> is attached (${h(printFileName(ev, printRef(po)))}).</p><p>Print it on Letter paper at 100% (actual size), 10 tickets per page, and cut along the black lines. Every ticket has its own QR code that scans once at the door.</p>`,
    attachments: [{ filename: printFileName(ev, printRef(po)), content: pdf }] });
  return { ok: true, to, size: pdf.length };
});
route('POST', '/api/admin/print/free', ({ req, body }) => {
  const admin = requireAdmin(req);
  const ev = db.events.find((e) => e.id === String(body.eventId || '')) || fail(404, 'Event not found');
  if (ev.status === 'cancelled') fail(400, 'This event is cancelled');
  const lines = printLines(ev, body.lines, { ...printSettings(), minQty: 1, maxQty: 100000 });
  const design = printDesign(body.design);
  const qty = lines.reduce((a, l) => a + l.qty, 0);
  const now = new Date().toISOString();
  const po = { id: newId('prt'), orgId: ev.organizerId, eventId: ev.id, status: 'awaiting_payment', free: true, lines, design,
    fulfil: { method: 'pickup', name: admin.name, phone: '', address: '', note: 'Free batch made in the Admin Panel' },
    price: { qty, each: 0, tickets: 0, setup: 0, delivery: 0, total: 0 }, orderId: null, paidAt: null, adminNote: '', createdAt: now, statusLog: [{ status: 'awaiting_payment', at: now, by: admin.name }] };
  printSetStatus(po, 'paid', admin.name, body.numbering); // creates the tickets
  (db.printOrders ||= []).push(po);
  saveDb();
  return { order: printOut(po, true) };
});
route('PUT', '/api/admin/print/:id', ({ req, params, body }) => {
  const admin = requireAdmin(req);
  const po = (db.printOrders ||= []).find((p) => p.id === params.id) || fail(404, 'Request not found');
  if ('adminNote' in body) po.adminNote = str(body.adminNote, { name: 'Note', max: 1000 });
  const changed = 'status' in body ? printSetStatus(po, String(body.status), admin.name, body.numbering) : false;
  saveDb();
  if (changed) printStatusMail(po);
  return { order: printOut(po, true) };
});
// Part of the print file: pages A to B (10 tickets per page), for printing a big order in batches
route('GET', '/api/admin/print/:id/pages/:range', ({ req, res, params }) => {
  requireAdmin(req);
  const po = (db.printOrders ||= []).find((p) => p.id === params.id) || fail(404, 'Request not found');
  const ev = db.events.find((e) => e.id === po.eventId) || fail(404, 'The event was deleted');
  const all = printTicketsOf(po);
  if (!all.length) fail(409, 'Mark the request as paid first. The tickets are created when it is paid.');
  const m = /^(\d{1,5})-(\d{1,5})$/.exec(params.range) || fail(400, 'Choose the pages, like 1-10');
  const pagesN = Math.ceil(all.length / 10), a = Math.max(1, Number(m[1])), b = Math.min(pagesN, Number(m[2]));
  if (a > b) fail(400, `This print file has ${pagesN} pages`);
  const tickets = all.slice((a - 1) * 10, b * 10);
  return printPdfSend(res, printSheetPdf(tickets, ev, po.design, qrMatrix, uploadJpeg(po.design.bgImage), { images: printImages(po.design), ref: printRef(po), total: all.length, offset: (a - 1) * 10 }), printFileName(ev, `${printRef(po)}-pages-${a}-${b}`));
});
// Admin: create the tickets without payment (the request is marked "Payment waived"), then download them
route('POST', '/api/admin/print/:id/waive', ({ req, params, body }) => {
  const admin = requireAdmin(req);
  const po = (db.printOrders ||= []).find((p) => p.id === params.id) || fail(404, 'Request not found');
  if (po.status !== 'awaiting_payment') fail(409, `This request is already ${(PRINT_LABEL[po.status] || po.status).toLowerCase()}`);
  printSetStatus(po, 'paid', `${admin.name} (payment waived)`, body && body.numbering);
  po.waived = true;
  saveDb();
  printStatusMail(po);
  return { order: printOut(po, true) };
});
// Admin: number this request's tickets after the earlier batches ('continue') or from 1 ('restart'). Only before printing starts.
route('POST', '/api/admin/print/:id/numbering', ({ req, params, body }) => {
  requireAdmin(req);
  const po = (db.printOrders ||= []).find((p) => p.id === params.id) || fail(404, 'Request not found');
  if (!po.orderId) fail(409, 'The tickets for this request are not created yet');
  if (po.status !== 'paid') fail(409, `This request is already ${(PRINT_LABEL[po.status] || po.status).toLowerCase()}, so its ticket numbers can't change`);
  const mode = printNumMode(body && body.numbering) || fail(400, 'Choose to continue the numbering or start over');
  printNumber(po, mode);
  po.numberingSet = true;
  saveDb();
  return { order: printOut(po, true) };
});
// The print-ready file: every ticket with its own QR code, 10 per Letter page (admin only, after payment)
route('GET', '/api/admin/print/:id/pdf', ({ req, res, params }) => {
  requireAdmin(req);
  const po = (db.printOrders ||= []).find((p) => p.id === params.id) || fail(404, 'Request not found');
  const ev = db.events.find((e) => e.id === po.eventId) || fail(404, 'The event was deleted');
  const tickets = printTicketsOf(po);
  if (!tickets.length) fail(409, 'Mark the request as paid first. The tickets are created when it is paid.');
  return printPdfSend(res, printSheetPdf(tickets, ev, po.design, qrMatrix, uploadJpeg(po.design.bgImage), { images: printImages(po.design), ref: printRef(po), total: tickets.length }), printFileName(ev, printRef(po)));
});
route('GET', '/api/admin/print/:id/proof', ({ req, res, params }) => {
  requireAdmin(req);
  const po = (db.printOrders ||= []).find((p) => p.id === params.id) || fail(404, 'Request not found');
  const ev = db.events.find((e) => e.id === po.eventId) || fail(404, 'The event was deleted');
  const sample = printSample(po.lines);
  return printPdfSend(res, printSheetPdf(sample, ev, po.design, qrMatrix, uploadJpeg(po.design.bgImage), { images: printImages(po.design), proof: true, total: sample.length }), printFileName(ev, 'PROOF'));
});

route('POST', '/api/upload', ({ req, body }) => {
  requireOrganizer(req);
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.dataUrl || ''));
  if (!m) fail(400, 'Upload a PNG, JPG, WEBP or GIF image');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 5 * 1024 * 1024) fail(413, 'Image must be 5MB or smaller');
  if (!imageBytesOk(buf, m[1])) fail(400, "That file isn't a real image. Please upload a PNG, JPG, WEBP or GIF.");
  const name = `${crypto.randomBytes(10).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(UPLOADS, name), buf);
  return { url: `/uploads/${name}` };
});

// ---------- editable forms (Admin Panel → Forms) ----------
const FORM_DEFS = {"payout":{"name":"Payout request","where":"Organizer Dashboard → Request a payout","link":"#/payouts","title":"Request a payout","intro":"Fill in the form and we'll review your request. Fields marked * are required.","button":"Send payout request","fields":[{"k":"firstName","type":"text","label":"First name","width":"half","required":true,"max":60},{"k":"lastName","type":"text","label":"Last name","width":"half","required":true,"max":60},{"k":"email","type":"email","label":"Email address","width":"full","required":true,"lock":true,"max":160},{"k":"idFile","type":"file","label":"Government ID","width":"full","required":true,"help":"Passport, driver's licence or national ID card. PDF, JPG, PNG, WEBP or HEIC, up to 5MB. Only TicketJunkies admins can see it."},{"k":"amount","type":"number","label":"Payout amount","width":"full","required":true,"lock":true,"placeholder":"0.00"},{"k":"description","type":"textarea","label":"Description","width":"full","required":false,"max":1000}]},"contactOrganizer":{"name":"Contact organizer","where":"Event page → Organizers → Contact organizer","title":"Contact organizer","intro":"Have a question or concern about this event? Send the organizer a message and they'll reply to your email.","button":"Send message","fields":[{"k":"name","type":"text","label":"Your name","width":"half","required":true,"max":100},{"k":"email","type":"email","label":"Your email","width":"half","required":true,"lock":true,"max":160},{"k":"phone","type":"tel","label":"Phone","width":"full","required":false,"max":30},{"k":"message","type":"textarea","label":"Message","width":"full","required":true,"lock":true,"max":2000,"placeholder":"Write your question or concern…"}]},"newOrganizer":{"name":"New organizer","where":"Create event form → + Create new organizer","link":"#/create","title":"New organizer","intro":"","button":"Save organizer","fields":[{"k":"firstName","type":"text","label":"First name","width":"half","required":true,"lock":true,"max":50},{"k":"lastName","type":"text","label":"Last name","width":"half","required":true,"lock":true,"max":50},{"k":"phone","type":"tel","label":"Phone number","width":"half","required":true,"max":30,"placeholder":"242-555-1234"},{"k":"email","type":"email","label":"Email address","width":"half","required":true,"max":160},{"k":"logoUrl","type":"logo","label":"Logo","width":"full","required":true,"help":"PNG, JPG or WEBP, up to 5MB. Square logos look best."},{"k":"description","type":"textarea","label":"Description","width":"full","required":true,"max":600,"placeholder":"A sentence or two about this organizer"}]}};
const FORM_CUSTOM_TYPES = ["text","textarea","email","tel","number","date","select","checkbox"];
const fStr = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
/** A form's fields as shown on the site: the defaults, with the admin's changes and added fields/sections. */
function formConfig(key) {
  const def = FORM_DEFS[key];
  if (!def) return null;
  const saved = (db.settings.forms || {})[key] || {};
  const core = (f, s = {}) => {
    const o = { ...f, core: true, lock: !!f.lock };
    if (s.label) o.label = s.label;
    for (const k of ['placeholder', 'help']) if (typeof s[k] === 'string') o[k] = s[k];
    if (s.width === 'full' || s.width === 'half') o.width = s.width;
    if (!f.lock) { if (typeof s.required === 'boolean') o.required = s.required; o.hidden = !!s.hidden; } else { o.required = true; o.hidden = false; }
    if (f.type === 'select' && Array.isArray(s.options) && s.options.length) o.options = s.options;
    return o;
  };
  let fields;
  if (Array.isArray(saved.fields)) {
    fields = [];
    for (const s of saved.fields) {
      const f = def.fields.find((x) => x.k === s.k);
      if (f) fields.push(core(f, s));
      else if (/^[cs]_[a-z0-9]{4,16}$/.test(s.k || '')) fields.push({ ...s, core: false, lock: false });
    }
    def.fields.forEach((f, i) => { if (!fields.some((x) => x.k === f.k)) fields.splice(Math.min(i, fields.length), 0, core(f)); });
  } else fields = def.fields.map((f) => core(f));
  return { key, name: def.name, where: def.where, link: def.link || '', title: saved.title || def.title, intro: typeof saved.intro === 'string' ? saved.intro : def.intro, button: saved.button || def.button, fields };
}
const formsPublic = () => Object.fromEntries(Object.keys(FORM_DEFS).map((k) => [k, formConfig(k)]));
function cleanForm(key, b) {
  const def = FORM_DEFS[key];
  const out = { title: fStr(b.title, 80), intro: fStr(b.intro, 500), button: fStr(b.button, 40), fields: [] };
  const list = Array.isArray(b.fields) ? b.fields : [];
  if (list.length > 40) fail(400, 'A form can have at most 40 fields and sections');
  const seen = new Set();
  for (const x of list) {
    const k = String(x?.k || '');
    if (seen.has(k)) continue;
    const f = def.fields.find((d) => d.k === k);
    const isCustom = /^c_[a-z0-9]{4,16}$/.test(k), isSection = /^s_[a-z0-9]{4,16}$/.test(k);
    if (!f && !isCustom && !isSection) continue;
    seen.add(k);
    if (isSection) { out.fields.push({ k, type: 'section', label: fStr(x.label, 100), help: fStr(x.help, 300) }); continue; }
    const item = { k, label: fStr(x.label, 80), placeholder: fStr(x.placeholder, 120), help: fStr(x.help, 300), width: x.width === 'half' ? 'half' : 'full', required: !!x.required, hidden: !!x.hidden };
    if (f) {
      if (f.type === 'select') {
        const opts = [...new Set((Array.isArray(x.options) ? x.options : []).map((o) => fStr(o, 80)).filter(Boolean))].slice(0, 30);
        if (opts.length) item.options = opts;
      }
    } else {
      item.type = FORM_CUSTOM_TYPES.includes(x.type) ? x.type : 'text';
      if (!item.label) fail(400, 'Every field you add needs a label');
      if (item.type === 'select') {
        item.options = [...new Set((Array.isArray(x.options) ? x.options : []).map((o) => fStr(o, 80)).filter(Boolean))].slice(0, 30);
        if (!item.options.length) fail(400, `Add at least one choice for "${item.label}"`);
      }
    }
    out.fields.push(item);
  }
  return out;
}
/** Server-side checks for a form submission: which built-in fields are required, plus the admin's added fields (validated). */
function formCheck(key, body) {
  const cfg = formConfig(key);
  const by = Object.fromEntries(cfg.fields.map((f) => [f.k, f]));
  const shown = (k) => !!by[k] && !by[k].hidden;
  const need = (k) => shown(k) && !!by[k].required;
  const label = (k) => (by[k] && by[k].label) || k;
  const extra = body && typeof body.extra === 'object' && body.extra ? body.extra : {};
  const extras = [];
  for (const f of cfg.fields) {
    if (f.core || f.type === 'section' || f.hidden) continue;
    const raw = extra[f.k];
    let v;
    if (f.type === 'checkbox') v = raw === true || raw === 'on' || raw === 'true' || raw === 'yes' ? 'Yes' : '';
    else v = fStr(raw, f.type === 'textarea' ? 2000 : 500);
    if (!v) { if (f.required) fail(400, f.type === 'checkbox' ? `Please tick "${f.label}"` : `${f.label} is required`); continue; }
    if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail(400, `${f.label}: enter a valid email address`);
    if (f.type === 'number' && !Number.isFinite(Number(v))) fail(400, `${f.label}: enter a number`);
    if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail(400, `${f.label}: pick a date`);
    if (f.type === 'select' && !(f.options || []).includes(v)) fail(400, `${f.label}: pick one of the choices`);
    extras.push([f.label, v]);
  }
  return { cfg, shown, need, label, extras };
}
route('GET', '/api/admin/forms', ({ req }) => { requireAdmin(req); return { forms: formsPublic(), types: FORM_CUSTOM_TYPES }; });
route('PUT', '/api/admin/forms', ({ req, body }) => {
  requireAdmin(req);
  const key = String(body.key || '');
  if (!FORM_DEFS[key]) fail(404, 'Form not found');
  db.settings.forms ||= {};
  if (body.reset) delete db.settings.forms[key];
  else db.settings.forms[key] = cleanForm(key, body.form || {});
  saveDb();
  return { form: formConfig(key), forms: formsPublic() };
});

// ---------- contact an event's organizer (form on the site, emailed to the organizer, Reply-To = the visitor) ----------
route('POST', '/api/events/:id/contact-organizer', ({ req, params, body }) => {
  const ev = db.events.find((e) => e.id === params.id);
  if (!ev || ev.status !== 'published') fail(404, 'Event not found');
  if (String(body.website || '').trim()) return { ok: true };   // spam bot filled the hidden field
  const F = formCheck('contactOrganizer', body);
  const name = F.shown('name') ? str(body.name, { name: F.label('name'), max: 100, required: F.need('name') }) : '';
  const email = str(body.email, { name: F.label('email'), max: 160, required: true }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address');
  const phone = F.shown('phone') ? str(body.phone, { name: F.label('phone'), max: 30, required: F.need('phone') }) : '';
  const message = str(body.message, { name: F.label('message'), max: 2000, required: true });
  if (message.length < 5) fail(400, 'Please write a little more in your message');
  const list = organizerProfiles(ev);
  const o = list[Math.max(0, Math.min(list.length - 1, Number(body.o) || 0))];
  if (!o) fail(404, 'Organizer not found');
  const owner = db.users.find((u) => u.id === ev.organizerId);
  const to = o.email || (owner && owner.email);
  if (!to) fail(400, "This organizer can't be contacted online yet.");
  const who = name || email;
  mail(to, `Question about ${ev.title} from ${who}`, {
    tag: 'organizer.contact', heading: 'New message about your event',
    preheader: `${who} sent you a message about ${ev.title}.`,
    body: `<p>Someone on TicketJunkies.com sent a message to <strong>${h(o.name)}</strong>. Reply to this email to answer them directly.</p>`
      + detailTable([name && ['From', h(name)], ['Email', `<a href="mailto:${h(email)}">${h(email)}</a>`], phone && ['Phone', h(phone)], ...F.extras.map(([l, v]) => [h(l), h(v)]), ['Event', `<strong>${h(ev.title)}</strong><br>${h(when(ev.startsAt))}`]])
      + `<p style="margin-top:16px;white-space:pre-wrap;padding:14px;border-radius:10px;background:#f2f4f8">${h(message)}</p>`,
    cta: { label: 'View event', url: `${site()}${eventPath(ev).startsWith('/') ? eventPath(ev) : '/' + eventPath(ev)}` },
    footerNote: 'Sent with the Contact organizer form on TicketJunkies.com.',
    replyTo: name ? `${name.replace(/[<>",\r\n]/g, '')} <${email}>` : email,
  });
  return { ok: true };
});

// ---------- payout requests (organizers) ----------
const PAYOUT_DIR = path.join(DATA_DIR, 'payout-ids');   // private: never served as a public file
const PAYOUT_STATUS = ['pending', 'paid', 'declined'];
const ID_TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic' };
function idFileKind(buf) {
  if (buf.length > 5 && buf.slice(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  for (const k of ['jpg', 'png', 'webp']) if (imageBytesOk(buf, k)) return k;
  if (buf.length > 12 && buf.slice(4, 8).toString('latin1') === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1|heif)$/.test(buf.slice(8, 12).toString('latin1'))) return 'heic';
  return null;
}
const payoutView = (p) => ({ id: p.id, firstName: p.firstName, lastName: p.lastName, email: p.email, amount: p.amount, description: p.description || '', extra: p.extra || [], status: p.status, createdAt: p.createdAt, updatedAt: p.updatedAt || null, idFileName: p.idFile ? p.idFile.name : '' });
const byNewest = (a, b) => String(b.createdAt).localeCompare(String(a.createdAt));
route('GET', '/api/payouts', ({ req }) => {
  const user = requireOrganizer(req);
  return { payouts: (db.payouts || []).filter((p) => p.userId === user.id).sort(byNewest).map(payoutView) };
});
route('POST', '/api/payouts', ({ req, body }) => {
  const user = requireOrganizer(req);
  const F = formCheck('payout', body);
  const firstName = F.shown('firstName') ? str(body.firstName, { name: F.label('firstName'), max: 60, required: F.need('firstName') }) : '';
  const lastName = F.shown('lastName') ? str(body.lastName, { name: F.label('lastName'), max: 60, required: F.need('lastName') }) : '';
  const email = str(body.email, { name: F.label('email'), max: 160, required: true }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address');
  const amount = Math.round(Number(body.amount) * 100) / 100;
  if (body.amount === '' || body.amount == null || !Number.isFinite(amount) || amount <= 0) fail(400, `Enter the ${F.label('amount').toLowerCase()}`);
  if (amount > 1000000) fail(400, 'The payout amount is too large');
  const description = F.shown('description') ? str(body.description, { name: F.label('description'), max: 1000, required: F.need('description') }) : '';
  let idFile = null;
  const f = F.shown('idFile') && body.idFile && typeof body.idFile === 'object' ? body.idFile : null;
  if (f || F.need('idFile')) {
    const m = /^data:[\w/+.-]*;base64,([A-Za-z0-9+/=]+)$/.exec(String((f && f.dataUrl) || ''));
    if (!m) fail(400, `Upload a copy of your ${F.label('idFile').toLowerCase()}`);
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > 5 * 1024 * 1024) fail(413, 'The file must be 5MB or smaller');
    const kind = idFileKind(buf);
    if (!kind) fail(400, 'Upload the file as a PDF, JPG, PNG, WEBP or HEIC');
    fs.mkdirSync(PAYOUT_DIR, { recursive: true });
    const stored = `${crypto.randomBytes(16).toString('hex')}.${kind}`;
    fs.writeFileSync(path.join(PAYOUT_DIR, stored), buf);
    const name = (String(f.name || '').replace(/[^\w .()-]/g, '_').trim().slice(0, 120)) || `government-id.${kind}`;
    idFile = { stored, name, kind, size: buf.length };
  }
  const p = { id: newId('pay'), userId: user.id, organization: user.organization || user.name, firstName, lastName, email, amount, description, extra: F.extras,
    idFile, status: 'pending', createdAt: new Date().toISOString() };
  (db.payouts ||= []).push(p); saveDb();
  Notify.payoutRequested(p);
  return { payout: payoutView(p) };
});
route('GET', '/api/admin/payouts', ({ req, query }) => {
  requireAdmin(req);
  const st = query.get('status') || '';
  return { payouts: (db.payouts || []).filter((p) => !st || p.status === st).sort(byNewest).map((p) => ({ ...payoutView(p), organization: p.organization || '', userId: p.userId })) };
});
route('POST', '/api/admin/payouts/:id/status', ({ req, params, body }) => {
  requireAdmin(req);
  const p = (db.payouts || []).find((x) => x.id === params.id) || fail(404, 'Payout request not found');
  if (!PAYOUT_STATUS.includes(body.status)) fail(400, 'Pick a status');
  p.status = body.status; p.updatedAt = new Date().toISOString(); saveDb();
  return { payout: payoutView(p) };
});
route('GET', '/api/admin/payouts/:id/file', ({ req, res, params }) => {
  requireAdmin(req);
  const p = (db.payouts || []).find((x) => x.id === params.id);
  const file = p && p.idFile ? path.join(PAYOUT_DIR, path.basename(p.idFile.stored)) : '';
  if (!file || !fs.existsSync(file)) fail(404, 'File not found');
  const buf = fs.readFileSync(file);
  res.writeHead(200, { 'Content-Type': ID_TYPES[p.idFile.kind] || 'application/octet-stream', 'Content-Length': buf.length, 'Content-Disposition': `inline; filename="${p.idFile.name.replace(/["\\]/g, '')}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(buf);
  return RAW_SENT;
});

// ---------- administrator ----------
const ROLES = ['user', 'organizer', 'admin'];
const paidOrders = () => db.orders.filter((o) => o.status !== 'refunded' && !o.test);

function adminUser(u) {
  const orders = paidOrders().filter((o) => o.userId === u.id);
  return {
    ...publicUser(u), createdAt: u.createdAt, lastLoginAt: u.lastLoginAt || null, deleted: u.deleted || null,
    orders: orders.length,
    ticketsBought: orders.reduce((a, o) => a + o.tickets.length, 0),
    spent: round2(orders.reduce((a, o) => a + o.total, 0)),
    events: db.events.filter((e) => e.organizerId === u.id).length,
  };
}
function adminOrder(o) {
  const u = db.users.find((x) => x.id === o.userId);
  return { ...orderView(o), account: u ? { id: u.id, name: u.name, email: u.email } : null };
}
function adminEvent(e) {
  const p = db.users.find((u) => u.id === e.organizerId);
  return { ...publicEvent(e, null), organizerId: e.organizerId, organizerEmail: p?.email || '', stats: eventStats(e), createdAt: e.createdAt };
}
const killSessions = (userId, keepToken) => {
  for (const [t, s] of Object.entries(db.sessions)) if (s.userId === userId && t !== keepToken) delete db.sessions[t];
};
const activeAdmins = () => db.users.filter((u) => u.role === 'admin' && !u.suspended);

route('GET', '/api/admin/stats', ({ req }) => {
  requireAdmin(req);
  const paid = paidOrders();
  const now = Date.now();
  const sum = (k) => round2(paid.reduce((a, o) => a + (o[k] || 0), 0));
  const byRole = (r) => db.users.filter((u) => u.role === r).length;
  const live = db.users.filter((u) => u.role !== 'deleted');
  return {
    users: live.length, attendees: byRole('user'), organizers: byRole('organizer'), admins: byRole('admin'), deleted: byRole('deleted'),
    suspended: live.filter((u) => u.suspended).length,
    events: db.events.length,
    liveEvents: db.events.filter((e) => e.status === 'published' && new Date(e.endsAt).getTime() > now).length,
    orders: paid.length, refunds: db.orders.filter((o) => o.status === 'refunded' && !o.test).length,
    ticketsSold: paid.reduce((a, o) => a + o.tickets.length, 0),
    grossSales: round2(sum('subtotal') - sum('orgFees')), platformFees: round2(sum('fees') + sum('orgFees')), totalCollected: sum('total'),
    recentOrders: [...db.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8).map(adminOrder),
    recentUsers: [...live].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6).map(adminUser),
  };
});

route('GET', '/api/admin/users', ({ req, query }) => {
  requireAdmin(req);
  const q = (query.get('q') || '').toLowerCase().trim();
  const role = query.get('role') || '';
  const list = db.users
    .filter((u) => (role === 'deleted' ? u.role === 'deleted' : u.role !== 'deleted' && (!role || (role === 'suspended' ? u.suspended : u.role === role))))
    .filter((u) => !q || [u.name, u.email, u.organization].join(' ').toLowerCase().includes(q))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { users: list.map(adminUser) };
});

route('GET', '/api/admin/users/:id', ({ req, params }) => {
  requireAdmin(req);
  const u = db.users.find((x) => x.id === params.id) || fail(404, 'User not found');
  return {
    user: adminUser(u),
    orders: db.orders.filter((o) => o.userId === u.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(adminOrder),
    events: db.events.filter((e) => e.organizerId === u.id).map(adminEvent),
  };
});

route('POST', '/api/admin/users', ({ req, body }) => {
  requireAdmin(req);
  const name = str(body.name, { name: 'Name', max: 80, required: true });
  const email = str(body.email, { name: 'Email', max: 160, required: true }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address');
  if (db.users.some((u) => u.email === email)) fail(409, 'An account with this email already exists');
  const password = String(body.password || '');
  checkPassword(password);
  const role = ROLES.includes(body.role) ? body.role : 'user';
  const organization = str(body.organization, { name: 'Organizer name', max: 100 });
  const phone = normalizePhone(body.phone);
  if (phone === null) fail(400, 'Enter a valid mobile number');
  const user = { id: newId('usr'), name, email, phone, passwordHash: hashPassword(password), role, organization, suspended: false, createdAt: new Date().toISOString() };
  db.users.push(user);
  if (role === 'organizer') orgForUser(user, true);
  saveDb();
  if (role === 'organizer') sendOrgWelcome(user); // v3.0.11
  return { user: adminUser(user) };
});

route('PUT', '/api/admin/users/:id', ({ req, body, params }) => {
  const admin = requireAdmin(req);
  const u = db.users.find((x) => x.id === params.id) || fail(404, 'User not found');
  if (u.role === 'deleted') fail(409, 'This account was deleted. Its details are kept for your records and can\'t be edited.');
  const self = u.id === admin.id;
  const next = {
    name: body.name !== undefined ? str(body.name, { name: 'Name', max: 80, required: true }) : u.name,
    email: body.email !== undefined ? str(body.email, { name: 'Email', max: 160, required: true }).toLowerCase() : u.email,
    role: body.role !== undefined ? (ROLES.includes(body.role) ? body.role : fail(400, 'Invalid role')) : u.role,
    organization: body.organization !== undefined ? str(body.organization, { name: 'Organizer name', max: 100 }) : u.organization,
    suspended: body.suspended !== undefined ? !!body.suspended : !!u.suspended,
    phone: body.phone !== undefined ? normalizePhone(body.phone) : u.phone || '',
  };
  if (next.phone === null) fail(400, 'Enter a valid mobile number');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email)) fail(400, 'Enter a valid email address');
  if (db.users.some((x) => x.email === next.email && x.id !== u.id)) fail(409, 'Another account already uses this email');
  if (self && next.role !== 'admin') fail(400, "You can't remove your own administrator role");
  if (self && next.suspended) fail(400, "You can't suspend your own account");
  if (u.role === 'admin' && (next.role !== 'admin' || next.suspended) && activeAdmins().length <= 1) fail(400, 'At least one active administrator is required');
  if (body.password) {
    checkPassword(String(body.password), 'New password');
    u.passwordHash = hashPassword(String(body.password));
    killSessions(u.id, parseCookies(req).tj_session);
  }
  const becameOrg = u.role !== 'organizer' && next.role === 'organizer';
  Object.assign(u, next, { updatedAt: new Date().toISOString() });
  if (u.role === 'organizer') orgForUser(u, true);
  if (u.suspended) killSessions(u.id);
  saveDb();
  if (becameOrg && !u.suspended) sendOrgWelcome(u); // v3.0.11: welcome once when an admin makes someone an organizer
  return { user: adminUser(u) };
});

// v3.0.15: deleting an account (also accounts with orders or sales) removes the login and the organizer profile,
// but keeps all data for admins: the account moves to Admin → Users → Deleted accounts with its orders, tickets,
// events and sales. The person can't log in any more and their email is free to sign up again.
// Events with sales stay exactly as they are (tickets keep working; admins can assign them to another organizer).
// Upcoming events with no sales are taken offline (saved as drafts). Door Scanner staff logins are removed.
const DELETED_DOMAIN = '@deleted.invalid';
// v3.0.16: optional moveTo = another organizer / admin account that takes over their events (with orders, tickets and
// sales), coupons, email campaigns, door scanner staff, staff badges, printed-ticket orders and POS products / sales.
// Payout requests stay with the archived account (they hold the person's own name and ID).
function moveOrganizerData(u, to) {
  const n = { events: 0, coupons: 0, campaigns: 0, scanners: 0, badges: 0, prints: 0, posProducts: 0, posSales: 0 };
  const fromName = u.organization || u.name, toName = to.organization || to.name, now = new Date().toISOString();
  for (const e of db.events.filter((x) => x.organizerId === u.id)) {
    e.organizerId = to.id;
    const names = eventOrganizers(e);
    e.organizers = [...new Set(names.length ? names.map((x) => (norm(x) === norm(fromName) ? toName : x)) : [toName])];
    e.organizerName = e.organizers[0]; e.updatedAt = now; n.events++;
  }
  for (const c of db.coupons || []) if (c.ownerId === u.id) { c.ownerId = to.id; n.coupons++; }
  for (const c of db.campaigns || []) if (c.ownerId === u.id) { c.ownerId = to.id; n.campaigns++; }
  for (const s of db.scanners || []) if (s.orgId === u.id) { s.orgId = to.id; n.scanners++; }
  for (const b of db.badges || []) if (b.orgId === u.id) { b.orgId = to.id; n.badges++; }
  for (const p of db.printOrders || []) if (p.orgId === u.id) { p.orgId = to.id; n.prints++; }
  for (const p of db.posProducts || []) if (String(p.ownerId) === posOwnerKey(u)) { p.ownerId = posOwnerKey(to); n.posProducts++; }
  for (const s of db.posSales || []) if (String(s.ownerId) === posOwnerKey(u)) { s.ownerId = posOwnerKey(to); n.posSales++; }
  const first = db.events.find((x) => x.organizerId === to.id);
  if (first && n.events) syncDirectory(first, to);
  return n;
}
function moveTarget(u, toId) {
  if (!toId) return null;
  const to = db.users.find((x) => x.id === toId) || fail(400, 'Choose who gets their events and data');
  if (to.id === u.id) fail(400, 'Choose a different account to move their data to');
  if (to.role !== 'organizer' && to.role !== 'admin') fail(400, 'Data can only be moved to an organizer or administrator account');
  if (to.suspended) fail(400, 'That account is suspended');
  return to;
}
function deleteAccount(u, admin, moveToId = '') {
  if (u.id === admin.id) fail(400, "You can't delete your own account");
  if (u.role === 'deleted') fail(409, 'This account was already deleted');
  if (u.role === 'admin' && activeAdmins().filter((x) => x.id !== u.id).length < 1) fail(400, 'At least one active administrator is required');
  const to = moveTarget(u, moveToId);
  const moved = to ? moveOrganizerData(u, to) : null;
  const now = Date.now(), at = new Date().toISOString();
  const theirEvents = db.events.filter((e) => e.organizerId === u.id);
  const sold = new Set(db.orders.map((o) => o.eventId));
  let hidden = 0, kept = 0;
  for (const e of theirEvents) {
    if (sold.has(e.id)) { kept++; continue; }
    if (new Date(e.endsAt || e.startsAt).getTime() > now && e.status !== 'draft' && e.status !== 'cancelled') { e.statusBeforeDelete = e.status; e.status = 'draft'; e.updatedAt = at; hidden++; }
  }
  const profiles = (db.organizers || []).filter((o) => o.userId === u.id);
  for (const s of (db.scanners || []).filter((x) => x.orgId === u.id)) removeScannerAccount(s);
  db.organizers = (db.organizers || []).filter((o) => o.userId !== u.id);
  u.deleted = { at, by: admin.name, byId: admin.id, email: u.email, phone: u.phone || '', role: u.role, username: u.username || '',
    ...(to ? { movedTo: { id: to.id, name: to.organization || to.name, email: to.email }, moved } : {}),
    orders: db.orders.filter((o) => o.userId === u.id).length, events: theirEvents.length, eventsWithSales: kept, eventsTakenOffline: hidden,
    profiles: profiles.map((p) => JSON.parse(JSON.stringify(p))) };
  Object.assign(u, { role: 'deleted', suspended: true, email: `deleted-${u.id}${DELETED_DOMAIN}`, phone: '', username: '', passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')), updatedAt: at });
  delete u.loginKeep; delete u.loginClose;
  killSessions(u.id);
  saveDb();
  if (to && moved.events && to.email && to.id !== admin.id) {
    const msg = `${moved.events} event${moved.events === 1 ? '' : 's'} from ${u.deleted.profiles[0]?.name || u.organization || u.name} ${moved.events === 1 ? 'was' : 'were'} moved to your account by a TicketJunkies administrator, with their tickets and sales. You can now edit them, see sales and check guests in.`;
    mail(to.email, 'Events moved to your account', { tag: 'organizer.eventAssigned', heading: 'Events were moved to you', preheader: msg, body: `<p>${h(msg)}</p>`, cta: { label: 'Open dashboard', url: `${site()}/#/dashboard` } });
  }
  return { profiles: profiles.length, events: theirEvents.length, eventsWithSales: kept, eventsTakenOffline: hidden, movedTo: to ? { id: to.id, name: to.organization || to.name } : null, moved };
}
route('DELETE', '/api/admin/users/:id', ({ req, params, query }) => {
  const admin = requireAdmin(req);
  const u = db.users.find((x) => x.id === params.id) || fail(404, 'User not found');
  const r = deleteAccount(u, admin, query.get('moveTo') || '');
  return { ok: true, archived: true, organizerProfileDeleted: r.profiles > 0, eventsWithSales: r.eventsWithSales, eventsTakenOffline: r.eventsTakenOffline, movedTo: r.movedTo, moved: r.moved };
});

// Admin: assign an event (all dates of a recurring series) to a different organizer account
route('POST', '/api/admin/events/:id/assign', ({ req, body, params }) => {
  const admin = requireAdmin(req);
  const ev = db.events.find((e) => e.id === params.id) || fail(404, 'Event not found');
  const to = db.users.find((u) => u.id === body.organizerId) || fail(400, 'Choose an organizer');
  if (to.role !== 'organizer' && to.role !== 'admin') fail(400, 'Events can only be assigned to organizer or administrator accounts');
  if (to.suspended) fail(400, 'That account is suspended');
  const from = db.users.find((u) => u.id === ev.organizerId);
  if (to.id === ev.organizerId) fail(400, 'This event already belongs to that organizer');
  const fromName = from ? (from.organization || from.name) : '';
  const toName = to.organization || to.name;
  const list = ev.seriesId ? db.events.filter((e) => e.seriesId === ev.seriesId && e.organizerId === ev.organizerId) : [ev];
  const now = new Date().toISOString();
  for (const e of list) {
    e.organizerId = to.id;
    // the displayed organizer name follows the new owner when it showed the previous owner's name
    const names = eventOrganizers(e);
    const swapped = names.length ? names.map((n) => (norm(n) === norm(fromName) ? toName : n)) : [toName];
    e.organizers = [...new Set(swapped)];
    e.organizerName = e.organizers[0];
    e.updatedAt = now;
  }
  syncDirectory(list[0], to);
  saveDb();
  for (const [u, msg] of [[to, `"${ev.title}" was assigned to your account by a TicketJunkies administrator. You can now edit it, see sales and check guests in.`], [from, `"${ev.title}" was moved to another organizer by a TicketJunkies administrator.`]]) {
    if (u && u.email && u.id !== admin.id) mail(u.email, `Event ${u === to ? 'assigned to you' : 'moved'}: ${ev.title}`, { tag: 'organizer.eventAssigned', heading: u === to ? 'An event was assigned to you' : 'An event was moved', preheader: msg, body: `<p>${h(msg)}</p>`, cta: { label: 'Open dashboard', url: `${site()}/#/dashboard` } });
  }
  return { ok: true, moved: list.length, organizer: { id: to.id, name: toName } };
});

// Saved organizers & venues for the event form (organizers and admins)
route('GET', '/api/directory', ({ req }) => {
  requireOrganizer(req);
  const byName = (a, b) => a.name.localeCompare(b.name);
  return {
    organizers: (db.organizers || []).map((o) => ({ id: o.id, name: o.name })).sort(byName),
    venues: (db.venues || []).map((v) => ({ id: v.id, name: v.name, address: v.address, city: v.city, lat: v.lat, lng: v.lng, geoPrecision: v.geoPrecision })).sort(byName),
  };
});

// Organizers and admins add a new organizer, with all of its details, from the create event form.
route('POST', '/api/organizers', ({ req, body }) => {
  const user = requireOrganizer(req);
  const F = formCheck('newOrganizer', body);
  const firstName = str(body.firstName, { name: F.label('firstName'), max: 50, required: true });
  const lastName = str(body.lastName, { name: F.label('lastName'), max: 50, required: true });
  const rawPhone = F.shown('phone') ? str(body.phone, { name: F.label('phone'), max: 30, required: F.need('phone') }) : '';
  const phone = rawPhone ? normalizePhone(rawPhone) : '';
  if (rawPhone && !phone) fail(400, 'Enter a valid phone number');
  const email = F.shown('email') ? str(body.email, { name: F.label('email'), max: 160, required: F.need('email') }).toLowerCase() : '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address');
  const logoUrl = F.shown('logoUrl') ? cleanLogoUrl(body.logoUrl) : '';
  if (!logoUrl && F.need('logoUrl')) fail(400, `Upload the organizer ${F.label('logoUrl').toLowerCase()}`);
  const description = F.shown('description') ? str(body.description, { name: F.label('description'), max: 600, required: F.need('description') }) : '';
  const name = `${firstName} ${lastName}`.replace(/\s+/g, ' ');
  db.organizers ||= [];
  if (db.organizers.some((o) => norm(o.name) === norm(name))) fail(409, `An organizer named "${name}" already exists. Pick it from the list instead.`);
  const o = { id: newId('org'), name, firstName, lastName, email, phone, website: '', notes: '', logoUrl, description, extra: F.extras, userId: null, createdById: user.id, createdAt: new Date().toISOString() };
  db.organizers.push(o); saveDb();
  return { organizer: { id: o.id, name: o.name } };
});

const organizerView = (o) => {
  const evs = db.events.filter((e) => eventOrganizers(e).some((n) => norm(n) === norm(o.name)));
  const acct = o.userId ? db.users.find((u) => u.id === o.userId) : null;
  return { ...o, account: acct ? { id: acct.id, name: acct.name, email: acct.email } : null, events: evs.length,
    upcoming: evs.filter((e) => e.status === 'published' && new Date(e.endsAt) > new Date()).length,
    ticketsSold: evs.reduce((a, e) => a + e.tiers.reduce((x, t) => x + t.sold - (t.comped || 0), 0), 0) };
};
const venueView = (v) => {
  const evs = db.events.filter((e) => eventVenueNames(e).some((n) => norm(n) === norm(v.name)));
  return { ...v, events: evs.length, upcoming: evs.filter((e) => e.status === 'published' && new Date(e.endsAt) > new Date()).length };
};
function organizerInput(b) {
  const name = str(b.name, { name: 'Organizer name', max: 100, required: true });
  const email = str(b.email, { name: 'Email', max: 160 }).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address');
  const phone = b.phone ? normalizePhone(b.phone) : '';
  if (phone === null) fail(400, 'Enter a valid phone number');
  const website = str(b.website, { name: 'Website', max: 200 });
  const notes = str(b.notes, { name: 'Notes', max: 1000 });
  const logoUrl = cleanLogoUrl(b.logoUrl);
  const description = str(b.description, { name: 'Description', max: 600 });
  const userId = b.userId ? String(b.userId) : null;
  if (userId && !db.users.some((u) => u.id === userId)) fail(400, 'Linked account not found');
  return { name, email, phone: phone || '', website, notes, logoUrl, description, userId };
}
function venueInput(b) {
  const name = str(b.name, { name: 'Venue name', max: 120, required: true });
  const address = str(b.address, { name: 'Address', max: 200 });
  const city = str(b.city, { name: 'City', max: 80, required: true });
  const phone = b.phone ? normalizePhone(b.phone) : '';
  if (phone === null) fail(400, 'Enter a valid phone number');
  const capacity = b.capacity === '' || b.capacity == null ? null : Number(b.capacity);
  if (capacity != null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000000)) fail(400, 'Capacity must be a whole number');
  const notes = str(b.notes, { name: 'Notes', max: 1000 });
  return { name, address, city, phone: phone || '', capacity, notes, ...venueExtras(b) };
}
// Renaming in the directory also renames it on every event that uses it.
function renameOnEvents(kind, oldName, next) {
  let n = 0;
  for (const e of db.events) {
    if (kind === 'organizer') {
      const list = eventOrganizers(e);
      if (!list.some((x) => norm(x) === norm(oldName))) continue;
      e.organizers = cleanOrganizers(list.map((x) => (norm(x) === norm(oldName) ? next.name : x)));
      e.organizerName = joinNames(e.organizers); n++;
    } else {
      let hit = false;
      if (norm(e.venue) === norm(oldName)) {
        e.venue = next.name; e.address = next.address; e.city = next.city;
        if (validLatLng(next.lat, next.lng)) { e.lat = next.lat; e.lng = next.lng; e.geoPrecision = next.geoPrecision || 'pin'; }
        hit = true;
      }
      for (const x of e.extraVenues || []) if (norm(x.name) === norm(oldName)) { Object.assign(x, { name: next.name, address: next.address, city: next.city, lat: next.lat ?? null, lng: next.lng ?? null }); hit = true; }
      if (hit) n++;
    }
  }
  return n;
}
async function locateVenue(v) {
  if (validLatLng(v.lat, v.lng)) return;
  try {
    const hit = await withTimeout(geocodePlace({ venue: v.name, address: v.address, city: v.city, country: db.settings.maps.country }), 8000);
    if (hit) { v.lat = hit.lat; v.lng = hit.lng; v.geoPrecision = hit.precision; }
  } catch {}
}

// ---------- v3.0.8: Organizer carousel (home page) + public organizer page (#/org/<id>) ----------
// v3.0.32: every organizer shows by default (new organizers appear straight away, before their first event);
// organizers with upcoming events still come first. A saved "upcoming only" from before is switched over once.
const ORGCAR_DEF = { on: true, title: '🎤 Our Organizers', speed: 'normal', show: 'all', logosOnly: false, max: 20 };
function orgCarCfg() {
  const s = db.settings.orgCarousel;
  if (s && !s.v332) { if (s.show === 'upcoming') s.show = 'all'; s.v332 = true; saveDb(); }
  return { ...ORGCAR_DEF, ...(s || {}) };
}
const orgEventsOf = (o) => db.events.filter((e) => e.status === 'published' && eventOrganizers(e).some((n) => norm(n) === norm(o.name)));
function orgCarCard(o) {
  const now = Date.now();
  const evs = orgEventsOf(o);
  const up = evs.filter((e) => new Date(e.endsAt).getTime() > now).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  return { id: o.id, name: o.name, logoUrl: o.logoUrl || '', description: String(o.description || '').slice(0, 180), upcoming: up.length, events: evs.length, next: up[0] ? up[0].startsAt : null };
}
route('GET', '/api/organizers/carousel', () => {
  const c = orgCarCfg();
  if (!c.on) return { cfg: { on: false }, organizers: [] };
  let list = (db.organizers || []).filter((o) => !o.carouselHidden).map(orgCarCard);
  if (c.show === 'upcoming') list = list.filter((o) => o.upcoming > 0);
  else if (c.show === 'any') list = list.filter((o) => o.events > 0);
  if (c.logosOnly) list = list.filter((o) => o.logoUrl);
  list.sort((a, b) => b.upcoming - a.upcoming || (a.next && b.next ? new Date(a.next) - new Date(b.next) : 0) || a.name.localeCompare(b.name));
  return { cfg: { on: true, title: c.title, speed: c.speed }, organizers: list.slice(0, c.max) };
});
route('GET', '/api/organizers/:id', ({ req, params }) => {
  const o = (db.organizers || []).find((x) => x.id === params.id) || fail(404, 'Organizer not found');
  const viewer = currentUser(req); const now = Date.now();
  const evs = orgEventsOf(o);
  const upcoming = evs.filter((e) => new Date(e.endsAt).getTime() > now).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)).map((e) => publicEvent(e, viewer));
  const past = evs.filter((e) => new Date(e.endsAt).getTime() <= now).sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt)).slice(0, 60)
    .map((e) => ({ id: e.id, url: eventPath(e), title: e.title, category: e.category, description: e.description, startsAt: e.startsAt, endsAt: e.endsAt, venue: e.venue, city: e.city, imageUrl: e.imageUrl || '', sessionLabel: e.sessionLabel || '', organizers: eventOrganizers(e) }));
  return { organizer: { id: o.id, name: o.name, logoUrl: o.logoUrl || '', description: o.description || '', website: o.website || '', email: o.email || '', phone: o.phone || '', socials: o.socials || {} }, upcoming, past };
});
route('GET', '/api/admin/org-carousel', ({ req }) => { requireAdmin(req); return { cfg: orgCarCfg() }; });
route('PUT', '/api/admin/org-carousel', ({ req, body }) => {
  requireAdmin(req);
  const c = orgCarCfg();
  if (body.on !== undefined) c.on = !!body.on;
  if (body.title !== undefined) c.title = str(body.title, { name: 'Title', max: 80 }) || ORGCAR_DEF.title;
  if (body.speed !== undefined) c.speed = ['slow', 'normal', 'fast'].includes(body.speed) ? body.speed : 'normal';
  if (body.show !== undefined) c.show = ['upcoming', 'any', 'all'].includes(body.show) ? body.show : 'all';
  c.v332 = true;
  if (body.logosOnly !== undefined) c.logosOnly = !!body.logosOnly;
  if (body.max !== undefined) { const m = Math.round(Number(body.max)); if (!(m >= 3 && m <= 60)) fail(400, 'Show between 3 and 60 organizers'); c.max = m; }
  db.settings.orgCarousel = c; saveDb();
  return { cfg: c };
});
route('POST', '/api/admin/organizers/:id/carousel', ({ req, params, body }) => {
  requireAdmin(req);
  const o = (db.organizers || []).find((x) => x.id === params.id) || fail(404, 'Organizer not found');
  o.carouselHidden = !body.show; saveDb();
  return { ok: true, carouselHidden: o.carouselHidden };
});
route('GET', '/api/admin/organizers', ({ req, query }) => {
  requireAdmin(req);
  const q = norm(query.get('q'));
  const list = (db.organizers || []).filter((o) => !q || norm([o.name, o.email, o.phone, o.website].join(' ')).includes(q)).map(organizerView).sort((a, b) => a.name.localeCompare(b.name));
  const accounts = db.users.filter((u) => u.role === 'organizer' || u.role === 'admin').map((u) => ({ id: u.id, name: u.name, email: u.email, organization: u.organization || '' }));
  return { organizers: list, accounts };
});
route('POST', '/api/admin/organizers', ({ req, body }) => {
  const admin = requireAdmin(req);
  const data = organizerInput(body);
  if ((db.organizers ||= []).some((o) => norm(o.name) === norm(data.name))) fail(409, 'An organizer with this name already exists');
  const o = { id: newId('org'), ...data, createdById: admin.id, createdAt: new Date().toISOString() };
  db.organizers.push(o); saveDb();
  return { organizer: organizerView(o) };
});
route('PUT', '/api/admin/organizers/:id', ({ req, body, params }) => {
  requireAdmin(req);
  const o = (db.organizers || []).find((x) => x.id === params.id) || fail(404, 'Organizer not found');
  const data = organizerInput({ ...o, ...body });
  if (db.organizers.some((x) => x.id !== o.id && norm(x.name) === norm(data.name))) fail(409, 'Another organizer already has this name');
  const old = o.name;
  Object.assign(o, data, { updatedAt: new Date().toISOString() });
  const changed = old !== o.name ? renameOnEvents('organizer', old, o) : 0;
  saveDb();
  return { organizer: organizerView(o), eventsUpdated: changed };
});
route('DELETE', '/api/admin/organizers/:id', ({ req, params, query }) => {
  const admin = requireAdmin(req);
  const i = (db.organizers || []).findIndex((x) => x.id === params.id);
  if (i < 0) fail(404, 'Organizer not found');
  // v3.0.14: an organizer profile linked to a login account is deleted together with that account
  const acct = db.organizers[i].userId ? db.users.find((u) => u.id === db.organizers[i].userId) : null;
  if (acct && acct.role !== 'admin' && acct.role !== 'deleted') { const r = deleteAccount(acct, admin, query.get('moveTo') || ''); return { ok: true, accountDeleted: true, archived: true, eventsWithSales: r.eventsWithSales, eventsTakenOffline: r.eventsTakenOffline, movedTo: r.movedTo, moved: r.moved }; }
  db.organizers.splice(i, 1); saveDb();
  return { ok: true, accountDeleted: false };
});

route('GET', '/api/admin/venues', ({ req, query }) => {
  requireAdmin(req);
  applyVenuePhotos();
  const q = norm(query.get('q'));
  return { venues: (db.venues || []).filter((v) => !q || norm([v.name, v.address, v.city].join(' ')).includes(q)).map(venueView).sort((a, b) => a.name.localeCompare(b.name)) };
});
route('POST', '/api/admin/venues', async ({ req, body }) => {
  const admin = requireAdmin(req);
  const data = venueInput(body);
  if ((db.venues ||= []).some((v) => norm(v.name) === norm(data.name) && norm(v.city) === norm(data.city))) fail(409, 'This venue is already saved');
  const v = { id: newId('ven'), ...data, lat: null, lng: null, geoPrecision: null, createdById: admin.id, createdAt: new Date().toISOString() };
  const lat = Number(body.lat), lng = Number(body.lng);
  if (body.lat != null && body.lng != null && validLatLng(lat, lng)) { v.lat = lat; v.lng = lng; v.geoPrecision = 'pin'; } else await locateVenue(v);
  db.venues.push(v); saveDb();
  return { venue: venueView(v) };
});
route('PUT', '/api/admin/venues/:id', async ({ req, body, params }) => {
  requireAdmin(req);
  const v = (db.venues || []).find((x) => x.id === params.id) || fail(404, 'Venue not found');
  const data = venueInput({ ...v, ...body });
  if (db.venues.some((x) => x.id !== v.id && norm(x.name) === norm(data.name) && norm(x.city) === norm(data.city))) fail(409, 'Another saved venue already has this name and city');
  const old = v.name;
  const moved = norm(data.address) !== norm(v.address) || norm(data.city) !== norm(v.city);
  Object.assign(v, data, { updatedAt: new Date().toISOString() });
  const lat = Number(body.lat), lng = Number(body.lng);
  if (body.lat != null && body.lng != null && validLatLng(lat, lng)) { v.lat = lat; v.lng = lng; v.geoPrecision = 'pin'; }
  else if (moved) { v.lat = null; v.lng = null; v.geoPrecision = null; await locateVenue(v); }
  const changed = renameOnEvents('venue', old, v);
  saveDb();
  return { venue: venueView(v), eventsUpdated: changed };
});
route('DELETE', '/api/admin/venues/:id', ({ req, params }) => {
  requireAdmin(req);
  const i = (db.venues || []).findIndex((x) => x.id === params.id);
  if (i < 0) fail(404, 'Venue not found');
  db.venues.splice(i, 1); saveDb();
  return { ok: true };
});

route('GET', '/api/admin/events', ({ req, query }) => {
  requireAdmin(req);
  const q = (query.get('q') || '').toLowerCase().trim();
  const status = query.get('status') || '';
  const list = db.events
    .filter((e) => !status || (status === 'featured' ? e.featured : e.status === status))
    .filter((e) => {
      if (!q) return true;
      const p = db.users.find((u) => u.id === e.organizerId);
      return [e.title, ...eventVenueNames(e), e.city, e.category, e.organizerName, p?.name, p?.email, p?.organization].join(' ').toLowerCase().includes(q);
    })
    .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt));
  return { events: list.map(adminEvent) };
});

route('GET', '/api/admin/orders', ({ req, query }) => {
  requireAdmin(req);
  const q = (query.get('q') || '').toLowerCase().trim();
  const status = query.get('status') || '';
  const list = db.orders
    .filter((o) => !status || o.status === status)
    .filter((o) => {
      if (!q) return true;
      const ev = db.events.find((e) => e.id === o.eventId);
      return [o.id, o.buyerName, o.buyerEmail, ev?.title, ...o.tickets.map((t) => t.code)].join(' ').toLowerCase().includes(q);
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { orders: list.map(adminOrder) };
});

route('POST', '/api/admin/orders/:id/refund', ({ req, params }) => {
  requireAdmin(req);
  const o = db.orders.find((x) => x.id === params.id) || fail(404, 'Order not found');
  if (o.status === 'refunded') fail(409, 'This order was already refunded');
  const ev = db.events.find((e) => e.id === o.eventId);
  if (ev && !o.test) for (const it of o.items) {
    const tier = ev.tiers.find((t) => t.id === it.tierId);
    if (tier) { tier.sold = Math.max(0, tier.sold - it.qty); if (o.comp) tier.comped = Math.max(0, (tier.comped || 0) - it.qty); }
  }
  // DEMO: when real payments are connected, issue the processor refund here.
  o.status = 'refunded';
  o.refundedAt = new Date().toISOString();
  saveDb();
  const admin = currentUser(req);
  Notify.orderRefunded(o);
  return { order: adminOrder(o) };
});

// ---------- Cookie notice (Admin Panel → Cookie Notice) ----------
// db.settings.cookie: everything about the cookie banner. Drawn by public/cookie-notice.js on every page.
// db.cookieStats: { 'YYYY-MM-DD': { accepted, declined, custom, functional, analytics, marketing } } — counts only, no personal data.
const COOKIE_POS = ['bottom', 'top', 'bottom-left', 'bottom-right', 'center'];
const COOKIE_THEMES = ['dark', 'light', 'brand'];
const COOKIE_CATS = ['functional', 'analytics', 'marketing'];
const COOKIE_LIST_CATS = ['essential', ...COOKIE_CATS];
const COOKIE_DEFAULTS = {
  enabled: true, title: 'We use cookies 🍪',
  message: 'We use cookies to keep you logged in, remember your cart and understand how the site is used. Essential cookies are always on. You can accept or decline the rest.',
  acceptText: 'Accept all', declineText: 'Decline', showDecline: true, manageText: 'Choose cookies', showManage: true, saveText: 'Save my choices',
  policyText: 'Privacy Policy', policyUrl: '', position: 'bottom', theme: 'dark', accent: '#eb742a',
  bgColor: '', textColor: '', fontSize: 'normal', radius: 14, equalButtons: false, showClose: false, blockPage: false,
  delaySeconds: 0, hidePaths: '#/scan', expiryDays: 180, version: 1, showReopenBtn: false, reopenText: 'Cookie settings', reopenSide: 'left',
  essential: { name: 'Essential', desc: 'Log in, cart and checkout. Always on.' },
  categories: {
    functional: { enabled: false, name: 'Functional', desc: 'Remember your choices, like your city or dark mode.', on: false },
    analytics: { enabled: true, name: 'Analytics', desc: 'Help us see which pages people use.', on: false },
    marketing: { enabled: true, name: 'Marketing', desc: 'Show you relevant ads on other sites.', on: false },
  },
  cookieList: [
    { name: 'tj_session', category: 'essential', duration: 'Until you log out', purpose: 'Keeps you logged in.' },
    { name: 'tj_cookie_consent', category: 'essential', duration: '180 days', purpose: 'Remembers your cookie choice.' },
  ],
  gaId: '', pixelId: '', consentMode: true, scripts: { functional: '', analytics: '', marketing: '' }, logConsent: true,
};
const cookieDefaultsCopy = () => JSON.parse(JSON.stringify(COOKIE_DEFAULTS));
function cookieSettings() {
  const s = { ...cookieDefaultsCopy(), ...(db.settings.cookie || {}) };
  const saved = db.settings.cookie || {};
  s.essential = { ...COOKIE_DEFAULTS.essential, ...(saved.essential || {}) };
  s.categories = Object.fromEntries(COOKIE_CATS.map((k) => [k, { ...COOKIE_DEFAULTS.categories[k], ...((saved.categories || {})[k] || {}) }]));
  s.scripts = { ...COOKIE_DEFAULTS.scripts, ...(saved.scripts || {}) };
  if (!Array.isArray(s.cookieList)) s.cookieList = cookieDefaultsCopy().cookieList;
  return s;
}
function cookieClean(inp, cur) {
  const out = JSON.parse(JSON.stringify(cur));
  const txt = (v, max) => String(v ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  for (const [k, max] of Object.entries({ title: 80, message: 600, acceptText: 30, declineText: 30, manageText: 30, saveText: 30, policyText: 40, reopenText: 30 })) if (k in inp) out[k] = txt(inp[k], max);
  for (const k of ['enabled', 'showDecline', 'showManage', 'showReopenBtn', 'equalButtons', 'showClose', 'blockPage', 'consentMode', 'logConsent']) if (k in inp) out[k] = !!inp[k];
  if ('position' in inp) out.position = COOKIE_POS.includes(inp.position) ? inp.position : 'bottom';
  if ('theme' in inp) out.theme = COOKIE_THEMES.includes(inp.theme) ? inp.theme : 'dark';
  if ('fontSize' in inp) out.fontSize = ['small', 'normal', 'large'].includes(inp.fontSize) ? inp.fontSize : 'normal';
  if ('reopenSide' in inp) out.reopenSide = inp.reopenSide === 'right' ? 'right' : 'left';
  const color = (k, optional) => { if (!(k in inp)) return; const c = String(inp[k] || '').trim(); if (optional && !c) { out[k] = ''; return; } if (!/^#[0-9a-f]{6}$/i.test(c)) fail(400, 'Pick a colour like #eb742a'); out[k] = c.toLowerCase(); };
  color('accent', false); color('bgColor', true); color('textColor', true);
  const int = (k, lo, hi, msg) => { if (!(k in inp)) return; const n = Number(inp[k]); if (!Number.isInteger(n) || n < lo || n > hi) fail(400, msg); out[k] = n; };
  int('expiryDays', 1, 730, 'Remember the choice for between 1 and 730 days');
  int('radius', 0, 28, 'Corner roundness must be between 0 and 28');
  int('delaySeconds', 0, 60, 'Wait between 0 and 60 seconds before showing');
  if ('policyUrl' in inp) { const u = String(inp.policyUrl || '').trim(); if (u && !/^(https?:\/\/|\/|#)[^\s"'<>]*$/i.test(u)) fail(400, 'The policy link must be a web address (https://…) or start with /'); out.policyUrl = u.slice(0, 300); }
  if ('hidePaths' in inp) {
    const lines = String(inp.hidePaths || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length > 40) fail(400, 'Hide on at most 40 pages');
    for (const l of lines) if (!/^[/#][^\s"'<>]{0,200}$/.test(l)) fail(400, `“${l.slice(0, 40)}” — each page must start with / (like /checkout/) or # (like #/scan)`);
    out.hidePaths = lines.join('\n');
  }
  if (inp.essential && typeof inp.essential === 'object') { out.essential = { name: txt(inp.essential.name, 40) || 'Essential', desc: txt(inp.essential.desc, 200) }; }
  if (inp.categories && typeof inp.categories === 'object') {
    for (const k of COOKIE_CATS) {
      const c = inp.categories[k]; if (!c || typeof c !== 'object') continue;
      const cur2 = out.categories[k];
      out.categories[k] = { enabled: 'enabled' in c ? !!c.enabled : cur2.enabled, name: 'name' in c ? (txt(c.name, 40) || COOKIE_DEFAULTS.categories[k].name) : cur2.name, desc: 'desc' in c ? txt(c.desc, 200) : cur2.desc, on: 'on' in c ? !!c.on : cur2.on };
    }
  }
  if ('cookieList' in inp) {
    if (!Array.isArray(inp.cookieList)) fail(400, 'Cookie list must be a list');
    if (inp.cookieList.length > 60) fail(400, 'List at most 60 cookies');
    out.cookieList = inp.cookieList.map((r) => ({ name: txt(r && r.name, 80), category: COOKIE_LIST_CATS.includes(r && r.category) ? r.category : 'essential', duration: txt(r && r.duration, 40), purpose: txt(r && r.purpose, 200) })).filter((r) => r.name);
  }
  if ('gaId' in inp) { const g = String(inp.gaId || '').trim().toUpperCase(); if (g && !/^G-[A-Z0-9]{4,16}$/.test(g)) fail(400, 'Google Analytics ID looks like G-XXXXXXXXXX'); out.gaId = g; }
  if ('pixelId' in inp) { const p = String(inp.pixelId || '').trim(); if (p && !/^\d{6,20}$/.test(p)) fail(400, 'Meta Pixel ID is a number, like 123456789012345'); out.pixelId = p; }
  if (inp.scripts && typeof inp.scripts === 'object') for (const k of COOKIE_CATS) if (k in inp.scripts) { const v = String(inp.scripts[k] || ''); if (v.length > 20000) fail(400, 'Each script box can hold up to 20,000 characters'); out.scripts[k] = v.trim(); }
  if (!out.message) fail(400, 'Please write the cookie message');
  if (!out.acceptText) fail(400, 'Please name the Accept button');
  if (out.showDecline && !out.declineText) fail(400, 'Please name the Decline button');
  if (out.showManage && !out.manageText) fail(400, 'Please name the Choose cookies button');
  return out;
}
const cookieDay = (d = new Date()) => d.toISOString().slice(0, 10);
function cookieStatsView() {
  const st = db.cookieStats || {};
  const days = [];
  for (let i = 29; i >= 0; i--) { const d = cookieDay(new Date(Date.now() - i * 86400000)); days.push({ day: d, ...{ accepted: 0, declined: 0, custom: 0, functional: 0, analytics: 0, marketing: 0 }, ...(st[d] || {}) }); }
  const sum = (n, k) => days.slice(-n).reduce((a, d) => a + (d[k] || 0), 0);
  const tot = (n) => ({ accepted: sum(n, 'accepted'), declined: sum(n, 'declined'), custom: sum(n, 'custom'), functional: sum(n, 'functional'), analytics: sum(n, 'analytics'), marketing: sum(n, 'marketing') });
  return { days, last7: tot(7), last30: tot(30) };
}
let cookieJsV = '';
function cookieFront() { const s = cookieSettings(); const { logConsent, ...rest } = s; return { ...rest, logUrl: logConsent ? '/api/cookie-consent' : '' }; }
function cookieNoticeHtml() {
  if (!cookieJsV) { try { cookieJsV = crypto.createHash('sha1').update(fs.readFileSync(path.join(PUBLIC, 'cookie-notice.js'))).digest('hex').slice(0, 8); } catch { cookieJsV = '1'; } }
  return `<script>window.TJ_COOKIE=${JSON.stringify(cookieFront()).replace(/</g, '\\u003c')}</script><script defer src="/cookie-notice.js?v=${cookieJsV}"></script>`;
}
const cookiePayload = () => ({ settings: cookieSettings(), defaults: COOKIE_DEFAULTS, status: { platform: 'node', policyDefault: '', canScripts: true }, stats: cookieStatsView() });
route('GET', '/api/admin/cookies', ({ req }) => { requireAdmin(req); return cookiePayload(); });
route('PUT', '/api/admin/cookies', ({ req, body }) => {
  requireAdmin(req);
  let cur = cookieSettings();
  if (body && body.reset) cur = { ...cookieDefaultsCopy(), version: cur.version };
  else cur = cookieClean(body && typeof body.settings === 'object' && body.settings ? body.settings : {}, cur);
  if (body && body.askAgain) cur.version = (Number(cur.version) || 1) + 1;
  if (body && body.clearStats) db.cookieStats = {};
  db.settings.cookie = cur;
  saveDb();
  return cookiePayload();
});
// Visitors' answers, counted per day (no names, addresses or IPs are stored)
const cookieHits = new Map();
route('POST', '/api/cookie-consent', ({ req, body }) => {
  if (!cookieSettings().logConsent) return { ok: true };
  const ip = clientIp(req), now = Date.now();
  const h = (cookieHits.get(ip) || []).filter((t) => now - t < 3600000);
  if (h.length >= 10) return { ok: true };
  h.push(now); cookieHits.set(ip, h); if (cookieHits.size > 20000) cookieHits.clear();
  const choice = ['accepted', 'declined', 'custom'].includes(body && body.choice) ? body.choice : null;
  if (!choice) fail(400, 'Unknown choice');
  db.cookieStats ||= {};
  const d = cookieDay();
  const row = (db.cookieStats[d] ||= { accepted: 0, declined: 0, custom: 0, functional: 0, analytics: 0, marketing: 0 });
  row[choice]++;
  for (const k of COOKIE_CATS) if (body[k] === true) row[k]++;
  const keep = Object.keys(db.cookieStats).sort().slice(-120);
  for (const k of Object.keys(db.cookieStats)) if (!keep.includes(k)) delete db.cookieStats[k];
  saveDb();
  return { ok: true };
});

// ---------- preloader (small icon shown while pages open) ----------
const PRE_ICONS = ['logo', 'ticket', 'vinyl', 'ring', 'music', 'star', 'bolt', 'heart', 'custom'];
const PRE_ANIMS = ['spin', 'pulse', 'rumble', 'flash', 'bounce', 'flip', 'still'];
const PRE_SPEEDS = ['slow', 'normal', 'fast'];
const PRE_BGS = ['page', 'dim', 'clear'];
function preloaderHtml() {
  const p = db.settings.preloader;
  if (!p || !p.enabled) return '';
  const src = p.icon === 'custom' && p.customUrl ? p.customUrl : (p.icon === 'logo' || p.icon === 'custom') ? '/favicon.png' : `/preloader/${p.icon}.svg`;
  const size = Math.min(160, Math.max(24, Math.round(p.size) || 56));
  return `<div class="tj-root tj-pre-host"><div id="tjPre" class="tj-pre pre-${p.animation} pre-speed-${p.speed} pre-bg-${p.background}" style="--pre-size:${size}px" role="status" aria-label="Loading"><img src="${src.replace(/"/g, '')}" alt="" width="${size}" height="${size}" /></div></div><script>setTimeout(function(){var p=document.getElementById('tjPre');if(p)p.classList.add('done')},8000)</script>`;
}

const SECRET_KEYS = ['resendApiKey', 'twilioToken'];
function settingsView() {
  const n = { ...N() };
  for (const k of SECRET_KEYS) n[k] = n[k] ? '••••' + n[k].slice(-4) : '';
  n.mailMethods = ['resend']; n.mailActive = N().resendApiKey ? 'resend' : 'none';
  return { feePercent: db.settings.feePercent, feeFixed: db.settings.feeFixed, notifications: n, maps: db.settings.maps, preloader: db.settings.preloader, clock: db.settings.clock, slider: sliderSettings(), sponsors: sponsorSettings(), scanner: scannerSettings(), pages: pagesSettings(), campaigns: (campInit(), db.settings.campaigns), security: SEC(), captcha: { ...db.settings.captcha, secretKey: db.settings.captcha.secretKey ? '••••' + db.settings.captcha.secretKey.slice(-4) : '', testKeys: db.settings.captcha.siteKey === RECAPTCHA_TEST_SITE }, defaultAdminRecipients: activeAdmins().map((u) => u.email) };
}

route('GET', '/api/admin/settings', ({ req }) => { requireAdmin(req); return { settings: settingsView() }; });

route('PUT', '/api/admin/security', ({ req, body }) => {
  requireAdmin(req);
  const s = { ...SEC() };
  const int = (k, lo, hi, msg) => { if (body[k] === undefined) return; const n = Number(body[k]); if (!Number.isInteger(n) || n < lo || n > hi) fail(400, msg); s[k] = n; };
  int('sessionHours', 1, 2160, 'Pick how long people stay logged in');
  int('adminSessionHours', 1, 2160, 'Pick how long administrators stay logged in');
  int('idleMinutes', 0, 1440, 'Pick an inactivity time');
  int('maxAttempts', 0, 20, 'Wrong tries must be between 0 (off) and 20');
  int('lockMinutes', 1, 1440, 'Lock time must be between 1 minute and 1 day');
  int('resetMinutes', 10, 1440, 'Reset links must work for between 10 minutes and 1 day');
  int('minPassword', 8, 64, 'Minimum password length must be between 8 and 64');
  if (body.allowReset !== undefined) s.allowReset = !!body.allowReset;
  if (body.landing !== undefined) {
    // Landing pages after log in / log out, per account type: a page of the app (#/…), a site page (/…) or a web address (https://…); empty = default
    const L = body.landing && typeof body.landing === 'object' ? body.landing : {};
    const NAMES = { admin: 'Administrators', organizer: 'Organizers', user: 'Attendees', scanner: 'Door staff' };
    const land = {};
    for (const r of Object.keys(NAMES)) {
      land[r] = {};
      for (const w of ['in', 'out']) {
        const v = typeof (L[r] || {})[w] === 'string' ? L[r][w].trim() : '';
        if (v && !/^(#\/|\/(?!\/)|https?:\/\/)[^\s"'<>\\]{0,299}$/.test(v)) fail(400, `${NAMES[r]} ${w === 'in' ? 'after logging in' : 'after logging out'}: use a page of your site starting with / or a web address starting with https://`);
        land[r][w] = v;
      }
    }
    s.landing = land;
  }
  db.settings.security = s;
  saveDb();
  return { settings: settingsView() };
});
route('POST', '/api/admin/logout-everyone', ({ req }) => {
  const admin = requireAdmin(req);
  const mine = parseCookies(req).tj_session;
  let n = 0;
  for (const [t, s] of Object.entries(db.sessions)) if (t !== mine) { delete db.sessions[t]; if (s.userId !== admin.id) n++; }
  saveDb();
  return { ok: true, count: n };
});
route('POST', '/api/admin/users/:id/send-reset', ({ req, params }) => {
  requireAdmin(req);
  const u = db.users.find((x) => x.id === params.id) || fail(404, 'User not found');
  if (u.role === 'deleted') fail(409, 'This account was deleted');
  if (u.suspended) fail(400, 'This account is suspended. Make it active first.');
  sendReset(u, true);
  return { ok: true, email: u.email, valid: durLabel(SEC().resetMinutes) };
});
route('POST', '/api/admin/users/:id/logout', ({ req, params }) => {
  const admin = requireAdmin(req);
  const u = db.users.find((x) => x.id === params.id) || fail(404, 'User not found');
  killSessions(u.id, u.id === admin.id ? parseCookies(req).tj_session : undefined);
  saveDb();
  return { ok: true };
});

route('PUT', '/api/admin/preloader', ({ req, body }) => {
  requireAdmin(req);
  const p = { ...db.settings.preloader };
  if (body.enabled !== undefined) p.enabled = !!body.enabled;
  if (body.icon !== undefined) { if (!PRE_ICONS.includes(body.icon)) fail(400, 'Pick one of the preloader icons'); p.icon = body.icon; }
  if (body.customUrl !== undefined) {
    const u = String(body.customUrl || '').trim();
    if (u && !/^\/uploads\/[\w-]+\.(png|jpe?g|webp|gif)$/.test(u)) fail(400, 'Upload your preloader icon with the Upload button');
    p.customUrl = u;
  }
  if (body.size !== undefined) { const n = Number(body.size); if (!Number.isInteger(n) || n < 24 || n > 160) fail(400, 'Icon size must be between 24 and 160 pixels'); p.size = n; }
  if (body.animation !== undefined) { if (!PRE_ANIMS.includes(body.animation)) fail(400, 'Pick one of the animations'); p.animation = body.animation; }
  if (body.speed !== undefined) { if (!PRE_SPEEDS.includes(body.speed)) fail(400, 'Pick a speed'); p.speed = body.speed; }
  if (body.background !== undefined) { if (!PRE_BGS.includes(body.background)) fail(400, 'Pick a background'); p.background = body.background; }
  if (p.icon === 'custom' && !p.customUrl) fail(400, 'Upload your own icon first, or pick one of the built-in icons');
  db.settings.preloader = p;
  saveDb();
  return { settings: settingsView() };
});

// ==================== Coupon codes ====================
// ---------- TicketJunkies POS (point of sale) ----------
// A web register for organizers and admins: sell event tickets and physical products in person.
// Tickets sold here are real tickets (one order per event, pos: true) with QR codes that work once in the Ticket Scanner.
// Products: price, category, SKU / barcode, optional stock tracking with a low-stock warning, taxable or not.
// Payments are taken in person (cash, card on your own terminal, or other) and recorded with the sale.
// Each organizer has their own products, settings and sales; admins see every sale.
const POS_METHODS = ['cash', 'card', 'other'];
const posR2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const posRef = (s) => 'POS-' + s.id.slice(-6).toUpperCase();
const posOwnerKey = (u) => String(u.id);
function posSettings(u) {
  db.posSettings ||= {};
  const s = db.posSettings[posOwnerKey(u)] || {};
  return { businessName: s.businessName || u.organization || u.name || 'TicketJunkies', taxName: s.taxName || 'VAT', taxRate: Number(s.taxRate) || 0, taxTickets: !!s.taxTickets,
    receiptHeader: s.receiptHeader || '', receiptFooter: s.receiptFooter ?? 'Thank you! Powered by TicketJunkies.com', cardLabel: s.cardLabel || 'Card', otherLabel: s.otherLabel || 'Other' };
}
const posMineProduct = (p, u) => String(p.ownerId) === posOwnerKey(u);
const posMineSale = (s, u) => u.role === 'admin' || String(s.ownerId) === posOwnerKey(u);
function posEvents(u) {
  const now = Date.now();
  return db.events.filter((e) => (u.role === 'admin' || e.organizerId === u.id) && e.status !== 'cancelled' && new Date(e.endsAt || e.startsAt).getTime() > now - 12 * 3600e3)
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)).slice(0, 200)
    .map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt, venue: e.venue || '', city: e.city || '', status: e.status,
      tiers: e.tiers.filter((t) => !t.cancelled).map((t) => ({ id: t.id, name: t.name, price: posR2(t.kind === 'free' ? 0 : t.kind === 'donation' ? (t.suggested || t.price || 0) : t.price), left: tierAvail(e, t) })) }));
}
function posProductIn(b, old) {
  const p = old ? { ...old } : {};
  p.name = str(b.name, { name: 'Product name', max: 80, required: true });
  const price = Number(b.price);
  if (!Number.isFinite(price) || price < 0 || price > 100000) fail(400, 'Enter a price from 0 to 100000');
  p.price = posR2(price);
  p.category = str(b.category, { name: 'Category', max: 40 });
  p.sku = str(b.sku, { name: 'SKU', max: 40 });
  p.barcode = str(b.barcode, { name: 'Barcode', max: 64 }).replace(/\s+/g, '');
  p.track = !!b.track;
  const stock = Math.floor(Number(b.stock));
  p.stock = p.track ? (Number.isFinite(stock) ? Math.max(-99999, Math.min(999999, stock)) : 0) : 0;
  const low = Math.floor(Number(b.lowStock));
  p.lowStock = Number.isFinite(low) && low >= 0 ? Math.min(99999, low) : 5;
  p.taxable = b.taxable !== false;
  p.active = b.active !== false;
  p.color = /^#[0-9a-f]{6}$/i.test(String(b.color || '')) ? String(b.color).toLowerCase() : '#eb742a';
  return p;
}
function posDupCheck(u, p) {
  for (const o of db.posProducts) {
    if (o.id === p.id || !posMineProduct(o, u)) continue;
    if (p.sku && o.sku && o.sku.toLowerCase() === p.sku.toLowerCase()) fail(409, `Another product (${o.name}) already uses the SKU ${p.sku}`);
    if (p.barcode && o.barcode && o.barcode === p.barcode) fail(409, `Another product (${o.name}) already uses the barcode ${p.barcode}`);
  }
}
const posSaleOut = (s) => ({ ...s, ref: posRef(s) });
route('GET', '/api/pos', ({ req }) => {
  const u = requireOrganizer(req);
  db.posProducts ||= [];
  const products = db.posProducts.filter((p) => posMineProduct(p, u)).sort((a, b) => (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name));
  return { settings: posSettings(u), products, events: posEvents(u), isAdmin: u.role === 'admin', cashier: u.name };
});
route('PUT', '/api/pos/settings', ({ req, body }) => {
  const u = requireOrganizer(req);
  const rate = Number(body.taxRate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 50) fail(400, 'Tax rate must be between 0 and 50%');
  db.posSettings ||= {};
  db.posSettings[posOwnerKey(u)] = { businessName: str(body.businessName, { name: 'Business name', max: 80 }), taxName: str(body.taxName, { name: 'Tax name', max: 20 }) || 'VAT', taxRate: posR2(rate), taxTickets: !!body.taxTickets,
    receiptHeader: str(body.receiptHeader, { name: 'Receipt header', max: 300 }), receiptFooter: str(body.receiptFooter, { name: 'Receipt footer', max: 300 }),
    cardLabel: str(body.cardLabel, { name: 'Card label', max: 30 }) || 'Card', otherLabel: str(body.otherLabel, { name: 'Other label', max: 30 }) || 'Other' };
  saveDb();
  return { settings: posSettings(u) };
});
route('POST', '/api/pos/products', ({ req, body }) => {
  const u = requireOrganizer(req);
  db.posProducts ||= [];
  if (db.posProducts.filter((p) => posMineProduct(p, u)).length >= 2000) fail(400, 'You have reached 2000 products. Delete some old ones first.');
  const p = posProductIn(body);
  p.id = newId('pp'); p.ownerId = posOwnerKey(u); p.createdAt = new Date().toISOString(); p.updatedAt = p.createdAt;
  posDupCheck(u, p);
  db.posProducts.push(p);
  saveDb();
  return { product: p };
});
route('PUT', '/api/pos/products/:id', ({ req, body, params }) => {
  const u = requireOrganizer(req);
  const i = (db.posProducts || []).findIndex((p) => p.id === params.id && posMineProduct(p, u));
  if (i < 0) fail(404, 'Product not found');
  const p = posProductIn(body, db.posProducts[i]);
  p.updatedAt = new Date().toISOString();
  posDupCheck(u, p);
  db.posProducts[i] = p;
  saveDb();
  return { product: p };
});
route('DELETE', '/api/pos/products/:id', ({ req, params }) => {
  const u = requireOrganizer(req);
  const before = (db.posProducts || []).length;
  db.posProducts = (db.posProducts || []).filter((p) => !(p.id === params.id && posMineProduct(p, u)));
  if (db.posProducts.length === before) fail(404, 'Product not found');
  saveDb();
  return { ok: true };
});
route('POST', '/api/pos/products/:id/stock', ({ req, body, params }) => {
  const u = requireOrganizer(req);
  const p = (db.posProducts || []).find((x) => x.id === params.id && posMineProduct(x, u)) || fail(404, 'Product not found');
  const n = Math.floor(Number(body.qty));
  if (!Number.isFinite(n) || Math.abs(n) > 999999) fail(400, 'Enter a whole number');
  p.track = true;
  p.stock = body.mode === 'set' ? n : (Number(p.stock) || 0) + n;
  p.updatedAt = new Date().toISOString();
  saveDb();
  return { product: p };
});
route('POST', '/api/pos/sales', ({ req, body }) => {
  const u = requireOrganizer(req);
  db.posProducts ||= []; db.posSales ||= [];
  const S = posSettings(u);
  const raw = Array.isArray(body.lines) ? body.lines.slice(0, 200) : [];
  if (!raw.length) fail(400, 'The cart is empty');
  const lines = [];
  const evNeed = new Map(); // eventId -> Map(tierId -> qty)
  const prodNeed = new Map();
  for (const l of raw) {
    const qty = Math.floor(Number(l && l.qty));
    if (!Number.isFinite(qty) || qty < 1 || qty > 500) fail(400, 'Each line needs a quantity from 1 to 500');
    if (l.kind === 'ticket') {
      const ev = db.events.find((e) => e.id === String(l.eventId));
      if (!ev || (u.role !== 'admin' && ev.organizerId !== u.id)) fail(404, 'Event not found');
      if (ev.status === 'cancelled') fail(409, `"${ev.title}" was cancelled`);
      const t = ev.tiers.find((x) => x.id === String(l.tierId) && !x.cancelled) || fail(409, `A ticket type for "${ev.title}" no longer exists`);
      const m = evNeed.get(ev.id) || new Map(); m.set(t.id, (m.get(t.id) || 0) + qty); evNeed.set(ev.id, m);
      const price = posR2(t.kind === 'free' ? 0 : t.kind === 'donation' ? (t.suggested || t.price || 0) : t.price);
      lines.push({ kind: 'ticket', eventId: ev.id, eventTitle: ev.title, tierId: t.id, name: t.name, qty, price, taxable: S.taxTickets, total: posR2(price * qty) });
    } else if (l.kind === 'product') {
      const p = db.posProducts.find((x) => x.id === String(l.productId) && posMineProduct(x, u)) || fail(404, 'A product in the cart was deleted');
      if (!p.active) fail(409, `"${p.name}" is switched off`);
      prodNeed.set(p.id, (prodNeed.get(p.id) || 0) + qty);
      lines.push({ kind: 'product', productId: p.id, name: p.name, sku: p.sku || '', qty, price: p.price, taxable: !!p.taxable, total: posR2(p.price * qty) });
    } else if (l.kind === 'custom') {
      const price = Number(l.price);
      if (!Number.isFinite(price) || price < 0 || price > 100000) fail(400, 'Enter a price for the custom item');
      lines.push({ kind: 'custom', name: str(l.name, { name: 'Item name', max: 80 }) || 'Custom item', qty, price: posR2(price), taxable: l.taxable !== false, total: posR2(price * qty) });
    } else fail(400, 'Unknown item in the cart');
  }
  // stock and ticket checks
  for (const [pid, n] of prodNeed) { const p = db.posProducts.find((x) => x.id === pid); if (p.track && p.stock < n && !body.allowNegative) fail(409, `Only ${Math.max(0, p.stock)} "${p.name}" left in stock`); }
  for (const [eid, m] of evNeed) { const ev = db.events.find((e) => e.id === eid); for (const [tid, n] of m) { const t = ev.tiers.find((x) => x.id === tid); if (tierAvail(ev, t) < n) fail(409, `Only ${tierAvail(ev, t)} "${t.name}" tickets left for "${ev.title}"`); } }
  // money: discount on the whole sale, then tax on the taxable part (added on top)
  const subtotal = posR2(lines.reduce((a, l) => a + l.total, 0));
  const d = body.discount || {};
  const dv = Number(d.value) || 0;
  if (dv < 0) fail(400, 'The discount can\'t be negative');
  if (d.type === 'percent' && dv > 100) fail(400, 'A discount can\'t be more than 100%');
  const discAmt = Math.min(subtotal, posR2(d.type === 'percent' ? subtotal * dv / 100 : dv));
  const taxableBase = lines.filter((l) => l.taxable).reduce((a, l) => a + l.total, 0) * (subtotal > 0 ? (subtotal - discAmt) / subtotal : 0);
  const taxAmt = posR2(taxableBase * S.taxRate / 100);
  const total = posR2(subtotal - discAmt + taxAmt);
  // payments
  const pays = (Array.isArray(body.payments) ? body.payments : []).slice(0, 4).map((p) => ({ method: String(p && p.method), amount: posR2(p && p.amount) })).filter((p) => p.amount > 0);
  for (const p of pays) if (!POS_METHODS.includes(p.method)) fail(400, 'Choose cash, card or other');
  const paid = posR2(pays.reduce((a, p) => a + p.amount, 0));
  const nonCash = posR2(pays.filter((p) => p.method !== 'cash').reduce((a, p) => a + p.amount, 0));
  if (paid + 0.001 < total) fail(400, `${money(total - paid)} still to pay`);
  if (nonCash > total + 0.001) fail(400, 'Card and other payments can\'t be more than the total');
  // Card → Complete sale → card checkout: the card is checked before the sale is made
  let card = null;
  if (body.cardCheckout) {
    if (pays.length !== 1 || pays[0].method !== 'card' || Math.abs(pays[0].amount - total) > 0.009) fail(400, 'The card payment must be the whole total. Please try again.');
    card = demoCardCheck(body.card || {});
  }
  const change = posR2(paid - total);
  const cust = body.customer || {};
  const customer = { name: str(cust.name, { name: 'Customer name', max: 80 }), email: str(cust.email, { name: 'Email', max: 120 }).toLowerCase(), phone: str(cust.phone, { name: 'Phone', max: 30 }) };
  if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) fail(400, 'Enter a valid email address or leave it empty');
  const sale = { id: newId('pos'), ownerId: posOwnerKey(u), cashierId: u.id, cashierName: u.name, lines, subtotal, discount: { type: d.type === 'percent' ? 'percent' : 'fixed', value: posR2(dv), amount: discAmt },
    tax: { name: S.taxName, rate: S.taxRate, amount: taxAmt }, total, payments: pays.map((p) => ({ ...p, amount: p.method === 'cash' ? posR2(p.amount - change) : p.amount })), cashTendered: posR2(pays.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amount, 0)), change,
    customer, note: str(body.note, { name: 'Note', max: 300 }), orderIds: [], tickets: [], status: 'completed', createdAt: new Date().toISOString() };
  if (card) sale.card = { brand: card.cardBrand, last4: card.cardLast4, holder: card.cardHolder };
  // issue tickets: one order per event
  const used = new Set(db.orders.flatMap((o) => o.tickets.map((t) => t.code)));
  const code = () => { let c; do c = 'TJ-' + crypto.randomBytes(4).toString('hex').toUpperCase(); while (used.has(c)); used.add(c); return c; };
  const ratio = subtotal > 0 ? (subtotal - discAmt) / subtotal : 0;
  const posSeats = new Map();
  for (const [eid] of evNeed) {
    const ev = db.events.find((e) => e.id === eid);
    const tl = lines.filter((l) => l.kind === 'ticket' && l.eventId === eid).flatMap((l) => Array(l.qty).fill(l.tierId));
    posSeats.set(eid, assignSeats(ev, db.orders, tl, [], { strict: false, fail }));
  }
  const made = [];
  for (const [eid] of evNeed) {
    const ev = db.events.find((e) => e.id === eid);
    const mine = lines.filter((l) => l.kind === 'ticket' && l.eventId === eid);
    const tickets = []; const items = [];
    for (const l of mine) {
      const t = ev.tiers.find((x) => x.id === l.tierId);
      t.sold += l.qty;
      const each = posR2(l.price * ratio);
      for (let i = 0; i < l.qty; i++) tickets.push({ code: code(), tierId: t.id, tierName: t.name, price: each, checkedIn: false, holderName: customer.name || 'Door sale', ...(posSeats.get(eid)[tickets.length] || {}) });
      items.push({ tierId: t.id, tierName: t.name, price: each, qty: l.qty });
    }
    const sum = posR2(items.reduce((a, i) => a + i.price * i.qty, 0));
    const order = { id: newId('ord'), userId: null, eventId: ev.id, pos: true, posSaleId: sale.id, comp: false, issuedBy: u.name, items, tickets,
      buyerName: customer.name || 'POS sale ' + posRef(sale), buyerEmail: customer.email, buyerPhone: customer.phone, subtotal: sum, fees: 0, total: sum,
      ...(card || { cardLast4: '', cardBrand: '', cardHolder: '', cardFingerprint: '' }), paymentMethod: sale.payments.map((p) => p.method).join('+') || 'cash', status: 'paid', key: crypto.randomBytes(12).toString('hex'), createdAt: sale.createdAt };
    db.orders.push(order);
    sale.orderIds.push(order.id);
    for (const t of tickets) sale.tickets.push({ code: t.code, eventId: ev.id, eventTitle: ev.title, startsAt: ev.startsAt, venue: [ev.venue, ev.city].filter(Boolean).join(', '), tierName: t.tierName, price: t.price, ...(t.seat ? { seat: t.seat } : {}) });
    made.push([order, ev]);
  }
  for (const [pid, n] of prodNeed) { const p = db.posProducts.find((x) => x.id === pid); if (p.track) { p.stock -= n; p.updatedAt = sale.createdAt; } }
  db.posSales.push(sale);
  if (db.posSales.length > 50000) db.posSales.splice(0, db.posSales.length - 50000);
  saveDb();
  if (customer.email && body.emailTickets !== false) for (const [o, ev] of made) { try { Notify.orderPlaced(o, ev, { buyerOnly: true, sms: false }); } catch (e) { console.error('[pos] email', e.message); } }
  return { sale: posSaleOut(sale), settings: S };
});
route('GET', '/api/pos/sales', ({ req, query }) => {
  const u = requireOrganizer(req);
  const since = Number(query.get('since')) || 0;
  const until = Number(query.get('until')) || Date.now() + 864e5;
  const list = (db.posSales || []).filter((s) => posMineSale(s, u)).filter((s) => { const t = new Date(s.createdAt).getTime(); return t >= since && t < until; });
  const done = list.filter((s) => s.status === 'completed');
  const byMethod = { cash: 0, card: 0, other: 0 };
  for (const s of done) for (const p of s.payments) byMethod[p.method] = posR2((byMethod[p.method] || 0) + p.amount);
  const items = new Map();
  for (const s of done) for (const l of s.lines) { const k = l.kind + ':' + (l.productId || l.tierId || l.name); const it = items.get(k) || { name: l.kind === 'ticket' ? `🎟️ ${l.name} · ${l.eventTitle}` : l.name, qty: 0, total: 0 }; it.qty += l.qty; it.total = posR2(it.total + l.total); items.set(k, it); }
  const summary = { sales: done.length, refunded: list.length - done.length, gross: posR2(done.reduce((a, s) => a + s.total, 0)), tax: posR2(done.reduce((a, s) => a + s.tax.amount, 0)),
    discounts: posR2(done.reduce((a, s) => a + s.discount.amount, 0)), refunds: posR2(list.filter((s) => s.status === 'refunded').reduce((a, s) => a + s.total, 0)), byMethod,
    tickets: done.reduce((a, s) => a + s.lines.filter((l) => l.kind === 'ticket').reduce((x, l) => x + l.qty, 0), 0),
    products: done.reduce((a, s) => a + s.lines.filter((l) => l.kind !== 'ticket').reduce((x, l) => x + l.qty, 0), 0),
    top: [...items.values()].sort((a, b) => b.total - a.total).slice(0, 10) };
  return { sales: list.slice(-500).reverse().map(posSaleOut), summary, settings: posSettings(u), isAdmin: u.role === 'admin' };
});
route('POST', '/api/pos/sales/:id/refund', ({ req, params, body }) => {
  const u = requireOrganizer(req);
  const s = (db.posSales || []).find((x) => x.id === params.id && posMineSale(x, u)) || fail(404, 'Sale not found');
  if (s.status === 'refunded') fail(409, 'This sale was already refunded');
  const orders = s.orderIds.map((id) => db.orders.find((o) => o.id === id)).filter(Boolean);
  if (orders.some((o) => o.tickets.some((t) => t.checkedIn))) fail(409, 'Some tickets from this sale were already scanned at the door, so it can\'t be refunded');
  for (const o of orders) {
    if (o.status === 'refunded') continue;
    const ev = db.events.find((e) => e.id === o.eventId);
    for (const it of o.items) { const t = ev && ev.tiers.find((x) => x.id === it.tierId); if (t) t.sold = Math.max(0, t.sold - it.qty); }
    o.status = 'refunded'; o.refundedAt = new Date().toISOString();
  }
  const restock = body.restock !== false;
  if (restock) for (const l of s.lines) if (l.kind === 'product') { const p = (db.posProducts || []).find((x) => x.id === l.productId); if (p && p.track) p.stock += l.qty; }
  s.status = 'refunded'; s.refundedAt = new Date().toISOString(); s.refundedBy = u.name; s.refundNote = str(body.note, { name: 'Note', max: 300 }); s.restocked = restock;
  saveDb();
  return { sale: posSaleOut(s) };
});

// Organizers make coupons for their own events; admins for any event or for every event.
// One code (pick your own or get a random one) or a batch of random codes, % off or $ off each ticket,
// optional limit on uses per code and an expiry date. The discount comes off the ticket price; the service fee stays.
const CPN_TYPES = ['percent', 'fixed'];
const cpnNorm = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '');
function cpnRandom(prefix = '') {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I so codes are easy to read out
  let s = '';
  for (const b of crypto.randomBytes(7)) s += abc[b % abc.length];
  return prefix ? `${prefix}-${s}` : s;
}
const cpnTaken = (code) => (db.coupons || []).some((c) => c.code === code);
function cpnState(c) {
  if (!c.active) return 'disabled';
  if (c.expires && new Date(c.expires).getTime() < Date.now()) return 'expired';
  if (c.usageLimit && c.used >= c.usageLimit) return 'used up';
  return 'active';
}
function cpnView(c) {
  const ev = c.eventId !== 'all' ? db.events.find((e) => e.id === c.eventId) : null;
  const owner = db.users.find((u) => u.id === c.ownerId);
  return {
    id: c.id, code: c.code, eventId: c.eventId, eventTitle: c.eventId === 'all' ? 'All events' : ev ? ev.title : 'Removed event',
    type: c.type, amount: c.amount, usageLimit: c.usageLimit || 0, used: c.used || 0, expires: c.expires || '', active: !!c.active, state: cpnState(c),
    batchId: c.batchId || '', note: c.note || '', createdAt: c.createdAt, owner: owner ? (owner.role === 'organizer' ? owner.organization || owner.name : owner.name) : '',
    link: ev ? eventLink(ev) : site(),
  };
}
const cpnLabel = (c) => (c.type === 'percent' ? `${c.amount}% off` : `${money(c.amount)} off each ticket`);
/** Finds a usable coupon by code, or fails with a message the buyer understands. */
function cpnFind(code) {
  const c = (db.coupons || []).find((x) => x.code === cpnNorm(code));
  if (!c) fail(400, `Coupon "${cpnNorm(code)}" doesn't exist`);
  const st = cpnState(c);
  if (st === 'disabled') fail(400, 'This coupon has been turned off');
  if (st === 'expired') fail(400, 'This coupon has expired');
  if (st === 'used up') fail(400, 'This coupon has already been used the maximum number of times');
  return c;
}
const cpnFits = (c, ev) => c.eventId === 'all' || c.eventId === ev.id;
/** Discount for one event's ticket lines ({unit, qty}). */
function cpnDiscount(c, ev, lines) {
  if (!c || !cpnFits(c, ev)) return 0;
  const sub = lines.reduce((a, l) => a + l.unit * l.qty, 0);
  const d = c.type === 'percent' ? sub * Math.min(100, c.amount) / 100 : lines.reduce((a, l) => a + Math.min(l.unit, c.amount) * l.qty, 0);
  return round2(Math.min(sub, d));
}
function cpnEvents(user) {
  return db.events.filter((e) => user.role === 'admin' || e.organizerId === user.id).filter((e) => e.status !== 'cancelled')
    .sort((a, b) => String(b.startsAt).localeCompare(String(a.startsAt)))
    .map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt, status: e.status, upcoming: new Date(e.endsAt || e.startsAt).getTime() > Date.now() }));
}
const cpnMine = (c, user) => user.role === 'admin' || c.ownerId === user.id;
route('GET', '/api/coupons', ({ req }) => {
  const user = requireOrganizer(req);
  db.coupons ||= [];
  const list = db.coupons.filter((c) => cpnMine(c, user)).slice(0, 1000).map(cpnView);
  return { coupons: list, events: cpnEvents(user), isAdmin: user.role === 'admin' };
});
route('POST', '/api/coupons', ({ req, body }) => {
  const user = requireOrganizer(req);
  db.coupons ||= [];
  const isAdmin = user.role === 'admin';
  const eventId = String(body.eventId || '');
  if (eventId === 'all') { if (!isAdmin) fail(403, 'Only administrators can make coupons for every event'); }
  else {
    const ev = db.events.find((e) => e.id === eventId);
    if (!ev || (!isAdmin && ev.organizerId !== user.id)) fail(400, 'Pick one of your events');
    if (ev.status === 'cancelled') fail(400, 'This event was cancelled');
  }
  const type = CPN_TYPES.includes(body.type) ? body.type : fail(400, 'Pick % off or $ off');
  const amount = round2(Number(body.amount));
  if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Enter the discount amount');
  if (type === 'percent' && amount > 100) fail(400, 'A percentage discount can be at most 100%');
  if (type === 'fixed' && amount > 10000) fail(400, 'The discount is too large');
  const usageLimit = body.usageLimit === '' || body.usageLimit == null ? 0 : Number(body.usageLimit);
  if (!Number.isInteger(usageLimit) || usageLimit < 0 || usageLimit > 100000) fail(400, 'Uses per code must be a whole number (0 = unlimited)');
  let expires = '';
  if (body.expires) { const t = new Date(body.expires); if (isNaN(t)) fail(400, 'Pick a valid expiry date'); if (t.getTime() < Date.now()) fail(400, 'The expiry date has already passed'); expires = t.toISOString(); }
  const note = String(body.note || '').trim().slice(0, 120);
  const batch = body.mode === 'batch';
  const codes = [];
  if (batch) {
    const n = Number(body.count);
    if (!Number.isInteger(n) || n < 2 || n > 500) fail(400, 'A batch can have 2 to 500 codes');
    const prefix = cpnNorm(body.prefix).replace(/[^A-Z0-9]/g, '').slice(0, 12);
    while (codes.length < n) { const c = cpnRandom(prefix); if (!cpnTaken(c) && !codes.includes(c)) codes.push(c); }
  } else {
    let code = cpnNorm(body.code);
    if (code) {
      if (!/^[A-Z0-9-]{3,30}$/.test(code)) fail(400, 'Codes can use letters, numbers and dashes (3 to 30 characters)');
      if (cpnTaken(code)) fail(409, `The code "${code}" is already taken. Try another one.`);
    } else { do code = cpnRandom(); while (cpnTaken(code)); }
    codes.push(code);
  }
  if (!isAdmin) {
    const mine = db.coupons.filter((c) => c.ownerId === user.id && cpnState(c) === 'active').length;
    if (mine + codes.length > 2000) fail(400, 'You have too many active coupons. Delete some old ones first.');
  }
  const batchId = batch ? newId('bat') : '';
  const now = new Date().toISOString();
  const made = codes.map((code) => ({ id: newId('cpn'), code, eventId, ownerId: user.id, type, amount, usageLimit, used: 0, expires, active: true, batchId, note, createdAt: now }));
  db.coupons.unshift(...made);
  saveDb();
  return { created: made.map(cpnView), batchId };
});
route('POST', '/api/coupons/update', ({ req, body }) => {
  const user = requireOrganizer(req);
  db.coupons ||= [];
  const ids = new Set((Array.isArray(body.ids) ? body.ids : []).map(String));
  if (!ids.size) fail(400, 'Pick at least one coupon');
  const list = db.coupons.filter((c) => ids.has(c.id) && cpnMine(c, user));
  if (!list.length) fail(404, 'Coupon not found');
  if (body.action === 'delete') db.coupons = db.coupons.filter((c) => !list.includes(c));
  else if (body.action === 'disable' || body.action === 'enable') for (const c of list) c.active = body.action === 'enable';
  else fail(400, 'Unknown action');
  saveDb();
  return { changed: list.length };
});
// Buyer side (stand-alone site checkout): check a code against the events in the cart.
route('POST', '/api/coupons/check', ({ req, body }) => {
  requireUser(req);
  const c = cpnFind(body.code);
  const carts = (Array.isArray(body.carts) ? body.carts : []).filter((x) => x && typeof x === 'object');
  const out = {};
  for (const cart of carts) {
    const ev = db.events.find((e) => e.id === String(cart.eventId || ''));
    if (!ev || !cpnFits(c, ev)) continue;
    const lines = [];
    for (const it of Array.isArray(cart.items) ? cart.items : []) {
      const tier = ev.tiers.find((t) => t.id === it.tierId);
      const qty = Number(it.qty) || 0;
      if (!tier || qty < 1) continue;
      const unit = tierKind(tier) === 'free' ? 0 : tierKind(tier) === 'donation' ? round2(Number(it.amount) || tier.price) : tier.price;
      lines.push({ unit, qty });
    }
    const d = cpnDiscount(c, ev, lines);
    if (d > 0) out[ev.id] = d;
  }
  const discount = round2(Object.values(out).reduce((a, b) => a + b, 0));
  if (!discount) fail(400, `Coupon "${c.code}" doesn't apply to the tickets in your cart`);
  return { code: c.code, label: cpnLabel(c), discount, byEvent: out };
});

// ==================== Email campaigns ====================
// Admin: email all organizers, all attendees, everyone, or the guests of chosen events.
// Organizers: email the guests of their own events (current or past), or people who might like an event.
// "People who might like it": guests of similar events (same category and/or organizer) who don't have tickets yet.
// Send now or schedule; big lists go out in small batches in the background. Every email carries an unsubscribe link.
// Admin → Settings → Email contacts decides whose addresses are collected into the contacts list.
const CAMP_MATCH = ['category', 'organizer', 'either'];
const CAMP_SOURCES = ['attendeeAccounts', 'buyers', 'holders', 'organizerAccounts', 'organizerDirectory'];
const CAMP_BATCH = 8; // emails per tick (every 5 s) — stays under email providers' rate limits
function campInit() {
  db.campaigns ||= [];
  db.unsubscribed ||= {};
  const S = { autoSuggest: false, autoMatch: 'either', autoDelayHours: 1, autoSince: '', organizerEmails: true, orgDailyLimit: 10, ...(db.settings.campaigns || {}) };
  S.sources = { attendeeAccounts: true, buyers: true, holders: true, organizerAccounts: true, organizerDirectory: true, ...(S.sources || {}) };
  db.settings.campaigns = S;
  if (!db.settings.unsubKey) { db.settings.unsubKey = crypto.randomBytes(24).toString('hex'); saveDb(); }
  return S;
}
const CS = () => campInit();
const lcMail = (e) => String(e || '').trim().toLowerCase();
const okMail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const unsubToken = (email) => crypto.createHmac('sha256', db.settings.unsubKey).update(lcMail(email)).digest('hex').slice(0, 24);
const unsubLink = (email) => `${site()}/api/unsubscribe?e=${encodeURIComponent(lcMail(email))}&t=${unsubToken(email)}`;
function eventGuests(evId) {
  const src = CS().sources, out = new Map();
  const add = (email, name) => { const k = lcMail(email); if (okMail(k) && !out.has(k)) out.set(k, { email: k, name: name || '' }); };
  for (const o of db.orders) {
    if (o.eventId !== evId || o.status === 'refunded') continue;
    if (src.buyers) add(o.buyerEmail, o.buyerName);
    if (src.holders) for (const t of o.tickets || []) add(t.holderEmail, t.holderName);
  }
  return out;
}
function contactGroups() {
  const src = CS().sources;
  const att = new Map(), org = new Map();
  const put = (m, email, name, from) => { const k = lcMail(email); if (!okMail(k)) return; const c = m.get(k); if (c) { if (!c.name && name) c.name = name; c.from.add(from); } else m.set(k, { email: k, name: name || '', from: new Set([from]) }); };
  for (const u of db.users) {
    if (u.suspended) continue;
    if (u.role === 'user' && src.attendeeAccounts) put(att, u.email, u.name, 'Attendee account');
    if (u.role === 'organizer' && src.organizerAccounts) put(org, u.email, u.organization || u.name, 'Organizer account');
  }
  if (src.organizerDirectory) for (const o of db.organizers || []) put(org, o.email, o.name, 'Organizer directory');
  for (const o of db.orders) {
    if (o.status === 'refunded') continue;
    if (src.buyers) put(att, o.buyerEmail, o.buyerName, 'Ticket buyer');
    if (src.holders) for (const t of o.tickets || []) put(att, t.holderEmail, t.holderName, 'Guest on a ticket');
  }
  // admins are never in the lists; organizers aren't counted twice as attendees
  for (const u of db.users) if (u.role === 'admin') { att.delete(lcMail(u.email)); org.delete(lcMail(u.email)); }
  for (const k of org.keys()) att.delete(k);
  return { att, org };
}
function campAudience(audience, owner, eventId, match) {
  const out = new Map();
  const merge = (m) => { for (const [k, v] of m) if (!out.has(k)) out.set(k, { email: v.email, name: v.name }); };
  const isAdmin = owner.role === 'admin';
  const adminOnly = () => { if (!isAdmin) fail(403, 'Only administrators can email that group'); };
  const mine = db.events.filter((e) => isAdmin || e.organizerId === owner.id);
  const a = String(audience || '');
  if (a === 'organizers') { adminOnly(); merge(contactGroups().org); }
  else if (a === 'attendees') { adminOnly(); merge(contactGroups().att); }
  else if (a === 'everyone') { adminOnly(); const g = contactGroups(); merge(g.org); merge(g.att); }
  else if (a === 'myGuests') { for (const e of mine) merge(eventGuests(e.id)); }
  else if (a.startsWith('event:') || a.startsWith('events:')) {
    const ids = [...new Set(a.slice(a.indexOf(':') + 1).split(',').filter(Boolean))];
    if (!ids.length) fail(400, 'Pick at least one event');
    for (const id of ids) { const ev = mine.find((e) => e.id === id) || fail(400, 'Pick one of your events'); merge(eventGuests(ev.id)); }
  } else if (a === 'similar') {
    const ev = db.events.find((e) => e.id === eventId) || fail(400, 'Pick the event you want to promote');
    if (!isAdmin && ev.organizerId !== owner.id) fail(403, 'You can only promote your own events');
    const how = CAMP_MATCH.includes(match) ? match : CS().autoMatch;
    for (const e of mine) {
      if (e.id === ev.id) continue;
      const cat = e.category === ev.category, org = e.organizerId === ev.organizerId;
      if (how === 'category' ? cat : how === 'organizer' ? org : cat || org) merge(eventGuests(e.id));
    }
    for (const k of eventGuests(ev.id).keys()) out.delete(k); // they already have tickets
  } else fail(400, 'Pick who should get this email');
  for (const k of [...out.keys()]) if (db.unsubscribed[k]) out.delete(k);
  return out;
}
function campDraft(ev) {
  const where = [ev.venue, ev.city].filter(Boolean).join(', ');
  const about = shortText(ev.description || '');
  return {
    subject: `You might like this: ${ev.title}`,
    message: `We thought you'd love this one!\n\n${ev.title} is happening on ${when(ev.startsAt)}${where ? ` at ${where}` : ''}.${about ? `\n\n${about}` : ''}\n\nTickets are on sale now on TicketJunkies. Grab yours before they're gone!`,
  };
}
function campEmailHtml(c, r, ev) {
  const first = String(r.name || '').trim().split(/\s+/)[0];
  const paras = String(c.message).split(/\n{2,}/).map((p) => `<p>${h(p).replace(/\n/g, '<br>')}</p>`).join('');
  const img = ev && ev.imageUrl ? `<p style="margin:16px 0"><a href="${h(eventLink(ev))}"><img src="${h(/^https?:/i.test(ev.imageUrl) ? ev.imageUrl : site() + ev.imageUrl)}" alt="${h(ev.title)}" width="544" style="display:block;width:100%;max-width:544px;height:auto;border-radius:12px;border:0"></a></p>` : '';
  return emailLayout({
    siteUrl: site(), heading: c.subject, preheader: String(c.message).replace(/\s+/g, ' ').slice(0, 110),
    bodyHtml: `${first ? `<p>Hi ${h(first)},</p>` : ''}${paras}${ev ? img + detailTable(evRows(ev)) : ''}`,
    cta: ev ? { label: 'Get tickets', url: eventLink(ev) } : { label: 'Browse events', url: site() },
    footerNote: c.fromName ? `Sent by ${c.fromName} through TicketJunkies.` : '',
    footerHtml: `You're getting this because you have a TicketJunkies account or bought tickets on TicketJunkies. <a href="${h(unsubLink(r.email))}" style="color:#84d65f">Unsubscribe</a>`,
  });
}
function campOwner(c) { return db.users.find((u) => u.id === c.ownerId) || (c.ownerRole === 'admin' ? { id: null, role: 'admin' } : null); }
// Starts a campaign: works out who gets it, then the queue is sent in batches.
function campStart(c) {
  const owner = campOwner(c);
  const ev = c.eventId ? db.events.find((e) => e.id === c.eventId) : null;
  if (c.eventId && (!ev || ev.status === 'cancelled')) { Object.assign(c, { status: 'cancelled', detail: 'The event was removed or cancelled, so nothing was sent.' }); return 0; }
  if (!owner || owner.suspended) { Object.assign(c, { status: 'cancelled', detail: 'The sender account no longer exists or is suspended.' }); return 0; }
  if (owner.role === 'organizer' && !CS().organizerEmails) { Object.assign(c, { status: 'cancelled', detail: 'Guest emails from organizers are turned off in Admin → Settings.' }); return 0; }
  let list;
  try { list = [...campAudience(c.audience, owner, c.eventId, c.match).values()]; }
  catch (e) { Object.assign(c, { status: 'failed', detail: e.message }); return 0; }
  const total = list.length;
  Object.assign(c, { status: 'sending', queue: [...list], total, sentCount: 0, startedAt: new Date().toISOString() });
  campPump(c, CAMP_BATCH);
  return total;
}
function campPump(c, n) {
  const ev = c.eventId ? db.events.find((e) => e.id === c.eventId) : null;
  for (const r of (c.queue || []).splice(0, n)) {
    if (db.unsubscribed[r.email]) { c.total = Math.max(0, (c.total || 1) - 1); continue; }
    notifier.email({ to: r.email, subject: c.subject, tag: 'campaign', ref: c.id, unsub: unsubLink(r.email), html: campEmailHtml(c, r, ev),
      text: `${c.subject}\n\n${c.message}\n\n${ev ? `Get tickets: ${eventLink(ev)}\n\n` : ''}Unsubscribe: ${unsubLink(r.email)}` });
    c.sentCount = (c.sentCount || 0) + 1;
  }
  if (!(c.queue || []).length) { delete c.queue; c.status = 'sent'; c.sentAt = new Date().toISOString(); }
}
function campTick() {
  if (!db) return;
  const S = CS();
  const now = Date.now();
  let changed = false;
  // remember when each event first went live, so turning on auto-suggest never emails about older events
  for (const ev of db.events) if (ev.status === 'published' && !ev.publishedAt) { ev.publishedAt = new Date(now).toISOString(); changed = true; }
  if (S.autoSuggest) {
    for (const ev of db.events) {
      if (ev.status !== 'published' || ev.autoPromo || new Date(ev.startsAt).getTime() < now) continue;
      if (S.autoSince && (ev.publishedAt || '') < S.autoSince) continue;
      const c = { id: newId('cmp'), ownerId: null, ownerRole: 'admin', fromName: '', audience: 'similar', match: S.autoMatch, eventId: ev.id, ...campDraft(ev),
        sendAt: new Date(now + S.autoDelayHours * 3600e3).toISOString(), status: 'scheduled', auto: true, createdAt: new Date().toISOString() };
      ev.autoPromo = c.id;
      db.campaigns.unshift(c);
      changed = true;
    }
  }
  for (const c of db.campaigns) if (c.status === 'scheduled' && new Date(c.sendAt).getTime() <= now) { campStart(c); changed = true; }
  let budget = CAMP_BATCH;
  for (const c of [...db.campaigns].reverse()) if (c.status === 'sending' && budget > 0) { const before = c.sentCount; campPump(c, budget); budget -= Math.max(1, c.sentCount - before); changed = true; }
  if (db.campaigns.length > 300) { db.campaigns.length = 300; changed = true; }
  if (changed) saveDb();
}
setTimeout(() => { try { campTick(); } catch (e) { console.error('[campaigns]', e); } }, 5000).unref();
setInterval(() => { try { campTick(); } catch (e) { console.error('[campaigns]', e); } }, 5000).unref();

const AUD_LABEL = { organizers: 'All organizers', attendees: 'All attendees', everyone: 'Everyone (organizers + attendees)', myGuests: 'All my past guests', similar: 'People who might like the event' };
function campAudLabel(a) {
  const m = /^events?:(.*)$/.exec(String(a));
  if (!m) return AUD_LABEL[a] || a;
  const t = m[1].split(',').map((id) => (db.events.find((e) => e.id === id) || {}).title).filter(Boolean);
  return t.length ? `Guests of ${t.length > 2 ? `${t.slice(0, 2).join(', ')} + ${t.length - 2} more` : t.join(' & ')}` : 'Guests of removed events';
}
function campView(c) {
  const ev = c.eventId ? db.events.find((e) => e.id === c.eventId) : null;
  const owner = db.users.find((u) => u.id === c.ownerId);
  return {
    id: c.id, audience: c.audience, audienceLabel: campAudLabel(c.audience),
    eventId: c.eventId || '', eventTitle: ev ? ev.title : '', subject: c.subject, message: c.message, sendAt: c.sendAt, status: c.status,
    sentAt: c.sentAt || null, sentCount: c.sentCount || 0, total: c.total || c.sentCount || 0, auto: !!c.auto, detail: c.detail || '', createdAt: c.createdAt,
    from: c.auto ? 'Automatic suggestion' : owner ? (owner.role === 'organizer' ? owner.organization || owner.name : owner.name) : 'Admin',
  };
}
function campEvents(user) {
  const now = Date.now();
  return db.events.filter((e) => user.role === 'admin' || e.organizerId === user.id)
    .filter((e) => e.status !== 'draft' || e.organizerId === user.id)
    .sort((a, b) => String(b.startsAt).localeCompare(String(a.startsAt)))
    .map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt, status: e.status, category: e.category, upcoming: new Date(e.endsAt || e.startsAt).getTime() > now, guests: eventGuests(e.id).size }));
}
function campGate(req) {
  const user = requireOrganizer(req);
  if (user.role === 'organizer' && !CS().organizerEmails) fail(403, 'Guest emails are turned off by the TicketJunkies administrator.');
  return user;
}
const emailOn = () => !!(N().emailEnabled && N().resendApiKey);
route('GET', '/api/campaigns', ({ req }) => {
  const user = campGate(req);
  const S = CS();
  const list = db.campaigns.filter((c) => user.role === 'admin' || c.ownerId === user.id).slice(0, 100).map(campView);
  return { campaigns: list, events: campEvents(user), isAdmin: user.role === 'admin', settings: user.role === 'admin' ? S : null, emailOn: emailOn(), dailyLimit: S.orgDailyLimit };
});
route('GET', '/api/campaigns/count', ({ req, query }) => {
  const user = campGate(req);
  return { count: campAudience(query.get('audience'), user, query.get('eventId') || '', query.get('match') || '').size };
});
route('POST', '/api/campaigns/draft', ({ req, body }) => {
  const user = campGate(req);
  const ev = db.events.find((e) => e.id === body.eventId);
  if (!ev || (user.role !== 'admin' && ev.organizerId !== user.id)) fail(400, 'Pick one of your events first');
  return campDraft(ev);
});
route('POST', '/api/campaigns', ({ req, body }) => {
  const user = campGate(req);
  const S = CS();
  const subject = String(body.subject || '').trim(), message = String(body.message || '').trim();
  if (!subject) fail(400, 'Add a subject line');
  if (subject.length > 150) fail(400, 'The subject is too long (150 characters max)');
  if (!message) fail(400, 'Write your message');
  if (message.length > 5000) fail(400, 'The message is too long (5,000 characters max)');
  const eventId = String(body.eventId || '');
  if (eventId) { const ev = db.events.find((e) => e.id === eventId); if (!ev || (user.role !== 'admin' && ev.organizerId !== user.id)) fail(400, 'Pick one of your events to link'); }
  const match = CAMP_MATCH.includes(body.match) ? body.match : '';
  const count = campAudience(body.audience, user, eventId, match).size; // also checks the audience is allowed
  const fromName = user.role === 'organizer' ? user.organization || user.name : '';
  if (body.test) {
    const c = { subject: `[TEST] ${subject}`, message, fromName };
    const ev = eventId ? db.events.find((e) => e.id === eventId) : null;
    notifier.email({ to: user.email, subject: c.subject, tag: 'campaign.test', test: true, html: campEmailHtml(c, { email: user.email, name: user.name }, ev), text: `${subject}\n\n${message}` });
    return { test: true, sentTo: user.email, count };
  }
  if (!count) fail(400, 'Nobody is in that group yet, so there is no one to email');
  if (user.role !== 'admin') {
    const day = Date.now() - 86400e3;
    if (db.campaigns.filter((c) => c.ownerId === user.id && new Date(c.createdAt).getTime() > day).length >= S.orgDailyLimit) fail(429, `You can create up to ${S.orgDailyLimit} email campaigns a day`);
  }
  let sendAt = new Date();
  if (body.sendAt) {
    const t = new Date(body.sendAt);
    if (isNaN(t)) fail(400, 'Pick a valid date and time to send');
    if (t.getTime() < Date.now() - 60e3) fail(400, 'Pick a time in the future (or choose Send now)');
    if (t.getTime() > Date.now() + 366 * 86400e3) fail(400, 'You can schedule up to one year ahead');
    sendAt = t;
  }
  const c = { id: newId('cmp'), ownerId: user.id, ownerRole: user.role, fromName, audience: String(body.audience), match, eventId, subject, message,
    sendAt: sendAt.toISOString(), status: 'scheduled', auto: false, createdAt: new Date().toISOString() };
  db.campaigns.unshift(c);
  const n = sendAt.getTime() <= Date.now() + 1000 ? campStart(c) : null;
  saveDb();
  return { campaign: campView(c), count: n ?? count };
});
route('POST', '/api/campaigns/:id/cancel', ({ req, params }) => {
  const user = requireOrganizer(req);
  CS();
  const c = db.campaigns.find((x) => x.id === params.id);
  if (!c || (user.role !== 'admin' && c.ownerId !== user.id)) fail(404, 'Campaign not found');
  if (c.status !== 'scheduled' && c.status !== 'sending') fail(400, 'Only scheduled emails can be cancelled');
  const left = (c.queue || []).length;
  delete c.queue;
  c.detail = c.status === 'sending' ? `Stopped by ${user.name} after ${c.sentCount} emails (${left} not sent)` : `Cancelled by ${user.name}`;
  c.status = 'cancelled';
  saveDb();
  return { campaign: campView(c) };
});
route('PUT', '/api/admin/campaign-settings', ({ req, body }) => {
  requireAdmin(req);
  const S = { ...CS(), sources: { ...CS().sources } };
  if (body.autoSuggest !== undefined) { const on = !!body.autoSuggest; if (on && !S.autoSuggest) S.autoSince = new Date().toISOString(); S.autoSuggest = on; }
  if (body.autoMatch !== undefined) { if (!CAMP_MATCH.includes(body.autoMatch)) fail(400, 'Pick how events are matched'); S.autoMatch = body.autoMatch; }
  if (body.autoDelayHours !== undefined) { const n = Number(body.autoDelayHours); if (![0, 1, 6, 24, 48].includes(n)) fail(400, 'Pick when to send'); S.autoDelayHours = n; }
  if (body.organizerEmails !== undefined) S.organizerEmails = !!body.organizerEmails;
  if (body.orgDailyLimit !== undefined) { const n = Number(body.orgDailyLimit); if (!Number.isInteger(n) || n < 1 || n > 100) fail(400, 'The daily limit must be between 1 and 100'); S.orgDailyLimit = n; }
  if (body.sources && typeof body.sources === 'object') for (const k of CAMP_SOURCES) if (body.sources[k] !== undefined) S.sources[k] = !!body.sources[k];
  db.settings.campaigns = S;
  saveDb();
  return { settings: S, contacts: contactsSummary() };
});
function contactsSummary() {
  const g = contactGroups();
  const un = (m) => [...m.keys()].filter((k) => db.unsubscribed[k]).length;
  const by = {};
  for (const m of [g.att, g.org]) for (const c of m.values()) for (const f of c.from) by[f] = (by[f] || 0) + 1;
  return { attendees: g.att.size, organizers: g.org.size, unsubscribed: un(g.att) + un(g.org), bySource: by, emailOn: emailOn() };
}
route('GET', '/api/admin/contacts', ({ req }) => { requireAdmin(req); CS(); return contactsSummary(); });
route('GET', '/api/admin/contacts.csv', ({ req, res }) => {
  requireAdmin(req);
  CS();
  const g = contactGroups();
  const rows = [['Email', 'Name', 'Type', 'Collected from', 'Unsubscribed']];
  for (const [m, type] of [[g.org, 'Organizer'], [g.att, 'Attendee']]) for (const c of m.values()) rows.push([c.email, c.name, type, [...c.from].join('; '), db.unsubscribed[c.email] ? 'Yes' : '']);
  const esc = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  const buf = Buffer.from('\ufeff' + rows.map((r) => r.map(esc).join(',')).join('\r\n'), 'utf8');
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Length': buf.length, 'Content-Disposition': 'attachment; filename="TicketJunkies-contacts.csv"', 'Cache-Control': 'no-store' });
  res.end(buf);
  return RAW_SENT;
});
// v3.0.8: one-click unsubscribe from the inbox's own button (List-Unsubscribe-Post)
route('POST', '/api/unsubscribe', ({ res, query }) => {
  const e = lcMail(query.get('e')), t = String(query.get('t') || '');
  const ok = e && t.length === 24 && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(unsubToken(e)));
  if (ok) { db.unsubscribed[e] = new Date().toISOString(); saveDb(); }
  res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(ok ? 'Unsubscribed' : 'Link not valid');
  return RAW_SENT;
});
route('GET', '/api/unsubscribe', ({ res, query }) => {
  CS();
  const e = lcMail(query.get('e')), t = String(query.get('t') || '');
  const ok = e && t.length === 24 && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(unsubToken(e)));
  if (ok) { db.unsubscribed[e] = new Date().toISOString(); saveDb(); }
  const msg = ok ? `<h1>You're unsubscribed</h1><p><strong>${h(e)}</strong> won't get promotional emails from TicketJunkies any more. You'll still get your tickets and order emails.</p>` : '<h1>Link not valid</h1><p>This unsubscribe link is incomplete or has expired.</p>';
  res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe</title></head><body style="font-family:system-ui,sans-serif;max-width:560px;margin:60px auto;padding:0 20px;color:#1b1f2a;text-align:center">${msg}<p><a href="${h(site())}" style="color:#eb742a;font-weight:700">Back to TicketJunkies</a></p></body></html>`);
  return RAW_SENT;
});

// ==================== Popular cities (Admin → Cities; "Popular Cities" section on the home page; #/city/<slug>) ====================
const CITY_SEED = [{"slug":"bahamas","name":"Bahamas","region":"Caribbean","matches":["Nassau","Freeport","Paradise Island","Grand Bahama","New Providence","Exuma","Eleuthera","Bimini","Abaco","Andros","Long Island Bahamas","Cable Beach"],"description":"Island parties, beach festivals and Junkanoo rhythms, from Nassau and Paradise Island to Freeport and the Out Islands.","image":"bahamas.jpg","photoCredit":"Photo: Whoisjohngalt, CC0 (Wikimedia Commons)","order":1},{"slug":"new-york-city","name":"New York City","region":"New York, USA","matches":["New York","NYC","Manhattan","Brooklyn","Bronx","Queens","Staten Island"],"description":"Concerts, Broadway nights and nonstop nightlife in the city that never sleeps.","image":"new-york-city.jpg","photoCredit":"Photo: Rhododendrites, CC BY-SA 4.0 (Wikimedia Commons)","order":2},{"slug":"los-angeles","name":"Los Angeles","region":"California, USA","matches":["Hollywood","West Hollywood","Santa Monica","Long Beach","Inglewood","Downtown LA"],"description":"Hollywood premieres, rooftop parties and big-stage shows under the California sun.","image":"los-angeles.jpg","photoCredit":"Photo: Levi Clancy, CC BY-SA 4.0 (Wikimedia Commons)","order":3},{"slug":"miami","name":"Miami","region":"Florida, USA","matches":["Miami Beach","South Beach","Wynwood","Brickell","North Miami","Miami Gardens"],"description":"Beach clubs, Latin beats and art-week parties along Biscayne Bay.","image":"miami.jpg","photoCredit":"Photo: Wilfredor, CC0 (Wikimedia Commons)","order":4},{"slug":"las-vegas","name":"Las Vegas","region":"Nevada, USA","matches":["Vegas","The Strip","Henderson","North Las Vegas"],"description":"Residencies, pool parties and headline shows on the Strip.","image":"las-vegas.jpg","photoCredit":"Photo: Eric Kilby, CC BY-SA 2.0 (Wikimedia Commons)","order":5},{"slug":"atlanta","name":"Atlanta","region":"Georgia, USA","matches":["ATL","Decatur","Buckhead","Midtown Atlanta"],"description":"Concerts, day parties and food festivals all year in the home of Southern hip-hop.","image":"atlanta.jpg","photoCredit":"Photo: AtlChampion, CC BY-SA 4.0 (Wikimedia Commons)","order":6},{"slug":"houston","name":"Houston","region":"Texas, USA","matches":["H-Town"],"description":"Rodeo season, live music and big nights out in Space City.","image":"houston.jpg","photoCredit":"Photo: David Daniel Turner, CC BY 4.0 (Wikimedia Commons)","order":7},{"slug":"chicago","name":"Chicago","region":"Illinois, USA","matches":["Chi-Town"],"description":"Summer music festivals, comedy clubs and lakefront parties.","image":"chicago.jpg","photoCredit":"Photo: ajay_suresh, CC BY 2.0 (Wikimedia Commons)","order":8},{"slug":"orlando","name":"Orlando","region":"Florida, USA","matches":["Kissimmee","Lake Buena Vista"],"description":"Theme-park nights, festivals and family events in the sunshine.","image":"orlando.jpg","photoCredit":"Photo: OrlandoThings.com, CC BY-SA 4.0 (Wikimedia Commons)","order":9},{"slug":"washington-dc","name":"Washington, D.C.","region":"USA","matches":["Washington DC","Washington D.C.","DC"],"description":"Monuments by day, go-go, jazz and club nights in the capital after dark.","image":"washington-dc.jpg","photoCredit":"Photo: Matti Blume, CC BY-SA 4.0 (Wikimedia Commons)","order":10},{"slug":"toronto","name":"Toronto","region":"Ontario, Canada","matches":["Mississauga","Scarborough","Brampton"],"description":"Caribana weekend, festivals and a buzzing club scene north of the border.","image":"toronto.jpg","photoCredit":"Photo: Dillan Payne, CC BY-SA 4.0 (Wikimedia Commons)","order":11},{"slug":"kingston","name":"Kingston","region":"Jamaica","matches":["New Kingston","Half Way Tree","Portmore"],"description":"Reggae and dancehall nights, sound clashes and culture in Jamaica's capital.","image":"kingston.jpg","photoCredit":"Photo: Wikimedia Commons, CC BY-SA 3.0 (Wikimedia Commons)","order":12}];
/** The cities list, filled once with the bundled popular cities (photos in /public/cities). */
function citiesList() {
  if (!db.settings.citiesSeeded) {
    db.cities = Array.isArray(db.cities) ? db.cities : [];
    const now = new Date().toISOString();
    for (const c of CITY_SEED) if (!db.cities.some((x) => norm(x.name) === norm(c.name))) db.cities.push({ id: newId('city'), slug: c.slug, name: c.name, region: c.region, matches: c.matches, description: c.description, imageUrl: '/cities/' + c.image, photoCredit: c.photoCredit, order: c.order, listed: true, createdAt: now });
    db.settings.citiesSeeded = true;
    saveDb();
  }
  return db.cities || [];
}
const cityWords = (s) => ' ' + norm(s).replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
/** An event is in a city when its city (or address) contains the city name or one of its other names. */
function eventInCity(e, c) {
  const hay = cityWords([e.city, e.address].join(' '));
  return [c.name, ...(c.matches || [])].some((n) => { const w = cityWords(n); return w.trim() && hay.includes(w); });
}
function cityCounts(c) {
  const now = Date.now();
  const evs = db.events.filter((e) => e.status === 'published' && eventInCity(e, c));
  return { upcoming: evs.filter((e) => new Date(e.endsAt).getTime() > now).length, events: evs.length };
}
const publicCity = (c) => ({ id: c.id, slug: c.slug, name: c.name, region: c.region || '', description: c.description || '', imageUrl: c.imageUrl || '', photoCredit: c.photoCredit || '' });
const cityOrder = (a, b) => (a.order || 999) - (b.order || 999) || a.name.localeCompare(b.name);
function cityInput(b) {
  const name = str(b.name, { name: 'City name', max: 80, required: true });
  const region = str(b.region, { name: 'Country / region', max: 80 });
  const raw = Array.isArray(b.matches) ? b.matches : String(b.matches || '').split(',');
  const matches = [];
  for (const m of raw) { const v = String(m ?? '').trim().replace(/\s+/g, ' '); if (!v) continue; if (v.length > 60) fail(400, 'Each other name must be 60 characters or less'); if (!matches.some((x) => norm(x) === norm(v))) matches.push(v); }
  if (matches.length > 25) fail(400, 'Add up to 25 other names');
  const description = str(b.description, { name: 'Description', max: 1000 });
  const imageUrl = cleanImageUrl(b.imageUrl);
  const photoCredit = str(b.photoCredit, { name: 'Photo credit', max: 200 });
  const order = b.order === '' || b.order == null ? 999 : Number(b.order);
  if (!Number.isInteger(order) || order < 0 || order > 999) fail(400, 'Order must be a whole number from 0 to 999');
  const listed = b.listed === undefined ? true : b.listed !== false && b.listed !== 'false' && b.listed !== '';
  return { name, region, matches, description, imageUrl, photoCredit, order, listed };
}
function uniqueCitySlug(name, id) {
  const base = slugify(name) || 'city'; let s = base, n = 2;
  while (citiesList().some((c) => c.slug === s && c.id !== id)) s = base + '-' + n++;
  return s;
}
route('GET', '/api/cities', () => ({ cities: citiesList().filter((c) => c.listed !== false).sort(cityOrder).map((c) => ({ ...publicCity(c), ...cityCounts(c) })) }));
route('GET', '/api/cities/:id', ({ req, params }) => {
  const c = citiesList().find((x) => (x.id === params.id || x.slug === params.id) && x.listed !== false) || fail(404, 'City not found');
  const viewer = currentUser(req);
  const now = Date.now();
  const evs = db.events.filter((e) => e.status === 'published' && eventInCity(e, c));
  const upcoming = evs.filter((e) => new Date(e.endsAt).getTime() > now).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)).map((e) => publicEvent(e, viewer));
  const past = evs.filter((e) => new Date(e.endsAt).getTime() <= now).sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt)).slice(0, 60)
    .map((e) => ({ id: e.id, url: eventPath(e), title: e.title, category: e.category, description: e.description, startsAt: e.startsAt, endsAt: e.endsAt, venue: e.venue, city: e.city, imageUrl: e.imageUrl || '', sessionLabel: e.sessionLabel || '', organizers: eventOrganizers(e) }));
  return { city: publicCity(c), upcoming, past };
});
route('GET', '/api/admin/cities', ({ req }) => {
  requireAdmin(req);
  return { cities: citiesList().slice().sort(cityOrder).map((c) => ({ ...c, ...cityCounts(c) })) };
});
route('POST', '/api/admin/cities', ({ req, body }) => {
  const admin = requireAdmin(req);
  const data = cityInput(body);
  if (citiesList().some((c) => norm(c.name) === norm(data.name))) fail(409, 'This city is already in the list');
  const c = { id: newId('city'), slug: uniqueCitySlug(data.name), ...data, createdById: admin.id, createdAt: new Date().toISOString() };
  db.cities.push(c); saveDb();
  return { city: { ...c, ...cityCounts(c) } };
});
route('PUT', '/api/admin/cities/:id', ({ req, body, params }) => {
  requireAdmin(req);
  const c = citiesList().find((x) => x.id === params.id) || fail(404, 'City not found');
  const data = cityInput({ ...c, ...body });
  if (db.cities.some((x) => x.id !== c.id && norm(x.name) === norm(data.name))) fail(409, 'Another city already has this name');
  if (norm(data.name) !== norm(c.name)) c.slug = uniqueCitySlug(data.name, c.id);
  Object.assign(c, data, { updatedAt: new Date().toISOString() });
  saveDb();
  return { city: { ...c, ...cityCounts(c) } };
});
route('DELETE', '/api/admin/cities/:id', ({ req, params }) => {
  requireAdmin(req);
  const i = citiesList().findIndex((x) => x.id === params.id);
  if (i < 0) fail(404, 'City not found');
  db.cities.splice(i, 1); saveDb();
  return { ok: true };
});

// ==================== Public venues (Admin → Venues; "Venues" section on the home page; #/venue/<id>) ====================
const VENUE_SOCIALS = ['instagram', 'facebook', 'x', 'tiktok', 'youtube'];
function venueExtras(b) {
  const description = str(b.description, { name: 'Description', max: 3000 });
  const email = str(b.email, { name: 'Venue email', max: 160 }).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid venue email address');
  let website = str(b.website, { name: 'Website', max: 200 });
  if (website && !/^https?:\/\//i.test(website)) website = 'https://' + website;
  if (website && !/^https?:\/\/[^\s"'<>]+\.[^\s"'<>]+$/i.test(website)) fail(400, 'Enter a valid website address');
  const socials = {};
  const sIn = b.socials && typeof b.socials === 'object' ? b.socials : {};
  for (const k of VENUE_SOCIALS) { const v = str(sIn[k], { name: 'Social link', max: 200 }); if (v) { if (/[\s"'<>]/.test(v)) fail(400, 'Social links cannot contain spaces'); socials[k] = v; } }
  const imageUrl = cleanImageUrl(b.imageUrl);
  const gallery = (Array.isArray(b.gallery) ? b.gallery : []).map((u) => cleanImageUrl(u)).filter(Boolean);
  if (gallery.length > 8) fail(400, 'A venue can have up to 8 extra photos');
  const listed = b.listed === undefined ? true : b.listed !== false && b.listed !== 'false' && b.listed !== '';
  const photoCredit = str(b.photoCredit, { name: 'Photo credit', max: 200 });
  return { description, email, website, socials, imageUrl, gallery, listed, photoCredit };
}
/** Events held at a saved venue (main venue or one of the extra venues), matched by name. */
function venueEventsOf(v) { const n = norm(v.name); return db.events.filter((e) => eventVenueNames(e).some((x) => norm(x) === n)); }
function venueIdFor(name, city) {
  const n = norm(name); if (!n) return null;
  const hit = (db.venues || []).find((v) => v.listed !== false && norm(v.name) === n && (!city || !v.city || norm(v.city) === norm(city)));
  return hit ? hit.id : null;
}
function publicVenue(v) {
  return { id: v.id, name: v.name, address: v.address || '', city: v.city || '', phone: v.phone || '', capacity: v.capacity || null,
    lat: Number.isFinite(v.lat) ? v.lat : null, lng: Number.isFinite(v.lng) ? v.lng : null, geoPrecision: v.geoPrecision || null,
    description: v.description || '', email: v.email || '', website: v.website || '', socials: v.socials || {}, imageUrl: v.imageUrl || '', gallery: v.gallery || [], photoCredit: v.photoCredit || '' };
}
// Bundled photos (public/venues) for saved venues that have none yet: real places get real photos, made-up demo venues a fitting one.
// Each venue gets its photo once, so a photo the admin removes is not put back.
const VENUE_PHOTOS = [{"slug":"arawak-cay","image":"arawak-cay.jpg","names":["Arawak Cay"],"photoCredit":"Photo: LittleT889, CC BY 4.0 (Wikimedia Commons)"},{"slug":"rawson-square","image":"rawson-square.jpg","names":["Rawson Square"],"photoCredit":"Photo: Rüdiger Stehn from Kiel, Deutschland, CC BY-SA 2.0 (Wikimedia Commons)"},{"slug":"paradise-beach-grounds","image":"paradise-beach-grounds.jpg","names":["Paradise Beach Grounds"],"photoCredit":"Photo: Rüdiger Stehn from Kiel, Deutschland, CC BY-SA 2.0 (Wikimedia Commons)"},{"slug":"club-velocity","image":"club-velocity.jpg","names":["Club Velocity"],"photoCredit":"Photo: Lanisha Cole, CC BY-SA 4.0 (Wikimedia Commons)"},{"slug":"the-grand-theatre","image":"the-grand-theatre.jpg","names":["The Grand Theatre","Grand Theatre"],"photoCredit":"Photo: Brian, CC BY 2.0 (Wikimedia Commons)"},{"slug":"innovation-hub","image":"innovation-hub.jpg","names":["Innovation Hub"],"photoCredit":"Photo: WAO Coworking, CC BY-SA 4.0 (Wikimedia Commons)"},{"slug":"captains-deck","image":"captains-deck.jpg","names":["Captain's Deck Nassau, Bahamas","Captain's Deck","Captains Deck"],"photoCredit":"Photo: Larry D. Moore, CC BY 4.0 (Wikimedia Commons)"}];
function applyVenuePhotos() {
  const done = (db.settings.venuePhotosDone ||= {});
  let changed = false;
  for (const v of db.venues || []) {
    if (done[v.id]) continue;
    const hit = VENUE_PHOTOS.find((p) => p.names.some((n) => norm(n) === norm(v.name)));
    if (!hit) continue;
    done[v.id] = hit.slug; changed = true;
    if (!v.imageUrl) { v.imageUrl = '/venues/' + hit.image; v.photoCredit = hit.photoCredit; }
  }
  if (changed) saveDb();
}
// ---------- "What's happening in your town" (home page section; Admin → Your Town) ----------
// v3.0.39: no location buttons or venue list. Flyers of upcoming events in a layout the admin picks, each with an
// optional description and a "Find out more" link (set per event in Admin → Your Town; blank link = the event page).
const TOWN_DEF = { on: true, title: "📍 What's Happening in Your Town", subtitle: 'Upcoming events near you', display: 'flyers', layout: 'grid', cols: 4, fit: 'whole', perArea: 8 };
const TOWN_LAYOUTS = ['grid', 'list', 'carousel'], TOWN_FITS = ['whole', 'fill'];
function townCfg() {
  const t = db.settings.town || {};
  const c = { ...TOWN_DEF, ...t, items: t.items && typeof t.items === 'object' ? t.items : {} };
  if (c.subtitle === 'Pick a place to see what is on near you') c.subtitle = TOWN_DEF.subtitle; // old default (location buttons are gone)
  if (!TOWN_LAYOUTS.includes(c.layout)) c.layout = 'grid';
  if (!TOWN_FITS.includes(c.fit)) c.fit = 'whole';
  if (!['flyers', 'cards'].includes(c.display)) c.display = 'flyers';
  for (const k of ['kinds', 'places', 'defaultKind', 'showVenues', 'showEmpty']) delete c[k]; // from v3.0.37, no longer used
  return c;
}
// upcoming in-person events, soonest first; a repeating event shows once with "+N more dates"
function townEvents(viewer) {
  const seen = new Map(), out = [];
  for (const e of upcomingPublished().filter((x) => x.format !== 'virtual').sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt))) {
    if (e.seriesId) { if (seen.has(e.seriesId)) { seen.get(e.seriesId).moreDates++; continue; } const pe = { ...publicEvent(e, viewer), moreDates: 0 }; seen.set(e.seriesId, pe); out.push(pe); }
    else out.push(publicEvent(e, viewer));
    if (out.length >= 200) break;
  }
  return out;
}
function townLink(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (s.length > 500) fail(400, 'A Find out more link must be 500 characters or fewer');
  if (/[\s<>"'`]/.test(s)) fail(400, 'A Find out more link cannot contain spaces or quotes: ' + s.slice(0, 60));
  if (/^(https?:\/\/|\/|#\/|mailto:|tel:)/i.test(s)) return s;
  if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/i.test(s)) return 'https://' + s;
  fail(400, 'Find out more links must start with https://, / or #/ (got "' + s.slice(0, 60) + '")');
}
route('GET', '/api/town', ({ req }) => {
  const { items, ...cfg } = townCfg();
  if (!cfg.on) return { cfg: { on: false } };
  const events = townEvents(currentUser(req));
  const shown = {}; for (const e of events) if (items[e.id]) shown[e.id] = items[e.id];
  return { cfg, items: shown, events };
});
const townAdminView = () => ({ cfg: townCfg(), events: townEvents(null).map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, imageUrl: e.imageUrl || '', venue: e.venue || '', city: e.city || '', moreDates: e.moreDates || 0 })) });
route('GET', '/api/admin/town', ({ req }) => { requireAdmin(req); return townAdminView(); });
route('PUT', '/api/admin/town', ({ req, body }) => {
  requireAdmin(req);
  const c = townCfg();
  if (body.on !== undefined) c.on = !!body.on;
  if (body.title !== undefined) c.title = str(body.title, { name: 'Title', max: 80 }) || TOWN_DEF.title;
  if (body.subtitle !== undefined) c.subtitle = str(body.subtitle, { name: 'Text under the title', max: 160 });
  if (body.display !== undefined) { if (!['flyers', 'cards'].includes(body.display)) fail(400, 'Pick how events are shown'); c.display = body.display; }
  if (body.layout !== undefined) { if (!TOWN_LAYOUTS.includes(body.layout)) fail(400, 'Pick a flyer layout'); c.layout = body.layout; }
  if (body.fit !== undefined) { if (!TOWN_FITS.includes(body.fit)) fail(400, 'Pick how each flyer fits its box'); c.fit = body.fit; }
  if (body.cols !== undefined) { const v = Number(body.cols); if (!Number.isInteger(v) || v < 2 || v > 6) fail(400, 'Show 2 to 6 flyers per row'); c.cols = v; }
  if (body.perArea !== undefined) { const v = Number(body.perArea); if (!Number.isInteger(v) || v < 2 || v > 24) fail(400, 'Show 2 to 24 flyers at a time'); c.perArea = v; }
  if (body.items !== undefined) {
    if (!body.items || typeof body.items !== 'object' || Array.isArray(body.items)) fail(400, 'Descriptions are not valid');
    const out = { ...c.items };
    for (const [id, x] of Object.entries(body.items).slice(0, 500)) {
      if (!/^[\w-]{1,64}$/.test(id) || !x || typeof x !== 'object') continue;
      const text = str(x.text, { name: 'Description', max: 400 }), link = townLink(x.link);
      if (text || link) out[id] = { text, link }; else delete out[id];
    }
    // forget descriptions of events that are gone or over
    const live = new Set(db.events.filter((e) => e.status === 'published' && new Date(e.endsAt).getTime() > Date.now()).map((e) => e.id));
    for (const id of Object.keys(out)) if (!live.has(id)) delete out[id];
    c.items = out;
  }
  db.settings.town = c;
  saveDb();
  return townAdminView();
});
route('GET', '/api/venues', () => {
  applyVenuePhotos();
  const now = Date.now();
  const list = (db.venues || []).filter((v) => v.listed !== false).map((v) => {
    const evs = venueEventsOf(v).filter((e) => e.status === 'published');
    return { ...publicVenue(v), description: (v.description || '').slice(0, 220), gallery: [], upcoming: evs.filter((e) => new Date(e.endsAt).getTime() > now).length, events: evs.length };
  });
  list.sort((a, b) => (b.upcoming > 0) - (a.upcoming > 0) || !!b.imageUrl - !!a.imageUrl || a.name.localeCompare(b.name));
  return { venues: list };
});
route('GET', '/api/venues/:id', ({ req, params }) => {
  applyVenuePhotos();
  const v = (db.venues || []).find((x) => x.id === params.id && x.listed !== false) || fail(404, 'Venue not found');
  const viewer = currentUser(req);
  const now = Date.now();
  const evs = venueEventsOf(v).filter((e) => e.status === 'published');
  const upcoming = evs.filter((e) => new Date(e.endsAt).getTime() > now).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)).map((e) => publicEvent(e, viewer));
  const past = evs.filter((e) => new Date(e.endsAt).getTime() <= now).sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt)).slice(0, 60)
    .map((e) => ({ id: e.id, url: eventPath(e), title: e.title, category: e.category, description: e.description, startsAt: e.startsAt, endsAt: e.endsAt, venue: e.venue, city: e.city, imageUrl: e.imageUrl || '', sessionLabel: e.sessionLabel || '', organizers: eventOrganizers(e) }));
  return { venue: publicVenue(v), upcoming, past };
});

// ==================== Page sections (Admin → Settings → Page sections) ====================
// Order, show / hide and wording of the home page and event page sections. Empty lists = the original layout.
const PAGE_SECTION_KEYS = { home: ['bar', 'hero', 'chips', 'map', 'calendar', 'sponsors', 'events', 'ticketgen', 'town', 'seating', 'slider', 'past', 'venues', 'cities', 'promo'], event: ['weather', 'about', 'organizers', 'venue', 'slider', 'similar'] };
function pagesSettings() { const p = db.settings.pages || {}; return { home: Array.isArray(p.home) ? p.home : [], event: Array.isArray(p.event) ? p.event : [] }; }
function cleanPageSections(kind, list) {
  if (!Array.isArray(list)) fail(400, 'Page sections must be a list');
  const out = []; const seen = new Set();
  for (const s of list.slice(0, 20)) {
    if (!s || !PAGE_SECTION_KEYS[kind].includes(s.k) || seen.has(s.k)) continue;
    seen.add(s.k);
    const x = { k: s.k, on: s.on !== false };
    for (const [f, max] of [['title', 120], ['text', 400], ['button', 60]]) if (typeof s[f] === 'string') x[f] = s[f].replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
    out.push(x);
  }
  return out;
}
route('PUT', '/api/admin/pages', ({ req, body }) => {
  requireAdmin(req);
  const p = pagesSettings();
  for (const kind of ['home', 'event']) if (body[kind] !== undefined) p[kind] = cleanPageSections(kind, body[kind]);
  db.settings.pages = p;
  saveDb();
  return { settings: settingsView() };
});

// ==================== Hero carousel (images behind the big search box; Admin Panel → Hero carousel) ====================
const HERO_DEFAULTS = { enabled: true, images: [], effect: 'fade', seconds: 6, speed: 1.2, order: 'inOrder', tint: 'brand', tintStrength: 45, dots: true, pauseOnHover: false };
const HERO_FX = ['fade', 'slide', 'slideUp', 'kenburns', 'zoom', 'blur', 'none', 'random'];
function heroSettings() { return { ...HERO_DEFAULTS, ...(db.settings.hero || {}) }; }
route('PUT', '/api/admin/hero', ({ req, body }) => {
  requireAdmin(req);
  const c = heroSettings();
  for (const k of ['enabled', 'dots', 'pauseOnHover']) if (body[k] !== undefined) c[k] = !!body[k];
  if (body.effect !== undefined) { if (!HERO_FX.includes(body.effect)) fail(400, 'Pick an effect'); c.effect = body.effect; }
  if (body.seconds !== undefined) { const s = Number(body.seconds); if (!Number.isFinite(s) || s < 2 || s > 30) fail(400, 'Each image can show for 2 to 30 seconds'); c.seconds = Math.round(s * 2) / 2; }
  if (body.speed !== undefined) { const s = Number(body.speed); if (!Number.isFinite(s) || s < 0.3 || s > 3) fail(400, 'The change speed can be 0.3 to 3 seconds'); c.speed = Math.round(s * 10) / 10; }
  if (body.order !== undefined) { if (!['inOrder', 'random'].includes(body.order)) fail(400, 'Pick the order'); c.order = body.order; }
  if (body.tint !== undefined) { if (!['brand', 'dark', 'none'].includes(body.tint)) fail(400, 'Pick the colour over the images'); c.tint = body.tint; }
  if (body.tintStrength !== undefined) { const v = Number(body.tintStrength); if (!Number.isFinite(v) || v < 0 || v > 90) fail(400, 'The colour strength can be 0% to 90%'); c.tintStrength = Math.round(v); }
  if (body.images !== undefined) {
    if (!Array.isArray(body.images)) fail(400, 'Images must be a list');
    if (body.images.length > 20) fail(400, 'The carousel can have up to 20 images');
    c.images = body.images.map((im) => {
      const url = String(im?.url || '').trim();
      if (!url || url.length > 500 || !(/^\/uploads\/[\w.-]+$/.test(url) || /^https?:\/\/[^\s"'()<>\\]+$/i.test(url))) fail(400, 'One of the images has a bad address. Please add it again.');
      return { url, pos: ['top', 'bottom'].includes(im.pos) ? im.pos : 'center' };
    });
  }
  db.settings.hero = c;
  saveDb();
  return { hero: c };
});

// ==================== Flyer slider (bottom of each event page; Admin → Settings → Flyer slider) ====================
const SLIDER_DEFAULTS = { enabled: true, source: 'featured', seconds: 5, autoplay: true, playButton: true, arrows: true, dots: true, showInfo: true, title: 'Featured Events', limit: 12, fit: 'auto', height: 520, width: 100, pastCount: 4 };
function sliderSettings() { return { ...SLIDER_DEFAULTS, ...(db.settings.slider || {}) }; }
/** Upcoming published events with a flyer (featured only, or all), soonest first. One slide per event series. */
function sliderSlides(cfg, exclude = '') {
  const seen = new Set();
  return upcomingPublished()
    .filter((e) => e.imageUrl && e.id !== exclude && (cfg.source === 'all' || e.featured))
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt))
    .filter((e) => { const k = e.seriesId || e.id; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, cfg.limit)
    .map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt, venue: e.venue, city: e.city, imageUrl: e.imageUrl, featured: !!e.featured }));
}
route('GET', '/api/slider', ({ query }) => {
  const cfg = sliderSettings();
  // the Settings preview can try another source / number of flyers before saving (only public, upcoming events are ever returned)
  if (['featured', 'all'].includes(query.get('source'))) cfg.source = query.get('source');
  const n = Number(query.get('limit')); if (Number.isInteger(n) && n >= 1 && n <= 30) cfg.limit = n;
  return { slides: sliderSlides(cfg, query.get('exclude') || '') };
});
// v3.0.15: Admin → Settings → 🔗 Event links
const evLinksView = () => ({ subdomains: !!evLinks().subdomains, domain: evLinks().domain || '', baseDomain: baseDomain(), siteHost: siteHost() });
route('GET', '/api/admin/event-links', ({ req }) => { requireAdmin(req); return { links: evLinksView() }; });
route('PUT', '/api/admin/event-links', ({ req, body }) => {
  requireAdmin(req);
  const c = evLinks();
  if (body.domain !== undefined) {
    const d = String(body.domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
    if (d && !/^(?=.{3,200}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(d)) fail(400, 'Enter your domain like ticketjunkies.com');
    c.domain = d;
  }
  if (body.subdomains !== undefined) c.subdomains = !!body.subdomains;
  saveDb();
  return { links: evLinksView() };
});
route('POST', '/api/admin/event-links/test', async ({ req }) => {
  requireAdmin(req);
  const dom = baseDomain(), host = 'tj-check-' + crypto.randomBytes(3).toString('hex') + '.' + dom;
  const dns = await import('node:dns/promises');
  const ip = async (h) => { try { return (await dns.lookup(h)).address; } catch { return ''; } };
  const [subIp, mainIp] = await Promise.all([ip(host), ip(dom)]);
  const get = async (proto) => { try { const r = await fetch(`${proto}://${host}/?tj_sub_ping=1`, { redirect: 'manual', signal: AbortSignal.timeout(8000) }); return r.status === 200 && (await r.text()).trim() === 'tj-sub-ok'; } catch { return false; } };
  const [httpOk, httpsOk] = subIp ? await Promise.all([get('http'), get('https')]) : [false, false];
  return { test: { host, dns: !!subIp, ip: subIp, mainIp, http: httpOk, https: httpsOk, ready: !!subIp && httpsOk } };
});

// ---------- v3.0.31: Sponsors (event form "Sponsors" section; home page widget under the calendar; Admin → Settings → Sponsors) ----------
// One sponsor: name, logo, optional email / phone / website, a short description and social media handles.
function cleanSponsor(x, n) {
  const at = n ? `Sponsor #${n}: ` : '';
  const name = str(x.name, { name: at + 'Sponsor name', max: 100 });
  const email = str(x.email, { name: at + 'Email', max: 160 }).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, at + 'Enter a valid email address');
  let phone = '';
  if (String(x.phone || '').trim()) { phone = normalizePhone(x.phone); if (!phone) fail(400, at + 'Enter a valid phone number'); }
  let website = str(x.website, { name: at + 'Website', max: 200 });
  if (website && !/^https?:\/\//i.test(website)) website = 'https://' + website;
  if (website && !/^https?:\/\/[^\s"'<>]+\.[^\s"'<>]+$/i.test(website)) fail(400, at + 'Enter a valid website address');
  const description = str(x.description, { name: at + 'Description', max: 300 });
  const socials = {};
  const sIn = x.socials && typeof x.socials === 'object' ? x.socials : {};
  for (const k of VENUE_SOCIALS) { const v = str(sIn[k], { name: at + 'Social link', max: 200 }); if (v) { if (/[\s"'<>]/.test(v)) fail(400, at + 'Social handles cannot contain spaces'); socials[k] = v; } }
  const logoUrl = cleanLogoUrl(x.logoUrl);
  if (!name && (email || phone || website || description || logoUrl || Object.keys(socials).length)) fail(400, at + 'Enter the sponsor name (or remove that row)');
  const sid = /^spn_\w{1,60}$/.test(String(x.sid || '')) ? String(x.sid) : '';
  return name ? { name, logoUrl, email, phone: phone || '', website, description, socials, ...(x.dark ? { dark: true } : {}), ...(sid ? { sid } : {}) } : null;
}
function cleanSponsors(v, max = 20) {
  if (!Array.isArray(v)) return [];
  if (v.length > max) fail(400, `Add up to ${max} sponsors`);
  return v.map((x, i) => (x && typeof x === 'object' ? cleanSponsor(x, i + 1) : null)).filter(Boolean);
}
const SPONSOR_EFFECTS = ['mix', 'fade', 'zoom', 'slide', 'flip', 'blur'];
const SPONSOR_SEED = [{"id":"spn_bamboo_shack_express","name":"Bamboo Shack Express","logoUrl":"/sponsors/bamboo-shack-express.png"},{"id":"spn_bahamasair","name":"Bahamasair","logoUrl":"/sponsors/bahamasair.png"},{"id":"spn_co_entertainment","name":"CO Entertainment","logoUrl":"/sponsors/co-entertainment.png"},{"id":"spn_corona","name":"Corona","logoUrl":"/sponsors/corona.png"},{"id":"spn_nassau_cruise_port","name":"Nassau Cruise Port","logoUrl":"/sponsors/nassau-cruise-port.png"},{"id":"spn_discover_joy","name":"Discover Joy","logoUrl":"/sponsors/discover-joy.png","dark":true},{"id":"spn_dj_payne","name":"DJ Payne","logoUrl":"/sponsors/dj-payne.png"},{"id":"spn_elite_conceptz_solutions","name":"Elite Conceptz & Solutions","logoUrl":"/sponsors/elite-conceptz-solutions.png"},{"id":"spn_jimmys_wines_spirits","name":"Jimmy's Wines & Spirits","logoUrl":"/sponsors/jimmys-wines-spirits.png"},{"id":"spn_joy_fm","name":"Joy FM","logoUrl":"/sponsors/joy-fm.png"},{"id":"spn_kb_photography","name":"KB Photography","logoUrl":"/sponsors/kb-photography.png"},{"id":"spn_liquor_well","name":"Liquor Well","logoUrl":"/sponsors/liquor-well.png"},{"id":"spn_maritime_express","name":"Maritime Express","logoUrl":"/sponsors/maritime-express.png"},{"id":"spn_nemiroff_vodka","name":"Nemiroff Vodka","logoUrl":"/sponsors/nemiroff-vodka.png"},{"id":"spn_bahamas_red_cross","name":"Bahamas Red Cross","logoUrl":"/sponsors/bahamas-red-cross.png"},{"id":"spn_remy_martin","name":"Rémy Martin","logoUrl":"/sponsors/remy-martin.png"},{"id":"spn_sign_island","name":"Sign Island","logoUrl":"/sponsors/sign-island.png"},{"id":"spn_select_entertainment_ventures","name":"Select Entertainment Ventures","logoUrl":"/sponsors/select-entertainment-ventures.png"},{"id":"spn_sperone","name":"Sperone","logoUrl":"/sponsors/sperone.png"},{"id":"spn_stoli","name":"Stoli","logoUrl":"/sponsors/stoli.png"}];
// v3.0.41: Ticket Scanner settings (Admin → Settings → Ticket Scanner). "...User" = people scanning tickets may change it on their own phone.
const SCANNER_DEFAULTS = { sound: true, volume: 70, soundUser: true, vibrate: true, vibrateStrength: 'normal', vibrateUser: true, torch: true, torchAuto: false, torchUser: true, camera: 'back', cameraUser: true };
const SCANNER_STRENGTHS = ['light', 'normal', 'strong'];
function scannerSettings() { return { ...SCANNER_DEFAULTS, ...(db.settings.scanner || {}) }; }
route('PUT', '/api/admin/scanner', ({ req, body }) => {
  requireAdmin(req);
  const c = scannerSettings();
  for (const k of ['sound', 'soundUser', 'vibrate', 'vibrateUser', 'torch', 'torchAuto', 'torchUser', 'cameraUser']) if (body[k] !== undefined) c[k] = !!body[k];
  if (body.volume !== undefined) { const v = Number(body.volume); if (!Number.isFinite(v) || v < 0 || v > 100) fail(400, 'Volume must be 0 to 100'); c.volume = Math.round(v); }
  if (body.vibrateStrength !== undefined) { if (!SCANNER_STRENGTHS.includes(body.vibrateStrength)) fail(400, 'Pick a vibration strength'); c.vibrateStrength = body.vibrateStrength; }
  if (body.camera !== undefined) { if (!['back', 'front'].includes(body.camera)) fail(400, 'Pick the front or back camera'); c.camera = body.camera; }
  db.settings.scanner = c;
  saveDb();
  return { settings: settingsView() };
});
const SPONSORS_DEFAULTS = { enabled: true, seconds: 5, perView: 4, effect: 'mix' };
function sponsorSettings() {
  const c = { ...SPONSORS_DEFAULTS, ...(db.settings.sponsors || {}) };
  if (!Array.isArray(c.list)) c.list = SPONSOR_SEED.map((x) => ({ ...x, email: '', phone: '', website: '', description: '', socials: {}, on: true }));
  return c;
}
// what visitors get: only the sponsors switched on
function sponsorsPublic() {
  const c = sponsorSettings();
  return { enabled: c.enabled, seconds: c.seconds, perView: c.perView, effect: c.effect, list: c.list.filter((x) => x.on !== false) };
}
route('PUT', '/api/admin/sponsors', ({ req, body }) => {
  requireAdmin(req);
  const c = sponsorSettings();
  if (body.enabled !== undefined) c.enabled = !!body.enabled;
  if (body.seconds !== undefined) { const v = Number(body.seconds); if (!Number.isFinite(v) || v < 2 || v > 30) fail(400, 'Each group of sponsors can stay on screen for 2 to 30 seconds'); c.seconds = Math.round(v * 2) / 2; }
  if (body.perView !== undefined) { const v = Number(body.perView); if (!Number.isInteger(v) || v < 4 || v > 8) fail(400, 'Show 4 to 8 sponsors at a time'); c.perView = v; }
  if (body.effect !== undefined) { if (!SPONSOR_EFFECTS.includes(body.effect)) fail(400, 'Pick a transition effect'); c.effect = body.effect; }
  if (body.list !== undefined) {
    if (!Array.isArray(body.list)) fail(400, 'Sponsor list is not valid');
    if (body.list.length > 100) fail(400, 'Add up to 100 sponsors');
    const seen = new Set();
    c.list = body.list.map((x, i) => {
      if (!x || typeof x !== 'object') return null;
      const sp = cleanSponsor(x, i + 1); if (!sp) return null;
      let id = /^spn_[\w]{1,60}$/.test(String(x.id || '')) && !seen.has(x.id) ? x.id : newId('spn');
      seen.add(id);
      const { dark, sid, ...rest } = sp;
      return { id, ...rest, on: x.on !== false, ...(x.dark ? { dark: true } : {}) };
    }).filter(Boolean);
  }
  db.settings.sponsors = c;
  saveDb();
  return { settings: settingsView() };
});
route('PUT', '/api/admin/slider', ({ req, body }) => {
  requireAdmin(req);
  const c = sliderSettings();
  for (const k of ['enabled', 'autoplay', 'playButton', 'arrows', 'dots', 'showInfo']) if (body[k] !== undefined) c[k] = !!body[k];
  if (body.source !== undefined) { if (!['featured', 'all'].includes(body.source)) fail(400, 'Pick which flyers to show'); c.source = body.source; }
  if (body.seconds !== undefined) { const s = Number(body.seconds); if (!Number.isFinite(s) || s < 2 || s > 30) fail(400, 'Each flyer can stay on screen for 2 to 30 seconds'); c.seconds = Math.round(s * 2) / 2; }
  if (body.limit !== undefined) { const n = Number(body.limit); if (!Number.isInteger(n) || n < 1 || n > 30) fail(400, 'Show between 1 and 30 flyers'); c.limit = n; }
  if (body.title !== undefined) c.title = str(body.title, { name: 'Slider title', max: 60 });
  if (body.fit !== undefined) { if (!['auto', 'fill', 'whole'].includes(body.fit)) fail(400, 'Pick how the flyers fit the slider'); c.fit = body.fit; }
  if (body.height !== undefined) { const v = Number(body.height); if (!Number.isFinite(v) || v < 250 || v > 900) fail(400, 'The slider height can be 250 to 900 pixels'); c.height = Math.round(v / 10) * 10; }
  if (body.width !== undefined) { const v = Number(body.width); if (!Number.isFinite(v) || v < 50 || v > 100) fail(400, 'The slider width can be 50% to 100%'); c.width = Math.round(v); }
  if (body.pastCount !== undefined) { const v = Number(body.pastCount); if (!Number.isInteger(v) || v < 2 || v > 10) fail(400, 'Scroll between 2 and 10 expired events'); c.pastCount = v; }
  db.settings.slider = c;
  saveDb();
  return { settings: settingsView() };
});
// Admin → Events: ★ Feature / Unfeature an event (featured flyers go in the slider)
route('POST', '/api/admin/events/:id/feature', ({ req, body, params }) => {
  requireAdmin(req);
  const ev = db.events.find((e) => e.id === params.id) || fail(404, 'Event not found');
  ev.featured = !!body.featured;
  saveDb();
  return { featured: ev.featured, count: db.events.filter((e) => e.featured).length };
});

// Countdown clock look (one design for every countdown on the site)
const CLOCK_STYLES = ['classic', 'midnight', 'flip', 'light', 'neon'];
route('PUT', '/api/admin/clock', ({ req, body }) => {
  requireAdmin(req);
  const c = { ...db.settings.clock };
  if (body.style !== undefined) { if (!CLOCK_STYLES.includes(body.style)) fail(400, 'Pick one of the clock styles'); c.style = body.style; }
  if (body.seconds !== undefined) c.seconds = !!body.seconds;
  // ticket clocks (ticket types, My Tickets) can have their own look
  if (body.ticketStyle !== undefined) { if (!CLOCK_STYLES.includes(body.ticketStyle)) fail(400, 'Pick one of the clock styles for tickets'); c.ticketStyle = body.ticketStyle; }
  if (body.ticketSeconds !== undefined) c.ticketSeconds = !!body.ticketSeconds;
  db.settings.clock = c;
  saveDb();
  return { settings: settingsView() };
});

// v3.0.7: Admin → Settings → reCAPTCHA → Test these keys. Asks Google about one ticked box with the typed (or saved) secret key.
const CAP_WHY = {
  'invalid-input-secret': 'Google says the <strong>Secret key</strong> is wrong. Copy it again from google.com/recaptcha/admin (the second key, not the Site key).',
  'invalid-input-response': "The Site key and Secret key don't belong together. Copy both keys from the same reCAPTCHA in google.com/recaptcha/admin.",
  'timeout-or-duplicate': 'The tick expired. Press Test these keys again.',
  'bad-request': 'Google could not read the request. Try again.',
};
route('POST', '/api/admin/captcha/test', async ({ req, body }) => {
  requireAdmin(req);
  const c = db.settings.captcha;
  const typed = typeof body.secretKey === 'string' ? body.secretKey.trim() : '';
  const secret = typed && !typed.startsWith('••••') ? typed : c.secretKey;
  const token = typeof body.token === 'string' ? body.token : '';
  if (!secret) fail(400, 'Type your Secret key first.');
  if (!token || token.length > 4000) fail(400, 'Tick "I\'m not a robot" first.');
  let r;
  try {
    const res = await fetch('https://www.google.com/recaptcha/api/siteverify', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ secret, response: token }), signal: AbortSignal.timeout(8000) });
    r = await res.json();
  } catch { fail(502, 'Could not reach Google to check the keys. Try again in a minute.'); }
  const codes = Array.isArray(r && r['error-codes']) ? r['error-codes'] : [];
  if (!r || !r.success) return { ok: false, codes, message: (CAP_WHY[codes[0]] || 'Google did not accept the keys (' + (codes.join(', ') || 'no reason given') + ').').replace(/<[^>]+>/g, '') };
  const saved = !!c.enabled && c.siteKey === String(body.siteKey || '') && c.secretKey === secret;
  return { ok: true, hostname: r.hostname || '', saved };
});
route('PUT', '/api/admin/captcha', ({ req, body }) => {
  requireAdmin(req);
  const c = db.settings.captcha;
  if (body.useTestKeys) { c.siteKey = RECAPTCHA_TEST_SITE; c.secretKey = RECAPTCHA_TEST_SECRET; }
  else {
    if (body.siteKey !== undefined) {
      const k = str(body.siteKey, { name: 'Site key', max: 100 });
      if (k && !/^[\w-]{30,60}$/.test(k)) fail(400, 'That does not look like a reCAPTCHA site key');
      c.siteKey = k;
    }
    if (typeof body.secretKey === 'string' && body.secretKey && !body.secretKey.startsWith('••••')) {
      if (!/^[\w-]{30,60}$/.test(body.secretKey.trim())) fail(400, 'That does not look like a reCAPTCHA secret key');
      c.secretKey = body.secretKey.trim();
    }
  }
  for (const k of ['enabled', 'protectRegister', 'protectCheckout']) if (body[k] !== undefined) c[k] = !!body[k];
  if (c.enabled && (!c.siteKey || !c.secretKey)) fail(400, 'Enter both the site key and the secret key, or use the test keys');
  saveDb();
  return { settings: settingsView() };
});

route('PUT', '/api/admin/maps', async ({ req, body }) => {
  requireAdmin(req);
  const m = db.settings.maps;
  if (body.googleMapsKey !== undefined) {
    const k = str(body.googleMapsKey, { name: 'Google Maps key', max: 100 });
    if (k && !/^[\w-]{20,}$/.test(k)) fail(400, 'That does not look like a Google Maps API key');
    m.googleMapsKey = k;
  }
  if (body.country !== undefined) m.country = str(body.country, { name: 'Country', max: 60 });
  if (body.weatherPlace !== undefined) {
    const place = str(body.weatherPlace, { name: 'Weather location', max: 100, required: true });
    if (place !== m.weatherPlace) {
      const hit = await geocodePlace({ city: place });
      if (!hit) fail(400, `Couldn't find "${place}" — try a city name like "Nassau, Bahamas"`);
      Object.assign(m, { weatherPlace: place, weatherLat: Math.round(hit.lat * 1e4) / 1e4, weatherLng: Math.round(hit.lng * 1e4) / 1e4 });
    }
  }
  saveDb();
  return { settings: settingsView() };
});

// Re-run address lookup for events that have no map location
route('POST', '/api/admin/maps/locate-all', async ({ req }) => {
  requireAdmin(req);
  const missing = db.events.filter((e) => !validLatLng(e.lat, e.lng));
  for (const e of missing) await ensureGeo(e);
  const located = missing.filter((e) => { const x = db.events.find((y) => y.id === e.id); return x && validLatLng(x.lat, x.lng); }).length;
  return { checked: missing.length, located };
});

route('PUT', '/api/admin/notifications', ({ req, body }) => {
  requireAdmin(req);
  const n = N();
  const s = (k, max = 300) => { if (body[k] !== undefined) n[k] = str(body[k], { name: k, max }); };
  s('siteUrl'); s('adminEmail', 500); s('emailFrom'); s('replyTo'); s('twilioSid', 64); s('twilioFrom', 32);
  if (n.siteUrl && !/^https?:\/\/[^\s]+$/.test(n.siteUrl)) fail(400, 'Website address must start with http:// or https://');
  n.siteUrl = (n.siteUrl || `http://localhost:${PORT}`).replace(/\/+$/, '');
  if (n.adminEmail && !n.adminEmail.split(/[,;\s]+/).filter(Boolean).every((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) fail(400, 'Admin notification email is not valid');
  if (n.twilioFrom) { const p = normalizePhone(n.twilioFrom); if (!p) fail(400, 'Twilio phone number is not valid'); n.twilioFrom = p; }
  for (const k of SECRET_KEYS) {
    const v = body[k];
    if (typeof v === 'string' && v && !v.startsWith('••••')) n[k] = v.trim();
    if (v === '') n[k] = '';
  }
  if (body.emailEnabled !== undefined) n.emailEnabled = !!body.emailEnabled;
  if (body.smsEnabled !== undefined) n.smsEnabled = !!body.smsEnabled;
  if (body.adminAlerts && typeof body.adminAlerts === 'object') for (const k of Object.keys(n.adminAlerts)) if (k in body.adminAlerts) n.adminAlerts[k] = !!body.adminAlerts[k];
  if (body.organizerWelcome !== undefined) n.organizerWelcome = !!body.organizerWelcome;
  if (body.organizerWelcomeSubject !== undefined) n.organizerWelcomeSubject = str(body.organizerWelcomeSubject, { name: 'Welcome email subject', max: 150 });
  if (body.organizerWelcomeIntro !== undefined) n.organizerWelcomeIntro = String(body.organizerWelcomeIntro ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  saveDb();
  return { settings: settingsView() };
});
// v3.0.11: organizer welcome email: preview (HTML + plain text) and Send test
const welOver = (query) => (query && query.has('subject') ? { subject: query.get('subject') || '', intro: query.get('intro') || '' } : null);
route('GET', '/api/admin/notifications/organizer-welcome', ({ req, query }) => {
  const admin = requireAdmin(req);
  const w = orgWelcomeParts({ name: admin.name || 'Kendra', organization: 'Island Nights Promotions' }, welOver(query));
  return { subject: w.subject, text: w.text, defaults: { subject: ORG_WELCOME_SUBJECT, intro: ORG_WELCOME_INTRO },
    html: emailLayout({ siteUrl: site(), heading: `Welcome, ${w.first}!`, preheader: 'Your organizer account is ready. Here is how Ticket Junkies works.', bodyHtml: w.html, cta: { label: '+ Create your first event', url: `${site()}/#/create` }, afterHtml: '<p>Questions? Just reply to this email.</p><p>Welcome aboard,<br><strong>The Ticket Junkies Team</strong></p>' }) };
});
route('POST', '/api/admin/notifications/organizer-welcome/test', ({ req, body, query }) => {
  const admin = requireAdmin(req);
  const to = str(body.to || admin.email, { name: 'Email', max: 160 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) fail(400, 'Enter a valid email address');
  sendOrgWelcome({ ...admin, role: 'organizer', organization: admin.organization || 'Island Nights Promotions' }, { force: true, to, over: welOver(query) });
  return { ok: true, to };
});

route('POST', '/api/admin/notifications/test', async ({ req, body }) => {
  const admin = requireAdmin(req);
  if (body.channel === 'sms') {
    const to = normalizePhone(body.to || admin.phone);
    if (!to) fail(400, 'Enter a mobile number to send the test text to');
    const r = await notifier.deliverSms({ to, tag: 'test', body: 'TicketJunkies: This is a test text message. Your SMS notifications are working! 🎟️' });
    return { result: r };
  }
  const to = str(body.to || admin.email, { name: 'Email', max: 160 });
  const r = await notifier.deliverEmail({ to, tag: 'test', subject: 'TicketJunkies test email', html: emailLayout({ siteUrl: site(), heading: 'Your emails are working! ✅', bodyHtml: '<p>This is a test email from your TicketJunkies Admin Panel. Notifications to administrators, organizers and ticket buyers will look like this.</p>', cta: { label: 'Open Admin Panel', url: `${site()}/#/admin` } }), text: 'Your TicketJunkies emails are working!' });
  return { result: r };
});

// v3.0.8: Check my email setup (SPF / DKIM / DMARC for the From domain)
route('GET', '/api/admin/notifications/check', async ({ req }) => {
  requireAdmin(req);
  const dnsP = (await import('node:dns')).promises;
  // DNS lookup; when the server's own resolver is blocked, ask Cloudflare's public DNS over HTTPS instead
  const txt = async (name) => {
    try { return (await dnsP.resolveTxt(name)).map((r) => r.join('')); }
    catch (e) {
      if (e && (e.code === 'ENODATA' || e.code === 'ENOTFOUND')) return [];
      try {
        const r = await fetch('https://cloudflare-dns.com/dns-query?type=TXT&name=' + encodeURIComponent(name), { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(6000) });
        const j = await r.json();
        return (j.Answer || []).filter((x) => x.type === 16).map((x) => String(x.data).replace(/^"|"$/g, '').replace(/"\s*"/g, ''));
      } catch { return []; }
    }
  };
  const n = N();
  const from = ((String(n.emailFrom || '').match(/[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}/i) || [''])[0]).toLowerCase();
  const dom = from ? from.split('@')[1] : '';
  const checks = [];
  const add = (ok, title, detail) => checks.push({ ok, title, detail });
  add(!!n.resendApiKey, 'Sending with Resend', n.resendApiKey ? `Resend signs every email for your domain. Make sure <strong>${h(dom)}</strong> shows <strong>Verified</strong> in Resend → Domains.` : 'Paste your Resend API key below. Until then emails are only saved in preview mode.');
  if (!dom) { add(false, 'From address', 'Set a From address like <strong>TicketJunkies &lt;tickets@ticketjunkies.com&gt;</strong>.'); return { method: 'resend', domain: '', checks }; }
  const rspf = (await txt('send.' + dom)).some((t) => /amazonses\.com/i.test(t));
  const rdk = (await txt('resend._domainkey.' + dom)).length > 0;
  add(rspf && rdk, 'Resend DNS records', rspf && rdk ? `The Resend records (SPF on send.${h(dom)} and DKIM resend._domainkey) are in your DNS.` : `Add the DNS records Resend shows under <strong>Domains → ${h(dom)}</strong> (an SPF/MX record on <strong>send</strong> and a DKIM record <strong>resend._domainkey</strong>), then press Verify in Resend.`);
  const dm = (await txt('_dmarc.' + dom)).find((t) => /^v=DMARC1/i.test(t)) || '';
  add(!!dm, 'DMARC policy', dm ? `<code>${h(dm)}</code>${/p=none/i.test(dm) ? ' (fine to start; once everything passes you can tighten it to p=quarantine).' : ''}` : `Add a TXT record <strong>_dmarc.${h(dom)}</strong> with <code>v=DMARC1; p=none;</code>`);
  return { method: 'resend', domain: dom, checks };
});
route('GET', '/api/admin/notifications', ({ req, query }) => {
  requireAdmin(req);
  const channel = query.get('channel') || '';
  const q = (query.get('q') || '').toLowerCase();
  const box = query.get('box') === 'trash' ? 'trash' : 'inbox';
  const list = db.notifications.filter((n) => (box === 'trash' ? !!n.trashedAt : !n.trashedAt) && (!channel || n.channel === channel) && (!q || [n.to, n.subject, n.tag].join(' ').toLowerCase().includes(q)));
  return { notifications: list.slice(0, 200).map(({ html, ...rest }) => rest), trashCount: db.notifications.filter((n) => n.trashedAt).length };
});
// v3.0.9: trash / restore / delete forever, for one or many messages; empty the whole trash
route('POST', '/api/admin/notifications/bulk', ({ req, body }) => {
  requireAdmin(req);
  const action = body.action;
  if (!['trash', 'restore', 'delete'].includes(action)) fail(400, 'Choose trash, restore or delete');
  const ids = new Set((Array.isArray(body.ids) ? body.ids : []).filter((x) => typeof x === 'string').slice(0, 500));
  if (!ids.size) fail(400, 'Select at least one message');
  let n = 0;
  if (action === 'delete') {
    const before = db.notifications.length;
    // only messages already in the trash can be deleted forever
    const keep = db.notifications.filter((m) => !(ids.has(m.id) && m.trashedAt));
    n = before - keep.length;
    db.notifications.length = 0; db.notifications.push(...keep);
  } else {
    const now = new Date().toISOString();
    for (const m of db.notifications) if (ids.has(m.id)) { if (action === 'trash' && !m.trashedAt) { m.trashedAt = now; n++; } else if (action === 'restore' && m.trashedAt) { delete m.trashedAt; n++; } }
  }
  saveDb();
  return { ok: true, count: n };
});
route('POST', '/api/admin/notifications/empty-trash', ({ req }) => {
  requireAdmin(req);
  const before = db.notifications.length;
  const keep = db.notifications.filter((m) => !m.trashedAt);
  db.notifications.length = 0; db.notifications.push(...keep);
  saveDb();
  return { ok: true, count: before - keep.length };
});

route('GET', '/api/admin/notifications/:id', ({ req, params }) => {
  requireAdmin(req);
  return { notification: db.notifications.find((n) => n.id === params.id) || fail(404, 'Message not found') };
});


// ---------- sales reports ----------
function buildReport({ events, query, withCards }) {
  const evIds = new Set(events.map((e) => e.id));
  const eventId = query.get('eventId') || '';
  const status = query.get('status') || 'paid';          // paid | refunded | all
  const fromD = query.get('from') ? new Date(query.get('from') + 'T00:00:00') : null;
  const toD = query.get('to') ? new Date(query.get('to') + 'T23:59:59.999') : null;
  const orders = db.orders.filter((o) => evIds.has(o.eventId)
    && (!eventId || o.eventId === eventId)
    && (status === 'all' || (status === 'refunded' ? o.status === 'refunded' : o.status !== 'refunded'))
    && !o.test
    && (!fromD || new Date(o.createdAt) >= fromD) && (!toD || new Date(o.createdAt) <= toD))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const evById = Object.fromEntries(db.events.map((e) => [e.id, e]));
  const sum = (list, f) => round2(list.reduce((a, x) => a + f(x), 0));
  const paid = orders.filter((o) => o.status !== 'refunded');
  const refunded = orders.filter((o) => o.status === 'refunded');
  const cardKey = (o) => o.cardFingerprint || (o.cardLast4 ? 'legacy_' + o.cardLast4 : '');

  const sales = paid.filter((o) => !o.comp);
  const comps = paid.filter((o) => o.comp);
  const summary = {
    orders: sales.length, tickets: sales.reduce((a, o) => a + o.tickets.length, 0),
    compOrders: comps.length, compTickets: comps.reduce((a, o) => a + o.tickets.length, 0),
    grossSales: sum(paid, (o) => o.subtotal), fees: sum(paid, (o) => o.fees), orgFees: sum(paid, (o) => o.orgFees || 0), netSales: sum(paid, (o) => o.subtotal - (o.orgFees || 0)), totalCollected: sum(paid, (o) => o.total),
    refundedOrders: refunded.length, refundedAmount: sum(refunded, (o) => o.total),
    buyers: new Set(sales.map((o) => o.buyerEmail.toLowerCase())).size,
    cards: new Set(paid.map(cardKey).filter(Boolean)).size,
    avgOrder: sales.length ? round2(sum(sales, (o) => o.total) / sales.length) : 0,
    checkedIn: paid.reduce((a, o) => a + o.tickets.filter((t) => t.checkedIn).length, 0),
  };

  // per event
  const byEvent = events.filter((e) => !eventId || e.id === eventId).map((e) => {
    const os = orders.filter((o) => o.eventId === e.id);
    const pAll = os.filter((o) => o.status !== 'refunded');
    const p = pAll.filter((o) => !o.comp);
    const pc = pAll.filter((o) => o.comp);
    const prom = db.users.find((u) => u.id === e.organizerId);
    return {
      id: e.id, title: e.title, startsAt: e.startsAt, venue: e.venue, status: e.status, organizer: e.organizerName || prom?.organization || prom?.name || '',
      capacity: e.tiers.reduce((a, t) => a + t.quantity, 0), soldAllTime: e.tiers.reduce((a, t) => a + t.sold, 0),
      orders: p.length, tickets: p.reduce((a, o) => a + o.tickets.length, 0),
      gross: sum(p, (o) => o.subtotal), fees: sum(p, (o) => o.fees), orgFees: sum(p, (o) => o.orgFees || 0), total: sum(p, (o) => o.total), feePayer: feePayerOf(e), feeOff: !!e.feeOff,
      comps: pc.reduce((a, o) => a + o.tickets.length, 0),
      refunds: os.length - pAll.length, checkedIn: pAll.reduce((a, o) => a + o.tickets.filter((t) => t.checkedIn).length, 0),
      tiers: e.tiers.map((t) => {
        const items = p.flatMap((o) => o.items.filter((i) => i.tierId === t.id));
        const q = items.reduce((a, i) => a + i.qty, 0);
        const c = pc.flatMap((o) => o.items.filter((i) => i.tierId === t.id)).reduce((a, i) => a + i.qty, 0);
        return { name: t.name + (t.visibility === 'private' ? ' (private)' : '') + (tierKind(t) === 'donation' ? ' (donation)' : ''), price: t.price, quantity: t.quantity, sold: q, comps: c, revenue: round2(items.reduce((a, i) => a + i.price * i.qty, 0)) };
      }),
    };
  }).filter((r) => eventId || r.orders || r.comps || r.refunds || r.soldAllTime || evById[r.id].status === 'published');

  // per day (sales date)
  const dayMap = new Map();
  for (const o of sales) {
    const d = new Date(o.createdAt); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = dayMap.get(k) || { date: k, orders: 0, tickets: 0, total: 0 };
    r.orders++; r.tickets += o.tickets.length; r.total = round2(r.total + o.total);
    dayMap.set(k, r);
  }
  const byDay = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));

  // per card (admin only)
  let byCard = [];
  if (withCards) {
    const m = new Map();
    for (const o of orders) {
      const k = cardKey(o);
      if (!k) continue;
      const r = m.get(k) || { fingerprint: k, brand: o.cardBrand || 'Card', last4: o.cardLast4, holders: new Set(), emails: new Set(), events: new Set(), orders: 0, tickets: 0, total: 0, refunds: 0, first: o.createdAt, last: o.createdAt };
      if (o.status === 'refunded') r.refunds++;
      else { r.orders++; r.tickets += o.tickets.length; r.total = round2(r.total + o.total); }
      if (o.cardHolder) r.holders.add(o.cardHolder);
      r.emails.add(o.buyerEmail); r.events.add(evById[o.eventId]?.title || 'Deleted event');
      if (o.createdAt < r.first) r.first = o.createdAt;
      if (o.createdAt > r.last) r.last = o.createdAt;
      m.set(k, r);
    }
    byCard = [...m.values()].map((r) => {
      const flags = [];
      if (r.tickets >= 12) flags.push('Many tickets');
      if (r.emails.size > 1) flags.push('Used by several emails');
      if (r.holders.size > 1) flags.push('Different names');
      if (r.refunds) flags.push('Has refunds');
      return { ...r, holders: [...r.holders], emails: [...r.emails], events: [...r.events], flags };
    }).sort((a, b) => b.tickets - a.tickets || b.total - a.total);
  }

  // transactions
  const transactions = orders.map((o) => {
    const e = evById[o.eventId];
    const row = {
      id: o.id, ref: o.id.slice(-8).toUpperCase(), createdAt: o.createdAt, status: o.status, test: !!o.test, comp: !!o.comp, compNote: o.compNote || '', issuedBy: o.issuedBy || '',
      eventId: o.eventId, event: e?.title || 'Deleted event', eventDate: e?.startsAt || null,
      buyerName: o.buyerName, ...splitName(o), buyerEmail: o.buyerEmail, buyerPhone: o.buyerPhone || '',
      items: o.items.map((i) => ({ name: i.tierName, qty: i.qty, price: i.price })),
      qty: o.tickets.length, codes: o.tickets.map((t) => t.code), checkedIn: o.tickets.filter((t) => t.checkedIn).length,
      subtotal: o.subtotal, fees: o.fees, orgFees: o.orgFees || 0, total: o.total, refundedAt: o.refundedAt || null,
    };
    if (withCards) Object.assign(row, { cardBrand: o.cardBrand || '', cardLast4: o.cardLast4 || '', cardHolder: o.cardHolder || '', cardFingerprint: cardKey(o) });
    return row;
  });

  return {
    generatedAt: new Date().toISOString(), filters: { eventId, status, from: query.get('from') || '', to: query.get('to') || '' },
    events: events.map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt })).sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt)),
    summary, byEvent, byDay, byCard, transactions, withCards,
  };
}

route('GET', '/api/admin/reports', ({ req, query }) => {
  requireAdmin(req);
  return { report: buildReport({ events: db.events, query, withCards: true }) };
});

// Organizers see reports for their own events (buyer details, no card data)
route('GET', '/api/organizer/reports', ({ req, query }) => {
  const user = requireOrganizer(req);
  const mine = db.events.filter((e) => e.organizerId === user.id);
  return { report: buildReport({ events: mine, query, withCards: false }) };
});

// ---------- report exports (PDF / Word / Excel / CSV) ----------
const EXPORT_SECTIONS = ['summary', 'days', 'events', 'cards', 'transactions', 'attendees'];
function reportModel(r, sections, who) {
  const want = (k) => sections.includes(k);
  const single = r.filters.eventId ? r.byEvent[0] : null;
  const day = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const period = r.filters.from || r.filters.to ? `${r.filters.from ? day(r.filters.from + 'T12:00') : 'Start'} – ${r.filters.to ? day(r.filters.to + 'T12:00') : 'Today'}` : 'All time';
  const statusTxt = r.filters.status === 'all' ? 'Paid + refunded orders' : r.filters.status === 'refunded' ? 'Refunded orders' : 'Paid orders';
  const s = r.summary;
  const model = {
    title: `Sales Report — ${single ? single.title : 'All Events'}`,
    subtitle: `${period} · ${statusTxt} · ${who} · generated ${new Date(r.generatedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`,
    meta: [], sections: [],
  };
  if (want('summary')) {
    model.meta = [
      ['Tickets sold', s.tickets], ['Orders', s.orders], ['Ticket sales', s.grossSales], [r.withCards ? 'Platform fees' : 'Service fees (buyers)', s.fees],
      ['Total collected', s.totalCollected], ['Avg order', s.avgOrder], ['Unique buyers', s.buyers], ...(r.withCards ? [['Unique cards', s.cards]] : []),
      ['Complimentary tickets', s.compTickets], ['Refunded orders', s.refundedOrders], ['Refunded amount', s.refundedAmount], ['Tickets checked in', s.checkedIn],
    ];
  }
  if (want('days') && r.byDay.length) {
    model.sections.push({ title: 'Sales by Day', sheet: 'By Day', columns: [{ label: 'Date', width: 16 }, { label: 'Orders', width: 9, type: 'int' }, { label: 'Tickets', width: 9, type: 'int' }, { label: 'Collected', width: 12, type: 'money' }],
      rows: r.byDay.map((d) => [day(d.date + 'T12:00'), d.orders, d.tickets, d.total]), totals: ['Total', s.orders, s.tickets, s.totalCollected] });
  }
  if (want('events')) {
    if (single) {
      model.sections.push({ title: `Ticket Types — ${single.title}`, sheet: 'Ticket Types', columns: [{ label: 'Ticket type', width: 24 }, { label: 'Price', width: 10, type: 'money' }, { label: 'Sold', width: 8, type: 'int' }, { label: 'Comps', width: 8, type: 'int' }, { label: 'Capacity', width: 9, type: 'int' }, { label: 'Revenue', width: 12, type: 'money' }],
        rows: single.tiers.map((t) => [t.name, t.price, t.sold, t.comps || 0, t.quantity, t.revenue]), totals: ['Total', '', single.tickets, single.comps || 0, single.capacity, single.gross] });
    } else {
      model.sections.push({ title: 'Sales by Event', sheet: 'By Event', columns: [
        { label: 'Event', width: 26 }, { label: 'Event date', width: 15, type: 'date' }, ...(r.withCards ? [{ label: 'Organizer', width: 18 }] : []), { label: 'Orders', width: 8, type: 'int' }, { label: 'Tickets', width: 8, type: 'int' },
        { label: 'Sold (all time)', width: 10, type: 'int' }, { label: 'Capacity', width: 9, type: 'int' }, { label: 'Ticket sales', width: 12, type: 'money' }, { label: 'Fees', width: 10, type: 'money' }, { label: 'Refunds', width: 8, type: 'int' }, { label: 'Checked in', width: 9, type: 'int' }],
        rows: r.byEvent.map((e) => [e.title, e.startsAt, ...(r.withCards ? [e.organizer] : []), e.orders, e.tickets, e.soldAllTime, e.capacity, e.gross, e.fees, e.refunds, e.checkedIn]),
        totals: ['Total', '', ...(r.withCards ? [''] : []), s.orders, s.tickets, '', '', s.grossSales, s.fees, s.refundedOrders, s.checkedIn] });
    }
  }
  if (want('cards') && r.withCards) {
    model.sections.push({ title: 'Tickets Purchased per Card', sheet: 'Per Card', columns: [
      { label: 'Card', width: 15 }, { label: 'Name(s) on card', width: 16 }, { label: 'Buyer email(s)', width: 22 }, { label: 'Orders', width: 7, type: 'int' }, { label: 'Refunds', width: 8, type: 'int' },
      { label: 'Tickets', width: 7, type: 'int' }, { label: 'Total spent', width: 11, type: 'money' }, { label: 'Events', width: 22 }, { label: 'First purchase', width: 14, type: 'date' }, { label: 'Last purchase', width: 14, type: 'date' }, { label: 'Flags', width: 16 }],
      rows: r.byCard.map((c) => [`${c.brand} •••• ${c.last4}`, c.holders.join(', '), c.emails.join(', '), c.orders, c.refunds, c.tickets, c.total, c.events.join(', '), c.first, c.last, c.flags.join(', ')]) });
  }
  if (want('transactions')) {
    model.sections.push({ title: 'Transactions', sheet: 'Transactions', columns: [
      { label: 'Sale date', width: 14, type: 'date' }, { label: 'Order #', width: 9 }, ...(single ? [] : [{ label: 'Event', width: 18 }]), { label: 'Buyer', width: 14 }, { label: 'Email', width: 20 }, { label: 'Phone', width: 12 },
      ...(r.withCards ? [{ label: 'Card', width: 13 }, { label: 'Name on card', width: 13 }] : []), { label: 'Qty', width: 5, type: 'int' }, { label: 'Ticket types', width: 15 }, { label: 'Ticket codes', width: 16 },
      { label: 'Subtotal', width: 9, type: 'money' }, { label: 'Fees', width: 8, type: 'money' }, ...(r.transactions.some((t) => t.orgFees) ? [{ label: 'Fee paid by organizer', width: 10, type: 'money' }] : []), { label: 'Total', width: 9, type: 'money' }, { label: 'Status', width: 9 }],
      rows: r.transactions.map((t) => [t.createdAt, t.ref, ...(single ? [] : [t.event]), t.buyerName, t.buyerEmail, t.buyerPhone,
        ...(r.withCards ? [t.cardLast4 ? `${t.cardBrand || 'Card'} •••• ${t.cardLast4}` : 'Free', t.cardHolder] : []), t.qty, t.items.map((i) => `${i.qty}× ${i.name}`).join(', '), t.codes.join(', '),
        t.subtotal, t.fees, ...(r.transactions.some((x) => x.orgFees) ? [t.orgFees || 0] : []), t.total, (t.status === 'refunded' ? 'Refunded' : t.comp ? 'Complimentary' : 'Paid')]),
      totals: ['Total', '', ...(single ? [] : ['']), '', '', '', ...(r.withCards ? ['', ''] : []), r.transactions.reduce((a, t) => a + t.qty, 0), '', '',
        round2(r.transactions.reduce((a, t) => a + t.subtotal, 0)), round2(r.transactions.reduce((a, t) => a + t.fees, 0)), ...(r.transactions.some((x) => x.orgFees) ? [round2(r.transactions.reduce((a, t) => a + (t.orgFees || 0), 0))] : []), round2(r.transactions.reduce((a, t) => a + t.total, 0)), ''] });
  }
  if (want('attendees')) {
    const rows = r.transactions.flatMap((t) => { const types = t.items.flatMap((i) => Array(i.qty).fill(i)); return t.codes.map((c, k) => [c, ...(single ? [] : [t.event]), types[k]?.name || '', types[k]?.price ?? 0, t.buyerFirstName, t.buyerLastName, t.buyerEmail, t.buyerPhone, t.ref, t.createdAt, t.status === 'refunded' ? 'Refunded (void)' : t.comp ? 'Valid (comp)' : 'Valid']); });
    model.sections.push({ title: 'Attendee List (one row per ticket)', sheet: 'Attendees', columns: [
      { label: 'Ticket code', width: 12 }, ...(single ? [] : [{ label: 'Event', width: 20 }]), { label: 'Ticket type', width: 14 }, { label: 'Price', width: 8, type: 'money' }, { label: 'First name', width: 11 }, { label: 'Last name', width: 11 },
      { label: 'Email', width: 22 }, { label: 'Phone', width: 13 }, { label: 'Order #', width: 9 }, { label: 'Purchased', width: 14, type: 'date' }, { label: 'Ticket status', width: 11 }], rows });
  }
  return model;
}

const EXPORT_TYPES = {
  pdf: { mime: 'application/pdf', ext: 'pdf', fn: toPdf },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx', fn: toDocx },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx', fn: toXlsx },
  csv: { mime: 'text/csv; charset=utf-8', ext: 'csv', fn: (m) => Buffer.from(toCsv(m), 'utf8') },
};
function sendExport(res, r, query, who) {
  const type = EXPORT_TYPES[query.get('format')] || fail(400, 'Choose PDF, Word, Excel or CSV');
  const picked = String(query.get('sections') || EXPORT_SECTIONS.join(',')).split(',').filter((x) => EXPORT_SECTIONS.includes(x));
  if (!picked.length) fail(400, 'Choose at least one section to export');
  const model = reportModel(r, picked, who);
  const buf = type.fn(model);
  const single = r.filters.eventId ? r.byEvent[0]?.title : 'all-events';
  const name = `TicketJunkies-report-${String(single || 'event').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)}-${new Date().toISOString().slice(0, 10)}.${type.ext}`;
  res.writeHead(200, { 'Content-Type': type.mime, 'Content-Length': buf.length, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  res.end(buf);
  return RAW_SENT;
}

route('GET', '/api/admin/reports/export', ({ req, res, query }) => {
  requireAdmin(req);
  return sendExport(res, buildReport({ events: db.events, query, withCards: true }), query, 'Administrator report');
});
route('GET', '/api/organizer/reports/export', ({ req, res, query }) => {
  const user = requireOrganizer(req);
  const mine = db.events.filter((e) => e.organizerId === user.id);
  return sendExport(res, buildReport({ events: mine, query, withCards: false }), query, user.organization || user.name);
});

// Public ticket page (link sent by text/email) — protected by the order's secret key
route('GET', '/api/tickets/:id', ({ params, query }) => {
  const o = db.orders.find((x) => x.id === params.id);
  const k = String(query.get('k') || '');
  // v3.0.23: one person's ticket (?code=…&tk=…): only that ticket, never the order key or the buyer's details
  const code = String(query.get('code') || '');
  if (code) {
    const t = o && o.tickets.find((x) => x.code === code);
    const tk = String(query.get('tk') || ''), want = t ? ticketKey(o, code) : '';
    if (!t || tk.length !== want.length || !crypto.timingSafeEqual(Buffer.from(tk), Buffer.from(want))) fail(404, 'Ticket not found');
    const v = orderView(o);
    return { order: { id: o.id, status: o.status, single: true, event: v.event, buyerName: o.buyerName,
      tickets: [{ code: t.code, tierName: t.tierName, holderName: t.holderName || '', checkedIn: !!t.checkedIn, ...(t.seat ? { seat: t.seat } : {}) }] } };
  }
  if (!o || !k || k.length !== o.key.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(o.key))) fail(404, 'Tickets not found');
  const { userId, cardLast4, cardBrand, cardHolder, ...safe } = orderView(o);
  return { order: safe };
});

// ---------- ticket downloads & resend (attendee dashboard) ----------
function sendTicketPdf(res, o, suffix = '') {
  const ev = db.events.find((e) => e.id === o.eventId) || { title: 'Event' };
  const buf = ticketPdfBuf(o, ev);
  const name = ticketPdfName(ev, o, suffix);
  res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': buf.length, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  res.end(buf);
  return RAW_SENT;
}
const canSeeOrder = (user, o) => o.userId === user.id || user.role === 'admin' || (user.role === 'organizer' && db.events.some((e) => e.id === o.eventId && e.organizerId === user.id));
route('GET', '/api/orders/:id/tickets.pdf', ({ req, res, params }) => {
  const user = requireUser(req);
  const o = db.orders.find((x) => x.id === params.id);
  if (!o || !canSeeOrder(user, o)) fail(404, 'Order not found');
  return sendTicketPdf(res, o);
});
route('GET', '/api/tickets/:id/pdf', ({ res, params, query }) => {
  const o = db.orders.find((x) => x.id === params.id);
  // One person's ticket (link in an attendee's email): only that ticket, never the rest of the order
  const code = String(query.get('code') || ''), tk = String(query.get('tk') || '');
  if (code) {
    const t = o && o.tickets.find((x) => x.code === code);
    const want = t ? ticketKey(o, code) : '';
    if (!t || tk.length !== want.length || !crypto.timingSafeEqual(Buffer.from(tk), Buffer.from(want))) fail(404, 'Ticket not found');
    return sendTicketPdf(res, { ...o, tickets: [t] }, code);
  }
  const k = String(query.get('k') || '');
  if (!o || !k || k.length !== o.key.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(o.key))) fail(404, 'Tickets not found');
  return sendTicketPdf(res, o);
});
// v3.0.23: send one ticket to the person who will use it (by text and/or email). Allowed with the order's secret key
// (My Dashboard and the full-screen tickets page have it). Saves them as the ticket holder.
const sendLog = new Map(); // orderId -> [timestamps]
route('POST', '/api/tickets/:id/send', ({ body, params }) => {
  const o = db.orders.find((x) => x.id === params.id);
  const k = String(body.k || '');
  if (!o || !k || k.length !== o.key.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(o.key))) fail(404, 'Tickets not found');
  if (o.status === 'refunded') fail(400, 'This order was refunded, so its tickets are no longer valid');
  const ev = db.events.find((e) => e.id === o.eventId) || fail(404, 'This event no longer exists');
  const t = o.tickets.find((x) => x.code === String(body.code || '')) || fail(404, 'Ticket not found');
  const name = str(body.name, { name: 'Name', max: 80 });
  const email = str(body.email, { name: 'Email', max: 160 }).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address');
  const phone = body.phone ? normalizePhone(body.phone) : '';
  if (body.phone && !phone) fail(400, 'Enter a valid mobile number, with the country code if it is not a US or Bahamas number');
  if (!email && !phone) fail(400, 'Enter an email address, a mobile number, or both');
  const now = Date.now();
  const recent = (sendLog.get(o.id) || []).filter((x) => now - x < 60 * 60000);
  if (recent.length >= 20) fail(429, 'You can send tickets up to 20 times an hour. Please try again later.');
  recent.push(now); sendLog.set(o.id, recent);
  if (name) { const [f, ...l] = name.split(/\s+/); Object.assign(t, { holderName: name, holderFirstName: f, holderLastName: l.join(' ') }); }
  if (email) t.holderEmail = email;
  if (phone) t.holderPhone = phone;
  saveDb();
  Notify.ticketSent(o, ev, t, { name: name || t.holderName || '', email, phone });
  return { ok: true, sentTo: { email: email || null, sms: phone || null }, ticket: { code: t.code, holderName: t.holderName || '' } };
});
const resendLog = new Map(); // orderId -> [timestamps]
route('POST', '/api/orders/:id/resend', ({ req, body, params }) => {
  const user = requireUser(req);
  const o = db.orders.find((x) => x.id === params.id && x.userId === user.id) || fail(404, 'Order not found');
  if (o.status === 'refunded') fail(400, 'This order was refunded, so its tickets are no longer valid');
  const ev = db.events.find((e) => e.id === o.eventId) || fail(404, 'This event no longer exists');
  const channel = ['email', 'sms', 'both'].includes(body.channel) ? body.channel : 'both';
  if (channel !== 'email' && !o.buyerPhone) fail(400, 'No mobile number is saved on this order');
  const now = Date.now();
  const recent = (resendLog.get(o.id) || []).filter((t) => now - t < 15 * 60000);
  if (recent.length >= 3) fail(429, 'You can resend tickets up to 3 times every 15 minutes. Please try again shortly, or download the PDF.');
  recent.push(now); resendLog.set(o.id, recent);
  const run = () => Notify.orderPlaced(o, ev, { buyerOnly: true, email: channel !== 'sms', sms: channel !== 'email' });
  run();
  return { ok: true, sentTo: { email: channel !== 'sms' ? o.buyerEmail : null, sms: channel !== 'email' ? o.buyerPhone : null } };
});

// ---------- event categories (Admin → Settings → Event categories) ----------
// db.settings.categories: [{ name, icon, from, to }] in display order. Not set = the built-in list.
const DEFAULT_CATEGORIES = [
  { name: 'Music', icon: '🎵', from: '#376eb8', to: '#5fa4f0' }, { name: 'Nightlife', icon: '🪩', from: '#2a1b5c', to: '#8a3ffc' },
  { name: 'Comedy', icon: '🎤', from: '#eb742a', to: '#f7b267' }, { name: 'Food & Drink', icon: '🍹', from: '#c0392b', to: '#eb742a' },
  { name: 'Sports', icon: '🏆', from: '#1d7a46', to: '#84d65f' }, { name: 'Arts', icon: '🎨', from: '#9b2c6e', to: '#eb742a' },
  { name: 'Business', icon: '💼', from: '#1b2a41', to: '#376eb8' }, { name: 'Community', icon: '🥁', from: '#3e7f22', to: '#84d65f' },
];
const CAT_MAX = 40;
function categoryList() { const l = db.settings.categories; return Array.isArray(l) && l.length ? l : DEFAULT_CATEGORIES; }
const categoryNames = () => categoryList().map((c) => c.name);
const categoryStyles = () => Object.fromEntries(categoryList().map((c) => [c.name, [c.from, c.to, c.icon]]));
function categoryCounts() { const n = {}; for (const e of db.events) n[e.category] = (n[e.category] || 0) + 1; return n; }
const categoriesOut = () => { const n = categoryCounts(); return categoryList().map((c) => ({ ...c, count: n[c.name] || 0 })); };
// How the category buttons look and behave on the site (Admin → Settings → Event categories → Category buttons)
const CAT_DISPLAY_DEFAULT = { layout: 'wrap', columns: 4, phoneColumns: 2, align: 'left', style: 'pill', size: 'md', colors: 'plain', showIcons: false, showCounts: false, showAll: true, allLabel: 'All', hover: 'outline', click: 'filter', toggle: true, arrows: true, title: '🏷️ Browse by Category', autoScroll: false, scrollSpeed: 4 };
function cleanCatDisplay(raw) {
  const d = { ...CAT_DISPLAY_DEFAULT }, r = raw && typeof raw === 'object' ? raw : {};
  const pick = (k, opts) => { if (opts.includes(r[k])) d[k] = r[k]; };
  pick('layout', ['wrap', 'row', 'grid', 'stack']); pick('align', ['left', 'center']); pick('style', ['pill', 'tile', 'card', 'bubble']);
  pick('size', ['sm', 'md', 'lg']); pick('colors', ['plain', 'category']); pick('hover', ['none', 'outline', 'lift', 'grow', 'glow', 'fill', 'shine', 'bounce']);
  pick('click', ['filter', 'jump']);
  const int = (k, lo, hi) => { const n = Math.round(Number(r[k])); if (Number.isFinite(n)) d[k] = Math.min(hi, Math.max(lo, n)); };
  int('columns', 2, 8); int('phoneColumns', 1, 4); int('scrollSpeed', 1, 10);
  for (const k of ['showIcons', 'showCounts', 'showAll', 'toggle', 'arrows', 'autoScroll']) if (typeof r[k] === 'boolean') d[k] = r[k];
  // title above the buttons ('' = no title)
  if (typeof r.title === 'string') d.title = r.title.replace(/[<>"\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (typeof r.allLabel === 'string') d.allLabel = r.allLabel.replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'All';
  return d;
}
const catDisplay = () => cleanCatDisplay(db.settings.categoryDisplay);
// upcoming published events per category, for the counts on the buttons
function liveCategoryCounts() { const n = {}; for (const e of upcomingPublished()) if (e.visibility !== 'private') n[e.category] = (n[e.category] || 0) + 1; return n; }
route('GET', '/api/admin/categories', ({ req }) => { requireAdmin(req); return { categories: categoriesOut(), display: catDisplay() }; });
// PUT, with POST as a twin for hosts whose firewall blocks PUT requests
const saveCategories = ({ req, body }) => {
  requireAdmin(req);
  const rows = Array.isArray(body.categories) ? body.categories : fail(400, 'Categories are missing');
  if (rows.length < 1) fail(400, 'Keep at least one category');
  if (rows.length > CAT_MAX) fail(400, `You can have up to ${CAT_MAX} categories`);
  const cur = categoryNames();
  const seen = new Set(), renames = new Map(), usedWas = new Set();
  const list = rows.map((r, i) => {
    r = r && typeof r === 'object' ? r : {};
    const name = String(r.name ?? '').replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim();
    if (!name) fail(400, `Category #${i + 1} needs a name`);
    if (name.length > 40) fail(400, `"${name.slice(0, 40)}…" is too long. Category names can be up to 40 characters.`);
    if (seen.has(name.toLowerCase())) fail(400, `"${name}" is in the list twice`);
    seen.add(name.toLowerCase());
    const icon = String(r.icon ?? '').replace(/[<>"'&\s]/g, '').slice(0, 16);
    const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : d);
    const was = typeof r.was === 'string' && cur.includes(r.was) ? r.was : '';
    if (was) { if (usedWas.has(was)) fail(400, `"${was}" can only be changed once`); usedWas.add(was); if (was !== name) renames.set(name, was); }
    return { name, icon: icon || '🎟️', from: hex(r.from, '#376eb8'), to: hex(r.to, '#84d65f'), was };
  });
  // a category that is taken away (not kept or renamed) must have no events
  const kept = new Set(list.map((c) => c.was || c.name));
  const counts = categoryCounts();
  for (const old of cur) {
    if (kept.has(old) || !counts[old]) continue;
    fail(400, `"${old}" is used by ${counts[old]} event${counts[old] === 1 ? '' : 's'}. Move ${counts[old] === 1 ? 'it' : 'them'} to another category first, or rename "${old}" instead of deleting it.`);
  }
  let moved = 0;
  for (const [name, was] of renames) for (const e of db.events) if (e.category === was) { e.category = name; moved++; }
  db.settings.categories = list.map(({ was, ...c }) => c);
  if (body.display !== undefined) db.settings.categoryDisplay = cleanCatDisplay(body.display);
  saveDb();
  return { categories: categoriesOut(), moved, display: catDisplay() };
};
route('PUT', '/api/admin/categories', saveCategories);
route('POST', '/api/admin/categories', saveCategories);

route('PUT', '/api/admin/settings', ({ req, body }) => {
  requireAdmin(req);
  const pct = Number(body.feePercent);
  const fixed = Number(body.feeFixed);
  if (!Number.isFinite(pct) || pct < 0 || pct > 30) fail(400, 'Fee percent must be between 0 and 30');
  if (!Number.isFinite(fixed) || fixed < 0 || fixed > 20) fail(400, 'Fixed fee must be between $0 and $20');
  db.settings.feePercent = round2(pct) / 100;
  db.settings.feeFixed = round2(fixed);
  saveDb();
  return { settings: settingsView() };
});

// ---------- static files ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.woff2': 'font/woff2' };
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.svg', '.json', '.webmanifest', '.txt', '.xml']);
const staticCache = new Map(); // file -> { mtimeMs, size, data, etag, br, gzip }
function staticEntry(file) {
  const st = fs.statSync(file);
  if (!st.isFile()) throw new Error('not a file');
  let e = staticCache.get(file);
  if (e && e.mtimeMs === st.mtimeMs && e.size === st.size) return e;
  const data = fs.readFileSync(file);
  e = { mtimeMs: st.mtimeMs, size: st.size, data, etag: '"' + crypto.createHash('sha1').update(data).digest('base64url').slice(0, 20) + '"' };
  if (staticCache.size > 400) staticCache.clear();
  staticCache.set(file, e);
  return e;
}
function serveStatic(req, res, pathname, search = '') {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  let e;
  try { e = staticEntry(file); } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
  const ext = path.extname(file).toLowerCase();
  // Files with ?v= in the address (and uploaded images, whose names never change) are cached for a year.
  // The page itself is always re-checked so visitors get the newest version straight away.
  const versioned = /[?&]v=/.test(search) || rel.startsWith('/uploads/');
  const cache = ext === '.html' || ext === '.webmanifest' || rel === '/sw.js' ? 'no-cache' : versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=86400, stale-while-revalidate=604800';
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache, 'ETag': e.etag, ...SECURITY_HEADERS };
  if (COMPRESSIBLE.has(ext)) headers['Vary'] = 'Accept-Encoding';
  // The page includes the preloader settings, so its version tag changes when they change.
  const preHtml = ext === '.html' && e.data.includes('__PRELOADER__') ? (preloaderHtml() || '') + cookieNoticeHtml() : null;
  const seoTag = ext === '.html' && e.data.includes('__ORIGIN__') ? crypto.createHash('sha1').update(JSON.stringify(db.settings.seo || {})).digest('base64url').slice(0, 8) : '';
  if (preHtml !== null || seoTag) headers['ETag'] = e.etag.slice(0, -1) + '-' + crypto.createHash('sha1').update((preHtml || '') + seoTag).digest('base64url').slice(0, 8) + '"';
  if (req.headers['if-none-match'] === headers['ETag']) { res.writeHead(304, headers); return res.end(); }
  let body = e.data;
  if (ext === '.html' && e.data.includes('__ORIGIN__')) {
    // Social media previews need full web addresses, so fill in this site's address.
    const origin = requestOrigin(req);
    e.byOrigin ||= new Map();
    const key = origin + '\n' + (preHtml || '') + '\n' + seoTag;
    let o = e.byOrigin.get(key);
    if (!o) { o = { data: Buffer.from(seoHomeHtml(e.data.toString('utf8').split('__ORIGIN__').join(origin).split('__PRELOADER__').join(preHtml || ''), origin)) }; if (e.byOrigin.size > 20) e.byOrigin.clear(); e.byOrigin.set(key, o); }
    const enc2 = pickEncoding(req);
    if (enc2) { o[enc2] ||= compress(o.data, enc2); body = o[enc2]; headers['Content-Encoding'] = enc2; } else body = o.data;
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  const enc = COMPRESSIBLE.has(ext) && e.data.length > 1024 ? pickEncoding(req) : null;
  if (enc) {
    if (!e[enc]) e[enc] = enc === 'br'
      ? zlib.brotliCompressSync(e.data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } })
      : zlib.gzipSync(e.data, { level: 9 });
    body = e[enc]; headers['Content-Encoding'] = enc;
  }
  headers['Content-Length'] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

// ---------- Speed & Security (Admin Panel → Speed & Security) ----------
// Blocks AI scrapers and AI assistants, hacking tools and web addresses that look like attacks. Admins are never blocked.
const PROTECT_DEFAULTS = { aiTrain: true, aiAssist: true, scanners: true, firewall: true };
const protectSettings = () => ({ ...PROTECT_DEFAULTS, ...(db.settings.protect || {}) });
const AI_TRAIN = ['GPTBot', 'ClaudeBot', 'Claude-Web', 'anthropic-ai', 'CCBot', 'Bytespider', 'Amazonbot', 'meta-externalagent', 'FacebookBot', 'Diffbot', 'ImagesiftBot', 'Omgilibot', 'Omgili', 'cohere-ai', 'cohere-training-data-crawler', 'PerplexityBot', 'YouBot', 'Timpibot', 'AI2Bot', 'Ai2Bot-Dolma', 'PanguBot', 'Kangaroo Bot', 'Scrapy', 'img2dataset', 'VelenPublicWebCrawler', 'ICC-Crawler', 'Brightbot', 'TikTokSpider', 'QualifiedBot', 'Crawlspace', 'Factset_spyderbot', 'FirecrawlAgent', 'Webzio', 'ChatGLM-Spider', 'Sidetrade', 'iaskspider', 'Andibot', 'bigsur.ai', 'Cotoyogi', 'aiHitBot', 'Thinkbot', 'SBIntuitionsBot', 'LinerBot', 'Novellum', 'Google-CloudVertexBot', 'EchoboxBot', 'Datenbank Crawler', 'Spider/1.0 (OAI)'];
const AI_ASSIST = ['ChatGPT-User', 'OAI-SearchBot', 'ChatGPT Agent', 'Claude-User', 'Claude-SearchBot', 'Perplexity-User', 'DuckAssistBot', 'MistralAI-User', 'meta-externalfetcher', 'Gemini-Deep-Research', 'Amzn-User', 'NovaAct', 'Devin/', 'YandexAdditional', 'Operator/', 'Manus-User'];
const AI_TOKENS = ['Google-Extended', 'Applebot-Extended', 'Webzio-Extended', 'cohere-ai'];
const SCANNERS = ['sqlmap', 'nikto', 'wpscan', 'nuclei', 'masscan', 'zgrab', 'acunetix', 'netsparker', 'nessus', 'openvas', 'nmap scripting', 'dirbuster', 'gobuster', 'ffuf', 'feroxbuster', 'whatweb', 'wfuzz', 'jorgee', 'w3af', 'arachni', 'commix', 'fimap', 'skipfish', 'xsstrike', 'dotdotpwn', 'zmeu', 'morfeus', 'httrack', 'havij', 'paros', 'webinspect', 'appscan', 'jaeles', 'dalfox', 'CensysInspect', 'Expanse, a Palo Alto', 'InternetMeasurement', 'l9explore', 'l9tcpid', 'Nimbostratus', 'masscan-ng', 'Hello, World', 'sysscan', 'zgrab2'];
const FIREWALL = [
  ['SQL injection', /union(?:\s|\+|\/\*.*?\*\/)+(?:all(?:\s|\+)+)?select\b|information_schema|load_file\s*\(|into\s+(?:out|dump)file|benchmark\s*\(|\bsleep\s*\(\s*\d|waitfor\s+delay|'\s*or\s+'?\d+'?\s*=\s*'?\d+/i],
  ['Script injection', /<\s*\/?\s*script\b|javascript\s*:|<[^>]*\bon(?:error|load|mouseover|focus|toggle|animationstart)\s*=|<\s*iframe\b|document\.cookie/i],
  ['Path probing', /\.\.\/|\.\.\\|\/etc\/passwd|\/proc\/self|\b(?:php|phar|expect|zip|glob):\/\//i],
  ['Code injection', /base64_decode\s*\(|\beval\s*\(|\bassert\s*\(|shell_exec|passthru\s*\(|\bsystem\s*\(|\$\{jndi:|<\?php/i],
];
const FILE_PROBE = /\/(?:\.env|\.git|\.svn|\.hg|\.ds_store|\.aws|\.ssh|\.htpasswd|\.htaccess|phpmyadmin|adminer\.php|cgi-bin|vendor\/phpunit|wp-config\.php[^/?]*|wp-login\.php|xmlrpc\.php|wp-admin|[^/?]*\.(?:sql|bak|old|swp|orig|php\d?))(?:\/|$)/i;
const protectLog = { days: {}, recent: [] }; // kept in memory (starts again when the server restarts)
function protectRecord(req, why, what, pathname) {
  const day = siteParts(new Date()).date;
  (protectLog.days[day] ||= {})[why] = (protectLog.days[day][why] || 0) + 1;
  for (const k of Object.keys(protectLog.days).sort().reverse().slice(14)) delete protectLog.days[k];
  const ip = clientIp(req);
  const masked = /^(\d+\.\d+\.\d+)\.\d+$/.test(ip) ? ip.replace(/\.\d+$/, '.x') : ip.includes(':') ? ip.split(':').slice(0, 3).join(':') + ':…' : ip;
  protectLog.recent.unshift({ t: Math.floor(Date.now() / 1000), why, what: String(what || '').slice(0, 160), path: String(pathname || '').slice(0, 120), ip: masked, ua: String(req.headers['user-agent'] || '').slice(0, 140) });
  protectLog.recent.length = Math.min(protectLog.recent.length, 50);
}
// Returns true when the request was blocked (the response is already sent)
function protectGate(req, res, url) {
  const s = protectSettings();
  const ua = String(req.headers['user-agent'] || '');
  const hit = (list) => ua && list.find((n) => ua.toLowerCase().includes(n.toLowerCase()));
  let why = null, what = '', code = 403, n;
  if (s.scanners && (n = hit(SCANNERS))) { why = 'Hacking tool'; what = n; }
  else if (s.aiTrain && (n = hit(AI_TRAIN))) { why = 'AI scraper'; what = n; }
  else if (s.aiAssist && (n = hit(AI_ASSIST))) { why = 'AI assistant'; what = n; }
  else if ((s.aiTrain || s.aiAssist) && /^\/(?:llms(?:-full)?\.txt|openapi\.json|ai\.txt|\.well-known\/(?:api-catalog|auth\.md|ard\.json|mcp(?:\.json|\/.*)?|agent\.json|ai-plugin\.json))$/i.test(url.pathname)) { why = 'AI agent file'; what = url.pathname; code = 404; }
  else if (s.firewall) {
    if (FILE_PROBE.test(url.pathname)) { why = 'File probing'; what = url.pathname; code = 404; }
    else {
      let dec = req.url;
      try { dec = decodeURIComponent(decodeURIComponent(req.url.replace(/\+/g, ' '))); } catch { try { dec = decodeURIComponent(req.url); } catch {} }
      for (const [w, re] of FIREWALL) if (re.test(dec)) { why = w; what = dec.slice(0, 160); break; }
    }
  }
  if (!why) return false;
  const u = currentUser(req);
  if (u && u.role === 'admin') return false; // admins are never blocked
  protectRecord(req, why, what, url.pathname);
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
  res.end(code === 404 ? 'Not found' : 'Access denied');
  return true;
}
function protectRobots() {
  const s = protectSettings();
  if (!s.aiTrain && !s.aiAssist) return '';
  const names = [...new Set([...(s.aiTrain ? [...AI_TRAIN, ...AI_TOKENS] : []), ...(s.aiAssist ? AI_ASSIST : [])].map((n) => n.replace(/[^A-Za-z0-9._-].*$/, '').trim()).filter(Boolean))];
  return `\n# BEGIN TicketJunkies: no AI bots\n${names.map((n) => `User-agent: ${n}\n`).join('')}Disallow: /\n# END TicketJunkies: no AI bots\n`;
}
route('GET', '/api/admin/protect', ({ req }) => {
  requireAdmin(req);
  return { settings: protectSettings(), status: { platform: 'node', https: requestOrigin(req).startsWith('https:') }, log: protectLog };
});
route('PUT', '/api/admin/protect', ({ req, body }) => {
  requireAdmin(req);
  if (body && body.clearLog) { protectLog.days = {}; protectLog.recent = []; }
  else {
    const cur = protectSettings();
    const inp = body && typeof body.settings === 'object' && body.settings ? body.settings : {};
    for (const k of Object.keys(PROTECT_DEFAULTS)) if (k in inp) cur[k] = !!inp[k];
    db.settings.protect = cur;
    saveDb();
  }
  return { settings: protectSettings(), status: { platform: 'node', https: requestOrigin(req).startsWith('https:') }, log: protectLog };
});

// ---------- Admin Panel → SSL & HTTPS ----------
// The certificate itself comes from the web host / proxy (e.g. a free Let's Encrypt certificate). These settings make the
// site use it: http → https, HSTS, upgrade insecure items. Force HTTPS only works once the Site address (Notifications) is https.
const SSL_DEFAULTS = { forceHttps: true, hsts: '6m', hstsSub: false, hstsPreload: false, upgradeInsecure: true };
function sslSettings() {
  const s = db.settings.ssl && typeof db.settings.ssl === 'object' ? db.settings.ssl : {};
  const out = { ...SSL_DEFAULTS };
  for (const k of Object.keys(SSL_DEFAULTS)) if (k in s) out[k] = k === 'hsts' ? (['off', '6m', '1y'].includes(s[k]) ? s[k] : '6m') : !!s[k];
  return out;
}
const siteHttps = () => /^https:\/\//i.test(String(N().siteUrl || ''));
function hstsValue() {
  const s = sslSettings();
  if (s.hsts === 'off') return '';
  let v = 'max-age=' + (s.hsts === '1y' ? 31536000 : 15552000);
  if (s.hstsSub) v += '; includeSubDomains';
  if (s.hstsSub && s.hstsPreload && s.hsts === '1y') v += '; preload';
  return v;
}
/** Sends http visitors to https and adds the HTTPS headers. Returns true when the request was redirected. */
function sslGate(req, res) {
  const s = sslSettings();
  const https = requestOrigin(req).startsWith('https:');
  if (!https && s.forceHttps && siteHttps()) {
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const siteHost = new URL(site()).host;
    const bare = (x) => x.toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '');
    // never for localhost / the server's own address (so the site can still be reached directly)
    if (host && !/^(localhost|127\.|\[::1\]|0\.0\.0\.0)/i.test(host)) {
      const to = 'https://' + (bare(host) === bare(siteHost) ? host.replace(/:80$/, '') : siteHost) + req.url;
      res.writeHead(req.method === 'GET' || req.method === 'HEAD' ? 301 : 308, { Location: to, 'Cache-Control': 'no-cache' });
      res.end();
      return true;
    }
  }
  if (https) {
    const v = hstsValue();
    if (v) res.setHeader('Strict-Transport-Security', v);
    if (s.upgradeInsecure) res.setHeader('Content-Security-Policy', BASE_HEADERS['Content-Security-Policy'] + '; upgrade-insecure-requests');
  }
  return false;
}
async function sslCertInfo(host) {
  const tls = await import('node:tls');
  const one = (verify) => new Promise((resolve) => {
    const sock = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: verify, timeout: 8000 }, () => { const c = sock.getPeerCertificate(); sock.end(); resolve({ ok: true, cert: c }); });
    sock.on('error', (e) => resolve({ ok: false, error: e.message }));
    sock.on('timeout', () => { sock.destroy(); resolve({ ok: false, error: 'timed out' }); });
  });
  const a = await one(false);
  if (!a.ok || !a.cert || !a.cert.valid_to) return { host, found: false, trusted: false, error: `No secure connection on port 443${a.error ? ' (' + a.error + ')' : ''}. Turn on SSL with your host.` };
  const c = a.cert;
  const names = String(c.subjectaltname || '').split(',').map((x) => x.trim()).filter((x) => x.startsWith('DNS:')).map((x) => x.slice(4).toLowerCase());
  if (!names.length && c.subject && c.subject.CN) names.push(String(c.subject.CN).toLowerCase());
  const covers = (hh) => names.some((n) => n === hh || (n.startsWith('*.') && hh.split('.').length === n.split('.').length && hh.slice(hh.indexOf('.')) === n.slice(1)));
  const bare = host.replace(/^www\./, '');
  const to = new Date(c.valid_to);
  const b = await one(true);
  return {
    host, found: true, trusted: b.ok, issuer: (c.issuer && (c.issuer.O || c.issuer.CN)) || '', names: names.slice(0, 20),
    validFrom: new Date(c.valid_from).toISOString(), validTo: to.toISOString(), daysLeft: Math.floor((to - Date.now()) / 86400000),
    coversHost: covers(host), coversBare: covers(bare), coversWww: covers('www.' + bare),
  };
}
async function sslCheck(host) {
  const r = { at: Math.floor(Date.now() / 1000), host, siteHttps: siteHttps(), homeUrl: site() + '/' };
  r.cert = await sslCertInfo(host);
  const get = async (u, opts = {}) => { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 12000); try { return await fetch(u, { redirect: 'manual', signal: ac.signal, headers: { 'User-Agent': 'Mozilla/5.0 TicketJunkies SSL check' }, ...opts }); } finally { clearTimeout(t); } };
  try {
    const x = await get('http://' + host + '/');
    const loc = x.headers.get('location') || '';
    r.redirect = { ok: [301, 302, 307, 308].includes(x.status) && /^https:\/\//i.test(loc), code: x.status, location: loc, permanent: [301, 308].includes(x.status) };
  } catch (e) { r.redirect = { ok: false, error: e.message }; }
  try {
    const x = await get('https://' + host + '/', { redirect: 'follow' });
    const html = await x.text();
    const items = new Map();
    for (const m of html.matchAll(/<(img|script|iframe|source|video|audio|link)\b[^>]*?\b(?:src|href|srcset|poster)\s*=\s*["'](http:\/\/[^"'\s>]+)/gi)) {
      if (m[1].toLowerCase() === 'link' && !/rel\s*=\s*["']?(?:stylesheet|preload|icon|manifest|apple-touch-icon)/i.test(m[0])) continue;
      items.set(m[2], m[1].toLowerCase());
    }
    const list = [...items].map(([url, type]) => ({ type, url }));
    r.mixed = { checked: true, code: x.status, count: list.length, items: list.slice(0, 15), upgraded: /upgrade-insecure-requests/i.test(x.headers.get('content-security-policy') || '') };
    r.hstsHeader = x.headers.get('strict-transport-security') || '';
  } catch (e) { r.mixed = { checked: false, error: e.message }; }
  db.settings.sslCheck = r;
  saveDb();
  return r;
}
function sslStatus(req) {
  let host = ''; try { host = new URL(site()).hostname; } catch {}
  return { platform: 'node', https: requestOrigin(req).startsWith('https:'), siteHttps: siteHttps(), homeUrl: site() + '/', host, hstsHeader: hstsValue() };
}
route('GET', '/api/admin/ssl', ({ req }) => { requireAdmin(req); return { settings: sslSettings(), status: sslStatus(req), check: db.settings.sslCheck || null }; });
route('PUT', '/api/admin/ssl', ({ req, body }) => {
  requireAdmin(req);
  const inp = body && typeof body.settings === 'object' && body.settings ? body.settings : {};
  const cur = sslSettings();
  for (const k of Object.keys(SSL_DEFAULTS)) if (k in inp) cur[k] = k === 'hsts' ? (['off', '6m', '1y'].includes(inp[k]) ? inp[k] : '6m') : !!inp[k];
  if (cur.forceHttps && !siteHttps() && inp.forceHttps) fail(400, 'Force HTTPS can only be turned on once your Site address (Settings → Notifications) starts with https://. Turn on SSL with your host first.');
  db.settings.ssl = cur;
  saveDb();
  return { settings: sslSettings(), status: sslStatus(req), check: db.settings.sslCheck || null };
});
route('POST', '/api/admin/ssl/check', async ({ req, body }) => {
  requireAdmin(req);
  let host = String((body && body.host) || '').trim().toLowerCase();
  if (host && !/^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) fail(400, 'Enter a domain like ticketjunkies.com');
  if (!host) { try { host = new URL(site()).hostname; } catch {} }
  if (!host || /^(localhost|127\.)/.test(host)) fail(400, 'Enter your domain (e.g. ticketjunkies.com) — this server has no public address yet.');
  const check = await sslCheck(host);
  return { settings: sslSettings(), status: sslStatus(req), check };
});

// ---------- Admin Panel → SEO ----------
const SEO_SEPS = ['|', '-', '–', '—', '·', '•', '»', '/'];
const SEO_DEFAULTS = {
  siteName: '', sep: '|', homeTitle: '', homeDesc: '', shareImage: '',
  eventTitle: '{event} {sep} {site}', eventDesc: '📅 {date} · 📍 {venue}, {city} · 🎟️ {price}. {description}',
  pastEvents: true, sitemap: true, schemaEvents: true, schemaSite: true, google: '', bing: '', events: {}, searchable: true,
};
let seoVer = 1;
function seoSettings() {
  const s = db.settings.seo && typeof db.settings.seo === 'object' ? db.settings.seo : {};
  const out = { ...SEO_DEFAULTS, events: {} };
  for (const [k, v] of Object.entries(SEO_DEFAULTS)) if (k in s) out[k] = typeof v === 'boolean' ? !!s[k] : typeof v === 'object' ? (s[k] && typeof s[k] === 'object' ? s[k] : {}) : String(s[k]);
  if (!SEO_SEPS.includes(out.sep)) out.sep = '|';
  if (!out.eventTitle.trim()) out.eventTitle = SEO_DEFAULTS.eventTitle;
  if (!out.eventDesc.trim()) out.eventDesc = SEO_DEFAULTS.eventDesc;
  return out;
}
const seoSiteName = () => seoSettings().siteName.trim() || 'TicketJunkies.com';
const seoCut = (s, n) => { s = String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const seoCode = (v) => { v = String(v || '').trim(); const m = /content\s*=\s*["']([^"']+)/i.exec(v); if (m) v = m[1]; return v.replace(/[^A-Za-z0-9_\-=.:]/g, '').slice(0, 120); };
function seoPrice(ev) {
  const open = ev.tiers.filter((t) => isPublicTier(t) && t.quantity > t.sold);
  if (!open.length) return 'Sold out';
  const min = Math.min(...open.map((t) => t.price));
  return min === 0 ? 'Free entry' : `Tickets from $${min.toFixed(2)}`;
}
function seoFill(tpl, ev) {
  const s = seoSettings();
  const map = {
    '{event}': ev.title, '{site}': seoSiteName(), '{sep}': s.sep, '{date}': when(ev.startsAt), '{venue}': ev.venue || '', '{city}': ev.city || '',
    '{price}': seoPrice(ev) + (ev.status === 'cancelled' ? ' · CANCELLED' : ''), '{category}': ev.category || '', '{organizer}': ev.organizerName || '',
    '{description}': seoCut(ev.description, 140),
  };
  let out = tpl.replace(/\{(event|site|sep|date|venue|city|price|category|organizer|description)\}/g, (m) => map[m]);
  out = out.replace(/\s+,/g, ',').replace(/,\s*(·|\.|$)/g, ' $1').replace(/\s{2,}/g, ' ');
  const seps = SEO_SEPS.map((x) => x.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')).join('');
  return out.replace(new RegExp(`^[\\s${seps}]+|[\\s${seps}]+$`, 'g'), '').trim();
}
const seoOverride = (ev, k) => (seoSettings().events[ev.id] || {})[k] || '';
const seoEventTitle = (ev) => String(seoOverride(ev, 'title')).trim() || seoFill(seoSettings().eventTitle, ev);
const seoEventDesc = (ev) => String(seoOverride(ev, 'desc')).trim() || seoCut(seoFill(seoSettings().eventDesc, ev), 158);
const seoEventNoindex = (ev) => !!seoOverride(ev, 'noindex') || hiddenStatus(ev.status) || (!seoSettings().pastEvents && new Date(ev.endsAt).getTime() < Date.now());
function seoVerifyTags() {
  const s = seoSettings();
  let out = '';
  if (seoCode(s.google)) out += `<meta name="google-site-verification" content="${h(seoCode(s.google))}" />\n  `;
  if (seoCode(s.bing)) out += `<meta name="msvalidate.01" content="${h(seoCode(s.bing))}" />\n  `;
  if (!s.searchable) out += '<meta name="robots" content="noindex, nofollow" />\n  ';
  return out;
}
/** Home page <head>: search title/description, site name, share image, verification codes. */
function seoHomeHtml(html, origin) {
  const s = seoSettings();
  const set = (re, val) => { html = html.replace(re, val); };
  const name = seoSiteName();
  if (s.homeTitle.trim()) {
    set(/<title>[^<]*<\/title>/, `<title>${h(s.homeTitle.trim())}</title>`);
    set(/<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${h(s.homeTitle.trim())}" />`);
    set(/<meta name="twitter:title" content="[^"]*"\s*\/?>/, `<meta name="twitter:title" content="${h(s.homeTitle.trim())}" />`);
  }
  if (s.homeDesc.trim()) {
    const d = seoCut(s.homeDesc, 300);
    set(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${h(d)}" />`);
    set(/<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${h(d)}" />`);
    set(/<meta name="twitter:description" content="[^"]*"\s*\/?>/, `<meta name="twitter:description" content="${h(d)}" />`);
  }
  if (s.siteName.trim()) {
    set(/<meta property="og:site_name" content="[^"]*"\s*\/?>/, `<meta property="og:site_name" content="${h(name)}" />`);
    set(/<meta property="og:image:alt" content="[^"]*"\s*\/?>/, `<meta property="og:image:alt" content="${h(name)}" />`);
    html = html.replace(/("@type":"WebSite","name":)"[^"]*"/, `$1${JSON.stringify(name).replace(/</g, '\\u003c')}`);
  }
  if (s.shareImage.trim()) {
    const img = s.shareImage.startsWith('/') ? origin + s.shareImage : s.shareImage;
    set(/<meta property="og:image" content="[^"]*"\s*\/?>/, `<meta property="og:image" content="${h(img)}" />`);
    set(/<meta name="twitter:image" content="[^"]*"\s*\/?>/, `<meta name="twitter:image" content="${h(img)}" />`);
    html = html.replace(/<meta property="og:image:(width|height)" content="[^"]*"\s*\/?>\s*/g, '');
  }
  if (!s.schemaSite) html = html.replace(/<script type="application\/ld\+json">\{"@context":"https:\/\/schema\.org","@type":"WebSite"[^<]*<\/script>\s*/, '');
  const v = seoVerifyTags();
  if (v) html = html.replace('<meta name="color-scheme"', v + '<meta name="color-scheme"');
  return html;
}
function seoIssues(ev, title, desc) {
  const i = [];
  if (!ev.imageUrl) i.push('No flyer image (Google and social media show a picture)');
  if (String(ev.description || '').trim().length < 80) i.push('Short description (write 2–3 sentences about the event)');
  if (!String(ev.address || '').trim()) i.push('No street address for the venue');
  if (title.length > 60) i.push(`Search title is long (${title.length} characters; Google shows about 60)`);
  if (desc.length > 160) i.push(`Search description is long (${desc.length} characters; Google shows about 155)`);
  return i;
}
function seoSitemapEvents() {
  const s = seoSettings();
  return db.events.filter((e) => (e.status === 'published' || e.status === 'cancelled') && !seoEventNoindex(e) && (s.pastEvents || new Date(e.endsAt).getTime() > Date.now()));
}
function seoPayload(req) {
  const s = seoSettings();
  const origin = requestOrigin(req);
  const now = Date.now();
  const events = db.events.filter((e) => !hiddenStatus(e.status) && new Date(e.endsAt).getTime() > now - 60 * 86400000).map((ev) => {
    const title = seoEventTitle(ev), desc = seoEventDesc(ev);
    const flyer = ev.imageShareUrl || ev.imageUrl;
    return {
      id: ev.id, name: ev.title, startsAt: ev.startsAt, ended: new Date(ev.endsAt).getTime() < now, status: ev.status, url: origin + eventPath(ev),
      image: flyer ? (flyer.startsWith('/') ? origin + flyer : flyer) : (s.shareImage || `${origin}/og/${OG_CAT[ev.category] || 'default'}.png`),
      title, desc, autoTitle: seoFill(s.eventTitle, ev), autoDesc: seoCut(seoFill(s.eventDesc, ev), 158), override: s.events[ev.id] || null, noindex: seoEventNoindex(ev), issues: seoIssues(ev, title, desc),
    };
  }).sort((a, b) => (a.ended !== b.ended ? (a.ended ? 1 : -1) : a.ended ? b.startsAt.localeCompare(a.startsAt) : a.startsAt.localeCompare(b.startsAt)));
  return { settings: s, events, status: {
    platform: 'node', blogPublic: s.searchable, https: origin.startsWith('https:'), seoPlugin: '', homeUrl: origin + '/', siteNameDefault: 'TicketJunkies.com', tagline: '',
    homeTitleDefault: 'TicketJunkies.com — Discover events & buy tickets', sitemapUrl: origin + '/sitemap.xml', sitemapCount: 1 + seoSitemapEvents().length, prettyLinks: true,
    logo: origin + '/logo.png', defaultImage: origin + '/og/default.png', seps: SEO_SEPS,
  } };
}
route('GET', '/api/admin/seo', ({ req }) => { requireAdmin(req); return seoPayload(req); });
route('PUT', '/api/admin/seo', ({ req, body }) => {
  requireAdmin(req);
  const inp = body && typeof body.settings === 'object' && body.settings ? body.settings : {};
  const cur = seoSettings();
  const txt = (v, max) => String(v ?? '').replace(/<[^>]*>/g, '').trim().slice(0, max);
  for (const [k, max] of Object.entries({ siteName: 80, homeTitle: 120, homeDesc: 320, eventTitle: 200, eventDesc: 400 })) if (k in inp) cur[k] = txt(inp[k], max);
  if ('sep' in inp) cur.sep = SEO_SEPS.includes(inp.sep) ? inp.sep : '|';
  if ('shareImage' in inp) { const u = String(inp.shareImage || '').trim(); if (u && !/^(https?:\/\/|\/)[^\s"'<>]*$/i.test(u)) fail(400, 'The share image must be a web address (https://…)'); cur.shareImage = u; }
  for (const k of ['google', 'bing']) if (k in inp) cur[k] = seoCode(inp[k]);
  for (const k of ['pastEvents', 'sitemap', 'schemaEvents', 'schemaSite']) if (k in inp) cur[k] = !!inp[k];
  if (body && 'blogPublic' in body) cur.searchable = !!body.blogPublic;
  if (body && body.event && body.event.id) {
    const id = String(body.event.id);
    if (!db.events.some((e) => e.id === id)) fail(404, 'Event not found');
    const o = { title: txt(body.event.title, 120), desc: txt(body.event.desc, 320), noindex: !!body.event.noindex };
    if (!o.title && !o.desc && !o.noindex) delete cur.events[id]; else cur.events[id] = o;
  }
  for (const id of Object.keys(cur.events)) if (!db.events.some((e) => e.id === id)) delete cur.events[id];
  db.settings.seo = cur;
  seoVer++;
  saveDb();
  return seoPayload(req);
});

// ---------- SEO: robots.txt + sitemap.xml ----------
function seoFile(req, res, name) {
  const origin = requestOrigin(req);
  let body, type;
  if (name === 'robots') {
    type = 'text/plain; charset=utf-8';
    const so = seoSettings();
    body = !so.searchable ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\nDisallow: /api/\n${so.sitemap ? `\nSitemap: ${origin}/sitemap.xml\n` : ''}` + protectRobots();
  } else {
    type = 'application/xml; charset=utf-8';
    const now = Date.now();
    if (!seoSettings().sitemap || !seoSettings().searchable) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
    void now;
    const evs = seoSitemapEvents();
    body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${h(origin)}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>\n${evs.map((e) => `  <url><loc>${h(origin)}${h(eventPath(e))}</loc><lastmod>${(e.updatedAt || e.createdAt || new Date().toISOString()).slice(0, 10)}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`).join('\n')}\n</urlset>\n`;
  }
  let buf = Buffer.from(body);
  const headers = { 'Content-Type': type, 'Cache-Control': 'public, max-age=3600', 'Vary': 'Accept-Encoding', ...SECURITY_HEADERS };
  const enc = buf.length > 1024 ? pickEncoding(req) : null;
  if (enc) { buf = compress(buf, enc); headers['Content-Encoding'] = enc; }
  res.writeHead(200, headers);
  res.end(buf);
}

// ---------- share pages (link previews for WhatsApp, Facebook, X, iMessage…) ----------
const OG_CAT = { 'Music': 'music', 'Nightlife': 'nightlife', 'Comedy': 'comedy', 'Food & Drink': 'food', 'Sports': 'sports', 'Arts': 'arts', 'Business': 'business', 'Community': 'community' };
function requestOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (req.socket.encrypted ? 'https' : 'http');
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  return /^[\w.:-]+$/.test(host) ? `${proto === 'https' ? 'https' : 'http'}://${host}` : site();
}
// Google "Event" rich results (shows date, venue and price in search)
function eventJsonLd(ev, origin, img) {
  const open = ev.tiers.filter((t) => isPublicTier(t));
  const venues = [{ name: ev.venue, address: ev.address, city: ev.city }, ...(ev.extraVenues || [])];
  const place = (v) => ({ '@type': 'Place', name: v.name, address: { '@type': 'PostalAddress', streetAddress: v.address || undefined, addressLocality: v.city || undefined, addressCountry: db.settings.maps?.country || 'BS' } });
  return {
    '@context': 'https://schema.org', '@type': 'Event', name: ev.title, description: ev.description.slice(0, 500),
    startDate: ev.startsAt, endDate: ev.endsAt, image: [img],
    eventStatus: ev.status === 'cancelled' ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: venues.length > 1 ? venues.map(place) : place(venues[0]),
    organizer: (ev.organizers && ev.organizers.length ? ev.organizers : [ev.organizerName]).filter(Boolean).map((n) => ({ '@type': 'Organization', name: n })),
    offers: open.map((t) => ({ '@type': 'Offer', name: t.name, price: t.price.toFixed(2), priceCurrency: 'USD', url: origin + eventPath(ev), availability: t.quantity > t.sold ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut', validFrom: ev.createdAt })),
  };
}
function sharePage(req, res, id) {
  const ev = db.events.find((e) => e.id === id && !hiddenStatus(e.status));
  const origin = requestOrigin(req);
  const target = ev ? eventPath(ev) : '/';
  const title = ev ? ev.title : 'TicketJunkies.com';
  const price = ev ? (() => { const open = ev.tiers.filter((t) => isPublicTier(t) && t.quantity > t.sold); if (!open.length) return 'Sold out'; const min = Math.min(...open.map((t) => t.price)); return min === 0 ? 'Free entry' : `Tickets from $${min.toFixed(2)}`; })() : '';
  const desc = ev
    ? `📅 ${when(ev.startsAt)} · 📍 ${[ev.venue, ev.city].filter(Boolean).join(', ')}${price ? ` · 🎟️ ${price}` : ''}${ev.status === 'cancelled' ? ' · CANCELLED' : ''}. ${ev.description.replace(/\s+/g, ' ').slice(0, 140)}`
    : 'Discover events and buy tickets on TicketJunkies.com';
  const flyer = ev && (ev.imageShareUrl || ev.imageUrl);
  const img = flyer ? (flyer.startsWith('/') ? origin + flyer : flyer) : `${origin}/og/${(ev && OG_CAT[ev.category]) || 'default'}.png`;
  const url = ev ? origin + eventPath(ev) : `${origin}/e/`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${h(title)} | TicketJunkies.com</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="${h(desc)}">
<link rel="canonical" href="${h(url)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="TicketJunkies.com">
<meta property="og:title" content="${h(title)}"><meta property="og:description" content="${h(desc)}">
<meta property="og:url" content="${h(url)}"><meta property="og:image" content="${h(img)}"><meta property="og:image:alt" content="${h(title)}">
${ev && ev.imageUrl ? '' : '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${h(title)}"><meta name="twitter:description" content="${h(desc)}"><meta name="twitter:image" content="${h(img)}">
<meta property="og:locale" content="en_US">${ev ? `<meta property="event:start_time" content="${h(ev.startsAt)}"><meta property="event:end_time" content="${h(ev.endsAt)}">` : ''}
<link rel="icon" href="/favicon.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
${ev ? `<script type="application/ld+json">${JSON.stringify(eventJsonLd(ev, origin, img)).replace(/</g, '\\u003c')}</script>` : ''}
<meta http-equiv="refresh" content="0;url=${h(target)}">
<script>location.replace(${JSON.stringify(target)});</script>
</head><body style="font-family:system-ui,sans-serif;text-align:center;padding:60px 20px"><img src="/logo.png" alt="TicketJunkies.com" style="max-width:320px"><p>Opening <a href="${h(target)}">${h(title)}</a>…</p></body></html>`;
  if (ev) ev.shareViews = (ev.shareViews || 0) + 1;
  let out = Buffer.from(html);
  const sh = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'Vary': 'Accept-Encoding', ...SECURITY_HEADERS };
  const enc = out.length > 1024 ? pickEncoding(req) : null;
  if (enc) { out = compress(out, enc); sh['Content-Encoding'] = enc; }
  res.writeHead(ev ? 200 : 404, sh);
  res.end(out);
}

/** The app page for /event/<slug>/, with the event's own title, description and flyer for link previews. */
function prettyEventPage(req, res, slug) {
  const ev = db.events.find((e) => e.slug === slug);
  let e;
  try { e = staticEntry(path.join(PUBLIC, 'index.html')); } catch { res.writeHead(404); return res.end('Not found'); }
  const origin = requestOrigin(req);
  let html = seoHomeHtml(e.data.toString('utf8').split('__ORIGIN__').join(origin).split('__PRELOADER__').join((preloaderHtml() || '') + cookieNoticeHtml()), origin);
  if (ev && !hiddenStatus(ev.status)) {
    const open = ev.tiers.filter((t) => isPublicTier(t) && t.quantity > t.sold);
    const price = !open.length ? 'Sold out' : Math.min(...open.map((t) => t.price)) === 0 ? 'Free entry' : `Tickets from $${Math.min(...open.map((t) => t.price)).toFixed(2)}`;
    void price;
    // Admin Panel → SEO: title/description templates or this event's own text
    const so = seoSettings();
    const desc = seoEventDesc(ev);
    const ogTitle = String(seoOverride(ev, 'title')).trim() || ev.title;
    const flyer = ev.imageShareUrl || ev.imageUrl;
    const img = flyer ? (flyer.startsWith('/') ? origin + flyer : flyer) : so.shareImage ? (so.shareImage.startsWith('/') ? origin + so.shareImage : so.shareImage) : `${origin}/og/${OG_CAT[ev.category] || 'default'}.png`;
    const link = origin + eventPath(ev);
    const set = (re, val) => { html = html.replace(re, val); };
    set(/<title>[^<]*<\/title>/, `<title>${h(seoEventTitle(ev))}</title>`);
    set(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${h(desc)}" />`);
    set(/<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${h(link)}" />`);
    set(/<meta property="og:url" content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${h(link)}" />`);
    set(/<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${h(ogTitle)}" />`);
    set(/<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${h(desc)}" />`);
    set(/<meta property="og:image" content="[^"]*"\s*\/?>/, `<meta property="og:image" content="${h(img)}" />`);
    set(/<meta property="og:image:alt" content="[^"]*"\s*\/?>/, `<meta property="og:image:alt" content="${h(ev.title)}" />`);
    if (flyer) html = html.replace(/<meta property="og:image:(width|height)" content="[^"]*"\s*\/?>\s*/g, '');
    set(/<meta name="twitter:title" content="[^"]*"\s*\/?>/, `<meta name="twitter:title" content="${h(ogTitle)}" />`);
    if (seoEventNoindex(ev) && so.searchable) html = html.replace('<meta name="color-scheme"', '<meta name="robots" content="noindex" />\n  <meta name="color-scheme"');
    set(/<meta name="twitter:description" content="[^"]*"\s*\/?>/, `<meta name="twitter:description" content="${h(desc)}" />`);
    set(/<meta name="twitter:image" content="[^"]*"\s*\/?>/, `<meta name="twitter:image" content="${h(img)}" />`);
    html = html.replace('</head>', `<script>window.TJ_PRETTY={${JSON.stringify(eventPath(ev))}:${JSON.stringify('#/event/' + ev.id)}};</script>\n${so.schemaEvents && !seoEventNoindex(ev) ? `<script type="application/ld+json">${JSON.stringify(eventJsonLd(ev, origin, img)).replace(/</g, '\\u003c')}</script>\n` : ''}</head>`);
  }
  let out = Buffer.from(html);
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Vary': 'Accept-Encoding', ...SECURITY_HEADERS };
  const enc = out.length > 1024 ? pickEncoding(req) : null;
  if (enc) { out = compress(out, enc); headers['Content-Encoding'] = enc; }
  res.writeHead(ev ? 200 : 404, headers);
  res.end(req.method === 'HEAD' ? undefined : out);
}

// ---------- server ----------
loadDb();
const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(BASE_HEADERS)) res.setHeader(k, v);
  if (subdomainGate(req, res)) return; // v3.0.15: <event-name>.ticketjunkies.com
  // Admin Panel → SSL & HTTPS: http → https, HSTS, upgrade insecure items
  if (sslGate(req, res)) return;
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); return res.end('Bad request'); }
  if (protectGate(req, res, url)) return;
  if (protectSettings().aiTrain) res.setHeader('X-Robots-Tag', 'noai, noimageai');
  const qr = /^\/qr\/(TJ-[0-9A-F]{8}|TJB-[0-9A-F]{10}|TJR-[0-9A-F]{8})\.(png|svg)$/.exec(url.pathname);
  if (qr) {
    const png = qr[2] === 'png';
    res.writeHead(200, { 'Content-Type': png ? 'image/png' : 'image/svg+xml', 'Cache-Control': 'public, max-age=31536000, immutable' });
    return res.end(png ? qrPng(qr[1], 10) : qrSvg(qr[1]));
  }
  // v3.0.24: short ticket links from text messages
  const tkm = /^\/tk\/([A-Za-z0-9-]{10,80})\/?$/.exec(url.pathname);
  if (tkm) { const to = shortLinkTarget(tkm[1]); res.writeHead(302, { Location: to || '/#/tickets', 'Cache-Control': 'no-store' }); return res.end(); }
  const share = /^\/e\/(evt_[0-9a-f]+)\/?$/.exec(url.pathname);
  if (share) return sharePage(req, res, share[1]);
  const evq = /^\/qr\/event\.(svg|png)$/.exec(url.pathname);
  if (evq) {
    // QR code of an event's link (for posters / flyers); ?dl=1 downloads it. Private events: the invite link only with the right k (or for the organizer / admin)
    const id = url.searchParams.get('id') || '';
    const ev = /^evt_[0-9a-f]+$/.test(id) ? db.events.find((e) => e.id === id) : null;
    if (!ev) { res.writeHead(404); return res.end('Not found'); }
    const viewer = currentUser(req);
    const own = !!viewer && (viewer.id === ev.organizerId || viewer.role === 'admin');
    const k = url.searchParams.get('k') || '';
    const priv = ev.status === 'private';
    const needKey = priv && ev.rsvp && ev.rsvp.on && ev.rsvp.key; // the private invite link is secret
    const link = needKey && !own && k !== ev.rsvp.key ? `${requestOrigin(req)}/#/event/${id}` : eventShareLink(ev, requestOrigin(req));
    const png = evq[1] === 'png';
    const hd = { 'Content-Type': png ? 'image/png' : 'image/svg+xml', 'Cache-Control': priv ? 'private, no-store' : 'public, max-age=3600' };
    if (url.searchParams.get('dl')) hd['Content-Disposition'] = `attachment; filename="${eventQrName(ev)}.${evq[1]}"`;
    res.writeHead(200, hd);
    return res.end(png ? qrPng(link, 12) : qrSvg(link));
  }
  const pretty = /^\/event\/([a-z0-9][a-z0-9-]*)\/?$/.exec(url.pathname);
  if (pretty && (req.method === 'GET' || req.method === 'HEAD')) return prettyEventPage(req, res, pretty[1]);
  if (url.pathname === '/robots.txt') return seoFile(req, res, 'robots');
  if (url.pathname === '/sitemap.xml') return seoFile(req, res, 'sitemap');
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname, url.search);
  try {
    const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
    if (!r) fail(404, 'Not found');
    const m = r.re.exec(url.pathname);
    let params;
    try { params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])); } catch { fail(400, 'Bad address'); }
    scannerGuard(req, url.pathname);
    const rk = `${req.method} ${url.pathname}`;
    if (RATE_LIMITS[rk]) rateLimit(req, rk, RATE_LIMITS[rk]);
    else if (req.method === 'POST' && /^\/api\/events\/[^/]+\/checkout$/.test(url.pathname)) rateLimit(req, 'checkout', [20, 10 * 60000]);
    else if (req.method === 'POST' && /^\/api\/events\/[^/]+\/contact-organizer$/.test(url.pathname)) rateLimit(req, 'contactOrg', [5, 15 * 60000]);
    // Only image uploads may be large; everything else is small JSON.
    const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req, url.pathname === '/api/upload' || url.pathname === '/api/payouts' ? MAX_BODY : 2 * 1024 * 1024) : {};
    const result = await r.handler({ req, res, body, params, query: url.searchParams });
    if (result !== RAW_SENT) send(res, 200, result);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    send(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'Something went wrong' });
  }
});
// Slow-connection protection: drop clients that send headers or requests too slowly.
server.headersTimeout = 20000;
server.requestTimeout = 120000;
server.keepAliveTimeout = 5000;
server.listen(PORT, () => {
  console.log(`TicketJunkies running at http://localhost:${PORT}`);
  // Locate any events that don't have map coordinates yet (runs quietly in the background).
  (async () => { for (const e of db.events.filter((x) => !validLatLng(x.lat, x.lng))) await ensureGeo(e); })().catch((e) => console.error('[geo]', e.message));
});
