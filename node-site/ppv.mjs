// Pay-per-view (PPV): live streams sold as access codes. Same rules as class-tj-ppv.php (WordPress plugin).
// Video: Cloudflare Stream. The organizer streams to a Cloudflare "live input" (RTMPS or SRT, e.g. from OBS or a phone app);
// viewers watch on the event's watch page with a signed (locked) player link that only a valid code unlocks.
// Codes: every ticket of a PPV event is one access code (TJ-XXXXXXXX). A code links to the first device that uses it;
// that device can rejoin / refresh any time, other devices are refused until the organizer or admin resets it.
// Replay: the recording can be watched until the event ends + replayHours (organizer sets it; default from Admin settings).
import crypto from 'node:crypto';

export const CF_API = 'https://api.cloudflare.com/client/v4';
export const PPV_DEFAULTS = {
  on: false, mode: 'test', accountId: '', apiToken: '', customerCode: '', keyId: '', keyPem: '',
  requireApproval: true, replayHours: 48, maxReplayHours: 720, maxPerOrder: 10, earlyMinutes: 30,
};
export const PPV_TIER_NAME = '📺 Watch code';

const s = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** "customer-abc123.cloudflarestream.com", a full player link or just "abc123" → "abc123". */
export function customerCodeOf(v) {
  const t = s(v, 300).toLowerCase();
  const m = /customer-([a-z0-9]+)\.cloudflarestream\.com/.exec(t);
  if (m) return m[1];
  return /^[a-z0-9]{4,64}$/.test(t) ? t : '';
}

/** Admin settings. Secrets (API token, signing key) are kept when the form leaves them empty. */
export function cleanPpvSettings(raw, old) {
  const o = { ...PPV_DEFAULTS, ...(old || {}) }, r = raw && typeof raw === 'object' ? raw : {};
  const d = { ...o };
  if (typeof r.on === 'boolean') d.on = r.on;
  if (['test', 'live'].includes(r.mode)) d.mode = r.mode;
  if (r.accountId !== undefined) d.accountId = s(r.accountId, 64).replace(/[^a-f0-9]/gi, '').toLowerCase();
  if (typeof r.apiToken === 'string' && r.apiToken.trim()) d.apiToken = s(r.apiToken, 200).replace(/\s/g, '');
  if (r.clearToken === true) d.apiToken = '';
  if (r.customerCode !== undefined) d.customerCode = customerCodeOf(r.customerCode);
  if (typeof r.keyId === 'string' && r.keyId.trim()) d.keyId = s(r.keyId, 64).replace(/[^a-z0-9]/gi, '');
  if (typeof r.keyPem === 'string' && r.keyPem.trim()) d.keyPem = s(r.keyPem, 8000).replace(/\s/g, '');
  if (r.clearKey === true) { d.keyId = ''; d.keyPem = ''; }
  for (const k of ['requireApproval']) if (typeof r[k] === 'boolean') d[k] = r[k];
  d.maxReplayHours = int(r.maxReplayHours ?? d.maxReplayHours, 0, 8760, 720);
  d.replayHours = int(r.replayHours ?? d.replayHours, 0, d.maxReplayHours, 48);
  d.maxPerOrder = int(r.maxPerOrder ?? d.maxPerOrder, 1, 100, 10);
  d.earlyMinutes = int(r.earlyMinutes ?? d.earlyMinutes, 0, 240, 30);
  return d;
}
const mask = (t) => (t ? '•••• ' + t.slice(-4) : '');
/** What the Admin settings card sees: secrets only as "saved". */
export function ppvSettingsView(c, apiBase) {
  return {
    on: !!c.on, mode: c.mode, accountId: c.accountId, customerCode: c.customerCode, requireApproval: !!c.requireApproval,
    replayHours: c.replayHours, maxReplayHours: c.maxReplayHours, maxPerOrder: c.maxPerOrder, earlyMinutes: c.earlyMinutes,
    tokenSaved: !!c.apiToken, tokenHint: mask(c.apiToken), keySaved: !!(c.keyId && c.keyPem), keyId: c.keyId,
    ready: c.mode === 'test' || !!(c.accountId && c.apiToken && c.customerCode), testApi: !!apiBase && apiBase !== CF_API,
  };
}
/** Which parts are still missing before live streaming works ([] = ready). */
export function ppvMissing(c) {
  if (c.mode === 'test') return [];
  const m = [];
  if (!c.accountId) m.push('Cloudflare Account ID');
  if (!c.apiToken) m.push('Cloudflare API token');
  if (!c.customerCode) m.push('Customer subdomain code');
  return m;
}

