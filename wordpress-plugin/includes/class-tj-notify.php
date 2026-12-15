<?php if (!defined('ABSPATH')) exit;
/**
 * Email (wp_mail, HTML + QR attachments) and SMS (Twilio REST) with a built-in message log.
 * When a channel is not connected, messages are recorded in "preview" mode so they can be reviewed in the Admin Panel.
 * Port of notify.mjs + the Notify object in server.mjs.
 */
class TJ_Notify {
  private static $queue = array();
  private static $hooked = false;

  // ---------- small helpers ----------
  public static function h($s) {
    return strtr((string) $s, array('&' => '&amp;', '<' => '&lt;', '>' => '&gt;', '"' => '&quot;', "'" => '&#39;'));
  }
  public static function normalize_phone($input) {
    $raw = is_string($input) || is_numeric($input) ? trim((string) $input) : '';
    if ($raw === '') return '';
    $digits = preg_replace('/\D/', '', $raw);
    $n = strlen($digits);
    if ($raw[0] === '+') return $n >= 8 && $n <= 15 ? '+' . $digits : null;
    if ($n === 10) return '+1' . $digits;                       // US / Canada / Caribbean NANP
    if ($n === 11 && $digits[0] === '1') return '+' . $digits;
    if ($n === 7) return '+1242' . $digits;                     // Bahamas local number
    return null;
  }
  public static function money($n) { return '$' . number_format((float) $n, 2, '.', ''); }
  public static function when($iso) {
    $ms = TJ_Store::ts_ms($iso);
    if (is_nan($ms)) return 'Invalid Date';
    return wp_date('D, M j, Y, g:i A', (int) floor($ms / 1000));
  }
  public static function N() { $s = TJ_Store::settings(); return $s['notifications']; }
  public static function site() {
    $n = self::N();
    $u = !empty($n['siteUrl']) ? $n['siteUrl'] : home_url();
    return rtrim($u, '/');
  }
  /** App hash route -> page URL (helper from class-tj-frontend.php, with a fallback). */
  public static function route($hash) {
    if (function_exists('tj_route_url')) return tj_route_url($hash);
    if (strpos($hash, '#/t/') === 0) return home_url('/ticket/' . $hash);
    return home_url('/' . ltrim($hash, '/'));
  }
  public static function logo_url() {
    foreach (array('assets/logo.png', 'assets/img/logo.png', 'assets/images/logo.png', 'assets/app/logo.png') as $p) {
      if (defined('TJ_DIR') && file_exists(TJ_DIR . $p)) return apply_filters('tj_logo_url', TJ_URL . $p);
    }
    return apply_filters('tj_logo_url', self::site() . '/logo.png');
  }
  public static function qr_url($code) { return rest_url('tj/v1/qr/' . $code . '.png'); }

