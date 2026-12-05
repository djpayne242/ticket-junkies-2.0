<?php
/**
 * Admin Panel → Cookie Notice.
 *
 * Shows a cookie banner on every front-end page (any theme) until the visitor accepts, declines or chooses.
 * The banner itself is assets/tj-cookie.js (the same file as the stand-alone site's cookie-notice.js).
 * Settings (option tj_cookie): text, buttons, categories (Functional / Analytics / Marketing), cookie list,
 * Google Analytics / Meta Pixel / own scripts that only load after consent, Google Consent Mode v2,
 * look (position, colours, size, corners), pages to hide it on, delay, close button, remembering.
 * Consent counts per day (option tj_cookie_stats; no personal data) when "Count answers" is on.
 * The visitor's answer is kept in the cookie "tj_cookie_consent"; other code can read window.TJ_CONSENT
 * or listen for the "tj:cookie-consent" event.
 */
if (!defined('ABSPATH')) exit;

class TJ_Cookies {
  const OPT = 'tj_cookie';
  const STATS = 'tj_cookie_stats';
  public static $POS = array('bottom', 'top', 'bottom-left', 'bottom-right', 'center');
  public static $THEMES = array('dark', 'light', 'brand');
  public static $CATS = array('functional', 'analytics', 'marketing');
  private static $cache = null;

