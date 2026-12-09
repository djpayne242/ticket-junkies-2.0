<?php
/**
 * Email campaigns.
 * Admin: email all organizers, all attendees, everyone, or the guests of chosen events.
 * Organizers: email the guests of their own events (current or past), or people who might like an event.
 * "People who might like it": guests of similar events (same category and/or organizer) who don't have tickets yet.
 * Send now or schedule. Big lists go out in batches in the background (WP-Cron, every minute).
 * Admin → Settings → Email contacts decides whose addresses are collected into the contacts list.
 * Every email carries an unsubscribe link.
 */
if (!defined('ABSPATH')) exit;

class TJ_Campaigns {
  const OPT = 'tj_campaigns';
  const UNSUB = 'tj_unsubscribed';
  const SEEN = 'tj_campaign_seen';
  const HOOK = 'tj_campaign_tick';
  const BATCH = 40;      // emails per minute in the background
  const NOW_BATCH = 25;  // emails sent straight away when you press Send now
  public static $MATCH = array('category', 'organizer', 'either');
  public static $SOURCES = array('attendeeAccounts', 'buyers', 'holders', 'organizerAccounts', 'organizerDirectory');
  public static $AUD_LABEL = array('organizers' => 'All organizers', 'attendees' => 'All attendees', 'everyone' => 'Everyone (organizers + attendees)', 'myGuests' => 'All my past guests', 'similar' => 'People who might like the event');

  public static function init() {
    add_filter('cron_schedules', function ($s) { $s['tj_minute'] = array('interval' => 60, 'display' => 'Every minute (TicketJunkies)'); return $s; });
    add_action(self::HOOK, array(__CLASS__, 'tick'));
    add_action('init', function () { if (!wp_next_scheduled(TJ_Campaigns::HOOK)) wp_schedule_event(time() + 60, 'tj_minute', TJ_Campaigns::HOOK); });
    add_action('rest_api_init', array(__CLASS__, 'routes'));
  }

  // ---------- storage & settings ----------
  public static function all() { $c = get_option(self::OPT, array()); return is_array($c) ? $c : array(); }
  private static function save_all($list) { update_option(self::OPT, array_slice(array_values($list), 0, 300), false); }
  public static function unsubscribed() { $u = get_option(self::UNSUB, array()); return is_array($u) ? $u : array(); }
  public static function settings() {
    $s = TJ_Store::settings();
    $c = array_merge(array('autoSuggest' => false, 'autoMatch' => 'either', 'autoDelayHours' => 1, 'autoSince' => '', 'organizerEmails' => true, 'orgDailyLimit' => 10),
      isset($s['campaigns']) && is_array($s['campaigns']) ? $s['campaigns'] : array());
    $src = isset($c['sources']) && is_array($c['sources']) ? $c['sources'] : array();
    $c['sources'] = array();
    foreach (self::$SOURCES as $k) $c['sources'][$k] = array_key_exists($k, $src) ? (bool) $src[$k] : true;
    $c['autoSuggest'] = (bool) $c['autoSuggest'];
    $c['organizerEmails'] = (bool) $c['organizerEmails'];
    $c['orgDailyLimit'] = max(1, (int) $c['orgDailyLimit']);
    $c['autoDelayHours'] = (int) $c['autoDelayHours'];
    return $c;
  }
  private static function key() {
    $k = get_option('tj_unsub_key');
    if (!$k) { $k = bin2hex(random_bytes(24)); update_option('tj_unsub_key', $k, false); }
    return $k;
  }
  public static function lc($e) { return strtolower(trim((string) $e)); }
  public static function unsub_token($email) { return substr(hash_hmac('sha256', self::lc($email), self::key()), 0, 24); }
  public static function unsub_link($email) { return add_query_arg(array('e' => rawurlencode(self::lc($email)), 't' => self::unsub_token($email)), rest_url('tj/v1/unsubscribe')); }
  public static function email_on() { $n = TJ_Store::settings(); return !empty($n['notifications']['emailEnabled']); }