  // ---------- Ticket Designs (Admin Panel → Ticket Designs): how emailed and printed tickets look ----------
  // Option tj_ticket_design: { design: classic|flyer|night|minimal, showFlyer: true }
  public static function ticket_designs() {
    return array(
      array('key' => 'classic', 'name' => 'Classic', 'desc' => 'Orange dashed border, QR code next to the details'),
      array('key' => 'flyer', 'name' => 'Flyer', 'desc' => 'The event flyer as a big banner on top'),
      array('key' => 'night', 'name' => 'Night', 'desc' => 'Dark ticket with green accents'),
      array('key' => 'minimal', 'name' => 'Minimal', 'desc' => 'Clean white card with black type'),
    );
  }
  public static function ticket_design() {
    $s = get_option('tj_ticket_design', array());
    if (!is_array($s)) $s = array();
    $d = isset($s['design']) && in_array($s['design'], array('classic', 'flyer', 'night', 'minimal'), true) ? $s['design'] : 'classic';
    return array('design' => $d, 'showFlyer' => !isset($s['showFlyer']) || $s['showFlyer'] !== false);
  }
  /** Absolute address of the event flyer ('' = none). */
  public static function flyer_url($ev) {
    $u = is_array($ev) && isset($ev['imageUrl']) && is_string($ev['imageUrl']) ? trim($ev['imageUrl']) : '';
    if ($u === '' || !preg_match('~^(https?://|/)[^\s"\'<>]+$~i', $u)) return '';
    return preg_match('~^https?://~i', $u) ? $u : home_url($u);
  }
  /** The event flyer as a JPEG on this server for the PDF tickets: { data, width, height, comps } or null. Never fetched from the web. */
  public static function flyer_jpeg($ev) {
    $u = is_array($ev) && isset($ev['imageUrl']) && is_string($ev['imageUrl']) ? trim($ev['imageUrl']) : '';
    if ($u === '' || !class_exists('TJ_Export')) return null;
    $path = (string) wp_parse_url($u, PHP_URL_PATH);
    $up = wp_upload_dir(null, false);
    $bases = array(array((string) wp_parse_url($up['baseurl'], PHP_URL_PATH), $up['basedir']));
    if (defined('TJ_URL')) $bases[] = array((string) wp_parse_url(TJ_URL, PHP_URL_PATH), TJ_DIR);
    $file = '';
    foreach ($bases as $b) {
      $bp = rtrim($b[0], '/') . '/';
      if ($b[0] !== '' && strpos($path, $bp) === 0) { $file = rtrim($b[1], '/\\') . '/' . rawurldecode(substr($path, strlen($bp))); break; }
    }
    if ($file === '' || strpos($file, '..') !== false || !preg_match('/\.(jpe?g|png|webp|gif)$/i', $file)) return null;
    $real = realpath($file);
    if (!$real || !is_file($real)) return null;
    if (preg_match('/\.jpe?g$/i', $real)) {
      $info = TJ_Export::jpeg_info((string) file_get_contents($real));
      if ($info) return $info;
    }
    // Not a JPEG (or one PDF readers can't use): make a JPEG copy once and keep it
    $dir = trailingslashit($up['basedir']) . 'tj-ticket-flyers';
    $out = $dir . '/' . md5($real . '|' . filemtime($real)) . '.jpg';
    if (!is_file($out)) {
      if (!wp_mkdir_p($dir)) return null;
      $ed = wp_get_image_editor($real);
      if (is_wp_error($ed)) return null;
      $sz = $ed->get_size();
      if (!empty($sz['width']) && $sz['width'] > 1400) $ed->resize(1400, null, false);
      $ed->set_quality(82);
      $r = $ed->save($out, 'image/jpeg');
      if (is_wp_error($r) || !is_file($out)) return null;
    }
    return TJ_Export::jpeg_info((string) file_get_contents($out));
  }
  /** Design + flyer for TJ_Export::tickets_pdf() */
  public static function pdf_opts($ev, $td = null) {
    if (!$td) $td = self::ticket_design();
    return array('design' => $td['design'], 'flyer' => $td['showFlyer'] ? self::flyer_jpeg($ev) : null);
  }
  /** The ticket block inside customer ticket emails (also the Admin Panel preview). */
  public static function ticket_block_for($t, $ev, $design = null, $showFlyer = null) {
    $td = self::ticket_design();
    $design = $design ? $design : $td['design'];
    $showFlyer = $showFlyer === null ? $td['showFlyer'] : $showFlyer;
    return self::ticket_email_block($t, $ev, $design, $showFlyer ? self::flyer_url($ev) : '', self::qr_url($t['code']), self::when($ev['startsAt']));
  }
  public static function ticket_email_block($t, $ev, $design, $flyerUrl, $qrUrl, $whenText) {
    $e = function ($s) { return self::h($s); };
    $title = $e(isset($ev['title']) ? $ev['title'] : '');
    $img = function ($w, $radius) use ($e, $flyerUrl, $title) { return '<img src="' . $e($flyerUrl) . '" alt="' . $title . '" width="' . $w . '" style="display:block;width:100%;max-width:' . $w . 'px;height:auto;border:0;border-radius:' . $radius . ';margin:0 auto">'; };
    $qr = function ($w) use ($e, $qrUrl, $t) { return '<img src="' . $e($qrUrl) . '" width="' . $w . '" height="' . $w . '" alt="QR code ' . $e($t['code']) . '" style="display:block;width:' . $w . 'px;height:' . $w . 'px;border:0">'; };
    $mono = 'font-family:Menlo,Consolas,monospace;font-weight:800;letter-spacing:1px';
    $hn = !empty($t['holderName']) ? $t['holderName'] : '';
    $seatTxt = !empty($t['seat']) && !empty($t['seatId']) ? (string) $t['seat'] : '';
    $holder = function ($color) use ($e, $hn, $seatTxt) { return ($hn !== '' ? '<div style="font-size:13px;font-weight:700;margin-top:6px;color:' . $color . '">👤 ' . $e($hn) . '</div>' : '')
      . ($seatTxt !== '' ? '<div style="font-size:13px;font-weight:700;margin-top:4px;color:' . $color . '">🪑 ' . $e($seatTxt) . '</div>' : ''); };
    $where = $e(implode(', ', array_filter(array(isset($ev['venue']) ? $ev['venue'] : '', isset($ev['city']) ? $ev['city'] : ''))));
    $tier = $e(isset($t['tierName']) ? $t['tierName'] : '');
    $code = $e($t['code']);
    if ($design === 'flyer') {
      return '
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:1px solid #e5e7eb;border-radius:14px;border-collapse:separate;background:#ffffff" bgcolor="#ffffff">
        ' . ($flyerUrl ? '<tr><td style="padding:0;line-height:0;font-size:0">' . $img(560, '13px 13px 0 0') . '</td></tr>' : '<tr><td style="height:10px;line-height:10px;font-size:0;background:#eb742a;border-radius:13px 13px 0 0" bgcolor="#eb742a">&nbsp;</td></tr>') . '
        <tr><td align="center" style="padding:18px 18px 4px;text-align:center">
          <div style="font-size:12px;color:#eb742a;font-weight:800;text-transform:uppercase;letter-spacing:1px">' . $tier . '</div>
          <div style="font-size:22px;font-weight:800;margin:6px 0;color:#1b1f2a">' . $title . '</div>
          <div style="font-size:14px;color:#4b5563">' . $e($whenText) . '<br>' . $where . '</div>
        </td></tr>
        <tr><td align="center" style="padding:12px 18px 4px">' . $qr(180) . '</td></tr>
        <tr><td align="center" style="padding:4px 18px 18px;text-align:center">
          <div style="' . $mono . ';font-size:20px;color:#376eb8">' . $code . '</div>' . $holder('#1b1f2a') . '
        </td></tr></table>';
    }
    if ($design === 'night') {
      return '
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:#12161f;border-radius:16px;border-collapse:separate" bgcolor="#12161f">
        <tr><td style="padding:14px 18px 0;font-size:12px;font-weight:800;letter-spacing:1px;color:#84d65f">TICKET<span style="color:#ffffff">JUNKIES.COM</span></td></tr>
        ' . ($flyerUrl ? '<tr><td style="padding:12px 14px 0">' . $img(532, '12px') . '</td></tr>' : '') . '
        <tr><td align="center" style="padding:16px 18px 4px;text-align:center">
          <div style="font-size:12px;color:#84d65f;font-weight:800;text-transform:uppercase;letter-spacing:1px">' . $tier . '</div>
          <div style="font-size:21px;font-weight:800;margin:6px 0;color:#ffffff">' . $title . '</div>
          <div style="font-size:14px;color:#c9d1dc">' . $e($whenText) . '<br>' . $where . '</div>
        </td></tr>
        <tr><td align="center" style="padding:14px 18px 6px"><table role="presentation" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;border-collapse:separate" bgcolor="#ffffff"><tr><td style="padding:10px">' . $qr(170) . '</td></tr></table></td></tr>
        <tr><td align="center" style="padding:6px 18px 20px;text-align:center">
          <div style="' . $mono . ';font-size:20px;color:#84d65f">' . $code . '</div>' . $holder('#ffffff') . '
        </td></tr></table>';
    }
    if ($design === 'minimal') {
      return '
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;border:1px solid #d1d5db;border-radius:8px;border-collapse:separate;background:#ffffff" bgcolor="#ffffff">
        ' . ($flyerUrl ? '<tr><td colspan="2" style="padding:16px 16px 0">' . str_replace('margin:0 auto', 'margin:0', $img(160, '6px')) . '</td></tr>' : '') . '
        <tr><td style="padding:16px" valign="top">
          <div style="font-size:11px;color:#6b7280;font-weight:700;text-transform:uppercase;letter-spacing:1px">' . $tier . '</div>
          <div style="font-size:18px;font-weight:700;margin:4px 0;color:#111111">' . $title . '</div>
          <div style="font-size:13px;color:#374151">' . $e($whenText) . '<br>' . $where . '</div>
          <div style="' . $mono . ';font-size:17px;color:#376eb8;margin-top:10px">' . $code . '</div>' . $holder('#111111') . '
        </td><td style="padding:16px 16px 16px 0;width:130px" valign="top" align="right">' . $qr(130) . '</td></tr></table>';
    }
    return '
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;border:2px dashed #eb742a;border-radius:14px">' . ($flyerUrl ? '<tr><td colspan="2" style="padding:14px 14px 0">' . $img(520, '10px') . '</td></tr>' : '') . '<tr>
        <td style="padding:14px;width:170px" valign="middle">' . $qr(160) . '</td>
        <td style="padding:14px 14px 14px 0" valign="middle">
          <div style="font-size:12px;color:#eb742a;font-weight:800;text-transform:uppercase">' . $tier . '</div>
          <div style="font-size:17px;font-weight:800;margin:4px 0">' . $title . '</div>
          <div style="font-size:13px;color:#6b7280">' . $e($whenText) . '<br>' . $e(isset($ev['venue']) ? $ev['venue'] : '') . ', ' . $e(isset($ev['city']) ? $ev['city'] : '') . '</div>
          <div style="font-family:Menlo,Consolas,monospace;font-size:18px;font-weight:800;color:#376eb8;margin-top:8px;letter-spacing:1px">' . $code . '</div>
          ' . $holder('#1b1f2a') . '
        </td></tr></table>';
  }
  // v3.0.22: ticket links in texts and emails use ?order=…&k=… (no "#"): some phones and SMS apps cut the link at "#" or
  // turn it into %23, which opened "Page not found". The ticket page turns the address back into the ticket viewer.
  public static function ticket_link($o) {
    $base = function_exists('tj_page_url') ? tj_page_url('ticket') : home_url('/ticket/');
    return add_query_arg(array('order' => rawurlencode($o['id']), 'k' => rawurlencode($o['key'])), $base);
  }
  // v3.0.23: one person's ticket. Opens without logging in: QR code, details and a PDF download (links in texts and emails)
  public static function pass_link($o, $t) {
    $base = function_exists('tj_page_url') ? tj_page_url('ticket') : home_url('/ticket/');
    return add_query_arg(array('order' => rawurlencode($o['id']), 'code' => rawurlencode($t['code']), 'tk' => self::ticket_key($o, $t['code'])), $base);
  }
  public static function qr_png_url($t) { return self::qr_url($t['code']); }
  // v3.0.24: short links for texts. Phones cut long links at "_" (order numbers have one), so texts use /tk/<token>,
  // which forwards to the ticket page. Ticket: /tk/<code without TJ->-<ticket key>; order: /tk/o<order number>-<order key>.
  public static function short_ticket_link($o, $t) { return home_url('/tk/' . preg_replace('/^TJ-/', '', $t['code']) . '-' . self::ticket_key($o, $t['code'])); }
  public static function short_order_link($o) { return home_url('/tk/o' . preg_replace('/^ord_/', '', $o['id']) . '-' . $o['key']); }
  public static function login_link() { return function_exists('tj_page_url') ? tj_page_url('tickets') : home_url('/'); }
  /** Where a short link goes (null = not found). */
  public static function short_link_target($token) {
    if (preg_match('/^o([0-9a-f]+)-([0-9a-f]+)$/i', $token, $m)) {
      $o = TJ_Store::get_order('ord_' . $m[1]);
      return $o && hash_equals((string) $o['key'], $m[2]) ? self::ticket_link($o) : null;
    }
    if (!preg_match('/^([0-9A-F]{8})-([0-9a-f]{20})$/i', $token, $m)) return null;
    $code = 'TJ-' . strtoupper($m[1]);
    global $wpdb;
    $raw = $wpdb->get_col($wpdb->prepare('SELECT data FROM ' . TJ_Store::table('orders') . ' WHERE data LIKE %s LIMIT 5', '%' . $wpdb->esc_like('"' . $code . '"') . '%'));
    foreach ((array) $raw as $r) {
      $o = json_decode($r, true); if (!is_array($o) || empty($o['tickets'])) continue;
      foreach ($o['tickets'] as $t) if ($t['code'] === $code && hash_equals(self::ticket_key($o, $code), strtolower($m[2]))) return self::pass_link($o, $t);
    }
    return null;
  }
  public static function same_phone($a, $b) { $x = preg_replace('/\D/', '', (string) $a); $y = preg_replace('/\D/', '', (string) $b); return $x !== '' && $y !== '' && substr($x, -10) === substr($y, -10); }
  /** The text an attendee gets: their own ticket link(s), the PDF and the QR code as a picture. */
  public static function ticket_text_for($o, $ev, $tickets, $name = '', $from = '') {
    $n = count($tickets); $first = self::first_name($name);
    $head = 'TicketJunkies: ' . ($first !== '' ? 'Hi ' . $first . '! ' : '') . ($from !== '' ? $from . ' sent you' : 'Here is') . ' ' . ($n > 1 ? $n . ' tickets' : 'your ticket') . ' for ' . $ev['title'] . ', ' . self::when($ev['startsAt']) . ' @ ' . $ev['venue'] . '.';
    // v3.0.24: one short link per ticket (view, download or save the ticket and QR code). No PDF link, no picture (MMS turned it into another link).
    if ($n === 1) $links = ' Your ticket & QR code (view, download or save, no account needed): ' . self::short_ticket_link($o, $tickets[0]);
    else { $parts = array(); foreach (array_values($tickets) as $i => $t) $parts[] = 'Ticket ' . ($i + 1) . ': ' . self::short_ticket_link($o, $t); $links = ' Your tickets & QR codes (view, download or save, no account needed): ' . implode(' ', $parts); }
    return array('body' => $head . $links);
  }
  /** v3.0.23: one ticket sent to its holder (My Dashboard → 📤 Send a ticket): email with the ticket + PDF, and/or a text. */
  public static function ticket_sent($o, $ev, $t, $name, $email, $phone) {
    $first = self::first_name($name); if ($first === '') $first = 'there';
    if ($email !== '') self::mail($email, 'Your ticket: ' . $ev['title'], array(
      'tag' => 'buyer.attendee',
      'heading' => "You're going, " . $first . '! 🎟️',
      'preheader' => $o['buyerName'] . ' sent you a ticket for ' . $ev['title'] . '.',
      'body' => '<p>Hi ' . self::h($first) . ', <strong>' . self::h($o['buyerName']) . '</strong> sent you a ticket for <strong>' . self::h($ev['title']) . '</strong>. Show the QR code below at the door, on your phone or printed. It admits one person and can be scanned once.</p>
        ' . self::ticket_block_for($t, $ev) . '
        <p style="margin:0 0 16px"><a href="' . self::h(self::ticket_pdf_link($o, $t)) . '" style="display:inline-block;background:#376eb8;color:#ffffff;font-weight:700;text-decoration:none;padding:10px 16px;border-radius:10px">⬇ Download my ticket (PDF)</a></p>
        ' . self::detail_table(array_merge(self::ev_rows($ev), array(array('Ticket', self::h($t['tierName'])), array('From', self::h($o['buyerName']))))) . '
        <p style="font-size:13px;color:#6b7280">Your ticket is attached as a PDF you can save, print or share, plus a QR image. No account or login needed.</p>',
      'cta' => array('label' => 'Open my ticket', 'url' => self::pass_link($o, $t)),
      'attachments' => array_values(array_filter(array(self::pdf_attachment($o, $ev, array($t), $t['code']), class_exists('TJ_QR') ? array('filename' => $t['code'] . '.png', 'content' => TJ_QR::png($t['code'], 10)) : null))),
    ));
    if ($phone !== '') self::sms(array_merge(array('to' => $phone, 'tag' => 'buyer.attendee'), self::ticket_text_for($o, $ev, array($t), $name, $o['buyerName'])));
  }
  public static function ticket_key($o, $code) { return substr(hash_hmac('sha256', (string) $code, (string) $o['key']), 0, 20); }
  public static function ticket_pdf_link($o, $t) { return add_query_arg(array('code' => rawurlencode($t['code']), 'tk' => self::ticket_key($o, $t['code'])), rest_url('tj/v1/tickets/' . $o['id'] . '/pdf')); }
  public static function order_pdf_link($o) { return add_query_arg(array('k' => $o['key']), rest_url('tj/v1/tickets/' . $o['id'] . '/pdf')); }
  public static function ticket_pdf_name($ev, $o, $suffix = '') {
    $slug = substr(trim(preg_replace('/[^\w]+/', '-', (string) (isset($ev['title']) ? $ev['title'] : 'Event')), '-'), 0, 40);
    return 'TicketJunkies-' . $slug . '-' . ($suffix !== '' ? $suffix : strtoupper(substr($o['id'], -8))) . '.pdf';
  }
  private static function pdf_attachment($o, $ev, $tickets, $suffix = '') {
    if (!class_exists('TJ_Export')) return null;
    $o['tickets'] = array_values($tickets);
    return array('filename' => self::ticket_pdf_name($ev, $o, $suffix), 'content' => TJ_Export::tickets_pdf($o, $ev, self::site(), self::pdf_opts($ev)));
  }
  /** Table of every ticket on an order and who it belongs to (organizer + admin sale emails) */
  private static function attendee_table($o) {
    $th = 'style="text-align:left;padding:8px 10px;border-bottom:2px solid #e5e7eb;font-size:11px;color:#6b7280;text-transform:uppercase"';
    $td = 'style="padding:8px 10px;border-bottom:1px solid #eef0f3;vertical-align:top"';
    $rows = '';
    foreach (array_values($o['tickets']) as $i => $t) {
      $nm = !empty($t['holderName']) ? $t['holderName'] : $o['buyerName'];
      $em = !empty($t['holderEmail']) ? $t['holderEmail'] : $o['buyerEmail'];
      $pr = !empty($t['price']) ? self::money($t['price']) : (!empty($o['comp']) ? 'Comp' : 'Free');
      $rows .= '<tr><td ' . $td . '>' . ($i + 1) . '</td><td ' . $td . '><strong>' . self::h($nm) . '</strong><br><span style="color:#6b7280">' . self::h($em) . '</span></td><td ' . $td . '>' . self::h($t['tierName']) . '<br><span style="color:#6b7280">' . $pr . '</span></td><td style="padding:8px 10px;border-bottom:1px solid #eef0f3;vertical-align:top;font-family:Menlo,Consolas,monospace;font-weight:700;color:#376eb8">' . self::h($t['code']) . '</td></tr>';
    }
    return '<h3 style="font-size:15px;margin:20px 0 8px">👥 Attendees (' . count($o['tickets']) . ')</h3><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px"><tr><th ' . $th . '>#</th><th ' . $th . '>Attendee</th><th ' . $th . '>Ticket</th><th ' . $th . '>Code</th></tr>' . $rows . '</table>';
  }
  public static function event_link($ev) { return self::route('#/event/' . $ev['id']); }
  // v3.0.14: the one link of an event to share / put in its QR code (private RSVP → invite link, other private events → event page)
  public static function event_share_link($ev) {
    $rs = isset($ev['rsvp']) && is_array($ev['rsvp']) ? $ev['rsvp'] : array();
    if ($ev['status'] === 'private') return !empty($rs['on']) && !empty($rs['key']) ? self::route('#/rsvp/' . $ev['id'] . '/' . $rs['key']) : self::route('#/event/' . $ev['id']);
    return TJ_Rest::share_url($ev['id']);
  }
  public static function event_qr_name($ev) { $n = trim(preg_replace('/[^A-Za-z0-9_]+/', '-', (string) $ev['title']), '-'); return substr($n !== '' ? $n : 'event', 0, 60) . '-QR'; }
  public static function event_qr_mail($ev) {
    $link = self::event_share_link($ev);
    $rs = isset($ev['rsvp']) && is_array($ev['rsvp']) ? $ev['rsvp'] : array();
    $q = 'id=' . $ev['id'] . ($ev['status'] === 'private' && !empty($rs['key']) ? '&k=' . $rs['key'] : '');
    $note = $ev['status'] === 'draft' ? ' It starts working when you publish the event.' : ($ev['status'] === 'private' ? (!empty($rs['on']) ? ' This is your private invite link: only people with it can RSVP.' : ' Your event is private, so this link opens it only for you.') : '');
    $html = '<div style="margin:18px 0;padding:18px;border:2px dashed #376eb8;border-radius:14px;text-align:center;background:#f4f8fd">'
      . '<div style="font:700 13px Arial,sans-serif;letter-spacing:.08em;color:#376eb8;text-transform:uppercase">Your event link &amp; QR code</div>'
      . '<img src="' . self::h(rest_url('tj/v1/qr/event.png') . '?' . $q) . '" width="220" height="220" alt="QR code for ' . self::h($ev['title']) . '" style="display:block;margin:12px auto;width:220px;height:220px;border:0" />'
      . '<div style="font:700 15px Arial,sans-serif;word-break:break-all"><a href="' . self::h($link) . '" style="color:#376eb8">' . self::h($link) . '</a></div>'
      . '<div style="font:13px Arial,sans-serif;color:#4b5563;margin-top:8px">Share the link, or put the QR code on flyers, posters and screens. Anyone who scans it with a phone camera lands on your event.' . self::h($note) . ' The QR code is attached as an image, and you can download it any time from <strong>🔗 Link &amp; QR</strong> in My Events.</div></div>';
    $att = class_exists('TJ_QR') ? array(array('filename' => self::event_qr_name($ev) . '.png', 'content' => TJ_QR::png($link, 12))) : array();
    return array('html' => $html, 'attachments' => $att);
  }
  private static function first_name($name) { $p = preg_split('/\s+/', trim((string) $name)); return $p[0]; }
  private static function ref($o) { return strtoupper(substr($o['id'], -8)); }
  private static function s($n) { return $n > 1 ? 's' : ''; }