/** The PPV part of an event from the event form. Organizers set price / replay hours; approval and streaming data stay server-side. */
export function cleanEventPpv(v, old, cfg, fail) {
  if (!v || typeof v !== 'object' || !v.on) return old && old.on ? fail(400, "A pay-per-view event can't be changed into a normal event. Create a new event instead.") : null;
  const o = old && old.on ? old : {};
  const replayHours = v.replayHours === undefined || v.replayHours === '' || v.replayHours === null ? (o.replayHours ?? cfg.replayHours) : Number(v.replayHours);
  if (!Number.isInteger(replayHours) || replayHours < 0 || replayHours > cfg.maxReplayHours) fail(400, `Replay hours must be a whole number from 0 to ${cfg.maxReplayHours}`);
  const maxPerOrder = v.maxPerOrder === undefined || v.maxPerOrder === '' || v.maxPerOrder === null ? (o.maxPerOrder ?? cfg.maxPerOrder) : Number(v.maxPerOrder);
  if (!Number.isInteger(maxPerOrder) || maxPerOrder < 1 || maxPerOrder > cfg.maxPerOrder) fail(400, `Codes per order must be from 1 to ${cfg.maxPerOrder}`);
  return {
    on: true, replayHours, maxPerOrder,
    review: o.review || 'pending', reviewNote: o.reviewNote || '', approved: !!o.approved, wantStatus: o.wantStatus || '',
    stopped: !!o.stopped, input: o.input || null, oldInputs: o.oldInputs || [], test: o.test ?? cfg.mode === 'test',
  };
}

/** Approval gate after the event was checked. Returns a note for the organizer, or ''. */
export function ppvGate(data, user, cfg) {
  const p = data.ppv; if (!p) return '';
  if (data.schedule === 'series') return 'series';
  if (user.role === 'admin' || !cfg.requireApproval) {
    if (!p.approved && (data.status === 'published' || data.status === 'private')) { p.approved = true; p.review = 'approved'; p.wantStatus = ''; }
    return '';
  }
  if (p.approved) return '';
  if (data.status === 'published' || data.status === 'private') { p.wantStatus = data.status; data.status = 'draft'; }
  if (p.review === 'rejected' && p.wantStatus) p.review = 'pending';
  return p.review === 'pending' ? 'pending' : '';
}

/** Watch window: soon → starting → live → replay → over. */
export function ppvWindow(ev, cfg, now = Date.now()) {
  const start = new Date(ev.startsAt).getTime(), end = new Date(ev.endsAt || ev.startsAt).getTime();
  const opens = start - (cfg.earlyMinutes || 0) * 60000;
  const hours = ev.ppv ? ev.ppv.replayHours ?? cfg.replayHours : cfg.replayHours;
  const replayUntil = end + hours * 3600000;
  const state = now < opens ? 'soon' : now < start ? 'starting' : now < end ? 'live' : now < replayUntil ? 'replay' : 'over';
  const iso = (t) => new Date(t).toISOString();
  return { state, opens: iso(opens), startsAt: iso(start), endsAt: iso(end), replayUntil: iso(replayUntil), replayHours: hours };
}

export const deviceHash = (d) => crypto.createHash('sha256').update('tj-ppv|' + String(d)).digest('hex').slice(0, 32);
export const validDevice = (d) => typeof d === 'string' && /^[A-Za-z0-9_-]{16,80}$/.test(d);

