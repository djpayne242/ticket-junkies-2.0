<?php
/**
 * RSVP for events (same rules as rsvp.mjs on the stand-alone site).
 * Guests reply Yes / Maybe / No; Yes replies go on the event's door guest list.
 * Free: up to FREE replies per event. Unlimited RSVP: PRICE for DAYS days (user meta tj_rsvp_until), paid through the WooCommerce checkout.
 * Private events (status 'private') are invite only: the reply form needs the event's invite key.
 * Replies are stored per event in the option tj_rsvps_<eventId>.
 */
if (!defined('ABSPATH')) exit;

class TJ_Rsvp {
  const FREE = 20;
  const PRICE = 30;
  const DAYS = 30;
  const MAX_GUESTS = 10;
  public static $ASK = array('phone', 'dietary', 'accessibility', 'note');
  public static $ASK_DEFAULT = array('phone' => 'optional', 'dietary' => 'optional', 'accessibility' => 'optional', 'note' => 'optional');
  public static $CLOSED_TEXT = array(
    'off' => 'RSVP is turned off for this event.',
    'cancelled' => 'This event has been cancelled.',
    'ended' => 'This event has already ended.',
    'deadline' => 'RSVPs for this event are closed.',
    'full' => "This event isn't taking more RSVPs right now. Please contact the host.",
  );
  private static $adding = false;

  public static function init() {
    add_action('rest_api_init', array(__CLASS__, 'routes'));
    if (class_exists('WooCommerce') || function_exists('WC')) {
      add_filter('woocommerce_add_to_cart_validation', array(__CLASS__, 'block_direct_add'), 10, 2);
      add_action('woocommerce_before_calculate_totals', array(__CLASS__, 'cart_prices'), 26);
      add_filter('woocommerce_cart_item_quantity', array(__CLASS__, 'fixed_quantity'), 10, 3);
      add_filter('woocommerce_store_api_product_quantity_editable', array(__CLASS__, 'quantity_editable'), 10, 3);
      add_filter('woocommerce_get_item_data', array(__CLASS__, 'item_data'), 10, 2);
      add_action('woocommerce_checkout_create_order_line_item', array(__CLASS__, 'line_item_meta'), 10, 4);
      add_action('woocommerce_payment_complete', array(__CLASS__, 'fulfil'));
      add_action('woocommerce_order_status_processing', array(__CLASS__, 'fulfil'));
      add_action('woocommerce_order_status_completed', array(__CLASS__, 'fulfil'));
      add_filter('woocommerce_hidden_order_itemmeta', function ($keys) { $keys[] = '_tjr'; return $keys; });
    }
  }

  // ------------------------------------------------------------------ helpers
  private static function fail($s, $m) { TJ_Rest::fail($s, $m); }
  private static function g($a, $k, $d = null) { return is_array($a) && array_key_exists($k, $a) ? $a[$k] : $d; }
  private static function s($v, $max) {
    $v = is_scalar($v) ? (string) $v : '';
    $v = trim(preg_replace('/\s+/u', ' ', preg_replace('/[\x00-\x1F\x7F]/u', ' ', $v)));
    return function_exists('mb_substr') ? mb_substr($v, 0, $max + 1) : substr($v, 0, $max + 1);
  }
  private static function len($v) { return function_exists('mb_strlen') ? mb_strlen($v) : strlen($v); }
  private static function iso($ts) { return gmdate('Y-m-d\TH:i:s', (int) $ts) . '.000Z'; }
  private static function organizer() {
    $u = TJ_Rest::current_user();
    if (!$u) self::fail(401, 'Please log in first');
    if ($u['role'] !== 'organizer' && $u['role'] !== 'admin') self::fail(403, 'Only organizer accounts can do this');
    return $u;
  }
  private static function owned_event($u, $id) {
    $ev = TJ_Store::get_event((string) $id);
    if (!$ev || ((int) $ev['organizerId'] !== (int) $u['id'] && $u['role'] !== 'admin')) self::fail(404, 'Event not found');
    return $ev;
  }
  public static function load($event_id) { $l = get_option('tj_rsvps_' . $event_id, array()); return is_array($l) ? array_values($l) : array(); }
  private static function save($event_id, $list) { update_option('tj_rsvps_' . $event_id, array_values($list), false); }
  public static function delete_event($event_id) { delete_option('tj_rsvps_' . $event_id); }