  // ---------- branded email layout ----------
  public static function email_layout($a) {
    $siteUrl = $a['siteUrl'];
    $pre = isset($a['preheader']) ? $a['preheader'] : '';
    $cta = isset($a['cta']) ? $a['cta'] : null;
    $foot = isset($a['footerNote']) ? $a['footerNote'] : '';
    $footHtml = isset($a['footerHtml']) ? $a['footerHtml'] : ''; // trusted HTML built by the plugin (unsubscribe link)
    $btn = $cta ? '<tr><td style="padding:8px 0 4px"><a href="' . self::h($cta['url']) . '" style="display:inline-block;background:#eb742a;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:10px;font-size:15px">' . self::h($cta['label']) . '</a></td></tr>' : '';
    return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' . self::h($a['heading']) . '</title></head>
<body style="margin:0;padding:0;background:#f2f4f8;font-family:Helvetica,Arial,sans-serif;color:#1b1f2a">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">' . self::h($pre) . '</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f4f8;padding:24px 10px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">
  <tr><td style="padding:22px 28px;border-bottom:4px solid #84d65f"><a href="' . self::h($siteUrl) . '"><img src="' . self::h(self::logo_url()) . '" alt="TICKETJUNKIES.COM" width="260" style="display:block;width:260px;max-width:100%;height:auto;border:0;font-family:Impact,Arial;font-size:22px;color:#376eb8"></a></td></tr>
  <tr><td style="padding:28px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="font-size:24px;font-weight:800;padding-bottom:12px;color:#1b1f2a">' . self::h($a['heading']) . '</td></tr>
      <tr><td style="font-size:15px;line-height:1.6;color:#374151">' . $a['bodyHtml'] . '</td></tr>
      ' . $btn . '
      ' . (!empty($a['afterHtml']) ? '<tr><td style="font-size:15px;line-height:1.6;color:#374151;padding-top:18px">' . $a['afterHtml'] . '</td></tr>' : '') . '
    </table>
  </td></tr>
  <tr><td style="padding:18px 28px;background:#12161f;color:#9aa3b2;font-size:12px;line-height:1.5">
    ' . ($foot ? self::h($foot) . '<br>' : '') . ($footHtml ? $footHtml . '<br>' : '') . 'TicketJunkies.com · <a href="' . self::h($siteUrl) . '" style="color:#84d65f">Browse events</a>
  </td></tr>
</table></td></tr></table></body></html>';
  }

  public static function detail_table($rows) {
    $out = '';
    $i = 0;
    foreach ($rows as $r) {
      if (!$r) continue;
      $b = $i ? 'border-top:1px solid #e5e7eb;' : '';
      $out .= '<tr><td style="padding:10px 14px;color:#6b7280;font-size:13px;' . $b . 'width:38%">' . self::h($r[0]) . '</td><td style="padding:10px 14px;font-weight:600;font-size:14px;' . $b . '">' . $r[1] . '</td></tr>';
      $i++;
    }
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0;border:1px solid #e5e7eb;border-radius:10px;border-collapse:separate">' . $out . '</table>';
  }

  // ---------- delivery + log ----------
  private static function record($entry) {
    $entry = array_merge(array('id' => 'ntf_' . bin2hex(random_bytes(6)), 'createdAt' => TJ_Store::now_iso()), $entry);
    TJ_Store::add_message($entry);
    return $entry;
  }

  /** Synchronous delivery (used by the "send test" button). Returns the log entry. */
  public static function deliver_email($m) {
    $entry = self::queue_email($m, false);
    if ($entry && $entry['status'] === 'pending') $entry = self::send_email_now($entry, $m);
    return $entry;
  }
  public static function deliver_sms($m) {
    $entry = self::queue_sms($m, false);
    if ($entry && $entry['status'] === 'pending') $entry = self::send_sms_now($entry);
    return $entry;
  }

  /** Fire-and-forget: the log entry is written now, the actual send happens after the response is sent. */
  public static function email($m) { self::queue_email($m, true); }
  public static function sms($m) { self::queue_sms($m, true); }

  private static function queue_email($m, $defer) {
    $n = self::N();
    // v3.0.15: never email the placeholder address of a deleted account
    $recipients = array_values(array_filter(is_array($m['to']) ? $m['to'] : array($m['to']), function ($x) { return $x && !preg_match('/@deleted\.invalid$/i', (string) $x); }));
    if (!$recipients) return null;
    $atts = isset($m['attachments']) ? $m['attachments'] : array();
    $entry = self::record(array(
      'channel' => 'email', 'tag' => $m['tag'], 'test' => !empty($m['test']), 'ref' => isset($m['ref']) ? $m['ref'] : '',
      'to' => implode(', ', $recipients), 'subject' => $m['subject'], 'html' => $m['html'], 'text' => isset($m['text']) ? $m['text'] : '', 'status' => 'pending',
      'attachments' => array_map(function ($a) { return $a['filename']; }, $atts),
    ));
    if (empty($n['emailEnabled'])) {
      $entry['status'] = 'preview';
      $entry['detail'] = 'Email sending is not connected yet (Admin → Settings). Saved for preview.';
      return TJ_Store::update_message($entry);
    }
    if ($defer) { self::defer(array('email', $entry, array('to' => $recipients, 'attachments' => $atts, 'replyTo' => isset($m['replyTo']) ? $m['replyTo'] : '', 'unsub' => isset($m['unsub']) ? $m['unsub'] : ''))); }
    return $entry;
  }

  private static function queue_sms($m, $defer) {
    $body = (string) $m['body'];
    if (!empty($m['test']) && strpos($body, '[TEST]') !== 0) $body = '[TEST] ' . $body;
    $n = self::N();
    if (empty($m['to'])) return null;
    $entry = self::record(array(
      'channel' => 'sms', 'tag' => $m['tag'], 'test' => !empty($m['test']), 'ref' => isset($m['ref']) ? $m['ref'] : '',
      'to' => $m['to'], 'subject' => function_exists('mb_substr') ? mb_substr($body, 0, 60) : substr($body, 0, 60), 'text' => $body, 'status' => 'pending',
    ) + (!empty($m['media']) && is_array($m['media']) ? array('media' => array_slice(array_values(array_filter($m['media'], function ($u) { return is_string($u) && strpos($u, 'https://') === 0; })), 0, 10)) : array()));
    if (isset($entry['media']) && !$entry['media']) unset($entry['media']);
    if (empty($n['smsEnabled']) || empty($n['twilioSid']) || empty($n['twilioToken']) || empty($n['twilioFrom'])) {
      $entry['status'] = 'preview';
      $entry['detail'] = 'Text messaging is not connected yet (Admin → Settings). Saved for preview.';
      return TJ_Store::update_message($entry);
    }
    if ($defer) self::defer(array('sms', $entry));
    return $entry;
  }

  private static function defer($job) {
    self::$queue[] = $job;
    if (!self::$hooked) {
      self::$hooked = true;
      add_action('shutdown', array(__CLASS__, 'flush_queue'), 1);
    }
  }
  /** Sends queued messages after the HTTP response has been delivered (when the server supports it). */
  public static function flush_queue() {
    if (!self::$queue) return;
    if (function_exists('fastcgi_finish_request')) @fastcgi_finish_request();
    elseif (function_exists('litespeed_finish_request')) @litespeed_finish_request();
    $jobs = self::$queue;
    self::$queue = array();
    foreach ($jobs as $j) {
      try {
        if ($j[0] === 'email') self::send_email_now($j[1], $j[2]);
        else self::send_sms_now($j[1]);
      } catch (Exception $e) { error_log('[tj notify] ' . $e->getMessage()); }
    }
  }

  private static function send_email_now($entry, $m) {
    $n = self::N();
    $recipients = is_array($m['to']) ? array_values(array_filter($m['to'])) : array_filter(array($m['to']));
    $headers = array('Content-Type: text/html; charset=UTF-8');
    if (!empty($n['emailFrom'])) $headers[] = 'From: ' . $n['emailFrom'];
    if (!empty($m['replyTo'])) $headers[] = 'Reply-To: ' . str_replace(array("\r", "\n"), '', $m['replyTo']);
    elseif (!empty($n['replyTo'])) $headers[] = 'Reply-To: ' . $n['replyTo'];
    // v3.0.8: promotional emails get the one-click unsubscribe headers Gmail and Yahoo ask bulk senders for
    if (!empty($m['unsub'])) { $headers[] = 'List-Unsubscribe: <' . str_replace(array("\r", "\n", '>'), '', $m['unsub']) . '>'; $headers[] = 'List-Unsubscribe-Post: List-Unsubscribe=One-Click'; }
    // write attachments to a private temp folder (file name = attachment name), delete afterwards
    $files = array();
    $dir = '';
    if (!empty($m['attachments'])) {
      $dir = trailingslashit(get_temp_dir()) . 'tj-mail-' . bin2hex(random_bytes(6));
      wp_mkdir_p($dir);
      foreach ($m['attachments'] as $a) {
        $p = $dir . '/' . sanitize_file_name($a['filename']);
        file_put_contents($p, $a['content']);
        $files[] = $p;
      }
    }
    $error = '';
    $onfail = function ($e) use (&$error) { $error = is_wp_error($e) ? $e->get_error_message() : 'wp_mail failed'; };
    $text = isset($entry['text']) ? (string) $entry['text'] : '';
    // a full plain-text copy of the email (a near-empty one is a classic spam sign)
    self::$alt = strlen($text) >= 160 ? $text : self::html_to_text($entry['html']);
    self::$via = ''; self::$resend_err = '';
    add_action('wp_mail_failed', $onfail);
    try {
      $ok = wp_mail($recipients, $entry['subject'], $entry['html'], $headers, $files);
    } catch (Exception $e) { $ok = false; $error = $e->getMessage(); }
    remove_action('wp_mail_failed', $onfail);
    self::$alt = '';
    foreach ($files as $f) @unlink($f);
    if ($dir) @rmdir($dir);
    if ($ok) { $entry['status'] = 'sent'; $entry['detail'] = 'Sent with ' . (self::$via ? self::$via : self::method_label(self::mail_method())) . (self::$resend_err ? ' (Resend refused it: ' . self::$resend_err . ')' : ''); }
    else { $entry['status'] = 'failed'; $entry['detail'] = $error ? $error : 'wp_mail could not send the message'; error_log('[tj email] failed: ' . $entry['subject'] . ' -> ' . $entry['to'] . ' ' . $entry['detail']); }
    return TJ_Store::update_message($entry);
  }