const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
/** Cloudflare Stream signed playback token (RS256) made with the account's signing key — no API call per viewer. */
export function signStreamToken(uid, keyId, keyPemB64, expSec) {
  const pem = Buffer.from(keyPemB64, 'base64').toString('utf8');
  const head = b64u(JSON.stringify({ alg: 'RS256', kid: keyId }));
  const body = b64u(JSON.stringify({ sub: uid, kid: keyId, exp: expSec, nbf: Math.floor(Date.now() / 1000) - 60 }));
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${body}`).sign(pem);
  return `${head}.${body}.${b64u(sig)}`;
}

/** Small Cloudflare Stream API client. */
export function cfClient(cfg, apiBase = CF_API) {
  const call = async (method, path, body) => {
    let r, j;
    try {
      r = await fetch(apiBase.replace(/\/+$/, '') + path, { method, headers: { Authorization: 'Bearer ' + cfg.apiToken, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
      j = await r.json().catch(() => null);
    } catch (e) { const err = new Error('Could not reach Cloudflare: ' + (e.message || 'no answer')); err.status = 502; throw err; }
    if (!j || j.success === false || !r.ok) {
      const msg = (j && j.errors && j.errors[0] && j.errors[0].message) || `Cloudflare answered ${r.status}`;
      const err = new Error('Cloudflare: ' + msg); err.status = r.status === 401 || r.status === 403 ? 400 : 502; throw err;
    }
    return j.result;
  };
  const acct = `/accounts/${cfg.accountId}/stream`;
  return {
    check: () => call('GET', `${acct}/live_inputs`),
    videos1: () => call('GET', `${acct}?limit=1`),
    createInput: (name) => call('POST', `${acct}/live_inputs`, { meta: { name }, recording: { mode: 'automatic', requireSignedURLs: true, timeoutSeconds: 60 } }),
    getInput: (uid) => call('GET', `${acct}/live_inputs/${uid}`),
    deleteInput: (uid) => call('DELETE', `${acct}/live_inputs/${uid}`),
    inputVideos: (uid) => call('GET', `${acct}/live_inputs/${uid}/videos`),
    createKey: () => call('POST', `${acct}/keys`),
    token: (uid, exp) => call('POST', `${acct}/${uid}/token`, { exp }),
  };
}
/** The parts of a Cloudflare live input the organizer needs to connect OBS / a phone app. */
export function inputOut(r) {
  return {
    uid: r.uid, created: r.created || new Date().toISOString(),
    rtmpsUrl: (r.rtmps && r.rtmps.url) || 'rtmps://live.cloudflare.com:443/live/', streamKey: (r.rtmps && r.rtmps.streamKey) || '',
    srtUrl: (r.srt && r.srt.url) || '', srtStreamId: (r.srt && r.srt.streamId) || '', srtPassphrase: (r.srt && r.srt.passphrase) || '',
  };
}
/** Test mode: a pretend connection so the whole flow can be tried without a Cloudflare account. */
export function testInput() {
  const k = crypto.randomBytes(16).toString('hex');
  return { uid: 'test_' + crypto.randomBytes(8).toString('hex'), created: new Date().toISOString(), test: true,
    rtmpsUrl: 'rtmps://live.cloudflare.com:443/live/', streamKey: 'TEST-' + k, srtUrl: 'srt://live.cloudflare.com:778', srtStreamId: 'TEST-' + k.slice(0, 16), srtPassphrase: 'TEST-' + k.slice(16) };
}
export const playerUrl = (code, token) => `https://customer-${code}.cloudflarestream.com/${token}/iframe`;
export const PPV_CODE_RE = /^TJ-[0-9A-F]{8}$/;
export const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^TJ/, 'TJ-').slice(0, 11);
export const BAD_ORDER = ['refunded', 'cancelled', 'failed', 'awaiting_payment', 'pending'];
