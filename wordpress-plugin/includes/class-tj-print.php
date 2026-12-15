<?php
/**
 * Printed Tickets: organizers order paper tickets for their events; TicketJunkies prints them.
 * Admin Panel → Printed Tickets: prices (per ticket, cheaper for bigger orders), pickup/delivery, requests and the print file.
 * Each paid request creates real tickets (one order, printed: true), so every printed QR code works once in the Ticket Scanner.
 * Payment goes through WooCommerce (one hidden "Printed tickets" product); without WooCommerce the admin marks requests as paid.
 *
 * Options: tj_print_settings, tj_print_orders (list), tj_print_product (WooCommerce product id).
 */
if (!defined('ABSPATH')) exit;

class TJ_Print {
  const STATUSES = array('awaiting_payment', 'paid', 'printing', 'ready', 'delivered', 'cancelled');
  const FIELDS = array('promoter', 'event', 'when', 'where', 'tier', 'seat', 'price', 'number', 'logo', 'extra');
  const LABEL = array('awaiting_payment' => 'Awaiting payment', 'paid' => 'Paid', 'printing' => 'Printing', 'ready' => 'Ready', 'delivered' => 'Delivered', 'cancelled' => 'Cancelled');
  private static $adding = false;

  public static function init() {
    add_action('rest_api_init', array(__CLASS__, 'routes'));
    if (class_exists('WooCommerce') || function_exists('WC')) {
      add_filter('woocommerce_add_to_cart_validation', array(__CLASS__, 'block_direct_add'), 10, 2);
      add_action('woocommerce_before_calculate_totals', array(__CLASS__, 'cart_prices'), 25);
      add_filter('woocommerce_cart_item_quantity', array(__CLASS__, 'fixed_quantity'), 10, 3);
      add_filter('woocommerce_store_api_product_quantity_editable', array(__CLASS__, 'quantity_editable'), 10, 3);
      add_filter('woocommerce_get_item_data', array(__CLASS__, 'item_data'), 10, 2);
      add_action('woocommerce_check_cart_items', array(__CLASS__, 'check_cart'));
      add_action('woocommerce_checkout_create_order_line_item', array(__CLASS__, 'line_item_meta'), 10, 4);
      add_action('woocommerce_payment_complete', array(__CLASS__, 'fulfil'));
      add_action('woocommerce_order_status_processing', array(__CLASS__, 'fulfil'));
      add_action('woocommerce_order_status_completed', array(__CLASS__, 'fulfil'));
      add_filter('woocommerce_hidden_order_itemmeta', function ($keys) { $keys[] = '_tjp'; return $keys; });
    }
  }
  public static function woo() { return class_exists('TJ_Woo') && TJ_Woo::active(); }

  // ------------------------------------------------------------------ settings
  public static function defaults() {
    return array('enabled' => true, 'minQty' => 50, 'maxQty' => 5000,
      'rates' => array(array('from' => 50, 'each' => 0.8), array('from' => 100, 'each' => 0.7), array('from' => 150, 'each' => 0.6), array('from' => 250, 'each' => 0.5)),
      'setupFee' => 0, 'pickup' => true, 'pickupPlace' => 'TicketJunkies, Nassau. We will message you when your tickets are ready.',
      'delivery' => true, 'deliveryFee' => 15, 'deliveryNote' => 'New Providence only', 'turnaround' => '3-5 business days after payment');
  }
  public static function settings() {
    $s = get_option('tj_print_settings', array());
    $s = array_merge(self::defaults(), is_array($s) ? $s : array());
    $rates = array();
    foreach ((array) $s['rates'] as $r) if (is_array($r)) $rates[] = array('from' => max(1, (int) round((float) (isset($r['from']) ? $r['from'] : 1))), 'each' => round(max(0, (float) (isset($r['each']) ? $r['each'] : 0)), 2));
    if (!$rates) $rates = self::defaults()['rates'];
    usort($rates, function ($a, $b) { return $a['from'] - $b['from']; });
    $s['rates'] = $rates;
    foreach (array('enabled', 'pickup', 'delivery') as $k) $s[$k] = (bool) $s[$k];
    foreach (array('minQty', 'maxQty') as $k) $s[$k] = (int) $s[$k];
    foreach (array('setupFee', 'deliveryFee') as $k) $s[$k] = TJ_Rest::n(round((float) $s[$k], 2));
    foreach ($s['rates'] as $i => $r) $s['rates'][$i]['each'] = TJ_Rest::n($r['each']);
    return $s;
  }
  public static function price($qty, $method, $s = null) {
    if (!$s) $s = self::settings();
    $each = $s['rates'][0]['each'];
    foreach ($s['rates'] as $r) if ($qty >= $r['from']) $each = $r['each'];
    $tickets = round($qty * $each, 2); $setup = round((float) $s['setupFee'], 2); $delivery = $method === 'delivery' ? round((float) $s['deliveryFee'], 2) : 0;
    return array('qty' => (int) $qty, 'each' => TJ_Rest::n((float) $each), 'tickets' => TJ_Rest::n($tickets), 'setup' => TJ_Rest::n($setup), 'delivery' => TJ_Rest::n($delivery), 'total' => TJ_Rest::n(round($tickets + $setup + $delivery, 2)));
  }
  private static function public_settings($s) {
    $out = array();
    foreach (array('enabled', 'minQty', 'maxQty', 'rates', 'setupFee', 'pickup', 'pickupPlace', 'delivery', 'deliveryFee', 'deliveryNote', 'turnaround') as $k) $out[$k] = $s[$k];
    return $out;
  }

  // ------------------------------------------------------------------ storage
  private static function load() { $l = get_option('tj_print_orders', array()); return is_array($l) ? array_values($l) : array(); }
  private static function save($l) { update_option('tj_print_orders', array_values($l), false); }
  private static function find($id, &$list = null) {
    $list = self::load();
    foreach ($list as $i => $p) if ($p['id'] === $id) return $i;
    return -1;
  }
  public static function ref($po) { return 'PRT-' . strtoupper(substr($po['id'], -6)); }