  private static function send_sms_now($entry) {
    $n = self::N();
    $media = !empty($entry['media']) ? (array) $entry['media'] : array();
    // v3.0.23: QR pictures go as MMS (Twilio repeats MediaUrl); if the number or network can't take pictures, send the text without them
    $post = function ($withMedia) use ($n, $entry, $media) {
      $body = http_build_query(array('To' => $entry['to'], 'From' => $n['twilioFrom'], 'Body' => $entry['text']));
      if ($withMedia) foreach ($media as $u) $body .= '&MediaUrl=' . rawurlencode($u);
      $res = wp_remote_post('https://api.twilio.com/2010-04-01/Accounts/' . rawurlencode($n['twilioSid']) . '/Messages.json', array(
        'timeout' => 15,
        'headers' => array('Authorization' => 'Basic ' . base64_encode($n['twilioSid'] . ':' . $n['twilioToken']), 'Content-Type' => 'application/x-www-form-urlencoded'),
        'body' => $body,
      ));
      if (is_wp_error($res)) return array(false, $res->get_error_message(), '');
      $code = (int) wp_remote_retrieve_response_code($res);
      $data = json_decode(wp_remote_retrieve_body($res), true);
      if ($code >= 200 && $code < 300) return array(true, '', isset($data['sid']) ? $data['sid'] : '');
      return array(false, isset($data['message']) ? $data['message'] : 'Twilio error ' . $code, '');
    };
    $r = $post(!empty($media)); $note = '';
    if (!$r[0] && $media) { $note = ' (sent without the QR picture: ' . $r[1] . ')'; $r = $post(false); }
    if ($r[0]) { $entry['status'] = 'sent'; $entry['detail'] = 'Twilio sid ' . $r[2] . ($media && $note === '' ? ' · ' . count($media) . ' QR picture' . (count($media) > 1 ? 's' : '') : '') . $note; }
    else { $entry['status'] = 'failed'; $entry['detail'] = $r[1]; }
    if ($entry['status'] === 'failed') error_log('[tj sms] failed -> ' . $entry['to'] . ' ' . $entry['detail']);
    return TJ_Store::update_message($entry);
  }

  // ---------- mail helpers (admin alerts) ----------
  public static function active_admins() {
    $out = array();
    foreach (TJ_Store::users() as $u) if ($u['role'] === 'admin' && !$u['suspended']) $out[] = $u;
    return $out;
  }
  public static function admin_recipients() {
    $n = self::N();
    if (!empty($n['adminEmail'])) return array_values(array_filter(preg_split('/[,;\s]+/', $n['adminEmail'])));
    return array_map(function ($u) { return $u['email']; }, self::active_admins());
  }
  private static function organizer_of($ev) { return TJ_Store::user_by_id($ev['organizerId']); }
  private static function ev_rows($ev) {
    return array(
      array('Event', '<strong>' . self::h($ev['title']) . '</strong>'),
      array('When', self::h(self::when($ev['startsAt']))),
      array('Where', self::h(implode(', ', array_filter(array($ev['venue'], $ev['address'], $ev['city']), 'strlen')))),
    );
  }

