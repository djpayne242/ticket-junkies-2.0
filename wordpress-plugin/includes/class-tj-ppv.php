<?php
/**
 * Pay-per-view (same rules as ppv.mjs on the stand-alone site).
 * Video: Cloudflare Stream. The organizer streams to a Cloudflare "live input" (RTMPS or SRT from OBS or a phone app);
 * viewers watch on the event's watch page through a signed player link that only a valid code unlocks.
 * Codes: every ticket of a PPV event is one watch code (TJ-XXXXXXXX). A code links to the first device that uses it;
 * that device can rejoin any time, other devices are refused until the organizer or an admin resets it.
 * Replay: until the event ends + replayHours. Organizers' PPV events go live only after an admin approves them.
 * Settings: option tj_ppv_settings. Per event: option tj_ppv_<eventId> = { locks, free }.
 */
if (!defined('ABSPATH')) exit;

class TJ_Ppv {
  const CF_API = 'https://api.cloudflare.com/client/v4';
  const TIER_NAME = "\u{1F4FA} Watch code";
  public static $DEFAULTS = array('on' => false, 'mode' => 'test', 'accountId' => '', 'apiToken' => '', 'customerCode' => '', 'keyId' => '', 'keyPem' => '',
    'requireApproval' => true, 'replayHours' => 48, 'maxReplayHours' => 720, 'maxPerOrder' => 10, 'earlyMinutes' => 30);
  public static $BAD_ORDER = array('refunded', 'cancelled', 'failed', 'awaiting_payment', 'pending');

  public static function init() { add_action('rest_api_init', array(__CLASS__, 'routes')); }

  // ------------------------------------------------------------------ helpers
  private static function fail($s, $m) { TJ_Rest::fail($s, $m); }
  private static function g($a, $k, $d = null) { return is_array($a) && array_key_exists($k, $a) ? $a[$k] : $d; }
  private static function s($v, $max) { $v = is_scalar($v) ? (string) $v : ''; $v = trim(preg_replace('/[\x00-\x1F\x7F]/', '', $v)); return substr($v, 0, $max); }
  private static function int($v, $lo, $hi, $d) { return is_numeric($v) ? (int) min($hi, max($lo, round((float) $v))) : $d; }
  private static function iso($ms) { return gmdate('Y-m-d\TH:i:s', (int) floor($ms / 1000)) . '.000Z'; }
  private static function ms($iso) { return TJ_Store::ts_ms($iso); }
  private static function now_iso() { return TJ_Store::now_iso(); }
  public static function customer_code($v) {
    $t = strtolower(self::s($v, 300));
    if (preg_match('/customer-([a-z0-9]+)\.cloudflarestream\.com/', $t, $m)) return $m[1];
    return preg_match('/^[a-z0-9]{4,64}$/', $t) ? $t : '';
  }
  public static function clean_code($c) {
    $x = preg_replace('/[^A-Z0-9]/', '', strtoupper((string) $c));
    return substr(strpos($x, 'TJ') === 0 ? 'TJ-' . substr($x, 2) : 'TJ-' . $x, 0, 11);
  }
  private static function api_base() { $b = get_option('tj_ppv_api_base', ''); return is_string($b) && preg_match('~^https?://~', $b) ? $b : self::CF_API; } // test hook only

  // ------------------------------------------------------------------ settings
  public static function clean_settings($r, $old) {
    $d = array_merge(self::$DEFAULTS, is_array($old) ? $old : array()); $r = is_array($r) ? $r : array();
    if (isset($r['on']) && is_bool($r['on'])) $d['on'] = $r['on'];
    if (isset($r['mode']) && in_array($r['mode'], array('test', 'live'), true)) $d['mode'] = $r['mode'];
    if (array_key_exists('accountId', $r)) $d['accountId'] = strtolower(preg_replace('/[^a-f0-9]/i', '', self::s($r['accountId'], 64)));
    if (isset($r['apiToken']) && is_string($r['apiToken']) && trim($r['apiToken']) !== '') $d['apiToken'] = preg_replace('/\s/', '', self::s($r['apiToken'], 200));
    if (self::g($r, 'clearToken') === true) $d['apiToken'] = '';
    if (array_key_exists('customerCode', $r)) $d['customerCode'] = self::customer_code($r['customerCode']);
    if (isset($r['keyId']) && is_string($r['keyId']) && trim($r['keyId']) !== '') $d['keyId'] = preg_replace('/[^a-z0-9]/i', '', self::s($r['keyId'], 64));
    if (isset($r['keyPem']) && is_string($r['keyPem']) && trim($r['keyPem']) !== '') $d['keyPem'] = preg_replace('/\s/', '', self::s($r['keyPem'], 8000));
    if (self::g($r, 'clearKey') === true) { $d['keyId'] = ''; $d['keyPem'] = ''; }
    if (isset($r['requireApproval']) && is_bool($r['requireApproval'])) $d['requireApproval'] = $r['requireApproval'];
    $d['maxReplayHours'] = self::int(self::g($r, 'maxReplayHours', $d['maxReplayHours']), 0, 8760, 720);
    $d['replayHours'] = self::int(self::g($r, 'replayHours', $d['replayHours']), 0, $d['maxReplayHours'], 48);
    $d['maxPerOrder'] = self::int(self::g($r, 'maxPerOrder', $d['maxPerOrder']), 1, 100, 10);
    $d['earlyMinutes'] = self::int(self::g($r, 'earlyMinutes', $d['earlyMinutes']), 0, 240, 30);
    $d['on'] = (bool) $d['on']; $d['requireApproval'] = (bool) $d['requireApproval'];
    return $d;
  }
  public static function cfg() { $o = get_option('tj_ppv_settings', array()); if (is_string($o) && $o !== '') $o = json_decode($o, true); return self::clean_settings(array(), is_array($o) ? $o : array()); }
  private static function save_cfg($c) { update_option('tj_ppv_settings', wp_json_encode($c), false); }
  private static function mask($t) { return $t ? '•••• ' . substr($t, -4) : ''; }
  public static function view($c) {
    return array('on' => (bool) $c['on'], 'mode' => $c['mode'], 'accountId' => $c['accountId'], 'customerCode' => $c['customerCode'], 'requireApproval' => (bool) $c['requireApproval'],
      'replayHours' => $c['replayHours'], 'maxReplayHours' => $c['maxReplayHours'], 'maxPerOrder' => $c['maxPerOrder'], 'earlyMinutes' => $c['earlyMinutes'],
      'tokenSaved' => $c['apiToken'] !== '', 'tokenHint' => self::mask($c['apiToken']), 'keySaved' => $c['keyId'] !== '' && $c['keyPem'] !== '', 'keyId' => $c['keyId'],
      'ready' => $c['mode'] === 'test' || ($c['accountId'] && $c['apiToken'] && $c['customerCode']), 'testApi' => self::api_base() !== self::CF_API);
  }
  public static function missing($c) {
    if ($c['mode'] === 'test') return array();
    $m = array();
    if (!$c['accountId']) $m[] = 'Cloudflare Account ID';
    if (!$c['apiToken']) $m[] = 'Cloudflare API token';
    if (!$c['customerCode']) $m[] = 'Customer subdomain code';
    return $m;
  }
  public static function meta() { $c = self::cfg(); return array('on' => $c['on'], 'test' => $c['mode'] === 'test', 'replayHours' => $c['replayHours'], 'maxReplayHours' => $c['maxReplayHours'], 'maxPerOrder' => $c['maxPerOrder'], 'requireApproval' => $c['requireApproval']); }