  // ------------------------------------------------------------------ helpers
  private static function fail($s, $m) { TJ_Rest::fail($s, $m); }
  private static function str($v, $name, $max = 200, $req = false) { return TJ_Rest::str(is_scalar($v) ? (string) $v : '', $name, $max, $req); }
  private static function organizer() {
    $u = TJ_Rest::current_user();
    if (!$u) self::fail(401, 'Please log in first');
    if ($u['role'] !== 'organizer' && $u['role'] !== 'admin') self::fail(403, 'Only organizer accounts can do this');
    return $u;
  }
  private static function admin() {
    $u = TJ_Rest::current_user();
    if (!$u) self::fail(401, 'Please log in first');
    if ($u['role'] !== 'admin') self::fail(403, 'Administrator access required');
    return $u;
  }
  private static function owned_event($u, $id) {
    $ev = TJ_Store::get_event((string) $id);
    if (!$ev || ((int) $ev['organizerId'] !== (int) $u['id'] && $u['role'] !== 'admin')) self::fail(404, 'Event not found');
    return $ev;
  }
  private static function ends_ts($e) { return strtotime((string) (!empty($e['endsAt']) ? $e['endsAt'] : $e['startsAt'])); }
  private static function left($t) { return max(0, (int) $t['quantity'] - (int) $t['sold']); }
  /** The same stock as online: the ticket quantity, and free seats for ticket types that take a seat. */
  private static function avail($ev, $t) { return class_exists('TJ_Seating') ? TJ_Seating::avail($ev, $t) : self::left($t); }
  private static function seated($ev, $t) { return class_exists('TJ_Seating') && TJ_Seating::tier_seated($ev, $t['id']); }
  /** A JPEG uploaded to this site (the Upload graphic button) → jpeg_info(), or null. */
  public static function upload_jpeg($url) {
    $url = (string) $url;
    if ($url === '' || !class_exists('TJ_Export')) return null;
    $up = wp_upload_dir(null, false);
    $strip = function ($u) { return preg_replace('~^https?:~i', '', (string) $u); };
    $base = rtrim($strip($up['baseurl']), '/') . '/';
    $u = $strip($url);
    if (strpos($u, $base) !== 0) return null;
    $rel = substr($u, strlen($base));
    if (!preg_match('~^[\w/-]+/[\w.-]+\.jpe?g$~i', $rel) || strpos($rel, '..') !== false) return null;
    $file = trailingslashit($up['basedir']) . $rel;
    if (!is_file($file)) return null;
    return TJ_Export::jpeg_info((string) file_get_contents($file));
  }
  /** Designer layers: text, photo (an uploaded JPEG), box, TicketJunkies logo. Positions/sizes in points on the 192 x 140.8 ticket area. */
  private static function items($list) {
    if ($list === null) return array();
    if (!is_array($list)) self::fail(400, 'The design layers are not valid');
    if (count($list) > 60) self::fail(400, 'A ticket design can have up to 60 layers');
    $num = function ($v, $lo, $hi, $def) { return is_numeric($v) ? max($lo, min($hi, round((float) $v, 1))) : $def; };
    $color = function ($v, $def) { return is_string($v) && preg_match('/^#[0-9a-f]{6}$/i', $v) ? strtolower($v) : $def; };
    $cut = function ($s, $n) { return function_exists('mb_substr') ? mb_substr($s, 0, $n) : substr($s, 0, $n); };
    $g = function ($o, $k, $def = null) { return array_key_exists($k, $o) ? $o[$k] : $def; };
    $out = array(); $ids = array();
    foreach (array_values($list) as $i => $o) {
      $o = is_array($o) ? $o : array();
      $type = (string) $g($o, 'type', '');
      if (!in_array($type, array('text', 'image', 'box', 'logo'), true)) self::fail(400, 'Unknown layer type in the design');
      $id = substr(preg_replace('/[^\w-]/', '', (string) (is_scalar($g($o, 'id')) ? $g($o, 'id') : '')), 0, 24); if ($id === '') $id = 'l' . $i;
      if (isset($ids[$id])) $id .= '_' . $i;
      $ids[$id] = 1;
      $it = array('id' => $id, 'type' => $type, 'name' => $cut((string) (is_scalar($g($o, 'name')) ? $g($o, 'name') : ''), 40),
        'x' => $num($g($o, 'x'), -400, 600, 0), 'y' => $num($g($o, 'y'), -400, 600, 0), 'w' => $num($g($o, 'w'), 1, 800, 40), 'h' => $num($g($o, 'h'), 1, 800, 20),
        'hidden' => !empty($o['hidden']), 'locked' => !empty($o['locked']));
      if ($type === 'text') {
        $tx = is_scalar($g($o, 'text')) ? (string) $g($o, 'text') : '';
        $tx = preg_replace('/[\x00-\x09\x0B-\x1F]/', '', str_replace(array("\r\n", "\r"), "\n", $tx));
        $it += array('text' => $cut($tx, 500), 'size' => $num($g($o, 'size'), 3, 96, 10), 'bold' => !empty($o['bold']), 'italic' => !empty($o['italic']), 'caps' => !empty($o['caps']),
          'color' => $color($g($o, 'color'), '#ffffff'), 'align' => in_array($g($o, 'align'), array('left', 'center', 'right'), true) ? $o['align'] : 'left');
      } elseif ($type === 'box') {
        $it += array('color' => $color($g($o, 'color'), '#000000'), 'opacity' => $num($g($o, 'opacity'), 0, 100, 100));
      } elseif ($type === 'image') {
        $src = trim(is_string($g($o, 'src')) ? $o['src'] : '');
        if (!self::upload_jpeg($src)) self::fail(400, 'Upload the photo again (JPG or PNG)');
        $it += array('src' => $src, 'fit' => $g($o, 'fit') === 'contain' ? 'contain' : 'cover');
      }
      $out[] = $it;
    }
    return $out;
  }
  /** The photos used by a Designer layout, read once for the PDF. */
  private static function images($d) {
    $out = array();
    if (!is_array($d) || !isset($d['mode']) || $d['mode'] !== 'custom' || empty($d['items']) || !is_array($d['items'])) return $out;
    foreach ($d['items'] as $it) if (is_array($it) && isset($it['type'], $it['src']) && $it['type'] === 'image' && empty($it['hidden']) && !isset($out[$it['src']])) { $j = self::upload_jpeg($it['src']); if ($j) $out[$it['src']] = $j; }
    return $out;
  }
  public static function design($b) {
    $d = is_array($b) ? $b : array();
    $bg = isset($d['bgImage']) && is_string($d['bgImage']) ? trim($d['bgImage']) : '';
    if ($bg !== '' && !self::upload_jpeg($bg)) self::fail(400, 'Upload the background graphic again (JPG or PNG)');
    $color = function ($k, $def, $name) use ($d) {
      if (!isset($d[$k]) || $d[$k] === '' || $d[$k] === null) return $def;
      if (!is_string($d[$k]) || !preg_match('/^#[0-9a-f]{6}$/i', $d[$k])) self::fail(400, $name . ' must be a colour like #1b1f2a');
      return strtolower($d[$k]);
    };
    $in = isset($d['show']) && is_array($d['show']) ? $d['show'] : array();
    $show = array(); foreach (self::FIELDS as $k) $show[$k] = !isset($in[$k]) || $in[$k] !== false;
    $shade = isset($d['bgShade']) && is_numeric($d['bgShade']) ? max(0, min(80, (int) round((float) $d['bgShade']))) : 45;
    return array('mode' => (isset($d['mode']) && $d['mode'] === 'custom') ? 'custom' : 'simple', 'items' => self::items(isset($d['items']) ? $d['items'] : null),
      'bgImage' => $bg, 'bgShade' => $shade,
      'mainColor' => $color('mainColor', '#1b1f2a', 'Ticket colour'), 'textColor' => $color('textColor', '#ffffff', 'Text colour'), 'accent' => $color('accent', '#eb742a', 'Highlight colour'),
      'stubColor' => $color('stubColor', '#ffffff', 'Stub colour'), 'stubText' => $color('stubText', '#1b1f2a', 'Stub text colour'),
      'promoter' => self::str(isset($d['promoter']) ? $d['promoter'] : '', 'Promotion name', 60), 'extra' => self::str(isset($d['extra']) ? $d['extra'] : '', 'Extra line', 80), 'show' => $show);
  }
  private static function lines($ev, $list, $s) {
    if (!is_array($list)) self::fail(400, 'Choose how many tickets you need');
    $lines = array(); $seen = array();
    foreach (array_slice($list, 0, 30) as $it) {
      if (!is_array($it)) continue;
      $q = isset($it['qty']) ? $it['qty'] : 0;
      if (!$q) continue;
      if (!is_numeric($q) || (float) $q != (int) $q || (int) $q < 0) self::fail(400, 'Ticket quantities must be whole numbers');
      $qty = (int) $q;
      $tier = null;
      foreach ($ev['tiers'] as $t) if ($t['id'] === (isset($it['tierId']) ? $it['tierId'] : '') && empty($t['deleted']) && empty($t['cancelled'])) $tier = $t;
      if (!$tier) self::fail(400, 'Choose one of this event\'s ticket types');
      if (isset($seen[$tier['id']])) self::fail(400, 'Each ticket type can only be listed once');
      $seen[$tier['id']] = 1;
      if ($qty > self::avail($ev, $tier)) self::fail(409, 'Only ' . self::avail($ev, $tier) . ' "' . $tier['name'] . '" tickets are left. ' . (self::seated($ev, $tier) && self::avail($ev, $tier) < self::left($tier) ? 'Add seats for it on your seat map first.' : 'Raise its quantity in your event first.'));
      // seated tickets print the seat from the seat map, so they are not numbered by hand
      $label = self::seated($ev, $tier) ? '' : self::str(isset($it['seatLabel']) ? $it['seatLabel'] : '', 'Numbering label', 20);
      $start = 1;
      if ($label !== '') {
        $st = isset($it['seatStart']) ? $it['seatStart'] : 1;
        if (!is_numeric($st) || (float) $st != (int) $st || (int) $st < 0 || (int) $st > 99999) self::fail(400, 'The first number must be a whole number');
        $start = (int) $st;
      }
      $price = (float) $tier['price'];
      if (isset($it['price']) && $it['price'] !== '' && $it['price'] !== null) {
        if (!is_numeric($it['price']) || (float) $it['price'] < 0 || (float) $it['price'] > 100000) self::fail(400, 'Enter a price of 0 or more for "' . $tier['name'] . '"');
        $price = round((float) $it['price'], 2);
      }
      $lines[] = array('tierId' => $tier['id'], 'tierName' => $tier['name'], 'price' => TJ_Rest::n($price), 'qty' => $qty, 'seatLabel' => $label, 'seatStart' => $start);
    }
    $total = 0; foreach ($lines as $l) $total += $l['qty'];
    if (!$total) self::fail(400, 'Choose how many tickets you need');
    if ($total < $s['minQty']) self::fail(400, 'The smallest order is ' . $s['minQty'] . ' printed tickets');
    if ($total > $s['maxQty']) self::fail(400, 'The biggest order is ' . $s['maxQty'] . ' printed tickets. Send us a message for more.');
    return $lines;
  }
  private static function fulfil_in($b, $s) {
    $f = is_array($b) ? $b : array();
    $method = isset($f['method']) && $f['method'] === 'delivery' ? 'delivery' : 'pickup';
    if ($method === 'delivery' && !$s['delivery']) self::fail(400, 'Delivery is not available. Please choose pickup.');
    if ($method === 'pickup' && !$s['pickup']) self::fail(400, 'Pickup is not available. Please choose delivery.');
    $g = function ($k) use ($f) { return isset($f[$k]) ? $f[$k] : ''; };
    $name = self::str($g('name'), 'Contact name', 80, true);
    $phone = self::str($g('phone'), 'Phone', 30, true);
    $address = self::str($g('address'), 'Delivery address', 300, $method === 'delivery');
    $note = self::str($g('note'), 'Note', 500);
    return array('method' => $method, 'name' => $name, 'phone' => $phone, 'address' => $method === 'delivery' ? $address : '', 'note' => $note);
  }
  private static function sample($lines) {
    $out = array(); $no = 1;
    foreach ($lines as $l) for ($i = 0; $i < $l['qty'] && count($out) < 10; $i++) { $out[] = array('code' => 'TJ-' . str_pad(strtoupper(dechex(0x5A3F00 + $no)), 8, '0', STR_PAD_LEFT), 'no' => $no, 'tierName' => $l['tierName'], 'price' => $l['price'], 'seat' => $l['seatLabel'] !== '' ? $l['seatLabel'] . ' ' . ($l['seatStart'] + $i) : ''); $no++; }
    return $out;
  }
  private static function tickets_of($po) {
    $o = !empty($po['orderId']) ? TJ_Store::get_order($po['orderId']) : null;
    $out = array();
    if ($o) foreach ($o['tickets'] as $t) $out[] = array('code' => $t['code'], 'no' => isset($t['printNo']) ? $t['printNo'] : 0, 'tierName' => $t['tierName'], 'price' => $t['price'], 'seat' => isset($t['seat']) ? $t['seat'] : '');
    return $out;
  }
  // Ticket numbers across batches: an event's printed tickets continue the numbering (No. 51, 52 …) or start again at No. 1.
  // QR codes are always new and never repeat, whichever is chosen.
  /** Earlier printed batches of the same event (tickets created before this request's; cancelled ones don't count). */
  public static function batches_before($po, $list = null) {
    $batches = 0; $count = 0; $last = 0;
    if ($list === null) $list = self::load();
    $mine = !empty($po['orderId']) ? (int) (isset($po['issuedSeq']) ? $po['issuedSeq'] : 0) : null;
    foreach ($list as $p) {
      if ($p['id'] === (isset($po['id']) ? $po['id'] : '') || $p['eventId'] !== $po['eventId'] || empty($p['orderId'])) continue;
      if ($mine !== null && (int) (isset($p['issuedSeq']) ? $p['issuedSeq'] : 0) >= $mine) continue;
      $o = TJ_Store::get_order($p['orderId']);
      if (!$o || $o['status'] === 'refunded') continue;
      $batches++; $count += count($o['tickets']);
      foreach ($o['tickets'] as $t) if ((int) (isset($t['printNo']) ? $t['printNo'] : 0) > $last) $last = (int) $t['printNo'];
    }
    return array('batches' => $batches, 'count' => $count, 'last' => $last);
  }
  /** Numbers the tickets: 'continue' after the earlier batches, or 'restart' at 1. */
  private static function number_tickets(array &$tickets, $po, $mode, $list = null) {
    $no = $mode === 'restart' ? 1 : self::batches_before($po, $list)['last'] + 1;
    foreach ($tickets as &$t) {
      $t['printNo'] = $no;
      if (preg_match('/^Printed ticket #\d+/', (string) (isset($t['holderName']) ? $t['holderName'] : ''))) $t['holderName'] = 'Printed ticket #' . $no . (!empty($t['seat']) ? ' · ' . $t['seat'] : '');
      $no++;
    }
    unset($t);
  }
  private static function num_mode($v) { return $v === 'restart' || $v === 'continue' ? $v : null; }
  private static function numbering_out($po) {
    $prev = self::batches_before($po);
    $o = !empty($po['orderId']) ? TJ_Store::get_order($po['orderId']) : null;
    $t = $o ? $o['tickets'] : array();
    return array('prevBatches' => $prev['batches'], 'prevCount' => $prev['count'], 'prevLast' => $prev['last'],
      'first' => $t ? (int) $t[0]['printNo'] : null, 'last' => $t ? (int) $t[count($t) - 1]['printNo'] : null,
      'mode' => !empty($po['numbering']) ? $po['numbering'] : null, 'set' => !empty($po['numberingSet']));
  }
  private static function out($po, $admin = false) {
    $ev = TJ_Store::get_event($po['eventId']);
    $r = array('id' => $po['id'], 'ref' => self::ref($po), 'eventId' => $po['eventId'], 'eventTitle' => $ev ? $ev['title'] : '(deleted event)', 'eventStartsAt' => $ev ? $ev['startsAt'] : null,
      'status' => $po['status'], 'lines' => $po['lines'], 'design' => $po['design'], 'fulfil' => $po['fulfil'], 'price' => $po['price'], 'createdAt' => $po['createdAt'],
      'paidAt' => !empty($po['paidAt']) ? $po['paidAt'] : null, 'issued' => !empty($po['orderId']), 'free' => !empty($po['free']), 'waived' => !empty($po['waived']), 'statusLog' => isset($po['statusLog']) ? $po['statusLog'] : array(), 'payUrl' => '', 'numbering' => self::numbering_out($po));
    if ($admin) {
      $org = TJ_Store::user_by_id((int) $po['orgId']);
      $r['orgName'] = $org ? ($org['organization'] ? $org['organization'] : $org['name']) : '';
      $r['orgEmail'] = $org ? $org['email'] : '';
      $r['adminNote'] = isset($po['adminNote']) ? $po['adminNote'] : '';
      $r['wcOrderId'] = isset($po['wcOrderId']) ? (int) $po['wcOrderId'] : 0;
    }
    return $r;
  }
  /** Payment received: create the real tickets (once). */
  private static function issue(&$po, $by, $numbering = null) {
    if (!empty($po['orderId'])) return;
    $lock = TJ_Store::lock('event_' . $po['eventId']);
    try {
      TJ_Store::flush_cache();
      $ev = TJ_Store::get_event($po['eventId']);
      if (!$ev) self::fail(409, 'The event for this request was deleted');
      foreach ($po['lines'] as $l) {
        $ok = false;
        foreach ($ev['tiers'] as $t) if ($t['id'] === $l['tierId']) { $ok = true; if ($l['qty'] > self::avail($ev, $t)) self::fail(409, 'Only ' . self::avail($ev, $t) . ' "' . $t['name'] . '" tickets are left. Raise its quantity first.'); }
        if (!$ok) self::fail(409, 'Ticket type "' . $l['tierName'] . '" no longer exists');
      }
      // seated ticket types get real seats from the seat map (best free seats first), so online buyers can't take them too
      $tl = array();
      foreach ($po['lines'] as $l) for ($i = 0; $i < $l['qty']; $i++) $tl[] = $l['tierId'];
      $printSeats = class_exists('TJ_Seating') ? TJ_Seating::assign($ev, $tl, array(), false) : array();
      $seatAt = 0;
      $used = array();
      foreach (TJ_Store::orders() as $o) foreach ($o['tickets'] as $t) $used[$t['code']] = 1;
      $tickets = array(); $no = 1; $items = array();
      foreach ($po['lines'] as $l) {
        foreach ($ev['tiers'] as $k => $t) if ($t['id'] === $l['tierId']) {
          $ev['tiers'][$k]['sold'] = (int) $t['sold'] + $l['qty'];
          $ev['tiers'][$k]['printed'] = (int) (isset($t['printed']) ? $t['printed'] : 0) + $l['qty'];
          for ($i = 0; $i < $l['qty']; $i++) {
            do { $code = 'TJ-' . strtoupper(bin2hex(random_bytes(4))); } while (isset($used[$code]));
            $used[$code] = 1;
            $chart = isset($printSeats[$seatAt]) ? $printSeats[$seatAt] : null; $seatAt++;
            $seat = $chart ? $chart['seat'] : ($l['seatLabel'] !== '' ? $l['seatLabel'] . ' ' . ($l['seatStart'] + $i) : '');
            $tk = array('code' => $code, 'tierId' => $t['id'], 'tierName' => $t['name'], 'price' => TJ_Rest::n((float) (isset($l['price']) ? $l['price'] : $t['price'])), 'checkedIn' => false, 'printNo' => $no, 'seat' => $seat, 'holderName' => 'Printed ticket #' . $no . ($seat !== '' ? ' · ' . $seat : ''));
            if ($chart) $tk['seatId'] = $chart['seatId'];
            $tickets[] = $tk;
            $no++;
          }
          $items[] = array('tierId' => $t['id'], 'tierName' => $t['name'], 'price' => 0, 'qty' => $l['qty']);
        }
      }
      $mode = self::num_mode($numbering);
      self::number_tickets($tickets, $po, $mode ? $mode : 'continue');
      $order = array('id' => TJ_Store::new_id('ord'), 'userId' => null, 'eventId' => $ev['id'], 'printed' => true, 'printOrderId' => $po['id'], 'comp' => false, 'issuedBy' => $by ? $by : 'TicketJunkies',
        'items' => $items, 'tickets' => $tickets, 'buyerName' => 'Printed tickets (' . self::ref($po) . ')', 'buyerEmail' => '', 'buyerPhone' => '', 'subtotal' => 0, 'fees' => 0, 'total' => 0,
        'cardLast4' => '', 'cardBrand' => '', 'cardHolder' => '', 'cardFingerprint' => '', 'status' => 'paid', 'key' => bin2hex(random_bytes(12)), 'createdAt' => TJ_Store::now_iso());
      TJ_Store::save_event($ev);
      TJ_Store::save_order($order);
      $po['orderId'] = $order['id'];
      $seq = (int) get_option('tj_print_seq', 0) + 1;
      update_option('tj_print_seq', $seq, false);
      $po['issuedSeq'] = $seq;
      $po['numbering'] = $mode ? $mode : 'continue';
      $po['numberingSet'] = (bool) $mode;
    } finally {
      TJ_Store::unlock($lock);
    }
  }
  private static function set_status(&$po, $status, $by, $numbering = null) {
    if (!in_array($status, self::STATUSES, true)) self::fail(400, 'Choose a status');
    if ($status === $po['status']) return false;
    if ($po['status'] === 'cancelled') self::fail(409, 'This request was cancelled. Ask the organizer to send a new one.');
    if ($status === 'awaiting_payment' && !empty($po['orderId'])) self::fail(409, 'The tickets for this request were already created, so it can\'t go back to Awaiting payment');
    if ($status !== 'cancelled' && $status !== 'awaiting_payment') { self::issue($po, $by, $numbering); if (empty($po['paidAt'])) $po['paidAt'] = TJ_Store::now_iso(); }
    if ($status === 'cancelled' && !empty($po['orderId'])) {
      $o = TJ_Store::get_order($po['orderId']);
      if ($o) foreach ($o['tickets'] as $t) if (!empty($t['checkedIn'])) self::fail(409, 'Some of these tickets were already scanned at the door, so the request can\'t be cancelled');
      if ($o && $o['status'] !== 'refunded') {
        $lock = TJ_Store::lock('event_' . $o['eventId']);
        try {
          TJ_Store::flush_cache();
          $ev = TJ_Store::get_event($o['eventId']);
          if ($ev) {
            foreach ($o['items'] as $it) foreach ($ev['tiers'] as $k => $t) if ($t['id'] === $it['tierId']) { $ev['tiers'][$k]['sold'] = max(0, (int) $t['sold'] - $it['qty']); $ev['tiers'][$k]['printed'] = max(0, (int) (isset($t['printed']) ? $t['printed'] : 0) - $it['qty']); }
            TJ_Store::save_event($ev);
          }
          $o['status'] = 'refunded'; $o['refundedAt'] = TJ_Store::now_iso();
          TJ_Store::save_order($o);
        } finally { TJ_Store::unlock($lock); }
      }
    }
    $po['status'] = $status;
    $log = isset($po['statusLog']) && is_array($po['statusLog']) ? $po['statusLog'] : array();
    $log[] = array('status' => $status, 'at' => TJ_Store::now_iso(), 'by' => (string) $by);
    $po['statusLog'] = array_slice($log, -30);
    return true;
  }
  private static function ev_rows($ev) {
    $h = array('TJ_Notify', 'h');
    $where = array(); foreach (array('venue', 'address', 'city') as $k) if (!empty($ev[$k])) $where[] = $ev[$k];
    return array(array('Event', '<strong>' . call_user_func($h, $ev['title']) . '</strong>'), array('When', call_user_func($h, TJ_Notify::when($ev['startsAt']))), array('Where', call_user_func($h, implode(', ', $where))));
  }
  private static function lines_html($lines) {
    $out = array();
    foreach ($lines as $l) $out[] = $l['qty'] . ' × ' . TJ_Notify::h($l['tierName']) . ' (' . ((float) $l['price'] > 0 ? TJ_Notify::money($l['price']) : 'Free') . ' on the ticket)' . ($l['seatLabel'] !== '' ? ' (' . TJ_Notify::h($l['seatLabel']) . ' ' . $l['seatStart'] . '–' . ($l['seatStart'] + $l['qty'] - 1) . ')' : '');
    return implode('<br>', $out);
  }
  private static function status_mail($po) {
    if (!empty($po['free'])) return; // free batches are made by an admin: no emails to the organizer
    $org = TJ_Store::user_by_id((int) $po['orgId']);
    $ev = TJ_Store::get_event($po['eventId']);
    if (!$org || !$ev) return;
    $s = self::settings();
    $msgs = array('paid' => !empty($po['waived']) ? 'Your printed tickets request was approved. Your tickets are now in line for printing.' : 'We received your payment. Your tickets are now in line for printing.', 'printing' => 'Your tickets are being printed.',
      'ready' => $po['fulfil']['method'] === 'delivery' ? 'Your printed tickets are ready and on their way to you.' : 'Your printed tickets are ready for pickup: ' . $s['pickupPlace'],
      'delivered' => 'Your printed tickets were delivered. Have a great event!', 'cancelled' => 'Your printed tickets request was cancelled. Reply to this email if you have questions.');
    if (!isset($msgs[$po['status']])) return;
    $msg = $msgs[$po['status']];
    TJ_Notify::mail($org['email'], 'Printed tickets ' . self::ref($po) . ': ' . self::LABEL[$po['status']], array(
      'tag' => 'organizer.printStatus', 'heading' => $po['status'] === 'ready' ? 'Your printed tickets are ready 🎟️' : 'Printed tickets: ' . self::LABEL[$po['status']], 'preheader' => $msg,
      'body' => '<p>' . TJ_Notify::h($msg) . '</p>' . TJ_Notify::detail_table(array_merge(self::ev_rows($ev), array(array('Request', TJ_Notify::h(self::ref($po))), array('Tickets', self::lines_html($po['lines'])), array('Total', '<strong>' . TJ_Notify::money($po['price']['total']) . '</strong>')))),
      'cta' => array('label' => 'See your request', 'url' => TJ_Notify::route('#/print'))));
  }
  private static function send_pdf($buf, $name) {
    while (ob_get_level() > 0) @ob_end_clean();
    status_header(200);
    header('Content-Type: application/pdf');
    header('Content-Length: ' . strlen($buf));
    header('Content-Disposition: attachment; filename="' . $name . '"');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo $buf;
    exit;
  }
  private static function file_name($ev, $suffix) { return 'TicketJunkies-printed-' . substr(trim(preg_replace('/[^\w]+/', '-', (string) $ev['title']), '-'), 0, 40) . '-' . $suffix . '.pdf'; }

