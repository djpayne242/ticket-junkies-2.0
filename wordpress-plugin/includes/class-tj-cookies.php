<?php
/**
 * Admin Panel → Cookie Notice.
 *
 * Shows a cookie banner on every front-end page (any theme) until the visitor accepts, declines or chooses.
 * The banner itself is assets/tj-cookie.js (the same file as the stand-alone site's cookie-notice.js).
 * The visitor's answer is kept in the cookie "tj_cookie_consent"; other code can read window.TJ_CONSENT
 * or listen for the "tj:cookie-consent" event. Settings: option tj_cookie.
 */
if (!defined('ABSPATH')) exit;

class TJ_Cookies {
  const OPT = 'tj_cookie';
  public static $POS = array('bottom', 'top', 'bottom-left', 'bottom-right', 'center');
  public static $THEMES = array('dark', 'light', 'brand');
  private static $cache = null;

  public static function defaults() {
    return array(
      'enabled' => true, 'title' => 'We use cookies 🍪',
      'message' => 'We use cookies to keep you logged in, remember your cart and understand how the site is used. Essential cookies are always on. You can accept or decline the rest.',
      'acceptText' => 'Accept all', 'declineText' => 'Decline', 'showDecline' => true, 'manageText' => 'Choose cookies', 'showManage' => true,
      'policyText' => 'Privacy Policy', 'policyUrl' => '', 'position' => 'bottom', 'theme' => 'dark', 'accent' => '#eb742a',
      'expiryDays' => 180, 'version' => 1, 'showReopen' => true, 'reopenText' => 'Cookie settings',
      'analyticsLabel' => 'Analytics — help us see which pages people use', 'marketingLabel' => 'Marketing — show you relevant ads on other sites',
    );
  }
  public static function init() {
    add_action('rest_api_init', array(__CLASS__, 'routes'));
    add_action('wp_enqueue_scripts', array(__CLASS__, 'assets'), 20);
  }
  public static function get() {
    if (self::$cache !== null) return self::$cache;
    $s = get_option(self::OPT);
    $out = self::defaults();
    if (is_array($s)) foreach ($out as $k => $v) if (array_key_exists($k, $s)) $out[$k] = is_bool($v) ? (bool) $s[$k] : (is_int($v) ? (int) $s[$k] : (string) $s[$k]);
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
    return $s;
  }
  public static function assets() {
    if (is_admin()) return;
    $f = TJ_DIR . 'assets/tj-cookie.js';
    if (!file_exists($f)) return;
    wp_enqueue_script('tj-cookie', TJ_URL . 'assets/tj-cookie.js', array(), TJ_VERSION . '-' . filemtime($f), array('in_footer' => true, 'strategy' => 'defer'));
    wp_add_inline_script('tj-cookie', 'window.TJ_COOKIE = ' . wp_json_encode(self::front(), JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE) . ';', 'before');
  }

  // ------------------------------------------------------------------ Admin Panel → Cookie Notice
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
  }
  private static function payload() {
    return array('settings' => self::get(), 'defaults' => self::defaults(), 'status' => array('platform' => 'wordpress', 'policyDefault' => self::policy_default()));
  }
  public static function r_get($b) { return self::payload(); }
  private static function txt($v, $max) {
    $s = trim(preg_replace('/\s+/u', ' ', wp_strip_all_tags(is_scalar($v) ? (string) $v : '')));
    return function_exists('mb_substr') ? mb_substr($s, 0, $max) : substr($s, 0, $max);
  }
  public static function r_put($b) {
    $cur = self::get();
    if (!empty($b['reset'])) {
      $cur = array_merge(self::defaults(), array('version' => $cur['version']));
    } else {
      $in = isset($b['settings']) && is_array($b['settings']) ? $b['settings'] : array();
      foreach (array('title' => 80, 'message' => 600, 'acceptText' => 30, 'declineText' => 30, 'manageText' => 30, 'policyText' => 40, 'reopenText' => 30, 'analyticsLabel' => 120, 'marketingLabel' => 120) as $k => $max) if (array_key_exists($k, $in)) $cur[$k] = self::txt($in[$k], $max);
      foreach (array('enabled', 'showDecline', 'showManage', 'showReopen') as $k) if (array_key_exists($k, $in)) $cur[$k] = (bool) $in[$k];
      if (array_key_exists('position', $in)) $cur['position'] = in_array($in['position'], self::$POS, true) ? $in['position'] : 'bottom';
      if (array_key_exists('theme', $in)) $cur['theme'] = in_array($in['theme'], self::$THEMES, true) ? $in['theme'] : 'dark';
      if (array_key_exists('accent', $in)) {
        $c = trim(is_scalar($in['accent']) ? (string) $in['accent'] : '');
        if (!preg_match('/^#[0-9a-f]{6}$/i', $c)) TJ_Rest::fail(400, 'Pick a button colour');
        $cur['accent'] = strtolower($c);
      }
      if (array_key_exists('expiryDays', $in)) {
        $n = is_numeric($in['expiryDays']) ? $in['expiryDays'] + 0 : 0;
        if (!is_int($n) || $n < 1 || $n > 730) TJ_Rest::fail(400, 'Remember the choice for between 1 and 730 days');
        $cur['expiryDays'] = $n;
      }
      if (array_key_exists('policyUrl', $in)) {
        $u = trim(is_scalar($in['policyUrl']) ? (string) $in['policyUrl'] : '');
        if ($u !== '' && !preg_match('~^(https?://|/|#)[^\s"\'<>]*$~i', $u)) TJ_Rest::fail(400, 'The policy link must be a web address (https://…) or start with /');
        $cur['policyUrl'] = substr($u, 0, 300);
      }
      if ($cur['message'] === '') TJ_Rest::fail(400, 'Please write the cookie message');
      if ($cur['acceptText'] === '') TJ_Rest::fail(400, 'Please name the Accept button');
      if ($cur['showDecline'] && $cur['declineText'] === '') TJ_Rest::fail(400, 'Please name the Decline button');
      if ($cur['showManage'] && $cur['manageText'] === '') TJ_Rest::fail(400, 'Please name the Choose cookies button');
    }
    if (!empty($b['askAgain'])) $cur['version'] = max(1, (int) $cur['version']) + 1;
    update_option(self::OPT, $cur, true);
    self::$cache = null;
    if (class_exists('TJ_Rest') && method_exists('TJ_Rest', 'bump_cache')) TJ_Rest::bump_cache();
    do_action('litespeed_purge_all');
    return self::payload();
  }
}