  // ------------------------------------------------------------------ event part (called from TJ_Rest::validate_event)
  public static function is_ppv($b, $existing) { $p = self::g($b, 'ppv'); return (is_array($p) && !empty($p['on'])) || ($existing && is_array(self::g($existing, 'ppv')) && !empty($existing['ppv']['on'])); }
  public static function clean_event($v, $old) {
    $cfg = self::cfg();
    if (!(is_array($old) && !empty($old['on'])) && !$cfg['on']) self::fail(400, 'Pay-per-view is turned off on this site. The admin can turn it on in Admin → Settings → Pay-per-view.');
    if (!is_array($v) || empty($v['on'])) $v = is_array($old) ? $old : array('on' => true);
    $o = is_array($old) && !empty($old['on']) ? $old : array();
    $rh = self::g($v, 'replayHours'); $rh = ($rh === null || $rh === '') ? self::g($o, 'replayHours', $cfg['replayHours']) : $rh;
    if (!is_numeric($rh) || (float) $rh != (int) $rh || $rh < 0 || $rh > $cfg['maxReplayHours']) self::fail(400, 'Replay hours must be a whole number from 0 to ' . $cfg['maxReplayHours']);
    $mp = self::g($v, 'maxPerOrder'); $mp = ($mp === null || $mp === '') ? self::g($o, 'maxPerOrder', $cfg['maxPerOrder']) : $mp;
    if (!is_numeric($mp) || (float) $mp != (int) $mp || $mp < 1 || $mp > $cfg['maxPerOrder']) self::fail(400, 'Codes per order must be from 1 to ' . $cfg['maxPerOrder']);
    return array('on' => true, 'replayHours' => (int) $rh, 'maxPerOrder' => (int) $mp,
      'review' => self::g($o, 'review', 'pending'), 'reviewNote' => (string) self::g($o, 'reviewNote', ''), 'approved' => (bool) self::g($o, 'approved', false), 'wantStatus' => (string) self::g($o, 'wantStatus', ''),
      'stopped' => (bool) self::g($o, 'stopped', false), 'input' => self::g($o, 'input'), 'oldInputs' => (array) self::g($o, 'oldInputs', array()), 'test' => (bool) self::g($o, 'test', $cfg['mode'] === 'test'));
  }
  /** Approval gate after the event was checked. Returns 'pending' / 'series' / ''. */
  public static function gate(&$data, $user) {
    if (empty($data['ppv'])) return '';
    if (self::g($data, 'schedule') === 'series') return 'series';
    $cfg = self::cfg(); $p = &$data['ppv'];
    $live = $data['status'] === 'published' || $data['status'] === 'private';
    if ($user['role'] === 'admin' || !$cfg['requireApproval']) {
      if (empty($p['approved']) && $live) { $p['approved'] = true; $p['review'] = 'approved'; $p['wantStatus'] = ''; }
      return '';
    }
    if (!empty($p['approved'])) return '';
    if ($live) { $p['wantStatus'] = $data['status']; $data['status'] = 'draft'; }
    if ($p['review'] === 'rejected' && $p['wantStatus']) $p['review'] = 'pending';
    return $p['review'] === 'pending' ? 'pending' : '';
  }
  public static function public_info($ev, $own) {
    $p = self::g($ev, 'ppv'); if (!is_array($p) || empty($p['on'])) return null;
    $o = array('on' => true, 'replayHours' => (int) $p['replayHours'], 'maxPerOrder' => (int) $p['maxPerOrder'], 'review' => (string) $p['review'], 'approved' => !empty($p['approved']), 'stopped' => !empty($p['stopped']));
    if ($own) { $o['reviewNote'] = (string) self::g($p, 'reviewNote', ''); $o['wantStatus'] = (string) self::g($p, 'wantStatus', ''); }
    return $o;
  }
  public static function window($ev, $cfg = null) {
    $cfg = $cfg ? $cfg : self::cfg();
    $start = self::ms($ev['startsAt']); $end = self::ms($ev['endsAt'] ? $ev['endsAt'] : $ev['startsAt']);
    $opens = $start - $cfg['earlyMinutes'] * 60000;
    $hours = is_array(self::g($ev, 'ppv')) ? (int) self::g($ev['ppv'], 'replayHours', $cfg['replayHours']) : $cfg['replayHours'];
    $until = $end + $hours * 3600000;
    $now = floor(microtime(true) * 1000);
    $state = $now < $opens ? 'soon' : ($now < $start ? 'starting' : ($now < $end ? 'live' : ($now < $until ? 'replay' : 'over')));
    return array('state' => $state, 'opens' => self::iso($opens), 'startsAt' => self::iso($start), 'endsAt' => self::iso($end), 'replayUntil' => self::iso($until), 'replayHours' => $hours);
  }
  public static function watch_link($ev) { return TJ_Notify::route('#/watch/' . $ev['id']); }