  // ------------------------------------------------------------------ settings on the event
  /** Organizer's RSVP settings from the event form. Off → null. Keeps the invite key (never taken from the browser). */
  public static function clean_settings($v, $old, $end_ms) {
    if (!is_array($v) || empty($v['on'])) return null;
    $deadline = null;
    $d = self::g($v, 'deadline');
    if ($d !== null && trim((string) $d) !== '') {
      $ts = strtotime((string) $d);
      if ($ts === false) self::fail(400, 'The "RSVP by" date is not a valid date');
      if ($end_ms && $ts * 1000 > $end_ms) self::fail(400, 'The "RSVP by" date must be before the event ends');
      $deadline = self::iso($ts);
    }
    $mg = self::g($v, 'maxGuests');
    $max = ($mg === null || $mg === '') ? 0 : (is_numeric($mg) ? $mg + 0 : -1);
    if (!is_int($max) || $max < 0 || $max > self::MAX_GUESTS) self::fail(400, 'Extra guests per reply must be a whole number from 0 to ' . self::MAX_GUESTS);
    $src = is_array(self::g($v, 'ask')) ? $v['ask'] : array();
    $ask = array();
    foreach (self::$ASK as $k) $ask[$k] = in_array(self::g($src, $k), array('off', 'optional', 'required'), true) ? $src[$k] : self::$ASK_DEFAULT[$k];
    $key = is_array($old) && preg_match('/^[0-9a-f]{16}$/', (string) self::g($old, 'key', '')) ? $old['key'] : bin2hex(random_bytes(8));
    return array('on' => true, 'deadline' => $deadline, 'maxGuests' => $max, 'ask' => $ask, 'key' => $key);
  }
  public static function settings_out($r) {
    return array('deadline' => self::g($r, 'deadline') ? $r['deadline'] : null, 'maxGuests' => (int) self::g($r, 'maxGuests', 0), 'ask' => array_merge(self::$ASK_DEFAULT, is_array(self::g($r, 'ask')) ? $r['ask'] : array()));
  }
  public static function closed($ev) {
    $r = self::g($ev, 'rsvp');
    if (!is_array($r) || empty($r['on'])) return 'off';
    if ($ev['status'] === 'cancelled') return 'cancelled';
    $end = strtotime((string) (!empty($ev['endsAt']) ? $ev['endsAt'] : $ev['startsAt']));
    if ($end <= time()) return 'ended';
    if (!empty($r['deadline']) && strtotime($r['deadline']) <= time()) return 'deadline';
    return '';
  }
  public static function plan($u) {
    $admin = $u && $u['role'] === 'admin';
    $until = $u ? (string) get_user_meta((int) $u['id'], 'tj_rsvp_until', true) : '';
    $until = $until !== '' && strtotime($until) > time() ? $until : null;
    return array('free' => self::FREE, 'price' => self::PRICE, 'days' => self::DAYS, 'unlimited' => $admin || (bool) $until, 'until' => $until, 'admin' => (bool) $admin);
  }
  private static function owner($ev) { return TJ_Store::user_by_id((int) $ev['organizerId']); }
  private static function full($ev, $list = null) {
    if ($list === null) $list = self::load($ev['id']);
    $p = self::plan(self::owner($ev));
    return !$p['unlimited'] && count($list) >= self::FREE;
  }
  /** RSVP info on the event (TJ_Rest::public_event). The invite key only for the organizer. */
  public static function public_info($ev, $own) {
    $r = self::g($ev, 'rsvp');
    if (!is_array($r) || empty($r['on'])) return null;
    $list = self::load($ev['id']);
    $c = self::closed($ev);
    $out = array_merge(array('on' => true), self::settings_out($r), array('closed' => $c !== '' ? $c : (self::full($ev, $list) ? 'full' : '')));
    if ($own) { $out['key'] = $r['key']; $out['replies'] = count($list); }
    return $out;
  }

