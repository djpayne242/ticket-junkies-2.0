<?php
/**
 * Email campaigns.
 * Admin: email all organizers, all attendees, everyone, or the guests of one event.
 * Organizers: email the guests of their own events.
 * "People who might like it": guests of similar events (same category and/or organizer) who don't have tickets yet.
 * Send now or schedule for later (WP-Cron, every minute). Every email carries an unsubscribe link.
 */
if (!defined('ABSPATH')) exit;

class TJ_Campaigns {
  const OPT = 'tj_campaigns';
  const UNSUB = 'tj_unsubscribed';
  const SEEN = 'tj_campaign_seen';
  const HOOK = 'tj_campaign_tick';
  public static $MATCH = array('category', 'organizer', 'either');
  public static $AUD_LABEL = array('organizers' => 'All organizers', 'attendees' => 'All attendees', 'everyone' => 'Everyone (organizers + attendees)', 'myGuests' => 'All my past guests', 'similar' => 'People who might like the event');

  public static function init() {
    add_filter('cron_schedules', function ($s) { $s['tj_minute'] = array('interval' => 60, 'display' => 'Every minute (TicketJunkies)'); return $s; });
    add_action(self::HOOK, array(__CLASS__, 'tick'));
    add_action('init', function () { if (!wp_next_scheduled(TJ_Campaigns::HOOK)) wp_schedule_event(time() + 60, 'tj_minute', TJ_Campaigns::HOOK); });
    add_action('rest_api_init', array(__CLASS__, 'routes'));
  }

  // ---------- storage ----------
  public static function all() { $c = get_option(self::OPT, array()); return is_array($c) ? $c : array(); }
  private static function save_all($list) { update_option(self::OPT, array_slice(array_values($list), 0, 300), false); }
  public static function unsubscribed() { $u = get_option(self::UNSUB, array()); return is_array($u) ? $u : array(); }
  public static function settings() {
    $s = TJ_Store::settings();
    return array_merge(array('autoSuggest' => false, 'autoMatch' => 'either', 'autoDelayHours' => 1, 'autoSince' => ''), isset($s['campaigns']) && is_array($s['campaigns']) ? $s['campaigns'] : array());
  }
  private static function key() {
    $k = get_option('tj_unsub_key');
    if (!$k) { $k = bin2hex(random_bytes(24)); update_option('tj_unsub_key', $k, false); }
    return $k;
  }
  private static function lc($e) { return strtolower(trim((string) $e)); }
  public static function unsub_token($email) { return substr(hash_hmac('sha256', self::lc($email), self::key()), 0, 24); }
  public static function unsub_link($email) { return add_query_arg(array('e' => rawurlencode(self::lc($email)), 't' => self::unsub_token($email)), rest_url('tj/v1/unsubscribe')); }