  // ---------- contacts & audiences ----------
  /** Guests of one event: ticket buyers and/or guests named on tickets (per the Email contacts settings). */
  public static function event_guests($ev_id) {
    $S = self::settings(); $src = $S['sources'];
    $out = array();
    $add = function ($email, $name) use (&$out) { $k = TJ_Campaigns::lc($email); if (is_email($k) && !isset($out[$k])) $out[$k] = array('email' => $k, 'name' => (string) $name); };
    foreach (TJ_Store::orders() as $o) {
      if ($o['eventId'] !== $ev_id || (isset($o['status']) && $o['status'] === 'refunded')) continue;
      if ($src['buyers']) $add(isset($o['buyerEmail']) ? $o['buyerEmail'] : '', isset($o['buyerName']) ? $o['buyerName'] : '');
      if ($src['holders']) foreach ((array) (isset($o['tickets']) ? $o['tickets'] : array()) as $t) $add(isset($t['holderEmail']) ? $t['holderEmail'] : '', isset($t['holderName']) ? $t['holderName'] : '');
    }
    return $out;
  }
  /** The contacts list: attendees and organizers, collected from the sources ticked in Admin → Settings → Email contacts. */
  public static function contact_groups() {
    $S = self::settings(); $src = $S['sources'];
    $att = array(); $org = array();
    $put = function (&$m, $email, $name, $from) {
      $k = TJ_Campaigns::lc($email);
      if (!is_email($k)) return;
      if (isset($m[$k])) { if ($m[$k]['name'] === '' && $name) $m[$k]['name'] = (string) $name; $m[$k]['from'][$from] = true; }
      else $m[$k] = array('email' => $k, 'name' => (string) $name, 'from' => array($from => true));
    };
    $admins = array();
    foreach (TJ_Store::users() as $u) {
      if ($u['role'] === 'admin') { $admins[] = self::lc($u['email']); continue; }
      if (!empty($u['suspended'])) continue;
      if ($u['role'] === 'user' && $src['attendeeAccounts']) $put($att, $u['email'], $u['name'], 'Attendee account');
      if ($u['role'] === 'organizer' && $src['organizerAccounts']) $put($org, $u['email'], $u['organization'] !== '' ? $u['organization'] : $u['name'], 'Organizer account');
    }
    if ($src['organizerDirectory'] && class_exists('TJ_Directory')) foreach (TJ_Directory::organizers() as $o) $put($org, isset($o['email']) ? $o['email'] : '', isset($o['name']) ? $o['name'] : '', 'Organizer directory');
    foreach (TJ_Store::orders() as $o) {
      if (isset($o['status']) && $o['status'] === 'refunded') continue;
      if ($src['buyers']) $put($att, isset($o['buyerEmail']) ? $o['buyerEmail'] : '', isset($o['buyerName']) ? $o['buyerName'] : '', 'Ticket buyer');
      if ($src['holders']) foreach ((array) (isset($o['tickets']) ? $o['tickets'] : array()) as $t) $put($att, isset($t['holderEmail']) ? $t['holderEmail'] : '', isset($t['holderName']) ? $t['holderName'] : '', 'Guest on a ticket');
    }
    foreach ($admins as $k) { unset($att[$k]); unset($org[$k]); }
    foreach (array_keys($org) as $k) unset($att[$k]);
    return array('att' => $att, 'org' => $org);
  }
  public static function audience($aud, $owner, $event_id, $match) {
    $out = array();
    $merge = function ($m) use (&$out) { foreach ($m as $k => $v) if (!isset($out[$k])) $out[$k] = array('email' => $v['email'], 'name' => $v['name']); };
    $admin = $owner['role'] === 'admin';
    $mine = array_values(array_filter(TJ_Store::events(), function ($e) use ($admin, $owner) { return $admin || (int) $e['organizerId'] === (int) $owner['id']; }));
    $a = (string) $aud;
    if (in_array($a, array('organizers', 'attendees', 'everyone'), true) && !$admin) TJ_Rest::fail(403, 'Only administrators can email that group');
    if ($a === 'organizers') { $g = self::contact_groups(); $merge($g['org']); }
    elseif ($a === 'attendees') { $g = self::contact_groups(); $merge($g['att']); }
    elseif ($a === 'everyone') { $g = self::contact_groups(); $merge($g['org']); $merge($g['att']); }
    elseif ($a === 'myGuests') { foreach ($mine as $e) $merge(self::event_guests($e['id'])); }
    elseif (strpos($a, 'event:') === 0 || strpos($a, 'events:') === 0) {
      $ids = array_values(array_unique(array_filter(explode(',', substr($a, strpos($a, ':') + 1)), 'strlen')));
      if (!$ids) TJ_Rest::fail(400, 'Pick at least one event');
      foreach ($ids as $id) {
        $ev = null;
        foreach ($mine as $e) if ($e['id'] === $id) $ev = $e;
        if (!$ev) TJ_Rest::fail(400, 'Pick one of your events');
        $merge(self::event_guests($ev['id']));
      }
    } elseif ($a === 'similar') {
      $ev = TJ_Store::get_event((string) $event_id);
      if (!$ev) TJ_Rest::fail(400, 'Pick the event you want to promote');
      if (!$admin && (int) $ev['organizerId'] !== (int) $owner['id']) TJ_Rest::fail(403, 'You can only promote your own events');
      $S = self::settings();
      $how = in_array($match, self::$MATCH, true) ? $match : $S['autoMatch'];
      foreach ($mine as $e) {
        if ($e['id'] === $ev['id']) continue;
        $cat = (string) $e['category'] === (string) $ev['category']; $org = (int) $e['organizerId'] === (int) $ev['organizerId'];
        if ($how === 'category' ? $cat : ($how === 'organizer' ? $org : ($cat || $org))) $merge(self::event_guests($e['id']));
      }
      foreach (array_keys(self::event_guests($ev['id'])) as $k) unset($out[$k]); // they already have tickets
    } else TJ_Rest::fail(400, 'Pick who should get this email');
    $un = self::unsubscribed();
    foreach (array_keys($out) as $k) if (isset($un[$k])) unset($out[$k]);
    return $out;
  }

