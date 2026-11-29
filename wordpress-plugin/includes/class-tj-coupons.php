<?php
/**
 * Coupon codes for organizers and admins.
 * Each code is a real WooCommerce coupon (so it works in the Secure Checkout coupon box), tagged with
 *   _tj_owner (who made it), _tj_event (event id, or 'all' = every TicketJunkies event, admins only), _tj_batch.
 * A TicketJunkies coupon only ever discounts the tickets of its own event(s) — never other store products.
 * The discount comes off the ticket price; the TicketJunkies service fee stays.
 */
if (!defined('ABSPATH')) exit;

class TJ_Coupons {
  public static $TYPES = array('percent', 'fixed');

  public static function init() {
    add_filter('woocommerce_coupon_is_valid_for_product', array(__CLASS__, 'valid_for_product'), 20, 4);
    add_filter('woocommerce_coupon_is_valid', array(__CLASS__, 'valid'), 20, 2);
    add_action('rest_api_init', array(__CLASS__, 'routes'));
  }

  // ---------- checkout rules ----------
  private static function coupon_event($coupon) {
    $id = is_object($coupon) && method_exists($coupon, 'get_id') ? $coupon->get_id() : 0;
    return $id ? (string) get_post_meta($id, '_tj_event', true) : '';
  }
  public static function valid_for_product($valid, $product, $coupon, $values = array()) {
    $ev = self::coupon_event($coupon);
    if ($ev === '' || !is_object($product)) return $valid;
    $pid = $product->get_parent_id() ? $product->get_parent_id() : $product->get_id();
    if (!get_post_meta($pid, '_tj_tier_id', true)) return false;           // TicketJunkies coupons are for tickets only
    if ($ev === 'all') return true;
    return (string) get_post_meta($pid, '_tj_event_id', true) === $ev;    // …and only for their own event
  }
  public static function valid($valid, $coupon) {
    if (!$valid) return $valid;
    $ev = self::coupon_event($coupon);
    if ($ev === '' || $ev === 'all') return $valid;
    $e = TJ_Store::get_event($ev);
    if (!$e || $e['status'] === 'cancelled') throw new Exception(__('This coupon is no longer valid because its event was cancelled.', 'ticketjunkies'));
    if (!empty($e['endsAt']) && TJ_Store::ts_ms($e['endsAt']) < time() * 1000) throw new Exception(__('This coupon has expired because its event is over.', 'ticketjunkies'));
    return $valid;
  }

  // ---------- helpers ----------
  public static function norm($c) { return strtoupper(preg_replace('/\s+/', '', (string) $c)); }
  private static function random($prefix = '') {
    $abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $s = '';
    foreach (str_split(random_bytes(7)) as $b) $s .= $abc[ord($b) % strlen($abc)];
    return $prefix !== '' ? $prefix . '-' . $s : $s;
  }
  private static function taken($code) { return (bool) wc_get_coupon_id_by_code(wc_format_coupon_code($code)); }
  private static function gate() {
    if (!class_exists('WC_Coupon')) TJ_Rest::fail(503, 'Coupons need WooCommerce. Please make sure WooCommerce is active.');
    $u = TJ_Rest::current_user();
    if (!$u) TJ_Rest::fail(401, 'Please log in first');
    if ($u['role'] !== 'organizer' && $u['role'] !== 'admin') TJ_Rest::fail(403, 'Only organizer accounts can do this');
    return $u;
  }
  private static function state($c) {
    if (get_post_status($c->get_id()) !== 'publish') return 'disabled';
    $exp = $c->get_date_expires();
    if ($exp && $exp->getTimestamp() < time()) return 'expired';
    $lim = (int) $c->get_usage_limit();
    if ($lim && (int) $c->get_usage_count() >= $lim) return 'used up';
    $ev = (string) $c->get_meta('_tj_event');
    if ($ev !== 'all') { $e = TJ_Store::get_event($ev); if (!$e || $e['status'] === 'cancelled') return 'expired'; }
    return 'active';
  }
  private static function view($c) {
    $ev = (string) $c->get_meta('_tj_event');
    $e = $ev !== 'all' ? TJ_Store::get_event($ev) : null;
    $owner = TJ_Store::user_by_id((int) $c->get_meta('_tj_owner'));
    $exp = $c->get_date_expires();
    $created = $c->get_date_created();
    return array(
      'id' => (string) $c->get_id(), 'code' => self::norm($c->get_code()), 'eventId' => $ev, 'eventTitle' => $ev === 'all' ? 'All events' : ($e ? $e['title'] : 'Removed event'),
      'type' => $c->get_discount_type() === 'percent' ? 'percent' : 'fixed', 'amount' => (float) $c->get_amount(),
      'usageLimit' => (int) $c->get_usage_limit(), 'used' => (int) $c->get_usage_count(), 'expires' => $exp ? gmdate('c', $exp->getTimestamp()) : '',
      'active' => get_post_status($c->get_id()) === 'publish', 'state' => self::state($c), 'batchId' => (string) $c->get_meta('_tj_batch'), 'note' => (string) $c->get_description(),
      'createdAt' => $created ? gmdate('c', $created->getTimestamp()) : '', 'owner' => $owner ? ($owner['role'] === 'organizer' && $owner['organization'] !== '' ? $owner['organization'] : $owner['name']) : '',
      'link' => $e ? TJ_Notify::event_link($e) : TJ_Notify::site(),
    );
  }
  private static function query($u, $ids = null) {
    $args = array('post_type' => 'shop_coupon', 'post_status' => array('publish', 'draft'), 'posts_per_page' => 1000, 'orderby' => 'date', 'order' => 'DESC', 'fields' => 'ids',
      'meta_query' => array(array('key' => '_tj_event', 'compare' => 'EXISTS')));
    if ($u['role'] !== 'admin') $args['meta_query'][] = array('key' => '_tj_owner', 'value' => (string) $u['id']);
    if ($ids !== null) { $args['post__in'] = $ids ? array_map('intval', $ids) : array(0); }
    return get_posts($args);
  }