  // ------------------------------------------------------------------ the guest's reply
  public static function input($b, $cfg) {
    $b = is_array($b) ? $b : array();
    $ask = array_merge(self::$ASK_DEFAULT, is_array(self::g($cfg, 'ask')) ? $cfg['ask'] : array());
    $response = in_array(self::g($b, 'response'), array('yes', 'maybe', 'no'), true) ? $b['response'] : null;
    if (!$response) self::fail(400, 'Choose Yes, Maybe or No');
    $first = self::s(self::g($b, 'firstName'), 60); $last = self::s(self::g($b, 'lastName'), 60);
    if ($first === '') self::fail(400, 'First name is required');
    if ($last === '') self::fail(400, 'Last name is required');
    if (self::len($first) > 60 || self::len($last) > 60) self::fail(400, 'Names must be 60 characters or fewer');
    $email = strtolower(self::s(self::g($b, 'email'), 160));
    if ($email === '') self::fail(400, 'Email is required');
    if (strlen($email) > 160 || !preg_match('/^[^\s@<>"\']+@[^\s@<>"\']+\.[^\s@<>"\']+$/', $email) || !is_email($email)) self::fail(400, 'Enter a valid email address');
    $field = function ($key, $label, $max) use ($ask, $b) {
      if ($ask[$key] === 'off') return '';
      $v = self::s(self::g($b, $key), $max);
      if (self::len($v) > $max) self::fail(400, $label . ' must be ' . $max . ' characters or fewer');
      if ($v === '' && $ask[$key] === 'required') self::fail(400, $label . ' is required');
      return $v;
    };
    $phone = $field('phone', 'Phone number', 30);
    if ($phone !== '' && !preg_match('/^[+()\d\s.-]{7,30}$/', $phone)) self::fail(400, 'Enter a valid phone number');
    $coming = $response !== 'no';
    $max = (int) self::g($cfg, 'maxGuests', 0);
    $gv = self::g($b, 'guests');
    $guests = $coming ? (($gv === null || $gv === '') ? 0 : (is_numeric($gv) ? $gv + 0 : -1)) : 0;
    if (!is_int($guests) || $guests < 0) self::fail(400, 'Number of guests is not valid');
    if ($guests > $max) self::fail(400, $max ? 'You can bring up to ' . $max . ' guest' . ($max === 1 ? '' : 's') : 'This RSVP is just for you (no extra guests)');
    $raw = is_array(self::g($b, 'guestNames')) ? array_values($b['guestNames']) : array();
    $names = array();
    for ($i = 0; $i < $guests; $i++) {
      $n = self::s(isset($raw[$i]) ? $raw[$i] : '', 80);
      if ($n === '') self::fail(400, 'Enter the name of guest ' . ($i + 1));
      if (self::len($n) > 80) self::fail(400, 'Guest ' . ($i + 1) . "'s name must be 80 characters or fewer");
      $names[] = $n;
    }
    $dietary = $coming ? $field('dietary', 'Dietary needs', 200) : '';
    $access = $coming ? $field('accessibility', 'Accessibility needs', 200) : '';
    $note = $field('note', 'Note to the host', 500);
    return array('response' => $response, 'firstName' => $first, 'lastName' => $last, 'email' => $email, 'phone' => $phone, 'guests' => $guests, 'guestNames' => $names, 'dietary' => $dietary, 'accessibility' => $access, 'note' => $note);
  }
  private static function out($r, $guests) {
    $in = false;
    if (!empty($r['guestId'])) foreach ($guests as $g) if ($g['id'] === $r['guestId'] && !empty($g['checkedIn'])) { $in = true; break; }
    return array('id' => $r['id'], 'response' => $r['response'], 'firstName' => $r['firstName'], 'lastName' => $r['lastName'], 'email' => $r['email'], 'phone' => (string) self::g($r, 'phone', ''),
      'guests' => (int) self::g($r, 'guests', 0), 'guestNames' => is_array(self::g($r, 'guestNames')) ? $r['guestNames'] : array(), 'dietary' => (string) self::g($r, 'dietary', ''), 'accessibility' => (string) self::g($r, 'accessibility', ''),
      'note' => (string) self::g($r, 'note', ''), 'createdAt' => $r['createdAt'], 'updatedAt' => self::g($r, 'updatedAt') ? $r['updatedAt'] : $r['createdAt'], 'checkedIn' => $in);
  }
  private static function event_out($ev) {
    $o = self::owner($ev);
    return array('id' => $ev['id'], 'title' => $ev['title'], 'description' => (string) self::g($ev, 'description', ''), 'category' => (string) self::g($ev, 'category', ''), 'startsAt' => $ev['startsAt'], 'endsAt' => $ev['endsAt'],
      'venue' => (string) $ev['venue'], 'address' => (string) self::g($ev, 'address', ''), 'city' => (string) self::g($ev, 'city', ''), 'format' => self::g($ev, 'format') === 'virtual' ? 'virtual' : 'in_person',
      'imageUrl' => (string) self::g($ev, 'imageUrl', ''), 'status' => $ev['status'], 'url' => class_exists('TJ_Permalinks') ? TJ_Permalinks::url($ev) : '',
      'organizer' => !empty($ev['organizerName']) ? $ev['organizerName'] : ($o ? ($o['organization'] ? $o['organization'] : $o['name']) : ''));
  }
  // Who may open the reply form: published events; private ones only with the invite link; drafts only the organizer.
  private static function event_for($id, $k) {
    $ev = TJ_Store::get_event((string) $id);
    $v = TJ_Rest::current_user();
    $own = $ev && $v && ((int) $v['id'] === (int) $ev['organizerId'] || $v['role'] === 'admin');
    if (!$ev || !is_array(self::g($ev, 'rsvp')) || empty($ev['rsvp']['on'])) self::fail(404, 'RSVP not found');
    if ($ev['status'] === 'draft' && !$own) self::fail(404, 'RSVP not found');
    if ($ev['status'] === 'private' && !$own) {
      $k = is_string($k) ? $k : '';
      if ($k === '' || !hash_equals((string) $ev['rsvp']['key'], $k)) self::fail(404, 'This RSVP is by invitation only. Please use the link the host sent you.');
    }
    return $ev;
  }
  // Yes → on the door guest list (with extra guests); Maybe / No → taken off it (unless already checked in).
  private static function guest_sync($ev, &$r) {
    $gl = TJ_Rest::guests_load($ev['id']);
    $gi = -1;
    if (!empty($r['guestId'])) foreach ($gl as $i => $g) if ($g['id'] === $r['guestId']) { $gi = $i; break; }
    if ($r['response'] === 'yes') {
      $note = implode(' · ', array_filter(array('RSVP', $r['dietary'] !== '' ? 'Diet: ' . $r['dietary'] : '', $r['accessibility'] !== '' ? 'Access: ' . $r['accessibility'] : ''), 'strlen'));
      $note = function_exists('mb_substr') ? mb_substr($note, 0, 120) : substr($note, 0, 120);
      $name = trim($r['firstName'] . ' ' . $r['lastName']);
      $fields = array('name' => function_exists('mb_substr') ? mb_substr($name, 0, 80) : substr($name, 0, 80), 'email' => $r['email'], 'note' => $note, 'plus' => min(20, (int) $r['guests']));
      if ($gi >= 0) $gl[$gi] = array_merge($gl[$gi], $fields);
      else {
        $g = array_merge(array('id' => 'gst_' . bin2hex(random_bytes(8))), $fields, array('addedAt' => TJ_Store::now_iso(), 'addedBy' => 'RSVP', 'checkedIn' => false, 'checkedInAt' => null, 'rsvpId' => $r['id']));
        $gl[] = $g; $r['guestId'] = $g['id'];
      }
    } elseif ($gi >= 0 && empty($gl[$gi]['checkedIn'])) { array_splice($gl, $gi, 1); $r['guestId'] = null; }
    TJ_Rest::guests_save($ev['id'], $gl);
  }
  private static function link($ev) {
    return rtrim(TJ_Notify::site(), '/') . '/#/rsvp/' . $ev['id'] . ($ev['status'] === 'private' ? '/' . $ev['rsvp']['key'] : '');
  }
  private static function ev_rows($ev) {
    return array(array('Event', '<strong>' . TJ_Notify::h($ev['title']) . '</strong>'), array('When', TJ_Notify::h(TJ_Notify::when($ev['startsAt']))),
      array('Where', TJ_Notify::h(implode(', ', array_filter(array($ev['venue'], (string) self::g($ev, 'address', ''), (string) self::g($ev, 'city', '')), 'strlen')))));
  }
  private static function reply_mail($ev, $r, $updated) {
    $word = array('yes' => "Yes, I'll be there", 'maybe' => 'Maybe', 'no' => "No, I can't make it");
    $h = 'TJ_Notify::h';
    $heading = $r['response'] === 'yes' ? "You're on the list! 🎉" : ($r['response'] === 'maybe' ? 'Thanks — we noted you as a maybe' : 'Thanks for letting us know');
    $rows = array_merge(self::ev_rows($ev), array(array('Your reply', '<strong>' . $h($word[$r['response']]) . '</strong>'), array('Name', $h($r['firstName'] . ' ' . $r['lastName']))));
    if ($r['guests']) $rows[] = array('Guests', $h(implode(', ', $r['guestNames'])));
    if ($r['dietary'] !== '') $rows[] = array('Dietary needs', $h($r['dietary']));
    if ($r['accessibility'] !== '') $rows[] = array('Accessibility', $h($r['accessibility']));
    if ($r['note'] !== '') $rows[] = array('Note to host', $h($r['note']));
    $lead = $r['response'] === 'yes' ? "You're on the guest list" . ($r['guests'] ? ' with ' . $r['guests'] . ' guest' . ($r['guests'] === 1 ? '' : 's') : '') . '. Just give your name at the door.' : 'Your reply was saved. You can change it any time before the RSVP closes.';
    TJ_Notify::mail($r['email'], 'RSVP ' . ($updated ? 'updated' : 'received') . ': ' . $ev['title'], array(
      'tag' => 'rsvp.reply', 'heading' => $heading,
      'preheader' => $r['response'] === 'yes' ? "You're on the guest list for " . $ev['title'] . '. Just give your name at the door.' : 'Your reply for ' . $ev['title'] . ' was saved.',
      'body' => '<p>Hi ' . $h($r['firstName']) . ',</p><p>' . $h($lead) . '</p>' . TJ_Notify::detail_table($rows),
      'cta' => array('label' => 'Change my RSVP', 'url' => self::link($ev)),
    ));
  }
  private static function limit_mail($ev, $u) {
    if (!$u || empty($u['email'])) return;
    TJ_Notify::mail($u['email'], 'RSVP limit reached: ' . $ev['title'], array(
      'tag' => 'organizer.rsvpLimit', 'heading' => self::FREE . ' free RSVPs used',
      'preheader' => '"' . $ev['title'] . '" has ' . self::FREE . ' RSVP replies, the most on the free plan.',
      'body' => '<p>"' . TJ_Notify::h($ev['title']) . '" now has ' . self::FREE . ' RSVP replies, the most the free plan allows per event. New guests can\'t RSVP until you get <strong>Unlimited RSVP</strong> ($' . number_format(self::PRICE, 2) . ' for ' . self::DAYS . ' days, every event).</p>',
      'cta' => array('label' => 'Get Unlimited RSVP', 'url' => rtrim(TJ_Notify::site(), '/') . '/#/rsvps/' . $ev['id']),
    ));
  }