  // ------------------------------------------------------------------ REST
  public static function routes() {
    $r = function ($path, $method, $fn) {
      register_rest_route('tj/v1', $path, array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        try {
          $body = in_array($req->get_method(), array('POST', 'PUT'), true) ? $req->get_json_params() : array();
          $res = new WP_REST_Response(call_user_func(array('TJ_Print', $fn), is_array($body) ? $body : array(), $req->get_url_params(), $req), 200);
        }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj print] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    };
    $r('/organizer/print', 'GET', 'r_list');
    $r('/organizer/print', 'POST', 'r_create');
    $r('/organizer/print/proof', 'POST', 'r_proof');
    $r('/organizer/print/(?P<id>prt_[0-9a-f]+)/cancel', 'POST', 'r_cancel');
    $r('/organizer/print/(?P<id>prt_[0-9a-f]+)/pay', 'POST', 'r_pay');
    $r('/admin/print', 'GET', 'r_admin');
    $r('/admin/print/free', 'GET', 'r_free_setup');
    $r('/admin/print/free', 'POST', 'r_free');
    $r('/admin/print/direct', 'POST', 'r_direct');
    $r('/admin/print/(?P<id>prt_[0-9a-f]+)/email', 'POST', 'r_email');
    $r('/admin/print/settings', 'PUT', 'r_settings');
    $r('/admin/print/(?P<id>prt_[0-9a-f]+)', 'PUT', 'r_update');
    $r('/admin/print/(?P<id>prt_[0-9a-f]+)/pdf', 'GET', 'r_pdf');
    $r('/admin/print/(?P<id>prt_[0-9a-f]+)/pages/(?P<from>\d{1,5})-(?P<to>\d{1,5})', 'GET', 'r_pages');
    $r('/admin/print/(?P<id>prt_[0-9a-f]+)/waive', 'POST', 'r_waive');
    $r('/admin/print/(?P<id>prt_[0-9a-f]+)/numbering', 'POST', 'r_numbering');
    $r('/admin/print/(?P<id>prt_[0-9a-f]+)/proof', 'GET', 'r_admin_proof');
  }
  public static function r_list($b, $p) {
    $u = self::organizer();
    $s = self::settings();
    $mine = array();
    foreach (self::load() as $po) if ((int) $po['orgId'] === (int) $u['id'] && empty($po['free'])) $mine[] = $po;
    usort($mine, function ($a, $b) { return strcmp($b['createdAt'], $a['createdAt']); });
    $evs = array();
    foreach (TJ_Store::events() as $e) {
      if (((int) $e['organizerId'] !== (int) $u['id'] && $u['role'] !== 'admin') || $e['status'] === 'cancelled' || self::ends_ts($e) < time()) continue;
      $tiers = array();
      foreach ($e['tiers'] as $t) if (empty($t['deleted']) && empty($t['cancelled'])) $tiers[] = array('id' => $t['id'], 'name' => $t['name'], 'price' => TJ_Rest::n((float) $t['price']), 'left' => self::avail($e, $t), 'seated' => self::seated($e, $t));
      $row = array('id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt'], 'venue' => $e['venue'], 'address' => isset($e['address']) ? $e['address'] : '', 'city' => $e['city'], 'status' => $e['status'], 'tiers' => $tiers);
      if ($u['role'] === 'admin') {
        // admins: tickets printed before (numbering pop-up) and the organizer's email (Email button)
        $pr = self::batches_before(array('id' => '', 'eventId' => $e['id']));
        $ou = get_userdata((int) $e['organizerId']);
        $row['printed'] = array('prevBatches' => $pr['batches'], 'prevCount' => $pr['count'], 'prevLast' => $pr['last']);
        $row['orgEmail'] = $ou ? $ou->user_email : '';
      }
      $evs[] = $row;
    }
    usort($evs, function ($a, $b) { return strcmp($a['startsAt'], $b['startsAt']); });
    return array('settings' => self::public_settings($s), 'org' => $u['organization'] ? $u['organization'] : $u['name'], 'orders' => array_map(array(__CLASS__, 'out'), $mine), 'events' => $evs, 'payment' => self::woo() ? 'woocommerce' : 'invoice');
  }
  public static function r_proof($b) {
    $u = self::organizer();
    $ev = self::owned_event($u, isset($b['eventId']) ? $b['eventId'] : '');
    $design = self::design(isset($b['design']) ? $b['design'] : array());
    try { $lines = self::lines($ev, isset($b['lines']) ? $b['lines'] : array(), array_merge(self::settings(), array('minQty' => 1, 'maxQty' => 1000000000))); }
    catch (TJ_Fail $e) {
      $lines = array();
      foreach ($ev['tiers'] as $t) if (empty($t['deleted']) && empty($t['cancelled'])) { $lines[] = array('tierId' => $t['id'], 'tierName' => $t['name'], 'price' => $t['price'], 'qty' => 10, 'seatLabel' => '', 'seatStart' => 1); break; }
    }
    $sample = self::sample($lines);
    self::send_pdf(TJ_Export::print_sheet_pdf($sample, $ev, $design, self::upload_jpeg($design['bgImage']), array('images' => self::images($design), 'proof' => true, 'total' => count($sample))), self::file_name($ev, 'PROOF'));
  }
  public static function r_create($b) {
    $u = self::organizer();
    $s = self::settings();
    if (!$s['enabled']) self::fail(403, 'Printed tickets are not available right now');
    $ev = self::owned_event($u, isset($b['eventId']) ? $b['eventId'] : '');
    if ($ev['status'] === 'cancelled' || self::ends_ts($ev) < time()) self::fail(400, 'Choose an upcoming event');
    $lines = self::lines($ev, isset($b['lines']) ? $b['lines'] : null, $s);
    $design = self::design(isset($b['design']) ? $b['design'] : array());
    $fulfil = self::fulfil_in(isset($b['fulfil']) ? $b['fulfil'] : array(), $s);
    $qty = 0; foreach ($lines as $l) $qty += $l['qty'];
    $lock = TJ_Store::lock('print');
    try {
      $list = self::load();
      $open = 0; foreach ($list as $x) if ((int) $x['orgId'] === (int) $u['id'] && $x['status'] === 'awaiting_payment') $open++;
      if ($open >= 10) self::fail(429, 'You have 10 unpaid requests. Pay or cancel some first.');
      $now = TJ_Store::now_iso();
      $po = array('id' => 'prt_' . bin2hex(random_bytes(8)), 'orgId' => (int) $u['id'], 'eventId' => $ev['id'], 'status' => 'awaiting_payment', 'lines' => $lines, 'design' => $design, 'fulfil' => $fulfil,
        'price' => self::price($qty, $fulfil['method'], $s), 'orderId' => null, 'paidAt' => null, 'adminNote' => '', 'createdAt' => $now, 'statusLog' => array(array('status' => 'awaiting_payment', 'at' => $now, 'by' => $u['name'])));
      $list[] = $po;
      self::save($list);
    } finally { TJ_Store::unlock($lock); }
    $h = array('TJ_Notify', 'h');
    TJ_Notify::mail(TJ_Notify::admin_recipients(), '[Admin] Printed tickets request ' . self::ref($po) . ': ' . $qty . ' tickets for ' . $ev['title'], array(
      'tag' => 'admin.printRequest', 'heading' => 'New printed tickets request',
      'preheader' => ($u['organization'] ? $u['organization'] : $u['name']) . ' asked for ' . $qty . ' printed tickets (' . TJ_Notify::money($po['price']['total']) . ').',
      'body' => TJ_Notify::detail_table(array_merge(self::ev_rows($ev), array(
        array('Organizer', call_user_func($h, $u['organization'] ? $u['organization'] : $u['name']) . '<br><span style="color:#6b7280;font-weight:400">' . call_user_func($h, $u['email']) . '</span>'),
        array('Tickets', self::lines_html($lines)), array('Total', '<strong>' . TJ_Notify::money($po['price']['total']) . '</strong>'),
        array('Pickup or delivery', $fulfil['method'] === 'delivery' ? 'Delivery to ' . call_user_func($h, $fulfil['address']) : 'Pickup'),
        array('Contact', call_user_func($h, $fulfil['name']) . ' · ' . call_user_func($h, $fulfil['phone'])),
        array('Payment', self::woo() ? 'Online (WooCommerce), when the organizer pays' : 'Mark it as paid in the Admin Panel when you receive payment')))),
      'cta' => array('label' => 'Open Printed Tickets', 'url' => TJ_Notify::route('#/admin/print')),
      'footerNote' => 'You receive this because you are a TicketJunkies administrator.'));
    return array('order' => self::out($po));
  }
  public static function r_cancel($b, $p) {
    $u = self::organizer();
    $lock = TJ_Store::lock('print');
    try {
      $i = self::find($p['id'], $list);
      if ($i < 0 || (int) $list[$i]['orgId'] !== (int) $u['id']) self::fail(404, 'Request not found');
      if ($list[$i]['status'] !== 'awaiting_payment') self::fail(409, 'Paid requests can only be cancelled by TicketJunkies. Send us a message.');
      self::set_status($list[$i], 'cancelled', $u['name']);
      self::save($list);
    } finally { TJ_Store::unlock($lock); }
    return array('order' => self::out($list[$i]));
  }
  /** WooCommerce: put this request in the cart and return the store checkout address. */
  public static function r_pay($b, $p) {
    $u = self::organizer();
    $i = self::find($p['id'], $list);
    if ($i < 0 || (int) $list[$i]['orgId'] !== (int) $u['id']) self::fail(404, 'Request not found');
    $po = $list[$i];
    if ($po['status'] !== 'awaiting_payment') self::fail(409, 'This request is already ' . strtolower(self::LABEL[$po['status']]));
    if (!self::woo()) self::fail(400, 'Online payment is not available. TicketJunkies will contact you to take payment.');
    $pid = self::product_id();
    if (!$pid) self::fail(500, 'The printed tickets product could not be set up in the store');
    if (function_exists('wc_load_cart') && (!WC()->cart || !WC()->session)) wc_load_cart();
    if (!WC()->cart) self::fail(500, 'The store cart is unavailable');
    if (WC()->session && method_exists(WC()->session, 'set_customer_session_cookie')) WC()->session->set_customer_session_cookie(true);
    // v3.0.27: paying for printed tickets is its own checkout: tickets or anything else left in the cart are taken out
    foreach (WC()->cart->get_cart() as $key => $item) WC()->cart->remove_cart_item($key);
    $ev = TJ_Store::get_event($po['eventId']);
    self::$adding = true;
    try { $key = WC()->cart->add_to_cart($pid, 1, 0, array(), array('tjp' => array('id' => $po['id'], 'ref' => self::ref($po), 'total' => (float) $po['price']['total'], 'qty' => (int) $po['price']['qty'], 'event' => $ev ? $ev['title'] : '', 'userId' => (int) $u['id']))); }
    finally { self::$adding = false; }
    if (!$key) self::fail(500, 'Your printed tickets could not be added to the cart');
    WC()->cart->calculate_totals();
    WC()->cart->set_session();
    if (method_exists(WC()->cart, 'maybe_set_cart_cookies')) WC()->cart->maybe_set_cart_cookies();
    if (WC()->session && method_exists(WC()->session, 'save_data')) WC()->session->save_data();
    if (WC()->customer) {
      $parts = explode(' ', trim($po['fulfil']['name']), 2);
      if (!WC()->customer->get_billing_first_name()) WC()->customer->set_billing_first_name($parts[0]);
      if (!WC()->customer->get_billing_last_name() && isset($parts[1])) WC()->customer->set_billing_last_name($parts[1]);
      if (!WC()->customer->get_billing_email()) WC()->customer->set_billing_email($u['email']);
      if (!WC()->customer->get_billing_phone()) WC()->customer->set_billing_phone($po['fulfil']['phone']);
      WC()->customer->save();
    }
    if (method_exists('TJ_Woo', 'ensure_checkout_page')) TJ_Woo::ensure_checkout_page();
    return array('url' => wc_get_checkout_url());
  }
  /** Free batch (admin): every upcoming event, from every organizer. */
  public static function r_free_setup() {
    self::admin();
    $ps = self::public_settings(self::settings()); $ps['enabled'] = true;
    $evs = array();
    $all = self::load();
    foreach (TJ_Store::events() as $e) {
      if ($e['status'] === 'cancelled' || self::ends_ts($e) < time()) continue;
      $tiers = array();
      foreach ($e['tiers'] as $t) if (empty($t['deleted']) && empty($t['cancelled'])) $tiers[] = array('id' => $t['id'], 'name' => $t['name'], 'price' => TJ_Rest::n((float) $t['price']), 'left' => self::avail($e, $t), 'seated' => self::seated($e, $t));
      $org = TJ_Store::user_by_id((int) $e['organizerId']);
      $pr = self::batches_before(array('id' => '', 'eventId' => $e['id']), $all);
      $evs[] = array('id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt'], 'venue' => $e['venue'], 'address' => isset($e['address']) ? $e['address'] : '', 'city' => $e['city'], 'status' => $e['status'],
        'printed' => array('prevBatches' => $pr['batches'], 'prevCount' => $pr['count'], 'prevLast' => $pr['last']),
        'orgName' => !empty($e['organizerName']) ? $e['organizerName'] : ($org ? ($org['organization'] ? $org['organization'] : $org['name']) : ''), 'tiers' => $tiers);
    }
    usort($evs, function ($a, $b) { return strcmp($a['startsAt'], $b['startsAt']); });
    return array('settings' => $ps, 'org' => '', 'orders' => array(), 'events' => $evs, 'payment' => 'free');
  }
  /** Free batch (admin): printed tickets at no charge, created at once (no payment, no smallest order). */
  /** Admin, Printed Tickets page: create the tickets straight away with payment bypassed (no minimum, no emails), then download / email / print. */
  public static function r_direct($b) {
    $a = self::admin();
    $ev = TJ_Store::get_event(isset($b['eventId']) ? (string) $b['eventId'] : '');
    if (!$ev) self::fail(404, 'Event not found');
    if ($ev['status'] === 'cancelled') self::fail(400, 'This event is cancelled');
    $s = self::settings();
    $lines = self::lines($ev, isset($b['lines']) ? $b['lines'] : null, array_merge($s, array('minQty' => 1, 'maxQty' => 100000)));
    $design = self::design(isset($b['design']) ? $b['design'] : array());
    $qty = 0; foreach ($lines as $l) $qty += $l['qty'];
    $now = TJ_Store::now_iso();
    $po = array('id' => 'prt_' . bin2hex(random_bytes(8)), 'orgId' => (int) $a['id'], 'eventId' => $ev['id'], 'status' => 'awaiting_payment', 'lines' => $lines, 'design' => $design,
      'fulfil' => array('method' => 'pickup', 'name' => $a['name'], 'phone' => '', 'address' => '', 'note' => 'Made by an admin on the Printed Tickets page (payment bypassed)'),
      'price' => self::price($qty, 'pickup', $s), 'orderId' => null, 'paidAt' => null, 'adminNote' => '', 'createdAt' => $now,
      'statusLog' => array(array('status' => 'awaiting_payment', 'at' => $now, 'by' => $a['name'])));
    $lock = TJ_Store::lock('print');
    try {
      self::set_status($po, 'paid', $a['name'] . ' (payment waived)', isset($b['numbering']) ? $b['numbering'] : null); // creates the tickets
      $po['waived'] = true;
      $list = self::load(); $list[] = $po; self::save($list);
    } finally { TJ_Store::unlock($lock); }
    return array('order' => self::out($po, true));
  }
  /** Admin: email the print file (PDF attached) to up to 5 addresses. */
  public static function r_email($b, $p) {
    self::admin();
    $i = self::find($p['id'], $list);
    if ($i < 0) self::fail(404, 'Request not found');
    $po = $list[$i];
    $ev = TJ_Store::get_event($po['eventId']);
    if (!$ev) self::fail(404, 'The event was deleted');
    $to = array_values(array_unique(array_filter(array_map(function ($x) { return strtolower(trim($x)); }, preg_split('/[\s,;]+/', isset($b['to']) ? (string) $b['to'] : '')))));
    if (!$to) self::fail(400, 'Type an email address');
    if (count($to) > 5) self::fail(400, 'Send to 5 email addresses or fewer');
    foreach ($to as $x) if (!is_email($x)) self::fail(400, '"' . $x . '" is not an email address');
    $tickets = self::tickets_of($po);
    if (!$tickets) self::fail(409, 'The tickets for this request are not created yet');
    $pdf = TJ_Export::print_sheet_pdf($tickets, $ev, $po['design'], self::upload_jpeg($po['design']['bgImage']), array('images' => self::images($po['design']), 'ref' => self::ref($po), 'total' => count($tickets)));
    if (strlen($pdf) > 20 * 1024 * 1024) self::fail(413, 'The print file is too big to email (' . number_format(strlen($pdf) / 1048576, 1) . ' MB). Download it instead.');
    $n1 = isset($tickets[0]['no']) ? (int) $tickets[0]['no'] : 0; $n2 = isset($tickets[count($tickets) - 1]['no']) ? (int) $tickets[count($tickets) - 1]['no'] : 0;
    $nums = $n1 && $n2 ? ' (No. ' . str_pad((string) $n1, 4, '0', STR_PAD_LEFT) . '–' . str_pad((string) $n2, 4, '0', STR_PAD_LEFT) . ')' : '';
    $file = self::file_name($ev, self::ref($po));
    $h = array('TJ_Notify', 'h');
    TJ_Notify::mail($to, 'Printed tickets ' . self::ref($po) . ': ' . count($tickets) . ' tickets for ' . $ev['title'], array(
      'tag' => 'print.email', 'heading' => 'Your printed tickets', 'preheader' => 'The print file for ' . count($tickets) . ' tickets' . $nums . ' is attached.',
      'body' => '<p>The print file for <strong>' . count($tickets) . ' tickets</strong>' . call_user_func($h, $nums) . ' for <strong>' . call_user_func($h, $ev['title']) . '</strong> is attached (' . call_user_func($h, $file) . ').</p><p>Print it on Letter paper at 100% (actual size), 10 tickets per page, and cut along the black lines. Every ticket has its own QR code that scans once at the door.</p>',
      'attachments' => array(array('filename' => $file, 'content' => $pdf))));
    return array('ok' => true, 'to' => $to, 'size' => strlen($pdf));
  }
  public static function r_free($b) {
    $a = self::admin();
    $ev = TJ_Store::get_event(isset($b['eventId']) ? (string) $b['eventId'] : '');
    if (!$ev) self::fail(404, 'Event not found');
    if ($ev['status'] === 'cancelled') self::fail(400, 'This event is cancelled');
    $lines = self::lines($ev, isset($b['lines']) ? $b['lines'] : null, array_merge(self::settings(), array('minQty' => 1, 'maxQty' => 100000)));
    $design = self::design(isset($b['design']) ? $b['design'] : array());
    $qty = 0; foreach ($lines as $l) $qty += $l['qty'];
    $now = TJ_Store::now_iso();
    $po = array('id' => 'prt_' . bin2hex(random_bytes(8)), 'orgId' => (int) $ev['organizerId'], 'eventId' => $ev['id'], 'status' => 'awaiting_payment', 'free' => true, 'lines' => $lines, 'design' => $design,
      'fulfil' => array('method' => 'pickup', 'name' => $a['name'], 'phone' => '', 'address' => '', 'note' => 'Free batch made in the Admin Panel'),
      'price' => array('qty' => $qty, 'each' => 0, 'tickets' => 0, 'setup' => 0, 'delivery' => 0, 'total' => 0), 'orderId' => null, 'paidAt' => null, 'adminNote' => '', 'createdAt' => $now,
      'statusLog' => array(array('status' => 'awaiting_payment', 'at' => $now, 'by' => $a['name'])));
    $lock = TJ_Store::lock('print');
    try {
      self::set_status($po, 'paid', $a['name'], isset($b['numbering']) ? $b['numbering'] : null); // creates the tickets
      $list = self::load(); $list[] = $po; self::save($list);
    } finally { TJ_Store::unlock($lock); }
    return array('order' => self::out($po, true));
  }
  public static function r_admin() {
    self::admin();
    $list = self::load();
    usort($list, function ($a, $b) { return strcmp($b['createdAt'], $a['createdAt']); });
    $counts = array(); foreach (self::STATUSES as $st) $counts[$st] = 0;
    foreach ($list as $po) if (isset($counts[$po['status']])) $counts[$po['status']]++;
    $out = array(); foreach ($list as $po) $out[] = self::out($po, true);
    return array('settings' => self::settings(), 'orders' => $out, 'counts' => $counts);
  }
  public static function r_settings($b) {
    self::admin();
    $cur = self::settings();
    $num = function ($v, $name, $lo, $hi) { if (!is_numeric($v) || (float) $v < $lo || (float) $v > $hi) self::fail(400, $name . ' must be between ' . $lo . ' and ' . $hi); return (float) $v; };
    if (array_key_exists('enabled', $b)) $cur['enabled'] = !empty($b['enabled']);
    if (array_key_exists('minQty', $b)) $cur['minQty'] = (int) round($num($b['minQty'], 'Smallest order', 1, 100000));
    if (array_key_exists('maxQty', $b)) $cur['maxQty'] = (int) round($num($b['maxQty'], 'Biggest order', 1, 100000));
    if ($cur['maxQty'] < $cur['minQty']) self::fail(400, 'The biggest order must be at least the smallest order');
    if (array_key_exists('rates', $b)) {
      if (!is_array($b['rates']) || !count($b['rates']) || count($b['rates']) > 20) self::fail(400, 'Add between 1 and 20 price steps');
      $rates = array(); $froms = array();
      foreach ($b['rates'] as $r) {
        $r = is_array($r) ? $r : array();
        $from = (int) round($num(isset($r['from']) ? $r['from'] : null, 'Quantity', 1, 100000));
        $rates[] = array('from' => $from, 'each' => round($num(isset($r['each']) ? $r['each'] : null, 'Price per ticket', 0, 1000), 2));
        $froms[] = $from;
      }
      if (count(array_unique($froms)) !== count($froms)) self::fail(400, 'Each price step needs a different quantity');
      usort($rates, function ($a, $c) { return $a['from'] - $c['from']; });
      $cur['rates'] = $rates;
    }
    if (array_key_exists('setupFee', $b)) $cur['setupFee'] = round($num($b['setupFee'], 'Setup fee', 0, 10000), 2);
    if (array_key_exists('pickup', $b)) $cur['pickup'] = !empty($b['pickup']);
    if (array_key_exists('delivery', $b)) $cur['delivery'] = !empty($b['delivery']);
    if (!$cur['pickup'] && !$cur['delivery']) self::fail(400, 'Keep pickup or delivery switched on');
    if (array_key_exists('deliveryFee', $b)) $cur['deliveryFee'] = round($num($b['deliveryFee'], 'Delivery fee', 0, 10000), 2);
    foreach (array('pickupPlace' => array('Pickup place', 200), 'deliveryNote' => array('Delivery note', 200), 'turnaround' => array('Printing time', 120)) as $k => $m) if (array_key_exists($k, $b)) $cur[$k] = self::str($b[$k], $m[0], $m[1]);
    update_option('tj_print_settings', $cur, false);
    return array('settings' => self::settings());
  }
  public static function r_update($b, $p) {
    $a = self::admin();
    $changed = false;
    $lock = TJ_Store::lock('print');
    try {
      $i = self::find($p['id'], $list);
      if ($i < 0) self::fail(404, 'Request not found');
      if (array_key_exists('adminNote', $b)) $list[$i]['adminNote'] = self::str($b['adminNote'], 'Note', 1000);
      if (array_key_exists('status', $b)) $changed = self::set_status($list[$i], (string) $b['status'], $a['name'], isset($b['numbering']) ? $b['numbering'] : null);
      self::save($list);
    } finally { TJ_Store::unlock($lock); }
    if ($changed) self::status_mail($list[$i]);
    return array('order' => self::out($list[$i], true));
  }
  public static function r_pdf($b, $p) {
    self::admin();
    $i = self::find($p['id'], $list);
    if ($i < 0) self::fail(404, 'Request not found');
    $po = $list[$i];
    $ev = TJ_Store::get_event($po['eventId']);
    if (!$ev) self::fail(404, 'The event was deleted');
    $tickets = self::tickets_of($po);
    if (!$tickets) self::fail(409, 'Mark the request as paid first. The tickets are created when it is paid.');
    self::send_pdf(TJ_Export::print_sheet_pdf($tickets, $ev, $po['design'], self::upload_jpeg($po['design']['bgImage']), array('images' => self::images($po['design']), 'ref' => self::ref($po), 'total' => count($tickets))), self::file_name($ev, self::ref($po)));
  }
  /** Part of the print file: pages A to B (10 tickets per page), for printing a big order in batches. */
  public static function r_pages($b, $p) {
    self::admin();
    $i = self::find($p['id'], $list);
    if ($i < 0) self::fail(404, 'Request not found');
    $po = $list[$i];
    $ev = TJ_Store::get_event($po['eventId']);
    if (!$ev) self::fail(404, 'The event was deleted');
    $all = self::tickets_of($po);
    if (!$all) self::fail(409, 'Mark the request as paid first. The tickets are created when it is paid.');
    $pages = (int) ceil(count($all) / 10); $a = max(1, (int) $p['from']); $z = min($pages, (int) $p['to']);
    if ($a > $z) self::fail(400, 'This print file has ' . $pages . ' pages');
    $tickets = array_slice($all, ($a - 1) * 10, ($z - $a + 1) * 10);
    self::send_pdf(TJ_Export::print_sheet_pdf($tickets, $ev, $po['design'], self::upload_jpeg($po['design']['bgImage']), array('images' => self::images($po['design']), 'ref' => self::ref($po), 'total' => count($all), 'offset' => ($a - 1) * 10)), self::file_name($ev, self::ref($po) . '-pages-' . $a . '-' . $z));
  }
  /** Admin: number this request's tickets after the earlier batches ('continue') or from 1 ('restart'). Only before printing starts. */
  public static function r_numbering($b, $p) {
    self::admin();
    $mode = self::num_mode(isset($b['numbering']) ? $b['numbering'] : null);
    if (!$mode) self::fail(400, 'Choose to continue the numbering or start over');
    $lock = TJ_Store::lock('print');
    try {
      $i = self::find($p['id'], $list);
      if ($i < 0) self::fail(404, 'Request not found');
      if (empty($list[$i]['orderId'])) self::fail(409, 'The tickets for this request are not created yet');
      if ($list[$i]['status'] !== 'paid') self::fail(409, 'This request is already ' . strtolower(self::LABEL[$list[$i]['status']]) . ', so its ticket numbers can\'t change');
      $o = TJ_Store::get_order($list[$i]['orderId']);
      if (!$o) self::fail(409, 'The tickets for this request were not found');
      self::number_tickets($o['tickets'], $list[$i], $mode, $list);
      TJ_Store::save_order($o);
      $list[$i]['numbering'] = $mode;
      $list[$i]['numberingSet'] = true;
      self::save($list);
    } finally { TJ_Store::unlock($lock); }
    return array('order' => self::out($list[$i], true));
  }
  /** Admin: create the tickets without payment (the request is marked "Payment waived"). */
  public static function r_waive($b, $p) {
    $a = self::admin();
    $lock = TJ_Store::lock('print');
    try {
      $i = self::find($p['id'], $list);
      if ($i < 0) self::fail(404, 'Request not found');
      if ($list[$i]['status'] !== 'awaiting_payment') self::fail(409, 'This request is already ' . strtolower(self::LABEL[$list[$i]['status']]));
      self::set_status($list[$i], 'paid', $a['name'] . ' (payment waived)', isset($b['numbering']) ? $b['numbering'] : null);
      $list[$i]['waived'] = true;
      self::save($list);
    } finally { TJ_Store::unlock($lock); }
    self::status_mail($list[$i]);
    return array('order' => self::out($list[$i], true));
  }
  public static function r_admin_proof($b, $p) {
    self::admin();
    $i = self::find($p['id'], $list);
    if ($i < 0) self::fail(404, 'Request not found');
    $po = $list[$i];
    $ev = TJ_Store::get_event($po['eventId']);
    if (!$ev) self::fail(404, 'The event was deleted');
    $sample = self::sample($po['lines']);
    self::send_pdf(TJ_Export::print_sheet_pdf($sample, $ev, $po['design'], self::upload_jpeg($po['design']['bgImage']), array('images' => self::images($po['design']), 'proof' => true, 'total' => count($sample))), self::file_name($ev, 'PROOF'));
  }

  // ------------------------------------------------------------------ WooCommerce
  /** One hidden virtual product; the cart line carries the request and its price. */
  public static function product_id() {
    if (!self::woo() || !class_exists('WC_Product_Simple')) return 0;
    $pid = (int) get_option('tj_print_product', 0);
    $p = $pid ? wc_get_product($pid) : null;
    if ($p && $p->get_status() !== 'trash') return $pid;
    $p = new WC_Product_Simple();
    $p->set_name('Printed tickets');
    $p->set_regular_price('0');
    $p->set_virtual(true);
    $p->set_catalog_visibility('hidden');
    $p->set_tax_status('none');
    $p->set_manage_stock(false);
    $p->set_stock_status('instock');
    $p->set_reviews_allowed(false);
    $p->set_sold_individually(true);
    $p->set_status('publish');
    $p->set_description('TicketJunkies printed tickets for an event. Ordered from Printed Tickets in the organizer dashboard.');
    $p->update_meta_data('_tj_print', 1);
    $pid = (int) $p->save();
    update_option('tj_print_product', $pid, false);
    return $pid;
  }
  public static function block_direct_add($ok, $product_id) {
    if (self::$adding) return $ok;
    if (get_post_meta($product_id, '_tj_print', true)) { wc_add_notice('Order printed tickets from Printed Tickets in your organizer dashboard.', 'error'); return false; }
    return $ok;
  }
  public static function cart_prices($cart) {
    if (!is_object($cart) || !method_exists($cart, 'get_cart')) return;
    foreach ($cart->get_cart() as $item) if (isset($item['tjp']) && isset($item['data']) && is_object($item['data'])) {
      $item['data']->set_price((float) $item['tjp']['total']);
      $item['data']->set_name('Printed tickets ' . $item['tjp']['ref'] . ' (' . (int) $item['tjp']['qty'] . ')');
    }
  }
  public static function fixed_quantity($html, $key, $item) { return isset($item['tjp']) ? sprintf('1 <input type="hidden" name="cart[%s][qty]" value="1" />', esc_attr($key)) : $html; }
  public static function quantity_editable($editable, $product = null, $item = null) { return is_array($item) && isset($item['tjp']) ? false : $editable; }
  public static function item_data($data, $item) {
    if (!isset($item['tjp'])) return $data;
    $data[] = array('key' => 'Event', 'value' => $item['tjp']['event']);
    $data[] = array('key' => 'Tickets', 'value' => (string) (int) $item['tjp']['qty']);
    return $data;
  }
  /** A cart line for a request that is no longer waiting for payment (paid, cancelled, changed) is removed. */
  public static function check_cart() {
    if (!WC()->cart) return;
    foreach (WC()->cart->get_cart() as $key => $item) {
      if (!isset($item['tjp'])) {
        if (!empty($item['product_id']) && get_post_meta((int) $item['product_id'], '_tj_print', true)) WC()->cart->remove_cart_item($key);
        continue;
      }
      $i = self::find($item['tjp']['id'], $list);
      if ($i < 0 || $list[$i]['status'] !== 'awaiting_payment' || abs((float) $list[$i]['price']['total'] - (float) $item['tjp']['total']) > 0.001) {
        WC()->cart->remove_cart_item($key);
        wc_add_notice('Your printed tickets request ' . $item['tjp']['ref'] . ' is no longer waiting for payment, so it was removed from your cart.', 'error');
      }
    }
  }
  public static function line_item_meta($item, $key, $values, $order) {
    if (!isset($values['tjp'])) return;
    $item->add_meta_data('_tjp', $values['tjp'], true);
    $item->add_meta_data('Request', $values['tjp']['ref'], true);
    $item->add_meta_data('Event', $values['tjp']['event'], true);
  }
  /** Payment confirmed by the gateway → mark the request paid and create its tickets (once). */
  public static function fulfil($order_id) {
    $order = function_exists('wc_get_order') ? wc_get_order($order_id) : null;
    if (!$order) return;
    if (!$order->is_paid() && !in_array($order->get_status(), array('processing', 'completed'), true)) return;
    foreach ($order->get_items() as $it) {
      $tjp = $it->get_meta('_tjp');
      if (!is_array($tjp) || empty($tjp['id'])) continue;
      $mail = null;
      $lock = TJ_Store::lock('print');
      try {
        $i = self::find($tjp['id'], $list);
        if ($i < 0 || $list[$i]['status'] !== 'awaiting_payment') continue;
        try {
          self::set_status($list[$i], 'paid', 'WooCommerce order #' . $order->get_id());
          $list[$i]['wcOrderId'] = (int) $order->get_id();
          self::save($list);
          $mail = $list[$i];
          $order->add_order_note('TicketJunkies printed tickets ' . self::ref($list[$i]) . ': paid, ' . (int) $list[$i]['price']['qty'] . ' tickets created.');
        } catch (TJ_Fail $e) {
          $order->add_order_note('TicketJunkies printed tickets ' . self::ref($list[$i]) . ' could not be marked paid: ' . $e->getMessage() . ' Fix it in Admin Panel → Printed Tickets.');
        }
      } finally { TJ_Store::unlock($lock); }
      if ($mail) self::status_mail($mail);
    }
  }
}