  // ------------------------------------------------------------------ codes and device locks
  public static function store($eid) { $o = get_option('tj_ppv_' . $eid, array()); if (is_string($o) && $o !== '') $o = json_decode($o, true); $o = is_array($o) ? $o : array(); return array('locks' => is_array(self::g($o, 'locks')) ? $o['locks'] : array(), 'free' => is_array(self::g($o, 'free')) ? array_values($o['free']) : array()); }
  private static function save_store($eid, $st) { update_option('tj_ppv_' . $eid, wp_json_encode(array('locks' => (object) $st['locks'], 'free' => array_values($st['free']))), false); }
  public static function delete_event($eid) { delete_option('tj_ppv_' . $eid); }
  public static function codes($ev, $st = null) {
    $st = $st ? $st : self::store($ev['id']); $out = array();
    foreach (TJ_Store::orders() as $o) {
      if ($o['eventId'] !== $ev['id']) continue;
      foreach ((array) self::g($o, 'tickets', array()) as $t) $out[] = array('code' => $t['code'], 'kind' => !empty($o['comp']) ? 'comp' : 'ticket', 'orderId' => $o['id'], 'buyerName' => self::g($t, 'holderName') ? $t['holderName'] : (string) self::g($o, 'buyerName', ''), 'buyerEmail' => (string) self::g($o, 'buyerEmail', ''), 'void' => in_array($o['status'], self::$BAD_ORDER, true), 'test' => !empty($o['test']), 'createdAt' => (string) self::g($o, 'createdAt', ''));
    }
    foreach ($st['free'] as $f) $out[] = array('code' => $f['code'], 'kind' => 'free', 'orderId' => '', 'buyerName' => self::g($f, 'note') ? $f['note'] : 'Free code', 'buyerEmail' => '', 'void' => false, 'createdAt' => (string) self::g($f, 'at', ''), 'by' => (string) self::g($f, 'by', ''));
    foreach ($out as &$c) {
      $l = self::g($st['locks'], $c['code']);
      $c['inUse'] = is_array($l) && !empty($l['device']); $c['linkedAt'] = is_array($l) ? self::g($l, 'at') : null; $c['lastSeen'] = is_array($l) ? self::g($l, 'lastSeen') : null;
      $c['device'] = is_array($l) ? (string) self::g($l, 'ua', '') : ''; $c['blocked'] = is_array($l) && !empty($l['blocked']); $c['resets'] = is_array($l) ? (int) self::g($l, 'resets', 0) : 0;
    }
    unset($c);
    return $out;
  }
  private static function counts($codes) {
    $n = array('codes' => 0, 'inUse' => 0, 'blocked' => 0, 'free' => 0);
    foreach ($codes as $c) { if (!$c['void']) $n['codes']++; if ($c['inUse'] && !$c['void']) $n['inUse']++; if ($c['blocked']) $n['blocked']++; if ($c['kind'] === 'free') $n['free']++; }
    return $n;
  }
  private static function device_hash($d) { return substr(hash('sha256', 'tj-ppv|' . $d), 0, 32); }

