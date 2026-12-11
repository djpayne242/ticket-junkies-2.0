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
    'capacity' => 'Sorry, this event is full.',
    'nochange' => "You've already replied to this RSVP. Please contact the host if you need to change it.",
  );
  private static $adding = false;
  public static $GROUPS = array('all', 'yes', 'maybe', 'no', 'waitlist');

  // ------------------------------------------------------------------ v3.0.10: Admin → RSVP settings (option tj_rsvp_settings)
  // Same keys and defaults as RSVP_GLOBAL_DEFAULT in rsvp.mjs. The defaults keep the old behaviour.
  public static $G_DEFAULT = array('on' => true, 'answerMaybe' => true, 'answerNo' => true, 'plusOnes' => true, 'maxPlusOnes' => 10, 'defaultMaxGuests' => 0, 'defaultCapacity' => 0,
    'waitlist' => false, 'deadlineHours' => 0, 'allowChange' => true, 'requirePhone' => false, 'customQuestion' => false, 'reminder' => false, 'reminderHours' => 24, 'reminderSms' => true,
    'messaging' => true, 'messageLimit' => 3, 'messageSms' => true, 'planOn' => true, 'freeReplies' => 20, 'price' => 30, 'days' => 30, 'flyerLook' => 'fill');
  // v3.0.11: how the flyer shows on the guest RSVP page (same as RSVP_LOOKS in rsvp.mjs). fill = whole flyer fills the area in its own shape.
  public static $LOOKS = array('fill', 'whole', 'banner', 'side', 'hidden'); // only banner trims the flyer
  private static function look_ok($v) { return is_string($v) && in_array($v, self::$LOOKS, true); }
  private static $G_BOOL = array('on', 'answerMaybe', 'answerNo', 'plusOnes', 'waitlist', 'allowChange', 'requirePhone', 'customQuestion', 'reminder', 'reminderSms', 'messaging', 'messageSms', 'planOn');
  private static $G_NUM = array(array('maxPlusOnes', 0, 10, 'Most extra guests per reply'), array('defaultMaxGuests', 0, 10, 'Extra guests for new RSVPs'), array('defaultCapacity', 0, 100000, 'Guest limit for new RSVPs'),
    array('deadlineHours', 0, 720, 'Close RSVPs before the start (hours)'), array('reminderHours', 1, 336, 'Reminder (hours before the start)'), array('messageLimit', 1, 50, 'Updates per event per day'),
    array('freeReplies', 1, 100000, 'Free replies per event'), array('days', 1, 365, 'Unlimited RSVP days'));
  private static $cfg_cache = null;
  public static function clean_global($v, $old, $strict = true) {
    $base = array_merge(self::$G_DEFAULT, is_array($old) ? $old : array());
    $v = is_array($v) ? $v : array();
    $out = array();
    foreach (self::$G_BOOL as $k) $out[$k] = array_key_exists($k, $v) ? (bool) $v[$k] : (bool) $base[$k];
    foreach (self::$G_NUM as $n) {
      list($k, $min, $max, $label) = $n;
      $has = array_key_exists($k, $v);
      $raw = $has ? $v[$k] : $base[$k];
      $ok = is_numeric($raw) && (float) $raw == (int) $raw && (int) $raw >= $min && (int) $raw <= $max;
      if (!$ok) { if (!$has || !$strict) { $out[$k] = self::$G_DEFAULT[$k]; continue; } self::fail(400, $label . ' must be a whole number from ' . $min . ' to ' . $max); }
      $out[$k] = (int) $raw;
    }
    $hasP = array_key_exists('price', $v);
    $p = $hasP ? $v['price'] : $base['price'];
    if (!is_numeric($p) || (float) $p < 0 || (float) $p > 10000) { if ($strict && $hasP) self::fail(400, 'Unlimited RSVP price must be from $0 to $10,000'); $p = self::$G_DEFAULT['price']; }
    $out['price'] = round((float) $p, 2);
    if ($out['defaultMaxGuests'] > $out['maxPlusOnes']) $out['defaultMaxGuests'] = $out['maxPlusOnes'];
    $hasL = array_key_exists('flyerLook', $v);
    $lk = $hasL ? $v['flyerLook'] : self::g($base, 'flyerLook', 'fill');
    if (!self::look_ok($lk)) { if ($strict && $hasL) self::fail(400, 'Choose a flyer look'); $lk = 'fill'; }
    $out['flyerLook'] = $lk;
    return $out;
  }
  public static function cfg() {
    if (self::$cfg_cache === null) {
      $o = get_option('tj_rsvp_settings', array());
      if (is_string($o) && $o !== '') $o = json_decode($o, true);
      self::$cfg_cache = self::clean_global(array(), is_array($o) ? $o : array(), false);
    }
    return self::$cfg_cache;
  }
  private static function save_cfg($g) { update_option('tj_rsvp_settings', wp_json_encode($g), false); self::$cfg_cache = null; }
  public static function answers($g = null) { $g = $g ? $g : self::cfg(); $a = array('yes'); if ($g['answerMaybe']) $a[] = 'maybe'; if ($g['answerNo']) $a[] = 'no'; return $a; }
  private static function guest_cap($g = null) { $g = $g ? $g : self::cfg(); return $g['plusOnes'] ? (int) $g['maxPlusOnes'] : 0; }
  /** What the browser needs (META.rsvp). */
  public static function meta() {
    $g = self::cfg();
    return array('on' => $g['on'], 'answers' => self::answers($g), 'plusOnes' => $g['plusOnes'], 'maxPlusOnes' => self::guest_cap($g), 'defaultMaxGuests' => $g['plusOnes'] ? min($g['defaultMaxGuests'], $g['maxPlusOnes']) : 0,
      'defaultCapacity' => $g['defaultCapacity'], 'waitlist' => $g['waitlist'], 'deadlineHours' => $g['deadlineHours'], 'allowChange' => $g['allowChange'], 'requirePhone' => $g['requirePhone'], 'customQuestion' => $g['customQuestion'],
      'reminder' => $g['reminder'], 'reminderHours' => $g['reminderHours'], 'messaging' => $g['messaging'], 'messageLimit' => $g['messageLimit'], 'messageSms' => $g['messageSms'],
      'planOn' => $g['planOn'], 'free' => $g['freeReplies'], 'price' => $g['price'], 'days' => $g['days'], 'flyerLook' => self::look_ok(self::g($g, 'flyerLook')) ? $g['flyerLook'] : 'fill');
  }

  public static function init() {
    add_action('rest_api_init', array(__CLASS__, 'routes'));
    add_action('tj_campaign_tick', array(__CLASS__, 'reminder_tick')); // every minute (WP-Cron), see TJ_Campaigns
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
  public static function delete_event($event_id) { delete_option('tj_rsvps_' . $event_id); delete_option('tj_rsvp_msgs_' . $event_id); }

  // ------------------------------------------------------------------ settings on the event
  /** Organizer's RSVP settings from the event form. Off → null. Keeps the invite key (never taken from the browser). */
  public static function clean_settings($v, $old, $end_ms) {
    if (!is_array($v) || empty($v['on'])) return null;
    $G = self::cfg();
    $deadline = null;
    $d = self::g($v, 'deadline');
    if ($d !== null && trim((string) $d) !== '') {
      $ts = strtotime((string) $d);
      if ($ts === false) self::fail(400, 'The "RSVP by" date is not a valid date');
      if ($end_ms && $ts * 1000 > $end_ms) self::fail(400, 'The "RSVP by" date must be before the event ends');
      $deadline = self::iso($ts);
    }
    $mg = self::g($v, 'maxGuests');
    if ($mg === null || $mg === '') { $m = self::meta(); $max = is_array($old) ? (int) self::g($old, 'maxGuests', 0) : (int) $m['defaultMaxGuests']; }
    else $max = is_numeric($mg) && (float) $mg == (int) $mg ? (int) $mg : -1;
    if ($max < 0 || $max > self::MAX_GUESTS) self::fail(400, 'Extra guests per reply must be a whole number from 0 to ' . self::MAX_GUESTS);
    $max = min($max, self::guest_cap($G));
    $src = is_array(self::g($v, 'ask')) ? $v['ask'] : (is_array($old) && is_array(self::g($old, 'ask')) ? $old['ask'] : array());
    $ask = array();
    foreach (self::$ASK as $k) $ask[$k] = in_array(self::g($src, $k), array('off', 'optional', 'required'), true) ? $src[$k] : self::$ASK_DEFAULT[$k];
    // v3.0.10: guest limit (people saying Yes, 0 = no limit), one question of the organizer's own, tell guests about changes
    if (!array_key_exists('capacity', $v)) $cap = is_array($old) ? (int) self::g($old, 'capacity', 0) : (int) $G['defaultCapacity'];
    elseif ($v['capacity'] === '' || $v['capacity'] === null) $cap = 0;
    else $cap = is_numeric($v['capacity']) && (float) $v['capacity'] == (int) $v['capacity'] ? (int) $v['capacity'] : -1;
    if ($cap < 0 || $cap > 100000) self::fail(400, 'Guest limit must be a whole number from 0 (no limit) to 100,000');
    $qs = array_key_exists('question', $v) ? $v['question'] : (is_array($old) ? self::g($old, 'question') : null);
    $question = null;
    if (is_array($qs) && in_array(self::g($qs, 'mode'), array('optional', 'required'), true)) {
      $label = self::s(self::g($qs, 'label'), 120);
      if (self::len($label) > 120) self::fail(400, 'Your question must be 120 characters or fewer');
      if ($label !== '') $question = array('label' => $label, 'mode' => $qs['mode']);
    }
    $notify = array_key_exists('notifyChanges', $v) ? $v['notifyChanges'] !== false : !(is_array($old) && self::g($old, 'notifyChanges') === false);
    $key = is_array($old) && preg_match('/^[0-9a-f]{16}$/', (string) self::g($old, 'key', '')) ? $old['key'] : bin2hex(random_bytes(8));
    // v3.0.11: flyer look for this event ('' = the site default)
    $lk = array_key_exists('flyerLook', $v) ? (string) $v['flyerLook'] : (is_array($old) ? (string) self::g($old, 'flyerLook', '') : '');
    if ($lk !== '' && !self::look_ok($lk)) self::fail(400, 'Choose a flyer look');
    $out = array('on' => true, 'deadline' => $deadline, 'maxGuests' => $max, 'ask' => $ask, 'key' => $key, 'capacity' => $cap, 'question' => $question, 'notifyChanges' => $notify, 'flyerLook' => $lk);
    if (is_array($old) && !empty($old['remindedAt'])) $out['remindedAt'] = $old['remindedAt'];
    return $out;
  }
  /** "RSVP by" in force: the organizer's date, else the admin's "close N hours before the start". */
  public static function deadline($r, $ev = null) {
    if (!empty($r['deadline'])) return $r['deadline'];
    $G = self::cfg();
    if ($G['deadlineHours'] > 0 && is_array($ev) && !empty($ev['startsAt'])) return self::iso(strtotime($ev['startsAt']) - $G['deadlineHours'] * 3600);
    return null;
  }
  public static function settings_out($r, $ev = null) {
    $G = self::cfg();
    $ask = array_merge(self::$ASK_DEFAULT, is_array(self::g($r, 'ask')) ? $r['ask'] : array());
    if ($G['requirePhone']) $ask['phone'] = 'required';
    $q = self::g($r, 'question');
    return array('deadline' => self::deadline($r, $ev), 'maxGuests' => min((int) self::g($r, 'maxGuests', 0), self::guest_cap($G)), 'ask' => $ask, 'answers' => self::answers($G), 'capacity' => (int) self::g($r, 'capacity', 0),
      'question' => $G['customQuestion'] && is_array($q) && !empty($q['label']) ? $q : null, 'allowChange' => (bool) $G['allowChange'], 'waitlist' => (bool) $G['waitlist'],
      'flyerLook' => self::look_ok(self::g($r, 'flyerLook')) ? $r['flyerLook'] : (self::look_ok(self::g($G, 'flyerLook')) ? $G['flyerLook'] : 'fill'));
  }
  public static function closed($ev) {
    $r = self::g($ev, 'rsvp');
    if (!is_array($r) || empty($r['on'])) return 'off';
    $G = self::cfg();
    if (!$G['on']) return 'off';
    if ($ev['status'] === 'cancelled') return 'cancelled';
    $end = strtotime((string) (!empty($ev['endsAt']) ? $ev['endsAt'] : $ev['startsAt']));
    if ($end <= time()) return 'ended';
    $dl = self::deadline($r, $ev);
    if ($dl && strtotime($dl) <= time()) return 'deadline';
    return '';
  }
  public static function plan($u) {
    $G = self::cfg();
    $admin = $u && $u['role'] === 'admin';
    $until = $u ? (string) get_user_meta((int) $u['id'], 'tj_rsvp_until', true) : '';
    $until = $until !== '' && strtotime($until) > time() ? $until : null;
    return array('free' => (int) $G['freeReplies'], 'price' => (float) $G['price'], 'days' => (int) $G['days'], 'unlimited' => $admin || (bool) $until || !$G['planOn'], 'until' => $until, 'admin' => (bool) $admin, 'planOn' => (bool) $G['planOn']);
  }
  private static function owner($ev) { return TJ_Store::user_by_id((int) $ev['organizerId']); }
  private static function full($ev, $list = null) {
    if ($list === null) $list = self::load($ev['id']);
    $p = self::plan(self::owner($ev));
    return !$p['unlimited'] && count($list) >= $p['free'];
  }
  private static function is_closed($ev, $list = null) { $c = self::closed($ev); return $c !== '' ? $c : (self::full($ev, $list) ? 'full' : ''); }
  /** People coming (Yes, not on the waitlist, plus their extra guests); leave out one reply when it is being changed. */
  private static function people($list, $skip = '') {
    $n = 0;
    foreach ($list as $r) if ($r['id'] !== $skip && $r['response'] === 'yes' && empty($r['waitlist'])) $n += 1 + (int) self::g($r, 'guests', 0);
    return $n;
  }
  public static function counts($list) {
    $c = array('total' => count($list), 'yes' => 0, 'maybe' => 0, 'no' => 0, 'waitlist' => 0, 'people' => 0, 'maybePeople' => 0, 'waitlistPeople' => 0);
    foreach ($list as $r) {
      $g = (int) self::g($r, 'guests', 0);
      if ($r['response'] === 'yes' && !empty($r['waitlist'])) { $c['waitlist']++; $c['waitlistPeople'] += 1 + $g; continue; }
      $c[$r['response']]++;
      if ($r['response'] === 'yes') $c['people'] += 1 + $g;
      if ($r['response'] === 'maybe') $c['maybePeople'] += 1 + $g;
    }
    return $c;
  }
  /** RSVP info on the event (TJ_Rest::public_event). The invite key only for the organizer. */
  public static function public_info($ev, $own) {
    $r = self::g($ev, 'rsvp');
    if (!is_array($r) || empty($r['on'])) return null;
    $list = self::load($ev['id']);
    $out = array_merge(array('on' => true), self::settings_out($r, $ev), array('closed' => self::is_closed($ev, $list)));
    if ($own) {
      $out['key'] = $r['key']; $out['replies'] = count($list);
      $out['notifyChanges'] = self::g($r, 'notifyChanges') !== false; $out['ownQuestion'] = self::g($r, 'question'); $out['ownDeadline'] = self::g($r, 'deadline'); $out['maxGuestsSet'] = (int) self::g($r, 'maxGuests', 0); $out['ownLook'] = (string) self::g($r, 'flyerLook', '');
    }
    return $out;
  }

  // ------------------------------------------------------------------ the guest's reply
  /** A guest's reply, checked against the organizer's settings ($cfg = settings_out). $org: the organizer edits a reply (nothing is required). */
  public static function input($b, $cfg, $org = false) {
    $b = is_array($b) ? $b : array();
    $ask = array_merge(self::$ASK_DEFAULT, is_array(self::g($cfg, 'ask')) ? $cfg['ask'] : array());
    $answers = $org || !is_array(self::g($cfg, 'answers')) ? array('yes', 'maybe', 'no') : $cfg['answers'];
    $response = in_array(self::g($b, 'response'), $answers, true) ? $b['response'] : null;
    if (!$response) {
      $w = array('yes' => 'Yes', 'maybe' => 'Maybe', 'no' => 'No');
      self::fail(400, count($answers) === 3 ? 'Choose Yes, Maybe or No' : 'Choose ' . implode(' or ', array_map(function ($x) use ($w) { return $w[$x]; }, $answers)));
    }
    $first = self::s(self::g($b, 'firstName'), 60); $last = self::s(self::g($b, 'lastName'), 60);
    if ($first === '') self::fail(400, 'First name is required');
    if ($last === '') self::fail(400, 'Last name is required');
    if (self::len($first) > 60 || self::len($last) > 60) self::fail(400, 'Names must be 60 characters or fewer');
    $email = strtolower(self::s(self::g($b, 'email'), 160));
    if ($email === '') self::fail(400, 'Email is required');
    if (strlen($email) > 160 || !preg_match('/^[^\s@<>"\']+@[^\s@<>"\']+\.[^\s@<>"\']+$/', $email) || !is_email($email)) self::fail(400, 'Enter a valid email address');
    $field = function ($key, $label, $max) use ($ask, $b, $org) {
      if ($ask[$key] === 'off' && !$org) return '';
      $v = self::s(self::g($b, $key), $max);
      if (self::len($v) > $max) self::fail(400, $label . ' must be ' . $max . ' characters or fewer');
      if ($v === '' && $ask[$key] === 'required' && !$org) self::fail(400, $label . ' is required');
      return $v;
    };
    $phone = $field('phone', 'Phone number', 30);
    if ($phone !== '' && !preg_match('/^[+()\d\s.-]{7,30}$/', $phone)) self::fail(400, 'Enter a valid phone number');
    $coming = $response !== 'no';
    $max = $org ? self::MAX_GUESTS : (int) self::g($cfg, 'maxGuests', 0);
    $gv = self::g($b, 'guests');
    $guests = $coming ? (($gv === null || $gv === '') ? 0 : (is_numeric($gv) && (float) $gv == (int) $gv ? (int) $gv : -1)) : 0;
    if (!is_int($guests) || $guests < 0) self::fail(400, 'Number of guests is not valid');
    if ($guests > $max) self::fail(400, $max ? 'You can bring up to ' . $max . ' guest' . ($max === 1 ? '' : 's') : 'This RSVP is just for you (no extra guests)');
    $raw = is_array(self::g($b, 'guestNames')) ? array_values($b['guestNames']) : array();
    $names = array();
    for ($i = 0; $i < $guests; $i++) {
      $n = self::s(isset($raw[$i]) ? $raw[$i] : '', 80);
      if ($n === '' && $org) $n = 'Guest ' . ($i + 1);
      if ($n === '') self::fail(400, 'Enter the name of guest ' . ($i + 1));
      if (self::len($n) > 80) self::fail(400, 'Guest ' . ($i + 1) . "'s name must be 80 characters or fewer");
      $names[] = $n;
    }
    $dietary = $coming ? $field('dietary', 'Dietary needs', 200) : '';
    $access = $coming ? $field('accessibility', 'Accessibility needs', 200) : '';
    $note = $field('note', 'Note to the host', 500);
    // v3.0.10: the organizer's own question
    $answer = '';
    $q = self::g($cfg, 'question');
    if (is_array($q) || ($org && self::g($b, 'answer'))) {
      $answer = self::s(self::g($b, 'answer'), 300);
      if (self::len($answer) > 300) self::fail(400, 'Your answer must be 300 characters or fewer');
      if ($answer === '' && is_array($q) && $q['mode'] === 'required' && !$org) self::fail(400, 'Please answer: ' . $q['label']);
    }
    return array('response' => $response, 'firstName' => $first, 'lastName' => $last, 'email' => $email, 'phone' => $phone, 'guests' => $guests, 'guestNames' => $names, 'dietary' => $dietary, 'accessibility' => $access, 'note' => $note, 'answer' => $answer);
  }
  private static function out($r, $guests) {
    $in = false;
    if (!empty($r['guestId'])) foreach ($guests as $g) if ($g['id'] === $r['guestId'] && !empty($g['checkedIn'])) { $in = true; break; }
    return array('id' => $r['id'], 'response' => $r['response'], 'waitlist' => !empty($r['waitlist']), 'answer' => (string) self::g($r, 'answer', ''), 'firstName' => $r['firstName'], 'lastName' => $r['lastName'], 'email' => $r['email'], 'phone' => (string) self::g($r, 'phone', ''),
      'guests' => (int) self::g($r, 'guests', 0), 'guestNames' => is_array(self::g($r, 'guestNames')) ? $r['guestNames'] : array(), 'dietary' => (string) self::g($r, 'dietary', ''), 'accessibility' => (string) self::g($r, 'accessibility', ''),
      'note' => (string) self::g($r, 'note', ''), 'createdAt' => $r['createdAt'], 'updatedAt' => self::g($r, 'updatedAt') ? $r['updatedAt'] : $r['createdAt'], 'checkedIn' => $in, 'code' => self::is_in($r) ? (string) self::g($r, 'code', '') : '');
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
    if ($r['response'] === 'yes' && empty($r['waitlist'])) {
      self::code($r, $ev['id']);
      $note = implode(' · ', array_filter(array('RSVP', $r['dietary'] !== '' ? 'Diet: ' . $r['dietary'] : '', $r['accessibility'] !== '' ? 'Access: ' . $r['accessibility'] : ''), 'strlen'));
      $note = function_exists('mb_substr') ? mb_substr($note, 0, 120) : substr($note, 0, 120);
      $name = trim($r['firstName'] . ' ' . $r['lastName']);
      $fields = array('name' => function_exists('mb_substr') ? mb_substr($name, 0, 80) : substr($name, 0, 80), 'email' => $r['email'], 'note' => $note, 'plus' => min(20, (int) $r['guests']), 'code' => $r['code']);
      if ($gi >= 0) $gl[$gi] = array_merge($gl[$gi], $fields);
      else {
        $g = array_merge(array('id' => 'gst_' . bin2hex(random_bytes(8))), $fields, array('addedAt' => TJ_Store::now_iso(), 'addedBy' => 'RSVP', 'checkedIn' => false, 'checkedInAt' => null, 'rsvpId' => $r['id']));
        $gl[] = $g; $r['guestId'] = $g['id'];
      }
    } elseif ($gi >= 0 && empty($gl[$gi]['checkedIn'])) { array_splice($gl, $gi, 1); $r['guestId'] = null; }
    TJ_Rest::guests_save($ev['id'], $gl);
  }
  // v3.0.13: every Yes reply gets its own door code (TJR-XXXXXXXX), shown as a QR code in the confirmation email, text and page
  public static function code(&$r, $event_id = '') {
    if (!empty($r['code'])) return $r['code'];
    $used = array(); if ($event_id !== '') foreach (self::load($event_id) as $x) if (!empty($x['code'])) $used[$x['code']] = 1;
    do { $c = 'TJR-' . strtoupper(bin2hex(random_bytes(4))); } while (isset($used[$c]));
    $r['code'] = $c; return $c;
  }
  private static function is_in($r) { return $r['response'] === 'yes' && empty($r['waitlist']); }
  private static function qr_html($r) {
    $h = 'TJ_Notify::h'; $code = $r['code'];
    $who = trim($r['firstName'] . ' ' . $r['lastName']) . ($r['guests'] ? ' + ' . $r['guests'] . ' guest' . ((int) $r['guests'] === 1 ? '' : 's') : '');
    return '<div style="margin:18px 0;padding:18px;border:2px dashed #84d65f;border-radius:14px;text-align:center;background:#f7fbf4">'
      . '<div style="font:700 13px Arial,sans-serif;letter-spacing:.08em;color:#376eb8;text-transform:uppercase">Your RSVP pass</div>'
      . '<img src="' . $h(TJ_Notify::qr_url($code)) . '" width="200" height="200" alt="RSVP QR code ' . $h($code) . '" style="display:block;margin:10px auto;width:200px;height:200px;border:0" />'
      . '<div style="font:700 18px Menlo,Consolas,monospace;letter-spacing:.1em;color:#111827">' . $h($code) . '</div>'
      . '<div style="font:13px Arial,sans-serif;color:#4b5563;margin-top:6px">Admits ' . $h($who) . ' · scan once at the door</div></div>';
  }
  private static function qr_file($r) { return class_exists('TJ_QR') ? array(array('filename' => $r['code'] . '.png', 'content' => TJ_QR::png($r['code'], 10))) : array(); }
  /** Text message confirming a Yes reply, with the QR code link. */
  private static function confirm_sms($ev, $r) {
    if (empty($r['phone']) || !self::is_in($r) || empty($r['code'])) return;
    $where = implode(', ', array_filter(array($ev['venue'], (string) self::g($ev, 'address', ''), (string) self::g($ev, 'city', '')), 'strlen'));
    TJ_Notify::sms(array('to' => $r['phone'], 'tag' => 'rsvp.confirm', 'body' => self::sms_text("TicketJunkies: You're on the list for \"" . $ev['title'] . '" - ' . TJ_Notify::when($ev['startsAt']) . ' at ' . $where . '.'
      . ($r['guests'] ? ' You + ' . $r['guests'] . ' guest' . ((int) $r['guests'] === 1 ? '' : 's') . '.' : '') . ' RSVP code ' . $r['code'] . '. Show this QR at the door: ' . TJ_Notify::qr_url($r['code']))));
  }
  private static function link($ev) {
    return rtrim(TJ_Notify::site(), '/') . '/#/rsvp/' . $ev['id'] . ($ev['status'] === 'private' ? '/' . $ev['rsvp']['key'] : '');
  }
  private static function ev_rows($ev) {
    return array(array('Event', '<strong>' . TJ_Notify::h($ev['title']) . '</strong>'), array('When', TJ_Notify::h(TJ_Notify::when($ev['startsAt']))),
      array('Where', TJ_Notify::h(implode(', ', array_filter(array($ev['venue'], (string) self::g($ev, 'address', ''), (string) self::g($ev, 'city', '')), 'strlen')))));
  }
  private static function reply_mail($ev, $r, $updated, $by_host = false) {
    $G = self::cfg();
    $word = array('yes' => "Yes, I'll be there", 'maybe' => 'Maybe', 'no' => "No, I can't make it");
    $h = 'TJ_Notify::h';
    $wl = $r['response'] === 'yes' && !empty($r['waitlist']);
    $in = self::is_in($r) && !empty($r['code']);
    $heading = $wl ? "You're on the waitlist" : ($r['response'] === 'yes' ? "You're on the list! 🎉" : ($r['response'] === 'maybe' ? 'Thanks — we noted you as a maybe' : 'Thanks for letting us know'));
    $rows = array_merge(self::ev_rows($ev), array(array('Your reply', '<strong>' . $h($wl ? 'Yes · on the waitlist' : $word[$r['response']]) . '</strong>'), array('Name', $h($r['firstName'] . ' ' . $r['lastName']))));
    if ($r['guests']) $rows[] = array('Guests', $h(implode(', ', $r['guestNames'])));
    if ($r['dietary'] !== '') $rows[] = array('Dietary needs', $h($r['dietary']));
    if ($r['accessibility'] !== '') $rows[] = array('Accessibility', $h($r['accessibility']));
    if ($r['note'] !== '') $rows[] = array('Note to host', $h($r['note']));
    $q = is_array(self::g($ev['rsvp'], 'question')) ? $ev['rsvp']['question'] : null;
    if ($q && (string) self::g($r, 'answer', '') !== '') $rows[] = array($h($q['label']), $h($r['answer']));
    $lead = $wl ? "This event is full right now, so you're on the waitlist. We'll email you if a place opens up and the host moves you in."
      : ($r['response'] === 'yes' ? "You're on the guest list" . ($r['guests'] ? ' with ' . $r['guests'] . ' guest' . ($r['guests'] === 1 ? '' : 's') : '') . '. Show the QR code below at the door (on your phone or printed), or just give your name.'
      : ($G['allowChange'] ? 'Your reply was saved. You can change it any time before the RSVP closes.' : 'Your reply was saved.'));
    TJ_Notify::mail($r['email'], 'RSVP ' . ($updated ? 'updated' : 'received') . ': ' . $ev['title'], array(
      'tag' => 'rsvp.reply', 'heading' => $heading,
      'preheader' => $wl ? "You're on the waitlist for " . $ev['title'] . '.' : ($r['response'] === 'yes' ? "You're on the guest list for " . $ev['title'] . '. Your RSVP QR code is inside.' : 'Your reply for ' . $ev['title'] . ' was saved.'),
      'body' => '<p>Hi ' . $h($r['firstName']) . ',</p>' . ($by_host ? '<p>The host updated your RSVP.</p>' : '') . '<p>' . $h($lead) . '</p>' . ($in ? self::qr_html($r) : '') . TJ_Notify::detail_table($rows) . ($in ? '<p style="font-size:13px;color:#6b7280">Your QR code is also attached as an image.</p>' : ''),
      'attachments' => $in ? self::qr_file($r) : array(),
      'cta' => array('label' => $G['allowChange'] ? 'Change my RSVP' : 'View my RSVP', 'url' => self::link($ev)),
    ));
  }
  private static function limit_mail($ev, $u) {
    if (!$u || empty($u['email'])) return;
    $G = self::cfg();
    TJ_Notify::mail($u['email'], 'RSVP limit reached: ' . $ev['title'], array(
      'tag' => 'organizer.rsvpLimit', 'heading' => $G['freeReplies'] . ' free RSVPs used',
      'preheader' => '"' . $ev['title'] . '" has ' . $G['freeReplies'] . ' RSVP replies, the most on the free plan.',
      'body' => '<p>"' . TJ_Notify::h($ev['title']) . '" now has ' . $G['freeReplies'] . ' RSVP replies, the most the free plan allows per event. New guests can\'t RSVP until you get <strong>Unlimited RSVP</strong> ($' . number_format($G['price'], 2) . ' for ' . $G['days'] . ' days, every event).</p>',
      'cta' => array('label' => 'Get Unlimited RSVP', 'url' => rtrim(TJ_Notify::site(), '/') . '/#/rsvps/' . $ev['id']),
    ));
  }
  private static function sms_text($t) { return trim(preg_replace('/\s+/u', ' ', (string) $t)); }
  // v3.0.10: who an update goes to
  private static function group($list, $group) {
    return array_values(array_filter($list, function ($r) use ($group) {
      if ($group === 'all') return true;
      if ($group === 'waitlist') return $r['response'] === 'yes' && !empty($r['waitlist']);
      return $r['response'] === $group && !($group === 'yes' && !empty($r['waitlist']));
    }));
  }
  private static function msgs($eid) { $m = get_option('tj_rsvp_msgs_' . $eid, array()); return is_array($m) ? array_values($m) : array(); }
  private static function sent_today($eid) { $n = 0; foreach (self::msgs($eid) as $m) if (time() - strtotime($m['at']) < 86400) $n++; return $n; }
  public static function what_changed($was, $ev) {
    $out = array();
    if ($was['startsAt'] !== $ev['startsAt'] || $was['endsAt'] !== $ev['endsAt']) $out[] = 'date';
    foreach (array('venue', 'address', 'city') as $k) if ((string) self::g($was, $k, '') !== (string) self::g($ev, $k, '')) { $out[] = 'place'; break; }
    return $out;
  }
  /** Date / time / place changed → every guest still coming (Yes, Maybe, waitlist) gets an email, plus a text when they gave a phone number. */
  public static function changed_mail($ev, $was, $what) {
    $h = 'TJ_Notify::h';
    $place = function ($x) { return implode(', ', array_filter(array((string) self::g($x, 'venue', ''), (string) self::g($x, 'address', ''), (string) self::g($x, 'city', '')), 'strlen')); };
    $rows = array(array('Event', '<strong>' . $h($ev['title']) . '</strong>'),
      array('When', '<strong>' . $h(TJ_Notify::when($ev['startsAt'])) . '</strong>' . ($was['startsAt'] !== $ev['startsAt'] ? ' <span style="color:#868e96">(was ' . $h(TJ_Notify::when($was['startsAt'])) . ')</span>' : '')),
      array('Where', '<strong>' . $h($place($ev)) . '</strong>' . (in_array('place', $what, true) ? ' <span style="color:#868e96">(was ' . $h($place($was)) . ')</span>' : '')));
    $lead = count($what) === 2 ? 'the date, time and place' : ($what[0] === 'date' ? 'the date or time' : 'the place');
    $n = 0;
    foreach (self::load($ev['id']) as $r) {
      if ($r['response'] === 'no' || empty($r['email'])) continue;
      TJ_Notify::mail($r['email'], 'Event update: ' . $ev['title'], array('tag' => 'rsvp.eventChanged', 'heading' => 'Your RSVP event has changed', 'preheader' => 'The host changed ' . $lead . ' of ' . $ev['title'] . '.',
        'body' => '<p>Hi ' . $h(!empty($r['firstName']) ? $r['firstName'] : 'there') . ', the host changed ' . $lead . ' of an event you RSVP\'d to. Your RSVP still counts.</p>' . TJ_Notify::detail_table($rows), 'cta' => array('label' => 'View my RSVP', 'url' => self::link($ev))));
      if (!empty($r['phone'])) TJ_Notify::sms(array('to' => $r['phone'], 'tag' => 'rsvp.eventChanged', 'body' => self::sms_text('TicketJunkies: "' . $ev['title'] . '" has changed. Now ' . TJ_Notify::when($ev['startsAt']) . ' at ' . $place($ev) . '.')));
      $n++;
    }
    return $n;
  }
  /** Automatic reminder before the event (Admin → RSVP → Reminder), once per event, to Yes and Maybe guests. Runs on the every-minute WP-Cron tick. */
  public static function reminder_tick() {
    $G = self::cfg();
    if (!$G['on'] || !$G['reminder']) return;
    $now = time();
    foreach (TJ_Store::events() as $ev) {
      $r = self::g($ev, 'rsvp');
      if (!is_array($r) || empty($r['on']) || !empty($r['remindedAt']) || !in_array($ev['status'], array('published', 'private'), true)) continue;
      $start = strtotime($ev['startsAt']);
      if (!($start > $now && $start - $now <= $G['reminderHours'] * 3600)) continue;
      $ev['rsvp']['remindedAt'] = TJ_Store::now_iso();
      TJ_Store::save_event($ev);
      foreach (self::load($ev['id']) as $x) {
        $yes = $x['response'] === 'yes' && empty($x['waitlist']);
        if (!$yes && $x['response'] !== 'maybe') continue;
        TJ_Notify::mail($x['email'], 'Reminder: ' . $ev['title'], array('tag' => 'rsvp.reminder', 'heading' => $yes ? 'See you soon! 🎉' : 'Are you coming?', 'preheader' => $ev['title'] . ' is on ' . TJ_Notify::when($ev['startsAt']) . '.',
          'body' => '<p>Hi ' . TJ_Notify::h(!empty($x['firstName']) ? $x['firstName'] : 'there') . ', this is a reminder about an event you RSVP\'d ' . ($yes ? 'Yes' : 'Maybe') . ' to.' . ($yes ? " You're on the guest list: just give your name at the door." : ($G['allowChange'] ? ' Please let the host know if you can make it.' : '')) . '</p>' . TJ_Notify::detail_table(self::ev_rows($ev)),
          'cta' => array('label' => 'View my RSVP', 'url' => self::link($ev))));
        if ($G['reminderSms'] && !empty($x['phone'])) TJ_Notify::sms(array('to' => $x['phone'], 'tag' => 'rsvp.reminder', 'body' => self::sms_text('TicketJunkies reminder: "' . $ev['title'] . '" is on ' . TJ_Notify::when($ev['startsAt']) . ' at ' . implode(', ', array_filter(array($ev['venue'], (string) self::g($ev, 'city', '')), 'strlen')) . '.')));
      }
    }
  }
  /** One RSVP event in the organizer's RSVP list (#/rsvp-manager) and Admin → RSVP */
  private static function list_item($ev, $list) {
    $o = self::owner($ev);
    $r = self::g($ev, 'rsvp');
    $last = '';
    foreach ($list as $x) { $t = (string) (self::g($x, 'updatedAt') ? $x['updatedAt'] : $x['createdAt']); if ($t > $last) $last = $t; }
    return array('id' => $ev['id'], 'title' => $ev['title'], 'startsAt' => $ev['startsAt'], 'endsAt' => $ev['endsAt'], 'status' => $ev['status'], 'venue' => (string) $ev['venue'], 'city' => (string) self::g($ev, 'city', ''),
      'organizer' => !empty($ev['organizerName']) ? $ev['organizerName'] : ($o ? ($o['organization'] ? $o['organization'] : $o['name']) : ''), 'organizerId' => (int) $ev['organizerId'],
      'on' => is_array($r) && !empty($r['on']), 'deadline' => is_array($r) ? self::deadline($r, $ev) : null, 'capacity' => is_array($r) ? (int) self::g($r, 'capacity', 0) : 0,
      'closed' => is_array($r) ? self::is_closed($ev, $list) : 'off', 'counts' => self::counts($list), 'lastReplyAt' => $last);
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
    $r('/organizer/events/(?P<id>evt_[0-9a-f]+)/rsvps/(?P<rid>rsv_[0-9a-f]+)', 'PUT', 'r_edit_reply');
    $r('/organizer/events/(?P<id>evt_[0-9a-f]+)/rsvp', 'PUT', 'r_edit_rsvp');
    $r('/organizer/events/(?P<id>evt_[0-9a-f]+)/rsvp-notify', 'POST', 'r_notify');
    $r('/organizer/rsvp-events', 'GET', 'r_events');
    $r('/admin/rsvp-settings', 'GET', 'r_settings');
    $r('/admin/rsvp-settings', 'PUT', 'r_settings_save');
    $r('/organizer/rsvp-plan', 'GET', 'r_plan');
    $r('/organizer/rsvp-plan', 'POST', 'r_plan_buy');
  }
  public static function r_form($b, $p, $req) {
    $ev = self::event_for($p['id'], $req->get_param('k'));
    return array('event' => self::event_out($ev), 'rsvp' => array_merge(self::settings_out($ev['rsvp'], $ev), array('closed' => self::is_closed($ev), 'private' => $ev['status'] === 'private')));
  }
  public static function r_reply($b, $p) {
    TJ_Rest::rate_limit('rsvp', 20, 600);
    $ev = self::event_for($p['id'], self::g($b, 'k'));
    $G = self::cfg();
    $c = self::closed($ev);
    if ($c !== '') self::fail(409, self::$CLOSED_TEXT[$c]);
    $cfg = self::settings_out($ev['rsvp'], $ev);
    $data = self::input($b, $cfg);
    $lock = TJ_Store::lock('rsvp_' . $ev['id']);
    try {
      $list = self::load($ev['id']);
      $i = -1;
      foreach ($list as $k => $x) if ($x['email'] === $data['email']) { $i = $k; break; }
      $updated = $i >= 0;
      $wasIn = $updated && self::is_in($list[$i]);
      if ($updated && !$G['allowChange']) self::fail(409, self::$CLOSED_TEXT['nochange']);
      if (!$updated && self::full($ev, $list)) self::fail(409, self::$CLOSED_TEXT['full']);
      // v3.0.10: guest limit → waitlist (when the admin turned it on) or "full"
      $waitlist = false;
      if ($data['response'] === 'yes' && $cfg['capacity'] > 0) {
        $prev = $updated ? $list[$i] : null;
        $keep = $prev && $prev['response'] === 'yes' && empty($prev['waitlist']) && (int) self::g($prev, 'guests', 0) >= $data['guests'];
        if (!$keep && self::people($list, $prev ? $prev['id'] : '') + 1 + $data['guests'] > $cfg['capacity']) { if ($G['waitlist']) $waitlist = true; else self::fail(409, self::$CLOSED_TEXT['capacity']); }
      }
      if (!$updated) {
        $list[] = array('id' => 'rsv_' . bin2hex(random_bytes(8)), 'eventId' => $ev['id'], 'createdAt' => TJ_Store::now_iso(), 'guestId' => null);
        $i = count($list) - 1;
      }
      $list[$i] = array_merge($list[$i], $data, array('waitlist' => $waitlist, 'updatedAt' => TJ_Store::now_iso()));
      $r = $list[$i];
      self::guest_sync($ev, $r);
      $list[$i] = $r;
      self::save($ev['id'], $list);
      $count = count($list);
    } finally { TJ_Store::unlock($lock); }
    self::reply_mail($ev, $r, $updated);
    if (!$wasIn) self::confirm_sms($ev, $r);
    $owner = self::owner($ev);
    if (!$updated && $count === (int) $G['freeReplies']) { $pl = self::plan($owner); if (!$pl['unlimited']) self::limit_mail($ev, $owner); }
    return array('rsvp' => self::out($r, TJ_Rest::guests_load($ev['id'])), 'updated' => $updated);
  }
  public static function r_list($b, $p) {
    $u = self::organizer();
    $ev = self::owned_event($u, $p['id']);
    $gl = TJ_Rest::guests_load($ev['id']);
    $list = self::load($ev['id']);
    usort($list, function ($a, $c) { return strcmp((string) $c['createdAt'], (string) $a['createdAt']); });
    $out = array();
    foreach ($list as $r) $out[] = self::out($r, $gl);
    $owner = self::owner($ev);
    $G = self::cfg();
    $msgs = array();
    foreach (array_slice(array_reverse(self::msgs($ev['id'])), 0, 20) as $m) { $pv = (string) $m['message']; $m['preview'] = function_exists('mb_substr') ? mb_substr($pv, 0, 140) : substr($pv, 0, 140); unset($m['message']); $msgs[] = $m; }
    return array('event' => array_merge(self::event_out($ev), array('rsvp' => self::public_info($ev, true))), 'rsvps' => $out, 'counts' => self::counts($list), 'plan' => self::plan($owner), 'mine' => $owner && (int) $owner['id'] === (int) $u['id'],
      'messaging' => array('on' => $G['messaging'] || $u['role'] === 'admin', 'limit' => (int) $G['messageLimit'], 'sentToday' => self::sent_today($ev['id']), 'sms' => (bool) $G['messageSms'], 'admin' => $u['role'] === 'admin'), 'messages' => $msgs, 'customQuestion' => (bool) $G['customQuestion']);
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
  /** v3.0.10: the organizer changes a guest's reply (answer, extra guests, contact …) or moves a waitlist guest in. */
  public static function r_edit_reply($b, $p) {
    $u = self::organizer();
    $ev = self::owned_event($u, $p['id']);
    $lock = TJ_Store::lock('rsvp_' . $ev['id']);
    try {
      $list = self::load($ev['id']);
      $i = -1;
      foreach ($list as $k => $x) if ($x['id'] === $p['rid']) { $i = $k; break; }
      if ($i < 0) self::fail(404, 'That reply was not found');
      $r = $list[$i];
      $wasWait = $r['response'] === 'yes' && !empty($r['waitlist']); $wasIn = self::is_in($r);
      $waitlist = !empty($r['waitlist']);
      $in = array_merge(self::out($r, array()), $b);
      if (!empty($b['admit'])) { $in['response'] = 'yes'; $waitlist = false; }
      elseif (self::g($in, 'response') === 'waitlist') { $in['response'] = 'yes'; $waitlist = true; }
      elseif (array_key_exists('response', $b)) $waitlist = false;
      $cfg = array_merge(self::settings_out($ev['rsvp'], $ev), array('question' => is_array(self::g($ev['rsvp'], 'question')) ? $ev['rsvp']['question'] : null));
      $data = self::input($in, $cfg, true);
      foreach ($list as $k => $x) if ($k !== $i && $x['email'] === $data['email'] && $data['email'] !== $r['email']) self::fail(400, 'Another reply already uses that email');
      if ($data['response'] !== 'yes') $waitlist = false;
      $r = array_merge($r, $data, array('waitlist' => $waitlist, 'updatedAt' => TJ_Store::now_iso(), 'editedBy' => (int) $u['id']));
      self::guest_sync($ev, $r);
      $list[$i] = $r;
      self::save($ev['id'], $list);
    } finally { TJ_Store::unlock($lock); }
    $admitted = $wasWait && $r['response'] === 'yes' && empty($r['waitlist']);
    if ($admitted) {
      TJ_Notify::mail($r['email'], "You're in: " . $ev['title'], array('tag' => 'rsvp.admitted', 'heading' => "Good news — you're in! 🎉", 'preheader' => 'A place opened up for ' . $ev['title'] . '.',
        'body' => '<p>Hi ' . TJ_Notify::h($r['firstName']) . ", a place opened up and the host moved you off the waitlist. You're on the guest list" . ($r['guests'] ? ' with ' . $r['guests'] . ' guest' . ($r['guests'] === 1 ? '' : 's') : '') . ': show the QR code below at the door, or just give your name.</p>' . self::qr_html($r) . TJ_Notify::detail_table(self::ev_rows($ev)),
        'attachments' => self::qr_file($r), 'cta' => array('label' => 'View my RSVP', 'url' => self::link($ev))));
      if (!empty($r['phone'])) TJ_Notify::sms(array('to' => $r['phone'], 'tag' => 'rsvp.admitted', 'body' => self::sms_text("TicketJunkies: good news! You're off the waitlist for \"" . $ev['title'] . '" on ' . TJ_Notify::when($ev['startsAt']) . '. RSVP code ' . $r['code'] . '. Show this QR at the door: ' . TJ_Notify::qr_url($r['code']))));
    } elseif (!empty($b['tell'])) { self::reply_mail($ev, $r, true, true); if (!$wasIn) self::confirm_sms($ev, $r); }
    return array('rsvp' => self::out($r, TJ_Rest::guests_load($ev['id'])), 'admitted' => $admitted);
  }
  /** v3.0.10: the organizer changes the RSVP details (RSVP by, extra guests, guest limit, questions, tell guests about changes). */
  public static function r_edit_rsvp($b, $p) {
    $u = self::organizer();
    $ev = self::owned_event($u, $p['id']);
    if (!is_array(self::g($ev, 'rsvp')) || empty($ev['rsvp']['on'])) self::fail(400, 'RSVP is turned off for this event. Turn it on in Edit event.');
    $v = array_merge($ev['rsvp'], $b, array('on' => true));
    $end = strtotime((string) $ev['endsAt']) * 1000;
    $ev['rsvp'] = self::clean_settings($v, $ev['rsvp'], $end);
    $ev['updatedAt'] = TJ_Store::now_iso();
    TJ_Store::save_event($ev);
    return array('rsvp' => self::public_info($ev, true));
  }
  /** v3.0.10: send an update to the guests (all, or one answer group) by email, plus a text to guests with a phone number. Every message shows in Admin → Emails & Texts. */
  public static function r_notify($b, $p) {
    $u = self::organizer();
    $ev = self::owned_event($u, $p['id']);
    $G = self::cfg();
    $admin = $u['role'] === 'admin';
    if (!$G['messaging'] && !$admin) self::fail(403, 'Sending updates to RSVP guests is turned off on this site');
    TJ_Rest::rate_limit('rsvpNotify', 20, 600);
    if (!$admin && self::sent_today($ev['id']) >= $G['messageLimit']) self::fail(429, 'You can send ' . $G['messageLimit'] . ' update' . ($G['messageLimit'] === 1 ? '' : 's') . ' per event a day. Please try again tomorrow.');
    $group = in_array(self::g($b, 'group'), self::$GROUPS, true) ? $b['group'] : null;
    if (!$group) self::fail(400, 'Choose who gets the update');
    $subject = trim((string) (is_scalar(self::g($b, 'subject')) ? $b['subject'] : ''));
    if ($subject === '') self::fail(400, 'Subject is required');
    if (self::len($subject) > 120) self::fail(400, 'Subject must be 120 characters or fewer');
    $message = trim(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', str_replace(array("\r\n", "\r"), "\n", (string) (is_scalar(self::g($b, 'message')) ? $b['message'] : ''))));
    if ($message === '') self::fail(400, 'Write your message');
    if (self::len($message) > 2000) self::fail(400, 'The message must be 2,000 characters or fewer');
    $to = array_values(array_filter(self::group(self::load($ev['id']), $group), function ($r) { return !empty($r['email']); }));
    if (!$to) self::fail(400, 'Nobody in that group yet');
    $sms = !empty($b['sms']) && ($G['messageSms'] || $admin);
    $o = self::owner($ev);
    $host = !empty($ev['organizerName']) ? $ev['organizerName'] : ($o ? ($o['organization'] ? $o['organization'] : $o['name']) : 'The host');
    $texts = 0;
    foreach ($to as $r) {
      TJ_Notify::mail($r['email'], $subject . ' · ' . $ev['title'], array('tag' => 'rsvp.update', 'heading' => $subject, 'preheader' => function_exists('mb_substr') ? mb_substr($message, 0, 120) : substr($message, 0, 120), 'replyTo' => $o && !empty($o['email']) ? $o['email'] : '',
        'body' => '<p>Hi ' . TJ_Notify::h(!empty($r['firstName']) ? $r['firstName'] : 'there') . ',</p><p>' . nl2br(TJ_Notify::h($message), false) . '</p><p style="color:#868e96">— ' . TJ_Notify::h($host) . '</p>' . TJ_Notify::detail_table(self::ev_rows($ev)),
        'cta' => array('label' => 'View my RSVP', 'url' => self::link($ev))));
      if ($sms && !empty($r['phone'])) { $t = self::sms_text($ev['title'] . ': ' . $subject . '. ' . $message); TJ_Notify::sms(array('to' => $r['phone'], 'tag' => 'rsvp.update', 'body' => function_exists('mb_substr') ? mb_substr($t, 0, 300) : substr($t, 0, 300))); $texts++; }
    }
    $all = self::msgs($ev['id']);
    $all[] = array('id' => 'rmg_' . bin2hex(random_bytes(8)), 'eventId' => $ev['id'], 'at' => TJ_Store::now_iso(), 'by' => (int) $u['id'], 'byName' => $u['name'], 'group' => $group, 'subject' => $subject, 'message' => $message, 'emails' => count($to), 'texts' => $texts);
    update_option('tj_rsvp_msgs_' . $ev['id'], array_slice($all, -50), false);
    return array('sent' => count($to), 'texts' => $texts, 'sentToday' => self::sent_today($ev['id']), 'limit' => (int) $G['messageLimit']);
  }
  /** v3.0.10: the organizer's RSVP events with their totals (#/rsvp-manager). Admins see every organizer's RSVP events. */
  public static function r_events($b) {
    $u = self::organizer();
    $admin = $u['role'] === 'admin';
    $rows = array();
    foreach (TJ_Store::events() as $ev) {
      if (!$admin && (int) $ev['organizerId'] !== (int) $u['id']) continue;
      $list = self::load($ev['id']);
      $r = self::g($ev, 'rsvp');
      if (!(is_array($r) && !empty($r['on'])) && !$list) continue;
      $rows[] = self::list_item($ev, $list);
    }
    $now = time();
    usort($rows, function ($a, $c) use ($now) {
      $ua = strtotime($a['endsAt'] ? $a['endsAt'] : $a['startsAt']) > $now; $uc = strtotime($c['endsAt'] ? $c['endsAt'] : $c['startsAt']) > $now;
      if ($ua !== $uc) return $ua ? -1 : 1;
      return $ua ? strcmp($a['startsAt'], $c['startsAt']) : strcmp($c['startsAt'], $a['startsAt']);
    });
    $t = array('total' => 0, 'yes' => 0, 'maybe' => 0, 'no' => 0, 'waitlist' => 0, 'people' => 0);
    foreach ($rows as $e) foreach ($t as $k => $_) $t[$k] += $e['counts'][$k];
    return array('events' => $rows, 'totals' => $t, 'plan' => self::plan($u), 'admin' => $admin, 'settings' => self::meta());
  }
  private static function admin() {
    $u = TJ_Rest::current_user();
    if (!$u) self::fail(401, 'Please log in first');
    if ($u['role'] !== 'admin') self::fail(403, 'Administrator access required');
    return $u;
  }
  public static function r_settings($b) { self::admin(); return array('settings' => self::cfg(), 'defaults' => self::$G_DEFAULT); }
  public static function r_settings_save($b) {
    self::admin();
    self::save_cfg(self::clean_global($b, self::cfg(), true));
    return array('settings' => self::cfg(), 'meta' => self::meta());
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
    $G = self::cfg();
    if (!$G['planOn']) self::fail(400, 'Every event already takes unlimited RSVP replies');
    if (!(class_exists('TJ_Woo') && TJ_Woo::active())) self::fail(400, 'Online payment is not available right now. Please contact TicketJunkies.');
    $pid = self::product_id();
    if (!$pid) self::fail(500, 'The Unlimited RSVP product could not be set up in the store');
    if (function_exists('wc_load_cart') && (!WC()->cart || !WC()->session)) wc_load_cart();
    if (!WC()->cart) self::fail(500, 'The store cart is unavailable');
    if (WC()->session && method_exists(WC()->session, 'set_customer_session_cookie')) WC()->session->set_customer_session_cookie(true);
    foreach (WC()->cart->get_cart() as $key => $item) if (isset($item['tjr'])) WC()->cart->remove_cart_item($key);
    self::$adding = true;
    try { $key = WC()->cart->add_to_cart($pid, 1, 0, array(), array('tjr' => array('userId' => (int) $u['id'], 'days' => (int) $G['days'], 'total' => (float) $G['price']))); }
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
    $G = self::cfg();
    $p->set_name('Unlimited RSVP (' . $G['days'] . ' days)');
    $p->set_regular_price((string) $G['price']);
    $p->set_virtual(true);
    $p->set_catalog_visibility('hidden');
    $p->set_tax_status('none');
    $p->set_manage_stock(false);
    $p->set_stock_status('instock');
    $p->set_reviews_allowed(false);
    $p->set_sold_individually(true);
    $p->set_status('publish');
    $p->set_description('TicketJunkies Unlimited RSVP: unlimited RSVP replies on all your events. Bought from RSVPs in the organizer dashboard.');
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
      $G = self::cfg();
      $item['data']->set_price(isset($item['tjr']['total']) ? (float) $item['tjr']['total'] : (float) $G['price']);
      $item['data']->set_name('Unlimited RSVP (' . (isset($item['tjr']['days']) ? (int) $item['tjr']['days'] : $G['days']) . ' days)');
    }
  }
  public static function fixed_quantity($html, $key, $item) { return isset($item['tjr']) ? sprintf('1 <input type="hidden" name="cart[%s][qty]" value="1" />', esc_attr($key)) : $html; }
  public static function quantity_editable($editable, $product = null, $item = null) { return is_array($item) && isset($item['tjr']) ? false : $editable; }
  public static function item_data($data, $item) {
    if (!isset($item['tjr'])) return $data;
    $data[] = array('key' => 'Plan', 'value' => 'Unlimited RSVP replies on all your events for ' . (isset($item['tjr']['days']) ? (int) $item['tjr']['days'] : self::DAYS) . ' days');
    return $data;
  }
  public static function line_item_meta($item, $key, $values, $order) {
    if (!isset($values['tjr'])) return;
    $item->add_meta_data('_tjr', $values['tjr'], true);
    $item->add_meta_data('Plan', 'Unlimited RSVP · ' . (isset($values['tjr']['days']) ? (int) $values['tjr']['days'] : self::DAYS) . ' days', true);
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