  // ------------------------------------------------------------------ REST
  public static function routes() {
    $r = function ($path, $method, $fn) {
      register_rest_route('tj/v1', $path, array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        try {
          $body = in_array($req->get_method(), array('POST', 'PUT'), true) ? $req->get_json_params() : array();
          $res = new WP_REST_Response(call_user_func(array('TJ_Rsvp', $fn), is_array($body) ? $body : array(), $req->get_url_params(), $req), 200);
        }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj rsvp] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    };
    $r('/rsvp/(?P<id>evt_[0-9a-f]+)', 'GET', 'r_form');
    $r('/rsvp/(?P<id>evt_[0-9a-f]+)', 'POST', 'r_reply');
    $r('/organizer/events/(?P<id>evt_[0-9a-f]+)/rsvps', 'GET', 'r_list');
    $r('/organizer/events/(?P<id>evt_[0-9a-f]+)/rsvps/(?P<rid>rsv_[0-9a-f]+)', 'DELETE', 'r_delete');
    $r('/organizer/rsvp-plan', 'GET', 'r_plan');
    $r('/organizer/rsvp-plan', 'POST', 'r_plan_buy');
  }
  public static function r_form($b, $p, $req) {
    $ev = self::event_for($p['id'], $req->get_param('k'));
    $c = self::closed($ev);
    return array('event' => self::event_out($ev), 'rsvp' => array_merge(self::settings_out($ev['rsvp']), array('closed' => $c !== '' ? $c : (self::full($ev) ? 'full' : ''), 'private' => $ev['status'] === 'private')));
  }
  public static function r_reply($b, $p) {
    TJ_Rest::rate_limit('rsvp', 20, 600);
    $ev = self::event_for($p['id'], self::g($b, 'k'));
    $c = self::closed($ev);
    if ($c !== '') self::fail(409, self::$CLOSED_TEXT[$c]);
    $data = self::input($b, $ev['rsvp']);
    $lock = TJ_Store::lock('rsvp_' . $ev['id']);
    try {
      $list = self::load($ev['id']);
      $i = -1;
      foreach ($list as $k => $x) if ($x['email'] === $data['email']) { $i = $k; break; }
      $updated = $i >= 0;
      if (!$updated) {
        if (self::full($ev, $list)) self::fail(409, self::$CLOSED_TEXT['full']);
        $list[] = array('id' => 'rsv_' . bin2hex(random_bytes(8)), 'eventId' => $ev['id'], 'createdAt' => TJ_Store::now_iso(), 'guestId' => null);
        $i = count($list) - 1;
      }
      $list[$i] = array_merge($list[$i], $data, array('updatedAt' => TJ_Store::now_iso()));
      $r = $list[$i];
      self::guest_sync($ev, $r);
      $list[$i] = $r;
      self::save($ev['id'], $list);
      $count = count($list);
    } finally { TJ_Store::unlock($lock); }
    self::reply_mail($ev, $r, $updated);
    $owner = self::owner($ev);
    if (!$updated && $count === self::FREE) { $pl = self::plan($owner); if (!$pl['unlimited']) self::limit_mail($ev, $owner); }
    return array('rsvp' => self::out($r, TJ_Rest::guests_load($ev['id'])), 'updated' => $updated);
  }
  public static function r_list($b, $p) {
    $u = self::organizer();
    $ev = self::owned_event($u, $p['id']);
    $gl = TJ_Rest::guests_load($ev['id']);
    $list = self::load($ev['id']);
    usort($list, function ($a, $c) { return strcmp((string) $c['createdAt'], (string) $a['createdAt']); });
    $out = array(); $counts = array('total' => 0, 'yes' => 0, 'maybe' => 0, 'no' => 0, 'people' => 0, 'maybePeople' => 0);
    foreach ($list as $r) {
      $o = self::out($r, $gl); $out[] = $o;
      $counts['total']++; $counts[$o['response']]++;
      if ($o['response'] === 'yes') $counts['people'] += 1 + $o['guests'];
      if ($o['response'] === 'maybe') $counts['maybePeople'] += 1 + $o['guests'];
    }
    $owner = self::owner($ev);
    return array('event' => array_merge(self::event_out($ev), array('rsvp' => self::public_info($ev, true))), 'rsvps' => $out, 'counts' => $counts, 'plan' => self::plan($owner), 'mine' => $owner && (int) $owner['id'] === (int) $u['id']);
  }
  public static function r_delete($b, $p) {
    $u = self::organizer();
    $ev = self::owned_event($u, $p['id']);
    $lock = TJ_Store::lock('rsvp_' . $ev['id']);
    try {
      $list = self::load($ev['id']);
      $i = -1;
      foreach ($list as $k => $x) if ($x['id'] === $p['rid']) { $i = $k; break; }
      if ($i < 0) self::fail(404, 'That reply was not found');
      $r = $list[$i];
      if (!empty($r['guestId'])) {
        $gl = TJ_Rest::guests_load($ev['id']);
        foreach ($gl as $gi => $g) if ($g['id'] === $r['guestId'] && empty($g['checkedIn'])) { array_splice($gl, $gi, 1); TJ_Rest::guests_save($ev['id'], $gl); break; }
      }
      array_splice($list, $i, 1);
      self::save($ev['id'], $list);
    } finally { TJ_Store::unlock($lock); }
    return array('ok' => true);
  }
  public static function r_plan($b) {
    $u = self::organizer();
    $all = get_option('tj_rsvp_passes', array());
    $mine = array();
    foreach (is_array($all) ? array_reverse($all) : array() as $x) if ((int) $x['userId'] === (int) $u['id'] && count($mine) < 10) $mine[] = $x;
    return array('plan' => self::plan($u), 'payments' => $mine);
  }
  /** Unlimited RSVP pass → WooCommerce checkout (the pass starts when the payment is confirmed). */
  public static function r_plan_buy($b) {
    $u = self::organizer();
    if ($u['role'] === 'admin') self::fail(400, 'Administrators already have unlimited RSVP');
    if (!(class_exists('TJ_Woo') && TJ_Woo::active())) self::fail(400, 'Online payment is not available right now. Please contact TicketJunkies.');
    $pid = self::product_id();
    if (!$pid) self::fail(500, 'The Unlimited RSVP product could not be set up in the store');
    if (function_exists('wc_load_cart') && (!WC()->cart || !WC()->session)) wc_load_cart();
    if (!WC()->cart) self::fail(500, 'The store cart is unavailable');
    if (WC()->session && method_exists(WC()->session, 'set_customer_session_cookie')) WC()->session->set_customer_session_cookie(true);
    foreach (WC()->cart->get_cart() as $key => $item) if (isset($item['tjr'])) WC()->cart->remove_cart_item($key);
    self::$adding = true;
    try { $key = WC()->cart->add_to_cart($pid, 1, 0, array(), array('tjr' => array('userId' => (int) $u['id'], 'days' => self::DAYS, 'total' => (float) self::PRICE))); }
    finally { self::$adding = false; }
    if (!$key) self::fail(500, 'Unlimited RSVP could not be added to the cart');
    WC()->cart->calculate_totals();
    WC()->cart->set_session();
    if (method_exists(WC()->cart, 'maybe_set_cart_cookies')) WC()->cart->maybe_set_cart_cookies();
    if (WC()->session && method_exists(WC()->session, 'save_data')) WC()->session->save_data();
    if (WC()->customer) {
      $parts = explode(' ', trim((string) $u['name']), 2);
      if (!WC()->customer->get_billing_first_name()) WC()->customer->set_billing_first_name($parts[0]);
      if (!WC()->customer->get_billing_last_name() && isset($parts[1])) WC()->customer->set_billing_last_name($parts[1]);
      if (!WC()->customer->get_billing_email()) WC()->customer->set_billing_email($u['email']);
      WC()->customer->save();
    }
    if (method_exists('TJ_Woo', 'ensure_checkout_page')) TJ_Woo::ensure_checkout_page();
    return array('url' => wc_get_checkout_url());
  }