  // ---------- the email ----------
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
  /** Starts a campaign: works out who gets it and queues them; the queue is sent in batches. */
  public static function start(&$c, $now_batch = 0) {
    $S = self::settings();
    $owner = self::owner($c);
    $ev = !empty($c['eventId']) ? TJ_Store::get_event($c['eventId']) : null;
    if (!empty($c['eventId']) && (!$ev || $ev['status'] === 'cancelled')) { $c['status'] = 'cancelled'; $c['detail'] = 'The event was removed or cancelled, so nothing was sent.'; return 0; }
    if (!$owner || !empty($owner['suspended'])) { $c['status'] = 'cancelled'; $c['detail'] = 'The sender account no longer exists or is suspended.'; return 0; }
    if ($owner['role'] === 'organizer' && !$S['organizerEmails']) { $c['status'] = 'cancelled'; $c['detail'] = 'Guest emails from organizers are turned off in Admin → Settings.'; return 0; }
    try { $list = array_values(self::audience($c['audience'], $owner, isset($c['eventId']) ? $c['eventId'] : '', isset($c['match']) ? $c['match'] : '')); }
    catch (TJ_Fail $e) { $c['status'] = 'failed'; $c['detail'] = $e->getMessage(); return 0; }
    $c['status'] = 'sending'; $c['queue'] = $list; $c['total'] = count($list); $c['sentCount'] = 0; $c['startedAt'] = TJ_Store::now_iso();
    self::pump($c, $now_batch);
    return count($list);
  }
  public static function pump(&$c, $n) {
    $ev = !empty($c['eventId']) ? TJ_Store::get_event($c['eventId']) : null;
    $un = self::unsubscribed();
    $batch = array_splice($c['queue'], 0, max(0, (int) $n));
    foreach ($batch as $r) {
      if (isset($un[$r['email']])) { $c['total'] = max(0, (int) $c['total'] - 1); continue; }
      TJ_Notify::email(array('to' => $r['email'], 'subject' => $c['subject'], 'tag' => 'campaign', 'ref' => $c['id'], 'html' => self::email_html($c, $r, $ev), 'unsub' => self::unsub_link($r['email']),
        'text' => $c['subject'] . "\n\n" . $c['message'] . "\n\n" . ($ev ? 'Get tickets: ' . TJ_Notify::event_link($ev) . "\n\n" : '') . 'Unsubscribe: ' . self::unsub_link($r['email'])));
      $c['sentCount'] = (int) $c['sentCount'] + 1;
    }
    if (empty($c['queue'])) { unset($c['queue']); $c['status'] = 'sent'; $c['sentAt'] = TJ_Store::now_iso(); }
  }