  // ---------- audiences ----------
  public static function event_guests($ev_id) {
    $out = array();
    $add = function ($email, $name) use (&$out) { $k = TJ_Campaigns::lcs($email); if ($k !== '' && strpos($k, '@') !== false && !isset($out[$k])) $out[$k] = array('email' => $k, 'name' => (string) $name); };
    foreach (TJ_Store::orders() as $o) {
      if ($o['eventId'] !== $ev_id || (isset($o['status']) && $o['status'] === 'refunded')) continue;
      $add(isset($o['buyerEmail']) ? $o['buyerEmail'] : '', isset($o['buyerName']) ? $o['buyerName'] : '');
      foreach ((array) (isset($o['tickets']) ? $o['tickets'] : array()) as $t) $add(isset($t['holderEmail']) ? $t['holderEmail'] : '', isset($t['holderName']) ? $t['holderName'] : '');
    }
    return $out;
  }
  public static function lcs($e) { return self::lc($e); }
  private static function users_where($pred) {
    $out = array();
    foreach (TJ_Store::users() as $u) if (empty($u['suspended']) && $pred($u)) { $k = self::lc($u['email']); if ($k !== '') $out[$k] = array('email' => $k, 'name' => $u['name']); }
    return $out;
  }
  public static function audience($aud, $owner, $event_id, $match) {
    $out = array();
    $merge = function ($m) use (&$out) { foreach ($m as $k => $v) if (!isset($out[$k])) $out[$k] = $v; };
    $admin = $owner['role'] === 'admin';
    $mine = array_values(array_filter(TJ_Store::events(), function ($e) use ($admin, $owner) { return $admin || (int) $e['organizerId'] === (int) $owner['id']; }));
    $a = (string) $aud;
    if (in_array($a, array('organizers', 'attendees', 'everyone'), true) && !$admin) TJ_Rest::fail(403, 'Only administrators can email that group');
    if ($a === 'organizers') $merge(self::users_where(function ($u) { return $u['role'] === 'organizer'; }));
    elseif ($a === 'attendees') { $merge(self::users_where(function ($u) { return $u['role'] === 'user'; })); foreach (TJ_Store::events() as $e) $merge(self::event_guests($e['id'])); }
    elseif ($a === 'everyone') { $merge(self::users_where(function ($u) { return $u['role'] !== 'admin'; })); foreach (TJ_Store::events() as $e) $merge(self::event_guests($e['id'])); }
    elseif ($a === 'myGuests') { foreach ($mine as $e) $merge(self::event_guests($e['id'])); }
    elseif (strpos($a, 'event:') === 0) {
      $id = substr($a, 6); $ev = null;
      foreach ($mine as $e) if ($e['id'] === $id) $ev = $e;
      if (!$ev) TJ_Rest::fail(400, 'Pick one of your events');
      $merge(self::event_guests($ev['id']));
    } elseif ($a === 'similar') {
      $ev = TJ_Store::get_event((string) $event_id);
      if (!$ev) TJ_Rest::fail(400, 'Pick the event you want to promote');
      if (!$admin && (int) $ev['organizerId'] !== (int) $owner['id']) TJ_Rest::fail(403, 'You can only promote your own events');
      $s = self::settings();
      $how = in_array($match, self::$MATCH, true) ? $match : $s['autoMatch'];
      foreach ($mine as $e) {
        if ($e['id'] === $ev['id']) continue;
        $cat = (string) $e['category'] === (string) $ev['category']; $org = (int) $e['organizerId'] === (int) $ev['organizerId'];
        if ($how === 'category' ? $cat : ($how === 'organizer' ? $org : ($cat || $org))) $merge(self::event_guests($e['id']));
      }
      foreach (array_keys(self::event_guests($ev['id'])) as $k) unset($out[$k]);
    } else TJ_Rest::fail(400, 'Pick who should get this email');
    $un = self::unsubscribed();
    foreach (array_keys($out) as $k) if (isset($un[$k])) unset($out[$k]);
    return $out;
  }