  // ------------------------------------------------------------------ WooCommerce
  /** One hidden virtual product "Unlimited RSVP (30 days)". */
  public static function product_id() {
    if (!class_exists('WC_Product_Simple')) return 0;
    $pid = (int) get_option('tj_rsvp_product', 0);
    $p = $pid ? wc_get_product($pid) : null;
    if ($p && $p->get_status() !== 'trash') return $pid;
    $p = new WC_Product_Simple();
    $p->set_name('Unlimited RSVP (' . self::DAYS . ' days)');
    $p->set_regular_price((string) self::PRICE);
    $p->set_virtual(true);
    $p->set_catalog_visibility('hidden');
    $p->set_tax_status('none');
    $p->set_manage_stock(false);
    $p->set_stock_status('instock');
    $p->set_reviews_allowed(false);
    $p->set_sold_individually(true);
    $p->set_status('publish');
    $p->set_description('TicketJunkies Unlimited RSVP: unlimited RSVP replies on all your events for ' . self::DAYS . ' days. Bought from RSVPs in the organizer dashboard.');
    $p->update_meta_data('_tj_rsvp', 1);
    $pid = (int) $p->save();
    update_option('tj_rsvp_product', $pid, false);
    return $pid;
  }
  public static function block_direct_add($ok, $product_id) {
    if (self::$adding) return $ok;
    if (get_post_meta($product_id, '_tj_rsvp', true)) { wc_add_notice('Get Unlimited RSVP from RSVPs in your organizer dashboard.', 'error'); return false; }
    return $ok;
  }
  public static function cart_prices($cart) {
    if (!is_object($cart) || !method_exists($cart, 'get_cart')) return;
    foreach ($cart->get_cart() as $item) if (isset($item['tjr']) && isset($item['data']) && is_object($item['data'])) {
      $item['data']->set_price((float) self::PRICE);
      $item['data']->set_name('Unlimited RSVP (' . self::DAYS . ' days)');
    }
  }
  public static function fixed_quantity($html, $key, $item) { return isset($item['tjr']) ? sprintf('1 <input type="hidden" name="cart[%s][qty]" value="1" />', esc_attr($key)) : $html; }
  public static function quantity_editable($editable, $product = null, $item = null) { return is_array($item) && isset($item['tjr']) ? false : $editable; }
  public static function item_data($data, $item) {
    if (!isset($item['tjr'])) return $data;
    $data[] = array('key' => 'Plan', 'value' => 'Unlimited RSVP replies on all your events for ' . self::DAYS . ' days');
    return $data;
  }
  public static function line_item_meta($item, $key, $values, $order) {
    if (!isset($values['tjr'])) return;
    $item->add_meta_data('_tjr', $values['tjr'], true);
    $item->add_meta_data('Plan', 'Unlimited RSVP · ' . self::DAYS . ' days', true);
  }
  /** Payment confirmed → add DAYS days of Unlimited RSVP to the organizer (once per order line). */
  public static function fulfil($order_id) {
    $order = function_exists('wc_get_order') ? wc_get_order($order_id) : null;
    if (!$order) return;
    if (!$order->is_paid() && !in_array($order->get_status(), array('processing', 'completed'), true)) return;
    foreach ($order->get_items() as $item_id => $it) {
      $tjr = $it->get_meta('_tjr');
      if (!is_array($tjr) || empty($tjr['userId']) || $it->get_meta('_tjr_done')) continue;
      $uid = (int) $tjr['userId'];
      $days = max(1, (int) (isset($tjr['days']) ? $tjr['days'] : self::DAYS));
      $cur = (string) get_user_meta($uid, 'tj_rsvp_until', true);
      $from = max(time(), $cur !== '' ? (int) strtotime($cur) : 0);
      $until = self::iso($from + $days * 86400);
      update_user_meta($uid, 'tj_rsvp_until', $until);
      $it->add_meta_data('_tjr_done', $until, true);
      $it->save();
      $all = get_option('tj_rsvp_passes', array());
      $all = is_array($all) ? $all : array();
      $all[] = array('id' => 'rsp_' . bin2hex(random_bytes(8)), 'userId' => $uid, 'amount' => (float) $it->get_total(), 'days' => $days, 'paidAt' => TJ_Store::now_iso(), 'until' => $until, 'wcOrderId' => (int) $order->get_id());
      update_option('tj_rsvp_passes', array_slice($all, -500), false);
      $order->add_order_note('TicketJunkies Unlimited RSVP: on until ' . $until . '.');
      $u = TJ_Store::user_by_id($uid);
      if ($u && !empty($u['email'])) TJ_Notify::mail($u['email'], 'Unlimited RSVP is on', array(
        'tag' => 'organizer.rsvpPlan', 'heading' => 'Unlimited RSVP is on ♾️', 'preheader' => 'Your events take unlimited RSVPs until ' . TJ_Notify::when($until) . '.',
        'body' => '<p>Thanks! Your events now take unlimited RSVP replies until <strong>' . TJ_Notify::h(TJ_Notify::when($until)) . '</strong>.</p>' . TJ_Notify::detail_table(array(array('Plan', 'Unlimited RSVP · ' . $days . ' days'), array('Paid', '<strong>$' . number_format((float) $it->get_total(), 2) . '</strong> (order #' . $order->get_id() . ')'), array('Good until', TJ_Notify::h(TJ_Notify::when($until))))) . "<p>Unlimited RSVP doesn't renew by itself. Buy it again before it ends to keep going.</p>",
        'cta' => array('label' => 'Open My Events', 'url' => rtrim(TJ_Notify::site(), '/') . '/#/dashboard'),
      ));
    }
  }
}