  public static function defaults() {
    return array(
      'enabled' => true, 'title' => 'We use cookies 🍪',
      'message' => 'We use cookies to keep you logged in, remember your cart and understand how the site is used. Essential cookies are always on. You can accept or decline the rest.',
      'acceptText' => 'Accept all', 'declineText' => 'Decline', 'showDecline' => true, 'manageText' => 'Choose cookies', 'showManage' => true, 'saveText' => 'Save my choices',
      'policyText' => 'Privacy Policy', 'policyUrl' => '', 'position' => 'bottom', 'theme' => 'dark', 'accent' => '#eb742a',
      'bgColor' => '', 'textColor' => '', 'fontSize' => 'normal', 'radius' => 14, 'equalButtons' => false, 'showClose' => false, 'blockPage' => false,
      'delaySeconds' => 0, 'hidePaths' => "/scanner/\n#/scan", 'expiryDays' => 180, 'version' => 1, 'showReopenBtn' => false, 'reopenText' => 'Cookie settings', 'reopenSide' => 'left',
      'essential' => array('name' => 'Essential', 'desc' => 'Log in, cart and checkout. Always on.'),
      'categories' => array(
        'functional' => array('enabled' => false, 'name' => 'Functional', 'desc' => 'Remember your choices, like your city or dark mode.', 'on' => false),
        'analytics' => array('enabled' => true, 'name' => 'Analytics', 'desc' => 'Help us see which pages people use.', 'on' => false),
        'marketing' => array('enabled' => true, 'name' => 'Marketing', 'desc' => 'Show you relevant ads on other sites.', 'on' => false),
      ),
      'cookieList' => array(
        array('name' => 'wordpress_logged_in_*', 'category' => 'essential', 'duration' => 'Until you log out', 'purpose' => 'Keeps you logged in.'),
        array('name' => 'wp_woocommerce_session_*', 'category' => 'essential', 'duration' => '2 days', 'purpose' => 'Keeps your cart while you shop.'),
        array('name' => 'woocommerce_cart_hash', 'category' => 'essential', 'duration' => 'Session', 'purpose' => 'Notices when your cart changes.'),
        array('name' => 'woocommerce_items_in_cart', 'category' => 'essential', 'duration' => 'Session', 'purpose' => 'Remembers there is something in your cart.'),
        array('name' => 'tj_cookie_consent', 'category' => 'essential', 'duration' => '180 days', 'purpose' => 'Remembers your cookie choice.'),
      ),
      'gaId' => '', 'pixelId' => '', 'consentMode' => true, 'scripts' => array('functional' => '', 'analytics' => '', 'marketing' => ''), 'logConsent' => true,
    );
  }
  public static function init() {
    add_action('rest_api_init', array(__CLASS__, 'routes'));
    add_action('wp_enqueue_scripts', array(__CLASS__, 'assets'), 20);
  }
  public static function get() {
    if (self::$cache !== null) return self::$cache;
    $s = get_option(self::OPT);
    $d = self::defaults();
    $out = $d;
    if (is_array($s)) {
      foreach ($d as $k => $v) {
        if (!array_key_exists($k, $s) || in_array($k, array('essential', 'categories', 'cookieList', 'scripts'), true)) continue;
        $out[$k] = is_bool($v) ? (bool) $s[$k] : (is_int($v) ? (int) $s[$k] : (string) $s[$k]);
      }
      if (isset($s['essential']) && is_array($s['essential'])) $out['essential'] = array_merge($d['essential'], array_intersect_key($s['essential'], $d['essential']));
      foreach (self::$CATS as $c) if (isset($s['categories'][$c]) && is_array($s['categories'][$c])) $out['categories'][$c] = array_merge($d['categories'][$c], array_intersect_key($s['categories'][$c], $d['categories'][$c]));
      foreach (self::$CATS as $c) if (isset($s['scripts'][$c]) && is_string($s['scripts'][$c])) $out['scripts'][$c] = $s['scripts'][$c];
      if (isset($s['cookieList']) && is_array($s['cookieList'])) $out['cookieList'] = array_values($s['cookieList']);
    }
    if (!in_array($out['position'], self::$POS, true)) $out['position'] = 'bottom';
    if (!in_array($out['theme'], self::$THEMES, true)) $out['theme'] = 'dark';
    if (!preg_match('/^#[0-9a-f]{6}$/i', $out['accent'])) $out['accent'] = '#eb742a';
    return self::$cache = $out;
  }
  public static function policy_default() {
    if (class_exists('TJ_Pages') && method_exists('TJ_Pages', 'url')) { $u = TJ_Pages::url('privacy'); if ($u) return $u; }
    return function_exists('get_privacy_policy_url') ? (string) get_privacy_policy_url() : '';
  }
  /** What the banner script receives (the policy link falls back to the Privacy Policy page). */
  public static function front() {
    $s = self::get();
    if (trim($s['policyUrl']) === '') $s['policyUrl'] = self::policy_default();
    $s['logUrl'] = $s['logConsent'] ? rest_url('tj/v1/cookie-consent') : '';
    unset($s['logConsent']);
    return $s;
  }
  public static function assets() {
    if (is_admin()) return;
    $f = TJ_DIR . 'assets/tj-cookie.js';
    if (!file_exists($f)) return;
    wp_enqueue_script('tj-cookie', TJ_URL . 'assets/tj-cookie.js', array(), TJ_VERSION . '-' . filemtime($f), array('in_footer' => true, 'strategy' => 'defer'));
    wp_add_inline_script('tj-cookie', 'window.TJ_COOKIE = ' . wp_json_encode(self::front(), JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE) . ';', 'before');
  }