  // ---------- email ----------
  public static function draft($ev) {
    $where = implode(', ', array_filter(array(isset($ev['venue']) ? $ev['venue'] : '', isset($ev['city']) ? $ev['city'] : ''), 'strlen'));
    $about = trim(preg_replace('/\s+/u', ' ', wp_strip_all_tags((string) (isset($ev['description']) ? $ev['description'] : ''))));
    if (function_exists('mb_strlen') && mb_strlen($about) > 170) $about = preg_replace('/\s+\S*$/u', '', mb_substr($about, 0, 170)) . '…';
    return array(
      'subject' => 'You might like this: ' . $ev['title'],
      'message' => "We thought you'd love this one!\n\n" . $ev['title'] . ' is happening on ' . TJ_Notify::when($ev['startsAt']) . ($where ? ' at ' . $where : '') . '.' . ($about ? "\n\n" . $about : '') . "\n\nTickets are on sale now on TicketJunkies. Grab yours before they're gone!",
    );
  }
  private static function abs_url($u) { return preg_match('~^https?://~i', $u) ? $u : untrailingslashit(TJ_Notify::site()) . '/' . ltrim($u, '/'); }
  public static function email_html($c, $r, $ev) {
    $h = array('TJ_Notify', 'h');
    $parts = preg_split('/\n{2,}/', (string) $c['message']);
    $first = preg_split('/\s+/', trim((string) $r['name']));
    $body = ($first && $first[0] !== '' ? '<p>Hi ' . TJ_Notify::h($first[0]) . ',</p>' : '');
    foreach ($parts as $p) $body .= '<p>' . nl2br(TJ_Notify::h($p), false) . '</p>';
    if ($ev) {
      if (!empty($ev['imageUrl'])) $body .= '<p style="margin:16px 0"><a href="' . TJ_Notify::h(TJ_Notify::event_link($ev)) . '"><img src="' . TJ_Notify::h(self::abs_url($ev['imageUrl'])) . '" alt="' . TJ_Notify::h($ev['title']) . '" width="544" style="display:block;width:100%;max-width:544px;height:auto;border-radius:12px;border:0"></a></p>';
      $body .= TJ_Notify::detail_table(array(
        array('Event', '<strong>' . TJ_Notify::h($ev['title']) . '</strong>'),
        array('When', TJ_Notify::h(TJ_Notify::when($ev['startsAt']))),
        array('Where', TJ_Notify::h(implode(', ', array_filter(array($ev['venue'], isset($ev['address']) ? $ev['address'] : '', $ev['city']), 'strlen')))),
      ));
    }
    return TJ_Notify::email_layout(array(
      'siteUrl' => TJ_Notify::site(), 'heading' => $c['subject'], 'preheader' => substr(preg_replace('/\s+/', ' ', (string) $c['message']), 0, 110), 'bodyHtml' => $body,
      'cta' => $ev ? array('label' => 'Get tickets', 'url' => TJ_Notify::event_link($ev)) : array('label' => 'Browse events', 'url' => TJ_Notify::site()),
      'footerNote' => !empty($c['fromName']) ? 'Sent by ' . $c['fromName'] . ' through TicketJunkies.' : '',
      'footerHtml' => "You're getting this because you have a TicketJunkies account or bought tickets on TicketJunkies. <a href=\"" . TJ_Notify::h(self::unsub_link($r['email'])) . '" style="color:#84d65f">Unsubscribe</a>',
    ));
  }
  private static function owner($c) {
    if (!empty($c['ownerId'])) { $u = TJ_Store::user_by_id($c['ownerId']); if ($u) return $u; }
    return $c['ownerRole'] === 'admin' ? array('id' => 0, 'role' => 'admin', 'suspended' => false) : null;
  }
  /** Sends one campaign (status scheduled → sent). Returns the number of people emailed. */
  public static function send(&$c) {
    $owner = self::owner($c);
    $ev = !empty($c['eventId']) ? TJ_Store::get_event($c['eventId']) : null;
    if (!empty($c['eventId']) && (!$ev || $ev['status'] === 'cancelled')) { $c['status'] = 'cancelled'; $c['detail'] = 'The event was removed or cancelled, so nothing was sent.'; return 0; }
    if (!$owner || !empty($owner['suspended'])) { $c['status'] = 'cancelled'; $c['detail'] = 'The sender account no longer exists or is suspended.'; return 0; }
    try { $list = array_values(self::audience($c['audience'], $owner, isset($c['eventId']) ? $c['eventId'] : '', isset($c['match']) ? $c['match'] : '')); }
    catch (TJ_Fail $e) { $c['status'] = 'failed'; $c['detail'] = $e->getMessage(); return 0; }
    foreach ($list as $r) {
      TJ_Notify::email(array('to' => $r['email'], 'subject' => $c['subject'], 'tag' => 'campaign', 'ref' => $c['id'], 'html' => self::email_html($c, $r, $ev),
        'text' => $c['subject'] . "\n\n" . $c['message'] . "\n\n" . ($ev ? 'Get tickets: ' . TJ_Notify::event_link($ev) . "\n\n" : '') . 'Unsubscribe: ' . self::unsub_link($r['email'])));
    }
    $c['status'] = 'sent'; $c['sentAt'] = TJ_Store::now_iso(); $c['sentCount'] = count($list);
    return count($list);
  }

