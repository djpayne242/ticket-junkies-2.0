<?php
/**
 * TicketJunkies POS (point of sale) for organizers and admins.
 * Sell event tickets and physical products in person. Tickets sold here are real tickets (one order per event, pos: true)
 * with QR codes that work once in the Ticket Scanner. Payments: cash, card (Card → Complete sale opens the WooCommerce card checkout, see r_card), split, other,
 * and recorded with the sale. Each organizer has their own products, settings and sales; admins see every sale.
 * Stored in options: tj_pos_products, tj_pos_sales, tj_pos_settings (per owner).
 */
if (!defined('ABSPATH')) exit;

class TJ_Pos {
  private static $METHODS = array('cash', 'card', 'other');

  public static function init() { add_action('rest_api_init', array(__CLASS__, 'routes')); self::woo_hooks(); }

  // ------------------------------------------------------------------ helpers
  private static function fail($s, $m) { TJ_Rest::fail($s, $m); }
  private static function str($v, $name, $max = 200, $req = false) { return TJ_Rest::str(is_scalar($v) ? (string) $v : '', $name, $max, $req); }
  private static function r2($n) { return round((float) $n, 2); }
  private static function money($n) { return '$' . number_format((float) $n, 2, '.', ''); }
  private static function organizer() {
    $u = TJ_Rest::current_user();
    if (!$u) self::fail(401, 'Please log in first');
    if ($u['role'] !== 'organizer' && $u['role'] !== 'admin') self::fail(403, 'Only organizer accounts can do this');
    return $u;
  }
  private static function key($u) { return (string) $u['id']; }
  private static function opt($k) { $v = get_option($k, array()); return is_array($v) ? $v : array(); }
  private static function products() { return array_values(self::opt('tj_pos_products')); }
  private static function save_products($l) { update_option('tj_pos_products', array_values($l), false); }
  private static function sales() { return array_values(self::opt('tj_pos_sales')); }
  private static function save_sales($l) { if (count($l) > 50000) $l = array_slice($l, -50000); update_option('tj_pos_sales', array_values($l), false); }
  private static function ref($s) { return 'POS-' . strtoupper(substr($s['id'], -6)); }
  private static function left($t) { return max(0, (int) $t['quantity'] - (int) $t['sold']); }
  /** The same stock as online and printed tickets: the quantity, and free seats for ticket types that take a seat. */
  private static function avail($ev, $t) { return class_exists('TJ_Seating') ? TJ_Seating::avail($ev, $t) : self::left($t); }
  private static function tier_price($t) {
    $k = isset($t['kind']) ? $t['kind'] : 'paid';
    if ($k === 'free') return 0.0;
    if ($k === 'donation') return self::r2(!empty($t['suggested']) ? $t['suggested'] : (isset($t['price']) ? $t['price'] : 0));
    return self::r2(isset($t['price']) ? $t['price'] : 0);
  }
  private static function settings($u) {
    $all = self::opt('tj_pos_settings');
    $s = isset($all[self::key($u)]) && is_array($all[self::key($u)]) ? $all[self::key($u)] : array();
    $g = function ($k, $d) use ($s) { return isset($s[$k]) && $s[$k] !== '' ? $s[$k] : $d; };
    return array('businessName' => (string) $g('businessName', $u['organization'] ? $u['organization'] : ($u['name'] ? $u['name'] : 'TicketJunkies')), 'taxName' => (string) $g('taxName', 'VAT'),
      'taxRate' => (float) $g('taxRate', 0), 'taxTickets' => !empty($s['taxTickets']), 'receiptHeader' => (string) $g('receiptHeader', ''),
      'receiptFooter' => isset($s['receiptFooter']) ? (string) $s['receiptFooter'] : 'Thank you! Powered by TicketJunkies.com', 'cardLabel' => (string) $g('cardLabel', 'Card'), 'otherLabel' => (string) $g('otherLabel', 'Other'));
  }
  private static function mine_product($p, $u) { return (string) $p['ownerId'] === self::key($u); }
  private static function mine_sale($s, $u) { return $u['role'] === 'admin' || (string) $s['ownerId'] === self::key($u); }
  private static function events_for($u) {
    $now = time();
    $out = array();
    foreach (TJ_Store::events() as $e) {
      if ($u['role'] !== 'admin' && (int) $e['organizerId'] !== (int) $u['id']) continue;
      if ($e['status'] === 'cancelled') continue;
      if (strtotime((string) (!empty($e['endsAt']) ? $e['endsAt'] : $e['startsAt'])) <= $now - 12 * 3600) continue;
      $tiers = array();
      foreach ($e['tiers'] as $t) { if (!empty($t['cancelled'])) continue; $tiers[] = array('id' => $t['id'], 'name' => $t['name'], 'price' => self::tier_price($t), 'left' => self::avail($e, $t)); }
      $out[] = array('id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt'], 'venue' => isset($e['venue']) ? $e['venue'] : '', 'city' => isset($e['city']) ? $e['city'] : '', 'status' => $e['status'], 'tiers' => $tiers);
    }
    usort($out, function ($a, $b) { return strcmp((string) $a['startsAt'], (string) $b['startsAt']); });
    return array_slice($out, 0, 200);
  }
  private static function product_in($b, $old = null) {
    $p = $old ? $old : array();
    $p['name'] = self::str(isset($b['name']) ? $b['name'] : '', 'Product name', 80, true);
    $price = isset($b['price']) && is_numeric($b['price']) ? (float) $b['price'] : -1;
    if ($price < 0 || $price > 100000) self::fail(400, 'Enter a price from 0 to 100000');
    $p['price'] = self::r2($price);
    $p['category'] = self::str(isset($b['category']) ? $b['category'] : '', 'Category', 40);
    $p['sku'] = self::str(isset($b['sku']) ? $b['sku'] : '', 'SKU', 40);
    $p['barcode'] = preg_replace('/\s+/', '', self::str(isset($b['barcode']) ? $b['barcode'] : '', 'Barcode', 64));
    $p['track'] = !empty($b['track']);
    $stock = isset($b['stock']) && is_numeric($b['stock']) ? (int) floor((float) $b['stock']) : 0;
    $p['stock'] = $p['track'] ? max(-99999, min(999999, $stock)) : 0;
    $p['lowStock'] = isset($b['lowStock']) && is_numeric($b['lowStock']) && $b['lowStock'] >= 0 ? min(99999, (int) floor((float) $b['lowStock'])) : 5;
    $p['taxable'] = !isset($b['taxable']) || $b['taxable'] !== false;
    $p['active'] = !isset($b['active']) || $b['active'] !== false;
    $p['color'] = preg_match('/^#[0-9a-f]{6}$/i', isset($b['color']) ? (string) $b['color'] : '') ? strtolower($b['color']) : '#eb742a';
    return $p;
  }
  private static function dup_check($u, $p, $list) {
    foreach ($list as $o) {
      if ((isset($p['id']) && $o['id'] === $p['id']) || !self::mine_product($o, $u)) continue;
      if ($p['sku'] !== '' && $o['sku'] !== '' && strtolower($o['sku']) === strtolower($p['sku'])) self::fail(409, 'Another product (' . $o['name'] . ') already uses the SKU ' . $p['sku']);
      if ($p['barcode'] !== '' && $o['barcode'] !== '' && $o['barcode'] === $p['barcode']) self::fail(409, 'Another product (' . $o['name'] . ') already uses the barcode ' . $p['barcode']);
    }
  }
  private static function sale_out($s) { $s['ref'] = self::ref($s); return $s; }

  // ------------------------------------------------------------------ routes
  public static function routes() {
    $r = function ($path, $method, $fn) {
      register_rest_route('tj/v1', $path, array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        try {
          $body = in_array($req->get_method(), array('POST', 'PUT'), true) ? $req->get_json_params() : array();
          $res = new WP_REST_Response(call_user_func(array('TJ_Pos', $fn), is_array($body) ? $body : array(), $req->get_url_params(), $req), 200);
        }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj pos] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    };
    $r('/pos', 'GET', 'r_get');
    $r('/pos/settings', 'PUT', 'r_settings');
    $r('/pos/products', 'POST', 'r_product_add');
    $r('/pos/products/(?P<id>pp_[0-9a-f]+)', 'PUT', 'r_product_edit');
    $r('/pos/products/(?P<id>pp_[0-9a-f]+)', 'DELETE', 'r_product_delete');
    $r('/pos/products/(?P<id>pp_[0-9a-f]+)/stock', 'POST', 'r_stock');
    $r('/pos/sales', 'POST', 'r_sale');
    $r('/pos/sales', 'GET', 'r_sales');
    $r('/pos/sales/(?P<id>pos_[0-9a-f]+)/refund', 'POST', 'r_refund');
    $r('/pos/card', 'POST', 'r_card');
    $r('/pos/card/(?P<id>\d+)', 'GET', 'r_card_get');
    $r('/pos/card/(?P<id>\d+)/cancel', 'POST', 'r_card_cancel');
  }
  public static function r_get($b, $p, $req) {
    $u = self::organizer();
    $list = array_values(array_filter(self::products(), function ($x) use ($u) { return self::mine_product($x, $u); }));
    usort($list, function ($a, $b) { return strcmp((string) $a['category'], (string) $b['category']) ?: strcmp((string) $a['name'], (string) $b['name']); });
    return array('settings' => self::settings($u), 'products' => $list, 'events' => self::events_for($u), 'isAdmin' => $u['role'] === 'admin', 'cashier' => $u['name']);
  }
  public static function r_settings($b) {
    $u = self::organizer();
    $rate = isset($b['taxRate']) && is_numeric($b['taxRate']) ? (float) $b['taxRate'] : -1;
    if ($rate < 0 || $rate > 50) self::fail(400, 'Tax rate must be between 0 and 50%');
    $g = function ($k) use ($b) { return isset($b[$k]) ? $b[$k] : ''; };
    $all = self::opt('tj_pos_settings');
    $all[self::key($u)] = array('businessName' => self::str($g('businessName'), 'Business name', 80), 'taxName' => self::str($g('taxName'), 'Tax name', 20) ?: 'VAT', 'taxRate' => self::r2($rate), 'taxTickets' => !empty($b['taxTickets']),
      'receiptHeader' => self::str($g('receiptHeader'), 'Receipt header', 300), 'receiptFooter' => self::str($g('receiptFooter'), 'Receipt footer', 300),
      'cardLabel' => self::str($g('cardLabel'), 'Card label', 30) ?: 'Card', 'otherLabel' => self::str($g('otherLabel'), 'Other label', 30) ?: 'Other');
    update_option('tj_pos_settings', $all, false);
    return array('settings' => self::settings($u));
  }
  public static function r_product_add($b) {
    $u = self::organizer();
    $lock = TJ_Store::lock('pos');
    try {
      $list = self::products();
      $n = 0; foreach ($list as $x) if (self::mine_product($x, $u)) $n++;
      if ($n >= 2000) self::fail(400, 'You have reached 2000 products. Delete some old ones first.');
      $p = self::product_in($b);
      $p['id'] = TJ_Store::new_id('pp'); $p['ownerId'] = self::key($u); $p['createdAt'] = TJ_Store::now_iso(); $p['updatedAt'] = $p['createdAt'];
      self::dup_check($u, $p, $list);
      $list[] = $p;
      self::save_products($list);
    } finally { TJ_Store::unlock($lock); }
    return array('product' => $p);
  }
  public static function r_product_edit($b, $params) {
    $u = self::organizer();
    $lock = TJ_Store::lock('pos');
    try {
      $list = self::products(); $found = -1;
      foreach ($list as $i => $x) if ($x['id'] === $params['id'] && self::mine_product($x, $u)) $found = $i;
      if ($found < 0) self::fail(404, 'Product not found');
      $p = self::product_in($b, $list[$found]);
      $p['updatedAt'] = TJ_Store::now_iso();
      self::dup_check($u, $p, $list);
      $list[$found] = $p;
      self::save_products($list);
    } finally { TJ_Store::unlock($lock); }
    return array('product' => $p);
  }
  public static function r_product_delete($b, $params) {
    $u = self::organizer();
    $lock = TJ_Store::lock('pos');
    try {
      $list = self::products(); $n = count($list);
      $list = array_values(array_filter($list, function ($x) use ($u, $params) { return !($x['id'] === $params['id'] && self::mine_product($x, $u)); }));
      if (count($list) === $n) self::fail(404, 'Product not found');
      self::save_products($list);
    } finally { TJ_Store::unlock($lock); }
    return array('ok' => true);
  }
  public static function r_stock($b, $params) {
    $u = self::organizer();
    $q = isset($b['qty']) && is_numeric($b['qty']) ? (int) floor((float) $b['qty']) : null;
    if ($q === null || abs($q) > 999999) self::fail(400, 'Enter a whole number');
    $lock = TJ_Store::lock('pos');
    try {
      $list = self::products(); $found = -1;
      foreach ($list as $i => $x) if ($x['id'] === $params['id'] && self::mine_product($x, $u)) $found = $i;
      if ($found < 0) self::fail(404, 'Product not found');
      $list[$found]['track'] = true;
      $list[$found]['stock'] = (isset($b['mode']) && $b['mode'] === 'set') ? $q : (int) $list[$found]['stock'] + $q;
      $list[$found]['updatedAt'] = TJ_Store::now_iso();
      self::save_products($list);
      $p = $list[$found];
    } finally { TJ_Store::unlock($lock); }
    return array('product' => $p);
  }
  public static function r_sale($b) { $b = is_array($b) ? $b : array(); unset($b['__dry']); return self::make_sale($b, self::organizer()); }
  /** Makes a POS sale for $u. $b['__dry']: only check the cart and return the total. $card: card details from the WooCommerce card checkout. */
  public static function make_sale($b, $u, $card = null) {
    $S = self::settings($u);
    $raw = isset($b['lines']) && is_array($b['lines']) ? array_slice($b['lines'], 0, 200) : array();
    if (!$raw) self::fail(400, 'The cart is empty');
    $lock = TJ_Store::lock('pos');
    $evLocks = array();
    try {
      // lock every event in the cart so tickets can't be oversold at the same moment online
      $eids = array();
      foreach ($raw as $l) if (is_array($l) && isset($l['kind']) && $l['kind'] === 'ticket') $eids[(string) $l['eventId']] = 1;
      foreach (array_keys($eids) as $eid) $evLocks[] = TJ_Store::lock('event_' . $eid);
      TJ_Store::flush_cache();
      $products = self::products();
      $pidx = array(); foreach ($products as $i => $x) $pidx[$x['id']] = $i;
      $events = array(); $lines = array(); $evNeed = array(); $prodNeed = array();
      foreach ($raw as $l) {
        if (!is_array($l)) self::fail(400, 'Unknown item in the cart');
        $qty = isset($l['qty']) && is_numeric($l['qty']) ? (int) floor((float) $l['qty']) : 0;
        if ($qty < 1 || $qty > 500) self::fail(400, 'Each line needs a quantity from 1 to 500');
        $kind = isset($l['kind']) ? $l['kind'] : '';
        if ($kind === 'ticket') {
          $eid = (string) $l['eventId'];
          if (!isset($events[$eid])) $events[$eid] = TJ_Store::get_event($eid);
          $ev = $events[$eid];
          if (!$ev || ($u['role'] !== 'admin' && (int) $ev['organizerId'] !== (int) $u['id'])) self::fail(404, 'Event not found');
          if ($ev['status'] === 'cancelled') self::fail(409, '"' . $ev['title'] . '" was cancelled');
          $tier = null; foreach ($ev['tiers'] as $t) if ($t['id'] === (string) $l['tierId'] && empty($t['cancelled'])) $tier = $t;
          if (!$tier) self::fail(409, 'A ticket type for "' . $ev['title'] . '" no longer exists');
          if (!isset($evNeed[$eid])) $evNeed[$eid] = array();
          $evNeed[$eid][$tier['id']] = (isset($evNeed[$eid][$tier['id']]) ? $evNeed[$eid][$tier['id']] : 0) + $qty;
          $price = self::tier_price($tier);
          $lines[] = array('kind' => 'ticket', 'eventId' => $eid, 'eventTitle' => $ev['title'], 'tierId' => $tier['id'], 'name' => $tier['name'], 'qty' => $qty, 'price' => $price, 'taxable' => $S['taxTickets'], 'total' => self::r2($price * $qty));
        } elseif ($kind === 'product') {
          $pid = (string) $l['productId'];
          if (!isset($pidx[$pid]) || !self::mine_product($products[$pidx[$pid]], $u)) self::fail(404, 'A product in the cart was deleted');
          $p = $products[$pidx[$pid]];
          if (empty($p['active'])) self::fail(409, '"' . $p['name'] . '" is switched off');
          $prodNeed[$pid] = (isset($prodNeed[$pid]) ? $prodNeed[$pid] : 0) + $qty;
          $lines[] = array('kind' => 'product', 'productId' => $pid, 'name' => $p['name'], 'sku' => (string) $p['sku'], 'qty' => $qty, 'price' => self::r2($p['price']), 'taxable' => !empty($p['taxable']), 'total' => self::r2($p['price'] * $qty));
        } elseif ($kind === 'custom') {
          $price = isset($l['price']) && is_numeric($l['price']) ? (float) $l['price'] : -1;
          if ($price < 0 || $price > 100000) self::fail(400, 'Enter a price for the custom item');
          $name = self::str(isset($l['name']) ? $l['name'] : '', 'Item name', 80);
          $lines[] = array('kind' => 'custom', 'name' => $name !== '' ? $name : 'Custom item', 'qty' => $qty, 'price' => self::r2($price), 'taxable' => !isset($l['taxable']) || $l['taxable'] !== false, 'total' => self::r2($price * $qty));
        } else self::fail(400, 'Unknown item in the cart');
      }
      foreach ($prodNeed as $pid => $n) { $p = $products[$pidx[$pid]]; if (!empty($p['track']) && (int) $p['stock'] < $n && empty($b['allowNegative'])) self::fail(409, 'Only ' . max(0, (int) $p['stock']) . ' "' . $p['name'] . '" left in stock'); }
      foreach ($evNeed as $eid => $m) foreach ($m as $tid => $n) foreach ($events[$eid]['tiers'] as $t) if ($t['id'] === $tid && self::avail($events[$eid], $t) < $n) self::fail(409, 'Only ' . self::avail($events[$eid], $t) . ' "' . $t['name'] . '" tickets left for "' . $events[$eid]['title'] . '"');
      // money: discount on the whole sale, then tax on the taxable part (added on top)
      $subtotal = 0; $taxableSum = 0;
      foreach ($lines as $l) { $subtotal += $l['total']; if ($l['taxable']) $taxableSum += $l['total']; }
      $subtotal = self::r2($subtotal);
      $d = isset($b['discount']) && is_array($b['discount']) ? $b['discount'] : array();
      $dtype = isset($d['type']) && $d['type'] === 'percent' ? 'percent' : 'fixed';
      $dv = isset($d['value']) && is_numeric($d['value']) ? (float) $d['value'] : 0;
      if ($dv < 0) self::fail(400, 'The discount can\'t be negative');
      if ($dtype === 'percent' && $dv > 100) self::fail(400, 'A discount can\'t be more than 100%');
      $disc = min($subtotal, self::r2($dtype === 'percent' ? $subtotal * $dv / 100 : $dv));
      $ratio = $subtotal > 0 ? ($subtotal - $disc) / $subtotal : 0;
      $tax = self::r2($taxableSum * $ratio * $S['taxRate'] / 100);
      $total = self::r2($subtotal - $disc + $tax);
      if (!empty($b['__dry'])) {
        $c = isset($b['customer']) && is_array($b['customer']) ? $b['customer'] : array();
        $customer = array('name' => self::str(isset($c['name']) ? $c['name'] : '', 'Customer name', 80), 'email' => strtolower(self::str(isset($c['email']) ? $c['email'] : '', 'Email', 120)), 'phone' => self::str(isset($c['phone']) ? $c['phone'] : '', 'Phone', 30));
        if ($customer['email'] !== '' && !is_email($customer['email'])) self::fail(400, 'Enter a valid email address or leave it empty');
        return array('total' => $total, 'lines' => $lines, 'customer' => $customer);
      }
      $pays = array();
      foreach (array_slice(isset($b['payments']) && is_array($b['payments']) ? $b['payments'] : array(), 0, 4) as $pm) {
        if (!is_array($pm)) continue;
        $amt = self::r2(isset($pm['amount']) && is_numeric($pm['amount']) ? $pm['amount'] : 0);
        if ($amt <= 0) continue;
        $m = isset($pm['method']) ? (string) $pm['method'] : '';
        if (!in_array($m, self::$METHODS, true)) self::fail(400, 'Choose cash, card or other');
        $pays[] = array('method' => $m, 'amount' => $amt);
      }
      $paid = 0; $nonCash = 0; $cashIn = 0;
      foreach ($pays as $pm) { $paid += $pm['amount']; if ($pm['method'] === 'cash') $cashIn += $pm['amount']; else $nonCash += $pm['amount']; }
      $paid = self::r2($paid);
      if ($paid + 0.001 < $total) self::fail(400, self::money($total - $paid) . ' still to pay');
      if ($nonCash > $total + 0.001) self::fail(400, 'Card and other payments can\'t be more than the total');
      $change = self::r2($paid - $total);
      foreach ($pays as $i => $pm) if ($pm['method'] === 'cash') $pays[$i]['amount'] = self::r2($pm['amount'] - $change);
      $c = isset($b['customer']) && is_array($b['customer']) ? $b['customer'] : array();
      $customer = array('name' => self::str(isset($c['name']) ? $c['name'] : '', 'Customer name', 80), 'email' => strtolower(self::str(isset($c['email']) ? $c['email'] : '', 'Email', 120)), 'phone' => self::str(isset($c['phone']) ? $c['phone'] : '', 'Phone', 30));
      if ($customer['email'] !== '' && !is_email($customer['email'])) self::fail(400, 'Enter a valid email address or leave it empty');
      $sale = array('id' => TJ_Store::new_id('pos'), 'ownerId' => self::key($u), 'cashierId' => $u['id'], 'cashierName' => $u['name'], 'lines' => $lines, 'subtotal' => $subtotal,
        'discount' => array('type' => $dtype, 'value' => self::r2($dv), 'amount' => $disc), 'tax' => array('name' => $S['taxName'], 'rate' => $S['taxRate'], 'amount' => $tax), 'total' => $total,
        'payments' => $pays, 'cashTendered' => self::r2($cashIn), 'change' => $change, 'customer' => $customer, 'note' => self::str(isset($b['note']) ? $b['note'] : '', 'Note', 300),
        'orderIds' => array(), 'tickets' => array(), 'status' => 'completed', 'createdAt' => TJ_Store::now_iso());
      if ($card) $sale['card'] = $card;
      // issue tickets: one order per event
      $made = array();
      $posSeats = array();
      if ($evNeed && class_exists('TJ_Seating')) foreach ($evNeed as $eid => $m) {
        $tl = array();
        foreach ($lines as $l) if ($l['kind'] === 'ticket' && $l['eventId'] === $eid) for ($i = 0; $i < $l['qty']; $i++) $tl[] = $l['tierId'];
        $posSeats[$eid] = TJ_Seating::assign($events[$eid], $tl, array(), false);
      }
      if ($evNeed) {
        $used = array();
        foreach (TJ_Store::orders() as $o) foreach ($o['tickets'] as $t) $used[$t['code']] = 1;
        $methods = array(); foreach ($pays as $pm) $methods[] = $pm['method'];
        foreach ($evNeed as $eid => $m) {
          $ev = $events[$eid];
          $tickets = array(); $items = array();
          foreach ($lines as $l) {
            if ($l['kind'] !== 'ticket' || $l['eventId'] !== $eid) continue;
            foreach ($ev['tiers'] as $k => $t) if ($t['id'] === $l['tierId']) $ev['tiers'][$k]['sold'] = (int) $t['sold'] + $l['qty'];
            $each = self::r2($l['price'] * $ratio);
            for ($i = 0; $i < $l['qty']; $i++) {
              do { $code = 'TJ-' . strtoupper(bin2hex(random_bytes(4))); } while (isset($used[$code]));
              $used[$code] = 1;
              $sn = count($tickets);
              $tickets[] = array_merge(array('code' => $code, 'tierId' => $l['tierId'], 'tierName' => $l['name'], 'price' => $each, 'checkedIn' => false, 'holderName' => $customer['name'] !== '' ? $customer['name'] : 'Door sale'), !empty($posSeats[$eid][$sn]) ? $posSeats[$eid][$sn] : array());
            }
            $items[] = array('tierId' => $l['tierId'], 'tierName' => $l['name'], 'price' => $each, 'qty' => $l['qty']);
          }
          $sum = 0; foreach ($items as $it) $sum += $it['price'] * $it['qty'];
          $sum = self::r2($sum);
          $order = array('id' => TJ_Store::new_id('ord'), 'userId' => null, 'eventId' => $eid, 'pos' => true, 'posSaleId' => $sale['id'], 'comp' => false, 'issuedBy' => $u['name'], 'items' => $items, 'tickets' => $tickets,
            'buyerName' => $customer['name'] !== '' ? $customer['name'] : 'POS sale ' . self::ref($sale), 'buyerEmail' => $customer['email'], 'buyerPhone' => $customer['phone'], 'subtotal' => $sum, 'fees' => 0, 'total' => $sum,
            'cardLast4' => $card ? (string) $card['last4'] : '', 'cardBrand' => $card ? (string) $card['brand'] : '', 'cardHolder' => $card ? (string) $card['holder'] : '', 'cardFingerprint' => '', 'paymentMethod' => $methods ? implode('+', $methods) : 'cash', 'status' => 'paid', 'key' => bin2hex(random_bytes(12)), 'createdAt' => $sale['createdAt']);
          TJ_Store::save_event($ev);
          TJ_Store::save_order($order);
          $sale['orderIds'][] = $order['id'];
          foreach ($tickets as $t) $sale['tickets'][] = array('code' => $t['code'], 'eventId' => $eid, 'eventTitle' => $ev['title'], 'startsAt' => $ev['startsAt'], 'venue' => implode(', ', array_filter(array(isset($ev['venue']) ? $ev['venue'] : '', isset($ev['city']) ? $ev['city'] : ''))), 'tierName' => $t['tierName'], 'price' => $t['price']);
          $made[] = array($order, $ev);
        }
      }
      foreach ($prodNeed as $pid => $n) if (!empty($products[$pidx[$pid]]['track'])) { $products[$pidx[$pid]]['stock'] = (int) $products[$pidx[$pid]]['stock'] - $n; $products[$pidx[$pid]]['updatedAt'] = $sale['createdAt']; }
      if ($prodNeed) self::save_products($products);
      $all = self::sales(); $all[] = $sale; self::save_sales($all);
    } finally {
      foreach ($evLocks as $k) TJ_Store::unlock($k);
      TJ_Store::unlock($lock);
    }
    if ($customer['email'] !== '' && (!isset($b['emailTickets']) || $b['emailTickets'] !== false)) {
      foreach ($made as $m) { try { TJ_Notify::order_placed($m[0], $m[1], array('buyerOnly' => true, 'sms' => false)); } catch (Throwable $e) { error_log('[tj pos] email ' . $e->getMessage()); } }
    }
    return array('sale' => self::sale_out($sale), 'settings' => $S);
  }
  // ------------------------------------------------------------------ card checkout (WooCommerce)
  // Card → Complete sale: the sale is checked, then saved as a WooCommerce order (created_via "tj-pos") for the cashier.
  // The cashier types the customer's card on the store's secure "Pay for order" page (the store's own payment company).
  // When WooCommerce marks the order paid, the POS sale is made (tickets issued, stock taken) and linked to the order.
  public static function woo_hooks() {
    add_action('woocommerce_payment_complete', array(__CLASS__, 'woo_paid'), 20);
    add_action('woocommerce_order_status_processing', array(__CLASS__, 'woo_paid'), 20);
    add_action('woocommerce_order_status_completed', array(__CLASS__, 'woo_paid'), 20);
    add_action('woocommerce_thankyou', array(__CLASS__, 'woo_thanks'), 99);
    // the POS prints its own receipt and emails the tickets, so WooCommerce's customer emails are skipped for POS orders
    foreach (array('customer_processing_order', 'customer_completed_order', 'customer_on_hold_order') as $em) {
      add_filter('woocommerce_email_enabled_' . $em, function ($on, $order = null) { return ($order && is_a($order, 'WC_Order') && self::is_pos_order($order)) ? false : $on; }, 10, 2);
    }
  }
  public static function is_pos_order($order) { return $order && $order->get_meta('_tj_pos_req') !== ''; }
  private static function card_order($id, $u) {
    if (!function_exists('wc_get_order')) self::fail(404, 'Card payment not found');
    $order = wc_get_order((int) $id);
    if (!$order || !self::is_pos_order($order)) self::fail(404, 'Card payment not found');
    if ($u['role'] !== 'admin' && (int) $order->get_meta('_tj_pos_user') !== (int) $u['id']) self::fail(404, 'Card payment not found');
    return $order;
  }
  private static function card_state($order) {
    $sid = (string) $order->get_meta('_tj_pos_sale');
    $out = array('id' => $order->get_id(), 'total' => self::r2($order->get_total()), 'payUrl' => $order->get_checkout_payment_url());
    if ($sid !== '') {
      foreach (self::sales() as $s) if ($s['id'] === $sid) { $u = TJ_Store::user_by_id((int) $order->get_meta('_tj_pos_user')); return $out + array('status' => 'paid', 'sale' => self::sale_out($s), 'settings' => self::settings($u ? $u : array('id' => 0, 'role' => 'organizer'))); }
    }
    if ($order->get_meta('_tj_pos_err') !== '') return $out + array('status' => 'failed', 'error' => (string) $order->get_meta('_tj_pos_err'));
    if ($order->has_status(array('cancelled', 'refunded'))) return $out + array('status' => 'cancelled');
    // a declined card leaves the order "failed": WooCommerce lets you try again with another card
    return $out + array('status' => 'pending', 'declined' => $order->has_status('failed'));
  }
  public static function r_card($b) {
    $u = self::organizer();
    if (!class_exists('WooCommerce') || !function_exists('wc_create_order')) self::fail(409, 'Card payments need WooCommerce');
    $gw = WC()->payment_gateways() ? WC()->payment_gateways()->get_available_payment_gateways() : array();
    if (!$gw) self::fail(409, 'Card payments are not set up yet. Add a payment method in WooCommerce → Settings → Payments.');
    $b['__dry'] = true;
    $chk = self::make_sale($b, $u);
    $total = $chk['total'];
    if ($total <= 0) self::fail(400, 'Nothing to charge. Use Cash for a free sale.');
    $c = $chk['customer'];
    $name = $c['name'] !== '' ? $c['name'] : $u['name'];
    $parts = preg_split('/\s+/', trim($name), 2);
    $order = wc_create_order(array('customer_id' => (int) $u['id'], 'created_via' => 'tj-pos'));
    if (is_wp_error($order)) self::fail(500, 'Could not start the card payment');
    $n = 0; foreach ($chk['lines'] as $l) $n += $l['qty'];
    $fee = new WC_Order_Item_Fee();
    $fee->set_name('TicketJunkies POS sale (' . $n . ' item' . ($n === 1 ? '' : 's') . ')');
    $fee->set_amount($total); $fee->set_total($total); $fee->set_tax_status('none');
    $order->add_item($fee);
    $order->set_billing_first_name($parts[0]); $order->set_billing_last_name(isset($parts[1]) ? $parts[1] : '');
    $order->set_billing_email($c['email'] !== '' ? $c['email'] : (string) $u['email']);
    if ($c['phone'] !== '') $order->set_billing_phone($c['phone']);
    $order->calculate_totals(false);
    $keep = array('lines' => isset($b['lines']) ? $b['lines'] : array(), 'discount' => isset($b['discount']) ? $b['discount'] : array(), 'customer' => isset($b['customer']) ? $b['customer'] : array(),
      'emailTickets' => !isset($b['emailTickets']) || $b['emailTickets'] !== false, 'note' => isset($b['note']) ? (string) $b['note'] : '');
    $order->update_meta_data('_tj_pos_req', wp_json_encode($keep));
    $order->update_meta_data('_tj_pos_user', (int) $u['id']);
    $order->add_order_note('TicketJunkies POS card sale started by ' . $u['name'] . ' (' . self::money($total) . ').');
    $order->save();
    return array('id' => $order->get_id(), 'total' => self::r2($order->get_total()), 'payUrl' => $order->get_checkout_payment_url());
  }
  public static function r_card_get($b, $params) {
    $u = self::organizer();
    $order = self::card_order($params['id'], $u);
    if ($order->get_meta('_tj_pos_sale') === '' && ($order->is_paid() || $order->has_status(array('processing', 'completed')))) { self::woo_paid($order->get_id()); $order = wc_get_order($order->get_id()); }
    return self::card_state($order);
  }
  public static function r_card_cancel($b, $params) {
    $u = self::organizer();
    $order = self::card_order($params['id'], $u);
    if ($order->get_meta('_tj_pos_sale') !== '' || $order->is_paid()) { if ($order->get_meta('_tj_pos_sale') === '') self::woo_paid($order->get_id()); return self::card_state(wc_get_order($order->get_id())); }
    if (!$order->has_status('cancelled')) $order->update_status('cancelled', 'Cancelled at the TicketJunkies POS.');
    return array('id' => $order->get_id(), 'status' => 'cancelled');
  }
  /** WooCommerce says the POS card order is paid → make the POS sale (once). */
  public static function woo_paid($order_id) {
    if (!function_exists('wc_get_order')) return;
    $order = wc_get_order($order_id);
    if (!$order || !self::is_pos_order($order)) return;
    if (!$order->is_paid() && !$order->has_status(array('processing', 'completed'))) return;
    if ($order->get_meta('_tj_pos_sale') !== '' || $order->get_meta('_tj_pos_err') !== '') return;
    $lock = TJ_Store::lock('woo_pos_' . $order->get_id());
    $finish = false;
    try {
      $order = wc_get_order($order_id);
      if ($order->get_meta('_tj_pos_sale') !== '' || $order->get_meta('_tj_pos_err') !== '') return;
      $u = TJ_Store::user_by_id((int) $order->get_meta('_tj_pos_user'));
      $b = json_decode((string) $order->get_meta('_tj_pos_req'), true);
      if (!$u || !is_array($b)) { $order->update_meta_data('_tj_pos_err', 'the cashier account was not found'); $order->save(); return; }
      $total = self::r2($order->get_total());
      $b['payments'] = array(array('method' => 'card', 'amount' => $total));
      $b['allowNegative'] = true;
      $card = array('brand' => wp_strip_all_tags((string) $order->get_payment_method_title()), 'last4' => '', 'holder' => trim($order->get_billing_first_name() . ' ' . $order->get_billing_last_name()),
        'wcOrderId' => (int) $order->get_id(), 'transactionId' => (string) $order->get_transaction_id());
      try {
        $r = self::make_sale($b, $u, $card);
        $order->update_meta_data('_tj_pos_sale', $r['sale']['id']);
        $order->add_order_note('TicketJunkies POS sale ' . $r['sale']['ref'] . ' completed' . (count($r['sale']['tickets']) ? ' (' . count($r['sale']['tickets']) . ' tickets issued)' : '') . '.');
        if (abs($r['sale']['total'] - $total) > 0.009) $order->add_order_note('Note: the POS total is now ' . self::money($r['sale']['total']) . ' (prices changed while the card was being charged).');
        $finish = true;
      } catch (TJ_Fail $e) {
        $order->update_meta_data('_tj_pos_err', $e->getMessage());
        $order->add_order_note('TicketJunkies POS: the card was paid but the sale could not be finished: ' . $e->getMessage() . '. Please refund the customer.');
      }
      $order->save();
    } finally {
      TJ_Store::unlock($lock);
    }
    // nothing to ship: mark it completed
    if ($finish && $order->has_status('processing')) $order->update_status('completed', 'TicketJunkies POS sale (handed over in person).');
  }
  /** Thank-you page of a POS card order: straight back to the POS, which shows the receipt and tickets. */
  public static function woo_thanks($order_id) {
    $order = function_exists('wc_get_order') ? wc_get_order($order_id) : null;
    if (!$order || !self::is_pos_order($order)) return;
    self::woo_paid($order_id);
    $to = tj_route_url('#/pos?paid=' . (int) $order->get_id());
    echo '<div class="woocommerce-info tj-pos-back" style="margin:18px 0">✅ Card payment done. Going back to the POS for the receipt and tickets… <a href="' . esc_url($to) . '"><strong>Back to the POS</strong></a></div>';
    echo '<script>setTimeout(function(){location.href=' . wp_json_encode($to) . ';},1500);</script>';
  }
  public static function r_sales($b, $p, $req) {
    $u = self::organizer();
    $since = (float) $req->get_param('since'); $until = (float) $req->get_param('until');
    if (!$until) $until = (time() + 86400) * 1000;
    $list = array();
    foreach (self::sales() as $s) {
      if (!self::mine_sale($s, $u)) continue;
      $t = TJ_Store::ts_ms($s['createdAt']);
      if ($t >= $since && $t < $until) $list[] = $s;
    }
    $byMethod = array('cash' => 0, 'card' => 0, 'other' => 0);
    $sum = array('sales' => 0, 'refunded' => 0, 'gross' => 0, 'tax' => 0, 'discounts' => 0, 'refunds' => 0, 'tickets' => 0, 'products' => 0);
    $items = array();
    foreach ($list as $s) {
      if ($s['status'] !== 'completed') { $sum['refunded']++; $sum['refunds'] += $s['total']; continue; }
      $sum['sales']++; $sum['gross'] += $s['total']; $sum['tax'] += $s['tax']['amount']; $sum['discounts'] += $s['discount']['amount'];
      foreach ($s['payments'] as $pm) $byMethod[$pm['method']] = self::r2((isset($byMethod[$pm['method']]) ? $byMethod[$pm['method']] : 0) + $pm['amount']);
      foreach ($s['lines'] as $l) {
        if ($l['kind'] === 'ticket') $sum['tickets'] += $l['qty']; else $sum['products'] += $l['qty'];
        $k = $l['kind'] . ':' . (isset($l['productId']) ? $l['productId'] : (isset($l['tierId']) ? $l['tierId'] : $l['name']));
        if (!isset($items[$k])) $items[$k] = array('name' => $l['kind'] === 'ticket' ? '🎟️ ' . $l['name'] . ' · ' . $l['eventTitle'] : $l['name'], 'qty' => 0, 'total' => 0);
        $items[$k]['qty'] += $l['qty']; $items[$k]['total'] = self::r2($items[$k]['total'] + $l['total']);
      }
    }
    $items = array_values($items);
    usort($items, function ($a, $b) { return $b['total'] <=> $a['total']; });
    foreach (array('gross', 'tax', 'discounts', 'refunds') as $k) $sum[$k] = self::r2($sum[$k]);
    $sum['byMethod'] = $byMethod; $sum['top'] = array_slice($items, 0, 10);
    $out = array_map(array(__CLASS__, 'sale_out'), array_reverse(array_slice($list, -500)));
    return array('sales' => $out, 'summary' => $sum, 'settings' => self::settings($u), 'isAdmin' => $u['role'] === 'admin');
  }
  public static function r_refund($b, $params) {
    $u = self::organizer();
    $lock = TJ_Store::lock('pos');
    try {
      TJ_Store::flush_cache();
      $all = self::sales(); $found = -1;
      foreach ($all as $i => $s) if ($s['id'] === $params['id'] && self::mine_sale($s, $u)) $found = $i;
      if ($found < 0) self::fail(404, 'Sale not found');
      $s = $all[$found];
      if ($s['status'] === 'refunded') self::fail(409, 'This sale was already refunded');
      $orders = array();
      foreach (TJ_Store::orders() as $o) if (in_array($o['id'], $s['orderIds'], true)) $orders[] = $o;
      foreach ($orders as $o) foreach ($o['tickets'] as $t) if (!empty($t['checkedIn'])) self::fail(409, 'Some tickets from this sale were already scanned at the door, so it can\'t be refunded');
      foreach ($orders as $o) {
        if ($o['status'] === 'refunded') continue;
        $ev = TJ_Store::get_event($o['eventId']);
        if ($ev) {
          foreach ($o['items'] as $it) foreach ($ev['tiers'] as $k => $t) if ($t['id'] === $it['tierId']) $ev['tiers'][$k]['sold'] = max(0, (int) $t['sold'] - (int) $it['qty']);
          TJ_Store::save_event($ev);
        }
        $o['status'] = 'refunded'; $o['refundedAt'] = TJ_Store::now_iso();
        TJ_Store::save_order($o);
      }
      $restock = !isset($b['restock']) || $b['restock'] !== false;
      if ($restock) {
        $products = self::products(); $changed = false;
        foreach ($s['lines'] as $l) if ($l['kind'] === 'product') foreach ($products as $k => $p) if ($p['id'] === $l['productId'] && !empty($p['track'])) { $products[$k]['stock'] = (int) $p['stock'] + $l['qty']; $changed = true; }
        if ($changed) self::save_products($products);
      }
      $s['status'] = 'refunded'; $s['refundedAt'] = TJ_Store::now_iso(); $s['refundedBy'] = $u['name']; $s['refundNote'] = self::str(isset($b['note']) ? $b['note'] : '', 'Note', 300); $s['restocked'] = $restock;
      $all[$found] = $s;
      self::save_sales($all);
    } finally { TJ_Store::unlock($lock); }
    return array('sale' => self::sale_out($s));
  }
}