  // ------------------------------------------------------------------ REST
  public static function routes() {
    foreach (array(array('GET', 'r_get'), array('PUT', 'r_put')) as $rt) {
      list($method, $fn) = $rt;
      register_rest_route('tj/v1', '/admin/cookies', array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        try {
          $u = TJ_Rest::current_user();
          if (!$u) TJ_Rest::fail(401, 'Please log in first');
          if ($u['role'] !== 'admin') TJ_Rest::fail(403, 'Admins only');
          $body = $req->get_method() !== 'GET' ? $req->get_json_params() : array();
          $res = new WP_REST_Response(call_user_func(array('TJ_Cookies', $fn), is_array($body) ? $body : array()), 200);
        }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj cookies] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    }
    register_rest_route('tj/v1', '/cookie-consent', array('methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => array(__CLASS__, 'r_log')));
  }
  private static function day($ts = null) { return gmdate('Y-m-d', $ts === null ? time() : $ts); }
  private static function stats_view() {
    $st = get_option(self::STATS, array()); if (!is_array($st)) $st = array();
    $blank = array('accepted' => 0, 'declined' => 0, 'custom' => 0, 'functional' => 0, 'analytics' => 0, 'marketing' => 0);
    $days = array();
    for ($i = 29; $i >= 0; $i--) { $d = self::day(time() - $i * 86400); $days[] = array_merge(array('day' => $d), $blank, isset($st[$d]) && is_array($st[$d]) ? array_map('intval', array_intersect_key($st[$d], $blank)) : array()); }
    $tot = function ($n) use ($days, $blank) { $o = $blank; foreach (array_slice($days, -$n) as $d) foreach ($blank as $k => $v) $o[$k] += $d[$k]; return $o; };
    return array('days' => $days, 'last7' => $tot(7), 'last30' => $tot(30));
  }
  private static function payload() {
    return array('settings' => self::get(), 'defaults' => self::defaults(), 'status' => array('platform' => 'wordpress', 'policyDefault' => self::policy_default(), 'canScripts' => current_user_can('unfiltered_html')), 'stats' => self::stats_view());
  }
  public static function r_get($b) { return self::payload(); }
  private static function txt($v, $max) {
    $s = trim(preg_replace('/\s+/u', ' ', wp_strip_all_tags(is_scalar($v) ? (string) $v : '')));
    return function_exists('mb_substr') ? mb_substr($s, 0, $max) : substr($s, 0, $max);
  }
  private static function intv($in, $k, $lo, $hi, $msg) {
    $v = $in[$k];
    if (!(is_int($v) || (is_string($v) && preg_match('/^-?\d+$/', $v)))) TJ_Rest::fail(400, $msg);
    $n = (int) $v; if ($n < $lo || $n > $hi) TJ_Rest::fail(400, $msg);
    return $n;
  }
  public static function r_put($b) {
    $cur = self::get();
    if (!empty($b['reset'])) {
      $cur = array_merge(self::defaults(), array('version' => $cur['version']));
    } else {
      $in = isset($b['settings']) && is_array($b['settings']) ? $b['settings'] : array();
      foreach (array('title' => 80, 'message' => 600, 'acceptText' => 30, 'declineText' => 30, 'manageText' => 30, 'saveText' => 30, 'policyText' => 40, 'reopenText' => 30) as $k => $max) if (array_key_exists($k, $in)) $cur[$k] = self::txt($in[$k], $max);
      foreach (array('enabled', 'showDecline', 'showManage', 'showReopenBtn', 'equalButtons', 'showClose', 'blockPage', 'consentMode', 'logConsent') as $k) if (array_key_exists($k, $in)) $cur[$k] = (bool) $in[$k];
      if (array_key_exists('position', $in)) $cur['position'] = in_array($in['position'], self::$POS, true) ? $in['position'] : 'bottom';
      if (array_key_exists('theme', $in)) $cur['theme'] = in_array($in['theme'], self::$THEMES, true) ? $in['theme'] : 'dark';
      if (array_key_exists('fontSize', $in)) $cur['fontSize'] = in_array($in['fontSize'], array('small', 'normal', 'large'), true) ? $in['fontSize'] : 'normal';
      if (array_key_exists('reopenSide', $in)) $cur['reopenSide'] = $in['reopenSide'] === 'right' ? 'right' : 'left';
      foreach (array('accent' => false, 'bgColor' => true, 'textColor' => true) as $k => $optional) {
        if (!array_key_exists($k, $in)) continue;
        $c = trim(is_scalar($in[$k]) ? (string) $in[$k] : '');
        if ($optional && $c === '') { $cur[$k] = ''; continue; }
        if (!preg_match('/^#[0-9a-f]{6}$/i', $c)) TJ_Rest::fail(400, 'Pick a colour like #eb742a');
        $cur[$k] = strtolower($c);
      }
      if (array_key_exists('expiryDays', $in)) $cur['expiryDays'] = self::intv($in, 'expiryDays', 1, 730, 'Remember the choice for between 1 and 730 days');
      if (array_key_exists('radius', $in)) $cur['radius'] = self::intv($in, 'radius', 0, 28, 'Corner roundness must be between 0 and 28');
      if (array_key_exists('delaySeconds', $in)) $cur['delaySeconds'] = self::intv($in, 'delaySeconds', 0, 60, 'Wait between 0 and 60 seconds before showing');
      if (array_key_exists('policyUrl', $in)) {
        $u = trim(is_scalar($in['policyUrl']) ? (string) $in['policyUrl'] : '');
        if ($u !== '' && !preg_match('~^(https?://|/|#)[^\s"\'<>]*$~i', $u)) TJ_Rest::fail(400, 'The policy link must be a web address (https://…) or start with /');
        $cur['policyUrl'] = substr($u, 0, 300);
      }
      if (array_key_exists('hidePaths', $in)) {
        $lines = array_values(array_filter(array_map('trim', preg_split('/\r?\n/', is_scalar($in['hidePaths']) ? (string) $in['hidePaths'] : '')), 'strlen'));
        if (count($lines) > 40) TJ_Rest::fail(400, 'Hide on at most 40 pages');
        foreach ($lines as $l) if (!preg_match('~^[/#][^\s"\'<>]{0,200}$~', $l)) TJ_Rest::fail(400, '“' . substr($l, 0, 40) . '” — each page must start with / (like /checkout/) or # (like #/scan)');
        $cur['hidePaths'] = implode("\n", $lines);
      }
      if (isset($in['essential']) && is_array($in['essential'])) {
        $n = self::txt(isset($in['essential']['name']) ? $in['essential']['name'] : '', 40);
        $cur['essential'] = array('name' => $n !== '' ? $n : 'Essential', 'desc' => self::txt(isset($in['essential']['desc']) ? $in['essential']['desc'] : '', 200));
      }
      if (isset($in['categories']) && is_array($in['categories'])) {
        $d = self::defaults();
        foreach (self::$CATS as $c) {
          if (!isset($in['categories'][$c]) || !is_array($in['categories'][$c])) continue;
          $x = $in['categories'][$c]; $o = $cur['categories'][$c];
          if (array_key_exists('enabled', $x)) $o['enabled'] = (bool) $x['enabled'];
          if (array_key_exists('on', $x)) $o['on'] = (bool) $x['on'];
          if (array_key_exists('name', $x)) { $n = self::txt($x['name'], 40); $o['name'] = $n !== '' ? $n : $d['categories'][$c]['name']; }
          if (array_key_exists('desc', $x)) $o['desc'] = self::txt($x['desc'], 200);
          $cur['categories'][$c] = $o;
        }
      }
      if (array_key_exists('cookieList', $in)) {
        if (!is_array($in['cookieList'])) TJ_Rest::fail(400, 'Cookie list must be a list');
        if (count($in['cookieList']) > 60) TJ_Rest::fail(400, 'List at most 60 cookies');
        $list = array();
        foreach ($in['cookieList'] as $r) {
          if (!is_array($r)) continue;
          $n = self::txt(isset($r['name']) ? $r['name'] : '', 80); if ($n === '') continue;
          $cat = isset($r['category']) && in_array($r['category'], array_merge(array('essential'), self::$CATS), true) ? $r['category'] : 'essential';
          $list[] = array('name' => $n, 'category' => $cat, 'duration' => self::txt(isset($r['duration']) ? $r['duration'] : '', 40), 'purpose' => self::txt(isset($r['purpose']) ? $r['purpose'] : '', 200));
        }
        $cur['cookieList'] = $list;
      }
      if (array_key_exists('gaId', $in)) {
        $g = strtoupper(trim(is_scalar($in['gaId']) ? (string) $in['gaId'] : ''));
        if ($g !== '' && !preg_match('/^G-[A-Z0-9]{4,16}$/', $g)) TJ_Rest::fail(400, 'Google Analytics ID looks like G-XXXXXXXXXX');
        $cur['gaId'] = $g;
      }
      if (array_key_exists('pixelId', $in)) {
        $p = trim(is_scalar($in['pixelId']) ? (string) $in['pixelId'] : '');
        if ($p !== '' && !preg_match('/^\d{6,20}$/', $p)) TJ_Rest::fail(400, 'Meta Pixel ID is a number, like 123456789012345');
        $cur['pixelId'] = $p;
      }
      if (isset($in['scripts']) && is_array($in['scripts'])) {
        foreach (self::$CATS as $c) {
          if (!array_key_exists($c, $in['scripts'])) continue;
          $v = trim(is_scalar($in['scripts'][$c]) ? (string) $in['scripts'][$c] : '');
          if ($v === $cur['scripts'][$c]) continue;
          if (!current_user_can('unfiltered_html')) TJ_Rest::fail(403, 'Your WordPress account is not allowed to add scripts');
          if (strlen($v) > 20000) TJ_Rest::fail(400, 'Each script box can hold up to 20,000 characters');
          $cur['scripts'][$c] = $v;
        }
      }
      if ($cur['message'] === '') TJ_Rest::fail(400, 'Please write the cookie message');
      if ($cur['acceptText'] === '') TJ_Rest::fail(400, 'Please name the Accept button');
      if ($cur['showDecline'] && $cur['declineText'] === '') TJ_Rest::fail(400, 'Please name the Decline button');
      if ($cur['showManage'] && $cur['manageText'] === '') TJ_Rest::fail(400, 'Please name the Choose cookies button');
    }
    if (!empty($b['askAgain'])) $cur['version'] = max(1, (int) $cur['version']) + 1;
    if (!empty($b['clearStats'])) delete_option(self::STATS);
    update_option(self::OPT, $cur, true);
    self::$cache = null;
    if (class_exists('TJ_Rest') && method_exists('TJ_Rest', 'bump_cache')) TJ_Rest::bump_cache();
    do_action('litespeed_purge_all');
    return self::payload();
  }
  /** Visitors' answers, counted per day (no names, addresses or IPs are stored). */
  public static function r_log($req) {
    $ok = new WP_REST_Response(array('ok' => true), 200);
    $ok->header('Cache-Control', 'no-store');
    if (!self::get()['logConsent']) return $ok;
    $b = $req->get_json_params(); if (!is_array($b)) $b = array();
    $choice = isset($b['choice']) && in_array($b['choice'], array('accepted', 'declined', 'custom'), true) ? $b['choice'] : null;
    if (!$choice) return new WP_REST_Response(array('error' => 'Unknown choice'), 400);
    $ip = isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '';
    $key = 'tj_ckl_' . substr(md5($ip . wp_salt('nonce')), 0, 16);
    $n = (int) get_transient($key);
    if ($n >= 10) return $ok;
    set_transient($key, $n + 1, HOUR_IN_SECONDS);
    $st = get_option(self::STATS, array()); if (!is_array($st)) $st = array();
    $d = self::day();
    if (!isset($st[$d]) || !is_array($st[$d])) $st[$d] = array('accepted' => 0, 'declined' => 0, 'custom' => 0, 'functional' => 0, 'analytics' => 0, 'marketing' => 0);
    $st[$d][$choice] = (int) $st[$d][$choice] + 1;
    foreach (self::$CATS as $c) if (isset($b[$c]) && $b[$c] === true) $st[$d][$c] = (int) $st[$d][$c] + 1;
    ksort($st);
    if (count($st) > 120) $st = array_slice($st, -120, null, true);
    update_option(self::STATS, $st, false);
    return $ok;
  }
}
