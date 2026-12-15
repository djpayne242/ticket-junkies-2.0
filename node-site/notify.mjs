// Email (Resend) + SMS (Twilio) delivery with a built-in log.
// Without API keys, messages are recorded in "preview" mode so they can be reviewed in the Admin Panel.
import crypto from 'node:crypto';

const LOG_LIMIT = 300;

export const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function normalizePhone(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? '+' + digits : null;
  if (digits.length === 10) return '+1' + digits;                       // US / Canada / Caribbean NANP
  if (digits.length === 11 && digits.startsWith('1')) return '+' + digits;
  if (digits.length === 7) return '+1242' + digits;                     // Bahamas local number
  return null;
}

/** v3.0.8: readable plain-text version of an HTML email (links kept as "text (url)"). */
export function htmlToText(html) {
  let s = String(html || '').replace(/<(head|style|script)[^>]*>[\s\S]*?<\/\1>/gi, '');
  const strip = (x) => x.replace(/<[^>]+>/g, '');
  s = s.replace(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (m, u, t) => { t = strip(t).trim(); return !t || t === u ? u : `${t} (${u})`; });
  s = s.replace(/<(br|\/p|\/tr|\/h[1-6]|\/li|\/div|\/table)[^>]*>/gi, '\n').replace(/<li[^>]*>/gi, '- ').replace(/<\/t[dh]>/gi, '  ');
  s = strip(s).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");
  return s.replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
export function createNotifier({ getSettings, getLog, save, getContext = () => ({}) }) {
  const record = (entry) => {
    const log = getLog();
    log.unshift({ id: 'ntf_' + crypto.randomBytes(6).toString('hex'), createdAt: new Date().toISOString(), ...entry });
    if (log.length > LOG_LIMIT) log.length = LOG_LIMIT;
    save();
    return log[0];
  };

  async function deliverEmail({ to, subject, html, text, attachments, tag, test = false, ref = '', replyTo = '', unsub = '' }) {
    const s = getSettings().notifications;
    const recipients = [].concat(to).filter((x) => x && !/@deleted\.invalid$/i.test(String(x)));
    if (!recipients.length) return null;
    const entry = record({ channel: 'email', tag, test, ref, to: recipients.join(', '), subject, html, text, status: 'pending', attachments: (attachments || []).map((a) => a.filename) });
    if (!s.emailEnabled || !s.resendApiKey) {
      Object.assign(entry, { status: 'preview', detail: 'Email sending is not connected yet (Admin \u2192 Settings). Saved for preview.' });
      save();
      return entry;
    }
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${s.resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // v3.0.8: a full plain-text copy (a near-empty one is a spam sign) and one-click unsubscribe on promotional mail
          from: s.emailFrom, to: recipients, subject, html, text: text && text.length >= 160 ? text : htmlToText(html) || text,
          reply_to: replyTo || s.replyTo || undefined,
          headers: unsub ? { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined,
          attachments: (attachments || []).map((a) => ({ filename: a.filename, content: a.content.toString('base64') })),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || body.error || `Resend error ${res.status}`);
      Object.assign(entry, { status: 'sent', detail: `Resend id ${body.id || ''}` });
    } catch (e) {
      Object.assign(entry, { status: 'failed', detail: String(e.message || e) });
      console.error('[email] failed:', subject, '->', entry.to, e.message);
    }
    save();
    return entry;
  }

  async function deliverSms({ to, body, tag, test = false, ref = '', media = [] }) {
    if (test && !body.startsWith('[TEST]')) body = '[TEST] ' + body;
    const s = getSettings().notifications;
    if (!to) return null;
    media = (Array.isArray(media) ? media : []).filter((u) => /^https:\/\//.test(u)).slice(0, 10); // v3.0.23: QR pictures (Twilio needs public https links)
    const entry = record({ channel: 'sms', tag, test, ref, to, subject: body.slice(0, 60), text: body, ...(media.length ? { media } : {}), status: 'pending' });
    if (!s.smsEnabled || !s.twilioSid || !s.twilioToken || !s.twilioFrom) {
      Object.assign(entry, { status: 'preview', detail: 'Text messaging is not connected yet (Admin \u2192 Settings). Saved for preview.' });
      save();
      return entry;
    }
    const post = async (withMedia) => {
      const p = new URLSearchParams({ To: to, From: s.twilioFrom, Body: body });
      if (withMedia) for (const u of media) p.append('MediaUrl', u);
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(s.twilioSid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(`${s.twilioSid}:${s.twilioToken}`).toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: p,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Twilio error ${res.status}`);
      return data;
    };
    try {
      let data, note = '';
      try { data = await post(media.length > 0); }
      catch (e) { if (!media.length) throw e; data = await post(false); note = ` (sent without the QR picture: ${e.message})`; }
      Object.assign(entry, { status: 'sent', detail: `Twilio sid ${data.sid || ''}${media.length && !note ? ` · ${media.length} QR picture${media.length > 1 ? 's' : ''}` : ''}${note}` });
    } catch (e) {
      Object.assign(entry, { status: 'failed', detail: String(e.message || e) });
      console.error('[sms] failed ->', to, e.message);
    }
    save();
    return entry;
  }

  // Fire-and-forget so a slow provider never delays the website.
  // Any message context (from getContext) is captured at call time, before the async hop.
  const email = (msg) => { const m = { ...msg, ...getContext() }; setImmediate(() => deliverEmail(m).catch((e) => console.error(e))); };
  const sms = (msg) => { const m = { ...msg, ...getContext() }; setImmediate(() => deliverSms(m).catch((e) => console.error(e))); };
  return { email, sms, deliverEmail, deliverSms };
}

// ---------- ticket block inside customer ticket emails (Admin Panel → Ticket Designs) ----------
export const TICKET_DESIGNS = [
  { key: 'classic', name: 'Classic', desc: 'Orange dashed border, QR code next to the details' },
  { key: 'flyer', name: 'Flyer', desc: 'The event flyer as a big banner on top' },
  { key: 'night', name: 'Night', desc: 'Dark ticket with green accents' },
  { key: 'minimal', name: 'Minimal', desc: 'Clean white card with black type' },
];
// t: { code, tierName, holderName }   ev: { title, venue, city }
// flyerUrl: absolute address of the event flyer ('' = no flyer)   qrUrl: absolute address of the QR image   whenText: date and time
export function ticketEmailBlock(t, ev, { design = 'classic', flyerUrl = '', qrUrl = '', whenText = '' } = {}) {
  const e = escHtml;
  const title = e(ev.title);
  const img = (w, radius) => `<img src="${e(flyerUrl)}" alt="${title}" width="${w}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;border-radius:${radius};margin:0 auto">`;
  const qr = (w) => `<img src="${e(qrUrl)}" width="${w}" height="${w}" alt="QR code ${e(t.code)}" style="display:block;width:${w}px;height:${w}px;border:0">`;
  const mono = 'font-family:Menlo,Consolas,monospace;font-weight:800;letter-spacing:1px';
  const holder = (color) => (t.holderName ? `<div style="font-size:13px;font-weight:700;margin-top:6px;color:${color}">👤 ${e(t.holderName)}</div>` : '')
    + (t.seat && t.seatId ? `<div style="font-size:13px;font-weight:700;margin-top:4px;color:${color}">🪑 ${e(t.seat)}</div>` : '');
  const where = e([ev.venue, ev.city].filter(Boolean).join(', '));
  if (design === 'flyer') {
    return `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:1px solid #e5e7eb;border-radius:14px;border-collapse:separate;background:#ffffff" bgcolor="#ffffff">
        ${flyerUrl ? `<tr><td style="padding:0;line-height:0;font-size:0">${img(560, '13px 13px 0 0')}</td></tr>` : '<tr><td style="height:10px;line-height:10px;font-size:0;background:#eb742a;border-radius:13px 13px 0 0" bgcolor="#eb742a">&nbsp;</td></tr>'}
        <tr><td align="center" style="padding:18px 18px 4px;text-align:center">
          <div style="font-size:12px;color:#eb742a;font-weight:800;text-transform:uppercase;letter-spacing:1px">${e(t.tierName)}</div>
          <div style="font-size:22px;font-weight:800;margin:6px 0;color:#1b1f2a">${title}</div>
          <div style="font-size:14px;color:#4b5563">${e(whenText)}<br>${where}</div>
        </td></tr>
        <tr><td align="center" style="padding:12px 18px 4px">${qr(180)}</td></tr>
        <tr><td align="center" style="padding:4px 18px 18px;text-align:center">
          <div style="${mono};font-size:20px;color:#376eb8">${e(t.code)}</div>${holder('#1b1f2a')}
        </td></tr></table>`;
  }
  if (design === 'night') {
    return `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:#12161f;border-radius:16px;border-collapse:separate" bgcolor="#12161f">
        <tr><td style="padding:14px 18px 0;font-size:12px;font-weight:800;letter-spacing:1px;color:#84d65f">TICKET<span style="color:#ffffff">JUNKIES.COM</span></td></tr>
        ${flyerUrl ? `<tr><td style="padding:12px 14px 0">${img(532, '12px')}</td></tr>` : ''}
        <tr><td align="center" style="padding:16px 18px 4px;text-align:center">
          <div style="font-size:12px;color:#84d65f;font-weight:800;text-transform:uppercase;letter-spacing:1px">${e(t.tierName)}</div>
          <div style="font-size:21px;font-weight:800;margin:6px 0;color:#ffffff">${title}</div>
          <div style="font-size:14px;color:#c9d1dc">${e(whenText)}<br>${where}</div>
        </td></tr>
        <tr><td align="center" style="padding:14px 18px 6px"><table role="presentation" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;border-collapse:separate" bgcolor="#ffffff"><tr><td style="padding:10px">${qr(170)}</td></tr></table></td></tr>
        <tr><td align="center" style="padding:6px 18px 20px;text-align:center">
          <div style="${mono};font-size:20px;color:#84d65f">${e(t.code)}</div>${holder('#ffffff')}
        </td></tr></table>`;
  }
  if (design === 'minimal') {
    return `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;border:1px solid #d1d5db;border-radius:8px;border-collapse:separate;background:#ffffff" bgcolor="#ffffff">
        ${flyerUrl ? `<tr><td colspan="2" style="padding:16px 16px 0">${img(160, '6px').replace('margin:0 auto', 'margin:0')}</td></tr>` : ''}
        <tr><td style="padding:16px" valign="top">
          <div style="font-size:11px;color:#6b7280;font-weight:700;text-transform:uppercase;letter-spacing:1px">${e(t.tierName)}</div>
          <div style="font-size:18px;font-weight:700;margin:4px 0;color:#111111">${title}</div>
          <div style="font-size:13px;color:#374151">${e(whenText)}<br>${where}</div>
          <div style="${mono};font-size:17px;color:#376eb8;margin-top:10px">${e(t.code)}</div>${holder('#111111')}
        </td><td style="padding:16px 16px 16px 0;width:130px" valign="top" align="right">${qr(130)}</td></tr></table>`;
  }
  return `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;border:2px dashed #eb742a;border-radius:14px">${flyerUrl ? `<tr><td colspan="2" style="padding:14px 14px 0">${img(520, '10px')}</td></tr>` : ''}<tr>
        <td style="padding:14px;width:170px" valign="middle">${qr(160)}</td>
        <td style="padding:14px 14px 14px 0" valign="middle">
          <div style="font-size:12px;color:#eb742a;font-weight:800;text-transform:uppercase">${e(t.tierName)}</div>
          <div style="font-size:17px;font-weight:800;margin:4px 0">${title}</div>
          <div style="font-size:13px;color:#6b7280">${e(whenText)}<br>${e(ev.venue)}, ${e(ev.city)}</div>
          <div style="font-family:Menlo,Consolas,monospace;font-size:18px;font-weight:800;color:#376eb8;margin-top:8px;letter-spacing:1px">${e(t.code)}</div>
          ${holder('#1b1f2a')}
        </td></tr></table>`;
}

// ---------- branded email layout ----------
export function emailLayout({ siteUrl, preheader = '', heading, bodyHtml, cta, footerNote = '', footerHtml = '', afterHtml = '' }) {
  const btn = cta ? `<tr><td style="padding:8px 0 4px"><a href="${escHtml(cta.url)}" style="display:inline-block;background:#eb742a;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:10px;font-size:15px">${escHtml(cta.label)}</a></td></tr>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(heading)}</title></head>
<body style="margin:0;padding:0;background:#f2f4f8;font-family:Helvetica,Arial,sans-serif;color:#1b1f2a">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${escHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f4f8;padding:24px 10px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">
  <tr><td style="padding:22px 28px;border-bottom:4px solid #84d65f"><a href="${escHtml(siteUrl)}"><img src="${escHtml(siteUrl)}/logo.png" alt="TICKETJUNKIES.COM" width="260" style="display:block;width:260px;max-width:100%;height:auto;border:0;font-family:Impact,Arial;font-size:22px;color:#376eb8"></a></td></tr>
  <tr><td style="padding:28px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="font-size:24px;font-weight:800;padding-bottom:12px;color:#1b1f2a">${escHtml(heading)}</td></tr>
      <tr><td style="font-size:15px;line-height:1.6;color:#374151">${bodyHtml}</td></tr>
      ${btn}
      ${afterHtml ? `<tr><td style="font-size:15px;line-height:1.6;color:#374151;padding-top:18px">${afterHtml}</td></tr>` : ''}
    </table>
  </td></tr>
  <tr><td style="padding:18px 28px;background:#12161f;color:#9aa3b2;font-size:12px;line-height:1.5">
    ${footerNote ? escHtml(footerNote) + '<br>' : ''}${footerHtml ? footerHtml + '<br>' : ''}TicketJunkies.com \u00b7 <a href="${escHtml(siteUrl)}" style="color:#84d65f">Browse events</a>
  </td></tr>
</table></td></tr></table></body></html>`;
}

export const detailTable = (rows) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0;border:1px solid #e5e7eb;border-radius:10px;border-collapse:separate">${rows
    .filter(Boolean)
    .map(([k, v], i) => `<tr><td style="padding:10px 14px;color:#6b7280;font-size:13px;${i ? 'border-top:1px solid #e5e7eb;' : ''}width:38%">${escHtml(k)}</td><td style="padding:10px 14px;font-weight:600;font-size:14px;${i ? 'border-top:1px solid #e5e7eb;' : ''}">${v}</td></tr>`)
    .join('')}</table>`;