  // ---------------------------------------------------------------- v3.0.8 sending & deliverability
  private static $alt = '', $via = '', $resend_err = '';
  /** resend | smtp | host. "auto" = Resend when a key is saved, else the web host. */
  public static function mail_method() {
    $n = self::N();
    $m = isset($n['mailMethod']) ? $n['mailMethod'] : 'auto';
    if ($m === 'auto') $m = !empty($n['resendApiKey']) ? 'resend' : 'host';
    if ($m === 'resend' && empty($n['resendApiKey'])) $m = 'host';
    if ($m === 'smtp' && (empty($n['smtpHost']) || empty($n['smtpUser']))) $m = 'host';
    return $m;
  }
  public static function method_label($m) { return $m === 'resend' ? 'Resend' : ($m === 'smtp' ? 'your email account (SMTP)' : 'the web host (PHP mail)'); }
  private static function addr($s) { return preg_match('/[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}/i', (string) $s, $mm) ? strtolower($mm[0]) : ''; }
  public static function from_address() { $n = self::N(); $a = self::addr(isset($n['emailFrom']) ? $n['emailFrom'] : ''); return $a ? $a : strtolower((string) get_option('admin_email')); }
  /** Readable plain-text version of an HTML email (links kept as "text (url)"). */
  public static function html_to_text($html) {
    $h = preg_replace('~<(head|style|script)[^>]*>.*?</\1>~is', '', (string) $html);
    $h = preg_replace_callback('~<a\s[^>]*href=["\']([^"\']+)["\'][^>]*>(.*?)</a>~is', function ($m) { $t = trim(wp_strip_all_tags($m[2])); $u = html_entity_decode($m[1]); return ($t === '' || $t === $u) ? $u : $t . ' (' . $u . ')'; }, $h);
    $h = preg_replace('~<(br|/p|/tr|/h[1-6]|/li|/div|/table)[^>]*>~i', "\n", $h);
    $h = preg_replace('~<li[^>]*>~i', '- ', $h);
    $h = preg_replace('~</t[dh]>~i', '  ', $h);
    $t = html_entity_decode(wp_strip_all_tags($h), ENT_QUOTES, 'UTF-8');
    $t = preg_replace("/[ \t\x{00A0}]+/u", ' ', $t);
    $t = preg_replace("/ *\n */", "\n", $t);
    return trim(preg_replace("/\n{3,}/", "\n\n", $t));
  }
  /** Every WordPress email (ours, WooCommerce, password resets…) gets these when it goes out through PHPMailer. */
  public static function tune_phpmailer($pm) {
    $n = self::N();
    $m = self::mail_method();
    if ($m === 'smtp') {
      $pm->isSMTP();
      $pm->Host = $n['smtpHost']; $pm->Port = (int) $n['smtpPort'];
      $pm->SMTPAuth = $n['smtpUser'] !== '';
      $pm->Username = $n['smtpUser']; $pm->Password = (string) $n['smtpPass'];
      $pm->SMTPSecure = $n['smtpSecure'] === 'none' ? '' : $n['smtpSecure'];
      $pm->SMTPAutoTLS = $n['smtpSecure'] !== 'none';
      $pm->Timeout = 20;
      self::$via = self::method_label('smtp');
    } elseif (!self::$via) self::$via = self::method_label('host');
    // bounce / envelope address on your own domain (not the hosting server's name) so SPF and DMARC pass
    $from = self::addr($pm->From);
    if ($m === 'smtp' && self::addr($n['smtpUser'])) $pm->Sender = self::addr($n['smtpUser']);
    elseif ($from && empty($pm->Sender)) $pm->Sender = $from;
    $dom = $from ? substr(strrchr($from, '@'), 1) : wp_parse_url(home_url(), PHP_URL_HOST);
    if ($dom) $pm->MessageID = '<' . bin2hex(random_bytes(10)) . '@' . $dom . '>';
    $pm->XMailer = ' ';
    if (self::$alt !== '') $pm->AltBody = self::$alt;
    elseif (empty($pm->AltBody) && stripos((string) $pm->ContentType, 'html') !== false) $pm->AltBody = self::html_to_text($pm->Body);
  }
  /** When Resend is chosen, every WordPress email goes out through Resend's API (signed for your verified domain). */
  public static function via_resend($ret, $atts) {
    if ($ret !== null || self::mail_method() !== 'resend') return $ret;
    $n = self::N();
    $to = is_array($atts['to']) ? $atts['to'] : explode(',', (string) $atts['to']);
    $to = array_values(array_filter(array_map('trim', $to)));
    if (!$to) return $ret;
    $hdr = is_array($atts['headers']) ? $atts['headers'] : preg_split("/\r?\n/", (string) $atts['headers']);
    $from = $n['emailFrom'] ? $n['emailFrom'] : 'TicketJunkies <' . get_option('admin_email') . '>';
    $html = false; $reply = ''; $cc = array(); $bcc = array(); $extra = array();
    foreach ($hdr as $line) {
      if (strpos((string) $line, ':') === false) continue;
      list($k, $v) = array_map('trim', explode(':', $line, 2)); $lk = strtolower($k);
      if ($lk === 'content-type') $html = stripos($v, 'html') !== false;
      elseif ($lk === 'from') $from = $v;
      elseif ($lk === 'reply-to') $reply = $v;
      elseif ($lk === 'cc') $cc = array_merge($cc, array_map('trim', explode(',', $v)));
      elseif ($lk === 'bcc') $bcc = array_merge($bcc, array_map('trim', explode(',', $v)));
      elseif (in_array($lk, array('list-unsubscribe', 'list-unsubscribe-post'), true)) $extra[$k] = $v;
    }
    if (!$html && apply_filters('wp_mail_content_type', 'text/plain') === 'text/html') $html = true;
    $msg = (string) $atts['message'];
    $body = array('from' => $from, 'to' => $to, 'subject' => (string) $atts['subject']);
    if ($html) { $body['html'] = $msg; $body['text'] = self::$alt !== '' ? self::$alt : self::html_to_text($msg); } else $body['text'] = $msg;
    if ($reply) $body['reply_to'] = $reply;
    if ($cc) $body['cc'] = array_values(array_filter($cc));
    if ($bcc) $body['bcc'] = array_values(array_filter($bcc));
    if ($extra) $body['headers'] = $extra;
    $files = is_array($atts['attachments']) ? $atts['attachments'] : array_filter(explode("\n", str_replace("\r\n", "\n", (string) $atts['attachments'])));
    foreach ($files as $name => $p) if (is_string($p) && is_readable($p)) $body['attachments'][] = array('filename' => is_string($name) ? $name : basename($p), 'content' => base64_encode((string) file_get_contents($p)));
    $res = wp_remote_post('https://api.resend.com/emails', array('timeout' => 20, 'headers' => array('Authorization' => 'Bearer ' . $n['resendApiKey'], 'Content-Type' => 'application/json'), 'body' => wp_json_encode($body)));
    $code = is_wp_error($res) ? 0 : (int) wp_remote_retrieve_response_code($res);
    if ($code >= 200 && $code < 300) { self::$via = 'Resend'; return true; }
    // Never lose a ticket email: Resend refused it (e.g. domain not verified yet) → it goes out the normal way, and the reason is logged
    $j = is_wp_error($res) ? null : json_decode(wp_remote_retrieve_body($res), true);
    self::$resend_err = is_wp_error($res) ? $res->get_error_message() : (is_array($j) && !empty($j['message']) ? (string) $j['message'] : 'error ' . $code);
    error_log('[tj email] Resend refused, sending with the web host instead: ' . self::$resend_err);
    return null;
  }
  private static $doh_ok = true;
  /** TXT records. Asks Cloudflare's public DNS over HTTPS (fast, never hangs the page); falls back to the server's own lookup. */
  private static function txt($name) {
    if (self::$doh_ok) {
      $r = wp_remote_get('https://cloudflare-dns.com/dns-query?type=TXT&name=' . rawurlencode($name), array('timeout' => 5, 'headers' => array('accept' => 'application/dns-json')));
      $j = is_wp_error($r) ? null : json_decode(wp_remote_retrieve_body($r), true);
      if (is_array($j) && isset($j['Status'])) {
        $o = array();
        foreach ((array) self::g2($j, 'Answer') as $x) if ((int) $x['type'] === 16) $o[] = str_replace(array('" "', '"'), '', (string) $x['data']);
        return $o;
      }
      self::$doh_ok = false;
    }
    // the server's own DNS lookup can hang for a long time, so it is only used from WP-CLI
    if (!(defined('WP_CLI') && WP_CLI) || !function_exists('dns_get_record')) return null;
    $r = @dns_get_record($name, DNS_TXT); if (!is_array($r)) return array();
    $o = array(); foreach ($r as $x) $o[] = isset($x['txt']) ? $x['txt'] : (isset($x['entries']) ? implode('', $x['entries']) : ''); return $o;
  }
  /** The public address this website's server sends from (A record of the From domain when the server only knows a private one). */
  private static function server_ip($dom) {
    $ip = !empty($_SERVER['SERVER_ADDR']) ? $_SERVER['SERVER_ADDR'] : '';
    if ($ip && filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) return $ip;
    $r = wp_remote_get('https://cloudflare-dns.com/dns-query?type=A&name=' . rawurlencode($dom), array('timeout' => 5, 'headers' => array('accept' => 'application/dns-json')));
    $j = is_wp_error($r) ? null : json_decode(wp_remote_retrieve_body($r), true);
    foreach ((array) self::g2($j, 'Answer') as $x) if ((int) $x['type'] === 1) return (string) $x['data'];
    return '';
  }
  private static function ptr($ip) {
    if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) return '';
    $name = implode('.', array_reverse(explode('.', $ip))) . '.in-addr.arpa';
    $r = wp_remote_get('https://cloudflare-dns.com/dns-query?type=PTR&name=' . $name, array('timeout' => 5, 'headers' => array('accept' => 'application/dns-json')));
    $j = is_wp_error($r) ? null : json_decode(wp_remote_retrieve_body($r), true);
    foreach ((array) self::g2($j, 'Answer') as $x) if ((int) $x['type'] === 12) return rtrim((string) $x['data'], '.');
    return '';
  }
  private static function g2($a, $k) { return is_array($a) && isset($a[$k]) ? $a[$k] : array(); }
  /** Admin → Settings → Notifications → Check my email setup. */
  public static function deliverability() {
    $m = self::mail_method(); $n = self::N();
    $from = self::from_address(); $dom = $from ? substr(strrchr($from, '@'), 1) : '';
    $out = array(); $add = function ($ok, $title, $detail) use (&$out) { $out[] = array('ok' => $ok, 'title' => $title, 'detail' => $detail); };
    $add($m !== 'host', 'Sending with ' . self::method_label($m),
      $m === 'host' ? 'Emails are sent by the hosting server itself. Gmail, Outlook and Yahoo often put that mail in junk. Choose <strong>Resend</strong> or <strong>your email account (SMTP)</strong> below.' : ($m === 'resend' ? 'Resend signs every email for your domain. Make sure <strong>' . esc_html($dom) . '</strong> shows <strong>Verified</strong> in Resend → Domains.' : 'Emails go out through <strong>' . esc_html($n['smtpHost']) . '</strong> as <strong>' . esc_html($n['smtpUser']) . '</strong>.'));
    if (!$dom) { $add(false, 'From address', 'Set a From address like <strong>TicketJunkies &lt;tickets@ticketjunkies.com&gt;</strong>.'); return array('method' => $m, 'domain' => '', 'checks' => $out); }
    $site = wp_parse_url(home_url(), PHP_URL_HOST);
    $add(!$site || substr($site, -strlen($dom)) === $dom || substr($dom, -strlen(preg_replace('/^www\./', '', $site))) === preg_replace('/^www\./', '', $site), 'From address ' . esc_html($from), 'Send from an address on your own website domain (not gmail.com / yahoo.com).');
    $root = self::txt($dom);
    if ($root === null) { $add(null, 'DNS checks', 'This server cannot look up DNS records. Check them at mxtoolbox.com instead.'); return array('method' => $m, 'domain' => $dom, 'checks' => $out); }
    $spf = ''; foreach ($root as $t) if (stripos($t, 'v=spf1') === 0) $spf = $t;
    if ($m === 'resend') {
      $sub = self::txt('send.' . $dom); $rspf = false; foreach ((array) $sub as $t) if (stripos($t, 'amazonses.com') !== false) $rspf = true;
      $rd = self::txt('resend._domainkey.' . $dom);
      $add($rspf && $rd, 'Resend DNS records', $rspf && $rd ? 'The Resend records (SPF on send.' . esc_html($dom) . ' and DKIM resend._domainkey) are in your DNS.' : 'Add the DNS records Resend shows under <strong>Domains → ' . esc_html($dom) . '</strong> (an SPF/MX record on <strong>send</strong> and a DKIM record <strong>resend._domainkey</strong>), then press Verify in Resend.');
    } else {
      $add($spf !== '', 'SPF record', $spf ? '<code>' . esc_html($spf) . '</code>' : 'Add a TXT record on ' . esc_html($dom) . ' that lists who may send your email (your host or email provider gives you the exact text).');
    }
    $dk = array();
    foreach (array('default', 'resend', 'google', 'k1', 'selector1', 'selector2', 'mail', 'dkim') as $sel) { $r = self::txt($sel . '._domainkey.' . $dom); foreach ((array) $r as $t) if (stripos($t, 'p=') !== false) $dk[] = $sel; }
    $add((bool) $dk, 'DKIM signature', $dk ? 'Found: ' . esc_html(implode(', ', array_unique($dk))) . '._domainkey' . ($m === 'host' ? ' (only used when mail goes through your email account or provider, not PHP mail).' : '.') : 'No DKIM key found. Your email provider (Resend, cPanel → Email Deliverability, Google Workspace…) gives you one to add to DNS.');
    $dm = ''; foreach ((array) self::txt('_dmarc.' . $dom) as $t) if (stripos($t, 'v=DMARC1') === 0) $dm = $t;
    $add($dm !== '', 'DMARC policy', $dm ? '<code>' . esc_html($dm) . '</code>' . (stripos($dm, 'p=none') !== false ? ' (fine to start; once everything passes you can tighten it to p=quarantine).' : '') : 'Add a TXT record <strong>_dmarc.' . esc_html($dom) . '</strong> with <code>v=DMARC1; p=none;</code>');
    if ($m === 'host') {
      $ip = self::server_ip($dom);
      $ptr = $ip ? self::ptr($ip) : '';
      $okp = $ptr && $ptr !== $ip && substr($ptr, -strlen($dom)) === $dom;
      $add($okp, 'Server name (reverse DNS)', 'Your server ' . esc_html($ip) . ' calls itself <strong>' . esc_html($ptr ? $ptr : 'nothing') . '</strong>.' . ($okp ? '' : ' Inboxes distrust mail from a server whose name doesn\'t match your domain. Sending with Resend or your email account (SMTP) avoids this, or ask your host to set the reverse DNS to <strong>mail.' . esc_html($dom) . '</strong>.'));
    }
    return array('method' => $m, 'domain' => $dom, 'checks' => $out);
  }

  public static function mail($to, $subject, $o) {
    $tag = (string) $o['tag'];
    $body = $o['body'];
    $cta = isset($o['cta']) ? $o['cta'] : null;
    $pre = isset($o['preheader']) ? $o['preheader'] : '';
    self::email(array(
      'to' => $to, 'subject' => $subject, 'tag' => $tag, 'attachments' => isset($o['attachments']) ? $o['attachments'] : array(), 'replyTo' => isset($o['replyTo']) ? $o['replyTo'] : '',
      'html' => self::email_layout(array('siteUrl' => self::site(), 'heading' => $o['heading'], 'preheader' => $pre, 'bodyHtml' => $body, 'cta' => $cta, 'footerNote' => isset($o['footerNote']) ? $o['footerNote'] : '', 'afterHtml' => isset($o['after']) ? $o['after'] : '')),
      'text' => $o['heading'] . "\n\n" . $pre . "\n\n" . ($cta ? $cta['label'] . ': ' . $cta['url'] : ''),
    ));
  }
  private static function alert_admin($kind, $subject, $o) {
    $n = self::N();
    if (empty($n['adminAlerts'][$kind])) return;
    self::mail(self::admin_recipients(), '[Admin] ' . $subject, array_merge($o, array('tag' => 'admin.' . $kind, 'footerNote' => 'You receive this because you are a TicketJunkies administrator.')));
  }
  private static function qr_attachments($o) {
    $out = array();
    if (!class_exists('TJ_QR')) return $out;
    foreach ($o['tickets'] as $t) $out[] = array('filename' => $t['code'] . '.png', 'content' => TJ_QR::png($t['code'], 10));
    return $out;
  }

  // ---------- templates ----------
  /** Admin alert: an organizer sent a payout request. */
  public static function payout_requested($p) {
    $who = trim($p['firstName'] . ' ' . $p['lastName']);
    if ($who === '') $who = $p['email'];
    $rows = array(array('Name', self::h($who)), array('Email', self::h($p['email'])));
    if ($p['organization']) $rows[] = array('Organizer account', self::h($p['organization']));
    $rows[] = array('Amount', '<strong>' . self::money($p['amount']) . '</strong>');
    if ($p['description'] !== '') $rows[] = array('Description', self::h($p['description']));
    foreach ((isset($p['extra']) && is_array($p['extra']) ? $p['extra'] : array()) as $x) $rows[] = array(self::h($x[0]), self::h($x[1]));
    if (!empty($p['idFile'])) $rows[] = array('ID file', self::h($p['idFile']['name']) . ' (open it in the Admin Panel)');
    self::mail(self::admin_recipients(), '[Admin] Payout request: ' . self::money($p['amount']) . ' from ' . $who, array(
      'tag' => 'admin.payoutRequest', 'heading' => 'New payout request',
      'preheader' => $who . ' asked for a payout of ' . self::money($p['amount']) . '.',
      'body' => self::detail_table($rows),
      'cta' => array('label' => 'Review in Admin Panel', 'url' => self::route('#/admin/payouts')),
      'footerNote' => 'You receive this because you are a TicketJunkies administrator.',
    ));
  }
  // ---------- v3.0.11: welcome email for new organizers ----------
  // A warm welcome + a short "How Ticket Junkies works" breakdown. Sent once per organizer (user meta tj_org_welcome_at) when they sign up
  // as an organizer or an admin makes them one (Users in the Admin Panel or the WordPress Users screen). Admin → Settings → Email & text
  // notifications: on/off switch, own subject and welcome line (blank = default), preview and Send test.
  const ORG_WELCOME_SUBJECT = 'Welcome to Ticket Junkies — here is how it works';
  const ORG_WELCOME_INTRO = "Thanks for joining Ticket Junkies as an organizer! Your account is ready, and we're excited to help you fill your next event. Here is a quick look at how everything works.";
  private static $welcome_queue = array();
  public static function org_welcome_parts($u, $over = null) {
    $n = self::N();
    if (is_array($over)) { $n['organizerWelcomeSubject'] = substr((string) ($over['subject'] ?? ''), 0, 150); $n['organizerWelcomeIntro'] = substr(preg_replace('/\s+/u', ' ', (string) ($over['intro'] ?? '')), 0, 1000); }
    $s = TJ_Store::settings();
    $p = (float) $s['feePercent']; $x = (float) $s['feeFixed'];
    $pct = rtrim(rtrim(number_format($p * 100, 2, '.', ''), '0'), '.') . '%';
    $fee = $x ? $pct . ' + ' . self::money($x) : $pct;
    $first = self::first_name(isset($u['name']) ? $u['name'] : ''); if ($first === '') $first = 'there';
    $org = isset($u['organization']) ? (string) $u['organization'] : '';
    $fill = function ($t) use ($first, $org) { return str_replace(array('{name}', '{organizer}'), array($first, $org !== '' ? $org : $first), (string) $t); };
    $intro = $fill(trim((string) ($n['organizerWelcomeIntro'] ?? '')) !== '' ? trim($n['organizerWelcomeIntro']) : self::ORG_WELCOME_INTRO);
    $subject = $fill(trim((string) ($n['organizerWelcomeSubject'] ?? '')) !== '' ? trim($n['organizerWelcomeSubject']) : self::ORG_WELCOME_SUBJECT);
    $steps = array(
      array('🗓️', 'Create your event in 3 steps', 'Details and flyer → date and place → tickets, then publish. Your event page is ready to share.'),
      array('🎟️', 'Sell tickets', 'Buyers get QR tickets by email and text, saved in My Tickets. You set the price. There is a small service fee (' . $fee . ' per paid ticket): buyers can pay it on top, or you can pay it yourself so buyers pay exactly your price. Free tickets have no fee.'),
      array('📩', 'RSVP events', 'Guests reply Yes, Maybe or No. Use a guest limit with a waitlist, and Notify guests from 📩 RSVP in your menu.'),
      array('📺', 'Pay-Per-View', 'Stream your event online. Viewers buy a watch code that works on one device.'),
      array('📷', 'Door check-in', 'Scan tickets with the Ticket Scanner on any phone (green = admitted) and add door staff.'),
      array('🖨️', 'Printed tickets & POS', 'Order numbered printed tickets with QR codes, and sell at the door with the POS.'),
      array('💸', 'Get paid', 'See your sales in Reports and request your money from Payouts.'),
    );
    $links = array(array('Organizer Dashboard', self::route('#/dashboard'), '#376eb8', '#376eb8'), array('FAQ', class_exists('TJ_Pages') ? TJ_Pages::url('faq') : home_url('/faq/'), '#84d65f', '#3d7a22'), array('Contact us', class_exists('TJ_Pages') ? TJ_Pages::url('contact') : home_url('/contact-us/'), '#6b7280', '#6b7280'));
    $bg = array('#fdeee4', '#e8f0fa', '#edf9e6');
    $rows = '';
    foreach ($steps as $i => $st) $rows .= '<tr><td style="width:40px;padding:8px 10px 8px 0;vertical-align:top"><div style="width:34px;height:34px;line-height:34px;border-radius:10px;background:' . $bg[$i % 3] . ';text-align:center;font-size:18px">' . $st[0] . '</div></td><td style="padding:8px 0;vertical-align:top;border-bottom:1px solid #eef0f3"><strong style="color:#1f2937">' . ($i + 1) . '. ' . self::h($st[1]) . '</strong><div style="color:#4b5563;font-size:14px;line-height:1.5">' . self::h($st[2]) . '</div></td></tr>';
    $btns = '';
    foreach ($links as $l) $btns .= '<td style="padding:0 8px 8px 0"><a href="' . esc_url($l[1]) . '" style="display:inline-block;border:2px solid ' . $l[2] . ';color:' . $l[3] . ';text-decoration:none;font-weight:700;padding:9px 14px;border-radius:10px;font-size:14px">' . $l[0] . '</a></td>';
    $html = '<p>' . self::h($intro) . '</p>' . ($org !== '' ? '<p style="margin:0 0 14px;color:#6b7280">Organizer account: <strong style="color:#1f2937">' . self::h($org) . '</strong></p>' : '')
      . '<h2 style="margin:22px 0 10px;font-size:18px;color:#376eb8">How Ticket Junkies works</h2>'
      . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">' . $rows . '</table>'
      . '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 6px"><tr>' . $btns . '</tr></table>';
    $t = array('Welcome, ' . $first . '!', '', $intro);
    if ($org !== '') $t[] = 'Organizer account: ' . $org;
    $t[] = ''; $t[] = 'HOW TICKET JUNKIES WORKS';
    foreach ($steps as $i => $st) $t[] = ($i + 1) . '. ' . $st[1] . ': ' . $st[2];
    $t[] = '';
    $t[] = 'Create your first event: ' . self::route('#/create');
    foreach ($links as $l) $t[] = $l[0] . ': ' . $l[1];
    array_push($t, '', 'Questions? Just reply to this email.', '', 'Welcome aboard,', 'The Ticket Junkies Team');
    return array('subject' => $subject, 'html' => $html, 'text' => implode("\n", $t), 'first' => $first);
  }
  public static function org_welcome_html($w) {
    return self::email_layout(array('siteUrl' => self::site(), 'heading' => 'Welcome, ' . $w['first'] . '!', 'preheader' => 'Your organizer account is ready. Here is how Ticket Junkies works.', 'bodyHtml' => $w['html'],
      'cta' => array('label' => '+ Create your first event', 'url' => self::route('#/create')), 'footerNote' => '', 'afterHtml' => '<p>Questions? Just reply to this email.</p><p>Welcome aboard,<br><strong>The Ticket Junkies Team</strong></p>'));
  }
  /** Sends the welcome once per organizer. $force = test copy to $to (no "sent" mark). */
  public static function send_org_welcome($u, $force = false, $to = '', $over = null) {
    if (!$u) return false;
    if (!$force) {
      if (($u['role'] ?? '') !== 'organizer' || get_user_meta((int) $u['id'], 'tj_org_welcome_at', true)) return false;
      $n = self::N();
      if (isset($n['organizerWelcome']) && $n['organizerWelcome'] === false) return false;
      update_user_meta((int) $u['id'], 'tj_org_welcome_at', TJ_Store::now_iso()); // mark first: never sent twice
    }
    $w = self::org_welcome_parts($u, $over);
    $n = self::N();
    self::email(array('to' => $to !== '' ? $to : $u['email'], 'subject' => ($force ? '[Test] ' : '') . $w['subject'], 'tag' => $force ? 'test' : 'organizer.welcome',
      'replyTo' => (string) ($n['replyTo'] ?? ''), 'html' => self::org_welcome_html($w), 'text' => $w['text']));
    return true;
  }
  /** WordPress Users screen: someone was made an Event Organizer. Sent at the end of the request, once the user's details are saved. */
  public static function role_changed($user_id, $role, $old_roles) {
    if ($role !== 'tj_organizer' || in_array('tj_organizer', (array) $old_roles, true)) return;
    global $pagenow;
    if (!is_admin() || !in_array($pagenow, array('user-edit.php', 'users.php', 'user-new.php'), true)) return; // REST paths send it themselves
    if (!self::$welcome_queue) add_action('shutdown', array(__CLASS__, 'flush_welcome_queue'));
    self::$welcome_queue[(int) $user_id] = true;
  }
  public static function flush_welcome_queue() {
    foreach (array_keys(self::$welcome_queue) as $id) { clean_user_cache($id); TJ_Store::flush_users(); self::send_org_welcome(TJ_Store::user_by_id($id)); }
    self::$welcome_queue = array();
  }
  public static function registered($u) {
    $org = $u['role'] === 'organizer';
    self::alert_admin($org ? 'organizerSignup' : 'userSignup', $org ? 'New organizer: ' . ($u['organization'] ? $u['organization'] : $u['name']) : 'New user: ' . $u['name'], array(
      'heading' => $org ? 'New organizer registered' : 'New user registered',
      'preheader' => $u['name'] . ' (' . $u['email'] . ') just created an account.',
      'body' => self::detail_table(array(array('Name', self::h($u['name'])), array('Email', self::h($u['email'])), $u['phone'] ? array('Phone', self::h($u['phone'])) : null, array('Account type', $org ? 'Organizer' : 'Attendee'), $org ? array('Organizer name', self::h($u['organization'])) : null, array('Joined', self::h(self::when($u['createdAt']))))),
      'cta' => array('label' => 'View in Admin Panel', 'url' => self::route('#/admin/user/' . $u['id'])),
    ));
    if ($org) { self::send_org_welcome($u); return; } // v3.0.11: the organizer welcome (once, admin switch)
    self::mail($u['email'], 'Welcome to TicketJunkies!', array(
      'tag' => 'user.welcome',
      'heading' => 'Welcome, ' . self::first_name($u['name']) . '!',
      'preheader' => 'Your account is ready.',
      'body' => '<p>Your TicketJunkies account is ready. Discover parties, concerts, comedy shows and festivals, and get your tickets in seconds.</p>',
      'cta' => array('label' => 'Browse events', 'url' => home_url('/')),
    ));
  }

  public static function event_created($ev, $actor) {
    $p = self::organizer_of($ev);
    $live = $ev['status'] === 'published';
    $pname = (!empty($ev['organizerName']) ? $ev['organizerName'] : ($p ? ($p['organization'] ? $p['organization'] : $p['name']) : ''));
    $tiers = array();
    foreach ($ev['tiers'] as $t) $tiers[] = self::h($t['name']) . ' — ' . ($t['price'] ? self::money($t['price']) : 'Free') . ' × ' . $t['quantity'];
    self::alert_admin('eventCreated', 'New event: ' . $ev['title'], array(
      'heading' => 'New event created',
      'preheader' => $pname . ' created "' . $ev['title'] . '".',
      'body' => self::detail_table(array_merge(self::ev_rows($ev), array(
        array('Organizer', self::h($pname) . '<br><span style="color:#6b7280;font-weight:400">' . self::h($p ? $p['email'] : '') . '</span>'),
        array('Status', $live ? 'Published' : 'Draft'),
        array('Tickets', implode('<br>', $tiers)),
      ))),
      'cta' => array('label' => 'Review event', 'url' => self::event_link($ev)),
    ));
    $qrm = self::event_qr_mail($ev);
    if ($p && $ev['status'] === 'private') self::mail($p['email'], 'Private event saved: ' . $ev['title'], array(
      'tag' => 'organizer.eventCreated', 'heading' => 'Your private event is saved', 'preheader' => 'It is not listed on the site. Sell it with printed tickets.',
      'body' => '<p>Your event is <strong>private</strong>: it is not listed on TicketJunkies.com and is not sold online. Order printed tickets for it from <strong>Printed Tickets</strong> in your dashboard.</p>' . $qrm['html'] . self::detail_table(self::ev_rows($ev)), 'attachments' => $qrm['attachments'],
      'cta' => array('label' => 'Order printed tickets', 'url' => self::route('#/print?event=' . $ev['id'])),
    ));
    elseif ($p) self::mail($p['email'], $live ? 'Your event is live: ' . $ev['title'] : 'Draft saved: ' . $ev['title'], array(
      'tag' => 'organizer.eventCreated',
      'heading' => $live ? 'Your event is live! 🎉' : 'Your event draft is saved',
      'preheader' => $live ? 'Tickets are now on sale.' : 'Publish it when you are ready to sell.',
      'body' => '<p>' . ($live ? 'Tickets for your event are now on sale on TicketJunkies.com. Share the link with your fans!' : 'Your event is saved as a draft and is only visible to you. Publish it from your dashboard to start selling.') . '</p>' . $qrm['html'] . self::detail_table(self::ev_rows($ev)) . ($actor && $actor['id'] !== $ev['organizerId'] ? '<p style="color:#6b7280">This event was created for you by a TicketJunkies administrator.</p>' : ''),
      'cta' => $live ? array('label' => 'View event page', 'url' => self::event_link($ev)) : array('label' => 'Open dashboard', 'url' => self::route('#/dashboard')),
      'attachments' => $qrm['attachments'],
    ));
  }

  public static function event_changed($ev, $before, $actor) {
    $p = self::organizer_of($ev);
    if (!$p) return;
    $byAdmin = $actor && $actor['id'] !== $ev['organizerId'];
    $statusMsg = array(
      'published' => array('Your event is live', 'Tickets are now on sale.'),
      'draft' => array('Your event was unpublished', 'It is hidden from the public and tickets are not on sale.'),
      'private' => array('Your event is now private', 'It is not listed on the site and not sold online. Sell it with printed tickets.'),
      'cancelled' => array('Your event was cancelled', 'Ticket sales have stopped.'),
    );
    if ($before['status'] !== $ev['status']) {
      list($heading, $msg) = $statusMsg[$ev['status']];
      self::mail($p['email'], $heading . ': ' . $ev['title'], array('tag' => 'organizer.eventStatus', 'heading' => $heading, 'preheader' => $msg, 'body' => '<p>' . $msg . ($byAdmin ? ' This change was made by a TicketJunkies administrator.' : '') . '</p>' . self::detail_table(self::ev_rows($ev)), 'cta' => array('label' => 'Open dashboard', 'url' => self::route('#/dashboard'))));
      if ($ev['status'] === 'cancelled') self::event_cancelled_buyers($ev);
    } else {
      self::mail($p['email'], 'Event updated: ' . $ev['title'], array('tag' => 'organizer.eventUpdated', 'heading' => 'Your event was updated', 'preheader' => 'Changes to "' . $ev['title'] . '" were saved.', 'body' => '<p>Changes to your event were saved' . ($byAdmin ? ' by a TicketJunkies administrator' : '') . '.</p>' . self::detail_table(self::ev_rows($ev)), 'cta' => array('label' => 'View event page', 'url' => self::event_link($ev))));
    }
  }

  /** v3.0.8: postponed / new date → organizer, ticket holders (email + text) and RSVP guests. */
  public static function event_postponed($ev, $from, $actor) {
    $pp = isset($ev['postponed']) && is_array($ev['postponed']) ? $ev['postponed'] : array();
    $tba = !empty($pp['tba']);
    $heading = $tba ? 'This event has been postponed' : 'This event has a new date';
    $pre = $tba ? '"' . $ev['title'] . '" is postponed. A new date is coming soon.' : '"' . $ev['title'] . '" is now on ' . self::when($ev['startsAt']) . '.';
    $note = !empty($pp['note']) ? '<p><strong>Message from the organizer:</strong> ' . self::h($pp['note']) . '</p>' : '';
    $rows = self::detail_table(array(array('Event', '<strong>' . self::h($ev['title']) . '</strong>'), array('Was', self::h(self::when($from))), array('Now', '<strong>' . ($tba ? 'New date to be announced' : self::h(self::when($ev['startsAt']))) . '</strong>'), array('Where', self::h(implode(', ', array_filter(array($ev['venue'], $ev['address'], $ev['city'])))))));
    $subj = ($tba ? 'Postponed' : 'New date') . ': ' . $ev['title'];
    $p = self::organizer_of($ev);
    if ($p) self::mail($p['email'], $subj, array('tag' => 'organizer.eventPostponed', 'heading' => $heading, 'preheader' => $pre, 'body' => '<p>Your ticket holders and RSVP guests have been told' . ($actor && (int) $actor['id'] !== (int) $ev['organizerId'] ? ' (this change was made by a TicketJunkies administrator)' : '') . '.</p>' . $note . $rows, 'cta' => array('label' => 'Open dashboard', 'url' => self::route('#/dashboard'))));
    $keep = $tba ? 'Your tickets stay valid and we will email you as soon as the new date is set.' : 'Your tickets stay valid for the new date, so you don\'t need to do anything.';
    $seen = array();
    foreach (TJ_Store::orders() as $o) {
      if ($o['eventId'] !== $ev['id'] || $o['status'] === 'refunded' || !empty($o['test']) || empty($o['buyerEmail'])) continue;
      $e = strtolower($o['buyerEmail']); if (isset($seen[$e])) continue; $seen[$e] = 1;
      $first = self::first_name(isset($o['buyerName']) ? $o['buyerName'] : '');
      self::mail($o['buyerEmail'], $subj, array('tag' => 'buyer.eventPostponed', 'heading' => $heading, 'preheader' => $pre, 'body' => '<p>Hi ' . self::h($first !== '' ? $first : 'there') . ', the organizer has ' . ($tba ? 'postponed this event' : 'moved this event to a new date') . '. ' . $keep . ' If you can\'t make it, contact us within 14 days to ask for a refund.</p>' . $note . $rows, 'cta' => array('label' => 'View event', 'url' => self::event_link($ev))));
      if (!empty($o['buyerPhone'])) self::sms(array('to' => $o['buyerPhone'], 'tag' => 'buyer.eventPostponed', 'body' => 'TicketJunkies: "' . $ev['title'] . '" ' . ($tba ? 'has been POSTPONED. New date coming soon' : 'has MOVED to ' . self::when($ev['startsAt'])) . '. Your tickets stay valid.'));
    }
    if (class_exists('TJ_Rsvp')) foreach (TJ_Rsvp::load($ev['id']) as $r) {
      if (empty($r['email']) || $r['response'] === 'no') continue;
      $e = strtolower($r['email']); if (isset($seen[$e])) continue; $seen[$e] = 1;
      self::mail($r['email'], $subj, array('tag' => 'rsvp.eventPostponed', 'heading' => $heading, 'preheader' => $pre, 'body' => '<p>Hi ' . self::h(!empty($r['firstName']) ? $r['firstName'] : 'there') . ', you RSVP\'d to this event. The organizer has ' . ($tba ? 'postponed it; we will email you when the new date is set' : 'moved it to a new date') . '. Your RSVP still counts.</p>' . $note . $rows, 'cta' => array('label' => 'View event', 'url' => self::event_link($ev))));
    }
  }

  public static function event_deleted($ev, $actor) {
    $p = self::organizer_of($ev);
    if ($p) self::mail($p['email'], 'Event deleted: ' . $ev['title'], array('tag' => 'organizer.eventDeleted', 'heading' => 'Your event was deleted', 'preheader' => '"' . $ev['title'] . '" has been removed.', 'body' => '<p>"' . self::h($ev['title']) . '" was deleted' . ($actor && $actor['id'] !== $ev['organizerId'] ? ' by a TicketJunkies administrator' : '') . '. ' . (!empty($actor['forced']) ? 'Its orders stay on file in Orders and reports.' : 'It had no ticket sales.') . '</p>', 'cta' => array('label' => 'Open dashboard', 'url' => self::route('#/dashboard'))));
  }

  public static function event_cancelled_buyers($ev) {
    foreach (TJ_Store::orders() as $o) {
      if ($o['eventId'] !== $ev['id'] || $o['status'] === 'refunded' || !empty($o['test']) || !empty($o['printed']) || empty($o['buyerEmail'])) continue;
      $n = count($o['tickets']);
      self::mail($o['buyerEmail'], 'Event cancelled: ' . $ev['title'], array('tag' => 'buyer.eventCancelled', 'heading' => 'Your event has been cancelled', 'preheader' => '"' . $ev['title'] . '" will not go ahead.', 'body' => '<p>Hi ' . self::h(self::first_name($o['buyerName'])) . ', we\'re sorry — the organizer has cancelled this event. Your order (' . $n . ' ticket' . self::s($n) . ', ' . self::money($o['total']) . ') will be refunded.</p>' . self::detail_table(self::ev_rows($ev))));
      if (!empty($o['buyerPhone'])) self::sms(array('to' => $o['buyerPhone'], 'tag' => 'buyer.eventCancelled', 'body' => 'TicketJunkies: "' . $ev['title'] . '" on ' . self::when($ev['startsAt']) . ' has been CANCELLED. Your order of ' . self::money($o['total']) . ' will be refunded.'));
    }
  }

  /** opts: buyerOnly, email, sms — buyerOnly is used when a customer asks to resend their tickets */
  public static function order_placed($o, $ev, $opts = array()) {
    $sendEmail = !isset($opts['email']) || $opts['email'] !== false;
    $sendSms = !isset($opts['sms']) || $opts['sms'] !== false;
    $p = self::organizer_of($ev);
    $qty = count($o['tickets']);
    $comp = !empty($o['comp']);
    $items = array();
    foreach ($o['items'] as $i) $items[] = $i['qty'] . ' × ' . self::h($i['tierName']) . ' (' . ($comp ? 'Complimentary' : ($i['price'] ? self::money($i['price']) : 'Free')) . ')';
    foreach ((array) (isset($o['extras']) ? $o['extras'] : array()) as $x) $items[] = '🛍️ ' . self::h(TJ_Rest::extra_label($x)) . ' (' . ($x['price'] ? self::money($x['price']) : 'Free') . ')';
    $itemsHtml = implode('<br>', $items);
    // Each ticket in the chosen design (Admin Panel → Ticket Designs), with the event flyer when that is switched on
    $qrBlock = function ($t) use ($ev) { return self::ticket_block_for($t, $ev); };
    $qrBlocks = implode('', array_map($qrBlock, $o['tickets']));
    $pngs = function ($list) { $out = array(); if (class_exists('TJ_QR')) foreach ($list as $t) $out[] = array('filename' => $t['code'] . '.png', 'content' => TJ_QR::png($t['code'], 10)); return $out; };
    $withPdf = function ($pdf, $rest) { return $pdf ? array_merge(array($pdf), $rest) : $rest; };
    $buyerMail = strtolower((string) $o['buyerEmail']);
    // Tickets for other people with their own email address, grouped per person
    $guests = array();
    if (!$comp) foreach ($o['tickets'] as $t) {
      if (empty($t['holderEmail']) || $t['holderEmail'] === $buyerMail) continue;
      if (!isset($guests[$t['holderEmail']])) $guests[$t['holderEmail']] = array('name' => $t['holderName'], 'email' => $t['holderEmail'], 'tickets' => array());
      $guests[$t['holderEmail']]['tickets'][] = $t;
    }
    $guestNames = array();
    foreach ($guests as $g) $guestNames[] = '<strong>' . self::h($g['name']) . '</strong> (' . self::h($g['email']) . ')';
    $first = self::h(self::first_name($o['buyerName']));
    if ($comp) {
      $fromRaw = (!empty($ev['organizerName']) ? $ev['organizerName'] : ($p ? ($p['organization'] ? $p['organization'] : $p['name']) : 'The organizer'));
      $from = self::h($fromRaw);
      if ($sendEmail) self::mail($o['buyerEmail'], 'Complimentary tickets: ' . $ev['title'], array(
        'tag' => 'buyer.comp',
        'heading' => "You're on the list! 🎟️",
        'preheader' => $from . ' sent you ' . $qty . ' complimentary ticket' . self::s($qty) . ' for ' . $ev['title'] . '.',
        'body' => '<p>Hi ' . $first . ', <strong>' . $from . '</strong> has sent you ' . $qty . ' complimentary ticket' . self::s($qty) . ' — no payment needed. Show the QR code below at the door, on your phone or printed. Each ticket admits one person and can be scanned once.</p>
          ' . (!empty($o['compNote']) ? '<p style="background:#fdeee4;border-radius:10px;padding:12px 14px;margin:0 0 14px"><strong>Message:</strong> ' . self::h($o['compNote']) . '</p>' : '') . '
          ' . $qrBlocks . '
          ' . self::detail_table(array_merge(self::ev_rows($ev), array(array('Tickets', $itemsHtml), array('Price', '<strong>Complimentary — $0.00</strong>'), array('Order #', self::h(self::ref($o)))))) . '
          <p style="font-size:13px;color:#6b7280">QR codes are also attached as images, and you can always open your tickets from the button below.</p>',
        'cta' => array('label' => 'View my tickets', 'url' => self::ticket_link($o)),
        'attachments' => self::qr_attachments($o),
      ));
      if ($sendSms && !empty($o['buyerPhone'])) self::sms(array('to' => $o['buyerPhone'], 'tag' => 'buyer.comp', 'body' => 'TicketJunkies: ' . $fromRaw . ' sent you ' . $qty . ' complimentary ticket' . self::s($qty) . ' for ' . $ev['title'] . ', ' . self::when($ev['startsAt']) . ' @ ' . $ev['venue'] . '. Your ticket' . self::s(count($o['tickets'])) . ' & QR code' . self::s(count($o['tickets'])) . ' (view, download or save, no account needed): ' . self::short_order_link($o) . ' My tickets (log in): ' . self::login_link()));
      return; // comps are not sales: no sale emails to the organizer or admin
    }
    $isPpv = is_array(isset($ev['ppv']) ? $ev['ppv'] : null) && !empty($ev['ppv']['on']) && class_exists('TJ_Ppv');
    if ($sendEmail && $isPpv) TJ_Ppv::buyer_mail($o, $ev, $itemsHtml);
    if ($sendEmail && !$isPpv) self::mail($o['buyerEmail'], 'Your tickets: ' . $ev['title'], array(
      'tag' => 'buyer.tickets',
      'heading' => "You're going! 🎟️",
      'preheader' => $qty . ' ticket' . self::s($qty) . ' for ' . $ev['title'] . ' — show the QR code at the door.',
      'body' => '<p>Hi ' . $first . ', thanks for your order! Show the QR code below at the door — on your phone or printed. Each ticket admits one person and can be scanned once.</p>
        ' . $qrBlocks . '
        <p style="margin:0 0 16px"><a href="' . self::h(self::order_pdf_link($o)) . '" style="display:inline-block;background:#376eb8;color:#ffffff;font-weight:700;text-decoration:none;padding:10px 16px;border-radius:10px">⬇ Download tickets (PDF)</a></p>
        ' . ($guests ? '<p style="background:#eef7e9;border-radius:10px;padding:12px 14px;margin:0 0 14px">📧 We also emailed each guest their own ticket: ' . implode(', ', $guestNames) . '.</p>' : '') . '
        ' . self::detail_table(array_merge(self::ev_rows($ev), array(array('Tickets', $itemsHtml), array('Subtotal', self::money($o['subtotal'])), array('Service fees', self::money($o['fees'])), array('Total paid', '<strong>' . self::money($o['total']) . '</strong>' . (!empty($o['cardLast4']) ? ' <span style="color:#6b7280;font-weight:400">(card •••• ' . self::h($o['cardLast4']) . ')</span>' : '')), array('Order #', self::h(self::ref($o)))))) . '
        <p style="font-size:13px;color:#6b7280">Your tickets are attached as a PDF (easy to print, save or share) and as QR images. You can always open them from the button below.</p>',
      'cta' => array('label' => 'View my tickets', 'url' => self::ticket_link($o)),
      'attachments' => $withPdf(self::pdf_attachment($o, $ev, $o['tickets']), $pngs($o['tickets'])),
    ));
    if ($sendSms && !empty($o['buyerPhone'])) self::sms(array('to' => $o['buyerPhone'], 'tag' => 'buyer.tickets', 'body' => 'TicketJunkies: You\'re going to ' . $ev['title'] . '! ' . $qty . ' ticket' . self::s($qty) . ', ' . self::when($ev['startsAt']) . ' @ ' . $ev['venue'] . '. Order ' . self::ref($o) . ', total ' . self::money($o['total']) . '. Your ticket' . self::s(count($o['tickets'])) . ' & QR code' . self::s(count($o['tickets'])) . ' (view, download or save, no account needed): ' . self::short_order_link($o) . ' My tickets (log in): ' . self::login_link()));
    if (!empty($opts['buyerOnly'])) return;

    // Each guest: their own ticket(s) + a PDF they can download or share
    foreach ($guests as $g) {
      $n = count($g['tickets']);
      $gFirst = self::first_name($g['name']);
      $links = '';
      foreach ($g['tickets'] as $t) $links .= '<a href="' . self::h(self::ticket_pdf_link($o, $t)) . '" style="display:inline-block;background:#376eb8;color:#ffffff;font-weight:700;text-decoration:none;padding:10px 16px;border-radius:10px;margin:0 6px 6px 0">⬇ Download ticket ' . self::h($t['code']) . ' (PDF)</a>';
      $tiers = implode('<br>', array_map(function ($t) { return self::h($t['tierName']); }, $g['tickets']));
      $suffix = $n > 1 ? self::ref($o) . '-' . substr(preg_replace('/[^\w]+/', '-', $g['name']), 0, 20) : $g['tickets'][0]['code'];
      self::mail($g['email'], 'Your ticket' . self::s($n) . ': ' . $ev['title'], array(
        'tag' => 'buyer.attendee',
        'heading' => "You're going, " . $gFirst . '! 🎟️',
        'preheader' => $o['buyerName'] . ' got you ' . ($n > 1 ? $n . ' tickets' : 'a ticket') . ' for ' . $ev['title'] . '.',
        'body' => '<p>Hi ' . self::h($gFirst) . ', <strong>' . self::h($o['buyerName']) . '</strong> got you ' . ($n > 1 ? $n . ' tickets' : 'a ticket') . ' for <strong>' . self::h($ev['title']) . '</strong>. Show the QR code below at the door, on your phone or printed. Each ticket admits one person and can be scanned once.</p>
          ' . implode('', array_map($qrBlock, $g['tickets'])) . '
          <p style="margin:0 0 16px">' . $links . '</p>
          ' . self::detail_table(array_merge(self::ev_rows($ev), array(array('Ticket', $tiers), array('From', self::h(self::first_name($o['buyerName'])) . ' (' . self::h($o['buyerEmail']) . ')')))) . '
          <p style="font-size:13px;color:#6b7280">Your ticket is attached as a PDF you can save, print or share, plus a QR image.</p>',
        'cta' => array('label' => 'Download my ticket' . self::s($n) . ' (PDF)', 'url' => self::ticket_pdf_link($o, $g['tickets'][0])),
        'attachments' => $withPdf(self::pdf_attachment($o, $ev, $g['tickets'], $suffix), $pngs($g['tickets'])),
      ));
    }

    // v3.0.23: each attendee with their own mobile number also gets their ticket by text (link, PDF and QR picture)
    if ($sendSms) {
      $byPhone = array();
      foreach ($o['tickets'] as $t) {
        if (empty($t['holderPhone']) || self::same_phone($t['holderPhone'], isset($o['buyerPhone']) ? $o['buyerPhone'] : '')) continue;
        if (!isset($byPhone[$t['holderPhone']])) $byPhone[$t['holderPhone']] = array('name' => isset($t['holderName']) ? $t['holderName'] : '', 'tickets' => array());
        $byPhone[$t['holderPhone']]['tickets'][] = $t;
      }
      foreach ($byPhone as $ph => $g) self::sms(array_merge(array('to' => $ph, 'tag' => 'buyer.attendee'), self::ticket_text_for($o, $ev, $g['tickets'], $g['name'], $o['buyerName'])));
    }

    // Organizer: sale notification + sold-out alerts
    $buyerCell = '<strong>' . self::h($o['buyerName']) . '</strong><br><span style="color:#6b7280;font-weight:400">' . self::h($o['buyerEmail']) . (!empty($o['buyerPhone']) ? '<br>' . self::h($o['buyerPhone']) : '') . '</span>';
    $orderCell = self::h(self::ref($o)) . ' · ' . self::h(self::when($o['createdAt']));
    if ($p) {
      $stats = TJ_Rest::event_stats($ev);
      self::mail($p['email'], '🎟️ ' . $qty . ' ticket' . self::s($qty) . ' sold — ' . $ev['title'], array(
        'tag' => 'organizer.sale',
        'heading' => 'You sold ' . $qty . ' ticket' . self::s($qty) . '!',
        'preheader' => $o['buyerName'] . ' bought ' . $qty . ' ticket' . self::s($qty) . ' for ' . $ev['title'] . '.',
        'body' => self::detail_table(array(array('Event', '<strong>' . self::h($ev['title']) . '</strong>'), array('When', self::h(self::when($ev['startsAt']))), array('Order #', $orderCell), array('Buyer', $buyerCell), array('Tickets', $itemsHtml), array('Your revenue (this order)', !empty($o['orgFees']) ? '<strong>' . self::money(round($o['subtotal'] - $o['orgFees'], 2)) . '</strong><br><span style="color:#6b7280;font-weight:400">' . self::money($o['subtotal']) . ' ticket sales − ' . self::money($o['orgFees']) . ' service fee (you chose to pay it)</span>' : '<strong>' . self::money($o['subtotal']) . '</strong>'), array('Total sold', $stats['sold'] . ' / ' . $stats['capacity']), array('Total revenue to date', self::money(!empty($stats['orgFees']) ? $stats['net'] : $stats['revenue'])))) . self::attendee_table($o),
        'cta' => array('label' => 'View attendees', 'url' => self::route('#/attendees/' . $ev['id'])),
      ));
      foreach ($o['items'] as $it) {
        $tier = null;
        foreach ($ev['tiers'] as $t) if ($t['id'] === $it['tierId']) $tier = $t;
        if ($tier && $tier['sold'] >= $tier['quantity']) self::mail($p['email'], 'Sold out: ' . $tier['name'] . ' — ' . $ev['title'], array('tag' => 'organizer.soldOut', 'heading' => '"' . $tier['name'] . '" is sold out! 🔥', 'preheader' => 'All ' . $tier['quantity'] . ' ' . $tier['name'] . ' tickets are gone.', 'body' => '<p>All <strong>' . $tier['quantity'] . '</strong> "' . self::h($tier['name']) . '" tickets for <strong>' . self::h($ev['title']) . '</strong> have been sold. You can add more tickets or a new ticket type from your dashboard.</p>', 'cta' => array('label' => 'Edit event', 'url' => self::route('#/edit/' . $ev['id']))));
      }
    }

    // Admin: sale alert
    self::alert_admin('ticketSale', 'Sale: ' . $qty . ' × ' . $ev['title'] . ' (' . self::money($o['total']) . ')', array(
      'heading' => 'New ticket sale',
      'preheader' => $o['buyerName'] . ' paid ' . self::money($o['total']) . ' for ' . $ev['title'] . '.',
      'body' => self::detail_table(array_values(array_filter(array_merge(self::ev_rows($ev), array(
        array('Organizer', self::h((!empty($ev['organizerName']) ? $ev['organizerName'] : ($p ? ($p['organization'] ? $p['organization'] : $p['name']) : ''))) . ($p ? '<br><span style="color:#6b7280;font-weight:400">' . self::h($p['email']) . (!empty($p['phone']) ? ' · ' . self::h($p['phone']) : '') . '</span>' : '')),
        array('Order #', $orderCell),
        array('Buyer', $buyerCell),
        array('Tickets', $itemsHtml),
        array('Ticket sales', self::money($o['subtotal'])),
        array('Platform fees (yours)', '<strong>' . self::money(round((float) $o['fees'] + (float) (isset($o['orgFees']) ? $o['orgFees'] : 0), 2)) . '</strong>' . (!empty($o['orgFees']) ? ' <span style="color:#6b7280;font-weight:400">(' . self::money($o['orgFees']) . ' paid by the organizer)</span>' : '')),
        array('Total collected', '<strong>' . self::money($o['total']) . '</strong>'),
        !empty($o['cardLast4']) ? array('Payment', self::h(!empty($o['cardBrand']) ? $o['cardBrand'] : 'Card') . ' •••• ' . self::h($o['cardLast4']) . (!empty($o['cardHolder']) ? ' · ' . self::h($o['cardHolder']) : '')) : null,
        $guests ? array('Guest emails sent', (string) count($guests)) : null,
      ))))) . self::attendee_table($o),
      'cta' => array('label' => 'View orders', 'url' => self::route('#/admin/orders')),
    ));
  }

  public static function order_refunded($o) {
    $ev = TJ_Store::get_event($o['eventId']);
    $title = $ev ? $ev['title'] : 'your event';
    $codes = array_map(function ($t) { return $t['code']; }, $o['tickets']);
    $n = count($o['tickets']);
    self::mail($o['buyerEmail'], 'Refund issued: ' . $title, array('tag' => 'buyer.refund', 'heading' => 'Your order was refunded', 'preheader' => self::money($o['total']) . ' is on its way back to you.', 'body' => '<p>Hi ' . self::h(self::first_name($o['buyerName'])) . ', your order for <strong>' . self::h($title) . '</strong> has been refunded (' . self::money($o['total']) . '). The tickets on this order are no longer valid.</p>' . self::detail_table(array(array('Order #', self::h(self::ref($o))), array('Tickets', implode(', ', $codes))))));
    if (!empty($o['buyerPhone'])) self::sms(array('to' => $o['buyerPhone'], 'tag' => 'buyer.refund', 'body' => 'TicketJunkies: Your order ' . self::ref($o) . ' for ' . $title . ' was refunded (' . self::money($o['total']) . '). Those tickets are no longer valid.'));
    $p = $ev ? self::organizer_of($ev) : null;
    if ($p) {
      $items = array();
      foreach ($o['items'] as $i) $items[] = $i['qty'] . ' × ' . self::h($i['tierName']);
      self::mail($p['email'], 'Order refunded — ' . $title, array('tag' => 'organizer.refund', 'heading' => 'An order was refunded', 'preheader' => $n . ' ticket(s) went back on sale.', 'body' => '<p>A TicketJunkies administrator refunded an order for <strong>' . self::h($title) . '</strong>. The ' . $n . ' ticket' . ($n > 1 ? 's are' : ' is') . ' back on sale.</p>' . self::detail_table(array(array('Buyer', self::h($o['buyerName']) . ' · ' . self::h($o['buyerEmail'])), array('Tickets', implode('<br>', $items)), array('Amount removed from your sales', self::money($o['subtotal'])))), 'cta' => array('label' => 'Open dashboard', 'url' => self::route('#/dashboard'))));
    }
  }

  /** Admin "send test" message. */
  public static function test_email($to) {
    return self::deliver_email(array('to' => $to, 'tag' => 'test', 'subject' => 'TicketJunkies test email', 'html' => self::email_layout(array('siteUrl' => self::site(), 'heading' => 'Your emails are working! ✅', 'bodyHtml' => '<p>This is a test email from your TicketJunkies Admin Panel. Notifications to administrators, organizers and ticket buyers will look like this.</p>', 'cta' => array('label' => 'Open Admin Panel', 'url' => self::route('#/admin')))), 'text' => 'Your TicketJunkies emails are working!'));
  }
  public static function test_sms($to) {
    return self::deliver_sms(array('to' => $to, 'tag' => 'test', 'body' => 'TicketJunkies: This is a test text message. Your SMS notifications are working! 🎟️'));
  }
}

// v3.0.8: every WordPress email (tickets, WooCommerce receipts, password resets…) is sent the deliverable way
if (function_exists('add_filter')) {
  add_filter('pre_wp_mail', array('TJ_Notify', 'via_resend'), 10, 2);
  add_action('phpmailer_init', array('TJ_Notify', 'tune_phpmailer'), 5);
}