  /** Every minute: automatic suggestions for newly published events, start what is due, send the next batch. */
  public static function tick() {
    $lock = TJ_Store::lock('campaigns', 2);
    if (!$lock) return;
    try {
      TJ_Store::flush_cache();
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
          'subject' => $d['subject'], 'message' => $d['message'], 'sendAt' => TJ_Store::iso_from_ts($now + $S['autoDelayHours'] * 3600), 'status' => 'scheduled', 'auto' => true, 'createdAt' => TJ_Store::now_iso());
        $seen[$ev['id']]['autoPromo'] = $c['id']; $seen_changed = true;
        array_unshift($list, $c); $changed = true;
      }
      foreach ($list as &$c) if ($c['status'] === 'scheduled' && TJ_Store::ts_ms($c['sendAt']) <= $now * 1000) { self::start($c, 0); $changed = true; }
      unset($c);
      $budget = self::BATCH;
      for ($i = count($list) - 1; $i >= 0 && $budget > 0; $i--) {
        if ($list[$i]['status'] !== 'sending') continue;
        $before = (int) $list[$i]['sentCount'];
        self::pump($list[$i], $budget);
        $budget -= max(1, (int) $list[$i]['sentCount'] - $before);
        $changed = true;
      }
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
        catch (Throwable $e) { error_log('[tj campaigns] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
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
    $r('GET', '/admin/contacts', 'r_contacts');
    register_rest_route('tj/v1', '/admin/contacts\.csv', array('methods' => 'GET', 'permission_callback' => '__return_true', 'callback' => array(__CLASS__, 'r_contacts_csv')));
    register_rest_route('tj/v1', '/unsubscribe', array('methods' => 'GET, POST', 'permission_callback' => '__return_true', 'callback' => array(__CLASS__, 'r_unsubscribe')));
  }
  private static function gate() {
    $u = TJ_Rest::current_user();
    if (!$u) TJ_Rest::fail(401, 'Please log in first');
    if ($u['role'] !== 'organizer' && $u['role'] !== 'admin') TJ_Rest::fail(403, 'Only organizer accounts can do this');
    $S = self::settings();
    if ($u['role'] === 'organizer' && !$S['organizerEmails']) TJ_Rest::fail(403, 'Guest emails are turned off by the TicketJunkies administrator.');
    return $u;
  }
  private static function admin() {
    $u = TJ_Rest::current_user();
    if (!$u) TJ_Rest::fail(401, 'Please log in first');
    if ($u['role'] !== 'admin') TJ_Rest::fail(403, 'Administrator access required');
    return $u;
  }
  private static function aud_label($a) {
    if (!preg_match('/^events?:(.*)$/', (string) $a, $m)) return isset(self::$AUD_LABEL[$a]) ? self::$AUD_LABEL[$a] : (string) $a;
    $t = array();
    foreach (array_filter(explode(',', $m[1]), 'strlen') as $id) { $e = TJ_Store::get_event($id); if ($e) $t[] = $e['title']; }
    if (!$t) return 'Guests of removed events';
    return 'Guests of ' . (count($t) > 2 ? $t[0] . ', ' . $t[1] . ' + ' . (count($t) - 2) . ' more' : implode(' & ', $t));
  }
  private static function view($c) {
    $ev = !empty($c['eventId']) ? TJ_Store::get_event($c['eventId']) : null;
    $owner = !empty($c['ownerId']) ? TJ_Store::user_by_id($c['ownerId']) : null;
    $sent = isset($c['sentCount']) ? (int) $c['sentCount'] : 0;
    return array(
      'id' => $c['id'], 'audience' => $c['audience'], 'audienceLabel' => self::aud_label($c['audience']),
      'eventId' => (string) (isset($c['eventId']) ? $c['eventId'] : ''), 'eventTitle' => $ev ? $ev['title'] : '', 'subject' => $c['subject'], 'message' => $c['message'], 'sendAt' => $c['sendAt'], 'status' => $c['status'],
      'sentAt' => isset($c['sentAt']) ? $c['sentAt'] : null, 'sentCount' => $sent, 'total' => isset($c['total']) ? (int) $c['total'] : $sent, 'auto' => !empty($c['auto']), 'detail' => isset($c['detail']) ? $c['detail'] : '', 'createdAt' => $c['createdAt'],
      'from' => !empty($c['auto']) ? 'Automatic suggestion' : ($owner ? ($owner['role'] === 'organizer' && $owner['organization'] !== '' ? $owner['organization'] : $owner['name']) : 'Admin'),
    );
  }
  private static function mine($c, $u) { return $u['role'] === 'admin' || (int) $c['ownerId'] === (int) $u['id']; }
  public static function r_list($req) {
    $u = self::gate();
    $S = self::settings();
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
    return array('campaigns' => $list, 'events' => $evs, 'isAdmin' => $u['role'] === 'admin', 'settings' => $u['role'] === 'admin' ? $S : null, 'emailOn' => self::email_on(), 'dailyLimit' => $S['orgDailyLimit']);
  }
  public static function r_count($req) {
    $u = self::gate();
    return array('count' => count(self::audience((string) $req->get_param('audience'), $u, (string) $req->get_param('eventId'), (string) $req->get_param('match'))));
  }
  public static function r_draft($req, $b) {
    $u = self::gate();
    $ev = TJ_Store::get_event(isset($b['eventId']) ? (string) $b['eventId'] : '');
    if (!$ev || ($u['role'] !== 'admin' && (int) $ev['organizerId'] !== (int) $u['id'])) TJ_Rest::fail(400, 'Pick one of your events first');
    return self::draft($ev);
  }
  public static function r_create($req, $b) {
    $u = self::gate();
    $S = self::settings();
    $subject = trim(sanitize_text_field(isset($b['subject']) ? (string) $b['subject'] : ''));
    $message = trim(sanitize_textarea_field(isset($b['message']) ? (string) $b['message'] : ''));
    if ($subject === '') TJ_Rest::fail(400, 'Add a subject line');
    if (strlen($subject) > 150) TJ_Rest::fail(400, 'The subject is too long (150 characters max)');
    if ($message === '') TJ_Rest::fail(400, 'Write your message');
    if (strlen($message) > 5000) TJ_Rest::fail(400, 'The message is too long (5,000 characters max)');
    $event_id = isset($b['eventId']) ? (string) $b['eventId'] : '';
    $ev = $event_id !== '' ? TJ_Store::get_event($event_id) : null;
    if ($event_id !== '' && (!$ev || ($u['role'] !== 'admin' && (int) $ev['organizerId'] !== (int) $u['id']))) TJ_Rest::fail(400, 'Pick one of your events to link');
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
    $lock = TJ_Store::lock('campaigns', 10);
    try {
      $list = self::all();
      if ($u['role'] !== 'admin') {
        $n = 0; $day = (time() - 86400) * 1000;
        foreach ($list as $c) if ((int) $c['ownerId'] === (int) $u['id'] && TJ_Store::ts_ms($c['createdAt']) > $day) $n++;
        if ($n >= $S['orgDailyLimit']) TJ_Rest::fail(429, 'You can create up to ' . $S['orgDailyLimit'] . ' email campaigns a day');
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
      $started = null;
      if ($send_at <= time() + 1) $started = self::start($c, self::NOW_BATCH);
      array_unshift($list, $c);
      self::save_all($list);
    } finally { TJ_Store::unlock($lock); }
    return array('campaign' => self::view($c), 'count' => $started !== null ? $started : $count);
  }
  public static function r_cancel($req) {
    $u = self::gate();
    $id = (string) $req->get_param('id');
    $lock = TJ_Store::lock('campaigns', 10);
    try {
      $list = self::all(); $found = null;
      foreach ($list as $i => $c) if ($c['id'] === $id && self::mine($c, $u)) $found = $i;
      if ($found === null) TJ_Rest::fail(404, 'Campaign not found');
      $c = &$list[$found];
      if ($c['status'] !== 'scheduled' && $c['status'] !== 'sending') TJ_Rest::fail(400, 'Only scheduled emails can be cancelled');
      $left = isset($c['queue']) ? count($c['queue']) : 0;
      unset($c['queue']);
      $c['detail'] = $c['status'] === 'sending' ? 'Stopped by ' . $u['name'] . ' after ' . (int) $c['sentCount'] . ' emails (' . $left . ' not sent)' : 'Cancelled by ' . $u['name'];
      $c['status'] = 'cancelled';
      $view = self::view($c);
      unset($c);
      self::save_all($list);
    } finally { TJ_Store::unlock($lock); }
    return array('campaign' => $view);
  }
  public static function contacts_summary() {
    $g = self::contact_groups();
    $un = self::unsubscribed();
    $u = 0; $by = array();
    foreach (array($g['att'], $g['org']) as $m) foreach ($m as $k => $c) { if (isset($un[$k])) $u++; foreach (array_keys($c['from']) as $f) $by[$f] = (isset($by[$f]) ? $by[$f] : 0) + 1; }
    return array('attendees' => count($g['att']), 'organizers' => count($g['org']), 'unsubscribed' => $u, 'bySource' => (object) $by, 'emailOn' => self::email_on());
  }
  public static function r_settings($req, $b) {
    self::admin();
    $S = self::settings();
    if (array_key_exists('autoSuggest', $b)) { $on = (bool) $b['autoSuggest']; if ($on && !$S['autoSuggest']) $S['autoSince'] = TJ_Store::now_iso(); $S['autoSuggest'] = $on; }
    if (array_key_exists('autoMatch', $b)) { if (!in_array($b['autoMatch'], self::$MATCH, true)) TJ_Rest::fail(400, 'Pick how events are matched'); $S['autoMatch'] = $b['autoMatch']; }
    if (array_key_exists('autoDelayHours', $b)) { $n = (int) $b['autoDelayHours']; if (!in_array($n, array(0, 1, 6, 24, 48), true)) TJ_Rest::fail(400, 'Pick when to send'); $S['autoDelayHours'] = $n; }
    if (array_key_exists('organizerEmails', $b)) $S['organizerEmails'] = (bool) $b['organizerEmails'];
    if (array_key_exists('orgDailyLimit', $b)) { $n = $b['orgDailyLimit']; if (!is_numeric($n) || (int) $n != $n || $n < 1 || $n > 100) TJ_Rest::fail(400, 'The daily limit must be between 1 and 100'); $S['orgDailyLimit'] = (int) $n; }
    if (isset($b['sources']) && is_array($b['sources'])) foreach (self::$SOURCES as $k) if (array_key_exists($k, $b['sources'])) $S['sources'][$k] = (bool) $b['sources'][$k];
    $all = TJ_Store::settings();
    $all['campaigns'] = $S;
    TJ_Store::save_settings($all);
    TJ_Store::flush_cache();
    return array('settings' => self::settings(), 'contacts' => self::contacts_summary());
  }
  public static function r_contacts($req) { self::admin(); return self::contacts_summary(); }
  public static function r_contacts_csv($req) {
    try { self::admin(); }
    catch (TJ_Fail $e) { return new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
    $g = self::contact_groups();
    $un = self::unsubscribed();
    $cell = function ($v) { $v = (string) $v; if (preg_match('/^[=+\-@]/', $v)) $v = "'" . $v; return preg_match('/[",\r\n]/', $v) ? '"' . str_replace('"', '""', $v) . '"' : $v; };
    $out = "\xEF\xBB\xBF" . "Email,Name,Type,Collected from,Unsubscribed\r\n";
    foreach (array(array($g['org'], 'Organizer'), array($g['att'], 'Attendee')) as $pair) foreach ($pair[0] as $k => $c)
      $out .= implode(',', array_map($cell, array($c['email'], $c['name'], $pair[1], implode('; ', array_keys($c['from'])), isset($un[$k]) ? 'Yes' : ''))) . "\r\n";
    while (ob_get_level() > 0) @ob_end_clean();
    status_header(200);
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="TicketJunkies-contacts.csv"');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo $out; // CSV
    exit;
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