  // ------------------------------------------------------------------ Cloudflare
  private static function cf($method, $path, $body = null, $cfg = null) {
    $cfg = $cfg ? $cfg : self::cfg();
    $args = array('method' => $method, 'timeout' => 15, 'headers' => array('Authorization' => 'Bearer ' . $cfg['apiToken'], 'Content-Type' => 'application/json'));
    if ($body !== null) $args['body'] = wp_json_encode($body);
    $r = wp_remote_request(rtrim(self::api_base(), '/') . $path, $args);
    if (is_wp_error($r)) self::fail(502, 'Could not reach Cloudflare: ' . $r->get_error_message());
    $code = (int) wp_remote_retrieve_response_code($r);
    $j = json_decode((string) wp_remote_retrieve_body($r), true);
    if (!is_array($j) || self::g($j, 'success') === false || $code < 200 || $code >= 300) {
      $msg = is_array($j) && !empty($j['errors'][0]['message']) ? $j['errors'][0]['message'] : 'Cloudflare answered ' . $code;
      self::fail($code === 401 || $code === 403 ? 400 : 502, 'Cloudflare: ' . $msg);
    }
    return self::g($j, 'result');
  }
  private static function acct($cfg) { return '/accounts/' . $cfg['accountId'] . '/stream'; }
  private static function input_out($r) {
    return array('uid' => (string) $r['uid'], 'created' => (string) self::g($r, 'created', self::now_iso()),
      'rtmpsUrl' => (string) (self::g(self::g($r, 'rtmps'), 'url') ? $r['rtmps']['url'] : 'rtmps://live.cloudflare.com:443/live/'), 'streamKey' => (string) self::g(self::g($r, 'rtmps'), 'streamKey', ''),
      'srtUrl' => (string) self::g(self::g($r, 'srt'), 'url', ''), 'srtStreamId' => (string) self::g(self::g($r, 'srt'), 'streamId', ''), 'srtPassphrase' => (string) self::g(self::g($r, 'srt'), 'passphrase', ''));
  }
  private static function test_input() {
    $k = bin2hex(random_bytes(16));
    return array('uid' => 'test_' . bin2hex(random_bytes(8)), 'created' => self::now_iso(), 'test' => true, 'rtmpsUrl' => 'rtmps://live.cloudflare.com:443/live/', 'streamKey' => 'TEST-' . $k,
      'srtUrl' => 'srt://live.cloudflare.com:778', 'srtStreamId' => 'TEST-' . substr($k, 0, 16), 'srtPassphrase' => 'TEST-' . substr($k, 16));
  }
  private static function is_test($ev, $cfg) { $i = self::g($ev['ppv'], 'input'); return $cfg['mode'] === 'test' || !is_array($i) || !empty($i['test']); }
  private static function b64u($s) { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
  public static function sign_token($uid, $keyId, $pemB64, $exp) {
    $pem = base64_decode($pemB64);
    $data = self::b64u(wp_json_encode(array('alg' => 'RS256', 'kid' => $keyId))) . '.' . self::b64u(wp_json_encode(array('sub' => $uid, 'kid' => $keyId, 'exp' => (int) $exp, 'nbf' => time() - 60)));
    $sig = '';
    if (!function_exists('openssl_sign') || !openssl_sign($data, $sig, $pem, OPENSSL_ALGO_SHA256)) throw new Exception('Could not sign the player link (check the signing key)');
    return $data . '.' . self::b64u($sig);
  }
  private static function cached($key, $secs, $fn) {
    $k = 'tj_ppvc_' . md5($key); $v = get_transient($k);
    if ($v !== false) return $v;
    $v = $fn(); set_transient($k, $v, $secs); return $v;
  }
  private static function live($ev) {
    $cfg = self::cfg();
    if (self::is_test($ev, $cfg)) return array('state' => 'test');
    try {
      $uid = $ev['ppv']['input']['uid'];
      $r = self::cached('in|' . $uid, 15, function () use ($uid, $cfg) { return self::cf('GET', self::acct($cfg) . '/live_inputs/' . $uid, null, $cfg); });
      return array('state' => self::g(self::g(self::g($r, 'status'), 'current'), 'state') === 'connected' ? 'connected' : 'waiting');
    } catch (Throwable $e) { return array('state' => 'unknown', 'error' => $e->getMessage()); }
  }
  private static function playback($ev, $win) {
    $cfg = self::cfg();
    if (self::is_test($ev, $cfg)) return array('test' => true);
    try {
      $uid = $ev['ppv']['input']['uid'];
      $live = self::live($ev);
      if ($win['state'] === 'replay' || ($win['state'] === 'live' && $live['state'] !== 'connected')) {
        $vids = array();
        foreach (array_merge(array($uid), (array) self::g($ev['ppv'], 'oldInputs', array())) as $id) {
          try { $v = self::cached('vid|' . $id, 30, function () use ($id, $cfg) { return self::cf('GET', self::acct($cfg) . '/live_inputs/' . $id . '/videos', null, $cfg); }); if (is_array($v)) $vids = array_merge($vids, $v); } catch (Throwable $e) {}
        }
        $ready = array_values(array_filter($vids, function ($v) { return is_array($v) && !empty($v['uid']) && (!isset($v['status']['state']) || $v['status']['state'] === 'ready'); }));
        usort($ready, function ($a, $b) { return strcmp((string) self::g($b, 'created', ''), (string) self::g($a, 'created', '')); });
        if ($ready && $win['state'] === 'replay') $uid = $ready[0]['uid'];
      }
      $until = self::ms($win['state'] === 'replay' ? $win['replayUntil'] : $win['endsAt']) + 3600000;
      $exp = (int) floor(min(microtime(true) * 1000 + 6 * 3600000, $until) / 1000);
      if ($cfg['keyId'] && $cfg['keyPem']) $token = self::sign_token($uid, $cfg['keyId'], $cfg['keyPem'], $exp);
      else { $t = self::cf('POST', self::acct($cfg) . '/' . $uid . '/token', array('exp' => $exp), $cfg); $token = (string) self::g($t, 'token', ''); }
      return array('iframe' => 'https://customer-' . $cfg['customerCode'] . '.cloudflarestream.com/' . $token . '/iframe', 'live' => $live['state'] === 'connected');
    } catch (Throwable $e) { error_log('[tj ppv] playback ' . $e->getMessage()); return array('error' => 'The video player could not be loaded. Please try again in a minute.'); }
  }
  private static function ensure_input(&$ev, $renew) {
    $cfg = self::cfg();
    if (!empty($ev['ppv']['input']) && !$renew) return $ev['ppv']['input'];
    if ($cfg['mode'] === 'test') $input = self::test_input();
    else {
      $miss = self::missing($cfg);
      if ($miss) self::fail(400, 'Pay-per-view is not connected to Cloudflare yet. Missing in Admin → Settings → Pay-per-view: ' . implode(', ', $miss));
      $name = substr('TicketJunkies: ' . $ev['title'] . ' (' . $ev['id'] . ')', 0, 120);
      $input = self::input_out(self::cf('POST', self::acct($cfg) . '/live_inputs', array('meta' => array('name' => $name), 'recording' => array('mode' => 'automatic', 'requireSignedURLs' => true, 'timeoutSeconds' => 60)), $cfg));
    }
    if (!empty($ev['ppv']['input']) && empty($ev['ppv']['input']['test'])) { $old = (array) self::g($ev['ppv'], 'oldInputs', array()); $old[] = $ev['ppv']['input']['uid']; $ev['ppv']['oldInputs'] = array_slice($old, -10); }
    $ev['ppv']['input'] = $input; $ev['ppv']['test'] = !empty($input['test']);
    TJ_Store::save_event($ev);
    return $input;
  }

  // ------------------------------------------------------------------ REST
  public static function routes() {
    $r = function ($path, $method, $fn) {
      register_rest_route('tj/v1', $path, array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        try {
          $body = in_array($req->get_method(), array('POST', 'PUT'), true) ? $req->get_json_params() : array();
          $res = new WP_REST_Response(call_user_func(array('TJ_Ppv', $fn), is_array($body) ? $body : array(), $req->get_url_params(), $req), 200);
        }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj ppv] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    };
    $r('/admin/ppv-settings', 'GET', 'r_settings');
    $r('/admin/ppv-settings', 'PUT', 'r_settings_save');
    $r('/admin/ppv-settings', 'POST', 'r_settings_save');
    $r('/admin/ppv-settings/check', 'POST', 'r_check');
    $r('/admin/ppv-settings/key', 'POST', 'r_key');
    $r('/admin/ppv', 'GET', 'r_admin_list');
    $r('/admin/ppv/(?P<id>evt_[0-9a-f]+)/review', 'POST', 'r_review');
    $r('/ppv/(?P<id>evt_[0-9a-f]+)/manage', 'GET', 'r_manage');
    $r('/ppv/(?P<id>evt_[0-9a-f]+)/stream', 'POST', 'r_stream');
    $r('/ppv/(?P<id>evt_[0-9a-f]+)/codes', 'POST', 'r_codes');
    $r('/ppv/(?P<id>evt_[0-9a-f]+)', 'GET', 'r_info');
    $r('/ppv/(?P<id>evt_[0-9a-f]+)/watch', 'POST', 'r_watch');
  }
  private static function admin() { $u = TJ_Rest::current_user(); if (!$u) self::fail(401, 'Please log in first'); if ($u['role'] !== 'admin') self::fail(403, 'Administrator access required'); return $u; }
  private static function organizer() { $u = TJ_Rest::current_user(); if (!$u) self::fail(401, 'Please log in first'); if ($u['role'] !== 'organizer' && $u['role'] !== 'admin') self::fail(403, 'Only organizer accounts can do this'); return $u; }
  private static function ppv_event($id) { $ev = TJ_Store::get_event((string) $id); if (!$ev || !is_array(self::g($ev, 'ppv')) || empty($ev['ppv']['on'])) self::fail(404, 'Pay-per-view event not found'); return $ev; }
  private static function owned($u, $id) { $ev = self::ppv_event($id); if ((int) $ev['organizerId'] !== (int) $u['id'] && $u['role'] !== 'admin') self::fail(404, 'Pay-per-view event not found'); return $ev; }
  private static function event_info($ev) {
    return array('id' => $ev['id'], 'title' => $ev['title'], 'startsAt' => $ev['startsAt'], 'endsAt' => $ev['endsAt'], 'status' => $ev['status'], 'imageUrl' => (string) self::g($ev, 'imageUrl', ''), 'imageLabel' => (string) self::g($ev, 'imageLabel', ''),
      'flyers' => (array) self::g($ev, 'flyers', array()), 'category' => $ev['category'], 'organizer' => (string) self::g($ev, 'organizerName', ''), 'description' => substr((string) self::g($ev, 'description', ''), 0, 600), 'price' => TJ_Rest::lowest_price($ev['tiers']));
  }
  private static function mail_organizer($ev, $heading, $msg) {
    $p = TJ_Store::user_by_id((int) $ev['organizerId']); if (!$p || empty($p['email'])) return;
    TJ_Notify::mail($p['email'], $heading . ': ' . $ev['title'], array('tag' => 'organizer.ppvReview', 'heading' => $heading, 'preheader' => $msg, 'body' => '<p>' . TJ_Notify::h($msg) . '</p>', 'cta' => array('label' => 'Open stream setup', 'url' => TJ_Notify::route('#/ppv/' . $ev['id']))));
  }
  public static function mail_admin_pending($ev, $user) {
    $who = $user['organization'] ? $user['organization'] : $user['name'];
    TJ_Notify::mail(TJ_Notify::admin_recipients(), '[Admin] Pay-per-view to approve: ' . $ev['title'], array('tag' => 'admin.ppvReview', 'heading' => 'A pay-per-view is waiting for approval', 'preheader' => $who . ' created "' . $ev['title'] . '".',
      'body' => '<p>' . TJ_Notify::h($who) . ' created the pay-per-view <strong>' . TJ_Notify::h($ev['title']) . '</strong> (' . TJ_Notify::h(TJ_Notify::when($ev['startsAt'])) . '). It stays hidden until you approve it.</p>', 'cta' => array('label' => 'Review pay-per-views', 'url' => TJ_Notify::route('#/admin/ppv'))));
  }

  public static function r_settings() { self::admin(); $c = self::cfg(); return array('settings' => self::view($c), 'missing' => self::missing($c)); }
  public static function r_settings_save($b) {
    self::admin();
    $c = self::clean_settings($b, self::cfg()); self::save_cfg($c);
    $c = self::cfg(); return array('settings' => self::view($c), 'missing' => self::missing($c));
  }
  public static function r_check() {
    self::admin(); $c = self::cfg();
    if (!$c['accountId'] || !$c['apiToken']) self::fail(400, 'Enter the Cloudflare Account ID and API token first, then save.');
    $inputs = self::cf('GET', self::acct($c) . '/live_inputs', null, $c);
    $found = '';
    if (!$c['customerCode']) { try { $v = self::cf('GET', self::acct($c) . '?limit=1', null, $c); $found = self::customer_code((string) self::g(self::g(is_array($v) && $v ? $v[0] : array(), 'playback'), 'hls', '')); } catch (Throwable $e) {} }
    if ($found) { $c = self::clean_settings(array('customerCode' => $found), $c); self::save_cfg($c); }
    $n = is_array($inputs) ? count($inputs) : 0;
    return array('ok' => true, 'message' => '✓ Connected to Cloudflare Stream (' . $n . ' live input' . ($n === 1 ? '' : 's') . ' on the account).' . ($found ? ' Customer code found and saved.' : ''), 'settings' => self::view(self::cfg()), 'missing' => self::missing(self::cfg()));
  }
  public static function r_key() {
    self::admin(); $c = self::cfg();
    if (!$c['accountId'] || !$c['apiToken']) self::fail(400, 'Enter the Cloudflare Account ID and API token first, then save.');
    $k = self::cf('POST', self::acct($c) . '/keys', null, $c);
    if (empty($k['id']) || empty($k['pem'])) self::fail(502, 'Cloudflare did not send a signing key back. Try again.');
    self::save_cfg(self::clean_settings(array('keyId' => $k['id'], 'keyPem' => $k['pem']), $c));
    return array('ok' => true, 'message' => '✓ Signing key created and saved. Player links are now signed on your site.', 'settings' => self::view(self::cfg()));
  }
  public static function r_admin_list() {
    self::admin(); $cfg = self::cfg(); $list = array();
    foreach (TJ_Store::events() as $e) {
      if (!is_array(self::g($e, 'ppv')) || empty($e['ppv']['on'])) continue;
      $codes = self::codes($e); $p = TJ_Store::user_by_id((int) $e['organizerId']);
      $list[] = array_merge(self::event_info($e), array('organizerId' => (int) $e['organizerId'], 'organizerEmail' => $p ? $p['email'] : '', 'ppv' => self::public_info($e, true), 'window' => self::window($e, $cfg),
        'test' => self::is_test($e, $cfg), 'hasInput' => !empty($e['ppv']['input']), 'counts' => self::counts($codes), 'stats' => TJ_Rest::event_stats($e)));
    }
    $rank = function ($e) { return $e['ppv']['review'] === 'pending' ? 0 : ($e['window']['state'] === 'live' ? 1 : ($e['window']['state'] === 'over' ? 3 : 2)); };
    usort($list, function ($a, $b) use ($rank) { return ($rank($a) - $rank($b)) ?: strcmp($a['startsAt'], $b['startsAt']); });
    return array('events' => $list, 'settings' => self::view($cfg), 'missing' => self::missing($cfg));
  }
  public static function r_review($b, $p) {
    self::admin(); $ev = self::ppv_event($p['id']);
    $action = (string) self::g($b, 'action', ''); $note = TJ_Rest::str(self::g($b, 'note'), 'Note', 500);
    if ($action === 'approve') {
      $ev['ppv']['approved'] = true; $ev['ppv']['review'] = 'approved'; $ev['ppv']['reviewNote'] = $note;
      if ($ev['status'] === 'draft') $ev['status'] = self::g($ev['ppv'], 'wantStatus') === 'private' ? 'private' : 'published';
      $ev['ppv']['wantStatus'] = '';
      self::mail_organizer($ev, 'Pay-per-view approved ✅', 'Your pay-per-view "' . $ev['title'] . '" was approved and is now ' . ($ev['status'] === 'private' ? 'saved as private (sold by link only)' : 'live on TicketJunkies') . '. Codes can be sold now.' . ($note ? ' Note from the admin: ' . $note : ''));
    } elseif ($action === 'reject') {
      if ($note === '') self::fail(400, 'Tell the organizer why (a short note) so they can fix it.');
      $ev['ppv']['approved'] = false; $ev['ppv']['review'] = 'rejected'; $ev['ppv']['reviewNote'] = $note; $ev['status'] = 'draft';
      self::mail_organizer($ev, 'Pay-per-view needs changes', 'Your pay-per-view "' . $ev['title'] . '" was not approved yet. Note from the admin: ' . $note . '. Make the changes and publish it again to send it back for review.');
    } elseif ($action === 'stop') $ev['ppv']['stopped'] = true;
    elseif ($action === 'resume') $ev['ppv']['stopped'] = false;
    else self::fail(400, 'Unknown action');
    $ev['updatedAt'] = self::now_iso();
    TJ_Store::save_event($ev);
    return array('ok' => true, 'ppv' => self::public_info($ev, true), 'status' => $ev['status']);
  }
  public static function r_manage($b, $p) {
    $u = self::organizer(); $ev = self::owned($u, $p['id']); $cfg = self::cfg();
    $codes = self::codes($ev);
    usort($codes, function ($a, $c) { return strcmp((string) $c['createdAt'], (string) $a['createdAt']); });
    return array('event' => self::event_info($ev), 'ppv' => self::public_info($ev, true), 'window' => self::window($ev, $cfg), 'test' => self::is_test($ev, $cfg), 'mode' => $cfg['mode'],
      'setup' => !empty($ev['ppv']['input']) ? $ev['ppv']['input'] : null, 'live' => !empty($ev['ppv']['input']) ? self::live($ev) : array('state' => 'none'), 'missing' => self::missing($cfg),
      'codes' => $codes, 'counts' => self::counts($codes), 'watchUrl' => self::watch_link($ev), 'admin' => $u['role'] === 'admin');
  }
  public static function r_stream($b, $p) {
    $u = self::organizer(); $ev = self::owned($u, $p['id']);
    if (empty($ev['ppv']['approved']) && $u['role'] !== 'admin') self::fail(403, 'Your stream details appear once an admin approves this pay-per-view.');
    $action = (string) self::g($b, 'action', 'setup');
    if ($action === 'status') { if (!empty($ev['ppv']['input'])) delete_transient('tj_ppvc_' . md5('in|' . $ev['ppv']['input']['uid'])); return array('live' => !empty($ev['ppv']['input']) ? self::live($ev) : array('state' => 'none')); }
    if (!in_array($action, array('setup', 'renew'), true)) self::fail(400, 'Unknown action');
    $input = self::ensure_input($ev, $action === 'renew');
    return array('setup' => $input, 'live' => self::live($ev), 'test' => self::is_test($ev, self::cfg()));
  }
  public static function r_codes($b, $p) {
    $u = self::organizer(); $ev = self::owned($u, $p['id']); $st = self::store($ev['id']);
    $action = (string) self::g($b, 'action', '');
    if ($action === 'free') {
      $count = self::g($b, 'count');
      if (!is_numeric($count) || (float) $count != (int) $count || $count < 1 || $count > 100) self::fail(400, 'Make from 1 to 100 free codes at a time');
      if (count($st['free']) + (int) $count > 1000) self::fail(400, 'An event can have up to 1,000 free codes');
      $note = TJ_Rest::str(self::g($b, 'note'), 'Note', 80); if ($note === '') $note = 'Free code';
      $used = array(); foreach (self::codes($ev, $st) as $c) $used[$c['code']] = true;
      $made = array();
      while (count($made) < (int) $count) { $c = 'TJ-' . strtoupper(bin2hex(random_bytes(4))); if (isset($used[$c])) continue; $used[$c] = true; $made[] = $c; $st['free'][] = array('code' => $c, 'note' => $note, 'at' => self::now_iso(), 'by' => $u['name']); }
      self::save_store($ev['id'], $st);
      return array('ok' => true, 'made' => $made);
    }
    $code = self::clean_code(self::g($b, 'code'));
    $known = null; foreach (self::codes($ev, $st) as $c) if ($c['code'] === $code) $known = $c;
    if (!$known) self::fail(404, 'Code not found for this event');
    $l = is_array(self::g($st['locks'], $code)) ? $st['locks'][$code] : array();
    if ($action === 'reset') { unset($l['device'], $l['ua']); $l['at'] = null; $l['lastSeen'] = null; $l['resets'] = (int) self::g($l, 'resets', 0) + 1; }
    elseif ($action === 'block') $l['blocked'] = true;
    elseif ($action === 'unblock') $l['blocked'] = false;
    elseif ($action === 'delete' && $known['kind'] === 'free') { $st['free'] = array_values(array_filter($st['free'], function ($f) use ($code) { return $f['code'] !== $code; })); unset($st['locks'][$code]); self::save_store($ev['id'], $st); return array('ok' => true); }
    else self::fail(400, 'Unknown action');
    $st['locks'][$code] = $l;
    self::save_store($ev['id'], $st);
    return array('ok' => true);
  }
  public static function r_info($b, $p) {
    $ev = self::ppv_event($p['id']); $u = TJ_Rest::current_user();
    $own = $u && ((int) $u['id'] === (int) $ev['organizerId'] || $u['role'] === 'admin');
    if ((empty($ev['ppv']['approved']) || $ev['status'] === 'draft') && !$own) self::fail(404, 'This pay-per-view is not open yet.');
    $cfg = self::cfg();
    return array('event' => self::event_info($ev), 'window' => self::window($ev, $cfg), 'approved' => !empty($ev['ppv']['approved']), 'stopped' => !empty($ev['ppv']['stopped']), 'cancelled' => $ev['status'] === 'cancelled', 'test' => self::is_test($ev, $cfg), 'own' => (bool) $own);
  }
  public static function r_watch($b, $p) {
    TJ_Rest::rate_limit('ppvwatch', 90, 600);
    $ev = self::ppv_event($p['id']); $cfg = self::cfg();
    if (empty($ev['ppv']['approved']) || $ev['status'] === 'draft') self::fail(404, 'This pay-per-view is not open yet.');
    $code = self::clean_code(self::g($b, 'code'));
    if (!preg_match('/^TJ-[0-9A-F]{8}$/', $code)) self::fail(400, 'Type the code from your ticket, like TJ-1A2B3C4D');
    $device = self::g($b, 'device');
    if (!is_string($device) || !preg_match('/^[A-Za-z0-9_-]{16,80}$/', $device)) self::fail(400, 'This browser could not be recognised. Turn on cookies / site data and reload the page.');
    $st = self::store($ev['id']);
    $found = null; foreach (self::codes($ev, $st) as $c) if ($c['code'] === $code) $found = $c;
    if (!$found) { TJ_Rest::rate_limit('ppvbad', 12, 900); self::fail(404, 'That code is not valid for this event. Check it and try again.'); }
    if ($found['void']) self::fail(410, 'This code was refunded or cancelled and no longer works.');
    $dh = self::device_hash($device); $now = self::now_iso();
    $l = is_array(self::g($st['locks'], $code)) ? $st['locks'][$code] : null;
    if ($l && !empty($l['blocked'])) self::fail(403, 'This code was turned off by the organizer. Contact them for help.');
    if ($l && !empty($l['device']) && $l['device'] !== $dh) self::fail(409, 'This code is already linked to another device. Each code works on one device only. If you changed phone or browser, ask the organizer to reset it.');
    $first = !($l && !empty($l['device']));
    $ua = isset($_SERVER['HTTP_USER_AGENT']) ? (string) $_SERVER['HTTP_USER_AGENT'] : '';
    $dev = preg_match('/iPhone|iPad/', $ua) ? 'iPhone / iPad' : (preg_match('/Android/', $ua) ? 'Android' : (preg_match('/Mac OS/', $ua) ? 'Mac' : (preg_match('/Windows/', $ua) ? 'Windows PC' : 'Device')));
    $br = preg_match('/Edg\//', $ua) ? 'Edge' : (preg_match('/Chrome\//', $ua) ? 'Chrome' : (preg_match('/Firefox\//', $ua) ? 'Firefox' : (preg_match('/Safari\//', $ua) ? 'Safari' : 'browser')));
    if ($first) $st['locks'][$code] = array_merge($l ? $l : array(), array('device' => $dh, 'at' => $now, 'lastSeen' => $now, 'ua' => $dev . ' · ' . $br));
    else $st['locks'][$code]['lastSeen'] = $now;
    self::save_store($ev['id'], $st);
    $win = self::window($ev, $cfg);
    $base = array('code' => $code, 'linked' => $first, 'window' => $win, 'test' => self::is_test($ev, $cfg), 'event' => self::event_info($ev));
    if ($ev['status'] === 'cancelled') return array_merge($base, array('state' => 'cancelled'));
    if (!empty($ev['ppv']['stopped'])) return array_merge($base, array('state' => 'stopped'));
    if ($win['state'] === 'soon' || $win['state'] === 'over') return array_merge($base, array('state' => $win['state']));
    return array_merge($base, array('state' => $win['state'], 'playback' => self::playback($ev, $win)));
  }

  /** Buyer email for a PPV order: the watch codes instead of door QR codes. */
  public static function buyer_mail($o, $ev, $itemsHtml) {
    $w = self::window($ev); $qty = count($o['tickets']); $codes = array();
    foreach ($o['tickets'] as $t) $codes[] = TJ_Notify::h($t['code']);
    $first = TJ_Notify::h(trim(explode(' ', (string) $o['buyerName'])[0]));
    $rows = array(array('Event', '<strong>' . TJ_Notify::h($ev['title']) . '</strong>'), array('When', TJ_Notify::h(TJ_Notify::when($ev['startsAt']))), array('Where', 'Online (pay-per-view)'),
      array('Codes', $itemsHtml), array('Subtotal', TJ_Notify::money($o['subtotal'])), array('Service fees', TJ_Notify::money($o['fees'])), array('Total paid', '<strong>' . TJ_Notify::money($o['total']) . '</strong>'), array('Order #', TJ_Notify::h(strtoupper(substr($o['id'], -8)))));
    TJ_Notify::mail($o['buyerEmail'], 'Your watch codes: ' . $ev['title'], array(
      'tag' => 'buyer.tickets', 'heading' => "Your pay-per-view codes \u{1F4FA}",
      'preheader' => $qty . ' watch code' . ($qty === 1 ? '' : 's') . ' for ' . $ev['title'] . '. Each code works on one device.',
      'body' => '<p>Hi ' . $first . ', thanks for your order! Open the watch page and type a code to watch.</p>
        <div style="background:#0d1017;color:#ffffff;border-radius:12px;padding:16px 18px;margin:0 0 16px;font-family:Menlo,Consolas,monospace;font-size:20px;letter-spacing:1px;line-height:1.7">' . implode('<br>', $codes) . '</div>
        <p style="margin:0 0 12px"><strong>How the codes work</strong></p>
        <ul style="margin:0 0 16px;padding-left:18px"><li>Each code works on <strong>one device</strong> (one phone, computer or TV browser). The first device that uses a code keeps it.</li><li>On that device you can refresh or come back any time.</li><li>Bought more than one? Give each person their own code.</li>' . ($w['replayHours'] ? '<li>Missed it live? Watch the replay until <strong>' . TJ_Notify::h(TJ_Notify::when($w['replayUntil'])) . '</strong>.</li>' : '') . '</ul>
        ' . TJ_Notify::detail_table($rows),
      'cta' => array('label' => "\u{1F4FA} Open the watch page", 'url' => self::watch_link($ev)),
    ));
  }
}