  // ---------- REST ----------
  public static function routes() {
    $r = function ($method, $path, $fn) {
      register_rest_route('tj/v1', $path, array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        $body = in_array($req->get_method(), array('POST', 'PUT'), true) ? $req->get_json_params() : array();
        try { $res = new WP_REST_Response(call_user_func(array('TJ_Coupons', $fn), $req, is_array($body) ? $body : array()), 200); }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj coupons] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    };
    $r('GET', '/coupons', 'r_list');
    $r('POST', '/coupons', 'r_create');
    $r('POST', '/coupons/update', 'r_update');
  }
  public static function r_list($req) {
    $u = self::gate();
    $now = time() * 1000; $evs = array();
    foreach (TJ_Store::events() as $e) {
      if ($u['role'] !== 'admin' && (int) $e['organizerId'] !== (int) $u['id']) continue;
      if ($e['status'] === 'cancelled') continue;
      $end = !empty($e['endsAt']) ? $e['endsAt'] : $e['startsAt'];
      $evs[] = array('id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt'], 'status' => $e['status'], 'upcoming' => TJ_Store::ts_ms($end) > $now);
    }
    usort($evs, function ($a, $b) { return strcmp($b['startsAt'], $a['startsAt']); });
    $list = array();
    foreach (self::query($u) as $id) { $c = new WC_Coupon($id); if ($c->get_id()) $list[] = self::view($c); }
    return array('coupons' => $list, 'events' => $evs, 'isAdmin' => $u['role'] === 'admin');
  }
  public static function r_create($req, $b) {
    $u = self::gate();
    $admin = $u['role'] === 'admin';
    $event_id = isset($b['eventId']) ? (string) $b['eventId'] : '';
    if ($event_id === 'all') { if (!$admin) TJ_Rest::fail(403, 'Only administrators can make coupons for every event'); }
    else {
      $e = TJ_Store::get_event($event_id);
      if (!$e || (!$admin && (int) $e['organizerId'] !== (int) $u['id'])) TJ_Rest::fail(400, 'Pick one of your events');
      if ($e['status'] === 'cancelled') TJ_Rest::fail(400, 'This event was cancelled');
      if (class_exists('TJ_Woo')) TJ_Woo::sync_event($e); // make sure its ticket products exist in the store
    }
    $type = isset($b['type']) && in_array($b['type'], self::$TYPES, true) ? $b['type'] : TJ_Rest::fail(400, 'Pick % off or $ off');
    $amount = isset($b['amount']) && is_numeric($b['amount']) ? round((float) $b['amount'], 2) : 0;
    if ($amount <= 0) TJ_Rest::fail(400, 'Enter the discount amount');
    if ($type === 'percent' && $amount > 100) TJ_Rest::fail(400, 'A percentage discount can be at most 100%');
    if ($type === 'fixed' && $amount > 10000) TJ_Rest::fail(400, 'The discount is too large');
    $limit = !isset($b['usageLimit']) || $b['usageLimit'] === '' || $b['usageLimit'] === null ? 0 : $b['usageLimit'];
    if (!is_numeric($limit) || (int) $limit != $limit || $limit < 0 || $limit > 100000) TJ_Rest::fail(400, 'Uses per code must be a whole number (0 = unlimited)');
    $limit = (int) $limit;
    $expires = 0;
    if (!empty($b['expires'])) { $expires = strtotime((string) $b['expires']); if (!$expires) TJ_Rest::fail(400, 'Pick a valid expiry date'); if ($expires < time()) TJ_Rest::fail(400, 'The expiry date has already passed'); }
    $note = substr(sanitize_text_field(isset($b['note']) ? (string) $b['note'] : ''), 0, 120);
    $batch = isset($b['mode']) && $b['mode'] === 'batch';
    $codes = array();
    if ($batch) {
      $n = isset($b['count']) ? $b['count'] : 0;
      if (!is_numeric($n) || (int) $n != $n || $n < 2 || $n > 500) TJ_Rest::fail(400, 'A batch can have 2 to 500 codes');
      $prefix = substr(preg_replace('/[^A-Z0-9]/', '', self::norm(isset($b['prefix']) ? $b['prefix'] : '')), 0, 12);
      $guard = 0;
      while (count($codes) < (int) $n && $guard++ < (int) $n * 5) { $c = self::random($prefix); if (!in_array($c, $codes, true) && !self::taken($c)) $codes[] = $c; }
    } else {
      $code = self::norm(isset($b['code']) ? $b['code'] : '');
      if ($code !== '') {
        if (!preg_match('/^[A-Z0-9-]{3,30}$/', $code)) TJ_Rest::fail(400, 'Codes can use letters, numbers and dashes (3 to 30 characters)');
        if (self::taken($code)) TJ_Rest::fail(409, 'The code "' . $code . '" is already taken. Try another one.');
      } else { do { $code = self::random(); } while (self::taken($code)); }
      $codes[] = $code;
    }
    if (!$admin && count(self::query($u)) + count($codes) > 2000) TJ_Rest::fail(400, 'You have too many coupons. Delete some old ones first.');
    if (function_exists('set_time_limit')) @set_time_limit(120);
    $batch_id = $batch ? TJ_Store::new_id('bat') : '';
    $made = array();
    wp_defer_term_counting(true);
    foreach ($codes as $code) {
      $c = new WC_Coupon();
      $c->set_code($code);
      $c->set_discount_type($type === 'percent' ? 'percent' : 'fixed_product');
      $c->set_amount($amount);
      $c->set_usage_limit($limit);
      if ($expires) $c->set_date_expires($expires);
      $c->set_description($note);
      $c->set_individual_use(true);
      $c->update_meta_data('_tj_owner', (string) $u['id']);
      $c->update_meta_data('_tj_event', $event_id);
      if ($batch_id) $c->update_meta_data('_tj_batch', $batch_id);
      $c->save();
      $made[] = self::view($c);
    }
    wp_defer_term_counting(false);
    return array('created' => $made, 'batchId' => $batch_id);
  }
  public static function r_update($req, $b) {
    $u = self::gate();
    $ids = isset($b['ids']) && is_array($b['ids']) ? array_values(array_filter(array_map('intval', $b['ids']))) : array();
    if (!$ids) TJ_Rest::fail(400, 'Pick at least one coupon');
    $found = self::query($u, $ids);
    if (!$found) TJ_Rest::fail(404, 'Coupon not found');
    $action = isset($b['action']) ? $b['action'] : '';
    if (!in_array($action, array('delete', 'disable', 'enable'), true)) TJ_Rest::fail(400, 'Unknown action');
    foreach ($found as $id) {
      if ($action === 'delete') { wp_delete_post($id, true); continue; }
      wp_update_post(array('ID' => $id, 'post_status' => $action === 'enable' ? 'publish' : 'draft'));
    }
    return array('changed' => count($found));
  }
}