  /** Every minute: create automatic suggestions for newly published events and send what is due. */
  public static function tick() {
    $lock = TJ_Store::lock('campaigns', 2);
    if (!$lock) return;
    try {
      $now = time();
      $S = self::settings();
      $list = self::all();
      $seen = get_option(self::SEEN, array()); if (!is_array($seen)) $seen = array();
      $changed = false; $seen_changed = false;
      foreach (TJ_Store::events() as $ev) {
        if ($ev['status'] !== 'published') continue;
        if (!isset($seen[$ev['id']])) { $seen[$ev['id']] = array('publishedAt' => TJ_Store::now_iso()); $seen_changed = true; }
        if (!$S['autoSuggest'] || !empty($seen[$ev['id']]['autoPromo'])) continue;
        if (TJ_Store::ts_ms($ev['startsAt']) < $now * 1000) continue;
        if ($S['autoSince'] && strcmp($seen[$ev['id']]['publishedAt'], $S['autoSince']) < 0) continue;
        $d = self::draft($ev);
        $c = array('id' => TJ_Store::new_id('cmp'), 'ownerId' => 0, 'ownerRole' => 'admin', 'fromName' => '', 'audience' => 'similar', 'match' => $S['autoMatch'], 'eventId' => $ev['id'],
          'subject' => $d['subject'], 'message' => $d['message'], 'sendAt' => TJ_Store::iso_from_ts($now + (int) $S['autoDelayHours'] * 3600), 'status' => 'scheduled', 'auto' => true, 'createdAt' => TJ_Store::now_iso());
        $seen[$ev['id']]['autoPromo'] = $c['id']; $seen_changed = true;
        array_unshift($list, $c); $changed = true;
      }
      foreach ($list as &$c) if ($c['status'] === 'scheduled' && TJ_Store::ts_ms($c['sendAt']) <= $now * 1000) { self::send($c); $changed = true; }
      unset($c);
      if ($seen_changed) update_option(self::SEEN, $seen, false);
      if ($changed) self::save_all($list);
    } finally { TJ_Store::unlock($lock); }
  }

  // ---------- REST ----------
  public static function routes() {
    $r = function ($method, $path, $fn) {
      register_rest_route('tj/v1', $path, array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        $body = in_array($req->get_method(), array('POST', 'PUT'), true) ? $req->get_json_params() : array();
        try { $res = new WP_REST_Response(call_user_func(array('TJ_Campaigns', $fn), $req, is_array($body) ? $body : array()), 200); }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj campaigns] ' . $e->getMessage()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    };
    $r('GET', '/campaigns', 'r_list');
    $r('GET', '/campaigns/count', 'r_count');
    $r('POST', '/campaigns/draft', 'r_draft');
    $r('POST', '/campaigns', 'r_create');
    $r('POST', '/campaigns/(?P<id>[\w-]+)/cancel', 'r_cancel');
    $r('PUT', '/admin/campaign-settings', 'r_settings');
    register_rest_route('tj/v1', '/unsubscribe', array('methods' => 'GET', 'permission_callback' => '__return_true', 'callback' => array(__CLASS__, 'r_unsubscribe')));
  }
  private static function organizer() {
    $u = TJ_Rest::current_user();
    if (!$u) TJ_Rest::fail(401, 'Please log in first');
    if ($u['role'] !== 'organizer' && $u['role'] !== 'admin') TJ_Rest::fail(403, 'Only organizer accounts can do this');
    return $u;
  }
  private static function view($c) {
    $ev = !empty($c['eventId']) ? TJ_Store::get_event($c['eventId']) : null;
    $gev = strpos((string) $c['audience'], 'event:') === 0 ? TJ_Store::get_event(substr($c['audience'], 6)) : null;
    $owner = !empty($c['ownerId']) ? TJ_Store::user_by_id($c['ownerId']) : null;
    return array(
      'id' => $c['id'], 'audience' => $c['audience'], 'audienceLabel' => $gev ? 'Guests of ' . $gev['title'] : (isset(self::$AUD_LABEL[$c['audience']]) ? self::$AUD_LABEL[$c['audience']] : $c['audience']),
      'eventId' => (string) (isset($c['eventId']) ? $c['eventId'] : ''), 'eventTitle' => $ev ? $ev['title'] : '', 'subject' => $c['subject'], 'message' => $c['message'], 'sendAt' => $c['sendAt'], 'status' => $c['status'],
      'sentAt' => isset($c['sentAt']) ? $c['sentAt'] : null, 'sentCount' => isset($c['sentCount']) ? (int) $c['sentCount'] : 0, 'auto' => !empty($c['auto']), 'detail' => isset($c['detail']) ? $c['detail'] : '', 'createdAt' => $c['createdAt'],
      'from' => !empty($c['auto']) ? 'Automatic suggestion' : ($owner ? ($owner['role'] === 'organizer' && $owner['organization'] !== '' ? $owner['organization'] : $owner['name']) : 'Admin'),
    );
  }
  private static function mine($c, $u) { return $u['role'] === 'admin' || (int) $c['ownerId'] === (int) $u['id']; }
  public static function r_list($req) {
    $u = self::organizer();
    $now = time() * 1000; $evs = array();
    foreach (TJ_Store::events() as $e) {
      if ($u['role'] !== 'admin' && (int) $e['organizerId'] !== (int) $u['id']) continue;
      if ($e['status'] === 'draft' && (int) $e['organizerId'] !== (int) $u['id']) continue;
      $end = !empty($e['endsAt']) ? $e['endsAt'] : $e['startsAt'];
      $evs[] = array('id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt'], 'status' => $e['status'], 'category' => $e['category'], 'upcoming' => TJ_Store::ts_ms($end) > $now, 'guests' => count(self::event_guests($e['id'])));
    }
    usort($evs, function ($a, $b) { return strcmp($b['startsAt'], $a['startsAt']); });
    $list = array();
    foreach (self::all() as $c) if (self::mine($c, $u)) { $list[] = self::view($c); if (count($list) >= 100) break; }
    return array('campaigns' => $list, 'events' => $evs, 'isAdmin' => $u['role'] === 'admin', 'settings' => $u['role'] === 'admin' ? self::settings() : null);
  }
  public static function r_count($req) {
    $u = self::organizer();
    return array('count' => count(self::audience((string) $req->get_param('audience'), $u, (string) $req->get_param('eventId'), (string) $req->get_param('match'))));
  }
  public static function r_draft($req, $b) {
    $u = self::organizer();
    $ev = TJ_Store::get_event(isset($b['eventId']) ? (string) $b['eventId'] : '');
    if (!$ev || ($u['role'] !== 'admin' && (int) $ev['organizerId'] !== (int) $u['id'])) TJ_Rest::fail(400, 'Pick one of your events first');
    return self::draft($ev);
  }
  public static function r_create($req, $b) {
    $u = self::organizer();
    $subject = trim(sanitize_text_field(isset($b['subject']) ? (string) $b['subject'] : ''));
    $message = trim(sanitize_textarea_field(isset($b['message']) ? (string) $b['message'] : ''));
    if ($subject === '') TJ_Rest::fail(400, 'Add a subject line');
    if (strlen($subject) > 150) TJ_Rest::fail(400, 'The subject is too long (150 characters max)');
    if ($message === '') TJ_Rest::fail(400, 'Write your message');
    if (strlen($message) > 5000) TJ_Rest::fail(400, 'The message is too long (5,000 characters max)');
    $event_id = isset($b['eventId']) ? (string) $b['eventId'] : '';
    $ev = $event_id !== '' ? TJ_Store::get_event($event_id) : null;
    if ($event_id !== '' && (!$ev || ($u['role'] !== 'admin' && (int) $ev['organizerId'] !== (int) $u['id']))) TJ_Rest::fail(400, 'Pick one of your events to promote');
    $match = isset($b['match']) && in_array($b['match'], self::$MATCH, true) ? $b['match'] : '';
    $aud = isset($b['audience']) ? (string) $b['audience'] : '';
    $count = count(self::audience($aud, $u, $event_id, $match));
    $from = $u['role'] === 'organizer' ? ($u['organization'] !== '' ? $u['organization'] : $u['name']) : '';
    if (!empty($b['test'])) {
      $c = array('subject' => '[TEST] ' . $subject, 'message' => $message, 'fromName' => $from);
      TJ_Notify::email(array('to' => $u['email'], 'subject' => $c['subject'], 'tag' => 'campaign.test', 'test' => true, 'html' => self::email_html($c, array('email' => $u['email'], 'name' => $u['name']), $ev), 'text' => $subject . "\n\n" . $message));
      return array('test' => true, 'sentTo' => $u['email'], 'count' => $count);
    }
    if (!$count) TJ_Rest::fail(400, 'Nobody is in that group yet, so there is no one to email');
    $list = self::all();
    if ($u['role'] !== 'admin') {
      $n = 0; $day = (time() - 86400) * 1000;
      foreach ($list as $c) if ((int) $c['ownerId'] === (int) $u['id'] && TJ_Store::ts_ms($c['createdAt']) > $day) $n++;
      if ($n >= 10) TJ_Rest::fail(429, 'You can create up to 10 email campaigns a day');
    }
    $send_at = time();
    if (!empty($b['sendAt'])) {
      $t = strtotime((string) $b['sendAt']);
      if (!$t) TJ_Rest::fail(400, 'Pick a valid date and time to send');
      if ($t < time() - 60) TJ_Rest::fail(400, 'Pick a time in the future (or choose Send now)');
      if ($t > time() + 366 * 86400) TJ_Rest::fail(400, 'You can schedule up to one year ahead');
      $send_at = $t;
    }
    $c = array('id' => TJ_Store::new_id('cmp'), 'ownerId' => (int) $u['id'], 'ownerRole' => $u['role'], 'fromName' => $from, 'audience' => $aud, 'match' => $match, 'eventId' => $event_id,
      'subject' => $subject, 'message' => $message, 'sendAt' => TJ_Store::iso_from_ts($send_at), 'status' => 'scheduled', 'auto' => false, 'createdAt' => TJ_Store::now_iso());
    $sent = null;
    if ($send_at <= time() + 1) $sent = self::send($c);
    array_unshift($list, $c);
    self::save_all($list);
    return array('campaign' => self::view($c), 'count' => $sent !== null ? $sent : $count);
  }
  public static function r_cancel($req) {
    $u = self::organizer();
    $id = (string) $req->get_param('id');
    $list = self::all(); $found = null;
    foreach ($list as $i => $c) if ($c['id'] === $id && self::mine($c, $u)) $found = $i;
    if ($found === null) TJ_Rest::fail(404, 'Campaign not found');
    if ($list[$found]['status'] !== 'scheduled') TJ_Rest::fail(400, 'Only scheduled emails can be cancelled');
    $list[$found]['status'] = 'cancelled';
    $list[$found]['detail'] = 'Cancelled by ' . $u['name'];
    self::save_all($list);
    return array('campaign' => self::view($list[$found]));
  }
  public static function r_settings($req, $b) {
    $u = TJ_Rest::current_user();
    if (!$u) TJ_Rest::fail(401, 'Please log in first');
    if ($u['role'] !== 'admin') TJ_Rest::fail(403, 'Administrator access required');
    $S = self::settings();
    if (array_key_exists('autoSuggest', $b)) { $on = (bool) $b['autoSuggest']; if ($on && !$S['autoSuggest']) $S['autoSince'] = TJ_Store::now_iso(); $S['autoSuggest'] = $on; }
    if (array_key_exists('autoMatch', $b)) { if (!in_array($b['autoMatch'], self::$MATCH, true)) TJ_Rest::fail(400, 'Pick how events are matched'); $S['autoMatch'] = $b['autoMatch']; }
    if (array_key_exists('autoDelayHours', $b)) { $n = (int) $b['autoDelayHours']; if (!in_array($n, array(0, 1, 6, 24, 48), true)) TJ_Rest::fail(400, 'Pick when to send'); $S['autoDelayHours'] = $n; }
    $all = TJ_Store::settings();
    $all['campaigns'] = $S;
    TJ_Store::save_settings($all);
    return array('settings' => $S);
  }
  public static function r_unsubscribe($req) {
    $e = self::lc($req->get_param('e'));
    $t = (string) $req->get_param('t');
    $ok = $e !== '' && strlen($t) === 24 && hash_equals(self::unsub_token($e), $t);
    if ($ok) { $u = self::unsubscribed(); $u[$e] = TJ_Store::now_iso(); update_option(self::UNSUB, $u, false); }
    $msg = $ok ? "<h1>You're unsubscribed</h1><p><strong>" . esc_html($e) . "</strong> won't get promotional emails from TicketJunkies any more. You'll still get your tickets and order emails.</p>" : '<h1>Link not valid</h1><p>This unsubscribe link is incomplete or has expired.</p>';
    while (ob_get_level() > 0) @ob_end_clean();
    status_header($ok ? 200 : 400);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    echo '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe</title></head><body style="font-family:system-ui,sans-serif;max-width:560px;margin:60px auto;padding:0 20px;color:#1b1f2a;text-align:center">' . $msg . '<p><a href="' . esc_url(home_url('/')) . '" style="color:#eb742a;font-weight:700">Back to TicketJunkies</a></p></body></html>';
    exit;
  }
}
