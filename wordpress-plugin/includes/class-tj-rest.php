<?php if (!defined('ABSPATH')) exit;
/**
 * TicketJunkies REST API (namespace tj/v1): a 1:1 port of the /api routes in server.mjs.
 * Same methods, request JSON, response JSON, status codes and messages; errors are {error: message}.
 */
class TJ_Fail extends Exception {
  public $status;
  public function __construct($status, $message) { parent::__construct($message); $this->status = $status; }
}

class TJ_Rest {
  const NS = 'tj/v1';
  const SHARE_RULE = '^e/(evt_[0-9a-f]+)/?$';
  private static $routes = array();
  private static $export_sections = array('summary', 'days', 'events', 'cards', 'transactions', 'attendees');

  // =====================================================================
  // bootstrap
  // =====================================================================
  public static function init() {
    add_action('rest_api_init', array(__CLASS__, 'register_routes'));
    // v3.0.14: deleting a user in WordPress → Users also removes their organizer profile (Admin → Organizers)
    add_action('deleted_user', function ($id) { TJ_Rest::unlink_organizer_profiles((int) $id); });
    // Speed: anything that changes what visitors see empties the short data cache
    foreach (array('tj_event_saved', 'tj_event_deleted', 'tj_data_changed') as $hk) add_action($hk, array(__CLASS__, 'bump_cache'));
    $watch = function ($name) { if (in_array($name, array('tj_settings', 'tj_venues', 'tj_organizers', 'tj_cities', 'tj_ui', 'tj_pages', 'tj_protect'), true)) TJ_Rest::bump_cache(); };
    add_action('updated_option', $watch);
    add_action('added_option', $watch);
    add_action('init', array(__CLASS__, 'on_init'), 20);
    self::security_hooks();
    self::scanner_hooks();
    add_filter('query_vars', function ($v) { $v[] = 'tj_share'; return $v; });
    add_action('template_redirect', array(__CLASS__, 'share_redirect'), 1);
    // Suspended accounts can't log in anywhere (wp-login.php included).
    add_filter('authenticate', function ($user) {
      if ($user instanceof WP_User && get_user_meta($user->ID, 'tj_suspended', true)) {
        return new WP_Error('tj_suspended', 'This account has been suspended. Please contact support.');
      }
      return $user;
    }, 100);
    add_action('tj_locate_missing', array(__CLASS__, 'locate_missing'));
    // A stale nonce (expired/ended session) means "logged out" on tj/v1, like an expired session in the Node app,
    // instead of WordPress's 403 rest_cookie_invalid_nonce (which would block logging back in).
    add_filter('rest_authentication_errors', array(__CLASS__, 'stale_nonce_as_guest'), 101);
  }

  public static $stale_nonce = false;
  public static function stale_nonce_as_guest($result) {
    if (!is_wp_error($result) || $result->get_error_code() !== 'rest_cookie_invalid_nonce') return $result;
    $route = isset($GLOBALS['wp']->query_vars['rest_route']) ? (string) $GLOBALS['wp']->query_vars['rest_route'] : '';
    if ($route === '' && isset($_SERVER['REQUEST_URI'])) $route = (string) wp_parse_url((string) $_SERVER['REQUEST_URI'], PHP_URL_PATH);
    if (strpos($route, '/' . self::NS . '/') === false) return $result;
    self::$stale_nonce = true;
    // v3.0.36: the check-in keeps the person (their log-in cookie is still good) and gives the page a fresh code
    if (preg_match('~/' . preg_quote(self::NS, '~') . '/auth/ping/?$~', $route) && self::same_site_request()) return true;
    wp_set_current_user(0);
    return true;
  }

  public static function add_rewrite() {
    add_rewrite_rule(self::SHARE_RULE, 'index.php?tj_share=$matches[1]', 'top');
  }
  public static function on_init() {
    self::add_rewrite();
    $rules = get_option('rewrite_rules');
    if (get_option('tj_flush_rewrite') || (get_option('permalink_structure') && is_array($rules) && !isset($rules[self::SHARE_RULE]))) {
      delete_option('tj_flush_rewrite');
      flush_rewrite_rules(false);
    }
  }

  private static function route($method, $pattern, $handler) {
    self::$routes[] = array($method, $pattern, $handler);
  }

  public static function register_routes() {
    self::$routes = array();
    self::define_routes();
    foreach (self::$routes as $r) {
      list($method, $pattern, $handler) = $r;
      $path = preg_replace('/:(\w+)/', '(?P<$1>[^/]+)', $pattern);
      register_rest_route(self::NS, $path, array(
        'methods' => $method,
        'permission_callback' => '__return_true',
        'callback' => function ($request) use ($handler) { return TJ_Rest::dispatch($request, $handler); },
      ));
    }
  }

  /** Public data that is the same for every visitor who isn't logged in: kept for a short time (seconds) */
  private static $CACHE_TTL = array('r_meta' => 300, 'r_search_options' => 300, 'r_calendar' => 120, 'r_events' => 60, 'r_past_events' => 300, 'r_event_get' => 60,
    'r_slider' => 120, 'r_venues' => 300, 'r_venue_get' => 300, 'r_cities' => 300, 'r_city_get' => 300, 'r_weather' => 900);
  public static function bump_cache() { update_option('tj_cache_ver', (string) microtime(true), true); }

  public static function dispatch($request, $handler) {
    $cache_key = null;
    if ($request->get_method() === 'GET' && isset(self::$CACHE_TTL[$handler]) && get_current_user_id() === 0 && (!class_exists('TJ_Protect') || TJ_Protect::on('dataCache'))) {
      $q = $request->get_query_params(); ksort($q);
      $cache_key = 'tj_rc_' . md5($handler . '|' . wp_json_encode($request->get_url_params()) . '|' . wp_json_encode($q) . '|' . get_option('tj_cache_ver', '0'));
      $hit = get_transient($cache_key);
      if (is_array($hit)) {
        $res = new WP_REST_Response($hit, 200);
        $res->header('Cache-Control', 'no-store');
        $res->header('X-TJ-Cache', 'hit');
        return $res;
      }
    }
    $body = array();
    if (in_array($request->get_method(), array('POST', 'PUT', 'PATCH'), true)) {
      $j = $request->get_json_params();
      if (!is_array($j)) $j = $request->get_body_params();
      $body = is_array($j) ? $j : array();
    }
    $ctx = array('req' => $request, 'body' => $body, 'params' => $request->get_url_params(), 'query' => $request->get_query_params());
    try {
      $result = call_user_func(array(__CLASS__, $handler), $ctx);
      $res = new WP_REST_Response($result, 200);
      if ($cache_key && is_array($result)) set_transient($cache_key, $result, self::$CACHE_TTL[$handler]);
    } catch (TJ_Fail $e) {
      $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status);
    } catch (Throwable $e) {
      error_log('[tj rest] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
      $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500);
    }
    $res->header('Cache-Control', 'no-store');
    if (self::$stale_nonce) $res->header('X-TJ-Stale-Nonce', '1'); // v3.0.36: the page retries once with a fresh code
    return $res;
  }

  /**
   * Speed: the data a page asks for as soon as it opens (site settings, who is logged in, events, calendar…) is sent
   * inside the page itself, so the page doesn't have to wait for one request after another.
   * Keys are the app's own addresses ('/api/meta'); the app uses them once, in the first seconds after the page opens.
   */
  public static function preload() {
    if (class_exists('TJ_Protect') && !TJ_Protect::on('preload')) return array();
    if (is_admin() || is_feed() || is_404()) return array();
    $want = array('/api/meta' => array('meta', array()), '/api/auth/me' => array('auth/me', array()));
    $pages = get_option('tj_pages', array());
    $qid = (int) get_queried_object_id();
    $is_home = is_front_page() || (!empty($pages['home']) && (int) $pages['home'] === $qid);
    $ev_id = '';
    if (class_exists('TJ_Permalinks')) { $pc = TJ_Permalinks::config(); if (!empty($pc['eventRoute']['hash']) && preg_match('~#/event/([A-Za-z0-9_-]+)~', $pc['eventRoute']['hash'], $m)) $ev_id = $m[1]; }
    if ($ev_id !== '') {
      $want['/api/events/' . $ev_id] = array('events/' . $ev_id, array());
      $want['/api/slider?exclude=' . $ev_id] = array('slider', array('exclude' => $ev_id));
      $want['/api/events'] = array('events', array());
    } elseif ($is_home && empty($_GET)) {
      $want['/api/search-options'] = array('search-options', array());
      $want['/api/events'] = array('events', array());
      $want['/api/calendar?month=' . wp_date('Y-m')] = array('calendar', array('month' => wp_date('Y-m')));
      $want['/api/slider?exclude='] = array('slider', array('exclude' => ''));
      $want['/api/past-events'] = array('past-events', array());
      $want['/api/venues'] = array('venues', array());
      $want['/api/cities'] = array('cities', array());
    }
    $out = array();
    foreach ($want as $key => $w) {
      try {
        $req = new WP_REST_Request('GET', '/' . self::NS . '/' . $w[0]);
        foreach ($w[1] as $k => $v) $req->set_param($k, $v);
        $req->set_query_params($w[1]);
        $r = rest_do_request($req);
        if ($r->get_status() === 200) $out[$key] = $r->get_data();
      } catch (Throwable $e) { /* the app just asks for it the normal way */ }
    }
    return $out;
  }

  private static function define_routes() {
    self::route('GET', '/meta', 'r_meta');
    self::route('GET', '/search-options', 'r_search_options');
    self::route('GET', '/calendar', 'r_calendar');
    self::route('GET', '/weather', 'r_weather');
    self::route('GET', '/geocode', 'r_geocode');
    self::route('POST', '/auth/register', 'r_register');
    self::route('POST', '/auth/login', 'r_login');
    self::route('POST', '/auth/logout', 'r_logout');
    self::route('GET', '/auth/me', 'r_me');
    self::route('GET', '/auth/ping', 'r_ping');
    self::route('PUT', '/auth/layout', 'r_layout');
    self::route('GET', '/auth/login-prefs', 'r_login_prefs');
    self::route('PUT', '/auth/login-prefs', 'r_login_prefs_save');
    self::route('POST', '/auth/logout-others', 'r_logout_others');
    self::route('GET', '/events', 'r_events');
    self::route('GET', '/past-events', 'r_past_events');
    self::route('POST', '/events', 'r_event_create');
    self::route('GET', '/events/:id', 'r_event_get');
    self::route('POST', '/events/:id/view', 'r_event_view');
    self::route('PUT', '/events/:id', 'r_event_update');
    self::route('DELETE', '/events/:id', 'r_event_delete');
    self::route('POST', '/events/:id/postpone', 'r_event_postpone');
    self::route('POST', '/events/:id/checkout', 'r_checkout');
    self::route('POST', '/cart/checkout', 'r_cart_checkout');
    self::route('POST', '/woo/cart', 'r_woo_cart');
    self::route('POST', '/events/:id/comp', 'r_comp');
    self::route('GET', '/orders', 'r_orders');
    self::route('GET', '/orders/:id', 'r_order');
    self::route('GET', '/orders/:id/tickets.pdf', 'r_order_pdf');
    self::route('POST', '/orders/:id/resend', 'r_resend');
    self::route('POST', '/tickets/:id/send', 'r_ticket_send');
    self::route('GET', '/organizer/events', 'r_org_events');
    self::route('GET', '/organizer/events/:id', 'r_org_event');
    self::route('GET', '/organizer/events/:id/attendees', 'r_attendees');
    self::route('POST', '/organizer/checkin', 'r_checkin');
    self::route('POST', '/organizer/checkin/undo', 'r_checkin_undo');
    self::route('GET', '/admin/ticket-design', 'r_td_get');
    self::route('PUT', '/admin/ticket-design', 'r_td_put');
    self::route('GET', '/admin/ticket-design/preview', 'r_td_preview');
    self::route('GET', '/admin/ticket-design/sample', 'r_td_sample');
    self::route('GET', '/organizer/badges', 'r_badges');
    self::route('POST', '/organizer/badges', 'r_badge_create');
    self::route('POST', '/organizer/badges/scan', 'r_badge_scan');
    self::route('PUT', '/organizer/badges/:id', 'r_badge_update');
    self::route('DELETE', '/organizer/badges/:id', 'r_badge_delete');
    self::route('GET', '/organizer/scanners', 'r_scanners');
    self::route('POST', '/organizer/scanners', 'r_scanner_invite_send');
    self::route('PUT', '/organizer/scanners/:id', 'r_scanner_update');
    self::route('POST', '/organizer/scanners/:id/resend', 'r_scanner_resend');
    self::route('DELETE', '/organizer/scanners/:id', 'r_scanner_delete');
    self::route('GET', '/scanner-invite', 'r_scanner_invite_get');
    self::route('POST', '/scanner-invite', 'r_scanner_invite_accept');
    self::route('GET', '/organizer/events/:id/guests', 'r_guests');
    self::route('POST', '/organizer/events/:id/guests', 'r_guest_add');
    self::route('PUT', '/organizer/events/:id/guests/:gid', 'r_guest_update');
    self::route('GET', '/organizer/attendees', 'r_att_search'); // v3.0.48
    self::route('POST', '/organizer/orders/:id/resend', 'r_att_resend'); // v3.0.48
    self::route('PUT', '/organizer/orders/:id', 'r_att_update'); // v3.0.49
    self::route('DELETE', '/organizer/events/:id/guests/:gid', 'r_guest_delete');
    self::route('POST', '/organizer/events/:id/guests/:gid/checkin', 'r_guest_checkin');
    self::route('GET', '/organizer/reports', 'r_org_reports');
    self::route('GET', '/organizer/reports/export', 'r_org_export');
    self::route('POST', '/upload', 'r_upload');
    self::route('GET', '/admin/stats', 'r_admin_stats');
    self::route('GET', '/admin/users', 'r_admin_users');
    self::route('POST', '/admin/users', 'r_admin_user_create');
    self::route('GET', '/admin/users/:id', 'r_admin_user');
    self::route('PUT', '/admin/users/:id', 'r_admin_user_update');
    self::route('DELETE', '/admin/users/:id', 'r_admin_user_delete');
    self::route('GET', '/directory', 'r_directory');
    self::route('POST', '/organizers', 'r_organizer_create');
    self::route('GET', '/organizers/carousel', 'r_org_carousel');
    self::route('GET', '/organizers/:id', 'r_org_public');
    self::route('GET', '/admin/org-carousel', 'r_admin_orgcar_get');
    self::route('PUT', '/admin/org-carousel', 'r_admin_orgcar_put');
    self::route('POST', '/admin/organizers/:id/carousel', 'r_admin_org_carousel_toggle');
    self::route('GET', '/organizer/profile', 'r_org_profile');
    self::route('PUT', '/organizer/profile', 'r_org_profile_save');
    self::route('POST', '/events/:id/contact-organizer', 'r_contact_organizer');
    self::route('GET', '/admin/organizers', 'r_admin_organizers');
    self::route('POST', '/admin/organizers', 'r_admin_organizer_create');
    self::route('PUT', '/admin/organizers/:id', 'r_admin_organizer_update');
    self::route('DELETE', '/admin/organizers/:id', 'r_admin_organizer_delete');
    self::route('GET', '/admin/venues', 'r_admin_venues');
    self::route('POST', '/admin/venues', 'r_admin_venue_create');
    self::route('PUT', '/admin/venues/:id', 'r_admin_venue_update');
    self::route('DELETE', '/admin/venues/:id', 'r_admin_venue_delete');
    self::route('GET', '/admin/events', 'r_admin_events');
    self::route('POST', '/admin/events/:id/assign', 'r_admin_event_assign');
    self::route('GET', '/admin/orders', 'r_admin_orders');
    self::route('POST', '/admin/orders/:id/refund', 'r_admin_refund');
    self::route('GET', '/admin/settings', 'r_admin_settings');
    self::route('PUT', '/admin/settings', 'r_admin_settings_put');
    self::route('GET', '/admin/categories', 'r_admin_categories');
    self::route('PUT', '/admin/categories', 'r_admin_categories_put');
    self::route('POST', '/admin/categories', 'r_admin_categories_put'); // twin for hosts whose firewall blocks PUT
    self::route('PUT', '/admin/captcha', 'r_admin_captcha');
    self::route('POST', '/admin/captcha/test', 'r_admin_captcha_test');
    self::route('PUT', '/admin/maps', 'r_admin_maps');
    self::route('PUT', '/admin/preloader', 'r_admin_preloader');
    self::route('PUT', '/admin/clock', 'r_admin_clock');
    self::route('PUT', '/admin/slider', 'r_admin_slider');
    self::route('PUT', '/admin/sponsors', 'r_admin_sponsors');
    self::route('PUT', '/admin/scanner', 'r_admin_scanner');
    self::route('PUT', '/admin/pages', 'r_admin_pages');
    self::route('PUT', '/admin/hero', 'r_admin_hero');
    self::route('POST', '/admin/events/:id/feature', 'r_admin_event_feature');
    self::route('PUT', '/admin/events/:id/fee', 'r_admin_event_fee');
    self::route('GET', '/slider', 'r_slider');
    self::route('GET', '/venues', 'r_venues');
    self::route('GET', '/venues/:id', 'r_venue_get');
    self::route('GET', '/cities', 'r_cities');
    self::route('GET', '/cities/:id', 'r_city_get');
    self::route('GET', '/admin/cities', 'r_admin_cities');
    self::route('POST', '/admin/cities', 'r_admin_city_create');
    self::route('PUT', '/admin/cities/:id', 'r_admin_city_update');
    self::route('DELETE', '/admin/cities/:id', 'r_admin_city_delete');
    self::route('PUT', '/admin/security', 'r_admin_security');
    self::route('POST', '/admin/logout-everyone', 'r_admin_logout_everyone');
    self::route('POST', '/admin/users/:id/send-reset', 'r_admin_user_send_reset');
    self::route('POST', '/admin/users/:id/logout', 'r_admin_user_logout');
    self::route('POST', '/admin/maps/locate-all', 'r_admin_locate_all');
    self::route('PUT', '/admin/notifications', 'r_admin_notifications_put');
    self::route('GET', '/admin/notifications/check', 'r_admin_mail_check');
    self::route('POST', '/admin/notifications/test', 'r_admin_notifications_test');
    self::route('GET', '/admin/notifications/organizer-welcome', 'r_admin_welcome_preview');
    self::route('POST', '/admin/notifications/organizer-welcome/test', 'r_admin_welcome_test');
    self::route('GET', '/admin/notifications', 'r_admin_notifications');
    self::route('POST', '/admin/notifications/bulk', 'r_admin_notifications_bulk');
    self::route('POST', '/admin/notifications/empty-trash', 'r_admin_notifications_empty');
    self::route('GET', '/admin/notifications/:id', 'r_admin_notification');
    self::route('GET', '/admin/reports', 'r_admin_reports');
    self::route('GET', '/admin/reports/export', 'r_admin_export');
    self::route('GET', '/tickets/:id', 'r_ticket_page');
    self::route('GET', '/tickets/:id/pdf', 'r_ticket_pdf');
    // QR images (served at /qr/... in the Node app)
    self::route('GET', '/qr/event.svg', 'r_qr_event');
    self::route('GET', '/qr/event.png', 'r_qr_event_png');
    self::$routes[] = array('GET', '/qr/(?P<code>TJ-[0-9A-Fa-f]{8})\.(?P<ext>png|svg)', 'r_qr_code');
    self::$routes[] = array('GET', '/qr/(?P<code>TJB-[0-9A-Fa-f]{10})\.(?P<ext>png|svg)', 'r_qr_code');
    self::$routes[] = array('GET', '/qr/(?P<code>TJR-[0-9A-Fa-f]{8})\.(?P<ext>png|svg)', 'r_qr_code');
  }

  // =====================================================================
  // helpers
  // =====================================================================
  public static function fail($status, $msg) { throw new TJ_Fail($status, $msg); }
  /** Event tags: a list or "a, b, c". Leading # removed, spaces tidied, no repeats (any case); up to 10 tags of up to 30 characters. */
  public static function clean_tags($v) {
    $raw = is_array($v) ? $v : (is_string($v) ? explode(',', $v) : array());
    $out = array(); $seen = array();
    foreach ($raw as $x) {
      if (!is_scalar($x)) continue;
      $t = trim(preg_replace('/\s+/u', ' ', str_replace(array('<', '>'), '', ltrim((string) $x, '#'))));
      if ($t === '') continue;
      if (mb_strlen($t) > 30) self::fail(400, 'The tag "' . mb_substr($t, 0, 30) . '…" is too long. Tags can be up to 30 characters.');
      $k = mb_strtolower($t);
      if (isset($seen[$k])) continue;
      $seen[$k] = 1; $out[] = $t;
    }
    if (count($out) > 10) self::fail(400, 'Add up to 10 tags');
    return $out;
  }

  private static function len($s) { return function_exists('mb_strlen') ? mb_strlen($s, 'UTF-8') : strlen($s); }

  /** str() from server.mjs: trims strings, everything else becomes ''. */
  public static function str($v, $name, $max = 200, $required = false) {
    $s = is_string($v) ? trim($v) : '';
    if ($required && $s === '') self::fail(400, $name . ' is required');
    if (self::len($s) > $max) self::fail(400, $name . ' must be ' . $max . ' characters or fewer');
    return $s;
  }
  private static function g($arr, $k, $def = null) { return is_array($arr) && array_key_exists($k, $arr) ? $arr[$k] : $def; }
  private static function has($arr, $k) { return is_array($arr) && array_key_exists($k, $arr); }
  /** JS Number(); $missing => NaN (undefined). */
  public static function num($v, $missing = false) {
    if ($missing) return NAN;
    if ($v === null) return 0.0;
    if (is_bool($v)) return $v ? 1.0 : 0.0;
    if (is_int($v) || is_float($v)) return (float) $v;
    if (is_string($v)) {
      $t = trim($v);
      if ($t === '') return 0.0;
      if ($t === 'Infinity' || $t === '+Infinity') return INF;
      if ($t === '-Infinity') return -INF;
      if (preg_match('/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/', $t)) return (float) $t;
      if (preg_match('/^0[xX][0-9a-fA-F]+$/', $t)) return (float) hexdec($t);
      return NAN;
    }
    return NAN;
  }
  private static function numk($arr, $k) { return self::num(self::g($arr, $k), !self::has($arr, $k)); }
  public static function finite($n) { return (is_int($n) || is_float($n)) && is_finite((float) $n); }
  private static function is_integer_num($n) { return self::finite($n) && floor($n) == $n; }
  public static function round2($n) { return floor($n * 100 + 0.5) / 100; }
  /** Integral floats become ints so JSON matches the Node output. */
  public static function n($x) { return (is_float($x) && is_finite($x) && floor($x) == $x && abs($x) < 1e15) ? (int) $x : $x; }
  private static function valid_email($e) { return (bool) preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/u', $e); }
  private static function q($ctx, $k) { $v = self::g($ctx['query'], $k); return is_string($v) ? $v : ($v === null ? null : ''); }
  private static function rand_hex($bytes) { return bin2hex(random_bytes($bytes)); }
  private static function ticket_code() { return 'TJ-' . strtoupper(self::rand_hex(4)); }
  private static function iso_ms($ms) {
    $s = (int) floor($ms / 1000);
    return gmdate('Y-m-d\TH:i:s', $s) . '.' . sprintf('%03d', (int) round($ms - $s * 1000)) . 'Z';
  }
  private static function now_ms() { return floor(microtime(true) * 1000); }
  private static function by_id($list, $id) { foreach ($list as $x) if ($x['id'] === $id) return $x; return null; }

  public static function settings() { return TJ_Store::settings(); }
  public static function ticket_fee($price) {
    $s = self::settings();
    return $price > 0 ? self::round2($price * $s['feePercent'] + $s['feeFixed']) : 0;
  }
  // v3.0.20: service fee per event. An admin can switch it off for one event (feeOff); the organizer picks who pays it
  // (feePayer): 'buyer' = on top of the ticket price (default), 'organizer' = buyers pay exactly the price, the fee comes out of the organizer's money.
  public static function fee_payer($ev) { return is_array($ev) && self::g($ev, 'feePayer') === 'organizer' ? 'organizer' : 'buyer'; }
  public static function ev_ticket_fee($ev, $price) { return is_array($ev) && !empty($ev['feeOff']) ? 0 : self::ticket_fee($price); }
  public static function buyer_fee($ev, $price) { return self::fee_payer($ev) === 'organizer' ? 0 : self::ev_ticket_fee($ev, $price); }
  public static function org_fee($ev, $price) { return self::fee_payer($ev) === 'organizer' ? self::ev_ticket_fee($ev, $price) : 0; }

  // ---------- users / auth ----------
  public static function current_user() {
    $id = get_current_user_id();
    if (!$id) return null;
    $u = TJ_Store::user_by_id($id);
    // Door scanner accounts stop working the moment their organizer turns them off
    return $u && !$u['suspended'] && ($u['role'] !== 'scanner' || self::scanner_usable($u)) ? $u : null;
  }
  public static function public_user($u) {
    if (!$u) return null;
    return array('id' => $u['id'], 'name' => $u['name'], 'email' => $u['email'], 'phone' => $u['phone'] ? $u['phone'] : '', 'role' => $u['role'], 'organization' => $u['organization'], 'scannerFor' => $u['role'] === 'scanner' ? (($o = self::scanner_org(self::scanner_rec($u))) ? ($o['organization'] ? $o['organization'] : $o['name']) : '') : null, 'suspended' => (bool) $u['suspended'], 'dashLayout' => (string) get_user_meta($u['id'], 'tj_dash_layout', true), 'adminLayout' => (string) get_user_meta($u['id'], 'tj_admin_layout', true));
  }
  private static function require_user() { $u = self::current_user(); if (!$u) self::fail(401, 'Please log in first'); return $u; }
  private static function require_organizer() {
    $u = self::require_user();
    if ($u['role'] !== 'organizer' && $u['role'] !== 'admin') self::fail(403, 'Only organizer accounts can do this');
    return $u;
  }
  private static function require_admin() {
    $u = self::require_user();
    if ($u['role'] !== 'admin') self::fail(403, 'Administrator access required');
    return $u;
  }
  /** Fresh wp_rest nonce for the session that was just started/ended in this request. */
  private static function fresh_nonce() { return wp_create_nonce('wp_rest'); }
  private static function capture_cookie() {
    add_action('set_logged_in_cookie', function ($cookie) { if (defined('LOGGED_IN_COOKIE')) $_COOKIE[LOGGED_IN_COOKIE] = $cookie; });
  }

  /** Creates a WP user. $role: user|organizer|admin. Returns Node-shaped user. */
  public static function create_wp_user($name, $email, $password, $role, $organization, $phone) {
    $login = sanitize_user($email, true);
    if ($login === '' || strlen($login) > 60 || username_exists($login)) {
      $base = substr(sanitize_user(strstr($email, '@', true), true), 0, 40);
      if ($base === '') $base = 'user';
      $login = $base;
      $i = 1;
      while (username_exists($login)) { $i++; $login = $base . $i; }
    }
    $parts = preg_split('/\s+/', trim($name));
    $last = count($parts) > 1 ? array_pop($parts) : '';
    $id = wp_insert_user(array(
      'user_login' => $login, 'user_email' => $email, 'user_pass' => $password, 'display_name' => $name, 'nickname' => $name,
      'first_name' => implode(' ', $parts), 'last_name' => $last, 'role' => TJ_Store::wp_role_for($role),
    ));
    if (is_wp_error($id)) self::fail(400, $id->get_error_message());
    update_user_meta($id, 'tj_phone', $phone);
    update_user_meta($id, 'tj_organization', $organization);
    update_user_meta($id, 'tj_suspended', 0);
    update_user_meta($id, 'tj_created_at', TJ_Store::now_iso());
    TJ_Store::flush_users();
    return TJ_Store::user_by_id($id);
  }

  // ---------- captcha ----------
  /** Test computer? Google's public test keys only run there (on a real website they show a red "testing only" warning and stop no one). */
  public static function local_site() {
    $h = strtolower((string) wp_parse_url(home_url('/'), PHP_URL_HOST));
    return $h === '' || $h === 'localhost' || preg_match('/^(127\.\d+\.\d+\.\d+|::1|0\.0\.0\.0|[^.]+|.+\.(local|test|localhost))$/', $h) === 1;
  }
  public static function captcha_public() {
    $c = self::settings()['captcha'];
    $test = (string) $c['siteKey'] === TJ_Store::RECAPTCHA_TEST_SITE;
    $off = $test && !self::local_site();
    $on = !empty($c['enabled']) && !empty($c['siteKey']) && !empty($c['secretKey']) && !$off;
    return array('siteKey' => $on ? $c['siteKey'] : '', 'register' => (bool) ($on && !empty($c['protectRegister'])), 'checkout' => (bool) ($on && !empty($c['protectCheckout'])), 'testKeys' => $test, 'testKeysOff' => $off);
  }
  /** Simple per-visitor speed limit for forms bots like to hammer (log in, sign up, uploads, checkout). */
  public static function rate_limit($rule, $max, $window) {
    $key = 'tj_rl_' . md5($rule . '|' . self::client_ip());
    $now = time();
    $hits = get_transient($key);
    $hits = is_array($hits) ? array_values(array_filter($hits, function ($t) use ($now, $window) { return $now - $t < $window; })) : array();
    if (count($hits) >= $max) self::fail(429, 'Too many attempts. Please wait ' . max(1, (int) ceil(($window - ($now - $hits[0])) / 60)) . ' minute(s) and try again.');
    $hits[] = $now;
    set_transient($key, $hits, $window);
  }
  /** Real image check: the file's first bytes must match its type (a renamed script or web page is refused). */
  private static function image_bytes_ok($buf, $type) {
    if ($type === 'png') return strlen($buf) > 8 && substr($buf, 0, 4) === "\x89PNG";
    if ($type === 'jpg' || $type === 'jpeg') return strlen($buf) > 3 && substr($buf, 0, 3) === "\xFF\xD8\xFF";
    if ($type === 'gif') return strlen($buf) > 6 && substr($buf, 0, 4) === 'GIF8';
    if ($type === 'webp') return strlen($buf) > 12 && substr($buf, 0, 4) === 'RIFF' && substr($buf, 8, 4) === 'WEBP';
    return false;
  }
  private static function client_ip() {
    $f = isset($_SERVER['HTTP_X_FORWARDED_FOR']) ? trim(explode(',', (string) $_SERVER['HTTP_X_FORWARDED_FOR'])[0]) : '';
    return $f !== '' ? $f : (isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '');
  }
  private static function require_captcha($body, $where) {
    $pub = self::captcha_public();
    if (empty($pub[$where])) return;
    $msg = self::captcha_check(isset($body['captcha']) && is_string($body['captcha']) ? $body['captcha'] : '');
    if ($msg !== '') self::fail(400, $msg);
  }
  /** Asks Google about one "I'm not a robot" answer. Returns '' when it passes (or Google can't be reached), else the message for the visitor. */
  public static function captcha_check($token) {
    $token = (string) $token;
    if ($token === '' || strlen($token) > 4000) return 'Please tick "I\'m not a robot" to continue';
    $res = wp_remote_post('https://www.google.com/recaptcha/api/siteverify', array(
      'timeout' => 8,
      'body' => array('secret' => self::settings()['captcha']['secretKey'], 'response' => $token, 'remoteip' => self::client_ip()),
    ));
    if (is_wp_error($res)) {
      // If Google can't be reached, don't block real customers — log it and continue.
      error_log('[tj captcha] verification service unreachable, allowing request: ' . $res->get_error_message());
      return '';
    }
    $result = json_decode(wp_remote_retrieve_body($res), true);
    if (!is_array($result)) { error_log('[tj captcha] unreadable response, allowing request'); return ''; }
    if (empty($result['success'])) {
      $codes = isset($result['error-codes']) ? (array) $result['error-codes'] : array();
      if (in_array('invalid-input-secret', $codes, true)) error_log('[tj captcha] secret key rejected by Google — check Admin → Settings');
      return in_array('timeout-or-duplicate', $codes, true) ? 'The robot check expired. Please tick "I\'m not a robot" again.' : 'Robot check failed. Please try again.';
    }
    return '';
  }

  // ---------- events ----------
  // Cancelled ticket types (sales stopped) and deleted ones are never for sale; tickets already sold stay valid.
  private static function is_public_tier($t) { return self::g($t, 'visibility') !== 'private' && empty($t['cancelled']) && empty($t['deleted']); }
  private static function geo_num($v) { return (is_int($v) || is_float($v)) && is_finite((float) $v) ? $v : null; }
  // ---------- ticket kinds: paid = fixed price · free = $0 · donation = buyer picks the amount (price = minimum) ----------
  // ---------- products sold with a ticket type (e.g. a T-shirt or a hat), each with optional choices such as sizes ----------
  public static function public_addons($t) {
    $out = array();
    foreach ((array) self::g($t, 'addons', array()) as $a) if (is_array($a)) $out[] = array('id' => $a['id'], 'name' => $a['name'], 'price' => $a['price'], 'choiceLabel' => (string) self::g($a, 'choiceLabel', ''), 'choices' => array_values((array) self::g($a, 'choices', array())));
    return $out;
  }
  private static function clean_addons($list, $tierName, $oldList) {
    if ($list === null || $list === '') return array();
    if (!is_array($list) || ($list && !wp_is_numeric_array($list))) self::fail(400, 'Products for "' . $tierName . '" are not valid');
    if (count($list) > 10) self::fail(400, '"' . $tierName . '" can have up to 10 products');
    $old = is_array($oldList) ? $oldList : array();
    $out = array();
    foreach (array_values($list) as $k => $a) {
      if (!is_array($a)) $a = array();
      $name = self::str(self::g($a, 'name'), 'Product #' . ($k + 1) . ' name for "' . $tierName . '"', 60, true);
      $praw = self::g($a, 'price');
      $price = ($praw === null || $praw === '' || !is_numeric($praw)) ? NAN : self::round2((float) $praw);
      if (!self::finite($price) || $price < 0 || $price > 10000) self::fail(400, 'Price for the product "' . $name . '" must be between 0 and 10,000');
      $label = self::str(self::g($a, 'choiceLabel'), 'Choice name for "' . $name . '"', 30);
      $choices = array();
      foreach ((array) self::g($a, 'choices', array()) as $c) {
        if (!is_scalar($c)) continue;
        $c = trim(wp_strip_all_tags((string) $c));
        if ($c === '' || in_array($c, $choices, true)) continue;
        if (mb_strlen($c) > 40) self::fail(400, 'Each choice for "' . $name . '" must be 40 characters or fewer');
        $choices[] = $c;
      }
      if (count($choices) > 30) self::fail(400, '"' . $name . '" can have up to 30 choices');
      $keep = null;
      $aid = self::g($a, 'id');
      if ($aid) foreach ($old as $o) if (is_array($o) && $o['id'] === $aid) { $keep = $o; break; }
      $out[] = array('id' => $keep ? $keep['id'] : TJ_Store::new_id('addon'), 'name' => $name, 'price' => self::n($price), 'choiceLabel' => $label, 'choices' => $choices);
    }
    return $out;
  }
  /** Products the buyer added: [{tierId, addonId, choice, qty}] → checked lines (only for ticket types in this order). */
  private static function order_extras($ev, $body, $lines, $force = false) {
    $list = is_array(self::g($body, 'extras')) && wp_is_numeric_array($body['extras']) ? array_slice($body['extras'], 0, 200) : array();
    $out = array();
    foreach ($list as $x) {
      if (!is_array($x)) continue;
      $qty = self::numk($x, 'qty');
      if (is_nan($qty) || !$qty) continue;
      if (!self::is_integer_num($qty) || $qty < 0 || $qty > 50) self::fail(400, 'You can add up to 50 of each product');
      $tier = null;
      foreach ($lines as $l) if ($ev['tiers'][$l['ti']]['id'] === self::g($x, 'tierId')) $tier = $ev['tiers'][$l['ti']];
      if (!$tier) self::fail(400, 'Products can only be bought together with their ticket');
      $ad = null;
      foreach ((array) self::g($tier, 'addons', array()) as $a) if (is_array($a) && $a['id'] === self::g($x, 'addonId')) $ad = $a;
      // already paid through WooCommerce but the organizer removed the product since: keep what was bought
      if (!$ad && $force && is_scalar(self::g($x, 'name')) && is_numeric(self::g($x, 'price'))) $ad = array('id' => (string) $x['addonId'], 'name' => (string) $x['name'], 'price' => (float) $x['price'], 'choiceLabel' => (string) self::g($x, 'choiceLabel', ''), 'choices' => array());
      if (!$ad) self::fail(400, 'One of the products you picked is no longer available. Please pick it again.');
      $choice = is_scalar(self::g($x, 'choice')) ? trim((string) $x['choice']) : '';
      $choices = (array) self::g($ad, 'choices', array());
      if ($choices && !in_array($choice, $choices, true)) {
        if (!$force) self::fail(400, 'Choose a ' . strtolower(self::g($ad, 'choiceLabel') ? $ad['choiceLabel'] : 'option') . ' for "' . $ad['name'] . '"');
      }
      if (!$choices && !$force) $choice = '';
      $found = false;
      foreach ($out as $k => $e) if ($e['tierId'] === $tier['id'] && $e['addonId'] === $ad['id'] && $e['choice'] === $choice) { $out[$k]['qty'] += (int) $qty; $found = true; }
      if (!$found) $out[] = array('tierId' => $tier['id'], 'tierName' => $tier['name'], 'addonId' => $ad['id'], 'name' => $ad['name'], 'choiceLabel' => (string) self::g($ad, 'choiceLabel', ''), 'choice' => $choice, 'price' => self::n((float) $ad['price']), 'qty' => (int) $qty);
    }
    if (!$force) foreach ($out as $e) if ($e['qty'] > 50) self::fail(400, 'You can add up to 50 of "' . $e['name'] . '"');
    // "Only one product" ticket types: one product in total for that ticket
    if (!$force) foreach ($lines as $l) {
      $tier = $ev['tiers'][$l['ti']];
      if (self::g($tier, 'addonPick') !== 'one') continue;
      $n = 0; foreach ($out as $e) if ($e['tierId'] === $tier['id']) $n += $e['qty'];
      if ($n > 1) self::fail(400, 'You can choose only one product with "' . $tier['name'] . '"');
    }
    return $out;
  }
  public static function extra_label($x) {
    return $x['qty'] . ' × ' . $x['name'] . ($x['choice'] !== '' ? ' (' . (!empty($x['choiceLabel']) ? $x['choiceLabel'] : 'Option') . ': ' . $x['choice'] . ')' : '');
  }
  public static function tier_kind($t) {
    $k = self::g($t, 'kind');
    if (in_array($k, array('paid', 'free', 'donation'), true)) return $k;
    return (float) $t['price'] > 0 ? 'paid' : 'free';
  }
  /** soon = sales not started · open = can be bought · closed = sales end has passed */
  public static function tier_sale_state($t) {
    $now = self::now_ms(); $s = self::g($t, 'salesStart'); $e = self::g($t, 'salesEnd');
    if ($s && TJ_Store::ts_ms($s) > $now) return 'soon';
    if ($e && TJ_Store::ts_ms($e) <= $now) return 'closed';
    return 'open';
  }
  public static function tier_on_sale($t) { return self::tier_sale_state($t) === 'open'; }
  /** Lowest open public price for "From $X" labels: priceFrom, priceKind, soldOut, salesStart (next opening when none on sale) */
  public static function lowest_price($tiers) {
    $best = null; $next = null; $avail = 0; $closed = 0;
    foreach ($tiers as $t) {
      if (!self::is_public_tier($t) || $t['quantity'] - $t['sold'] <= 0) continue;
      $avail++;
      $st = self::tier_sale_state($t);
      if ($st === 'closed') { $closed++; continue; }
      if ($st === 'soon') { if ($next === null || strcmp($t['salesStart'], $next) < 0) $next = $t['salesStart']; continue; }
      if ($best === null || $t['price'] < $best['price'] || ($t['price'] == $best['price'] && self::tier_kind($t) === 'paid')) $best = $t;
    }
    return $best ? array('priceFrom' => $best['price'], 'priceKind' => self::tier_kind($best), 'soldOut' => false) : array('priceFrom' => null, 'priceKind' => null, 'soldOut' => $next === null && !($avail > 0 && $closed === $avail), 'salesStart' => $next, 'salesClosed' => $next === null && $avail > 0 && $closed === $avail);
  }

  /** Tickets of each type this person already bought for the event (refunded and complimentary orders don't count). */
  public static function bought_by($user, $event_id) {
    $out = array();
    if (!$user) return $out;
    foreach (TJ_Store::orders() as $o) {
      if ((int) $o['userId'] !== (int) $user['id'] || $o['eventId'] !== $event_id || $o['status'] === 'refunded' || !empty($o['comp'])) continue;
      foreach ($o['items'] as $i) $out[$i['tierId']] = (isset($out[$i['tierId']]) ? $out[$i['tierId']] : 0) + (int) $i['qty'];
    }
    return $out;
  }

  public static function public_event($ev, $viewer) {
    $org = TJ_Store::user_by_id($ev['organizerId']);
    $mine = self::bought_by($viewer, $ev['id']);
    $own = $viewer && ($viewer['id'] === (int) $ev['organizerId'] || $viewer['role'] === 'admin');
    $caps = class_exists('TJ_Seating') ? TJ_Seating::caps($ev) : null;
    $tiers = array();
    foreach ($ev['tiers'] as $t) {
      // cancelled ticket types are shown like private ones (owner and admins only); deleted ones are never shown
      if (!empty($t['deleted']) || (!self::is_public_tier($t) && !$own)) continue;
      $tiers[] = array('id' => $t['id'], 'name' => $t['name'], 'description' => (string) self::g($t, 'description', ''), 'visibility' => self::g($t, 'visibility') === 'private' || !empty($t['cancelled']) ? 'private' : 'public', 'cancelled' => !empty($t['cancelled']),
        'kind' => self::tier_kind($t), 'price' => $t['price'], 'suggested' => self::g($t, 'suggested'), 'salesStart' => self::g($t, 'salesStart'), 'salesEnd' => self::g($t, 'salesEnd'), 'saleState' => self::tier_sale_state($t), 'onSale' => self::tier_on_sale($t), 'maxPerPerson' => self::g($t, 'maxPerPerson') ? (int) $t['maxPerPerson'] : null, 'boughtByYou' => isset($mine[$t['id']]) ? $mine[$t['id']] : 0, 'remaining' => max(0, min($t['quantity'] - $t['sold'], $caps !== null && isset($caps[$t['id']]) ? $caps[$t['id']] : PHP_INT_MAX)), 'seated' => $caps !== null && self::g($t, 'seated') !== false, 'fee' => self::n(self::buyer_fee($ev, $t['price'])), 'addons' => self::public_addons($t), 'addonPick' => self::g($t, 'addonPick') === 'one' ? 'one' : 'many');
    }
    return array(
      'id' => $ev['id'], 'title' => $ev['title'], 'category' => $ev['category'], 'tags' => array_values(array_filter((array) self::g($ev, 'tags', array()), 'is_string')), 'description' => $ev['description'],
      'startsAt' => $ev['startsAt'], 'endsAt' => $ev['endsAt'], 'venue' => $ev['venue'], 'address' => $ev['address'], 'city' => $ev['city'],
      'format' => self::g($ev, 'format') === 'virtual' ? 'virtual' : 'in_person',
      // the join link is only for the organizer and people with tickets
      'onlineUrl' => self::g($ev, 'format') === 'virtual' && ($own || array_sum(array_map('intval', $mine)) > 0) ? (string) self::g($ev, 'onlineUrl', '') : '',
      'seating' => class_exists('TJ_Seating') ? TJ_Seating::public_seating($ev) : null,
      'rsvp' => class_exists('TJ_Rsvp') ? TJ_Rsvp::public_info($ev, (bool) $own) : null,
      'ppv' => class_exists('TJ_Ppv') ? TJ_Ppv::public_info($ev, (bool) $own) : null,
      'imageUrl' => self::g($ev, 'imageUrl', ''), 'imageShareUrl' => (string) self::g($ev, 'imageShareUrl', ''), 'flyers' => is_array(self::g($ev, 'flyers')) ? array_values($ev['flyers']) : array(), 'imageLabel' => (string) self::g($ev, 'imageLabel', ''), 'status' => $ev['status'], 'postponed' => is_array(self::g($ev, 'postponed')) ? array('from' => (string) self::g($ev['postponed'], 'from', ''), 'tba' => !empty($ev['postponed']['tba']), 'note' => (string) self::g($ev['postponed'], 'note', ''), 'at' => (string) self::g($ev['postponed'], 'at', '')) : null, 'featured' => !empty($ev['featured']), 'slug' => (string) self::g($ev, 'slug', ''), 'url' => class_exists('TJ_Permalinks') ? TJ_Permalinks::url($ev) : '',
      'lat' => self::geo_num(self::g($ev, 'lat')), 'lng' => self::geo_num(self::g($ev, 'lng')), 'geoPrecision' => self::g($ev, 'geoPrecision') ? $ev['geoPrecision'] : null,
      'organizer' => (!empty($ev['organizerName']) ? $ev['organizerName'] : ($org ? ($org['organization'] ? $org['organization'] : $org['name']) : 'Unknown')),
      'organizerName' => (!empty($ev['organizerName']) ? $ev['organizerName'] : ($org ? ($org['organization'] ? $org['organization'] : $org['name']) : '')),
      'organizers' => TJ_Directory::event_organizers($ev), 'organizerProfiles' => self::organizer_profiles($ev), 'extraVenues' => is_array(self::g($ev, 'extraVenues')) ? $ev['extraVenues'] : array(),
      'schedule' => self::g($ev, 'schedule') ? $ev['schedule'] : 'single', 'seriesId' => self::g($ev, 'seriesId') ? $ev['seriesId'] : null,
      'sessionLabel' => (string) self::g($ev, 'sessionLabel', ''), 'series' => self::g($ev, 'seriesId') ? self::series_dates($ev, $viewer) : array(),
      'isOwner' => (bool) $own,
      'feePayer' => self::fee_payer($ev), 'feeOff' => !empty($ev['feeOff']),
      'sponsors' => is_array(self::g($ev, 'sponsors')) ? $ev['sponsors'] : array(),
      'venueId' => self::venue_id_for($ev['venue'], (string) $ev['city']),
      'tiers' => $tiers,
    );
  }

  /** Every date/time in a recurring series (owners and admins also see drafts and cancelled dates). */
  public static function series_dates($ev, $viewer) {
    $own = $viewer && ($viewer['id'] === (int) $ev['organizerId'] || $viewer['role'] === 'admin');
    $out = array();
    foreach (TJ_Store::events() as $e) {
      if (self::g($e, 'seriesId') !== $ev['seriesId']) continue;
      if (!$own && $e['status'] !== 'published') continue;
      $sold_out = true;
      foreach ($e['tiers'] as $t) { if (!self::is_public_tier($t)) continue; if ($t['quantity'] - $t['sold'] > 0) { $sold_out = false; break; } }
      $out[] = array('id' => $e['id'], 'startsAt' => $e['startsAt'], 'endsAt' => $e['endsAt'], 'status' => $e['status'], 'sessionLabel' => (string) self::g($e, 'sessionLabel', ''), 'soldOut' => $sold_out);
    }
    self::sort_starts($out);
    return $out;
  }

  // Extra flyers after the main one (shown as a slideshow on the event page). Up to 9 more, 10 in all.
  private static function clean_flyers($list, $main) {
    $out = array(); $seen = array();
    foreach (array_slice(is_array($list) ? array_values($list) : array(), 0, 30) as $f) {
      $url = self::clean_image_url(is_array($f) ? self::g($f, 'url') : $f);
      if ($url === '' || $url === $main || isset($seen[$url])) continue;
      $seen[$url] = true;
      $share = is_array($f) && self::g($f, 'shareUrl') ? self::clean_image_url($f['shareUrl']) : '';
      $label = is_array($f) ? trim(preg_replace('/\s+/', ' ', preg_replace('/[\x00-\x1f\x7f<>]/', ' ', (string) self::g($f, 'label', '')))) : '';
      $label = function_exists('mb_substr') ? mb_substr($label, 0, 40) : substr($label, 0, 40);
      $row = array('url' => $url); if ($share !== '') $row['shareUrl'] = $share; if ($label !== '') $row['label'] = $label;
      $out[] = $row;
      if (count($out) > 9) self::fail(400, 'An event can have up to 10 flyers');
    }
    return $out;
  }
  private static function clean_image_url($v) {
    $s = self::str($v, 'Image URL', 500);
    if ($s === '') return '';
    if (!preg_match('~^(/uploads/[\w.-]+|https?://[^\s"\'()\\\\<>]+)$~', $s)) self::fail(400, 'Image URL is not valid');
    return $s;
  }

  public static function validate_event($b, $existing) {
    $title = self::str(self::g($b, 'title'), 'Title', 120, true);
    $category = self::g($b, 'category');
    if (!is_string($category) || !(in_array($category, TJ_Store::$CATEGORIES, true) || ($existing && $category === self::g($existing, 'category')))) self::fail(400, 'Choose a valid category');
    $tags = self::clean_tags(self::g($b, 'tags'));
    $description = self::str(self::g($b, 'description'), 'Description', 5000, true);
    $start = TJ_Store::ts_ms(self::g($b, 'startsAt'));
    if (is_nan($start)) self::fail(400, 'Start date/time is required');
    $end = self::g($b, 'endsAt') ? TJ_Store::ts_ms(self::g($b, 'endsAt')) : $start + 3 * 3600000;
    if (is_nan($end) || $end < $start) self::fail(400, 'End time must be after the start time');
    $orgIn = is_array(self::g($b, 'organizers')) && count($b['organizers']) ? $b['organizers'] : array(self::g($b, 'organizerName'));
    $organizers = array();
    foreach (array_slice(array_values($orgIn), 0, 20) as $raw) {
      $nm = preg_replace('/\s+/', ' ', trim(is_scalar($raw) ? (string) $raw : ''));
      if ($nm === '') continue;
      if (self::len($nm) > 100) self::fail(400, 'Each organizer name must be 100 characters or less');
      $dup = false; foreach ($organizers as $x) if (TJ_Directory::norm($x) === TJ_Directory::norm($nm)) $dup = true;
      if (!$dup) $organizers[] = $nm;
    }
    if (!count($organizers)) self::fail(400, 'Organizer is required');
    if (count($organizers) > 10) self::fail(400, 'An event can have at most 10 organizers');
    $organizerName = TJ_Directory::join_names($organizers);
    $extraVenues = array();
    $xvIn = self::g($b, 'extraVenues');
    if (is_array($xvIn)) {
      if (count($xvIn) > 9) self::fail(400, 'An event can have at most 10 venues');
      foreach (array_values($xvIn) as $i => $xv) {
        $xv = is_array($xv) ? $xv : array();
        $xn = self::str(self::g($xv, 'name'), 'Venue #' . ($i + 2) . ' name', 120, true);
        $xa = self::str(self::g($xv, 'address'), 'Venue #' . ($i + 2) . ' address', 200);
        $xc = self::str(self::g($xv, 'city'), 'Venue #' . ($i + 2) . ' city', 80);
        $xlat = self::g($xv, 'lat'); $xlng = self::g($xv, 'lng');
        $ok = $xlat !== null && $xlng !== null && is_numeric($xlat) && is_numeric($xlng) && TJ_Geo::valid_lat_lng((float) $xlat, (float) $xlng);
        $extraVenues[] = array('name' => $xn, 'address' => $xa, 'city' => $xc, 'lat' => $ok ? round((float) $xlat, 6) : null, 'lng' => $ok ? round((float) $xlng, 6) : null);
      }
    }
    $schedule = in_array(self::g($b, 'schedule'), array('single', 'multi', 'series'), true) ? $b['schedule'] : 'single';
    $sessionLabel = self::str(self::g($b, 'sessionLabel'), 'Session name', 60);
    // In person (venue + city required) or virtual (online, with an optional join link for ticket holders)
    $isPpv = class_exists('TJ_Ppv') && TJ_Ppv::is_ppv($b, $existing);
    $format = self::g($b, 'format') === 'virtual' || $isPpv ? 'virtual' : 'in_person';
    $online = $format === 'virtual';
    $venue = self::str(self::g($b, 'venue'), 'Venue', 120, !$online);
    if ($online && $venue === '') $venue = 'Online event';
    $address = $online ? '' : self::str(self::g($b, 'address'), 'Address', 200);
    $city = self::str(self::g($b, 'city'), 'City', 80, !$online);
    $onlineUrl = $online && !$isPpv ? self::str(self::g($b, 'onlineUrl'), 'Online link', 500) : '';
    if ($onlineUrl !== '' && !preg_match('~^https?://[^\s"\'<>]+$~i', $onlineUrl)) {
      if (preg_match('~^[\w-]+(\.[\w-]+)+(/\S*)?$~', $onlineUrl)) $onlineUrl = 'https://' . $onlineUrl;
      else self::fail(400, 'The online link must be a web address, like https://zoom.us/j/123456');
    }
    $imageUrl = self::clean_image_url(self::g($b, 'imageUrl'));
    $imageShareUrl = $imageUrl ? self::clean_image_url(self::g($b, 'imageShareUrl')) : '';
    $flyers = $imageUrl ? self::clean_flyers(self::g($b, 'flyers'), $imageUrl) : array();
    $imageLabel = $imageUrl && $flyers ? trim(preg_replace('/\s+/', ' ', preg_replace('/[\x00-\x1f\x7f<>]/', ' ', (string) self::g($b, 'imageLabel', '')))) : '';
    $imageLabel = function_exists('mb_substr') ? mb_substr($imageLabel, 0, 40) : substr($imageLabel, 0, 40);
    $allowed = $existing ? array('published', 'private', 'draft', 'cancelled') : array('published', 'private', 'draft');
    $status = in_array(self::g($b, 'status'), $allowed, true) ? $b['status'] : 'draft';

    // RSVP (optional): guests reply Yes / Maybe / No. With RSVP on, an event doesn't need ticket types.
    $rsvp = class_exists('TJ_Rsvp') ? TJ_Rsvp::clean_settings(self::g($b, 'rsvp'), $existing ? self::g($existing, 'rsvp') : null, $end) : null;
    if ($rsvp) { $rg = TJ_Rsvp::cfg(); if (!$rg['on'] && !($existing && is_array(self::g($existing, 'rsvp')))) self::fail(400, 'RSVP is turned off on this site right now'); }
    // Pay-per-view: codes are sold like tickets (one ticket = one watch code)
    $ppv = $isPpv ? TJ_Ppv::clean_event(self::g($b, 'ppv'), $existing ? self::g($existing, 'ppv') : null) : null;
    if ($ppv && $rsvp) self::fail(400, "A pay-per-view event can't collect RSVPs");
    $bt = self::g($b, 'tiers');
    if ($bt === null) $bt = array();
    if ($ppv && (!is_array($bt) || count(array_filter($bt, function ($t) { return is_array($t) && empty($t['deleted']); })) < 1)) self::fail(400, 'Set the price of a watch code');
    if (!is_array($bt) || !wp_is_numeric_array($bt) || (count($bt) < 1 && !$rsvp)) self::fail(400, count((array) $bt) < 1 ? 'Add at least one ticket type, or turn on 📩 RSVP' : 'Add at least one ticket type');
    if (count($bt) > 10) self::fail(400, 'Maximum 10 ticket types');
    $oldTiers = $existing ? $existing['tiers'] : array();
    $tiers = array();
    foreach (array_values($bt) as $i => $t) {
      if (!is_array($t)) $t = array();
      $name = self::str(self::g($t, 'name'), 'Ticket type #' . ($i + 1) . ' name', 60, true);
      $kind = in_array(self::g($t, 'kind'), array('paid', 'free', 'donation'), true) ? $t['kind'] : (self::numk($t, 'price') > 0 ? 'paid' : 'free');
      $praw = self::g($t, 'price');
      $price = $kind === 'free' ? 0 : self::round2(($praw === null || $praw === '') ? 0 : self::numk($t, 'price'));
      if (!self::finite($price) || $price < 0 || $price > 10000) self::fail(400, ($kind === 'donation' ? 'Minimum donation' : 'Price') . ' for "' . $name . '" must be between 0 and 10,000');
      if ($kind === 'paid' && $price <= 0) self::fail(400, '"' . $name . '" is a paid ticket, so it needs a price above $0. Choose "Free" for free tickets.');
      $suggested = null;
      $sraw = self::g($t, 'suggested');
      if ($kind === 'donation' && $sraw !== null && trim((string) $sraw) !== '') {
        $suggested = self::round2(self::numk($t, 'suggested'));
        if (!self::finite($suggested) || $suggested < $price || $suggested > 10000) self::fail(400, 'Suggested donation for "' . $name . '" must be at least the minimum (' . TJ_Notify::money($price) . ') and at most 10,000');
      }
      $quantity = self::numk($t, 'quantity');
      if (!self::is_integer_num($quantity) || $quantity < 1 || $quantity > 100000) self::fail(400, 'Quantity for "' . $name . '" must be a whole number from 1 to 100,000');
      $old = null;
      if (self::g($t, 'id')) foreach ($oldTiers as $o) if ($o['id'] === $t['id']) { $old = $o; break; }
      if ($old && $quantity < $old['sold']) self::fail(400, '"' . $name . '" already sold ' . $old['sold'] . '; quantity can\'t be lower');
      if ($old && $old['sold'] - (int) self::g($old, 'comped', 0) > 0 && $kind !== self::tier_kind($old)) self::fail(400, '"' . $name . '" has sales; it can\'t be changed between paid, free and donation');
      $tdesc = self::str(self::g($t, 'description'), 'Description for "' . $name . '"', 300);
      // optional: when this ticket type goes on sale (a countdown shows until then)
      $salesStart = null;
      $ssraw = self::g($t, 'salesStart');
      if ($ssraw !== null && is_scalar($ssraw) && trim((string) $ssraw) !== '') {
        $ssms = TJ_Store::ts_ms((string) $ssraw);
        if (!$ssms) self::fail(400, 'Sales start for "' . $name . '" is not a valid date and time');
        if ($ssms >= TJ_Store::ts_ms(self::iso_ms($end))) self::fail(400, 'Sales for "' . $name . '" must start before the event ends');
        $salesStart = self::iso_ms($ssms);
      }
      // optional: when this ticket type stops selling (a countdown shows while it is on sale)
      $salesEnd = null;
      $seraw = self::g($t, 'salesEnd');
      if ($seraw !== null && is_scalar($seraw) && trim((string) $seraw) !== '') {
        $sems = TJ_Store::ts_ms((string) $seraw);
        if (!$sems) self::fail(400, 'Sales end for "' . $name . '" is not a valid date and time');
        if ($salesStart && $sems <= TJ_Store::ts_ms($salesStart)) self::fail(400, 'Sales end for "' . $name . '" must be after its sales start');
        if ($sems > TJ_Store::ts_ms(self::iso_ms($end))) self::fail(400, 'Sales for "' . $name . '" must end by the time the event ends');
        $salesEnd = self::iso_ms($sems);
      }
      // optional: most tickets of this type one person (account) can buy, across all their orders
      $maxPerPerson = null;
      $mraw = self::g($t, 'maxPerPerson');
      if ($mraw !== null && is_scalar($mraw) && trim((string) $mraw) !== '') {
        $mv = self::numk($t, 'maxPerPerson');
        if (!self::is_integer_num($mv) || $mv < 1 || $mv > 100) self::fail(400, 'Max per person for "' . $name . '" must be a whole number from 1 to 100');
        $maxPerPerson = (int) $mv;
      }
      $addons = self::clean_addons(self::g($t, 'addons'), $name, $old ? self::g($old, 'addons', array()) : array());
      $tiers[] = array(
        'id' => $old ? $old['id'] : TJ_Store::new_id('tier'), 'name' => $name, 'description' => $tdesc,
        'visibility' => self::g($t, 'visibility') === 'private' ? 'private' : 'public', 'kind' => $kind, 'price' => self::n($price), 'suggested' => $kind === 'donation' && $suggested !== null ? self::n($suggested) : null, 'salesStart' => $salesStart, 'salesEnd' => $salesEnd, 'maxPerPerson' => $maxPerPerson, 'quantity' => (int) $quantity,
        'addons' => $addons, 'addonPick' => self::g($t, 'addonPick') === 'one' ? 'one' : 'many', 'sold' => $old ? (int) $old['sold'] : 0, 'comped' => $old ? (int) self::g($old, 'comped', 0) : 0,
      );
      // Assigned seat switch (only matters on events with a seating chart): off = general admission, no seat
      $seatIn = self::g($t, 'seated');
      if ($seatIn === false || ($seatIn === null && $old && self::g($old, 'seated') === false)) $tiers[count($tiers) - 1]['seated'] = false;
      if (!empty($t['cancelled'])) $tiers[count($tiers) - 1]['cancelled'] = true;
    }
    foreach ($oldTiers as $o) {
      if ($o['sold'] > 0) {
        $kept = false;
        foreach ($tiers as $t) if ($t['id'] === $o['id']) $kept = true;
        // deleted ticket type with sales: kept out of sight so its sold tickets stay valid and in reports
        if (!$kept) $tiers[] = array_merge($o, array('cancelled' => true, 'deleted' => true, 'deletedAt' => self::g($o, 'deletedAt') ? $o['deletedAt'] : TJ_Store::now_iso()));
      }
    }
    // Assigned seating (in-person events only): sold seats must stay in the chart
    $taken = $existing && class_exists('TJ_Seating') ? TJ_Seating::taken($existing['id']) : array();
    if ($online && $taken) self::fail(400, 'Seats are already sold for this event, so it can\'t be changed to virtual');
    $seating = $online || !class_exists('TJ_Seating') ? null : TJ_Seating::clean(self::g($b, 'seating'), $tiers, $taken);
    if ($seating && $existing) {
      // a ticket type's Assigned seat switch can't change once its tickets were sold that way
      $seatedSold = array();
      foreach (TJ_Store::orders() as $o) {
        if ($o['eventId'] !== $existing['id'] || $o['status'] === 'refunded') continue;
        foreach ((array) self::g($o, 'tickets', array()) as $tk) if (!empty($tk['seatId']) && empty($tk['refunded']) && empty($tk['void'])) $seatedSold[$tk['tierId']] = true;
      }
      foreach ($tiers as $t) {
        if (!empty($t['deleted'])) continue;
        $old = null;
        foreach ($oldTiers as $o) if ($o['id'] === $t['id']) $old = $o;
        if (!$old) continue;
        if (self::g($t, 'seated') === false && isset($seatedSold[$t['id']])) self::fail(400, '"' . $t['name'] . '" already sold tickets with seats, so 🪑 Assigned seat can\'t be turned off for it');
        if (!empty($existing['seating']) && self::g($old, 'seated') === false && self::g($t, 'seated') !== false && (int) $old['sold'] > 0) self::fail(400, '"' . $t['name'] . '" already sold ' . (int) $old['sold'] . ' general admission ticket' . ((int) $old['sold'] === 1 ? '' : 's') . ' without seats, so 🪑 Assigned seat can\'t be turned on for it. Add a new ticket type for seated tickets instead.');
      }
    }
    $bl = $online ? null : self::g($b, 'lat'); $bg = $online ? null : self::g($b, 'lng');
    $lat = $bl === null || $bl === '' ? NAN : self::num($bl);
    $lng = $bg === null || $bg === '' ? NAN : self::num($bg);
    if (TJ_Geo::valid_lat_lng($lat, $lng)) {
      $gp = self::g($b, 'geoPrecision');
      $geo = array('lat' => round($lat * 1e6) / 1e6, 'lng' => round($lng * 1e6) / 1e6, 'geoPrecision' => $gp === 'pin' ? 'pin' : (in_array($gp, array('venue', 'address', 'city'), true) ? $gp : 'pin'));
    } else $geo = array('lat' => null, 'lng' => null, 'geoPrecision' => null);
    if ($ppv) { foreach ($tiers as &$pt) $pt['maxPerPerson'] = min(self::g($pt, 'maxPerPerson') ? (int) $pt['maxPerPerson'] : $ppv['maxPerOrder'], $ppv['maxPerOrder']); unset($pt); $seating = null; }
    return array_merge(array(
      'feePayer' => self::g($b, 'feePayer') === 'organizer' ? 'organizer' : 'buyer',
      'sponsors' => self::clean_sponsors(self::g($b, 'sponsors')),
      'title' => $title, 'category' => $category, 'tags' => $tags, 'description' => $description, 'startsAt' => self::iso_ms($start), 'endsAt' => self::iso_ms($end),
      'organizerName' => $organizerName, 'organizers' => $organizers, 'extraVenues' => $extraVenues, 'schedule' => $schedule, 'sessionLabel' => $sessionLabel, 'venue' => $venue, 'address' => $address, 'city' => $city, 'format' => $format, 'onlineUrl' => $onlineUrl, 'seating' => $seating, 'rsvp' => $rsvp, 'imageUrl' => $imageUrl, 'imageShareUrl' => $imageShareUrl, 'flyers' => $flyers, 'imageLabel' => $imageLabel, 'status' => $status, 'tiers' => $tiers, 'ppv' => $ppv,
    ), $geo);
  }

  /** Looks up map coordinates for an event that has none (never overrides an organizer's pin). */
  public static function ensure_geo($ev, $budget = 10) {
    if (self::g($ev, 'format') === 'virtual' || TJ_Geo::valid_lat_lng(self::g($ev, 'lat'), self::g($ev, 'lng'))) return $ev;
    $s = self::settings();
    $hit = TJ_Geo::geocode_place(array('venue' => $ev['venue'], 'address' => $ev['address'], 'city' => $ev['city'], 'country' => $s['maps']['country']), $budget ? microtime(true) + $budget : null);
    TJ_Store::flush_cache();
    $live = TJ_Store::get_event($ev['id']);
    if ($hit && $live && !TJ_Geo::valid_lat_lng(self::g($live, 'lat'), self::g($live, 'lng'))) {
      $live['lat'] = round($hit['lat'] * 1e6) / 1e6;
      $live['lng'] = round($hit['lng'] * 1e6) / 1e6;
      $live['geoPrecision'] = $hit['precision'];
      TJ_Store::save_event($live);
      return $live;
    }
    return $live ? $live : $ev;
  }
  public static function locate_missing() {
    foreach (TJ_Store::events() as $e) if (!TJ_Geo::valid_lat_lng(self::g($e, 'lat'), self::g($e, 'lng'))) self::ensure_geo($e);
  }

  private static function owned_event($user, $id) {
    $ev = TJ_Store::get_event((string) $id);
    if (!$ev || ($ev['organizerId'] !== $user['id'] && $user['role'] !== 'admin')) self::fail(404, 'Event not found');
    return $ev;
  }

  public static function event_stats($ev) {
    $orders = array();
    foreach (TJ_Store::orders() as $o) if ($o['eventId'] === $ev['id'] && $o['status'] !== 'refunded' && empty($o['test'])) $orders[] = $o;
    $sold = 0; $capacity = 0; $comped = 0; $revenue = 0;
    foreach ($ev['tiers'] as $t) {
      $c = (int) self::g($t, 'comped', 0);
      $sold += $t['sold']; $capacity += $t['quantity']; $comped += $c;
      // revenue = what buyers actually paid (prices can change after sales start)
      foreach ($orders as $o) { if (!empty($o['comp'])) continue; foreach ($o['items'] as $i) if ($i['tierId'] === $t['id']) $revenue += $i['price'] * $i['qty']; }
    }
    $checked = 0; $paidOrders = 0; $compOrders = 0;
    foreach ($orders as $o) {
      foreach ($o['tickets'] as $t) if (!empty($t['checkedIn'])) $checked++;
      if (!empty($o['comp'])) $compOrders++; else $paidOrders++;
    }
    $xs = 0; $xr = 0; $of = 0;
    foreach ($orders as $o) foreach ((array) self::g($o, 'extras', array()) as $x) { $xs += (int) $x['qty']; $xr += $x['price'] * $x['qty']; }
    foreach ($orders as $o) $of += (float) self::g($o, 'orgFees', 0); // service fees the organizer paid
    return array('extrasSold' => $xs, 'extrasRevenue' => self::n(self::round2($xr)), 'sold' => $sold, 'capacity' => $capacity, 'comped' => $comped, 'paidSold' => $sold - $comped, 'revenue' => self::n(self::round2($revenue)), 'orgFees' => self::n(self::round2($of)), 'net' => self::n(self::round2($revenue - $of)),
      'orders' => $paidOrders, 'compOrders' => $compOrders, 'checkedIn' => $checked, 'shareViews' => (int) self::g($ev, 'shareViews', 0));
  }

  /** First/last name for any order (older orders only stored a full name) */
  public static function split_name($o) {
    if (self::g($o, 'buyerFirstName') || self::g($o, 'buyerLastName')) return array('buyerFirstName' => (string) self::g($o, 'buyerFirstName', ''), 'buyerLastName' => (string) self::g($o, 'buyerLastName', ''));
    $p = preg_split('/\s+/', trim((string) self::g($o, 'buyerName', '')));
    $n = count($p);
    return array('buyerFirstName' => $n > 1 ? implode(' ', array_slice($p, 0, -1)) : (string) $p[0], 'buyerLastName' => $n > 1 ? $p[$n - 1] : '');
  }
  public static function order_view($o) {
    $ev = TJ_Store::get_event($o['eventId']);
    unset($o['cardFingerprint']);
    $o['event'] = $ev ? array('id' => $ev['id'], 'title' => $ev['title'], 'startsAt' => $ev['startsAt'], 'venue' => $ev['venue'], 'address' => $ev['address'], 'city' => $ev['city'], 'imageUrl' => self::g($ev, 'imageUrl', ''), 'category' => $ev['category'], 'status' => $ev['status'],
      'format' => self::g($ev, 'format') === 'virtual' ? 'virtual' : 'in_person', 'onlineUrl' => self::g($ev, 'format') === 'virtual' && $o['status'] !== 'refunded' ? (string) self::g($ev, 'onlineUrl', '') : '', 'ppv' => is_array(self::g($ev, 'ppv')) && !empty($ev['ppv']['on'])) : null;
    return $o;
  }

  // ---------- card helpers ----------
  public static function luhn_ok($num) {
    $sum = 0; $alt = false;
    for ($i = strlen($num) - 1; $i >= 0; $i--) {
      $d = ord($num[$i]) - 48;
      if ($alt) { $d *= 2; if ($d > 9) $d -= 9; }
      $sum += $d; $alt = !$alt;
    }
    return $sum % 10 === 0;
  }
  public static function card_brand($num) {
    if (preg_match('/^4/', $num)) return 'Visa';
    if (preg_match('/^(5[1-5]|2(2[2-9][1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720))/', $num)) return 'Mastercard';
    if (preg_match('/^3[47]/', $num)) return 'Amex';
    if (preg_match('/^(6011|65|64[4-9])/', $num)) return 'Discover';
    if (preg_match('/^35(2[89]|[3-8])/', $num)) return 'JCB';
    if (preg_match('/^3(0[0-5]|[68])/', $num)) return 'Diners';
    return 'Card';
  }
  /** Same card → same fingerprint, but the number can't be recovered from it. */
  public static function card_info($num, $holder) {
    return array('cardLast4' => substr($num, -4), 'cardBrand' => self::card_brand($num), 'cardHolder' => $holder ? $holder : '',
      'cardFingerprint' => 'fp_' . substr(hash_hmac('sha256', $num, self::settings()['cardHashKey']), 0, 20));
  }

  private static function admin_user($u) {
    $orders = array();
    foreach (self::paid_orders() as $o) if ($o['userId'] === $u['id']) $orders[] = $o;
    $tickets = 0; $spent = 0;
    foreach ($orders as $o) { $tickets += count($o['tickets']); $spent += $o['total']; }
    $events = 0;
    foreach (TJ_Store::events() as $e) if ($e['organizerId'] === $u['id']) $events++;
    return array_merge(self::public_user($u), array('createdAt' => $u['createdAt'], 'lastLoginAt' => $u['lastLoginAt'] ? $u['lastLoginAt'] : null, 'deleted' => isset($u['deleted']) ? $u['deleted'] : null,
      'orders' => count($orders), 'ticketsBought' => $tickets, 'spent' => self::n(self::round2($spent)), 'events' => $events));
  }
  private static function admin_order($o) {
    $u = $o['userId'] ? TJ_Store::user_by_id($o['userId']) : null;
    return array_merge(self::order_view($o), array('account' => $u ? array('id' => $u['id'], 'name' => $u['name'], 'email' => $u['email']) : null));
  }
  private static function admin_event($e) {
    $p = TJ_Store::user_by_id($e['organizerId']);
    return array_merge(self::public_event($e, null), array('organizerId' => $e['organizerId'], 'organizerEmail' => $p ? $p['email'] : '', 'stats' => self::event_stats($e), 'createdAt' => self::g($e, 'createdAt')));
  }
  private static function paid_orders() {
    $out = array();
    foreach (TJ_Store::orders() as $o) if ($o['status'] !== 'refunded' && empty($o['test'])) $out[] = $o;
    return $out;
  }
  private static function sort_desc_created(&$list) { usort($list, function ($a, $b) { return strcmp((string) $b['createdAt'], (string) $a['createdAt']); }); }
  private static function sort_starts(&$list, $desc = false) {
    usort($list, function ($a, $b) use ($desc) { $x = TJ_Store::ts_ms($a['startsAt']); $y = TJ_Store::ts_ms($b['startsAt']); $r = $x == $y ? 0 : ($x < $y ? -1 : 1); return $desc ? -$r : $r; });
  }
  private static function kill_sessions($user_id, $keep_token = null) {
    if (!class_exists('WP_Session_Tokens')) return;
    $m = WP_Session_Tokens::get_instance($user_id);
    if ($keep_token) $m->destroy_others($keep_token); else $m->destroy_all();
  }

  private static function send_binary($mime, $buf, $filename = null, $cache = 'no-store') {
    while (ob_get_level() > 0) @ob_end_clean();
    status_header(200);
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . strlen($buf));
    if ($filename) header('Content-Disposition: attachment; filename="' . $filename . '"');
    header('Cache-Control: ' . $cache);
    header('X-Content-Type-Options: nosniff');
    echo $buf; // binary payload
    exit;
  }

  // =====================================================================
  // routes: meta, weather, geocode
  // =====================================================================
  public static function r_meta($c) {
    $s = self::settings();
    $m = $s['maps'];
    return array(
      'categories' => TJ_Store::$CATEGORIES, 'categoryStyles' => TJ_Store::category_styles(), 'categoryDisplay' => self::cat_display(), 'categoryCounts' => (object) self::live_category_counts(), 'feePercent' => $s['feePercent'], 'feeFixed' => $s['feeFixed'],
      'maps' => array('googleMapsKey' => $m['googleMapsKey'], 'center' => array('lat' => $m['weatherLat'], 'lng' => $m['weatherLng']), 'country' => (string) self::g($m, 'country', '')),
      'captcha' => self::captcha_public(),
      'payments' => class_exists('TJ_Woo') ? TJ_Woo::meta() : array('provider' => 'none'),
      'preloader' => $s['preloader'],
      'clock' => $s['clock'],
      'slider' => $s['slider'],
      'sponsors' => self::sponsors_public(),
      'scanner' => $s['scanner'],
      'hero' => $s['hero'],
      'pages' => $s['pages'],
      'forms' => class_exists('TJ_Forms') ? TJ_Forms::all_public() : (object) array(),
      'security' => array('idleMinutes' => (int) $s['security']['idleMinutes'], 'allowReset' => (bool) $s['security']['allowReset'], 'minPassword' => (int) $s['security']['minPassword'], 'landing' => self::landing_view($s['security'])),
      'ppv' => class_exists('TJ_Ppv') ? TJ_Ppv::meta() : array('on' => false),
      'rsvp' => class_exists('TJ_Rsvp') ? TJ_Rsvp::meta() : array('on' => false),
      'weatherPlace' => array('name' => $m['weatherPlace'], 'lat' => $m['weatherLat'], 'lng' => $m['weatherLng']),
    );
  }

  public static function r_weather($c) {
    $lat = self::num(self::q($c, 'lat')); $lng = self::num(self::q($c, 'lng'));
    if (!TJ_Geo::valid_lat_lng($lat, $lng)) self::fail(400, 'Invalid location');
    try { return array('forecast' => TJ_Geo::forecast($lat, $lng)); }
    catch (Exception $e) { self::fail(503, 'Weather is temporarily unavailable'); }
  }

  public static function r_geocode($c) {
    self::require_organizer();
    $s = self::settings();
    $hit = TJ_Geo::geocode_place(array('venue' => (string) self::q($c, 'venue'), 'address' => (string) self::q($c, 'address'), 'city' => (string) self::q($c, 'city'), 'country' => $s['maps']['country']));
    if (!$hit) self::fail(404, "Couldn't find that address — drag the pin to the venue instead");
    return array('result' => $hit);
  }

  // =====================================================================
  // auth
  // =====================================================================
  public static function r_register($c) {
    self::rate_limit('register', 10, HOUR_IN_SECONDS);
    $b = $c['body'];
    self::require_captcha($b, 'register');
    $name = self::str(self::g($b, 'name'), 'Name', 80, true);
    $email = strtolower(self::str(self::g($b, 'email'), 'Email', 160, true));
    if (!self::valid_email($email) || !is_email($email)) self::fail(400, 'Enter a valid email address');
    $password = is_string(self::g($b, 'password')) ? $b['password'] : '';
    self::check_password($password);
    $role = in_array(self::g($b, 'role'), array('organizer', 'promoter'), true) ? 'organizer' : 'user';
    $organization = self::str(self::g($b, 'organization'), 'Organizer name', 100, $role === 'organizer');
    if (TJ_Store::user_by_email($email) || email_exists($email)) self::fail(409, 'An account with this email already exists');
    $phone = TJ_Notify::normalize_phone(self::g($b, 'phone'));
    if ($phone === null) self::fail(400, 'Enter a valid mobile number, e.g. 242-555-1234 or +1 242 555 1234');
    if (!$phone) self::fail(400, 'Mobile number is required');
    $user = self::create_wp_user($name, $email, $password, $role, $organization, $phone);
    if ($role === 'organizer' && class_exists('TJ_Directory')) { TJ_Directory::organizers(); TJ_Directory::for_user($user, true); } // v3.0.5: shows in Admin → Organizers straight away
    // Complimentary tickets sent to this email before the person had an account now appear in their dashboard.
    TJ_Store::link_orders_by_email($email, $user['id']);
    self::capture_cookie();
    wp_set_current_user($user['id']);
    wp_set_auth_cookie($user['id'], true);
    do_action('wp_login', get_userdata($user['id'])->user_login, get_userdata($user['id']));
    TJ_Notify::registered($user);
    return array('user' => self::public_user($user), 'nonce' => self::fresh_nonce());
  }

  public static function r_login($c) {
    self::rate_limit('login', 20, 10 * MINUTE_IN_SECONDS);
    $b = $c['body'];
    $email = strtolower(self::str(self::g($b, 'email'), 'Email or username', 160, true));
    $user = TJ_Store::user_by_email($email);
    // Door Scanner accounts may also log in with their username
    if (!$user && ($byLogin = get_user_by('login', $email)) && in_array('tj_scanner', (array) $byLogin->roles, true)) $user = TJ_Store::user($byLogin);
    $wpu = $user ? get_userdata($user['id']) : null;
    $pw = self::g($b, 'password');
    $pw = is_string($pw) || is_numeric($pw) ? (string) $pw : '';
    $sec = self::settings()['security'];
    $lk = 'tj_lf_' . md5($email);
    $lf = get_transient($lk);
    $lock_msg = function ($until) use ($sec) { return 'Too many wrong tries. Please wait ' . max(1, (int) ceil(($until - time()) / 60)) . ' minute(s) and try again' . (!empty($sec['allowReset']) ? ', or reset your password' : '') . '.'; };
    if (!empty($sec['maxAttempts']) && is_array($lf) && !empty($lf['until']) && $lf['until'] > time()) self::fail(429, $lock_msg($lf['until']));
    if (!$wpu || $pw === '' || !wp_check_password($pw, $wpu->user_pass, $wpu->ID)) {
      $max = (int) $sec['maxAttempts'];
      if ($max > 0) {
        $lf = is_array($lf) && empty($lf['until']) ? $lf : array('count' => 0, 'until' => 0);
        $lf['count']++;
        if ($lf['count'] >= $max) {
          $lf['until'] = time() + (int) $sec['lockMinutes'] * 60;
          set_transient($lk, $lf, (int) $sec['lockMinutes'] * 60);
          self::fail(429, $lock_msg($lf['until']));
        }
        set_transient($lk, $lf, DAY_IN_SECONDS);
        $left = $max - $lf['count'];
        if ($left <= 2) self::fail(401, 'Incorrect email or password (' . $left . ($left === 1 ? ' try' : ' tries') . ' left)');
      }
      self::fail(401, 'Incorrect email, username or password');
    }
    delete_transient($lk);
    if ($user['suspended']) self::fail(403, 'This account has been suspended. Please contact support.');
    if ($user['role'] === 'scanner' && !self::scanner_usable($user)) self::fail(403, 'This door scanner account is turned off. Please contact the event organizer.');
    self::set_login_prefs($wpu->ID, $b);
    self::capture_cookie();
    $signed = wp_signon(array('user_login' => $wpu->user_login, 'user_password' => $pw, 'remember' => !self::login_prefs($wpu->ID)['closeOnExit']), is_ssl());
    if (is_wp_error($signed)) self::fail(401, 'Incorrect email or password');
    wp_set_current_user($signed->ID);
    update_user_meta($wpu->ID, 'tj_last_login', TJ_Store::now_iso());
    TJ_Store::link_orders_by_email($email, $wpu->ID);
    return array('user' => self::public_user(TJ_Store::user_by_id($wpu->ID)), 'nonce' => self::fresh_nonce());
  }

  public static function r_logout($c) {
    $uid = get_current_user_id();
    // Without a valid REST nonce the current user is 0 — still end the session held in the cookie.
    if (!$uid && defined('LOGGED_IN_COOKIE') && !empty($_COOKIE[LOGGED_IN_COOKIE])) {
      $cookie = wp_parse_auth_cookie($_COOKIE[LOGGED_IN_COOKIE], 'logged_in');
      $vid = wp_validate_auth_cookie($_COOKIE[LOGGED_IN_COOKIE], 'logged_in');
      if ($vid && $cookie && !empty($cookie['token'])) WP_Session_Tokens::get_instance($vid)->destroy($cookie['token']);
    }
    if ($uid) wp_logout(); else wp_clear_auth_cookie();
    wp_set_current_user(0);
    if (defined('LOGGED_IN_COOKIE')) unset($_COOKIE[LOGGED_IN_COOKIE]);
    return array('ok' => true, 'nonce' => self::fresh_nonce());
  }

  public static function r_me($c) { return array('user' => self::public_user(self::current_user())); }
  /** v3.0.36: "still here" check-in from an open page while the person is active. Keeps the no-activity timer in step
   *  and hands the page a fresh security code (nonce), so a page left open for a long time doesn't look logged out. */
  public static function r_ping($c) {
    $u = self::current_user();
    return $u ? array('in' => true, 'nonce' => wp_create_nonce('wp_rest')) : array('in' => false);
  }
  /** Only the site's own pages may swap an old security code for a new one (never another website). */
  private static function same_site_request() {
    $sfs = isset($_SERVER['HTTP_SEC_FETCH_SITE']) ? strtolower((string) $_SERVER['HTTP_SEC_FETCH_SITE']) : '';
    if ($sfs !== '') return $sfs === 'same-origin';
    $origin = isset($_SERVER['HTTP_ORIGIN']) ? (string) $_SERVER['HTTP_ORIGIN'] : '';
    if ($origin === '') return true;
    $h = wp_parse_url(home_url('/'));
    return strtolower($origin) === strtolower($h['scheme'] . '://' . $h['host'] . (isset($h['port']) ? ':' . $h['port'] : ''));
  }

  // ---------- v3.0.15: each person chooses how long they stay logged in ----------
  const KEEP_HOURS = array(0, 1, 8, 24, 168, 720);
  public static function login_prefs($uid) {
    $k = (int) get_user_meta($uid, 'tj_login_keep', true);
    return array('keepHours' => in_array($k, self::KEEP_HOURS, true) ? $k : 0, 'closeOnExit' => (bool) get_user_meta($uid, 'tj_login_close', true));
  }
  private static function set_login_prefs($uid, $b) {
    if (!is_array($b)) return;
    if (array_key_exists('keepHours', $b) && $b['keepHours'] !== '' && $b['keepHours'] !== null) {
      $k = is_numeric($b['keepHours']) ? (int) $b['keepHours'] : -1;
      if (!in_array($k, self::KEEP_HOURS, true)) self::fail(400, 'Choose how long to stay logged in');
      update_user_meta($uid, 'tj_login_keep', $k);
    }
    if (array_key_exists('closeOnExit', $b)) { $v = $b['closeOnExit']; update_user_meta($uid, 'tj_login_close', ($v === true || $v === 1 || $v === '1' || $v === 'true' || $v === 'on') ? 1 : 0); }
  }
  /** Site limit (Admin → Settings → Log in & security) in hours for this account. */
  private static function site_session_hours($u) {
    $s = TJ_Store::settings()['security'];
    return max(1, (int) (($u && $u['role'] === 'admin') ? $s['adminSessionHours'] : $s['sessionHours']));
  }
  private static function login_prefs_view($u) {
    $ends = null;
    $tok = wp_get_session_token(); $others = 0;
    if (class_exists('WP_Session_Tokens')) {
      $m = WP_Session_Tokens::get_instance($u['id']);
      foreach ($m->get_all() as $x) $others++;
      if ($tok) { $sess = $m->get($tok); if ($sess && !empty($sess['expiration'])) $ends = gmdate('Y-m-d\TH:i:s\Z', (int) $sess['expiration']); $others = max(0, $others - 1); }
    }
    $p = self::login_prefs($u['id']);
    $close = $p['closeOnExit'];
    return array_merge($p, array('siteMaxHours' => self::site_session_hours($u), 'idleMinutes' => (int) TJ_Store::settings()['security']['idleMinutes'],
      'session' => $ends ? array('endsAt' => $ends, 'closeOnExit' => $close) : null, 'otherSessions' => $others));
  }
  public static function r_login_prefs($c) { $u = self::require_user(); return array('prefs' => self::login_prefs_view($u)); }
  public static function r_login_prefs_save($c) {
    $u = self::require_user();
    self::set_login_prefs($u['id'], $c['body']);
    // the new choice also applies to this log-in straight away: a fresh login cookie replaces the old one
    $old = wp_get_session_token();
    self::capture_cookie();
    wp_set_auth_cookie($u['id'], !self::login_prefs($u['id'])['closeOnExit'], is_ssl());
    if ($old && class_exists('WP_Session_Tokens')) WP_Session_Tokens::get_instance($u['id'])->destroy($old);
    if (defined('LOGGED_IN_COOKIE') && !empty($_COOKIE[LOGGED_IN_COOKIE])) { $ck = wp_parse_auth_cookie($_COOKIE[LOGGED_IN_COOKIE], 'logged_in'); if ($ck && !empty($ck['token'])) self::$fresh_token = $ck['token']; }
    wp_set_current_user($u['id']);
    $view = self::login_prefs_view($u);
    if (self::$fresh_token && class_exists('WP_Session_Tokens')) { $sess = WP_Session_Tokens::get_instance($u['id'])->get(self::$fresh_token); if ($sess) $view['session'] = array('endsAt' => gmdate('Y-m-d\TH:i:s\Z', (int) $sess['expiration']), 'closeOnExit' => $view['closeOnExit']); $view['otherSessions'] = max(0, count(WP_Session_Tokens::get_instance($u['id'])->get_all()) - 1); }
    return array('prefs' => $view, 'nonce' => self::fresh_nonce());
  }
  private static $fresh_token = null;
  public static function r_logout_others($c) {
    $u = self::require_user();
    $tok = wp_get_session_token(); $n = 0;
    if (class_exists('WP_Session_Tokens')) { $m = WP_Session_Tokens::get_instance($u['id']); $n = max(0, count($m->get_all()) - ($tok ? 1 : 0)); if ($tok) $m->destroy_others($tok); else $m->destroy_all(); }
    return array('ok' => true, 'loggedOut' => $n);
  }
  /** v3.0.12: each organizer / admin picks the layout style of their dashboard (user meta tj_dash_layout / tj_admin_layout). */
  public static function r_layout($c) {
    $u = self::require_user(); $b = $c['body'];
    $which = (isset($b['which']) && $b['which'] === 'admin') ? 'admin' : 'dash'; $v = isset($b['layout']) ? (string) $b['layout'] : '';
    if ($which === 'admin' ? $u['role'] !== 'admin' : ($u['role'] !== 'organizer' && $u['role'] !== 'admin')) self::fail(403, 'Not allowed');
    if (!in_array($v, $which === 'admin' ? array('cards', 'tiles', 'compact', 'side') : array('big', 'tiles', 'compact', 'side'), true)) self::fail(400, 'Unknown layout');
    update_user_meta($u['id'], $which === 'admin' ? 'tj_admin_layout' : 'tj_dash_layout', $v);
    return array('user' => self::public_user(self::current_user()));
  }

  // =====================================================================
  // events
  // =====================================================================
  /** Expired events (already ended), most recent first, for the home page section. No ticket info. */
  public static function r_past_events($c) {
    $now = self::now_ms();
    $list = array();
    foreach (TJ_Store::events() as $e) if ($e['status'] === 'published' && TJ_Store::ts_ms($e['endsAt']) <= $now) $list[] = $e;
    usort($list, function ($a, $b) { return TJ_Store::ts_ms($b['startsAt']) <=> TJ_Store::ts_ms($a['startsAt']); });
    $out = array();
    foreach (array_slice($list, 0, 200) as $e) {
      $org = TJ_Directory::event_organizers($e);
      if (!$org) { $u = TJ_Store::user_by_id($e['organizerId']); if ($u) $org = array(!empty($u['organization']) ? $u['organization'] : $u['name']); }
      $out[] = array('id' => $e['id'], 'url' => class_exists('TJ_Permalinks') ? TJ_Permalinks::url($e) : '', 'title' => $e['title'], 'category' => $e['category'], 'description' => $e['description'],
        'startsAt' => $e['startsAt'], 'endsAt' => $e['endsAt'], 'venue' => $e['venue'], 'city' => $e['city'], 'imageUrl' => (string) self::g($e, 'imageUrl', ''),
        'sessionLabel' => (string) self::g($e, 'sessionLabel', ''), 'organizers' => array_values(array_filter($org)));
    }
    return array('events' => $out);
  }
  public static function r_events($c) {
    $viewer = self::current_user();
    $q = strtolower(trim((string) self::q($c, 'q')));
    $category = (string) self::q($c, 'category');
    $city = strtolower(trim((string) self::q($c, 'city')));
    $filters = self::search_filters($c);
    $now = self::now_ms();
    $list = array();
    foreach (TJ_Store::events() as $e) {
      if ($e['status'] !== 'published' || !(TJ_Store::ts_ms($e['endsAt']) > $now)) continue;
      if ($category !== '' && $e['category'] !== $category) continue;
      if (!self::matches_filters($e, $filters)) continue;
      if ($city !== '' && strpos(strtolower($e['city']), $city) === false) continue;
      if ($q !== '') {
        $p = TJ_Store::user_by_id($e['organizerId']);
        $hay = strtolower(implode(' ', array($e['title'], $e['description'], implode(' ', TJ_Directory::event_venue_names($e)), $e['city'], $e['category'], implode(' ', array_filter((array) self::g($e, 'tags', array()), 'is_string')), isset($e['organizerName']) ? $e['organizerName'] : '', $p ? $p['organization'] : '', $p ? $p['name'] : '')));
        if (strpos($hay, $q) === false) continue;
      }
      $list[] = $e;
    }
    self::sort_starts($list);
    $out = array(); $pos = array();
    foreach ($list as $e) {
      $sid = self::g($e, 'seriesId');
      if ($sid) {
        if (isset($pos[$sid])) { $out[$pos[$sid]]['moreDates']++; continue; }
        $pe = self::public_event($e, $viewer); $pe['moreDates'] = 0;
        $pos[$sid] = count($out); $out[] = $pe;
      } else $out[] = self::public_event($e, $viewer);
    }
    return array('events' => $out);
  }

  // ---------- homepage search filters (organizer, venue, date, year, time of day) ----------
  private static function site_parts($iso_or_ms) {
    $ms = is_numeric($iso_or_ms) ? (float) $iso_or_ms : TJ_Store::ts_ms($iso_or_ms);
    $d = new DateTime('@' . (int) floor($ms / 1000));
    $d->setTimezone(wp_timezone());
    return array('date' => $d->format('Y-m-d'), 'year' => $d->format('Y'), 'hour' => (int) $d->format('G'));
  }
  private static function time_slot_ok($slot, $h) {
    if ($slot === 'morning') return $h >= 5 && $h < 12;
    if ($slot === 'afternoon') return $h >= 12 && $h < 17;
    if ($slot === 'evening') return $h >= 17 && $h < 21;
    if ($slot === 'night') return $h >= 21 || $h < 5;
    return true;
  }
  private static function search_filters($c) {
    $date = (string) self::q($c, 'date'); $year = (string) self::q($c, 'year'); $time = (string) self::q($c, 'time');
    return array(
      'ev' => TJ_Directory::norm(self::q($c, 'ev')), // v3.0.17: event name
      'organizer' => TJ_Directory::norm(self::q($c, 'organizer')), 'venue' => TJ_Directory::norm(self::q($c, 'venue')),
      'date' => preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) ? $date : '',
      'year' => preg_match('/^\d{4}$/', $year) ? $year : '',
      'time' => in_array($time, array('morning', 'afternoon', 'evening', 'night'), true) ? $time : '',
      'price' => self::price_range((string) self::q($c, 'price')), // v3.0.16
    );
  }
  private static function price_range($v) {
    if ($v === 'free') return array(0.0, 0.0);
    if (!preg_match('/^(\d+(?:\.\d+)?)?-(\d+(?:\.\d+)?)?$/', $v, $m) || (empty($m[1]) && empty($m[2]) && ($m[1] ?? '') === '' && ($m[2] ?? '') === '')) return null;
    return array(($m[1] ?? '') !== '' ? (float) $m[1] : 0.0, ($m[2] ?? '') !== '' ? (float) $m[2] : INF);
  }
  private static function matches_filters($e, $f) {
    if (!empty($f['ev']) && TJ_Directory::norm($e['title']) !== $f['ev']) return false;
    if ($f['organizer'] !== '') { $ok = false; foreach (TJ_Directory::event_organizers($e) as $n) if (TJ_Directory::norm($n) === $f['organizer']) $ok = true; if (!$ok) return false; }
    if ($f['venue'] !== '') { $ok = false; foreach (TJ_Directory::event_venue_names($e) as $n) if (TJ_Directory::norm($n) === $f['venue']) $ok = true; if (!$ok) return false; }
    if (!empty($f['price'])) {
      $ps = array();
      foreach ((array) $e['tiers'] as $t) if ((isset($t['visibility']) ? $t['visibility'] : '') !== 'private' && empty($t['cancelled']) && empty($t['deleted'])) $ps[] = (float) $t['price'];
      if (!$ps) $ps = array(0.0);
      $ok = false; foreach ($ps as $p) if ($p >= $f['price'][0] && $p <= $f['price'][1]) $ok = true;
      if (!$ok) return false;
    }
    if ($f['date'] !== '' || $f['year'] !== '' || $f['time'] !== '') {
      $s = self::site_parts($e['startsAt']);
      if ($f['year'] !== '' && $s['year'] !== $f['year']) return false;
      if ($f['time'] !== '' && !self::time_slot_ok($f['time'], $s['hour'])) return false;
      if ($f['date'] !== '') { $end = self::site_parts(TJ_Store::ts_ms($e['endsAt']) - 1000); if ($f['date'] < $s['date'] || $f['date'] > $end['date']) return false; }
    }
    return true;
  }
  /** Calendar of events: published events on the days they take place (site time zone).
   *  An overnight party that ends before 6 AM only counts on the day it starts. */
  private static function short_text($s, $n = 170) {
    $t = trim(preg_replace('/\s+/u', ' ', (string) $s));
    if (function_exists('mb_strlen') ? mb_strlen($t) <= $n : strlen($t) <= $n) return $t;
    $cut = function_exists('mb_substr') ? mb_substr($t, 0, $n) : substr($t, 0, $n);
    return preg_replace('/\s+\S*$/u', '', $cut) . '…';
  }
  public static function r_calendar($c) {
    $viewer = self::current_user();
    $today = wp_date('Y-m-d');
    $month = (string) self::q($c, 'month');
    if (!preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month)) $month = substr($today, 0, 7);
    $now = self::now_ms();
    $out = array();
    foreach (TJ_Store::events() as $e) {
      if ($e['status'] !== 'published') continue;
      $start = self::site_parts($e['startsAt']); $start = $start['date'];
      $end = self::site_parts(TJ_Store::ts_ms($e['endsAt']) - 6 * 3600 * 1000); $end = $end['date'];
      if ($end < $start) $end = $start;
      $days = array(); $d = new DateTime($start . ' 00:00:00', new DateTimeZone('UTC'));
      for ($i = 0; $i < 62; $i++) { $k = $d->format('Y-m-d'); if ($k > $end) break; if (substr($k, 0, 7) === $month) $days[] = $k; $d->modify('+1 day'); }
      if (!$days) continue;
      $out[] = array(
        'id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt'], 'endsAt' => $e['endsAt'],
        'venue' => (string) self::g($e, 'venue'), 'category' => (string) self::g($e, 'category'), 'sessionLabel' => (string) self::g($e, 'sessionLabel'),
        'city' => (string) self::g($e, 'city', ''), 'address' => (string) self::g($e, 'address', ''),
        'lat' => is_numeric(self::g($e, 'lat')) ? (float) $e['lat'] : null, 'lng' => is_numeric(self::g($e, 'lng')) ? (float) $e['lng'] : null,
        'time' => wp_date('g:i A', (int) floor(TJ_Store::ts_ms($e['startsAt']) / 1000)), 'endTime' => wp_date('g:i A', (int) floor(TJ_Store::ts_ms($e['endsAt']) / 1000)),
        'startDay' => $start, 'days' => $days, 'ended' => TJ_Store::ts_ms($e['endsAt']) < $now,
      );
      $pe = self::public_event($e, $viewer);
      $lp = self::lowest_price($e['tiers']);
      $i = count($out) - 1;
      $out[$i]['city'] = (string) self::g($e, 'city'); $out[$i]['imageUrl'] = (string) self::g($e, 'imageUrl');
      $out[$i]['summary'] = self::short_text(self::g($e, 'description')); $out[$i]['organizer'] = $pe['organizer'];
      $out[$i]['priceFrom'] = $lp['priceFrom']; $out[$i]['priceKind'] = $lp['priceKind']; $out[$i]['soldOut'] = $lp['soldOut']; $out[$i]['salesStart'] = isset($lp['salesStart']) ? $lp['salesStart'] : null; $out[$i]['salesClosed'] = !empty($lp['salesClosed']);
    }
    usort($out, function ($a, $b) { return TJ_Store::ts_ms($a['startsAt']) <=> TJ_Store::ts_ms($b['startsAt']); });
    $s = self::settings();
    $hol = TJ_Geo::public_holidays(isset($s['maps']['country']) ? $s['maps']['country'] : 'Bahamas', (int) substr($month, 0, 4));
    $hols = array(); foreach ($hol['holidays'] as $h) if (strpos($h['date'], $month) === 0) $hols[] = $h;
    return array('month' => $month, 'today' => $today, 'events' => $out, 'holidayCountry' => $hol['country'], 'holidays' => $hols);
  }

  /** Choices for the search dropdowns, from events people can buy tickets for right now. */
  public static function r_search_options($c) {
    $now = self::now_ms();
    $orgs = array(); $venues = array(); $years = array(wp_date('Y') => true); $evs = array();
    foreach (TJ_Store::events() as $e) {
      if ($e['status'] !== 'published' || !(TJ_Store::ts_ms($e['endsAt']) > $now)) continue;
      $k = TJ_Directory::norm($e['title']); if ($k !== '' && !isset($evs[$k]) && self::g($e, 'visibility', 'public') !== 'private') $evs[$k] = trim($e['title']);
      foreach (TJ_Directory::event_organizers($e) as $n) { $k = TJ_Directory::norm($n); if ($k !== '' && !isset($orgs[$k])) $orgs[$k] = $n; }
      foreach (TJ_Directory::event_venue_names($e) as $n) { $k = TJ_Directory::norm($n); if ($k !== '' && !isset($venues[$k])) $venues[$k] = $n; }
      $p = self::site_parts($e['startsAt']); $years[$p['year']] = true;
    }
    $o = array_values($orgs); natcasesort($o); $v = array_values($venues); natcasesort($v); $y = array_map('strval', array_keys($years)); sort($y);
    $ev = array_values($evs); natcasesort($ev);
    return array('events' => array_values($ev), 'organizers' => array_values($o), 'venues' => array_values($v), 'years' => $y);
  }

  public static function r_event_get($c) {
    $viewer = self::current_user();
    $ev = TJ_Store::get_event($c['params']['id']);
    if (!$ev && class_exists('TJ_Permalinks') && preg_match('~^[a-z0-9][a-z0-9-]*$~', (string) $c['params']['id'])) $ev = TJ_Permalinks::find($c['params']['id']);
    if (!$ev || (in_array($ev['status'], array('draft', 'private'), true) && (!$viewer || ($ev['organizerId'] !== $viewer['id'] && $viewer['role'] !== 'admin')))) self::fail(404, 'Event not found');
    $out = self::public_event($ev, $viewer);
    $out['views'] = self::event_views($ev['id']);
    $out['venueInfo'] = self::event_venue_info($ev);
    return array('event' => $out);
  }
  /** Venue card on the event page (next to the organizer): photo, short description and phone of a saved venue. */
  private static function event_venue_info($ev) {
    $id = self::venue_id_for((string) self::g($ev, 'venue', ''), (string) self::g($ev, 'city', ''));
    if (!$id) return null;
    foreach (TJ_Directory::venues() as $v) {
      if ($v['id'] !== $id) continue;
      $d = (string) self::g($v, 'description', '');
      return array('id' => $v['id'], 'imageUrl' => (string) self::g($v, 'imageUrl', ''), 'description' => function_exists('mb_substr') ? mb_substr($d, 0, 220) : substr($d, 0, 220), 'phone' => (string) self::g($v, 'phone', ''), 'website' => (string) self::g($v, 'website', ''));
    }
    return null;
  }
  // ---------- page views of a single event page ----------
  // Kept in their own row (option tj_views_<id>) and counted with one SQL update, so a visit never re-saves the event.
  public static function event_views($id) {
    global $wpdb;
    return (int) $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", 'tj_views_' . $id));
  }
  public static function r_event_view($c) {
    global $wpdb;
    $ev = TJ_Store::get_event($c['params']['id']);
    if (!$ev && class_exists('TJ_Permalinks')) $ev = TJ_Permalinks::find($c['params']['id']);
    if (!$ev || in_array($ev['status'], array('draft', 'private'), true)) self::fail(404, 'Event not found');
    $viewer = self::current_user();
    $ua = isset($_SERVER['HTTP_USER_AGENT']) ? (string) $_SERVER['HTTP_USER_AGENT'] : '';
    $bot = (bool) preg_match('~bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|lighthouse|curl|wget|python|node-fetch~i', $ua);
    if (!$bot && !($viewer && ((int) $viewer['id'] === (int) $ev['organizerId'] || $viewer['role'] === 'admin'))) {
      self::rate_limit('view', 120, 10 * MINUTE_IN_SECONDS);
      $name = 'tj_views_' . $ev['id'];
      if (!$wpdb->query($wpdb->prepare("UPDATE {$wpdb->options} SET option_value = option_value + 1 WHERE option_name = %s", $name))) add_option($name, 1, '', 'no');
      wp_cache_delete($name, 'options');
    }
    return array('views' => self::event_views($ev['id']));
  }

  public static function r_event_create($c) {
    $user = self::require_organizer();
    $body = is_array($c['body']) ? $c['body'] : array();
    $on = trim((string) self::g($body, 'organizerName', ''));
    $body['organizerName'] = $on !== '' ? $on : ($user['organization'] ? $user['organization'] : $user['name']);
    if (self::g($body, 'schedule') === 'series' && is_array(self::g($body, 'ppv')) && !empty($body['ppv']['on'])) self::fail(400, 'A pay-per-view event has one date and time. Create one pay-per-view for each show.');
    if (self::g($body, 'schedule') === 'series') {
      $sessions = is_array(self::g($body, 'sessions')) ? array_values($body['sessions']) : array();
      if (count($sessions) < 2) self::fail(400, 'Add at least 2 dates/times for a recurring event (or choose One-day event)');
      if (count($sessions) > 60) self::fail(400, 'A recurring event can have at most 60 dates/times');
      $series_id = TJ_Store::new_id('ser'); $now = TJ_Store::now_iso(); $made = array(); $seen = array();
      foreach ($sessions as $i => $sn) {
        $label = 'Date #' . ($i + 1);
        $st = is_array($sn) ? TJ_Store::ts_ms(self::g($sn, 'startsAt')) : NAN;
        $en = is_array($sn) ? TJ_Store::ts_ms(self::g($sn, 'endsAt')) : NAN;
        if (is_nan($st)) self::fail(400, $label . ': start date/time is required');
        if (is_nan($en) || $en <= $st) self::fail(400, $label . ': end time must be after the start time');
        $b2 = $body; $b2['startsAt'] = $sn['startsAt']; $b2['endsAt'] = $sn['endsAt']; $b2['sessionLabel'] = (string) self::g($sn, 'label', '');
        // a date can have its own flyer: it leads that date's slideshow, followed by the shared flyers
        if (self::g($sn, 'imageUrl')) {
          $b2['imageUrl'] = $sn['imageUrl']; $b2['imageShareUrl'] = (string) self::g($sn, 'imageShareUrl', ''); $b2['imageLabel'] = (string) self::g($sn, 'imageLabel', '');
          $b2['flyers'] = array_merge(self::g($body, 'imageUrl') ? array(array('url' => $body['imageUrl'], 'shareUrl' => (string) self::g($body, 'imageShareUrl', ''), 'label' => (string) self::g($body, 'imageLabel', ''))) : array(), is_array(self::g($body, 'flyers')) ? $body['flyers'] : array());
        }
        $data = self::validate_event($b2, null);
        if (isset($seen[$data['startsAt']])) self::fail(400, 'Two dates/times start at exactly the same moment. Change or remove one.');
        $seen[$data['startsAt']] = true;
        $made[] = array_merge(array('id' => TJ_Store::new_id('evt'), 'organizerId' => $user['id']), $data, $user['role'] === 'admin' && self::g($body, 'feeOff') ? array('feeOff' => true) : array(), array('seriesId' => $series_id, 'createdAt' => $now));
      }
      self::sort_starts($made);
      self::follow_lead_organizer($made, $user);
      $first = self::ensure_geo($made[0]);
      foreach ($made as $k => $e) {
        if ($k > 0 && TJ_Geo::valid_lat_lng(self::g($first, 'lat'), self::g($first, 'lng'))) { $e['lat'] = $first['lat']; $e['lng'] = $first['lng']; $e['geoPrecision'] = self::g($first, 'geoPrecision'); }
        TJ_Store::save_event($k === 0 ? $first : $e);
      }
      TJ_Directory::sync_event($first, ($ou = TJ_Store::user_by_id((int) $first['organizerId'])) ? $ou : $user);
      TJ_Notify::event_created($first, $user);
      return array('event' => self::public_event($first, $user), 'created' => count($made));
    }
    if (self::g($body, 'schedule') === 'series') $body['schedule'] = 'single';
    $data = self::validate_event($body, null);
    $ppvNote = class_exists('TJ_Ppv') ? TJ_Ppv::gate($data, $user) : '';
    $ev = array_merge(array('id' => TJ_Store::new_id('evt'), 'organizerId' => $user['id']), $data, $user['role'] === 'admin' && self::g($body, 'feeOff') ? array('feeOff' => true) : array(), array('createdAt' => TJ_Store::now_iso()));
    $one = array($ev); self::follow_lead_organizer($one, $user); $ev = $one[0];
    TJ_Store::save_event($ev);
    $ev = self::ensure_geo($ev);
    TJ_Directory::sync_event($ev, ($ou = TJ_Store::user_by_id((int) $ev['organizerId'])) ? $ou : $user);
    TJ_Notify::event_created($ev, $user);
    if ($ppvNote === 'pending') TJ_Ppv::mail_admin_pending($ev, $user);
    $out = array('event' => self::public_event($ev, $user), 'created' => 1);
    if ($ppvNote) $out['ppvNote'] = $ppvNote;
    return $out;
  }

  /** The organizer account behind an organizer name: the saved organizer's linked account, else an account with its email, else an organizer account with that organization / name. */
  private static function account_for_organizer($name) {
    $ok = function ($u) { return $u && $u['role'] === 'organizer' && empty($u['suspended']); };
    $o = TJ_Directory::find_org(TJ_Directory::organizers(), $name);
    $u = $o && !empty($o['userId']) ? TJ_Store::user_by_id((int) $o['userId']) : null;
    if ($ok($u)) return $u;
    if ($o && !empty($o['email'])) { $u = TJ_Store::user_by_email($o['email']); if ($ok($u)) return $u; }
    foreach (TJ_Store::users() as $u) if ($ok($u) && TJ_Directory::norm($u['organization'] ? $u['organization'] : $u['name']) === TJ_Directory::norm($name)) return $u;
    return null;
  }
  /** When an admin saves an event, it belongs to the account of its main (first) organizer, so it shows on that organizer's My Events. */
  private static function follow_lead_organizer(&$list, $actor) {
    if (!$actor || $actor['role'] !== 'admin' || !$list) return null;
    $names = TJ_Directory::event_organizers($list[0]);
    $to = $names ? self::account_for_organizer($names[0]) : null;
    if (!$to || (int) $to['id'] === (int) $list[0]['organizerId']) return null;
    $from = TJ_Store::user_by_id((int) $list[0]['organizerId']);
    foreach ($list as &$e) $e['organizerId'] = (int) $to['id'];
    unset($e);
    $orgs = TJ_Directory::organizers(); $changed = false;
    foreach ($orgs as &$o) if (TJ_Directory::norm($o['name']) === TJ_Directory::norm($names[0]) && empty($o['userId'])) { $o['userId'] = (int) $to['id']; $changed = true; }
    unset($o);
    if ($changed) TJ_Directory::save_organizers($orgs);
    return array('to' => $to, 'from' => $from);
  }
  private static function assigned_mail($ev, $to, $from, $admin) {
    $msgs = array(
      array($to, 'An event was assigned to you', 'Event assigned to you: ', '"' . $ev['title'] . '" was assigned to your account by a TicketJunkies administrator. You can now edit it, see sales and check guests in.'),
      array($from, 'An event was moved', 'Event moved: ', '"' . $ev['title'] . '" was moved to another organizer by a TicketJunkies administrator.'),
    );
    foreach ($msgs as $m) {
      list($u, $heading, $subj, $msg) = $m;
      if ($u && !empty($u['email']) && (int) $u['id'] !== (int) $admin['id']) TJ_Notify::mail($u['email'], $subj . $ev['title'], array('tag' => 'organizer.eventAssigned', 'heading' => $heading, 'preheader' => $msg, 'body' => '<p>' . TJ_Notify::h($msg) . '</p>', 'cta' => array('label' => 'Open dashboard', 'url' => TJ_Notify::site() . '/#/dashboard')));
    }
  }
  public static function r_event_update($c) {
    $user = self::require_organizer();
    $ev = self::owned_event($user, $c['params']['id']);
    $body = $c['body'];
    $merged = array_merge(self::public_event($ev, $user), array('tiers' => $ev['tiers']), $body);
    if (self::has($body, 'organizerName') && !self::has($body, 'organizers')) $merged['organizers'] = array($body['organizerName']);
    $moved = false;
    foreach (array('venue', 'address', 'city') as $k) {
      if (self::has($body, $k) && trim(is_scalar($body[$k]) || $body[$k] === null ? (string) $body[$k] : '') !== (string) $ev[$k]) $moved = true;
    }
    if ($moved && !self::has($body, 'lat')) { $merged['lat'] = null; $merged['lng'] = null; }
    $before = array('status' => $ev['status']);
    $was = array('startsAt' => $ev['startsAt'], 'endsAt' => $ev['endsAt'], 'venue' => (string) $ev['venue'], 'address' => (string) self::g($ev, 'address', ''), 'city' => (string) self::g($ev, 'city', ''));
    $data = self::validate_event($merged, $ev);
    $ppvNote = class_exists('TJ_Ppv') ? TJ_Ppv::gate($data, $user) : '';
    $ev = array_merge($ev, $data, array('updatedAt' => TJ_Store::now_iso()));
    if ($user['role'] === 'admin' && self::has($body, 'feeOff')) { if (!empty($body['feeOff'])) $ev['feeOff'] = true; else unset($ev['feeOff']); }
    // v3.0.10: tell RSVP guests when the date, time or place changes (the event's RSVP "notifyChanges", on by default)
    $rsvpMoved = class_exists('TJ_Rsvp') ? TJ_Rsvp::what_changed($was, $ev) : array();
    if ($rsvpMoved && is_array(self::g($ev, 'rsvp')) && $was['startsAt'] !== $ev['startsAt']) unset($ev['rsvp']['remindedAt']);
    $one = array($ev); $mv = self::follow_lead_organizer($one, $user); $ev = $one[0];
    TJ_Store::save_event($ev);
    $ev = self::ensure_geo($ev);
    TJ_Directory::sync_event($ev, $mv ? $mv['to'] : $user);
    if ($mv) self::assigned_mail($ev, $mv['to'], $mv['from'], $user);
    TJ_Notify::event_changed($ev, $before, $user);
    $out = array('event' => self::public_event($ev, $user));
    $rsvpNotified = $rsvpMoved && is_array(self::g($ev, 'rsvp')) && self::g($ev['rsvp'], 'notifyChanges') !== false && !in_array($ev['status'], array('cancelled', 'draft'), true) ? TJ_Rsvp::changed_mail($ev, $was, $rsvpMoved) : 0;
    if ($rsvpNotified) $out['rsvpNotified'] = $rsvpNotified;
    if ($ppvNote) $out['ppvNote'] = $ppvNote;
    if ($mv) $out['assignedTo'] = array('id' => (int) $mv['to']['id'], 'name' => $mv['to']['organization'] ? $mv['to']['organization'] : $mv['to']['name']);
    return $out;
  }

  /** v3.0.8: postpone (new date or "to be announced") for every kind of event. */
  public static function r_event_postpone($c) {
    $user = self::require_organizer();
    $ev = self::owned_event($user, $c['params']['id']);
    $b = $c['body'];
    if (!empty($b['clear'])) { unset($ev['postponed']); $ev['updatedAt'] = TJ_Store::now_iso(); TJ_Store::save_event($ev); return array('event' => self::public_event($ev, $user)); }
    if ($ev['status'] === 'cancelled') self::fail(400, 'This event is cancelled. Publish it again before giving it a new date.');
    $tba = !empty($b['tba']);
    $note = self::str(self::g($b, 'note', ''), 'Message', 500);
    $from = $ev['startsAt'];
    if (!$tba) {
      $s = TJ_Store::ts_ms(self::g($b, 'startsAt'));
      if (is_nan($s)) self::fail(400, 'Choose the new date and start time');
      if ($s < (time() - 60) * 1000) self::fail(400, 'The new date must be in the future');
      $dur = max(0, TJ_Store::ts_ms($ev['endsAt']) - TJ_Store::ts_ms($ev['startsAt']));
      if (!$dur || is_nan($dur)) $dur = 3 * 3600000;
      $e = self::g($b, 'endsAt') ? TJ_Store::ts_ms($b['endsAt']) : $s + $dur;
      if (is_nan($e)) $e = $s + $dur;
      if ($e <= $s) self::fail(400, 'The end time must be after the start time');
      $ev['startsAt'] = self::iso_ms($s); $ev['endsAt'] = self::iso_ms($e);
    }
    $ev['postponed'] = array('at' => TJ_Store::now_iso(), 'from' => !empty($ev['postponed']['from']) ? $ev['postponed']['from'] : $from, 'tba' => $tba, 'note' => $note);
    $ev['updatedAt'] = TJ_Store::now_iso();
    TJ_Store::save_event($ev);
    TJ_Notify::event_postponed($ev, $from, $user);
    return array('event' => self::public_event($ev, $user));
  }
  public static function r_event_delete($c) {
    $user = self::require_organizer();
    $ev = self::owned_event($user, $c['params']['id']);
    $has = false;
    foreach (TJ_Store::orders() as $o) if ($o['eventId'] === $ev['id'] && empty($o['test'])) { $has = true; break; }
    // v3.0.8: admins can delete an event that has sales. It is cancelled first (ticket holders told); orders stay on file.
    if ($has && $user['role'] === 'admin' && self::q($c, 'force') === '1') {
      if ($ev['status'] !== 'cancelled') { $ev['status'] = 'cancelled'; TJ_Notify::event_cancelled_buyers($ev); }
      TJ_Store::delete_event($ev['id']);
      delete_option('tj_guests_' . $ev['id']);
      if (class_exists('TJ_Rsvp')) TJ_Rsvp::delete_event($ev['id']);
      TJ_Notify::event_deleted($ev, array_merge($user, array('forced' => true)));
      return array('ok' => true, 'deleted' => true);
    }
    if ($has) {
      $before = array('status' => $ev['status']);
      $ev['status'] = 'cancelled';
      TJ_Store::save_event($ev);
      if ($before['status'] !== 'cancelled') TJ_Notify::event_changed($ev, $before, $user);
      return array('ok' => true, 'cancelled' => true, 'message' => 'Event has ticket sales, so it was cancelled instead of deleted.');
    }
    TJ_Store::delete_event($ev['id']);
    delete_option('tj_guests_' . $ev['id']);
    if (class_exists('TJ_Rsvp')) TJ_Rsvp::delete_event($ev['id']);
    TJ_Notify::event_deleted($ev, $user);
    return array('ok' => true, 'deleted' => true);
  }

  /** Optional name + email for each ticket ("Who's coming?"). Each person with an email gets their own ticket email + PDF. */
  /**
   * Attendee details for every ticket: first name, last name, email and mobile number are all required.
   * $lenient (payment already taken by WooCommerce): keep whatever was given instead of refusing.
   */
  private static function ticket_holders($list, $count, $lenient = false) {
    $att = is_array($list) ? array_values($list) : array();
    $out = array();
    for ($i = 0; $i < $count; $i++) {
      $a = isset($att[$i]) && is_array($att[$i]) ? $att[$i] : array();
      $T = 'Ticket ' . ($i + 1);
      $first = self::str(self::g($a, 'firstName'), $T . ' first name', 40);
      $last = self::str(self::g($a, 'lastName'), $T . ' last name', 40);
      if ($first === '' && $last === '' && self::g($a, 'name')) {
        $p = preg_split('/\s+/', self::str(self::g($a, 'name'), $T . ' name', 80));
        $first = count($p) > 1 ? implode(' ', array_slice($p, 0, -1)) : $p[0];
        $last = count($p) > 1 ? $p[count($p) - 1] : '';
      }
      $email = strtolower(self::str(self::g($a, 'email'), $T . ' email', 160));
      $phone = TJ_Notify::normalize_phone(self::g($a, 'phone'));
      if (!$lenient) {
        if ($first === '') self::fail(400, $T . ': enter the attendee\'s first name');
        if ($last === '') self::fail(400, $T . ': enter the attendee\'s last name');
        if ($email === '') self::fail(400, $T . ': enter the attendee\'s email');
        if (!self::valid_email($email) || !is_email($email)) self::fail(400, $T . ': enter a valid email address');
        if (!$phone) self::fail(400, $T . ': enter a valid mobile number');
      }
      $h = array();
      if ($first !== '' || $last !== '') { $h['holderName'] = trim($first . ' ' . $last); $h['holderFirstName'] = $first; $h['holderLastName'] = $last; }
      if ($email !== '' && self::valid_email($email)) $h['holderEmail'] = $email;
      if ($phone) $h['holderPhone'] = $phone;
      $out[] = $h;
    }
    return $out;
  }

  public static function r_checkout($c) {
    $user = self::require_user();
    self::rate_limit('checkout', 20, 10 * MINUTE_IN_SECONDS);
    $body = $c['body'];
    // Verified first; the stock check + order creation below then run under a lock, so ticket counts can't be oversold.
    self::require_captcha($body, 'checkout');
    $lock = TJ_Store::lock('event_' . $c['params']['id']);
    try {
      TJ_Store::flush_cache();
      return self::checkout_locked($user, $c['params']['id'], $body);
    } finally {
      TJ_Store::unlock($lock);
    }
  }
  /** Shopping cart: tickets for several events paid in one go. Every event is checked first (all locked), so either the whole cart is bought or nothing is. */
  public static function r_cart_checkout($c) {
    $user = self::require_user();
    self::rate_limit('checkout', 20, 10 * MINUTE_IN_SECONDS);
    $b = $c['body'];
    $carts = array();
    $list = is_array(self::g($b, 'carts')) && wp_is_numeric_array($b['carts']) ? $b['carts'] : array();
    foreach ($list as $x) if (is_array($x)) $carts[] = $x;
    if (!$carts) self::fail(400, 'Your cart is empty');
    if (count($carts) > 20) self::fail(400, 'Your cart can hold tickets for up to 20 events at a time');
    $ids = array();
    foreach ($carts as $x) $ids[] = is_scalar(self::g($x, 'eventId')) ? (string) $x['eventId'] : '';
    if (count(array_unique($ids)) !== count($ids)) self::fail(400, 'Each event can only be in your cart once');
    self::require_captcha($b, 'checkout');
    $shared = array();
    foreach (array('buyerFirstName', 'buyerLastName', 'buyerName', 'buyerEmail', 'buyerPhone', 'payment') as $k) if (array_key_exists($k, $b)) $shared[$k] = $b[$k];
    $sorted = $ids; sort($sorted);
    $locks = array(); $done = array(); $cartId = '';
    try {
      foreach ($sorted as $id) $locks[] = TJ_Store::lock('event_' . $id);
      TJ_Store::flush_cache();
      $bodies = array();
      foreach ($carts as $i => $x) {
        $ev = TJ_Store::get_event($ids[$i]);
        if (!$ev) self::fail(404, 'One of the events in your cart is no longer available. Please remove it and try again.');
        $bodies[$i] = array_merge($shared, array('items' => self::g($x, 'items'), 'attendees' => self::g($x, 'attendees'), 'extras' => self::g($x, 'extras')));
        try { self::checkout_locked($user, $ids[$i], $bodies[$i], true); }
        catch (TJ_Fail $e) { if (count($carts) > 1) throw new TJ_Fail($e->status, $ev['title'] . ': ' . $e->getMessage()); throw $e; }
      }
      $cartId = TJ_Store::new_id('cart');
      foreach ($carts as $i => $x) $done[] = self::checkout_locked($user, $ids[$i], $bodies[$i], false, $cartId);
    } finally {
      foreach ($locks as $l) TJ_Store::unlock($l);
    }
    foreach ($done as $d) TJ_Notify::order_placed($d['order'], $d['ev']);
    $views = array();
    foreach ($done as $d) $views[] = self::order_view($d['order']);
    return array('cartId' => $cartId, 'orders' => $views);
  }
  /**
   * $opts['woo']   = true: paid through WooCommerce, so no card fields here ($opts['pay'] holds the payment details).
   * $opts['force'] = true: WooCommerce already took the payment, so tickets are issued even if a limit changed since the cart was checked.
   */
  private static function checkout_locked($user, $id, $body, $dry = false, $cartId = '', $opts = array()) {
    $force = !empty($opts['force']);
    $ev = TJ_Store::get_event($id);
    if (!$ev || (!$force && $ev['status'] !== 'published')) self::fail(404, 'This event is not available for purchase');
    if (!$force && TJ_Store::ts_ms($ev['endsAt']) < self::now_ms()) self::fail(400, 'This event has already ended');
    $items = is_array(self::g($body, 'items')) && wp_is_numeric_array($body['items']) ? $body['items'] : array();
    $lines = array();
    foreach ($items as $it) {
      if (!is_array($it)) $it = array();
      $qty = self::numk($it, 'qty');
      if (is_nan($qty) || !$qty) continue;
      if (!self::is_integer_num($qty) || $qty < 0 || $qty > 100) self::fail(400, 'You can buy up to 100 of each ticket type');
      $ti = null;
      foreach ($ev['tiers'] as $k => $t) if ($t['id'] === self::g($it, 'tierId') && ($force || self::is_public_tier($t))) { $ti = $k; break; }
      if ($ti === null) { $gone = false; foreach ($ev['tiers'] as $t) if ($t['id'] === self::g($it, 'tierId') && (!empty($t['cancelled']) || !empty($t['deleted']))) $gone = true; self::fail(400, $gone ? 'This ticket type is no longer on sale' : 'Unknown ticket type'); }
      $tier = $ev['tiers'][$ti];
      if (!$force) {
      if ($tier['quantity'] - $tier['sold'] < $qty) self::fail(409, 'Only ' . ($tier['quantity'] - $tier['sold']) . ' "' . $tier['name'] . '" tickets left');
      $mpp = (int) self::g($tier, 'maxPerPerson', 0);
      if ($mpp) {
        $mine = self::bought_by($user, $ev['id']); $have = isset($mine[$tier['id']]) ? $mine[$tier['id']] : 0;
        if ($have + $qty > $mpp) self::fail(400, '"' . $tier['name'] . '" is limited to ' . $mpp . ' per person' . ($have ? ' and you already have ' . $have : ''));
      } elseif ($qty > 10) self::fail(400, 'You can buy up to 10 of each ticket type');
      if (self::tier_sale_state($tier) === 'soon') self::fail(400, '"' . $tier['name'] . '" tickets are not on sale yet');
      if (self::tier_sale_state($tier) === 'closed') self::fail(400, 'Sales for "' . $tier['name'] . '" have ended');
      }
      // donation tickets: the buyer picks the amount per ticket, at least the organizer's minimum
      $kind = self::tier_kind($tier);
      $unit = $kind === 'free' ? 0 : (float) $tier['price'];
      if ($kind === 'donation') {
        $unit = self::round2(self::numk($it, 'amount'));
        if (!$force && (!self::finite($unit) || $unit < (float) $tier['price'])) self::fail(400, 'Enter a donation of at least ' . TJ_Notify::money($tier['price']) . ' for "' . $tier['name'] . '"');
        if ($unit > 10000) self::fail(400, 'Donations are limited to $10000.00 per ticket');
      }
      $lines[] = array('ti' => $ti, 'qty' => (int) $qty, 'unit' => $unit, 'donation' => $kind === 'donation');
    }
    if (!$lines) self::fail(400, 'Select at least one ticket');
    // products added to the tickets (no service fee on products)
    $extras = self::order_extras($ev, $body, $lines, $force);

    // Attendee first + last name are both required (older clients that only send buyerName are split on the last space)
    $legacy = preg_split('/\s+/', trim(is_scalar(self::g($body, 'buyerName')) ? (string) $body['buyerName'] : ''));
    $ln = count($legacy);
    $fn_in = self::g($body, 'buyerFirstName') !== null ? $body['buyerFirstName'] : ($ln > 1 ? implode(' ', array_slice($legacy, 0, -1)) : $legacy[0]);
    $ln_in = self::g($body, 'buyerLastName') !== null ? $body['buyerLastName'] : ($ln > 1 ? $legacy[$ln - 1] : '');
    $buyerFirstName = self::str($fn_in, 'Attendee first name', 40, true);
    $buyerLastName = self::str($ln_in, 'Attendee last name', 40, true);
    $buyerName = $buyerFirstName . ' ' . $buyerLastName;
    $buyerEmail = self::str(self::g($body, 'buyerEmail'), 'Email', 160, true);
    if (!self::valid_email($buyerEmail)) self::fail(400, 'Enter a valid email address');
    $buyerPhone = TJ_Notify::normalize_phone(self::g($body, 'buyerPhone'));
    if (!$buyerPhone) self::fail(400, 'Enter a valid mobile number so we can text your tickets');
    $tcount = 0; foreach ($lines as $l) $tcount += $l['qty'];
    $holders = self::ticket_holders(self::g($body, 'attendees'), $tcount, $force);
    $tierOfTicket = array(); foreach ($lines as $l) for ($i = 0; $i < $l['qty']; $i++) $tierOfTicket[] = $ev['tiers'][$l['ti']]['id'];
    $wantSeat = array();
    foreach ((is_array(self::g($body, 'attendees')) ? array_values($body['attendees']) : array()) as $a) $wantSeat[] = is_array($a) && is_scalar(self::g($a, 'seatId')) ? (string) $a['seatId'] : '';
    $seats = class_exists('TJ_Seating') ? TJ_Seating::assign($ev, $tierOfTicket, $wantSeat, !$force) : array();

    $subtotal = 0; $fees = 0; $orgFees = 0;
    foreach ($lines as $l) { $subtotal += $l['unit'] * $l['qty']; $fees += self::buyer_fee($ev, $l['unit']) * $l['qty']; $orgFees += self::org_fee($ev, $l['unit']) * $l['qty']; }
    $subtotal = self::round2($subtotal); $fees = self::round2($fees); $orgFees = self::round2($orgFees);
    foreach ($extras as $x) $subtotal += $x['price'] * $x['qty'];
    $subtotal = self::round2($subtotal);
    $total = self::round2($subtotal + $fees);

    // REAL PAYMENTS ONLY: paid tickets are charged by the store's WooCommerce payment gateway (TJ_Woo).
    // Tickets are only issued after WooCommerce confirms the payment; a declined card never gets tickets.
    // No card numbers ever pass through TicketJunkies.
    $card = array('cardLast4' => '', 'cardBrand' => '', 'cardHolder' => '', 'cardFingerprint' => '');
    if ($total > 0) {
      if (empty($opts['woo'])) {
        if (class_exists('TJ_Woo') && TJ_Woo::active()) self::fail(400, 'Card payments now go through our secure checkout. Please refresh the page and try again.');
        self::fail(503, 'Online card payments are not set up yet. Please try again later.');
      }
      if (!empty($opts['pay']) && is_array($opts['pay'])) $card = array_merge($card, $opts['pay']);
    }
    // coupon used at the store checkout: comes off the ticket price (subtotal = what the organizer earns); the service fee stays
    $discount = isset($card['discount']) ? min($subtotal, self::round2((float) $card['discount'])) : 0;
    $couponCode = isset($card['coupon']) ? (string) $card['coupon'] : '';
    unset($card['discount'], $card['coupon']);
    if ($discount > 0) { $subtotal = self::round2($subtotal - $discount); $total = self::round2($subtotal + $fees); }

    if ($dry) return null;
    $tickets = array(); $oitems = array();
    foreach ($lines as $l) {
      $ev['tiers'][$l['ti']]['sold'] += $l['qty'];
      $t = $ev['tiers'][$l['ti']];
      for ($i = 0; $i < $l['qty']; $i++) { $n = count($tickets); $tickets[] = array_merge(array('code' => self::ticket_code(), 'tierId' => $t['id'], 'tierName' => $t['name'], 'price' => self::n($l['unit']), 'checkedIn' => false), $holders[$n], !empty($seats[$n]) ? $seats[$n] : array()); }
      $item = array('tierId' => $t['id'], 'tierName' => $t['name'], 'price' => self::n($l['unit']), 'qty' => $l['qty']);
      if ($l['donation']) $item['donation'] = true;
      $oitems[] = $item;
    }
    $order = array_merge(array(
      'id' => TJ_Store::new_id('ord'), 'userId' => $user['id'], 'eventId' => $ev['id'],
      'items' => $oitems, 'tickets' => $tickets, 'buyerName' => $buyerName, 'buyerFirstName' => $buyerFirstName, 'buyerLastName' => $buyerLastName,
      'buyerEmail' => $buyerEmail, 'buyerPhone' => $buyerPhone, 'subtotal' => self::n($subtotal), 'fees' => self::n($fees), 'total' => self::n($total),
    ), $orgFees > 0 ? array('orgFees' => self::n($orgFees)) : array(), $card, $discount > 0 ? array('discount' => self::n($discount), 'coupon' => $couponCode) : array(), array('status' => 'paid', 'key' => self::rand_hex(12), 'createdAt' => TJ_Store::now_iso()));
    if ($cartId !== '') $order['cartId'] = $cartId;
    if ($extras) $order['extras'] = $extras;
    TJ_Store::save_event($ev);
    TJ_Store::save_order($order);
    if (!$user['phone']) update_user_meta($user['id'], 'tj_phone', $buyerPhone);
    if ($cartId !== '') return array('order' => $order, 'ev' => $ev);
    TJ_Notify::order_placed($order, $ev);
    return array('order' => self::order_view($order));
  }

  /** WooCommerce: check a cart line group before payment (throws TJ_Fail with a buyer-friendly message). */
  public static function woo_check($user, $eventId, $body) {
    TJ_Store::flush_cache();
    self::checkout_locked($user, $eventId, $body, true, '', array('woo' => true));
  }
  /** WooCommerce: payment confirmed — issue the tickets. Returns array('order' => ..., 'ev' => ...). */
  public static function woo_issue($user, $eventId, $body, $pay, $groupId) {
    $lock = TJ_Store::lock('event_' . $eventId);
    try {
      TJ_Store::flush_cache();
      return self::checkout_locked($user, $eventId, $body, false, $groupId, array('woo' => true, 'force' => true, 'pay' => $pay));
    } finally {
      TJ_Store::unlock($lock);
    }
  }
  /** Mark a TicketJunkies order refunded and put its tickets back on sale (no payment refund here). */
  public static function mark_refunded($o, $testerEmail = '') {
    if ($o['status'] === 'refunded') return $o;
    $ev = TJ_Store::get_event($o['eventId']);
    if ($ev && empty($o['test'])) {
      foreach ($o['items'] as $it) {
        foreach ($ev['tiers'] as $k => $t) {
          if ($t['id'] !== $it['tierId']) continue;
          $ev['tiers'][$k]['sold'] = max(0, $t['sold'] - $it['qty']);
          if (!empty($o['comp'])) $ev['tiers'][$k]['comped'] = max(0, (int) self::g($t, 'comped', 0) - $it['qty']);
        }
      }
      TJ_Store::save_event($ev);
    }
    $o['status'] = 'refunded';
    $o['refundedAt'] = TJ_Store::now_iso();
    TJ_Store::save_order($o);
    TJ_Notify::order_refunded($o);
    return $o;
  }

  /** Paid tickets: validate everything, put the tickets in the WooCommerce cart and send the buyer to the store's checkout. */
  public static function r_woo_cart($c) {
    $user = self::require_user();
    self::rate_limit('checkout', 20, 10 * MINUTE_IN_SECONDS);
    if (!class_exists('TJ_Woo') || !TJ_Woo::active()) self::fail(503, 'Online card payments are not set up yet. Please try again later.');
    $b = $c['body'];
    $carts = array();
    $list = is_array(self::g($b, 'carts')) && wp_is_numeric_array($b['carts']) ? $b['carts'] : array();
    foreach ($list as $x) if (is_array($x)) $carts[] = $x;
    if (!$carts) self::fail(400, 'Your cart is empty');
    if (count($carts) > 20) self::fail(400, 'Your cart can hold tickets for up to 20 events at a time');
    $ids = array();
    foreach ($carts as $x) $ids[] = is_scalar(self::g($x, 'eventId')) ? (string) $x['eventId'] : '';
    if (count(array_unique($ids)) !== count($ids)) self::fail(400, 'Each event can only be in your cart once');
    // the robot check is on the WooCommerce secure checkout page itself (TJ_Checkout_Captcha), not here
    $shared = array();
    foreach (array('buyerFirstName', 'buyerLastName', 'buyerName', 'buyerEmail', 'buyerPhone') as $k) if (array_key_exists($k, $b)) $shared[$k] = $b[$k];
    $groups = array();
    foreach ($carts as $i => $x) {
      $ev = TJ_Store::get_event($ids[$i]);
      if (!$ev) self::fail(404, 'One of the events in your cart is no longer available. Please remove it and try again.');
      $body = array_merge($shared, array('items' => self::g($x, 'items'), 'attendees' => self::g($x, 'attendees'), 'extras' => self::g($x, 'extras')));
      try { self::woo_check($user, $ids[$i], $body); }
      catch (TJ_Fail $e) { if (count($carts) > 1) throw new TJ_Fail($e->status, $ev['title'] . ': ' . $e->getMessage()); throw $e; }
      $groups[] = array('ev' => $ev, 'body' => $body);
    }
    $hold = is_numeric(self::g($b, 'holdUntil')) ? (float) $b['holdUntil'] : 0;
    if ($hold && $hold / 1000 <= time()) self::fail(410, "Time's up: your tickets were held for 10 minutes and have been removed from your cart. Please pick them again.");
    try { $url = TJ_Woo::fill_cart($user, $groups); }
    catch (Exception $e) { self::fail(500, 'We could not start the secure checkout: ' . $e->getMessage()); }
    if (class_exists('TJ_Cart_Hold')) TJ_Cart_Hold::start($hold);
    return array('redirect' => $url);
  }

  /** Complimentary tickets: organizer (own events) or admin issues free tickets from any ticket type, public or private. */
  public static function r_comp($c) {
    $user = self::require_organizer();
    $body = $c['body'];
    $lock = TJ_Store::lock('event_' . $c['params']['id']);
    try {
      TJ_Store::flush_cache();
      $ev = self::owned_event($user, $c['params']['id']);
      if ($ev['status'] === 'cancelled') self::fail(400, 'This event is cancelled');
      $ti = null;
      foreach ($ev['tiers'] as $k => $t) if ($t['id'] === self::g($body, 'tierId') && empty($t['deleted'])) { $ti = $k; break; }
      if ($ti === null) self::fail(400, 'Choose a ticket type');
      $tier = $ev['tiers'][$ti];
      $qty = self::numk($body, 'qty');
      if (!self::is_integer_num($qty) || $qty < 1 || $qty > 50) self::fail(400, 'Quantity must be 1–50');
      $qty = (int) $qty;
      if ($tier['quantity'] - $tier['sold'] < $qty) self::fail(409, 'Only ' . ($tier['quantity'] - $tier['sold']) . ' "' . $tier['name'] . '" tickets left — raise its quantity first');
      $buyerName = self::str(self::g($body, 'name'), 'Guest name', 80, true);
      $buyerEmail = self::str(self::g($body, 'email'), 'Guest email', 160, true);
      if (!self::valid_email($buyerEmail)) self::fail(400, 'Enter a valid email address');
      $buyerPhone = '';
      if (self::g($body, 'phone')) { $buyerPhone = TJ_Notify::normalize_phone($body['phone']); if (!$buyerPhone) self::fail(400, 'Enter a valid mobile number, or leave it blank'); }
      $compNote = self::str(self::g($body, 'note'), 'Message', 300);
      $guest = TJ_Store::user_by_email($buyerEmail);
      $compSeats = class_exists('TJ_Seating') ? TJ_Seating::assign($ev, array_fill(0, $qty, $tier['id']), array(), false) : array();
      $ev['tiers'][$ti]['sold'] += $qty;
      $ev['tiers'][$ti]['comped'] = (int) self::g($tier, 'comped', 0) + $qty;
      $tickets = array();
      for ($i = 0; $i < $qty; $i++) $tickets[] = array_merge(array('code' => self::ticket_code(), 'tierId' => $tier['id'], 'tierName' => $tier['name'], 'price' => 0, 'checkedIn' => false), !empty($compSeats[$i]) ? $compSeats[$i] : array());
      $order = array(
        'id' => TJ_Store::new_id('ord'), 'userId' => $guest ? $guest['id'] : null, 'eventId' => $ev['id'], 'comp' => true, 'compNote' => $compNote,
        'issuedBy' => $user['organization'] ? $user['organization'] : $user['name'], 'issuedById' => $user['id'],
        'items' => array(array('tierId' => $tier['id'], 'tierName' => $tier['name'], 'price' => 0, 'qty' => $qty)),
        'tickets' => $tickets, 'buyerName' => $buyerName, 'buyerEmail' => $buyerEmail, 'buyerPhone' => $buyerPhone, 'subtotal' => 0, 'fees' => 0, 'total' => 0,
        'cardLast4' => '', 'cardBrand' => '', 'cardHolder' => '', 'cardFingerprint' => '', 'status' => 'paid',
        'key' => self::rand_hex(12), 'createdAt' => TJ_Store::now_iso(),
      );
      TJ_Store::save_event($ev);
      TJ_Store::save_order($order);
    } finally {
      TJ_Store::unlock($lock);
    }
    TJ_Notify::order_placed($order, $ev);
    return array('order' => array_merge(self::order_view($order), array('link' => '/#/t/' . $order['id'] . '/' . $order['key'])), 'stats' => self::event_stats($ev));
  }

  // =====================================================================
  // orders (attendee)
  // =====================================================================
  public static function r_orders($c) {
    $user = self::require_user();
    $list = array();
    foreach (TJ_Store::orders() as $o) if ($o['userId'] === $user['id']) $list[] = $o;
    self::sort_desc_created($list);
    return array('orders' => array_map(array(__CLASS__, 'order_view'), $list));
  }
  public static function r_order($c) {
    $user = self::require_user();
    $o = TJ_Store::get_order($c['params']['id']);
    if (!$o || $o['userId'] !== $user['id']) self::fail(404, 'Order not found');
    return array('order' => self::order_view($o));
  }

  private static function send_ticket_pdf($o, $suffix = '') {
    $ev = TJ_Store::get_event($o['eventId']);
    if (!$ev) $ev = array('title' => 'Event');
    if (!class_exists('TJ_Export')) self::fail(500, 'PDF export is not available');
    $buf = TJ_Export::tickets_pdf($o, $ev, TJ_Notify::site(), TJ_Notify::pdf_opts($ev));
    self::send_binary('application/pdf', $buf, TJ_Notify::ticket_pdf_name($ev, $o, $suffix));
  }
  private static function can_see_order($user, $o) {
    if ($o['userId'] === $user['id'] || $user['role'] === 'admin') return true;
    if ($user['role'] === 'organizer') { $e = TJ_Store::get_event($o['eventId']); return $e && $e['organizerId'] === $user['id']; }
    return false;
  }
  public static function r_order_pdf($c) {
    $user = self::require_user();
    $o = TJ_Store::get_order($c['params']['id']);
    if (!$o || !self::can_see_order($user, $o)) self::fail(404, 'Order not found');
    $code = (string) self::q($c, 'code'); // v3.0.49: one ticket of the order
    if ($code !== '') { foreach ($o['tickets'] as $t) if ($t['code'] === $code) { $o['tickets'] = array($t); self::send_ticket_pdf($o, $code); return; } self::fail(404, 'Ticket not found'); }
    self::send_ticket_pdf($o);
  }
  private static function key_ok($o, $k) { return $o && $k !== '' && strlen($k) === strlen($o['key']) && hash_equals($o['key'], $k); }
  public static function r_ticket_pdf($c) {
    $o = TJ_Store::get_order($c['params']['id']);
    // One person's ticket (link in an attendee's email): only that ticket, never the rest of the order
    $code = (string) self::q($c, 'code');
    if ($code !== '') {
      $tk = (string) self::q($c, 'tk');
      $one = null;
      if ($o) foreach ($o['tickets'] as $t) if ($t['code'] === $code) $one = $t;
      if (!$one || !hash_equals(TJ_Notify::ticket_key($o, $code), $tk)) self::fail(404, 'Ticket not found');
      $o['tickets'] = array($one);
      self::send_ticket_pdf($o, $code);
    }
    if (!self::key_ok($o, (string) self::q($c, 'k'))) self::fail(404, 'Tickets not found');
    self::send_ticket_pdf($o);
  }
  /** Public ticket page (link sent by text/email) — protected by the order's secret key */
  public static function r_ticket_page($c) {
    $o = TJ_Store::get_order($c['params']['id']);
    // v3.0.23: one person's ticket (?code=…&tk=…): only that ticket, never the order key or the buyer's details
    $code = (string) self::q($c, 'code');
    if ($code !== '') {
      $one = null;
      if ($o) foreach ($o['tickets'] as $t) if ($t['code'] === $code) $one = $t;
      if (!$one || !hash_equals(TJ_Notify::ticket_key($o, $code), (string) self::q($c, 'tk'))) self::fail(404, 'Ticket not found');
      $v = self::order_view($o);
      $tk = array('code' => $one['code'], 'tierName' => $one['tierName'], 'holderName' => (string) self::g($one, 'holderName', ''), 'checkedIn' => !empty($one['checkedIn']));
      if (self::g($one, 'seat')) $tk['seat'] = $one['seat'];
      return array('order' => array('id' => $o['id'], 'status' => $o['status'], 'single' => true, 'event' => $v['event'], 'buyerName' => $o['buyerName'], 'tickets' => array($tk)));
    }
    if (!self::key_ok($o, (string) self::q($c, 'k'))) self::fail(404, 'Tickets not found');
    $safe = self::order_view($o);
    unset($safe['userId'], $safe['cardLast4'], $safe['cardBrand'], $safe['cardHolder']);
    return array('order' => $safe);
  }

  /** v3.0.23: send one ticket to the person who will use it (text and/or email). Needs the order's secret key
   *  (My Dashboard and the full-screen tickets page have it). Saves them as the ticket holder. */
  public static function r_ticket_send($c) {
    $b = $c['body'];
    $o = TJ_Store::get_order($c['params']['id']);
    if (!self::key_ok($o, (string) self::g($b, 'k', ''))) self::fail(404, 'Tickets not found');
    if ($o['status'] === 'refunded') self::fail(400, 'This order was refunded, so its tickets are no longer valid');
    $ev = TJ_Store::get_event($o['eventId']);
    if (!$ev) self::fail(404, 'This event no longer exists');
    $idx = -1; foreach ($o['tickets'] as $i => $t) if ($t['code'] === (string) self::g($b, 'code', '')) $idx = $i;
    if ($idx < 0) self::fail(404, 'Ticket not found');
    $name = self::str(self::g($b, 'name', ''), 'Name', 80, false);
    $email = strtolower(self::str(self::g($b, 'email', ''), 'Email', 160, false));
    if ($email !== '' && !self::valid_email($email)) self::fail(400, 'Enter a valid email address');
    $rawPhone = (string) self::g($b, 'phone', '');
    $phone = trim($rawPhone) !== '' ? (string) TJ_Notify::normalize_phone($rawPhone) : '';
    if (trim($rawPhone) !== '' && $phone === '') self::fail(400, 'Enter a valid mobile number, with the country code if it is not a US or Bahamas number');
    if ($email === '' && $phone === '') self::fail(400, 'Enter an email address, a mobile number, or both');
    $key = 'tj_tksend_' . md5($o['id']); $now = time(); $log = get_transient($key); $recent = array();
    foreach (is_array($log) ? $log : array() as $x) if ($now - $x < 3600) $recent[] = $x;
    if (count($recent) >= 20) self::fail(429, 'You can send tickets up to 20 times an hour. Please try again later.');
    $recent[] = $now; set_transient($key, $recent, 3600);
    if ($name !== '') { $parts = preg_split('/\s+/', $name); $o['tickets'][$idx]['holderName'] = $name; $o['tickets'][$idx]['holderFirstName'] = array_shift($parts); $o['tickets'][$idx]['holderLastName'] = implode(' ', $parts); }
    if ($email !== '') $o['tickets'][$idx]['holderEmail'] = $email;
    if ($phone !== '') $o['tickets'][$idx]['holderPhone'] = $phone;
    TJ_Store::save_order($o);
    $t = $o['tickets'][$idx];
    TJ_Notify::ticket_sent($o, $ev, $t, $name !== '' ? $name : (string) self::g($t, 'holderName', ''), $email, $phone);
    return array('ok' => true, 'sentTo' => array('email' => $email !== '' ? $email : null, 'sms' => $phone !== '' ? $phone : null), 'ticket' => array('code' => $t['code'], 'holderName' => (string) self::g($t, 'holderName', '')));
  }
  public static function r_resend($c) {
    $user = self::require_user();
    $body = $c['body'];
    $o = TJ_Store::get_order($c['params']['id']);
    if (!$o || $o['userId'] !== $user['id']) self::fail(404, 'Order not found');
    if ($o['status'] === 'refunded') self::fail(400, 'This order was refunded, so its tickets are no longer valid');
    $ev = TJ_Store::get_event($o['eventId']);
    if (!$ev) self::fail(404, 'This event no longer exists');
    $channel = in_array(self::g($body, 'channel'), array('email', 'sms', 'both'), true) ? $body['channel'] : 'both';
    if ($channel !== 'email' && empty($o['buyerPhone'])) self::fail(400, 'No mobile number is saved on this order');
    $now = microtime(true);
    $key = 'tj_resend_' . md5($o['id']);
    $log = get_transient($key);
    $recent = array();
    foreach (is_array($log) ? $log : array() as $t) if ($now - $t < 15 * 60) $recent[] = $t;
    if (count($recent) >= 3) self::fail(429, 'You can resend tickets up to 3 times every 15 minutes. Please try again shortly, or download the PDF.');
    $recent[] = $now;
    set_transient($key, $recent, 15 * 60);
    $opts = array('buyerOnly' => true, 'email' => $channel !== 'sms', 'sms' => $channel !== 'email');
    $run = function () use ($o, $ev, $opts) { TJ_Notify::order_placed($o, $ev, $opts); };
    $run();
    return array('ok' => true, 'sentTo' => array('email' => $channel !== 'sms' ? $o['buyerEmail'] : null, 'sms' => $channel !== 'email' ? $o['buyerPhone'] : null));
  }

  // =====================================================================
  // organizer
  // =====================================================================
  public static function r_org_events($c) {
    $me = self::require_user();
    if ($me['role'] === 'scanner') {
      // Door scanner: only the events its organizer allowed, without sales figures
      $out = array();
      foreach (self::scanner_events(self::scanner_rec($me)) as $e) {
        if ($e['status'] === 'draft') continue;
        $st = self::event_stats($e);
        $out[] = array_merge(self::public_event($e, $me), array('tiers' => array(), 'stats' => array('sold' => $st['sold'], 'checkedIn' => $st['checkedIn'])));
      }
      return array('events' => $out);
    }
    $user = self::require_organizer();
    $list = array();
    foreach (TJ_Store::events() as $e) if ($e['organizerId'] === $user['id']) $list[] = $e;
    self::sort_starts($list);
    $out = array();
    foreach ($list as $e) $out[] = array_merge(self::public_event($e, $user), array('tiers' => $e['tiers'], 'stats' => self::event_stats($e)));
    return array('events' => $out);
  }
  public static function r_org_event($c) {
    $user = self::require_organizer();
    $ev = self::owned_event($user, $c['params']['id']);
    return array('event' => array_merge(self::public_event($ev, $user), array('tiers' => $ev['tiers'], 'stats' => self::event_stats($ev))));
  }
  public static function r_attendees($c) {
    list($user, $ev, $scanner) = self::scan_event($c['params']['id']);
    $att = array();
    foreach (TJ_Store::orders() as $o) {
      if ($o['eventId'] !== $ev['id'] || $o['status'] === 'refunded') continue;
      foreach ($o['tickets'] as $t) {
        $att[] = array_merge(array('code' => $t['code'], 'tierName' => $t['tierName'], 'price' => $t['price'], 'seat' => !empty($t['seatId']) ? (string) self::g($t, 'seat', '') : '', 'seatId' => (string) self::g($t, 'seatId', ''), 'checkedIn' => !empty($t['checkedIn']), 'checkedInAt' => self::g($t, 'checkedInAt') ? $t['checkedInAt'] : null, 'holderName' => (string) self::g($t, 'holderName', ''), 'holderEmail' => (string) self::g($t, 'holderEmail', ''), 'holderPhone' => (string) self::g($t, 'holderPhone', ''), 'buyerName' => $o['buyerName']),
          self::split_name($o),
          array('buyerEmail' => $o['buyerEmail'], 'buyerPhone' => (string) self::g($o, 'buyerPhone', ''), 'orderId' => $o['id'], 'purchasedAt' => $o['createdAt'], 'test' => !empty($o['test']), 'comp' => !empty($o['comp']), 'compNote' => (string) self::g($o, 'compNote', ''), 'issuedBy' => (string) self::g($o, 'issuedBy', '')),
          self::last_undo($t));
      }
    }
    $extras = array();
    foreach (TJ_Store::orders() as $o) {
      if ($o['eventId'] !== $ev['id'] || $o['status'] === 'refunded' || !self::g($o, 'extras')) continue;
      $extras[] = array('orderId' => $o['id'], 'buyerName' => $o['buyerName'], 'buyerEmail' => $o['buyerEmail'], 'buyerPhone' => (string) self::g($o, 'buyerPhone', ''), 'purchasedAt' => $o['createdAt'], 'test' => !empty($o['test']), 'items' => $o['extras']);
    }
    if ($scanner) {
      // Door scanners see who is expected at the door, not phone numbers, prices or orders
      $slim = array();
      foreach ($att as $a) $slim[] = array('code' => $a['code'], 'tierName' => $a['tierName'], 'checkedIn' => $a['checkedIn'], 'checkedInAt' => $a['checkedInAt'], 'holderName' => self::g($a, 'holderName', ''), 'holderEmail' => self::g($a, 'holderEmail', ''), 'buyerName' => self::g($a, 'buyerName', ''), 'buyerEmail' => self::g($a, 'buyerEmail', ''), 'comp' => !empty($a['comp']), 'test' => !empty($a['test']));
      $st = self::event_stats($ev);
      return array('event' => array_merge(self::public_event($ev, $user), array('stats' => array('sold' => $st['sold'], 'checkedIn' => $st['checkedIn']))), 'attendees' => $slim, 'extras' => array());
    }
    return array('event' => array_merge(self::public_event($ev, $user), array('stats' => self::event_stats($ev))), 'attendees' => $att, 'extras' => $extras);
  }
  public static function r_checkin($c) {
    $b = $c['body'];
    $code = strtoupper(self::str(self::g($b, 'code'), 'Ticket code', 20, true));
    list($user, $ev) = self::scan_event(is_scalar(self::g($b, 'eventId')) ? (string) $b['eventId'] : '');
    // v3.0.13: RSVP QR codes (TJR-…) check that guest in on the door guest list
    if (preg_match('/^TJR-[0-9A-F]{8}$/', $code)) {
      $list = self::guests_load($ev['id']); $gi = -1;
      foreach ($list as $i => $g) if ((string) self::g($g, 'code', '') === $code) { $gi = $i; break; }
      if ($gi < 0) {
        foreach (TJ_Rsvp::load($ev['id']) as $x) if ((string) self::g($x, 'code', '') === $code)
          self::fail(409, trim($x['firstName'] . ' ' . $x['lastName']) . ' replied ' . ($x['response'] === 'yes' ? 'Yes but is on the waitlist' : ($x['response'] === 'maybe' ? 'Maybe' : 'No')) . ', so they are not on the guest list');
        self::fail(404, 'No RSVP ' . $code . ' for this event');
      }
      if (!empty($list[$gi]['checkedIn'])) self::fail(409, $list[$gi]['name'] . ' (RSVP ' . $code . ') was already checked in');
      $list[$gi]['checkedIn'] = true; $list[$gi]['checkedInAt'] = TJ_Store::now_iso();
      if ($user['role'] === 'scanner') $list[$gi]['checkedInBy'] = $user['name'];
      self::guests_save($ev['id'], $list);
      $p = (int) self::g($list[$gi], 'plus', 0);
      return array('ok' => true, 'guestId' => $list[$gi]['id'], 'ticket' => array('code' => $code, 'tierName' => 'RSVP guest' . ($p ? ' · +' . $p . ' guest' . ($p > 1 ? 's' : '') : ''), 'buyerName' => $list[$gi]['name'], 'seat' => ''));
    }
    foreach (TJ_Store::orders() as $o) {
      if ($o['eventId'] !== $ev['id']) continue;
      foreach ($o['tickets'] as $k => $t) {
        if ($t['code'] !== $code) continue;
        if ($o['status'] === 'refunded') self::fail(409, 'Ticket ' . $code . ' was refunded and is no longer valid');
        if (!empty($t['checkedIn'])) self::fail(409, 'Ticket ' . $code . ' was already checked in');
        $o['tickets'][$k]['checkedIn'] = true;
        $o['tickets'][$k]['checkedInAt'] = TJ_Store::now_iso();
        if ($user['role'] === 'scanner') $o['tickets'][$k]['checkedInBy'] = $user['name'];
        TJ_Store::save_order($o);
        return array('ok' => true, 'ticket' => array('code' => $code, 'tierName' => $t['tierName'], 'buyerName' => self::g($t, 'holderName') ? $t['holderName'] : $o['buyerName'], 'seat' => self::g($t, 'seatId') ? (string) self::g($t, 'seat', '') : ''));
      }
    }
    self::fail(404, 'No ticket ' . $code . ' for this event');
  }

  // The most recent "check-in undone" note on a ticket (organizer view only)
  private static function last_undo($t) {
    $u = isset($t['checkinUndos']) && is_array($t['checkinUndos']) && $t['checkinUndos'] ? end($t['checkinUndos']) : null;
    return is_array($u) ? array('undoneAt' => (string) self::g($u, 'at', ''), 'undoneBy' => (string) self::g($u, 'by', ''), 'undoReason' => (string) self::g($u, 'reason', '')) : array();
  }
// ---------- Ticket Designs (Admin Panel → Ticket Designs) ----------
  private static function td_keys() { return array('classic', 'flyer', 'night', 'minimal'); }
  /** A sample ticket for the Admin Panel previews: the next upcoming event with a flyer (or any upcoming event, or made-up text) */
  private static function td_sample($with_flyer) {
    $now = time();
    $up = array();
    foreach (TJ_Store::events() as $e) {
      if ($e['status'] !== 'published') continue;
      $end = strtotime((string) (self::g($e, 'endsAt') ? $e['endsAt'] : $e['startsAt']));
      if ($end && $end > $now) $up[] = $e;
    }
    usort($up, function ($a, $b) { return strcmp($a['startsAt'], $b['startsAt']); });
    $real = null;
    foreach ($up as $e) if (!empty($e['imageUrl'])) { $real = $e; break; }
    if (!$real && $up) $real = $up[0];
    $ev = $real ? array('title' => $real['title'], 'startsAt' => $real['startsAt'], 'venue' => $real['venue'], 'address' => self::g($real, 'address', ''), 'city' => $real['city'], 'imageUrl' => $with_flyer ? (string) self::g($real, 'imageUrl', '') : '')
      : array('title' => 'Sample Event Night', 'startsAt' => gmdate('Y-m-d\TH:i:s.000\Z', $now + 14 * DAY_IN_SECONDS), 'venue' => 'Your Venue', 'address' => '', 'city' => 'Nassau', 'imageUrl' => '');
    $t = array('code' => 'TJ-1A2B3C4D', 'tierName' => 'General Admission', 'holderName' => 'Sample Guest', 'price' => 25);
    return array($ev, $t, array('id' => 'ord_sample_SAMPLE01', 'buyerName' => 'Sample Guest', 'tickets' => array($t), 'status' => 'paid', 'comp' => false));
  }
  private static function td_pick($c) { $d = (string) self::q($c, 'design'); if (in_array($d, self::td_keys(), true)) return $d; $s = TJ_Notify::ticket_design(); return $s['design']; }
  private static function td_payload() {
    list($ev) = self::td_sample(true);
    return array('settings' => TJ_Notify::ticket_design(), 'designs' => TJ_Notify::ticket_designs(), 'sample' => array('event' => $ev['title'], 'hasFlyer' => $ev['imageUrl'] !== '', 'pdfFlyer' => (bool) TJ_Notify::flyer_jpeg($ev)));
  }
  public static function r_td_get($c) { self::require_admin(); return self::td_payload(); }
  public static function r_td_put($c) {
    self::require_admin();
    $b = $c['body'];
    $cur = TJ_Notify::ticket_design();
    if (self::has($b, 'design')) { if (!in_array($b['design'], self::td_keys(), true)) self::fail(400, 'Choose one of the ticket designs'); $cur['design'] = $b['design']; }
    if (self::has($b, 'showFlyer')) $cur['showFlyer'] = !empty($b['showFlyer']);
    update_option('tj_ticket_design', $cur, false);
    return self::td_payload();
  }
  public static function r_td_preview($c) {
    self::require_admin();
    $design = self::td_pick($c); $flyer = self::q($c, 'flyer') !== '0';
    list($ev, $t) = self::td_sample($flyer);
    return array('design' => $design, 'html' => TJ_Notify::ticket_block_for($t, $ev, $design, $flyer), 'event' => $ev['title'], 'hasFlyer' => $ev['imageUrl'] !== '');
  }
  public static function r_td_sample($c) {
    self::require_admin();
    if (!class_exists('TJ_Export')) self::fail(500, 'PDF export is not available');
    $design = self::td_pick($c); $flyer = self::q($c, 'flyer') !== '0';
    list($ev, $t, $order) = self::td_sample($flyer);
    $buf = TJ_Export::tickets_pdf($order, $ev, TJ_Notify::site(), TJ_Notify::pdf_opts($ev, array('design' => $design, 'showFlyer' => $flyer)));
    self::send_binary('application/pdf', $buf, 'TicketJunkies-sample-ticket-' . $design . '.pdf');
  }

  // ---------- Staff Badges (organizer): printable ID badges with a QR code that can be scanned once ----------
  // Option tj_badges: list of { id, orgId, eventId|null, name, role, photo, style, color, showOrg, code: 'TJB-' + 10 hex, usedAt, usedEventId, usedBy, createdAt }
  private static function badges_load() { $l = get_option('tj_badges', array()); return is_array($l) ? array_values($l) : array(); }
  private static function badges_save($l) { update_option('tj_badges', array_values($l), false); }
  private static function badge_styles() { return array('classic', 'bold', 'night', 'minimal'); }
  private static function badge_events($org_id) {
    $out = array();
    foreach (TJ_Store::events() as $e) if ((int) $e['organizerId'] === (int) $org_id && $e['status'] !== 'cancelled') $out[] = $e;
    self::sort_starts($out);
    return $out;
  }
  private static function badge_out($b) {
    $ev = !empty($b['eventId']) ? TJ_Store::get_event($b['eventId']) : null;
    $uev = !empty($b['usedEventId']) ? TJ_Store::get_event($b['usedEventId']) : null;
    return array('id' => $b['id'], 'eventId' => !empty($b['eventId']) ? $b['eventId'] : null, 'eventTitle' => $ev ? $ev['title'] : '', 'name' => $b['name'], 'role' => $b['role'], 'photo' => (string) self::g($b, 'photo', ''),
      'style' => $b['style'], 'color' => $b['color'], 'showOrg' => self::g($b, 'showOrg', true) !== false, 'code' => $b['code'], 'usedAt' => self::g($b, 'usedAt') ? $b['usedAt'] : null,
      'usedEventId' => self::g($b, 'usedEventId') ? $b['usedEventId'] : null, 'usedEventTitle' => $uev ? $uev['title'] : '', 'usedBy' => self::g($b, 'usedBy') ? $b['usedBy'] : null, 'createdAt' => $b['createdAt']);
  }
  /** Photo must be an image uploaded to this site (Upload photo button). */
  private static function badge_photo_ok($url) {
    $up = wp_upload_dir(null, false);
    $strip = function ($u) { return preg_replace('~^https?:~i', '', (string) $u); };
    $base = rtrim($strip($up['baseurl']), '/') . '/';
    $u = $strip($url);
    if (strpos($u, $base) !== 0) return false;
    $rel = substr($u, strlen($base));
    if (!preg_match('~^[\w/-]+/[\w.-]+\.(png|jpe?g|webp|gif)$~i', $rel) || strpos($rel, '..') !== false) return false;
    return is_file(trailingslashit($up['basedir']) . $rel);
  }
  private static function badge_input($org_id, $b) {
    $name = self::str(self::g($b, 'name'), 'Name', 60, true);
    $role = self::str(self::g($b, 'role'), 'Role', 40, true);
    $style = self::g($b, 'style');
    if (!is_string($style) || !in_array($style, self::badge_styles(), true)) self::fail(400, 'Choose a badge style');
    $color = (string) self::g($b, 'color', '');
    if (!preg_match('/^#[0-9a-f]{6}$/i', $color)) self::fail(400, 'Choose an accent colour, like #eb742a');
    $photo = trim((string) (is_string(self::g($b, 'photo')) ? $b['photo'] : ''));
    if ($photo !== '' && !self::badge_photo_ok($photo)) self::fail(400, 'Upload the photo with the Upload photo button');
    $eid = self::g($b, 'eventId');
    $eid = is_string($eid) && $eid !== '' ? $eid : null;
    if ($eid) { $ok = false; foreach (self::badge_events($org_id) as $e) if ($e['id'] === $eid) $ok = true; if (!$ok) self::fail(400, 'Choose one of your events, or All my events'); }
    return array('name' => $name, 'role' => $role, 'style' => $style, 'color' => strtolower($color), 'photo' => $photo, 'eventId' => $eid, 'showOrg' => self::g($b, 'showOrg', true) !== false);
  }
  private static function badge_index($user, $id, $l) {
    foreach ($l as $i => $x) if ($x['id'] === $id && ((int) $x['orgId'] === (int) $user['id'] || $user['role'] === 'admin')) return $i;
    self::fail(404, 'That badge was not found');
  }
  public static function r_badges($c) {
    $user = self::require_organizer();
    $mine = array();
    foreach (self::badges_load() as $b) if ((int) $b['orgId'] === (int) $user['id']) $mine[] = $b;
    usort($mine, function ($a, $b) { return strcmp($b['createdAt'], $a['createdAt']); });
    $evs = array();
    foreach (self::badge_events($user['id']) as $e) $evs[] = array('id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt'], 'ended' => strtotime((string) (self::g($e, 'endsAt') ? $e['endsAt'] : $e['startsAt'])) < time());
    return array('badges' => array_map(array(__CLASS__, 'badge_out'), $mine), 'events' => $evs, 'org' => $user['organization'] ? $user['organization'] : $user['name'], 'styles' => self::badge_styles());
  }
  public static function r_badge_create($c) {
    $user = self::require_organizer();
    $l = self::badges_load();
    $n = 0; foreach ($l as $x) if ((int) $x['orgId'] === (int) $user['id']) $n++;
    if ($n >= 500) self::fail(400, 'You can have up to 500 staff badges');
    $codes = array(); foreach ($l as $x) $codes[$x['code']] = true;
    do { $code = 'TJB-' . strtoupper(self::rand_hex(5)); } while (isset($codes[$code]));
    $b = array_merge(array('id' => 'bdg_' . self::rand_hex(8), 'orgId' => (int) $user['id']), self::badge_input($user['id'], $c['body']), array('code' => $code, 'usedAt' => null, 'usedEventId' => null, 'usedBy' => null, 'createdAt' => TJ_Store::now_iso()));
    $l[] = $b;
    self::badges_save($l);
    return array('badge' => self::badge_out($b));
  }
  public static function r_badge_update($c) {
    $user = self::require_organizer();
    $l = self::badges_load();
    $i = self::badge_index($user, (string) $c['params']['id'], $l);
    $l[$i] = array_merge($l[$i], self::badge_input($l[$i]['orgId'], $c['body']));
    self::badges_save($l);
    return array('badge' => self::badge_out($l[$i]));
  }
  public static function r_badge_delete($c) {
    $user = self::require_organizer();
    $l = self::badges_load();
    $i = self::badge_index($user, (string) $c['params']['id'], $l);
    array_splice($l, $i, 1);
    self::badges_save($l);
    return array('ok' => true);
  }
  // Scan once at the door (organizer, admin or Door Scanner staff). Never changes ticket check-in counts.
  public static function r_badge_scan($c) {
    $b = $c['body'];
    $code = strtoupper(substr(trim((string) (is_scalar(self::g($b, 'code')) ? $b['code'] : '')), 0, 20));
    list($user, $ev) = self::scan_event(is_scalar(self::g($b, 'eventId')) ? (string) $b['eventId'] : '');
    $org_id = $user['role'] === 'scanner' ? (int) self::g(self::scanner_rec($user), 'orgId', 0) : (int) $user['id'];
    // one scan at a time, so two phones can't both let the same badge in
    $lock = 'tj_badge_scan_lock';
    $got = add_option($lock, time(), '', false);
    if (!$got && time() - (int) get_option($lock) > 10) { delete_option($lock); $got = add_option($lock, time(), '', false); }
    for ($try = 0; !$got && $try < 6; $try++) { usleep(250000); $got = add_option($lock, time(), '', false); }
    if (!$got) self::fail(429, 'The scanner is busy. Please scan the badge again.');
    try {
    $l = self::badges_load();
    $idx = -1;
    if (preg_match('/^TJB-[0-9A-F]{10}$/', $code)) foreach ($l as $i => $x) if ($x['code'] === $code && ($user['role'] === 'admin' || (int) $x['orgId'] === $org_id)) $idx = $i;
    if ($idx < 0) self::fail(404, 'Not a staff badge for this organizer');
    $x = $l[$idx];
    if (!empty($x['eventId']) && $x['eventId'] !== $ev['id']) { $be = TJ_Store::get_event($x['eventId']); self::fail(409, 'This badge is for ' . ($be ? $be['title'] : 'another event')); }
    if (!empty($x['usedAt'])) self::fail(409, 'Badge already used ' . TJ_Notify::when($x['usedAt']));
    $l[$idx]['usedAt'] = TJ_Store::now_iso(); $l[$idx]['usedEventId'] = $ev['id']; $l[$idx]['usedBy'] = $user['name'];
    self::badges_save($l);
    } finally { delete_option($lock); }
    return array('badge' => array('name' => $x['name'], 'role' => $x['role'], 'photo' => (string) self::g($x, 'photo', ''), 'style' => $x['style'], 'color' => $x['color']));
  }

  // Undo a check-in (organizer or admin only, never Door Scanner staff). A reason is required and kept on the ticket.
  public static function r_checkin_undo($c) {
    $b = $c['body'];
    $code = strtoupper(self::str(self::g($b, 'code'), 'Ticket code', 20, true));
    $reason = self::str(self::g($b, 'reason'), 'Reason', 200, true);
    if (self::len($reason) < 3) self::fail(400, 'Please give a reason (at least 3 characters)');
    list($user, $ev, $scanner) = self::scan_event(is_scalar(self::g($b, 'eventId')) ? (string) $b['eventId'] : '');
    if ($scanner || $user['role'] === 'scanner') self::fail(403, 'Only the event organizer can undo a check-in');
    foreach (TJ_Store::orders() as $o) {
      if ($o['eventId'] !== $ev['id']) continue;
      foreach ($o['tickets'] as $k => $t) {
        if ($t['code'] !== $code) continue;
        if (empty($t['checkedIn'])) self::fail(409, 'Ticket ' . $code . ' is not checked in');
        $u = isset($t['checkinUndos']) && is_array($t['checkinUndos']) ? $t['checkinUndos'] : array();
        $u[] = array('at' => TJ_Store::now_iso(), 'by' => (string) $user['name'], 'reason' => $reason, 'was' => self::g($t, 'checkedInAt') ? $t['checkedInAt'] : null);
        $o['tickets'][$k]['checkinUndos'] = array_slice($u, -10);
        $o['tickets'][$k]['checkedIn'] = false;
        $o['tickets'][$k]['checkedInAt'] = null;
        unset($o['tickets'][$k]['checkedInBy']);
        TJ_Store::save_order($o);
        return array('ok' => true, 'ticket' => array('code' => $code, 'tierName' => $t['tierName'], 'buyerName' => self::g($t, 'holderName') ? $t['holderName'] : $o['buyerName'], 'undo' => end($u)));
      }
    }
    self::fail(404, 'No ticket ' . $code . ' for this event');
  }

  // ---------- guest list (names the organizer types in, checked in by tapping at the door) ----------
  public static function guests_load($event_id) {
    $g = get_option('tj_guests_' . $event_id, array());
    return is_array($g) ? array_values($g) : array();
  }
  public static function guests_save($event_id, $list) {
    update_option('tj_guests_' . $event_id, array_values($list), false);
  }
  private static function guest_out($g) {
    return array('id' => (string) $g['id'], 'name' => (string) $g['name'], 'email' => (string) self::g($g, 'email', ''), 'note' => (string) self::g($g, 'note', ''), 'plus' => (int) self::g($g, 'plus', 0), 'addedAt' => (string) self::g($g, 'addedAt', ''), 'addedBy' => (string) self::g($g, 'addedBy', ''), 'checkedIn' => !empty($g['checkedIn']), 'checkedInAt' => self::g($g, 'checkedInAt') ? $g['checkedInAt'] : null);
  }
  public static function r_guests($c) {
    list($user, $ev) = self::scan_event($c['params']['id']);
    return array('guests' => array_map(array(__CLASS__, 'guest_out'), self::guests_load($ev['id'])));
  }
  /** v3.0.44: the checked fields of one guest-list name */
  private static function guest_fields($b, $line = '') {
    try {
      $name = self::str(self::g($b, 'name'), 'Name', 80, true);
      $email = strtolower(self::str(self::g($b, 'email'), 'Email', 160));
      if ($email !== '' && (!self::valid_email($email) || !is_email($email))) self::fail(400, 'Enter a valid email address (or leave it empty)');
      $note = self::str(self::g($b, 'note'), 'Note', 120);
      $plus = (int) round(is_numeric(self::g($b, 'plus')) ? (float) $b['plus'] : 0);
      if ($plus < 0 || $plus > 20) self::fail(400, 'Extra guests must be between 0 and 20');
    } catch (TJ_Fail $e) { if ($line !== '') self::fail(400, $line . ': ' . $e->getMessage()); throw $e; }
    return array('name' => $name, 'email' => $email, 'note' => $note, 'plus' => $plus);
  }
  // ---------- v3.0.48: Organizer Dashboard → 🎫 Attendees: search ticket buyers across your events, resend their tickets ----------
  private static function sms_ready() { $n = TJ_Notify::N(); return !empty($n['smsEnabled']) && !empty($n['twilioSid']) && !empty($n['twilioToken']) && !empty($n['twilioFrom']); }
  private static function att_digits($s) { return preg_replace('/\D+/', '', (string) $s); }
  private static function att_order_out($o, $ev) {
    $tk = array();
    foreach ($o['tickets'] as $t) $tk[] = array('code' => $t['code'], 'tierName' => $t['tierName'], 'seat' => !empty($t['seatId']) ? (string) self::g($t, 'seat', '') : '', 'holderName' => (string) self::g($t, 'holderName', ''), 'holderEmail' => (string) self::g($t, 'holderEmail', ''), 'checkedIn' => !empty($t['checkedIn']), 'checkedInAt' => self::g($t, 'checkedInAt', null), 'link' => $o['status'] === 'refunded' ? '' : TJ_Notify::short_ticket_link($o, $t));
    return array('id' => $o['id'], 'ref' => strtoupper(substr($o['id'], -8)), 'eventId' => $ev['id'], 'eventTitle' => $ev['title'], 'eventStart' => $ev['startsAt'],
      'buyerName' => (string) self::g($o, 'buyerName', ''), 'buyerFirstName' => self::split_name($o)['buyerFirstName'], 'buyerLastName' => self::split_name($o)['buyerLastName'], 'buyerEmail' => (string) self::g($o, 'buyerEmail', ''), 'buyerPhone' => (string) self::g($o, 'buyerPhone', ''), 'createdAt' => $o['createdAt'], 'status' => $o['status'],
      'comp' => !empty($o['comp']), 'test' => !empty($o['test']), 'total' => (float) self::g($o, 'total', 0), 'link' => $o['status'] === 'refunded' ? '' : TJ_Notify::short_order_link($o), 'tickets' => $tk);
  }
  public static function r_att_search($c) {
    $user = self::require_organizer();
    $mine = array();
    foreach (TJ_Store::events() as $e) if ($user['role'] === 'admin' || $e['organizerId'] === $user['id']) $mine[$e['id']] = $e;
    $evId = (string) self::q($c, 'event');
    $q = strtolower(trim(substr((string) self::q($c, 'q'), 0, 100))); $qd = self::att_digits($q);
    $list = array();
    foreach (TJ_Store::orders() as $o) {
      if (!isset($mine[$o['eventId']]) || ($evId !== '' && $o['eventId'] !== $evId)) continue;
      if ($q !== '') {
        $hay = array((string) self::g($o, 'buyerName', ''), (string) self::g($o, 'buyerEmail', ''), $o['id']);
        foreach ($o['tickets'] as $t) { $hay[] = $t['code']; $hay[] = (string) self::g($t, 'holderName', ''); $hay[] = (string) self::g($t, 'holderEmail', ''); }
        $ok = strpos(strtolower(implode(' ', $hay)), $q) !== false || (strlen($qd) >= 4 && strpos(self::att_digits(self::g($o, 'buyerPhone', '')), $qd) !== false);
        if (!$ok) continue;
      }
      $list[] = $o;
    }
    usort($list, function ($a, $b) { return strcmp((string) $b['createdAt'], (string) $a['createdAt']); }); // ISO times: string order keeps the milliseconds
    $evs = array_values($mine);
    usort($evs, function ($a, $b) { return strtotime($b['startsAt']) - strtotime($a['startsAt']); });
    $evOut = array(); foreach ($evs as $e) $evOut[] = array('id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt']);
    $out = array(); foreach (array_slice($list, 0, 50) as $o) $out[] = self::att_order_out($o, $mine[$o['eventId']]);
    return array('events' => $evOut, 'orders' => $out, 'total' => count($list), 'smsReady' => self::sms_ready(), 'emailReady' => true);
  }
  /** v3.0.49: ✏️ Edit an order's buyer details and the name on each ticket (the QR codes stay the same). */
  public static function r_att_update($c) {
    $user = self::require_organizer();
    $b = is_array($c['body']) ? $c['body'] : array();
    $o = TJ_Store::get_order($c['params']['id']);
    $ev = $o ? TJ_Store::get_event($o['eventId']) : null;
    if (!$o || !$ev || ($ev['organizerId'] !== $user['id'] && $user['role'] !== 'admin')) self::fail(404, 'Order not found');
    if ($o['status'] === 'refunded') self::fail(400, 'This order was refunded, so it cannot be changed');
    $cut = function ($v, $max) { $v = trim(preg_replace('/\s+/u', ' ', (string) $v)); return function_exists('mb_substr') ? mb_substr($v, 0, $max) : substr($v, 0, $max); };
    $first = $cut(self::g($b, 'buyerFirstName', ''), 40); $last = $cut(self::g($b, 'buyerLastName', ''), 40);
    if ($first === '') self::fail(400, 'First name is required');
    $email = strtolower($cut(self::g($b, 'buyerEmail', ''), 160));
    if ($email !== '' && !is_email($email)) self::fail(400, 'Enter a valid email address');
    $phone = '';
    if (trim((string) self::g($b, 'buyerPhone', '')) !== '') { $phone = TJ_Notify::normalize_phone($b['buyerPhone']); if (!$phone) self::fail(400, 'Enter a valid mobile number'); }
    $names = array();
    foreach ((is_array(self::g($b, 'tickets')) ? $b['tickets'] : array()) as $x) {
      $code = is_array($x) ? (string) self::g($x, 'code', '') : '';
      $found = false; foreach ($o['tickets'] as $t) if ($t['code'] === $code) $found = true;
      if (!$found) self::fail(400, 'Ticket not found in this order');
      $names[$code] = $cut(self::g($x, 'holderName', ''), 80);
    }
    $o['buyerFirstName'] = $first; $o['buyerLastName'] = $last; $o['buyerName'] = trim($first . ' ' . $last); $o['buyerEmail'] = $email; $o['buyerPhone'] = $phone;
    foreach ($o['tickets'] as $i => $t) {
      if (!array_key_exists($t['code'], $names)) continue;
      $n = $names[$t['code']];
      if ($n !== '') { $p = preg_split('/\s+/', $n); $o['tickets'][$i]['holderName'] = $n; $o['tickets'][$i]['holderFirstName'] = array_shift($p); $o['tickets'][$i]['holderLastName'] = implode(' ', $p); }
      else unset($o['tickets'][$i]['holderName'], $o['tickets'][$i]['holderFirstName'], $o['tickets'][$i]['holderLastName']);
    }
    $o['editedAt'] = gmdate('Y-m-d\TH:i:s.000\Z'); $o['editedBy'] = $user['id'];
    TJ_Store::save_order($o);
    return array('ok' => true, 'order' => self::att_order_out($o, $ev));
  }
  public static function r_att_resend($c) {
    $user = self::require_organizer();
    $b = is_array($c['body']) ? $c['body'] : array();
    $o = TJ_Store::get_order($c['params']['id']);
    $ev = $o ? TJ_Store::get_event($o['eventId']) : null;
    if (!$o || !$ev || ($ev['organizerId'] !== $user['id'] && $user['role'] !== 'admin')) self::fail(404, 'Order not found');
    if ($o['status'] === 'refunded') self::fail(400, 'This order was refunded, so its tickets are no longer valid');
    $channel = in_array(self::g($b, 'channel'), array('email', 'sms', 'both'), true) ? $b['channel'] : 'email';
    $email = ''; $phone = '';
    if ($channel !== 'sms') {
      $email = strtolower(trim(substr((string) (array_key_exists('email', $b) ? $b['email'] : self::g($o, 'buyerEmail', '')), 0, 160)));
      if (!is_email($email)) self::fail(400, 'Enter a valid email address');
    }
    if ($channel !== 'email') {
      $raw = trim((string) (array_key_exists('phone', $b) ? $b['phone'] : self::g($o, 'buyerPhone', '')));
      if ($raw === '') self::fail(400, 'Enter a mobile number to send the tickets by text');
      $phone = TJ_Notify::normalize_phone($raw); if (!$phone) self::fail(400, 'Enter a valid mobile number');
    }
    $now = microtime(true); $key = 'tj_orgresend_' . md5($o['id']);
    $recent = array(); foreach ((array) get_transient($key) as $t) if (is_numeric($t) && $now - $t < 15 * 60) $recent[] = $t;
    if (count($recent) >= 5) self::fail(429, "You can resend this order's tickets up to 5 times every 15 minutes. Please try again shortly.");
    $recent[] = $now; set_transient($key, $recent, 15 * 60);
    $copy = $o; if ($email !== '') $copy['buyerEmail'] = $email; if ($phone !== '') $copy['buyerPhone'] = $phone;
    TJ_Notify::order_placed($copy, $ev, array('buyerOnly' => true, 'email' => $channel !== 'sms', 'sms' => $channel !== 'email'));
    return array('ok' => true, 'sentTo' => array('email' => $email !== '' ? $email : null, 'sms' => $phone !== '' ? $phone : null), 'smsReady' => self::sms_ready(), 'emailReady' => true);
  }
  public static function r_guest_update($c) {
    $user = self::require_organizer();
    $ev = self::owned_event($user, $c['params']['id']);
    $list = self::guests_load($ev['id']);
    $i = self::guest_index($list, (string) $c['params']['gid']);
    $list[$i] = array_merge($list[$i], self::guest_fields(is_array($c['body']) ? $c['body'] : array()));
    self::guests_save($ev['id'], $list);
    return array('guest' => self::guest_out($list[$i]));
  }
  public static function r_guest_add($c) {
    $user = self::require_organizer();
    $ev = self::owned_event($user, $c['params']['id']);
    $b = $c['body'];
    // v3.0.44: many names at once (Guest List page → "Paste many names")
    if (is_array($b) && isset($b['list']) && is_array($b['list'])) {
      $in = array_values($b['list']);
      if (!$in) self::fail(400, 'Add at least one name');
      if (count($in) > 500) self::fail(400, 'Add up to 500 names at a time');
      $list = self::guests_load($ev['id']);
      if (count($list) + count($in) > 2000) self::fail(400, 'The guest list can hold 2,000 names (' . (2000 - count($list)) . ' places left)');
      $added = array(); $now = TJ_Store::now_iso();
      foreach ($in as $k => $x) {
        $f = self::guest_fields(is_array($x) ? $x : array(), 'Line ' . ($k + 1));
        $added[] = array_merge(array('id' => 'gst_' . self::rand_hex(8)), $f, array('addedAt' => $now, 'addedBy' => (string) $user['name'], 'checkedIn' => false, 'checkedInAt' => null));
      }
      self::guests_save($ev['id'], array_merge($list, $added));
      return array('guests' => array_map(array(__CLASS__, 'guest_out'), $added));
    }
    $name = self::str(self::g($b, 'name'), 'Name', 80, true);
    $email = strtolower(self::str(self::g($b, 'email'), 'Email', 160));
    if ($email !== '' && (!self::valid_email($email) || !is_email($email))) self::fail(400, 'Enter a valid email address (or leave it empty)');
    $note = self::str(self::g($b, 'note'), 'Note', 120);
    $plus = (int) round(is_numeric(self::g($b, 'plus')) ? (float) $b['plus'] : 0);
    if ($plus < 0 || $plus > 20) self::fail(400, 'Extra guests must be between 0 and 20');
    $list = self::guests_load($ev['id']);
    if (count($list) >= 2000) self::fail(400, 'The guest list is full (2,000 names)');
    $g = array('id' => 'gst_' . self::rand_hex(8), 'name' => $name, 'email' => $email, 'note' => $note, 'plus' => $plus, 'addedAt' => TJ_Store::now_iso(), 'addedBy' => (string) $user['name'], 'checkedIn' => false, 'checkedInAt' => null);
    $list[] = $g;
    self::guests_save($ev['id'], $list);
    return array('guest' => self::guest_out($g));
  }
  private static function guest_index($list, $gid) {
    foreach ($list as $i => $g) if ($g['id'] === $gid) return $i;
    self::fail(404, 'That name is not on the guest list');
  }
  public static function r_guest_delete($c) {
    $user = self::require_organizer();
    $ev = self::owned_event($user, $c['params']['id']);
    $list = self::guests_load($ev['id']);
    $i = self::guest_index($list, (string) $c['params']['gid']);
    array_splice($list, $i, 1);
    self::guests_save($ev['id'], $list);
    return array('ok' => true);
  }
  public static function r_guest_checkin($c) {
    list($user, $ev) = self::scan_event($c['params']['id']);
    $list = self::guests_load($ev['id']);
    $i = self::guest_index($list, (string) $c['params']['gid']);
    if (self::g($c['body'], 'undo')) { $list[$i]['checkedIn'] = false; $list[$i]['checkedInAt'] = null; }
    else {
      if (!empty($list[$i]['checkedIn'])) self::fail(409, $list[$i]['name'] . ' was already checked in');
      $list[$i]['checkedIn'] = true; $list[$i]['checkedInAt'] = TJ_Store::now_iso();
    }
    self::guests_save($ev['id'], $list);
    return array('guest' => self::guest_out($list[$i]));
  }

  // ---------- Door Scanner staff (organizer invites people who may only use the ticket scanner) ----------
  // Option tj_scanners: list of { id, orgId, email, name, access: one|some|all, eventIds, active, userId, tokenHash, expires, invitedAt, joinedAt, lastScanAt }.
  // The account is a WordPress user with role tj_scanner (username = user_login) and user meta tj_scanner_id.
  const SCANNER_INVITE_DAYS = 7;
  private static function scanners_load() { $l = get_option('tj_scanners', array()); return is_array($l) ? array_values($l) : array(); }
  private static function scanners_save($l) { update_option('tj_scanners', array_values($l), false); }
  private static function scanner_rec($u) {
    if (!$u || $u['role'] !== 'scanner') return null;
    $sid = (string) get_user_meta($u['id'], 'tj_scanner_id', true);
    foreach (self::scanners_load() as $s) if ($s['id'] === $sid) return $s;
    return null;
  }
  private static function scanner_org($rec) {
    if (!$rec) return null;
    $o = TJ_Store::user_by_id((int) $rec['orgId']);
    return $o && !$o['suspended'] && ($o['role'] === 'organizer' || $o['role'] === 'admin') ? $o : null;
  }
  /** Events this door scanner may scan (never more than its organizer's own events). */
  private static function scanner_events($rec) {
    if (!$rec) return array();
    $out = array();
    foreach (TJ_Store::events() as $e) {
      if ((int) $e['organizerId'] !== (int) $rec['orgId']) continue;
      if ($rec['access'] !== 'all' && !in_array($e['id'], (array) $rec['eventIds'], true)) continue;
      $out[] = $e;
    }
    self::sort_starts($out);
    return $out;
  }
  public static function scanner_usable($u) { $r = self::scanner_rec($u); return $r && !empty($r['active']) && self::scanner_org($r); }
  /** Event for the scanner screens: the organizer/admin for their own events, or a door scanner for its allowed events. */
  private static function scan_event($id) {
    $user = self::require_user();
    if ($user['role'] === 'scanner') {
      $rec = self::scanner_rec($user);
      foreach (self::scanner_events($rec) as $e) if ($e['id'] === (string) $id) {
        $l = self::scanners_load();
        foreach ($l as $i => $s) if ($s['id'] === $rec['id']) $l[$i]['lastScanAt'] = TJ_Store::now_iso();
        self::scanners_save($l);
        return array($user, $e, true);
      }
      self::fail(404, 'Event not found');
    }
    if ($user['role'] !== 'organizer' && $user['role'] !== 'admin') self::fail(403, 'Only organizer accounts can do this');
    return array($user, self::owned_event($user, (string) $id), false);
  }
  private static function scanner_out($s) {
    $u = !empty($s['userId']) ? get_userdata((int) $s['userId']) : null;
    $evs = self::scanner_events($s);
    $ids = array(); foreach ($evs as $e) $ids[] = $e['id'];
    $list = array(); foreach ($evs as $e) $list[] = array('id' => $e['id'], 'title' => $e['title']);
    return array(
      'id' => $s['id'], 'email' => $s['email'], 'name' => $u ? $u->display_name : (string) $s['name'], 'username' => $u ? $u->user_login : '', 'access' => $s['access'],
      'eventIds' => array_values(array_intersect((array) $s['eventIds'], $ids)), 'events' => $list, 'active' => !empty($s['active']),
      'status' => !empty($s['userId']) ? 'joined' : ((int) $s['expires'] < time() ? 'expired' : 'invited'),
      'invitedAt' => $s['invitedAt'], 'joinedAt' => !empty($s['joinedAt']) ? $s['joinedAt'] : null, 'expires' => !empty($s['userId']) ? null : gmdate('c', (int) $s['expires']),
      'lastScanAt' => !empty($s['lastScanAt']) ? $s['lastScanAt'] : null, 'lastLoginAt' => $u ? ((string) get_user_meta($u->ID, 'tj_last_login', true) ?: null) : null,
    );
  }
  private static function scanner_access_input($org_id, $b) {
    $access = in_array(self::g($b, 'access'), array('one', 'some', 'all'), true) ? $b['access'] : self::fail(400, 'Choose which events this person can scan');
    $mine = array(); foreach (TJ_Store::events() as $e) if ((int) $e['organizerId'] === (int) $org_id) $mine[$e['id']] = true;
    $ids = array();
    if ($access !== 'all') foreach ((array) self::g($b, 'eventIds', array()) as $id) if (is_scalar($id) && isset($mine[(string) $id]) && !in_array((string) $id, $ids, true)) $ids[] = (string) $id;
    if ($access === 'one' && count($ids) !== 1) self::fail(400, 'Choose the event this person can scan');
    if ($access === 'some' && !$ids) self::fail(400, 'Tick at least one event this person can scan');
    return array('access' => $access, 'eventIds' => $ids);
  }
  private static function send_scanner_invite(&$s, $org) {
    $token = self::rand_hex(32);
    $s['tokenHash'] = hash('sha256', $token);
    $s['expires'] = time() + self::SCANNER_INVITE_DAYS * DAY_IN_SECONDS;
    $orgName = $org['organization'] ? $org['organization'] : $org['name'];
    $evs = self::scanner_events($s);
    $h = function ($t) { return esc_html((string) $t); };
    $names = array(); foreach ($evs as $e) $names[] = '<strong>' . $h($e['title']) . '</strong>';
    $which = $s['access'] === 'all' ? 'all of their events' : (count($evs) === 1 ? $names[0] : count($evs) . ' events: ' . implode(', ', $names));
    $first = $s['name'] !== '' ? ' ' . $h(preg_split('/\s+/', trim($s['name']))[0]) : '';
    TJ_Notify::mail($s['email'], $orgName . ' invited you to scan tickets on TicketJunkies', array(
      'tag' => 'scanner.invite', 'heading' => 'You are invited to scan tickets',
      'preheader' => $orgName . ' wants you to check guests in at the door.',
      'body' => '<p>Hi' . $first . ',</p><p><strong>' . $h($orgName) . '</strong> invited you to be a <strong>Door Scanner</strong> on TicketJunkies, so you can scan tickets and check guests in for ' . $which . '.</p><p>Tap the button to create your username and password. The link works for <strong>' . self::SCANNER_INVITE_DAYS . ' days</strong> and can be used once.</p><p class="muted">This account can only open the ticket scanner. If you weren\'t expecting this, you can ignore this email.</p>',
      'cta' => array('label' => 'Create my scanner account', 'url' => tj_route_url('#/scanner-invite?token=' . $token)),
    ));
  }
  private static function owned_scanner($user, $id) {
    foreach (self::scanners_load() as $i => $s) if ($s['id'] === (string) $id && ((int) $s['orgId'] === (int) $user['id'] || $user['role'] === 'admin')) return array($i, $s);
    self::fail(404, 'That door scanner was not found');
  }
  private static function scanner_put($i, $s) { $l = self::scanners_load(); $l[$i] = $s; self::scanners_save($l); }
  public static function r_scanners($c) {
    $user = self::require_organizer();
    $out = array(); foreach (self::scanners_load() as $s) if ((int) $s['orgId'] === (int) $user['id']) $out[] = self::scanner_out($s);
    $evs = array(); foreach (TJ_Store::events() as $e) if ((int) $e['organizerId'] === (int) $user['id'] && $e['status'] !== 'cancelled') $evs[] = $e;
    self::sort_starts($evs);
    $list = array(); foreach ($evs as $e) $list[] = array('id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt'], 'ended' => TJ_Store::ts_ms($e['endsAt']) < time() * 1000);
    return array('scanners' => $out, 'events' => $list);
  }
  public static function r_scanner_invite_send($c) {
    self::rate_limit('scanner_invite', 30, HOUR_IN_SECONDS);
    $user = self::require_organizer();
    $b = $c['body'];
    $email = strtolower(self::str(self::g($b, 'email'), 'Email', 160, true));
    if (!self::valid_email($email) || !is_email($email)) self::fail(400, 'Enter a valid email address');
    $name = self::str(self::g($b, 'name'), 'Name', 80);
    $acc = self::scanner_access_input($user['id'], $b);
    $l = self::scanners_load();
    $n = 0;
    foreach ($l as $s) {
      if ($s['email'] === $email && (int) $s['orgId'] === (int) $user['id']) self::fail(409, 'This person is already on your door scanner list. Use Resend invite instead.');
      if ($s['email'] === $email) self::fail(409, 'That email already has a TicketJunkies account. Please use a different email for door staff.');
      if ((int) $s['orgId'] === (int) $user['id']) $n++;
    }
    if (TJ_Store::user_by_email($email)) self::fail(409, 'That email already has a TicketJunkies account. Please use a different email for door staff.');
    if ($n >= 100) self::fail(400, 'You can have up to 100 door scanners');
    $s = array_merge(array('id' => 'scn_' . self::rand_hex(8), 'orgId' => (int) $user['id'], 'email' => $email, 'name' => $name), $acc, array('active' => true, 'userId' => 0, 'tokenHash' => '', 'expires' => 0, 'invitedAt' => TJ_Store::now_iso(), 'joinedAt' => null, 'lastScanAt' => null));
    self::send_scanner_invite($s, $user);
    $l[] = $s;
    self::scanners_save($l);
    return array('scanner' => self::scanner_out($s));
  }
  public static function r_scanner_update($c) {
    $user = self::require_organizer();
    list($i, $s) = self::owned_scanner($user, $c['params']['id']);
    $b = $c['body'];
    if (array_key_exists('access', $b)) $s = array_merge($s, self::scanner_access_input($s['orgId'], $b));
    if (array_key_exists('active', $b)) {
      $s['active'] = (bool) $b['active'];
      if (!$s['active'] && !empty($s['userId'])) self::kill_sessions((int) $s['userId']); // logged out straight away
    }
    if (array_key_exists('name', $b) && empty($s['userId'])) $s['name'] = self::str($b['name'], 'Name', 80);
    self::scanner_put($i, $s);
    return array('scanner' => self::scanner_out($s));
  }
  public static function r_scanner_resend($c) {
    $user = self::require_organizer();
    list($i, $s) = self::owned_scanner($user, $c['params']['id']);
    if (!empty($s['userId'])) self::fail(400, 'This person already created their account');
    $org = TJ_Store::user_by_id((int) $s['orgId']);
    self::send_scanner_invite($s, $org ? $org : $user);
    self::scanner_put($i, $s);
    return array('scanner' => self::scanner_out($s));
  }
  public static function r_scanner_delete($c) {
    $user = self::require_organizer();
    list($i, $s) = self::owned_scanner($user, $c['params']['id']);
    if (!empty($s['userId'])) {
      $wpu = get_userdata((int) $s['userId']);
      if ($wpu && in_array('tj_scanner', (array) $wpu->roles, true)) {
        self::kill_sessions((int) $s['userId']);
        require_once ABSPATH . 'wp-admin/includes/user.php';
        wp_delete_user((int) $s['userId']);
        TJ_Store::flush_users();
      }
    }
    $l = self::scanners_load(); array_splice($l, $i, 1); self::scanners_save($l);
    return array('ok' => true);
  }
  private static function invite_by_token($token) {
    $token = is_string($token) ? $token : '';
    if (preg_match('/^[a-f0-9]{64}$/', $token)) {
      $hash = hash('sha256', $token);
      foreach (self::scanners_load() as $i => $s) {
        if (empty($s['userId']) && !empty($s['tokenHash']) && hash_equals($s['tokenHash'], $hash) && (int) $s['expires'] >= time()) {
          $org = self::scanner_org($s);
          if (!$org) self::fail(400, 'This invite is no longer valid.');
          return array($i, $s, $org);
        }
      }
    }
    self::fail(400, 'This invite link has expired or was already used. Ask the organizer to send a new one.');
  }
  public static function r_scanner_invite_get($c) {
    self::rate_limit('scanner_join_get', 30, 15 * MINUTE_IN_SECONDS);
    list($i, $s, $org) = self::invite_by_token(self::g($c['query'], 'token'));
    $evs = array(); foreach (self::scanner_events($s) as $e) $evs[] = array('title' => $e['title'], 'startsAt' => $e['startsAt']);
    return array('invite' => array('email' => $s['email'], 'name' => (string) $s['name'], 'organizer' => $org['organization'] ? $org['organization'] : $org['name'], 'access' => $s['access'], 'events' => $evs, 'minPassword' => (int) self::settings()['security']['minPassword']));
  }
  public static function r_scanner_invite_accept($c) {
    self::rate_limit('scanner_join', 10, 15 * MINUTE_IN_SECONDS);
    $b = $c['body'];
    list($i, $s, $org) = self::invite_by_token(self::g($b, 'token'));
    $name = self::str(self::g($b, 'name'), 'Your name', 80, true);
    $username = strtolower(self::str(self::g($b, 'username'), 'Username', 30, true));
    if (!preg_match('/^[a-z0-9][a-z0-9._-]{2,29}$/', $username)) self::fail(400, 'Username: 3–30 letters or numbers (you can also use . _ -), starting with a letter or number');
    if (username_exists($username) || email_exists($username)) self::fail(409, 'That username is taken. Please choose another one.');
    $password = is_string(self::g($b, 'password')) ? $b['password'] : '';
    self::check_password($password);
    if (!preg_match('/[a-z]/i', $password) || !preg_match('/[0-9]/', $password)) self::fail(400, 'Password must include at least one letter and one number');
    if (stripos($password, $username) !== false) self::fail(400, "Password can't contain your username");
    if (TJ_Store::user_by_email($s['email'])) self::fail(409, 'That email already has a TicketJunkies account.');
    TJ_Store::ensure_scanner_role();
    $parts = preg_split('/\s+/', trim($name));
    $last = count($parts) > 1 ? array_pop($parts) : '';
    $id = wp_insert_user(array('user_login' => $username, 'user_email' => $s['email'], 'user_pass' => $password, 'display_name' => $name, 'nickname' => $name, 'first_name' => implode(' ', $parts), 'last_name' => $last, 'role' => 'tj_scanner', 'show_admin_bar_front' => 'false'));
    if (is_wp_error($id)) self::fail(400, $id->get_error_message());
    update_user_meta($id, 'tj_scanner_id', $s['id']);
    update_user_meta($id, 'tj_created_at', TJ_Store::now_iso());
    update_user_meta($id, 'tj_last_login', TJ_Store::now_iso());
    TJ_Store::flush_users();
    $s['userId'] = (int) $id; $s['tokenHash'] = ''; $s['joinedAt'] = TJ_Store::now_iso(); $s['name'] = $name;
    self::scanner_put($i, $s);
    self::capture_cookie();
    wp_set_auth_cookie($id, true, is_ssl());
    wp_set_current_user($id);
    return array('user' => self::public_user(TJ_Store::user_by_id($id)), 'nonce' => self::fresh_nonce());
  }
  /** Door scanners: REST calls outside the scanner are refused; wp-admin, the toolbar and other pages are off-limits. */
  public static function scanner_hooks() {
    add_filter('rest_pre_dispatch', function ($result, $server, $request) {
      if ($result !== null || !is_user_logged_in()) return $result;
      $u = TJ_Store::user_by_id(get_current_user_id());
      if (!$u || $u['role'] !== 'scanner') return $result;
      $k = $request->get_method() . ' ' . $request->get_route();
      $ok = array('~^GET /tj/v1/(meta|auth/me)$~', '~^POST /tj/v1/auth/(logout|login)$~', '~^GET /tj/v1/organizer/events$~', '~^GET /tj/v1/organizer/events/[^/]+/(attendees|guests)$~',
        '~^POST /tj/v1/organizer/checkin$~', '~^POST /tj/v1/organizer/badges/scan$~', '~^POST /tj/v1/organizer/events/[^/]+/guests/[^/]+/checkin$~', '~^(GET|POST) /tj/v1/scanner-invite$~', '~^GET /tj/v1/(events|cities|venues|slider|calendar|search-options)(/|$)~');
      foreach ($ok as $re) if (preg_match($re, $k)) return $result;
      return new WP_REST_Response(array('error' => 'Door scanner accounts can only use the ticket scanner.'), 403);
    }, 5, 3);
    // Turned-off door scanners can't log in through wp-login.php either
    add_filter('wp_authenticate_user', function ($user) {
      if ($user instanceof WP_User && in_array('tj_scanner', (array) $user->roles, true) && !self::scanner_usable(TJ_Store::user($user))) return new WP_Error('tj_scanner_off', 'This door scanner account is turned off. Please contact the event organizer.');
      return $user;
    }, 30);
    add_filter('show_admin_bar', function ($show) { return is_user_logged_in() && current_user_can('tj_scanner_only') ? false : $show; }, 99);
    add_action('admin_init', function () {
      if (wp_doing_ajax() || !current_user_can('tj_scanner_only')) return;
      wp_safe_redirect(tj_route_url('#/scan')); exit;
    }, 1);
    add_action('template_redirect', function () {
      if (!is_user_logged_in() || !current_user_can('tj_scanner_only')) return;
      $pages = get_option('tj_pages', array());
      $id = (int) get_queried_object_id();
      foreach (array('scanner', 'organizer') as $k) if (!empty($pages[$k]) && (int) $pages[$k] === $id) return; // the scanner screen
      wp_safe_redirect(tj_route_url('#/scan')); exit;
    }, 2);
  }

  public static function r_upload($c) {
    self::require_organizer();
    $data = self::g($c['body'], 'dataUrl');
    if (!is_string($data) || !preg_match('~^data:image/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=]+)$~', $data, $m)) self::fail(400, 'Upload a PNG, JPG, WEBP or GIF image');
    self::rate_limit('upload', 60, HOUR_IN_SECONDS);
    $buf = base64_decode($m[2], true);
    if ($buf === false) self::fail(400, 'Upload a PNG, JPG, WEBP or GIF image');
    if (strlen($buf) > 5 * 1024 * 1024) self::fail(413, 'Image must be 5MB or smaller');
    if (!self::image_bytes_ok($buf, $m[1])) self::fail(400, "That file isn't a real image. Please upload a PNG, JPG, WEBP or GIF.");
    $ext = $m[1] === 'jpeg' ? 'jpg' : $m[1];
    $url = self::save_upload(self::rand_hex(10) . '.' . $ext, $buf);
    if (!$url) self::fail(500, 'Could not save the image');
    return array('url' => $url);
  }
  /** Saves image bytes to the WP uploads folder and the Media Library. Returns the public URL or ''. */
  public static function save_upload($name, $buf, $title = '') {
    $up = wp_upload_bits($name, null, $buf);
    if (!empty($up['error'])) { error_log('[tj upload] ' . $up['error']); return ''; }
    $ft = wp_check_filetype($up['file']);
    $att = wp_insert_attachment(array(
      'post_mime_type' => $ft['type'], 'post_title' => $title ? $title : preg_replace('/\.[^.]+$/', '', basename($up['file'])),
      'post_content' => '', 'post_status' => 'inherit', 'post_author' => get_current_user_id(),
    ), $up['file']);
    if ($att && !is_wp_error($att)) {
      require_once ABSPATH . 'wp-admin/includes/image.php';
      wp_update_attachment_metadata($att, wp_generate_attachment_metadata($att, $up['file']));
      update_post_meta($att, '_tj_upload', 1);
    }
    return $up['url'];
  }

  // =====================================================================
  // administrator
  // =====================================================================
  public static function r_admin_stats($c) {
    self::require_admin();
    $paid = self::paid_orders();
    $now = self::now_ms();
    $users = array(); $deletedN = 0;
    foreach (TJ_Store::users() as $x) { if ($x['role'] === 'deleted') $deletedN++; else $users[] = $x; }
    $events = TJ_Store::events();
    $all = TJ_Store::orders();
    $sum = function ($k) use ($paid) { $s = 0; foreach ($paid as $o) $s += isset($o[$k]) ? (float) $o[$k] : 0; return TJ_Rest::n(TJ_Rest::round2($s)); };
    $by_role = function ($r) use ($users) { $n = 0; foreach ($users as $u) if ($u['role'] === $r) $n++; return $n; };
    $susp = 0; foreach ($users as $u) if ($u['suspended']) $susp++;
    $live = 0; foreach ($events as $e) if ($e['status'] === 'published' && TJ_Store::ts_ms($e['endsAt']) > $now) $live++;
    $refunds = 0; foreach ($all as $o) { if ($o['status'] === 'refunded' && empty($o['test'])) $refunds++; }
    $tickets = 0; foreach ($paid as $o) $tickets += count($o['tickets']);
    $ro = $all; self::sort_desc_created($ro);
    $ru = $users; self::sort_desc_created($ru);
    return array(
      'users' => count($users), 'attendees' => $by_role('user'), 'organizers' => $by_role('organizer'), 'admins' => $by_role('admin'), 'deleted' => $deletedN,
      'suspended' => $susp, 'events' => count($events), 'liveEvents' => $live,
      'orders' => count($paid), 'refunds' => $refunds, 'ticketsSold' => $tickets,
      'grossSales' => self::n(self::round2($sum('subtotal') - $sum('orgFees'))), 'platformFees' => self::n(self::round2($sum('fees') + $sum('orgFees'))), 'totalCollected' => $sum('total'),
      'recentOrders' => array_map(array(__CLASS__, 'admin_order'), array_slice($ro, 0, 8)),
      'recentUsers' => array_map(array(__CLASS__, 'admin_user'), array_slice($ru, 0, 6)),
    );
  }

  public static function r_admin_users($c) {
    self::require_admin();
    $q = strtolower(trim((string) self::q($c, 'q')));
    $role = (string) self::q($c, 'role');
    $list = array();
    foreach (TJ_Store::users() as $u) {
      if ($role === 'deleted' ? $u['role'] !== 'deleted' : ($u['role'] === 'deleted' || ($role !== '' && ($role === 'suspended' ? !$u['suspended'] : $u['role'] !== $role)))) continue;
      if ($q !== '' && strpos(strtolower(implode(' ', array($u['name'], $u['email'], $u['organization']))), $q) === false) continue;
      $list[] = $u;
    }
    self::sort_desc_created($list);
    return array('users' => array_map(array(__CLASS__, 'admin_user'), $list));
  }

  private static function find_user($id) {
    $u = is_numeric($id) ? TJ_Store::user_by_id((int) $id) : null;
    if (!$u) self::fail(404, 'User not found');
    return $u;
  }
  /** Admin: assign an event (all dates of a recurring series) to a different organizer account */
  public static function r_admin_event_assign($c) {
    $admin = self::require_admin();
    $ev = TJ_Store::get_event((string) $c['params']['id']);
    if (!$ev) self::fail(404, 'Event not found');
    $oid = self::g($c['body'], 'organizerId');
    $to = is_numeric($oid) ? TJ_Store::user_by_id((int) $oid) : null;
    if (!$to) self::fail(400, 'Choose an organizer');
    if ($to['role'] !== 'organizer' && $to['role'] !== 'admin') self::fail(400, 'Events can only be assigned to organizer or administrator accounts');
    if (!empty($to['suspended'])) self::fail(400, 'That account is suspended');
    if ((int) $to['id'] === (int) $ev['organizerId']) self::fail(400, 'This event already belongs to that organizer');
    $from = TJ_Store::user_by_id((int) $ev['organizerId']);
    $fromName = $from ? ($from['organization'] ? $from['organization'] : $from['name']) : '';
    $toName = $to['organization'] ? $to['organization'] : $to['name'];
    $list = array();
    if (self::g($ev, 'seriesId')) { foreach (TJ_Store::events() as $e) if (self::g($e, 'seriesId') === $ev['seriesId'] && (int) $e['organizerId'] === (int) $ev['organizerId']) $list[] = $e; }
    else $list[] = $ev;
    $now = TJ_Store::now_iso();
    foreach ($list as $e) {
      $e['organizerId'] = (int) $to['id'];
      $names = TJ_Directory::event_organizers($e);
      $sw = array();
      foreach ($names ? $names : array($toName) as $n) { $n2 = TJ_Directory::norm($n) === TJ_Directory::norm($fromName) ? $toName : $n; if (!in_array($n2, $sw, true)) $sw[] = $n2; }
      $e['organizers'] = $sw;
      $e['organizerName'] = $sw[0];
      $e['updatedAt'] = $now;
      TJ_Store::save_event($e);
    }
    TJ_Directory::sync_event(TJ_Store::get_event($list[0]['id']), $to);
    $msgs = array(
      array($to, 'An event was assigned to you', 'Event assigned to you: ', '"' . $ev['title'] . '" was assigned to your account by a TicketJunkies administrator. You can now edit it, see sales and check guests in.'),
      array($from, 'An event was moved', 'Event moved: ', '"' . $ev['title'] . '" was moved to another organizer by a TicketJunkies administrator.'),
    );
    foreach ($msgs as $m) {
      list($u, $heading, $subj, $msg) = $m;
      if ($u && !empty($u['email']) && (int) $u['id'] !== (int) $admin['id']) TJ_Notify::mail($u['email'], $subj . $ev['title'], array('tag' => 'organizer.eventAssigned', 'heading' => $heading, 'preheader' => $msg, 'body' => '<p>' . TJ_Notify::h($msg) . '</p>', 'cta' => array('label' => 'Open dashboard', 'url' => TJ_Notify::site() . '/#/dashboard')));
    }
    return array('ok' => true, 'moved' => count($list), 'organizer' => array('id' => (int) $to['id'], 'name' => $toName));
  }

  public static function r_admin_user($c) {
    self::require_admin();
    $u = self::find_user($c['params']['id']);
    $orders = array();
    foreach (TJ_Store::orders() as $o) if ($o['userId'] === $u['id']) $orders[] = $o;
    self::sort_desc_created($orders);
    $events = array();
    foreach (TJ_Store::events() as $e) if ($e['organizerId'] === $u['id']) $events[] = self::admin_event($e);
    return array('user' => self::admin_user($u), 'orders' => array_map(array(__CLASS__, 'admin_order'), $orders), 'events' => $events);
  }

  public static function r_admin_user_create($c) {
    self::require_admin();
    $b = $c['body'];
    $name = self::str(self::g($b, 'name'), 'Name', 80, true);
    $email = strtolower(self::str(self::g($b, 'email'), 'Email', 160, true));
    if (!self::valid_email($email) || !is_email($email)) self::fail(400, 'Enter a valid email address');
    if (TJ_Store::user_by_email($email) || email_exists($email)) self::fail(409, 'An account with this email already exists');
    $password = is_scalar(self::g($b, 'password')) ? (string) $b['password'] : '';
    self::check_password($password);
    $role = in_array(self::g($b, 'role'), array('user', 'organizer', 'admin'), true) ? $b['role'] : 'user';
    $organization = self::str(self::g($b, 'organization'), 'Organizer name', 100);
    $phone = TJ_Notify::normalize_phone(self::g($b, 'phone'));
    if ($phone === null) self::fail(400, 'Enter a valid mobile number');
    $user = self::create_wp_user($name, $email, $password, $role, $organization, $phone);
    if ($role === 'organizer') { if (class_exists('TJ_Directory')) { TJ_Directory::organizers(); TJ_Directory::for_user($user, true); } TJ_Notify::send_org_welcome($user); } // v3.0.11
    return array('user' => self::admin_user($user));
  }

  public static function r_admin_user_update($c) {
    $admin = self::require_admin();
    $u = self::find_user($c['params']['id']);
    if ($u['role'] === 'deleted') self::fail(409, "This account was deleted. Its details are kept for your records and can't be edited.");
    $b = $c['body'];
    $self = $u['id'] === $admin['id'];
    $next = array(
      'name' => self::has($b, 'name') ? self::str($b['name'], 'Name', 80, true) : $u['name'],
      'email' => self::has($b, 'email') ? strtolower(self::str($b['email'], 'Email', 160, true)) : $u['email'],
      'role' => $u['role'],
      'organization' => self::has($b, 'organization') ? self::str($b['organization'], 'Organizer name', 100) : $u['organization'],
      'suspended' => self::has($b, 'suspended') ? (bool) $b['suspended'] : (bool) $u['suspended'],
      'phone' => self::has($b, 'phone') ? TJ_Notify::normalize_phone($b['phone']) : ($u['phone'] ? $u['phone'] : ''),
    );
    if (self::has($b, 'role')) { if (!in_array($b['role'], array('user', 'organizer', 'admin'), true)) self::fail(400, 'Invalid role'); $next['role'] = $b['role']; }
    if ($next['phone'] === null) self::fail(400, 'Enter a valid mobile number');
    if (!self::valid_email($next['email'])) self::fail(400, 'Enter a valid email address');
    $other = TJ_Store::user_by_email($next['email']);
    if ($other && $other['id'] !== $u['id']) self::fail(409, 'Another account already uses this email');
    if ($self && $next['role'] !== 'admin') self::fail(400, "You can't remove your own administrator role");
    if ($self && $next['suspended']) self::fail(400, "You can't suspend your own account");
    if ($u['role'] === 'admin' && ($next['role'] !== 'admin' || $next['suspended']) && count(TJ_Notify::active_admins()) <= 1) self::fail(400, 'At least one active administrator is required');
    $pw = self::g($b, 'password');
    if ($pw) self::check_password((string) $pw, 'New password');

    add_filter('send_email_change_email', '__return_false');
    add_filter('send_password_change_email', '__return_false');
    $upd = array('ID' => $u['id'], 'display_name' => $next['name']);
    if ($next['email'] !== $u['email']) $upd['user_email'] = $next['email'];
    if ($pw) $upd['user_pass'] = (string) $pw;   // keeps the current admin's own session (WP re-issues the cookie with the same token)
    $r = wp_update_user($upd);
    if (is_wp_error($r)) self::fail(400, $r->get_error_message());
    if ($pw) {
      $token = $self ? wp_get_session_token() : null;
      self::kill_sessions($u['id'], $token ? $token : null);
    }
    if ($next['role'] !== $u['role']) { $wpu = get_userdata($u['id']); $wpu->set_role(TJ_Store::wp_role_for($next['role'])); }
    update_user_meta($u['id'], 'tj_organization', $next['organization']);
    update_user_meta($u['id'], 'tj_phone', $next['phone']);
    update_user_meta($u['id'], 'tj_suspended', $next['suspended'] ? 1 : 0);
    update_user_meta($u['id'], 'tj_updated_at', TJ_Store::now_iso());
    clean_user_cache($u['id']);
    TJ_Store::flush_users();
    if ($next['suspended']) self::kill_sessions($u['id']);
    if ($next['role'] === 'organizer') { TJ_Directory::organizers(); TJ_Directory::for_user(TJ_Store::user_by_id($u['id']), true); }
    if ($next['role'] === 'organizer' && $u['role'] !== 'organizer' && !$next['suspended']) TJ_Notify::send_org_welcome(TJ_Store::user_by_id($u['id'])); // v3.0.11: welcome once
    return array('user' => self::admin_user(TJ_Store::user_by_id($u['id'])));
  }

  public static function r_admin_user_delete($c) {
    $admin = self::require_admin();
    $u = self::find_user($c['params']['id']);
    $r = self::delete_account($u, $admin, (int) self::q($c, 'moveTo'));
    return array('ok' => true, 'archived' => true, 'organizerProfileDeleted' => $r['profiles'] > 0, 'eventsWithSales' => $r['eventsWithSales'], 'eventsTakenOffline' => $r['eventsTakenOffline'], 'movedTo' => $r['movedTo'], 'moved' => $r['moved']);
  }
  /** v3.0.16: another organizer / admin takes over the deleted organizer's events (with orders, tickets and sales), coupons,
   *  email campaigns, door scanner staff, staff badges, printed-ticket orders and POS products / sales.
   *  Payout requests stay with the archived account (they hold the person's own name and ID). */
  private static function move_organizer_data($u, $to) {
    $n = array('events' => 0, 'coupons' => 0, 'campaigns' => 0, 'scanners' => 0, 'badges' => 0, 'prints' => 0, 'posProducts' => 0, 'posSales' => 0);
    $from = (int) $u['id']; $tid = (int) $to['id'];
    $fromName = $u['organization'] !== '' ? $u['organization'] : $u['name']; $toName = $to['organization'] !== '' ? $to['organization'] : $to['name'];
    $now = TJ_Store::now_iso(); $first = null;
    foreach (TJ_Store::events() as $e) {
      if ((int) $e['organizerId'] !== $from) continue;
      $e['organizerId'] = $tid;
      $names = TJ_Directory::event_organizers($e); $sw = array();
      foreach ($names ? $names : array($toName) as $nm) { $nm2 = TJ_Directory::norm($nm) === TJ_Directory::norm($fromName) ? $toName : $nm; if (!in_array($nm2, $sw, true)) $sw[] = $nm2; }
      $e['organizers'] = $sw; $e['organizerName'] = $sw[0]; $e['updatedAt'] = $now;
      TJ_Store::save_event($e); $n['events']++; if (!$first) $first = $e['id'];
    }
    if ($first) TJ_Directory::sync_event(TJ_Store::get_event($first), $to);
    global $wpdb;
    $n['coupons'] = (int) $wpdb->query($wpdb->prepare("UPDATE $wpdb->postmeta SET meta_value = %s WHERE meta_key = '_tj_owner' AND meta_value = %s", (string) $tid, (string) $from));
    $mv = function ($opt, $field, $as_string = false) use ($from, $tid) {
      $l = get_option($opt, array()); if (!is_array($l)) return 0; $k = 0;
      foreach ($l as $i => $x) if (is_array($x) && isset($x[$field]) && (string) $x[$field] === (string) $from) { $l[$i][$field] = $as_string ? (string) $tid : $tid; $k++; }
      if ($k) update_option($opt, $l, false);
      return $k;
    };
    $n['campaigns'] = $mv('tj_campaigns', 'ownerId');
    $n['scanners'] = $mv('tj_scanners', 'orgId');
    $n['badges'] = $mv('tj_badges', 'orgId');
    $n['prints'] = $mv('tj_print_orders', 'orgId');
    $n['posProducts'] = $mv('tj_pos_products', 'ownerId', true);
    $n['posSales'] = $mv('tj_pos_sales', 'ownerId', true);
    return $n;
  }
  /** v3.0.15: deletes a login account (also one with orders or sales) but keeps its data for admins.
   *  The WordPress user stays as an archived "Deleted account" (role tj_deleted, no rights, random password, placeholder email and
   *  username so the person can sign up again). Orders, tickets, events with sales and reports keep pointing at it.
   *  The organizer profile and Door Scanner staff logins are removed; upcoming events with no sales are taken offline (draft). */
  public static function delete_account($u, $admin, $move_to = 0) {
    if ($u['id'] === $admin['id']) self::fail(400, "You can't delete your own account");
    if ($u['role'] === 'deleted') self::fail(409, 'This account was already deleted');
    $to = null; $moved = null;
    if ($move_to) {
      $to = TJ_Store::user_by_id((int) $move_to);
      if (!$to) self::fail(400, 'Choose who gets their events and data');
      if ((int) $to['id'] === (int) $u['id']) self::fail(400, 'Choose a different account to move their data to');
      if ($to['role'] !== 'organizer' && $to['role'] !== 'admin') self::fail(400, 'Data can only be moved to an organizer or administrator account');
      if (!empty($to['suspended'])) self::fail(400, 'That account is suspended');
    }
    if ($u['role'] === 'admin') {
      $others = 0;
      foreach (TJ_Notify::active_admins() as $a) if ($a['id'] !== $u['id']) $others++;
      if ($others < 1) self::fail(400, 'At least one active administrator is required');
    }
    if ($to) $moved = self::move_organizer_data($u, $to);
    $theirs = array(); $sold = array(); $myOrders = 0;
    foreach (TJ_Store::events() as $e) if ((int) $e['organizerId'] === (int) $u['id']) $theirs[$e['id']] = $e;
    foreach (TJ_Store::orders() as $o) { $sold[$o['eventId']] = true; if ((int) $o['userId'] === (int) $u['id']) $myOrders++; }
    $kept = 0; $hidden = 0; $now = self::now_ms(); $at = TJ_Store::now_iso();
    foreach ($theirs as $id => $e) {
      if (isset($sold[$id])) { $kept++; continue; }
      $end = TJ_Store::ts_ms(!empty($e['endsAt']) ? $e['endsAt'] : $e['startsAt']);
      if ($end > $now && $e['status'] !== 'draft' && $e['status'] !== 'cancelled') { $e['statusBeforeDelete'] = $e['status']; $e['status'] = 'draft'; $e['updatedAt'] = $at; TJ_Store::save_event($e); $hidden++; }
    }
    // door scanner staff of this organizer
    $sl = self::scanners_load(); $keepS = array();
    require_once ABSPATH . 'wp-admin/includes/user.php';
    foreach ($sl as $s) {
      if ((int) self::g($s, 'orgId', 0) !== (int) $u['id']) { $keepS[] = $s; continue; }
      if (!empty($s['userId'])) { $wpu = get_userdata((int) $s['userId']); if ($wpu && in_array('tj_scanner', (array) $wpu->roles, true)) { self::kill_sessions((int) $s['userId']); wp_delete_user((int) $s['userId']); } }
    }
    if (count($keepS) !== count($sl)) self::scanners_save($keepS);
    $snap = array();
    foreach (TJ_Directory::organizers() as $x) if (!empty($x['userId']) && (int) $x['userId'] === (int) $u['id']) $snap[] = $x;
    $profiles = self::unlink_organizer_profiles((int) $u['id']);
    self::kill_sessions($u['id']);
    $wpu = get_userdata($u['id']);
    update_user_meta($u['id'], 'tj_deleted', array('at' => $at, 'by' => $admin['name'], 'byId' => (int) $admin['id'], 'email' => $u['email'], 'phone' => (string) $u['phone'], 'role' => $u['role'],
      'username' => $wpu ? (string) $wpu->user_login : '', 'orders' => $myOrders, 'events' => count($theirs), 'eventsWithSales' => $kept, 'eventsTakenOffline' => $hidden, 'profiles' => $snap)
      + ($to ? array('movedTo' => array('id' => (int) $to['id'], 'name' => $to['organization'] !== '' ? $to['organization'] : $to['name'], 'email' => $to['email']), 'moved' => $moved) : array()));
    if (!get_role('tj_deleted')) add_role('tj_deleted', 'Deleted account (archived)', array());
    $ph = 'deleted-' . (int) $u['id'];
    add_filter('send_password_change_email', '__return_false', 99); add_filter('send_email_change_email', '__return_false', 99); // no "your account changed" emails
    wp_update_user(array('ID' => (int) $u['id'], 'user_email' => $ph . '@deleted.invalid', 'role' => 'tj_deleted', 'user_pass' => wp_generate_password(40, true, true)));
    global $wpdb; $wpdb->update($wpdb->users, array('user_login' => $ph, 'user_nicename' => $ph), array('ID' => (int) $u['id']));
    clean_user_cache((int) $u['id']);
    update_user_meta($u['id'], 'tj_suspended', 1);
    update_user_meta($u['id'], 'tj_phone', '');
    delete_user_meta($u['id'], 'tj_login_keep'); delete_user_meta($u['id'], 'tj_login_close');
    self::kill_sessions($u['id']);
    TJ_Store::flush_users();
    if ($to && $moved['events'] && !empty($to['email']) && (int) $to['id'] !== (int) $admin['id']) {
      $who = $snap ? $snap[0]['name'] : ($u['organization'] !== '' ? $u['organization'] : $u['name']);
      $msg = $moved['events'] . ' event' . ($moved['events'] === 1 ? '' : 's') . ' from ' . $who . ($moved['events'] === 1 ? ' was' : ' were') . ' moved to your account by a TicketJunkies administrator, with their tickets and sales. You can now edit them, see sales and check guests in.';
      TJ_Notify::mail($to['email'], 'Events moved to your account', array('tag' => 'organizer.eventAssigned', 'heading' => 'Events were moved to you', 'preheader' => $msg, 'body' => '<p>' . TJ_Notify::h($msg) . '</p>', 'cta' => array('label' => 'Open dashboard', 'url' => TJ_Notify::site() . '/#/dashboard')));
    }
    return array('profiles' => $profiles, 'events' => count($theirs), 'eventsWithSales' => $kept, 'eventsTakenOffline' => $hidden, 'movedTo' => $to ? array('id' => (int) $to['id'], 'name' => $to['organization'] !== '' ? $to['organization'] : $to['name']) : null, 'moved' => $moved);
  }
  /** Removes the Admin → Organizers profile(s) linked to a login account; returns how many. */
  public static function unlink_organizer_profiles($uid) {
    $all = TJ_Directory::organizers(); $keep = array();
    foreach ($all as $x) if (empty($x['userId']) || (int) $x['userId'] !== (int) $uid) $keep[] = $x;
    if (count($keep) !== count($all)) TJ_Directory::save_organizers($keep);
    return count($all) - count($keep);
  }

  // ---------- saved organizers & venues ----------
  public static function r_directory($c) {
    self::require_organizer();
    $by = function ($a, $b) { return strcasecmp($a['name'], $b['name']); };
    $o = array_map(function ($x) { return array('id' => $x['id'], 'name' => $x['name']); }, TJ_Directory::organizers()); usort($o, $by);
    $v = array_map(function ($x) { return array('id' => $x['id'], 'name' => $x['name'], 'address' => $x['address'], 'city' => $x['city'], 'lat' => $x['lat'], 'lng' => $x['lng'], 'geoPrecision' => $x['geoPrecision']); }, TJ_Directory::venues()); usort($v, $by);
    return array('organizers' => $o, 'venues' => $v);
  }
  /** Saved organizer details shown on the event page (logo, name, short description, contact). */
  private static function organizer_profiles($ev) {
    $all = TJ_Directory::organizers(); $out = array();
    foreach (TJ_Directory::event_organizers($ev) as $n) {
      $o = TJ_Directory::find_org($all, $n); $o = $o ? $o : array();
      $out[] = array('id' => (string) self::g($o, 'id', ''), 'name' => $n, 'logoUrl' => (string) self::g($o, 'logoUrl', ''), 'description' => (string) self::g($o, 'description', ''), 'email' => (string) self::g($o, 'email', ''), 'phone' => (string) self::g($o, 'phone', ''), 'website' => (string) self::g($o, 'website', ''), 'socials' => (object) (is_array(self::g($o, 'socials')) ? $o['socials'] : array()));
    }
    return $out;
  }
  private static function clean_logo_url($v) {
    $s = is_scalar($v) ? trim((string) $v) : '';
    if ($s === '') return '';
    if (strlen($s) > 500 || !(preg_match('~^https?://\S+$~i', $s) || preg_match('~^/[\w./-]+$~', $s))) self::fail(400, 'Please upload the logo again');
    return esc_url_raw($s);
  }
  /** A visitor contacts one of an event's organizers: emailed to the organizer, Reply-To = the visitor. */
  public static function r_contact_organizer($c) {
    $ev = TJ_Store::get_event($c['params']['id']);
    if (!$ev || $ev['status'] !== 'published') self::fail(404, 'Event not found');
    $b = $c['body'];
    if (trim((string) self::g($b, 'website', '')) !== '') return array('ok' => true);   // spam bot filled the hidden field
    self::rate_limit('contactOrg', 5, 15 * MINUTE_IN_SECONDS);
    $F = TJ_Forms::check('contactOrganizer', $b);
    $name = $F['shown']('name') ? self::str(self::g($b, 'name'), $F['label']('name'), 100, $F['need']('name')) : '';
    $email = strtolower(self::str(self::g($b, 'email'), $F['label']('email'), 160, true));
    if (!is_email($email)) self::fail(400, 'Enter a valid email address');
    $phone = $F['shown']('phone') ? self::str(self::g($b, 'phone'), $F['label']('phone'), 30, $F['need']('phone')) : '';
    $raw = self::g($b, 'message');
    $message = is_scalar($raw) ? trim(sanitize_textarea_field((string) $raw)) : '';
    if ($message === '') self::fail(400, $F['label']('message') . ' is required');
    if ((function_exists('mb_strlen') ? mb_strlen($message) : strlen($message)) > 2000) self::fail(400, 'Message must be 2000 characters or less');
    if ((function_exists('mb_strlen') ? mb_strlen($message) : strlen($message)) < 5) self::fail(400, 'Please write a little more in your message');
    $list = self::organizer_profiles($ev);
    if (!$list) self::fail(404, 'Organizer not found');
    $o = $list[max(0, min(count($list) - 1, (int) self::g($b, 'o', 0)))];
    $owner = TJ_Store::user_by_id($ev['organizerId']);
    $to = $o['email'] !== '' ? $o['email'] : ($owner ? $owner['email'] : '');
    if (!$to) self::fail(400, "This organizer can't be contacted online yet.");
    $h = function ($s) { return esc_html($s); };
    $who = $name !== '' ? $name : $email;
    $rows = array();
    if ($name !== '') $rows[] = array('From', $h($name));
    $rows[] = array('Email', '<a href="mailto:' . esc_attr($email) . '">' . $h($email) . '</a>');
    if ($phone !== '') $rows[] = array('Phone', $h($phone));
    foreach ($F['extras'] as $x) $rows[] = array($h($x[0]), $h($x[1]));
    $rows[] = array('Event', '<strong>' . $h($ev['title']) . '</strong>');
    TJ_Notify::mail($to, 'Question about ' . $ev['title'] . ' from ' . $who, array(
      'tag' => 'organizer.contact', 'heading' => 'New message about your event',
      'preheader' => $who . ' sent you a message about ' . $ev['title'] . '.',
      'body' => '<p>Someone on TicketJunkies.com sent a message to <strong>' . $h($o['name']) . '</strong>. Reply to this email to answer them directly.</p>'
        . TJ_Notify::detail_table($rows)
        . '<p style="margin-top:16px;white-space:pre-wrap;padding:14px;border-radius:10px;background:#f2f4f8">' . $h($message) . '</p>',
      'cta' => array('label' => 'View event', 'url' => class_exists('TJ_Permalinks') ? TJ_Permalinks::url($ev) : home_url('/')),
      'footerNote' => 'Sent with the Contact organizer form on TicketJunkies.com.',
      'replyTo' => $name !== '' ? str_replace(array('<', '>', '"', ',', "\r", "\n"), '', $name) . ' <' . $email . '>' : $email,
    ));
    return array('ok' => true);
  }
  // ---------- v3.0.5: organizers see and edit their own organizer / promoter details ----------
  private static function org_profile_view($o, $u) {
    return array('id' => $o ? $o['id'] : null, 'name' => $o ? $o['name'] : ($u['organization'] ? $u['organization'] : $u['name']), 'email' => $o ? (string) self::g($o, 'email', '') : $u['email'],
      'phone' => $o ? (string) self::g($o, 'phone', '') : ($u['phone'] ? $u['phone'] : ''), 'website' => $o ? (string) self::g($o, 'website', '') : '', 'logoUrl' => $o ? (string) self::g($o, 'logoUrl', '') : '', 'description' => $o ? (string) self::g($o, 'description', '') : '',
      'socials' => (object) ($o && is_array(self::g($o, 'socials')) ? $o['socials'] : array()));
  }
  /** v3.0.8: organizer social handles (same five networks as venue pages). */
  private static function org_socials($in) {
    $in = is_object($in) ? (array) $in : (is_array($in) ? $in : array()); $out = array();
    foreach (self::$VENUE_SOCIALS as $k) {
      $v = self::str(self::g($in, $k), 'Social handle', 200);
      if ($v === '') continue;
      if (preg_match('~[\s"\'<>]~', $v)) self::fail(400, 'Social handles and links cannot contain spaces');
      $out[$k] = $v;
    }
    return $out;
  }
  public static function r_org_profile($c) {
    $u = self::require_organizer();
    TJ_Directory::organizers();
    $o = TJ_Directory::for_user($u, $u['role'] === 'organizer');
    return array('profile' => self::org_profile_view($o, $u));
  }
  public static function r_org_profile_save($c) {
    $u = self::require_organizer();
    TJ_Directory::organizers();
    $o = TJ_Directory::for_user($u, true);
    if (!$o) self::fail(409, 'Another organizer already uses the name "' . ($u['organization'] ? $u['organization'] : $u['name']) . '". Ask the admin to link it to your account.');
    $b = is_array($c['body']) ? $c['body'] : array();
    $in = array('name' => self::g($b, 'name'), 'email' => self::g($b, 'email'), 'phone' => self::g($b, 'phone'), 'website' => self::g($b, 'website'), 'logoUrl' => self::g($b, 'logoUrl'), 'description' => self::g($b, 'description'));
    $data = self::organizer_input($in);
    $all = TJ_Directory::organizers(); $i = -1;
    foreach ($all as $k => $x) if ($x['id'] === $o['id']) $i = $k;
    if ($i < 0) self::fail(404, 'Organizer not found');
    foreach ($all as $k => $x) if ($k !== $i && TJ_Directory::norm($x['name']) === TJ_Directory::norm($data['name'])) self::fail(409, 'Another organizer already has this name');
    $old = $all[$i]['name'];
    foreach (array('name', 'email', 'phone', 'website', 'logoUrl', 'description') as $k) $all[$i][$k] = $data[$k];
    if (self::has($b, 'socials')) $all[$i]['socials'] = self::org_socials($b['socials']);
    $all[$i]['userId'] = (int) $u['id']; $all[$i]['updatedAt'] = TJ_Store::now_iso();
    TJ_Directory::save_organizers($all);
    $n = $old !== $all[$i]['name'] ? TJ_Directory::rename_on_events('organizer', $old, $all[$i]) : 0;
    update_user_meta($u['id'], 'tj_organization', $all[$i]['name']);
    clean_user_cache($u['id']); TJ_Store::flush_users();
    self::bump_cache();
    return array('profile' => self::org_profile_view($all[$i], $u), 'eventsUpdated' => $n, 'user' => self::public_user(TJ_Store::user_by_id($u['id'])));
  }
  /** Organizers and admins add a new organizer, with all of its details, from the create event form. */
  public static function r_organizer_create($c) {
    $user = self::require_organizer();
    $b = $c['body'];
    $F = TJ_Forms::check('newOrganizer', $b);
    $first = self::str(self::g($b, 'firstName'), $F['label']('firstName'), 50, true);
    $last = self::str(self::g($b, 'lastName'), $F['label']('lastName'), 50, true);
    $rawPhone = $F['shown']('phone') ? self::str(self::g($b, 'phone'), $F['label']('phone'), 30, $F['need']('phone')) : '';
    $phone = $rawPhone !== '' ? TJ_Notify::normalize_phone($rawPhone) : '';
    if ($rawPhone !== '' && !$phone) self::fail(400, 'Enter a valid phone number');
    $email = $F['shown']('email') ? strtolower(self::str(self::g($b, 'email'), $F['label']('email'), 160, $F['need']('email'))) : '';
    if ($email !== '' && !is_email($email)) self::fail(400, 'Enter a valid email address');
    $logo = $F['shown']('logoUrl') ? self::clean_logo_url(self::g($b, 'logoUrl')) : '';
    if ($logo === '' && $F['need']('logoUrl')) self::fail(400, 'Upload the organizer ' . strtolower($F['label']('logoUrl')));
    $desc = $F['shown']('description') ? self::str(self::g($b, 'description'), $F['label']('description'), 600, $F['need']('description')) : '';
    $name = preg_replace('/\s+/', ' ', $first . ' ' . $last);
    $all = TJ_Directory::organizers();
    if (TJ_Directory::find_org($all, $name)) self::fail(409, 'An organizer named "' . $name . '" already exists. Pick it from the list instead.');
    $o = array('id' => TJ_Store::new_id('org'), 'name' => $name, 'firstName' => $first, 'lastName' => $last, 'email' => $email, 'phone' => $phone, 'website' => '', 'notes' => '',
      'logoUrl' => $logo, 'description' => $desc, 'extra' => $F['extras'], 'userId' => null, 'createdById' => $user['id'], 'createdAt' => TJ_Store::now_iso());
    $all[] = $o; TJ_Directory::save_organizers($all);
    return array('organizer' => array('id' => $o['id'], 'name' => $o['name']));
  }
  private static function organizer_view($o) {
    $evs = array(); $now = self::now_ms();
    foreach (TJ_Store::events() as $e) foreach (TJ_Directory::event_organizers($e) as $n) if (TJ_Directory::norm($n) === TJ_Directory::norm($o['name'])) { $evs[] = $e; break; }
    $up = 0; $sold = 0;
    foreach ($evs as $e) { if ($e['status'] === 'published' && TJ_Store::ts_ms($e['endsAt']) > $now) $up++; foreach ($e['tiers'] as $t) $sold += $t['sold'] - (int) self::g($t, 'comped', 0); }
    $acct = !empty($o['userId']) ? TJ_Store::user_by_id($o['userId']) : null;
    return array_merge($o, array('account' => $acct ? array('id' => $acct['id'], 'name' => $acct['name'], 'email' => $acct['email']) : null, 'events' => count($evs), 'upcoming' => $up, 'ticketsSold' => $sold));
  }
  private static function venue_view($v) {
    $n = 0; $up = 0; $now = self::now_ms();
    foreach (TJ_Store::events() as $e) foreach (TJ_Directory::event_venue_names($e) as $x) if (TJ_Directory::norm($x) === TJ_Directory::norm($v['name'])) { $n++; if ($e['status'] === 'published' && TJ_Store::ts_ms($e['endsAt']) > $now) $up++; break; }
    return array_merge($v, array('events' => $n, 'upcoming' => $up, 'socials' => (object) (array) self::g($v, 'socials', array()), 'listed' => !(isset($v['listed']) && $v['listed'] === false)));
  }
  private static function organizer_input($b) {
    $name = self::str(self::g($b, 'name'), 'Organizer name', 100, true);
    $email = strtolower(self::str(self::g($b, 'email'), 'Email', 160));
    if ($email !== '' && !is_email($email)) self::fail(400, 'Enter a valid email address');
    $phone = self::g($b, 'phone') ? TJ_Notify::normalize_phone($b['phone']) : '';
    if ($phone === null) self::fail(400, 'Enter a valid phone number');
    $website = self::str(self::g($b, 'website'), 'Website', 200);
    $notes = self::str(self::g($b, 'notes'), 'Notes', 1000);
    $logo = self::clean_logo_url(self::g($b, 'logoUrl'));
    $desc = self::str(self::g($b, 'description'), 'Description', 600);
    $uid = self::g($b, 'userId') ? (int) $b['userId'] : null;
    if ($uid && !TJ_Store::user_by_id($uid)) self::fail(400, 'Linked account not found');
    return array('name' => $name, 'email' => $email, 'phone' => $phone ? $phone : '', 'website' => $website, 'notes' => $notes, 'logoUrl' => $logo, 'description' => $desc, 'userId' => $uid);
  }
  private static function venue_input($b) {
    $name = self::str(self::g($b, 'name'), 'Venue name', 120, true);
    $address = self::str(self::g($b, 'address'), 'Address', 200);
    $city = self::str(self::g($b, 'city'), 'City', 80, true);
    $phone = self::g($b, 'phone') ? TJ_Notify::normalize_phone($b['phone']) : '';
    if ($phone === null) self::fail(400, 'Enter a valid phone number');
    $cap = self::g($b, 'capacity');
    $capacity = ($cap === '' || $cap === null) ? null : (is_numeric($cap) ? (int) $cap : -1);
    if ($capacity !== null && ($capacity < 1 || $capacity > 1000000 || (string) $capacity !== (string) $cap && !is_int($cap))) self::fail(400, 'Capacity must be a whole number');
    $notes = self::str(self::g($b, 'notes'), 'Notes', 1000);
    return array_merge(array('name' => $name, 'address' => $address, 'city' => $city, 'phone' => $phone ? $phone : '', 'capacity' => $capacity, 'notes' => $notes), self::venue_extras($b));
  }
  private static function locate_venue($v) {
    if (TJ_Geo::valid_lat_lng($v['lat'], $v['lng'])) return $v;
    $s = self::settings();
    $hit = TJ_Geo::geocode_place(array('venue' => $v['name'], 'address' => $v['address'], 'city' => $v['city'], 'country' => $s['maps']['country']), microtime(true) + 8);
    if ($hit) { $v['lat'] = $hit['lat']; $v['lng'] = $hit['lng']; $v['geoPrecision'] = $hit['precision']; }
    return $v;
  }
  // ---------- v3.0.8: Organizer carousel (home page) + public organizer page (#/org/<id>) ----------
  private static function orgcar_cfg() {
    // v3.0.32: every organizer shows by default (new ones appear before their first event); a saved "upcoming only" is switched over once
    $d = array('on' => true, 'title' => '🎤 Our Organizers', 'speed' => 'normal', 'show' => 'all', 'logosOnly' => false, 'max' => 20);
    $s = get_option('tj_org_carousel', array());
    if (is_array($s) && $s && empty($s['v332'])) { if (($s['show'] ?? '') === 'upcoming') $s['show'] = 'all'; $s['v332'] = true; update_option('tj_org_carousel', $s, false); self::bump_cache(); }
    return array_merge($d, is_array($s) ? $s : array());
  }
  private static function org_events_of($o) {
    $out = array();
    foreach (TJ_Store::events() as $e) { if ($e['status'] !== 'published') continue; foreach (TJ_Directory::event_organizers($e) as $n) if (TJ_Directory::norm($n) === TJ_Directory::norm($o['name'])) { $out[] = $e; break; } }
    return $out;
  }
  public static function r_org_carousel($c) {
    $cfg = self::orgcar_cfg();
    if (empty($cfg['on'])) return array('cfg' => array('on' => false), 'organizers' => array());
    $now = self::now_ms(); $list = array();
    foreach (TJ_Directory::organizers() as $o) {
      if (!empty($o['carouselHidden'])) continue;
      $evs = self::org_events_of($o); $next = null; $up = 0;
      foreach ($evs as $e) if (TJ_Store::ts_ms($e['endsAt']) > $now) { $up++; if ($next === null || TJ_Store::ts_ms($e['startsAt']) < TJ_Store::ts_ms($next)) $next = $e['startsAt']; }
      if ($cfg['show'] === 'upcoming' && !$up) continue;
      if ($cfg['show'] === 'any' && !$evs) continue;
      $logo = (string) self::g($o, 'logoUrl', '');
      if (!empty($cfg['logosOnly']) && $logo === '') continue;
      $d = (string) self::g($o, 'description', '');
      $list[] = array('id' => $o['id'], 'name' => $o['name'], 'logoUrl' => $logo, 'description' => function_exists('mb_substr') ? mb_substr($d, 0, 180) : substr($d, 0, 180), 'upcoming' => $up, 'events' => count($evs), 'next' => $next);
    }
    usort($list, function ($a, $b) {
      if ($a['upcoming'] !== $b['upcoming']) return $b['upcoming'] - $a['upcoming'];
      if ($a['next'] && $b['next'] && $a['next'] !== $b['next']) return TJ_Store::ts_ms($a['next']) <=> TJ_Store::ts_ms($b['next']);
      return strcasecmp($a['name'], $b['name']);
    });
    return array('cfg' => array('on' => true, 'title' => $cfg['title'], 'speed' => $cfg['speed']), 'organizers' => array_slice($list, 0, (int) $cfg['max']));
  }
  public static function r_org_public($c) {
    $o = null; foreach (TJ_Directory::organizers() as $x) if ($x['id'] === $c['params']['id']) $o = $x;
    if (!$o) self::fail(404, 'Organizer not found');
    $viewer = self::current_user(); $now = self::now_ms();
    $up = array(); $past = array();
    foreach (self::org_events_of($o) as $e) { if (TJ_Store::ts_ms($e['endsAt']) > $now) $up[] = $e; else $past[] = $e; }
    usort($up, function ($a, $b) { return TJ_Store::ts_ms($a['startsAt']) <=> TJ_Store::ts_ms($b['startsAt']); });
    usort($past, function ($a, $b) { return TJ_Store::ts_ms($b['startsAt']) <=> TJ_Store::ts_ms($a['startsAt']); });
    $pout = array();
    foreach (array_slice($past, 0, 60) as $e) {
      $pout[] = array('id' => $e['id'], 'url' => class_exists('TJ_Permalinks') ? TJ_Permalinks::url($e) : '', 'title' => $e['title'], 'category' => $e['category'], 'description' => $e['description'],
        'startsAt' => $e['startsAt'], 'endsAt' => $e['endsAt'], 'venue' => $e['venue'], 'city' => $e['city'], 'imageUrl' => (string) self::g($e, 'imageUrl', ''),
        'sessionLabel' => (string) self::g($e, 'sessionLabel', ''), 'organizers' => array_values(array_filter(TJ_Directory::event_organizers($e))));
    }
    return array('organizer' => array('id' => $o['id'], 'name' => $o['name'], 'logoUrl' => (string) self::g($o, 'logoUrl', ''), 'description' => (string) self::g($o, 'description', ''), 'website' => (string) self::g($o, 'website', ''),
      'email' => (string) self::g($o, 'email', ''), 'phone' => (string) self::g($o, 'phone', ''), 'socials' => (object) (is_array(self::g($o, 'socials')) ? $o['socials'] : array())),
      'upcoming' => array_map(function ($e) use ($viewer) { return self::public_event($e, $viewer); }, $up), 'past' => $pout);
  }
  public static function r_admin_orgcar_get($c) { self::require_admin(); return array('cfg' => self::orgcar_cfg()); }
  public static function r_admin_orgcar_put($c) {
    self::require_admin();
    $b = is_array($c['body']) ? $c['body'] : array(); $cfg = self::orgcar_cfg();
    if (self::has($b, 'on')) $cfg['on'] = (bool) $b['on'];
    if (self::has($b, 'title')) { $t = self::str($b['title'], 'Title', 80); $cfg['title'] = $t !== '' ? $t : '🎤 Our Organizers'; }
    if (self::has($b, 'speed')) $cfg['speed'] = in_array($b['speed'], array('slow', 'normal', 'fast'), true) ? $b['speed'] : 'normal';
    if (self::has($b, 'show')) $cfg['show'] = in_array($b['show'], array('upcoming', 'any', 'all'), true) ? $b['show'] : 'all';
    $cfg['v332'] = true;
    if (self::has($b, 'logosOnly')) $cfg['logosOnly'] = (bool) $b['logosOnly'];
    if (self::has($b, 'max')) { $m = (int) round((float) $b['max']); if ($m < 3 || $m > 60) self::fail(400, 'Show between 3 and 60 organizers'); $cfg['max'] = $m; }
    update_option('tj_org_carousel', $cfg, false);
    self::bump_cache();
    return array('cfg' => $cfg);
  }
  public static function r_admin_org_carousel_toggle($c) {
    self::require_admin();
    $all = TJ_Directory::organizers(); $i = -1;
    foreach ($all as $k => $x) if ($x['id'] === $c['params']['id']) $i = $k;
    if ($i < 0) self::fail(404, 'Organizer not found');
    $all[$i]['carouselHidden'] = empty($c['body']['show']);
    TJ_Directory::save_organizers($all);
    self::bump_cache();
    return array('ok' => true, 'carouselHidden' => $all[$i]['carouselHidden']);
  }
  public static function r_admin_organizers($c) {
    self::require_admin();
    $q = TJ_Directory::norm(self::q($c, 'q'));
    $list = array();
    foreach (TJ_Directory::organizers() as $o) { if ($q !== '' && strpos(TJ_Directory::norm($o['name'] . ' ' . $o['email'] . ' ' . $o['phone'] . ' ' . $o['website']), $q) === false) continue; $list[] = self::organizer_view($o); }
    usort($list, function ($a, $b) { return strcasecmp($a['name'], $b['name']); });
    $accounts = array();
    foreach (TJ_Store::users() as $u) if ($u['role'] === 'organizer' || $u['role'] === 'admin') $accounts[] = array('id' => $u['id'], 'name' => $u['name'], 'email' => $u['email'], 'organization' => $u['organization']);
    return array('organizers' => $list, 'accounts' => $accounts);
  }
  public static function r_admin_organizer_create($c) {
    $admin = self::require_admin();
    $data = self::organizer_input($c['body']);
    $all = TJ_Directory::organizers();
    if (TJ_Directory::find_org($all, $data['name'])) self::fail(409, 'An organizer with this name already exists');
    $o = array_merge(array('id' => TJ_Store::new_id('org')), $data, array('createdById' => $admin['id'], 'createdAt' => TJ_Store::now_iso()));
    $all[] = $o; TJ_Directory::save_organizers($all);
    return array('organizer' => self::organizer_view($o));
  }
  public static function r_admin_organizer_update($c) {
    self::require_admin();
    $all = TJ_Directory::organizers(); $i = -1;
    foreach ($all as $k => $x) if ($x['id'] === $c['params']['id']) $i = $k;
    if ($i < 0) self::fail(404, 'Organizer not found');
    $data = self::organizer_input(array_merge($all[$i], is_array($c['body']) ? $c['body'] : array()));
    foreach ($all as $k => $x) if ($k !== $i && TJ_Directory::norm($x['name']) === TJ_Directory::norm($data['name'])) self::fail(409, 'Another organizer already has this name');
    $old = $all[$i]['name'];
    $all[$i] = array_merge($all[$i], $data, array('updatedAt' => TJ_Store::now_iso()));
    TJ_Directory::save_organizers($all);
    $n = $old !== $all[$i]['name'] ? TJ_Directory::rename_on_events('organizer', $old, $all[$i]) : 0;
    return array('organizer' => self::organizer_view($all[$i]), 'eventsUpdated' => $n);
  }
  public static function r_admin_organizer_delete($c) {
    $admin = self::require_admin();
    $all = TJ_Directory::organizers(); $keep = array(); $found = null;
    foreach ($all as $x) { if ($x['id'] === $c['params']['id']) { $found = $x; continue; } $keep[] = $x; }
    if (!$found) self::fail(404, 'Organizer not found');
    // v3.0.14: an organizer profile linked to a login account is deleted together with that account
    $acct = !empty($found['userId']) ? TJ_Store::user_by_id((int) $found['userId']) : null;
    if ($acct && $acct['role'] !== 'admin' && $acct['role'] !== 'deleted') { $r = self::delete_account($acct, $admin, (int) self::q($c, 'moveTo')); return array('ok' => true, 'accountDeleted' => true, 'archived' => true, 'eventsWithSales' => $r['eventsWithSales'], 'eventsTakenOffline' => $r['eventsTakenOffline'], 'movedTo' => $r['movedTo'], 'moved' => $r['moved']); }
    TJ_Directory::save_organizers($keep);
    return array('ok' => true, 'accountDeleted' => false);
  }
  public static function r_admin_venues($c) {
    self::require_admin();
    $q = TJ_Directory::norm(self::q($c, 'q'));
    $list = array();
    foreach (TJ_Directory::venues() as $v) { if ($q !== '' && strpos(TJ_Directory::norm($v['name'] . ' ' . $v['address'] . ' ' . $v['city']), $q) === false) continue; $list[] = self::venue_view($v); }
    usort($list, function ($a, $b) { return strcasecmp($a['name'], $b['name']); });
    return array('venues' => $list);
  }
  public static function r_admin_venue_create($c) {
    $admin = self::require_admin();
    $b = is_array($c['body']) ? $c['body'] : array();
    $data = self::venue_input($b);
    $all = TJ_Directory::venues();
    foreach ($all as $x) if (TJ_Directory::norm($x['name']) === TJ_Directory::norm($data['name']) && TJ_Directory::norm($x['city']) === TJ_Directory::norm($data['city'])) self::fail(409, 'This venue is already saved');
    $v = array_merge(array('id' => TJ_Store::new_id('ven')), $data, array('lat' => null, 'lng' => null, 'geoPrecision' => null, 'createdById' => $admin['id'], 'createdAt' => TJ_Store::now_iso()));
    $lat = self::g($b, 'lat'); $lng = self::g($b, 'lng');
    if ($lat !== null && $lng !== null && is_numeric($lat) && is_numeric($lng) && TJ_Geo::valid_lat_lng((float) $lat, (float) $lng)) { $v['lat'] = (float) $lat; $v['lng'] = (float) $lng; $v['geoPrecision'] = 'pin'; }
    else $v = self::locate_venue($v);
    $all[] = $v; TJ_Directory::save_venues($all);
    return array('venue' => self::venue_view($v));
  }
  public static function r_admin_venue_update($c) {
    self::require_admin();
    $b = is_array($c['body']) ? $c['body'] : array();
    $all = TJ_Directory::venues(); $i = -1;
    foreach ($all as $k => $x) if ($x['id'] === $c['params']['id']) $i = $k;
    if ($i < 0) self::fail(404, 'Venue not found');
    $data = self::venue_input(array_merge($all[$i], $b));
    foreach ($all as $k => $x) if ($k !== $i && TJ_Directory::norm($x['name']) === TJ_Directory::norm($data['name']) && TJ_Directory::norm($x['city']) === TJ_Directory::norm($data['city'])) self::fail(409, 'Another saved venue already has this name and city');
    $old = $all[$i]['name'];
    $moved = TJ_Directory::norm($data['address']) !== TJ_Directory::norm($all[$i]['address']) || TJ_Directory::norm($data['city']) !== TJ_Directory::norm($all[$i]['city']);
    $v = array_merge($all[$i], $data, array('updatedAt' => TJ_Store::now_iso()));
    $lat = self::g($b, 'lat'); $lng = self::g($b, 'lng');
    if ($lat !== null && $lng !== null && is_numeric($lat) && is_numeric($lng) && TJ_Geo::valid_lat_lng((float) $lat, (float) $lng)) { $v['lat'] = (float) $lat; $v['lng'] = (float) $lng; $v['geoPrecision'] = 'pin'; }
    elseif ($moved) { $v['lat'] = null; $v['lng'] = null; $v['geoPrecision'] = null; $v = self::locate_venue($v); }
    $all[$i] = $v; TJ_Directory::save_venues($all);
    $n = TJ_Directory::rename_on_events('venue', $old, $v);
    return array('venue' => self::venue_view($v), 'eventsUpdated' => $n);
  }
  public static function r_admin_venue_delete($c) {
    self::require_admin();
    $all = TJ_Directory::venues(); $keep = array(); $found = false;
    foreach ($all as $x) { if ($x['id'] === $c['params']['id']) { $found = true; continue; } $keep[] = $x; }
    if (!$found) self::fail(404, 'Venue not found');
    TJ_Directory::save_venues($keep);
    return array('ok' => true);
  }

  public static function r_admin_events($c) {
    self::require_admin();
    $q = strtolower(trim((string) self::q($c, 'q')));
    $status = (string) self::q($c, 'status');
    $list = array();
    foreach (TJ_Store::events() as $e) {
      if ($status === 'featured') { if (empty($e['featured'])) continue; }
      elseif ($status !== '' && $e['status'] !== $status) continue;
      if ($q !== '') {
        $p = TJ_Store::user_by_id($e['organizerId']);
        $hay = strtolower(implode(' ', array($e['title'], implode(' ', TJ_Directory::event_venue_names($e)), $e['city'], $e['category'], isset($e['organizerName']) ? $e['organizerName'] : '', $p ? $p['name'] : '', $p ? $p['email'] : '', $p ? $p['organization'] : '')));
        if (strpos($hay, $q) === false) continue;
      }
      $list[] = $e;
    }
    self::sort_starts($list, true);
    return array('events' => array_map(array(__CLASS__, 'admin_event'), $list));
  }

  public static function r_admin_orders($c) {
    self::require_admin();
    $q = strtolower(trim((string) self::q($c, 'q')));
    $status = (string) self::q($c, 'status');
    $list = array();
    foreach (TJ_Store::orders() as $o) {
      if ($status !== '' && $o['status'] !== $status) continue;
      if ($q !== '') {
        $ev = TJ_Store::get_event($o['eventId']);
        $parts = array($o['id'], $o['buyerName'], $o['buyerEmail'], $ev ? $ev['title'] : '');
        foreach ($o['tickets'] as $t) $parts[] = $t['code'];
        if (strpos(strtolower(implode(' ', $parts)), $q) === false) continue;
      }
      $list[] = $o;
    }
    self::sort_desc_created($list);
    return array('orders' => array_map(array(__CLASS__, 'admin_order'), $list));
  }

  public static function r_admin_refund($c) {
    $admin = self::require_admin();
    $o = TJ_Store::get_order($c['params']['id']);
    if (!$o) self::fail(404, 'Order not found');
    if ($o['status'] === 'refunded') self::fail(409, 'This order was already refunded');
    // Paid through WooCommerce: refund the money through the store's payment gateway first.
    if (empty($o['test']) && !empty($o['wcOrderId']) && (float) $o['total'] > 0) {
      if (!class_exists('TJ_Woo') || !TJ_Woo::active()) self::fail(503, 'WooCommerce is not active, so this payment cannot be refunded from here. Refund it in your payment provider, then try again.');
      $err = TJ_Woo::refund_payment($o);
      if ($err) self::fail(502, $err);
      $o = TJ_Store::get_order($o['id']);
      if ($o['status'] === 'refunded') return array('order' => self::admin_order($o));
    }
    $o = self::mark_refunded($o, $admin['email']);
    return array('order' => self::admin_order($o));
  }

  // ---------- settings ----------
  private static $SECRET_KEYS = array('resendApiKey', 'twilioToken', 'smtpPass');
  /** Landing pages after log in / log out (empty = the app's default for that account type). */
  public static function landing_view($sec) {
    $out = array();
    foreach (array('admin', 'organizer', 'user', 'scanner') as $r) {
      $row = isset($sec['landing'][$r]) && is_array($sec['landing'][$r]) ? $sec['landing'][$r] : array();
      $out[$r] = array('in' => isset($row['in']) ? (string) $row['in'] : '', 'out' => isset($row['out']) ? (string) $row['out'] : '');
    }
    return $out;
  }
  public static function settings_view() {
    $s = self::settings();
    $n = $s['notifications'];
    foreach (self::$SECRET_KEYS as $k) $n[$k] = !empty($n[$k]) ? '••••' . substr($n[$k], -4) : '';
    $n['mailMethods'] = array('auto', 'resend', 'smtp', 'host'); $n['mailActive'] = TJ_Notify::mail_method();
    $cap = $s['captcha'];
    $cap['secretKey'] = !empty($cap['secretKey']) ? '••••' . substr($cap['secretKey'], -4) : '';
    $cap['testKeys'] = $s['captcha']['siteKey'] === TJ_Store::RECAPTCHA_TEST_SITE;
    return array('feePercent' => $s['feePercent'], 'feeFixed' => $s['feeFixed'], 'notifications' => $n, 'maps' => $s['maps'], 'preloader' => $s['preloader'], 'clock' => $s['clock'], 'slider' => $s['slider'], 'sponsors' => self::sponsor_settings(), 'scanner' => $s['scanner'], 'pages' => $s['pages'], 'campaigns' => class_exists('TJ_Campaigns') ? TJ_Campaigns::settings() : null, 'security' => $s['security'], 'captcha' => $cap,
      'defaultAdminRecipients' => array_map(function ($u) { return $u['email']; }, TJ_Notify::active_admins()));
  }
  public static function r_admin_settings($c) { self::require_admin(); return array('settings' => self::settings_view()); }

  // ---------- Admin → Settings → Event categories ----------
  private static function category_counts() {
    $n = array();
    foreach (TJ_Store::events() as $e) { $k = (string) self::g($e, 'category', ''); $n[$k] = (isset($n[$k]) ? $n[$k] : 0) + 1; }
    return $n;
  }
  private static function categories_out() {
    $n = self::category_counts();
    $out = array();
    foreach (TJ_Store::category_list() as $c) $out[] = array('name' => $c['name'], 'icon' => $c['icon'], 'from' => $c['from'], 'to' => $c['to'], 'count' => isset($n[$c['name']]) ? $n[$c['name']] : 0);
    return $out;
  }
  // How the category buttons look and behave on the site
  public static $CAT_DISPLAY_DEFAULT = array('layout' => 'wrap', 'columns' => 4, 'phoneColumns' => 2, 'align' => 'left', 'style' => 'pill', 'size' => 'md', 'colors' => 'plain',
    'showIcons' => false, 'showCounts' => false, 'showAll' => true, 'allLabel' => 'All', 'hover' => 'outline', 'click' => 'filter', 'toggle' => true, 'arrows' => true,
    'title' => "\u{1F3F7}\u{FE0F} Browse by Category", 'autoScroll' => false, 'scrollSpeed' => 4);
  public static function clean_cat_display($r) {
    $d = self::$CAT_DISPLAY_DEFAULT; $r = is_array($r) ? $r : array();
    $opts = array('layout' => array('wrap', 'row', 'grid', 'stack'), 'align' => array('left', 'center'), 'style' => array('pill', 'tile', 'card', 'bubble'), 'size' => array('sm', 'md', 'lg'),
      'colors' => array('plain', 'category'), 'hover' => array('none', 'outline', 'lift', 'grow', 'glow', 'fill', 'shine', 'bounce'), 'click' => array('filter', 'jump'));
    foreach ($opts as $k => $list) if (isset($r[$k]) && in_array($r[$k], $list, true)) $d[$k] = $r[$k];
    foreach (array('columns' => array(2, 8), 'phoneColumns' => array(1, 4), 'scrollSpeed' => array(1, 10)) as $k => $lim) if (isset($r[$k]) && is_numeric($r[$k])) $d[$k] = (int) min($lim[1], max($lim[0], round((float) $r[$k])));
    foreach (array('showIcons', 'showCounts', 'showAll', 'toggle', 'arrows', 'autoScroll') as $k) if (isset($r[$k]) && is_bool($r[$k])) $d[$k] = $r[$k];
    // title above the buttons ('' = no title)
    if (isset($r['title']) && is_string($r['title'])) { $t = trim(preg_replace('/\s+/u', ' ', preg_replace('/[<>"\x00-\x1f\x7f]/', '', $r['title']))); $d['title'] = function_exists('mb_substr') ? mb_substr($t, 0, 60) : substr($t, 0, 60); }
    if (isset($r['allLabel']) && is_string($r['allLabel'])) { $l = trim(preg_replace('/\s+/u', ' ', str_replace(array('<', '>', '"'), '', $r['allLabel']))); $d['allLabel'] = $l !== '' ? (function_exists('mb_substr') ? mb_substr($l, 0, 24) : substr($l, 0, 24)) : 'All'; }
    return $d;
  }
  public static function cat_display() { $d = get_option('tj_category_display', array()); if (is_string($d) && $d !== '') $d = json_decode($d, true); return self::clean_cat_display($d); }
  private static function live_category_counts() {
    $n = array(); $now = self::now_ms();
    foreach (TJ_Store::events() as $e) {
      if (self::g($e, 'status') !== 'published' || !(TJ_Store::ts_ms($e['endsAt']) > $now)) continue;
      $k = (string) self::g($e, 'category', ''); $n[$k] = (isset($n[$k]) ? $n[$k] : 0) + 1;
    }
    return $n;
  }
  public static function r_admin_categories($c) { self::require_admin(); return array('categories' => self::categories_out(), 'display' => self::cat_display()); }
  public static function r_admin_categories_put($c) {
    self::require_admin();
    $rows = self::g($c['body'], 'categories');
    if (!is_array($rows) || !wp_is_numeric_array($rows)) self::fail(400, 'Categories are missing');
    if (count($rows) < 1) self::fail(400, 'Keep at least one category');
    if (count($rows) > 40) self::fail(400, 'You can have up to 40 categories');
    $cur = TJ_Store::category_names();
    $seen = array(); $renames = array(); $used = array(); $list = array();
    $len = function ($v) { return function_exists('mb_strlen') ? mb_strlen($v) : strlen($v); };
    foreach (array_values($rows) as $i => $r) {
      $r = is_array($r) ? $r : array();
      $name = trim(preg_replace('/\s+/u', ' ', str_replace(array('<', '>', '"'), '', is_scalar(self::g($r, 'name')) ? (string) $r['name'] : '')));
      if ($name === '') self::fail(400, 'Category #' . ($i + 1) . ' needs a name');
      if ($len($name) > 40) self::fail(400, '"' . (function_exists('mb_substr') ? mb_substr($name, 0, 40) : substr($name, 0, 40)) . '…" is too long. Category names can be up to 40 characters.');
      $low = function_exists('mb_strtolower') ? mb_strtolower($name) : strtolower($name);
      if (isset($seen[$low])) self::fail(400, '"' . $name . '" is in the list twice');
      $seen[$low] = true;
      $icon = preg_replace('/[<>"\'&\s]/u', '', is_scalar(self::g($r, 'icon')) ? (string) $r['icon'] : '');
      $icon = function_exists('mb_substr') ? mb_substr($icon, 0, 16) : substr($icon, 0, 16);
      $hex = function ($v, $d) { return is_string($v) && preg_match('/^#[0-9a-f]{6}$/i', $v) ? strtolower($v) : $d; };
      $was = is_string(self::g($r, 'was')) && in_array($r['was'], $cur, true) ? $r['was'] : '';
      if ($was !== '') {
        if (isset($used[$was])) self::fail(400, '"' . $was . '" can only be changed once');
        $used[$was] = true;
        if ($was !== $name) $renames[$name] = $was;
      }
      $list[] = array('name' => $name, 'icon' => $icon !== '' ? $icon : '🎟️', 'from' => $hex(self::g($r, 'from'), '#376eb8'), 'to' => $hex(self::g($r, 'to'), '#84d65f'), 'was' => $was);
    }
    // a category that is taken away (not kept or renamed) must have no events
    $kept = array();
    foreach ($list as $x) $kept[$x['was'] !== '' ? $x['was'] : $x['name']] = true;
    $counts = self::category_counts();
    foreach ($cur as $old) {
      if (isset($kept[$old]) || empty($counts[$old])) continue;
      $n = $counts[$old];
      self::fail(400, '"' . $old . '" is used by ' . $n . ' event' . ($n === 1 ? '' : 's') . '. Move ' . ($n === 1 ? 'it' : 'them') . ' to another category first, or rename "' . $old . '" instead of deleting it.');
    }
    // save the list first and check it stuck; only then move events to renamed categories
    if (!TJ_Store::save_categories(array_map(function ($x) { unset($x['was']); return $x; }, $list))) {
      self::fail(500, 'The website database did not keep the categories. Please try again; if it keeps happening, purge LiteSpeed Cache (including Object Cache) and try once more.');
    }
    $moved = 0;
    if ($renames) foreach (TJ_Store::events() as $e) {
      $k = (string) self::g($e, 'category', '');
      $to = array_search($k, $renames, true);
      if ($to === false) continue;
      $e['category'] = $to;
      TJ_Store::save_event($e);
      $moved++;
    }
    if (array_key_exists('display', is_array($c['body']) ? $c['body'] : array())) update_option('tj_category_display', wp_json_encode(self::clean_cat_display($c['body']['display'])), false);
    if (method_exists(__CLASS__, 'bump_cache')) self::bump_cache();
    return array('categories' => self::categories_out(), 'moved' => $moved, 'display' => self::cat_display());
  }

  public static function r_admin_settings_put($c) {
    self::require_admin();
    $b = $c['body'];
    $pct = self::numk($b, 'feePercent');
    $fixed = self::numk($b, 'feeFixed');
    if (!self::finite($pct) || $pct < 0 || $pct > 30) self::fail(400, 'Fee percent must be between 0 and 30');
    if (!self::finite($fixed) || $fixed < 0 || $fixed > 20) self::fail(400, 'Fixed fee must be between $0 and $20');
    $s = self::settings();
    $s['feePercent'] = self::round2($pct) / 100;
    $s['feeFixed'] = self::round2($fixed);
    TJ_Store::save_settings($s);
    return array('settings' => self::settings_view());
  }

  /** v3.0.7: Admin → Settings → reCAPTCHA → Test these keys. Asks Google about one ticked box with the typed (or saved) secret key. */
  public static function r_admin_captcha_test($c) {
    self::require_admin();
    $b = is_array($c['body']) ? $c['body'] : array();
    $cap = self::settings()['captcha'];
    $typed = isset($b['secretKey']) && is_string($b['secretKey']) ? trim($b['secretKey']) : '';
    $secret = $typed !== '' && strpos($typed, '••••') !== 0 ? $typed : (string) $cap['secretKey'];
    $token = isset($b['token']) && is_string($b['token']) ? $b['token'] : '';
    if ($secret === '') self::fail(400, 'Type your Secret key first.');
    if ($token === '' || strlen($token) > 4000) self::fail(400, 'Tick "I\'m not a robot" first.');
    $res = wp_remote_post('https://www.google.com/recaptcha/api/siteverify', array('timeout' => 8, 'body' => array('secret' => $secret, 'response' => $token)));
    if (is_wp_error($res)) self::fail(502, 'Could not reach Google to check the keys. Try again in a minute.');
    $r = json_decode(wp_remote_retrieve_body($res), true);
    $codes = is_array($r) && isset($r['error-codes']) ? (array) $r['error-codes'] : array();
    if (!is_array($r) || empty($r['success'])) {
      $why = array(
        'invalid-input-secret' => 'Google says the Secret key is wrong. Copy it again from google.com/recaptcha/admin (the second key, not the Site key).',
        'invalid-input-response' => "The Site key and Secret key don't belong together. Copy both keys from the same reCAPTCHA in google.com/recaptcha/admin.",
        'timeout-or-duplicate' => 'The tick expired. Press Test these keys again.',
        'bad-request' => 'Google could not read the request. Try again.',
      );
      return array('ok' => false, 'codes' => $codes, 'message' => isset($codes[0], $why[$codes[0]]) ? $why[$codes[0]] : 'Google did not accept the keys (' . ($codes ? implode(', ', $codes) : 'no reason given') . ').');
    }
    $saved = !empty($cap['enabled']) && (string) $cap['siteKey'] === (string) (isset($b['siteKey']) ? $b['siteKey'] : '') && (string) $cap['secretKey'] === $secret;
    return array('ok' => true, 'hostname' => isset($r['hostname']) ? (string) $r['hostname'] : '', 'saved' => $saved);
  }
  public static function r_admin_captcha($c) {
    self::require_admin();
    $b = $c['body'];
    $s = self::settings();
    $cap = $s['captcha'];
    if (!empty($b['useTestKeys'])) { $cap['siteKey'] = TJ_Store::RECAPTCHA_TEST_SITE; $cap['secretKey'] = TJ_Store::RECAPTCHA_TEST_SECRET; }
    else {
      if (self::has($b, 'siteKey')) {
        $k = self::str($b['siteKey'], 'Site key', 100);
        if ($k !== '' && !preg_match('/^[\w-]{30,60}$/', $k)) self::fail(400, 'That does not look like a reCAPTCHA site key');
        $cap['siteKey'] = $k;
      }
      $sk = self::g($b, 'secretKey');
      if (is_string($sk) && $sk !== '' && strpos($sk, '••••') !== 0) {
        if (!preg_match('/^[\w-]{30,60}$/', trim($sk))) self::fail(400, 'That does not look like a reCAPTCHA secret key');
        $cap['secretKey'] = trim($sk);
      }
    }
    foreach (array('enabled', 'protectRegister', 'protectCheckout') as $k) if (self::has($b, $k)) $cap[$k] = (bool) $b[$k];
    if (!empty($cap['enabled']) && (empty($cap['siteKey']) || empty($cap['secretKey']))) self::fail(400, 'Enter both the site key and the secret key, or use the test keys');
    $s['captcha'] = $cap;
    TJ_Store::save_settings($s);
    return array('settings' => self::settings_view());
  }

  public static function r_admin_maps($c) {
    self::require_admin();
    $b = $c['body'];
    $s = self::settings();
    $m = $s['maps'];
    if (self::has($b, 'googleMapsKey')) {
      $k = self::str($b['googleMapsKey'], 'Google Maps key', 100);
      if ($k !== '' && !preg_match('/^[\w-]{20,}$/', $k)) self::fail(400, 'That does not look like a Google Maps API key');
      $m['googleMapsKey'] = $k;
    }
    if (self::has($b, 'country')) $m['country'] = self::str($b['country'], 'Country', 60);
    if (self::has($b, 'weatherPlace')) {
      $place = self::str($b['weatherPlace'], 'Weather location', 100, true);
      if ($place !== $m['weatherPlace']) {
        $hit = TJ_Geo::geocode_place(array('city' => $place));
        if (!$hit) self::fail(400, "Couldn't find \"" . $place . "\" — try a city name like \"Nassau, Bahamas\"");
        $m['weatherPlace'] = $place;
        $m['weatherLat'] = round($hit['lat'] * 1e4) / 1e4;
        $m['weatherLng'] = round($hit['lng'] * 1e4) / 1e4;
      }
    }
    $s['maps'] = $m;
    TJ_Store::save_settings($s);
    return array('settings' => self::settings_view());
  }

  // ---------- log in & security ----------
  private static $admin_reset = false;
  public static function security_hooks() {
    // How long people stay logged in (admins can have a shorter time)
    add_filter('auth_cookie_expiration', function ($len, $uid) {
      $s = TJ_Store::settings()['security'];
      $u = TJ_Store::user_by_id($uid);
      $h = ($u && $u['role'] === 'admin') ? $s['adminSessionHours'] : $s['sessionHours'];
      $sec = max(3600, (int) $h * 3600);
      $k = TJ_Rest::login_prefs($uid)['keepHours']; // v3.0.15: the person's own choice, never past the site limit
      return $k ? min($sec, $k * 3600) : $sec;
    }, 20, 2);
    add_filter('allow_password_reset', function ($allow) {
      if (self::$admin_reset) return $allow;
      $s = TJ_Store::settings()['security'];
      return empty($s['allowReset']) ? new WP_Error('no_password_reset', 'Password resets are turned off. Please contact support.') : $allow;
    }, 20);
    add_filter('password_reset_expiration', function () { return max(600, (int) TJ_Store::settings()['security']['resetMinutes'] * 60); });
    add_action('wp_login', function ($login, $user) { update_user_meta($user->ID, 'tj_last_seen', time()); }, 10, 2);
    // Log out after no activity
    add_action('init', function () {
      if (!is_user_logged_in() || wp_doing_cron()) return;
      $uid = get_current_user_id();
      $min = (int) TJ_Store::settings()['security']['idleMinutes'];
      $now = time();
      $last = (int) get_user_meta($uid, 'tj_last_seen', true);
      if ($min > 0 && $last && $now - $last > $min * 60 + 150) { // v3.0.36: small grace; open pages check in while people are active
        wp_logout();
        wp_set_current_user(0);
        return;
      }
      if (!$last || $now - $last > 60) update_user_meta($uid, 'tj_last_seen', $now);
    }, 1);
  }
  public static function check_password($pw, $label = 'Password') {
    $n = (int) self::settings()['security']['minPassword'];
    if (strlen((string) $pw) < $n) self::fail(400, $label . ' must be at least ' . $n . ' characters');
    if (strlen((string) $pw) > 200) self::fail(400, $label . ' is too long');
  }
  public static function r_admin_security($c) {
    self::require_admin();
    $b = $c['body'];
    $s = self::settings();
    $sec = $s['security'];
    $rules = array(
      'sessionHours' => array(1, 2160, 'Pick how long people stay logged in'), 'adminSessionHours' => array(1, 2160, 'Pick how long administrators stay logged in'),
      'idleMinutes' => array(0, 1440, 'Pick an inactivity time'), 'maxAttempts' => array(0, 20, 'Wrong tries must be between 0 (off) and 20'),
      'lockMinutes' => array(1, 1440, 'Lock time must be between 1 minute and 1 day'), 'resetMinutes' => array(10, 1440, 'Reset links must work for between 10 minutes and 1 day'),
      'minPassword' => array(8, 64, 'Minimum password length must be between 8 and 64'),
    );
    foreach ($rules as $k => $r) {
      if (!self::has($b, $k)) continue;
      $n = self::numk($b, $k);
      if (!self::finite($n) || floor($n) != $n || $n < $r[0] || $n > $r[1]) self::fail(400, $r[2]);
      $sec[$k] = (int) $n;
    }
    if (self::has($b, 'allowReset')) $sec['allowReset'] = (bool) $b['allowReset'];
    if (self::has($b, 'landing')) {
      // Landing pages after log in / log out, per account type: an app page (#/…), a site page (/…) or a web address (https://…); empty = default
      $L = is_array($b['landing']) ? $b['landing'] : array();
      $names = array('admin' => 'Administrators', 'organizer' => 'Organizers', 'user' => 'Attendees', 'scanner' => 'Door staff');
      $land = array();
      foreach ($names as $r => $nm) {
        $land[$r] = array();
        foreach (array('in', 'out') as $w) {
          $v = isset($L[$r]) && is_array($L[$r]) && isset($L[$r][$w]) && is_string($L[$r][$w]) ? trim($L[$r][$w]) : '';
          if ($v !== '' && !preg_match('~^(#/|/(?!/)|https?://)[^\s"\'<>\\\\]{0,299}$~', $v)) self::fail(400, $nm . ' ' . ($w === 'in' ? 'after logging in' : 'after logging out') . ': use a page of your site starting with / or a web address starting with https://');
          $land[$r][$w] = $v;
        }
      }
      $sec['landing'] = $land;
    }
    $s['security'] = $sec;
    TJ_Store::save_settings($s);
    return array('settings' => self::settings_view());
  }
  public static function r_admin_logout_everyone($c) {
    $admin = self::require_admin();
    $mine = wp_get_session_token();
    $n = 0;
    foreach (get_users(array('fields' => 'ID')) as $id) {
      $m = WP_Session_Tokens::get_instance((int) $id);
      if ((int) $id === (int) $admin['id']) { if ($mine) $m->destroy_others($mine); continue; }
      if (count($m->get_all())) $n++;
      $m->destroy_all();
    }
    return array('ok' => true, 'count' => $n);
  }
  public static function r_admin_user_send_reset($c) {
    self::require_admin();
    $u = TJ_Store::user_by_id((int) $c['params']['id']);
    if (!$u) self::fail(404, 'User not found');
    if ($u['role'] === 'deleted') self::fail(409, 'This account was deleted');
    if ($u['suspended']) self::fail(400, 'This account is suspended. Make it active first.');
    $wpu = get_userdata($u['id']);
    if (!function_exists('retrieve_password')) self::fail(500, 'Please update WordPress to send reset links');
    self::$admin_reset = true;
    $r = retrieve_password($wpu->user_login);
    self::$admin_reset = false;
    if (is_wp_error($r)) self::fail(500, 'The reset email could not be sent: ' . wp_strip_all_tags($r->get_error_message()));
    $min = (int) self::settings()['security']['resetMinutes'];
    $valid = $min % 1440 === 0 ? ($min / 1440) . ' day' . ($min === 1440 ? '' : 's') : ($min % 60 === 0 ? ($min / 60) . ' hour' . ($min === 60 ? '' : 's') : $min . ' minutes');
    return array('ok' => true, 'email' => $u['email'], 'valid' => $valid);
  }
  public static function r_admin_user_logout($c) {
    $admin = self::require_admin();
    $u = TJ_Store::user_by_id((int) $c['params']['id']);
    if (!$u) self::fail(404, 'User not found');
    $self = (int) $u['id'] === (int) $admin['id'];
    self::kill_sessions($u['id'], $self ? wp_get_session_token() : null);
    return array('ok' => true);
  }

  // ---------- flyer slider (bottom of each event page; Admin → Settings → Flyer slider) ----------
  /** Upcoming published events with a flyer (featured only, or all), soonest first. One slide per event series. */
  public static function slider_slides($cfg, $exclude = '') {
    $now = time() * 1000; $list = array();
    foreach (TJ_Store::events() as $e) {
      if ($e['status'] !== 'published' || TJ_Store::ts_ms($e['endsAt']) <= $now || (string) self::g($e, 'imageUrl', '') === '' || $e['id'] === $exclude) continue;
      if ($cfg['source'] !== 'all' && empty($e['featured'])) continue;
      $list[] = $e;
    }
    usort($list, function ($a, $b) { return TJ_Store::ts_ms($a['startsAt']) <=> TJ_Store::ts_ms($b['startsAt']); });
    $seen = array(); $out = array();
    foreach ($list as $e) {
      $k = self::g($e, 'seriesId') ? $e['seriesId'] : $e['id'];
      if (isset($seen[$k])) continue; $seen[$k] = 1;
      $out[] = array('id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt'], 'venue' => $e['venue'], 'city' => $e['city'], 'imageUrl' => $e['imageUrl'], 'featured' => !empty($e['featured']), 'url' => class_exists('TJ_Permalinks') ? TJ_Permalinks::url($e) : '');
      if (count($out) >= (int) $cfg['limit']) break;
    }
    return $out;
  }
  public static function r_slider($c) {
    $cfg = self::settings()['slider'];
    $src = (string) self::q($c, 'source'); if (in_array($src, array('featured', 'all'), true)) $cfg['source'] = $src;
    $n = self::q($c, 'limit'); if (is_numeric($n) && (int) $n == $n && $n >= 1 && $n <= 30) $cfg['limit'] = (int) $n;
    return array('slides' => self::slider_slides($cfg, (string) self::q($c, 'exclude')));
  }

  // ---------- v3.0.31: Sponsors (event form "Sponsors" section; home page widget under the calendar; Admin → Settings → Sponsors) ----------
  private static function clean_sponsor($x, $n) {
    $at = $n ? 'Sponsor #' . $n . ': ' : '';
    $x = is_object($x) ? (array) $x : (is_array($x) ? $x : array());
    $name = self::str(self::g($x, 'name'), $at . 'Sponsor name', 100);
    $email = strtolower(self::str(self::g($x, 'email'), $at . 'Email', 160));
    if ($email !== '' && !is_email($email)) self::fail(400, $at . 'Enter a valid email address');
    $phone = '';
    $pin = self::g($x, 'phone');
    if (is_scalar($pin) && trim((string) $pin) !== '') { $phone = TJ_Notify::normalize_phone($pin); if (!$phone) self::fail(400, $at . 'Enter a valid phone number'); }
    $website = self::str(self::g($x, 'website'), $at . 'Website', 200);
    if ($website !== '' && !preg_match('~^https?://~i', $website)) $website = 'https://' . $website;
    if ($website !== '' && !preg_match('~^https?://[^\s"\'<>]+\.[^\s"\'<>]+$~i', $website)) self::fail(400, $at . 'Enter a valid website address');
    $desc = self::str(self::g($x, 'description'), $at . 'Description', 300);
    $socials = array();
    $in = self::g($x, 'socials'); $in = is_object($in) ? (array) $in : (is_array($in) ? $in : array());
    foreach (self::$VENUE_SOCIALS as $k) {
      $v = self::str(self::g($in, $k), $at . 'Social link', 200);
      if ($v === '') continue;
      if (preg_match('~[\s"\'<>]~', $v)) self::fail(400, $at . 'Social handles cannot contain spaces');
      $socials[$k] = $v;
    }
    $logo = self::clean_logo_url(self::g($x, 'logoUrl'));
    if ($name === '' && ($email !== '' || $phone !== '' || $website !== '' || $desc !== '' || $logo !== '' || count($socials))) self::fail(400, $at . 'Enter the sponsor name (or remove that row)');
    if ($name === '') return null;
    $out = array('name' => $name, 'logoUrl' => $logo, 'email' => $email, 'phone' => $phone ? $phone : '', 'website' => $website, 'description' => $desc, 'socials' => $socials ? $socials : (object) array());
    if (!empty($x['dark'])) $out['dark'] = true;
    $sid = self::g($x, 'sid');
    if (is_string($sid) && preg_match('~^spn_\w{1,60}$~', $sid)) $out['sid'] = $sid;
    return $out;
  }
  private static function clean_sponsors($v, $max = 20) {
    if (!is_array($v)) return array();
    if (count($v) > $max) self::fail(400, 'Add up to ' . $max . ' sponsors');
    $out = array(); $i = 0;
    foreach (array_values($v) as $x) { $i++; $sp = self::clean_sponsor($x, $i); if ($sp) $out[] = $sp; }
    return $out;
  }
  private static $SPONSOR_EFFECTS = array('mix', 'fade', 'zoom', 'slide', 'flip', 'blur');
  /** The 20 starter sponsors (logos ship with the plugin in assets/img/sponsors/); details are filled in later in Admin → Settings → Sponsors. */
  private static function sponsor_seed() {
    $rows = array(
      array('spn_bamboo_shack_express', 'Bamboo Shack Express', 'bamboo-shack-express'),
      array('spn_bahamasair', 'Bahamasair', 'bahamasair'),
      array('spn_co_entertainment', 'CO Entertainment', 'co-entertainment'),
      array('spn_corona', 'Corona', 'corona'),
      array('spn_nassau_cruise_port', 'Nassau Cruise Port', 'nassau-cruise-port'),
      array('spn_discover_joy', 'Discover Joy', 'discover-joy', true),
      array('spn_dj_payne', 'DJ Payne', 'dj-payne'),
      array('spn_elite_conceptz_solutions', 'Elite Conceptz & Solutions', 'elite-conceptz-solutions'),
      array('spn_jimmys_wines_spirits', 'Jimmy\'s Wines & Spirits', 'jimmys-wines-spirits'),
      array('spn_joy_fm', 'Joy FM', 'joy-fm'),
      array('spn_kb_photography', 'KB Photography', 'kb-photography'),
      array('spn_liquor_well', 'Liquor Well', 'liquor-well'),
      array('spn_maritime_express', 'Maritime Express', 'maritime-express'),
      array('spn_nemiroff_vodka', 'Nemiroff Vodka', 'nemiroff-vodka'),
      array('spn_bahamas_red_cross', 'Bahamas Red Cross', 'bahamas-red-cross'),
      array('spn_remy_martin', 'Rémy Martin', 'remy-martin'),
      array('spn_sign_island', 'Sign Island', 'sign-island'),
      array('spn_select_entertainment_ventures', 'Select Entertainment Ventures', 'select-entertainment-ventures'),
      array('spn_sperone', 'Sperone', 'sperone'),
      array('spn_stoli', 'Stoli', 'stoli')
    );
    $out = array();
    foreach ($rows as $r) { $sp = array('id' => $r[0], 'name' => $r[1], 'logoUrl' => '/sponsors/' . $r[2] . '.png', 'email' => '', 'phone' => '', 'website' => '', 'description' => '', 'socials' => (object) array(), 'on' => true); if (!empty($r[3])) $sp['dark'] = true; $out[] = $sp; }
    return $out;
  }
  public static function sponsor_settings() {
    $c = self::settings()['sponsors'];
    if (!isset($c['list']) || !is_array($c['list'])) $c['list'] = self::sponsor_seed();
    return $c;
  }
  /** What visitors get: only the sponsors switched on. */
  public static function sponsors_public() {
    $c = self::sponsor_settings();
    $list = array(); foreach ($c['list'] as $x) if (!isset($x['on']) || $x['on'] !== false) $list[] = $x;
    return array('enabled' => (bool) $c['enabled'], 'seconds' => (float) $c['seconds'], 'perView' => (int) $c['perView'], 'effect' => (string) $c['effect'], 'list' => $list);
  }
  /** v3.0.41: Ticket Scanner settings. "...User" = people scanning tickets may change it on their own phone. */
  public static function r_admin_scanner($c) {
    self::require_admin();
    $b = is_array($c['body']) ? $c['body'] : array();
    $s = self::settings();
    $k = $s['scanner'];
    foreach (array('sound', 'soundUser', 'vibrate', 'vibrateUser', 'torch', 'torchAuto', 'torchUser', 'cameraUser') as $f) if (self::has($b, $f)) $k[$f] = (bool) $b[$f];
    if (self::has($b, 'volume')) { $v = $b['volume']; if (!is_numeric($v) || $v < 0 || $v > 100) self::fail(400, 'Volume must be 0 to 100'); $k['volume'] = (int) round($v); }
    if (self::has($b, 'vibrateStrength')) { if (!in_array($b['vibrateStrength'], array('light', 'normal', 'strong'), true)) self::fail(400, 'Pick a vibration strength'); $k['vibrateStrength'] = $b['vibrateStrength']; }
    if (self::has($b, 'camera')) { if (!in_array($b['camera'], array('back', 'front'), true)) self::fail(400, 'Pick the front or back camera'); $k['camera'] = $b['camera']; }
    $s['scanner'] = $k;
    TJ_Store::save_settings($s);
    return array('settings' => self::settings_view());
  }
  public static function r_admin_sponsors($c) {
    self::require_admin();
    $b = $c['body'];
    $s = self::settings();
    $k = self::sponsor_settings();
    if (self::has($b, 'enabled')) $k['enabled'] = (bool) $b['enabled'];
    if (self::has($b, 'seconds')) { $v = $b['seconds']; if (!is_numeric($v) || $v < 2 || $v > 30) self::fail(400, 'Each group of sponsors can stay on screen for 2 to 30 seconds'); $k['seconds'] = round($v * 2) / 2; }
    if (self::has($b, 'perView')) { $v = $b['perView']; if (!is_numeric($v) || (int) $v != $v || $v < 4 || $v > 8) self::fail(400, 'Show 4 to 8 sponsors at a time'); $k['perView'] = (int) $v; }
    if (self::has($b, 'effect')) { if (!in_array($b['effect'], self::$SPONSOR_EFFECTS, true)) self::fail(400, 'Pick a transition effect'); $k['effect'] = $b['effect']; }
    if (self::has($b, 'list')) {
      if (!is_array($b['list'])) self::fail(400, 'Sponsor list is not valid');
      if (count($b['list']) > 100) self::fail(400, 'Add up to 100 sponsors');
      $list = array(); $seen = array(); $i = 0;
      foreach (array_values($b['list']) as $x) {
        $i++;
        $x = is_object($x) ? (array) $x : (is_array($x) ? $x : null);
        if (!$x) continue;
        $sp = self::clean_sponsor($x, $i); if (!$sp) continue;
        $id = is_string(self::g($x, 'id')) && preg_match('~^spn_\w{1,60}$~', $x['id']) && !isset($seen[$x['id']]) ? $x['id'] : TJ_Store::new_id('spn');
        $seen[$id] = 1;
        unset($sp['dark'], $sp['sid']);
        $row = array_merge(array('id' => $id), $sp, array('on' => self::g($x, 'on') !== false));
        if (!empty($x['dark'])) $row['dark'] = true;
        $list[] = $row;
      }
      $k['list'] = $list;
    }
    $s['sponsors'] = $k;
    TJ_Store::save_settings($s);
    do_action('litespeed_purge_all');
    return array('settings' => self::settings_view());
  }
  public static function r_admin_slider($c) {
    self::require_admin();
    $b = $c['body'];
    $s = self::settings();
    $k = $s['slider'];
    foreach (array('enabled', 'autoplay', 'playButton', 'arrows', 'dots', 'showInfo') as $f) if (self::has($b, $f)) $k[$f] = (bool) $b[$f];
    if (self::has($b, 'source')) { if (!in_array($b['source'], array('featured', 'all'), true)) self::fail(400, 'Pick which flyers to show'); $k['source'] = $b['source']; }
    if (self::has($b, 'seconds')) { $v = $b['seconds']; if (!is_numeric($v) || $v < 2 || $v > 30) self::fail(400, 'Each flyer can stay on screen for 2 to 30 seconds'); $k['seconds'] = round($v * 2) / 2; }
    if (self::has($b, 'limit')) { $v = $b['limit']; if (!is_numeric($v) || (int) $v != $v || $v < 1 || $v > 30) self::fail(400, 'Show between 1 and 30 flyers'); $k['limit'] = (int) $v; }
    if (self::has($b, 'title')) { $t = trim(sanitize_text_field((string) $b['title'])); $k['title'] = function_exists('mb_substr') ? mb_substr($t, 0, 60) : substr($t, 0, 60); }
    if (self::has($b, 'fit')) { if (!in_array($b['fit'], array('auto', 'fill', 'whole'), true)) self::fail(400, 'Pick how the flyers fit the slider'); $k['fit'] = $b['fit']; }
    if (self::has($b, 'height')) { $v = $b['height']; if (!is_numeric($v) || $v < 250 || $v > 900) self::fail(400, 'The slider height can be 250 to 900 pixels'); $k['height'] = (int) (round($v / 10) * 10); }
    if (self::has($b, 'width')) { $v = $b['width']; if (!is_numeric($v) || $v < 50 || $v > 100) self::fail(400, 'The slider width can be 50% to 100%'); $k['width'] = (int) round($v); }
    if (self::has($b, 'pastCount')) { $v = $b['pastCount']; if (!is_numeric($v) || (int) $v != $v || $v < 2 || $v > 10) self::fail(400, 'Scroll between 2 and 10 expired events'); $k['pastCount'] = (int) $v; }
    $s['slider'] = $k;
    TJ_Store::save_settings($s);
    do_action('litespeed_purge_all');
    return array('settings' => self::settings_view());
  }
  // ---------- public venues (Admin → Venues; "Venues" section on the home page; #/venue/<id>) ----------
  private static $VENUE_SOCIALS = array('instagram', 'facebook', 'x', 'tiktok', 'youtube');
  private static $venue_ids = null;
  private static function venue_extras($b) {
    $description = self::str(self::g($b, 'description'), 'Description', 3000);
    $email = strtolower(self::str(self::g($b, 'email'), 'Venue email', 160));
    if ($email !== '' && !is_email($email)) self::fail(400, 'Enter a valid venue email address');
    $website = self::str(self::g($b, 'website'), 'Website', 200);
    if ($website !== '' && !preg_match('~^https?://~i', $website)) $website = 'https://' . $website;
    if ($website !== '' && !preg_match('~^https?://[^\s"\'<>]+\.[^\s"\'<>]+$~i', $website)) self::fail(400, 'Enter a valid website address');
    $socials = array();
    $in = self::g($b, 'socials'); $in = is_object($in) ? (array) $in : (is_array($in) ? $in : array());
    foreach (self::$VENUE_SOCIALS as $k) {
      $v = self::str(self::g($in, $k), 'Social link', 200);
      if ($v === '') continue;
      if (preg_match('~[\s"\'<>]~', $v)) self::fail(400, 'Social links cannot contain spaces');
      $socials[$k] = $v;
    }
    $imageUrl = self::clean_image_url(self::g($b, 'imageUrl'));
    $gallery = array();
    foreach (is_array(self::g($b, 'gallery')) ? $b['gallery'] : array() as $u) { $u = self::clean_image_url($u); if ($u !== '') $gallery[] = $u; }
    if (count($gallery) > 8) self::fail(400, 'A venue can have up to 8 extra photos');
    $l = self::g($b, 'listed');
    $listed = $l === null ? true : !($l === false || $l === 'false' || $l === '' || $l === 0 || $l === '0');
    $photoCredit = sanitize_text_field(self::str(self::g($b, 'photoCredit'), 'Photo credit', 200));
    return array('description' => $description, 'email' => $email, 'website' => $website, 'socials' => $socials, 'imageUrl' => $imageUrl, 'gallery' => $gallery, 'listed' => $listed, 'photoCredit' => $photoCredit);
  }
  private static function venue_events_of($v) {
    $n = TJ_Directory::norm($v['name']); $out = array();
    foreach (TJ_Store::events() as $e) foreach (TJ_Directory::event_venue_names($e) as $x) if (TJ_Directory::norm($x) === $n) { $out[] = $e; break; }
    return $out;
  }
  /** Saved, public venue for an event's venue name (and city), or null. */
  public static function venue_id_for($name, $city) {
    $n = TJ_Directory::norm($name); if ($n === '') return null;
    if (self::$venue_ids === null) self::$venue_ids = TJ_Directory::venues();
    foreach (self::$venue_ids as $v) {
      if (isset($v['listed']) && $v['listed'] === false) continue;
      if (TJ_Directory::norm($v['name']) !== $n) continue;
      if ($city !== '' && !empty($v['city']) && TJ_Directory::norm($v['city']) !== TJ_Directory::norm($city)) continue;
      return $v['id'];
    }
    return null;
  }
  private static function public_venue($v) {
    return array('id' => $v['id'], 'name' => $v['name'], 'address' => (string) self::g($v, 'address', ''), 'city' => (string) self::g($v, 'city', ''), 'phone' => (string) self::g($v, 'phone', ''),
      'capacity' => self::g($v, 'capacity') ? (int) $v['capacity'] : null, 'lat' => self::geo_num(self::g($v, 'lat')), 'lng' => self::geo_num(self::g($v, 'lng')), 'geoPrecision' => self::g($v, 'geoPrecision') ? $v['geoPrecision'] : null,
      'description' => (string) self::g($v, 'description', ''), 'email' => (string) self::g($v, 'email', ''), 'website' => (string) self::g($v, 'website', ''),
      'socials' => (object) (is_array(self::g($v, 'socials')) || is_object(self::g($v, 'socials')) ? (array) $v['socials'] : array()),
      'photoCredit' => (string) self::g($v, 'photoCredit', ''), 'imageUrl' => (string) self::g($v, 'imageUrl', ''), 'gallery' => is_array(self::g($v, 'gallery')) ? array_values($v['gallery']) : array());
  }
  /** Bundled photos (assets/seed/venues) for saved venues that have none yet; each venue gets its photo once (a photo the admin removes is not put back). */
  public static function seed_venue_photos() {
    $file = TJ_DIR . 'assets/seed/venues/venues.json';
    if (!file_exists($file) || get_transient('tj_seeding_venue_photos')) return;
    $done = get_option('tj_venue_photos_done'); if (!is_array($done)) $done = array();
    $all = TJ_Directory::venues(); $todo = false;
    foreach ($all as $v) if (!isset($done[$v['id']])) { $todo = true; break; }
    if (!$todo) return;
    set_transient('tj_seeding_venue_photos', 1, 300);
    $seed = json_decode(file_get_contents($file), true); $seed = is_array($seed) ? $seed : array();
    $changed = false;
    foreach ($all as $k => $v) {
      if (isset($done[$v['id']])) continue;
      $done[$v['id']] = '';
      foreach ($seed as $p) {
        if ($p['slug'] === 'default') continue;
        $hit = false; foreach ($p['names'] as $n) if (TJ_Directory::norm($n) === TJ_Directory::norm($v['name'])) $hit = true;
        if (!$hit) continue;
        $done[$v['id']] = $p['slug'];
        if (!empty($v['imageUrl'])) break;
        $src = TJ_DIR . 'assets/seed/venues/' . basename($p['image']);
        $url = file_exists($src) ? self::save_upload('tj-venue-' . basename($p['image']), file_get_contents($src), $v['name']) : '';
        if ($url) { $all[$k]['imageUrl'] = $url; $all[$k]['photoCredit'] = $p['photoCredit']; $changed = true; }
        break;
      }
    }
    if ($changed) TJ_Directory::save_venues($all);
    update_option('tj_venue_photos_done', $done, false);
    delete_transient('tj_seeding_venue_photos');
  }
  public static function r_venues($c) {
    $now = self::now_ms(); $list = array();
    foreach (TJ_Directory::venues() as $v) {
      if (isset($v['listed']) && $v['listed'] === false) continue;
      $n = 0; $up = 0;
      foreach (self::venue_events_of($v) as $e) { if ($e['status'] !== 'published') continue; $n++; if (TJ_Store::ts_ms($e['endsAt']) > $now) $up++; }
      $p = self::public_venue($v);
      $p['description'] = function_exists('mb_substr') ? mb_substr($p['description'], 0, 220) : substr($p['description'], 0, 220);
      $p['gallery'] = array(); $p['upcoming'] = $up; $p['events'] = $n;
      $list[] = $p;
    }
    usort($list, function ($a, $b) {
      if (($a['upcoming'] > 0) !== ($b['upcoming'] > 0)) return $b['upcoming'] > 0 ? 1 : -1;
      if (($a['imageUrl'] !== '') !== ($b['imageUrl'] !== '')) return $b['imageUrl'] !== '' ? 1 : -1;
      return strcasecmp($a['name'], $b['name']);
    });
    return array('venues' => $list);
  }
  public static function r_venue_get($c) {
    $v = null;
    foreach (TJ_Directory::venues() as $x) if ($x['id'] === $c['params']['id'] && !(isset($x['listed']) && $x['listed'] === false)) $v = $x;
    if (!$v) self::fail(404, 'Venue not found');
    $viewer = self::current_user(); $now = self::now_ms();
    $up = array(); $past = array();
    foreach (self::venue_events_of($v) as $e) { if ($e['status'] !== 'published') continue; if (TJ_Store::ts_ms($e['endsAt']) > $now) $up[] = $e; else $past[] = $e; }
    usort($up, function ($a, $b) { return TJ_Store::ts_ms($a['startsAt']) <=> TJ_Store::ts_ms($b['startsAt']); });
    usort($past, function ($a, $b) { return TJ_Store::ts_ms($b['startsAt']) <=> TJ_Store::ts_ms($a['startsAt']); });
    $pout = array();
    foreach (array_slice($past, 0, 60) as $e) {
      $org = TJ_Directory::event_organizers($e);
      if (!$org) { $u = TJ_Store::user_by_id($e['organizerId']); if ($u) $org = array(!empty($u['organization']) ? $u['organization'] : $u['name']); }
      $pout[] = array('id' => $e['id'], 'url' => class_exists('TJ_Permalinks') ? TJ_Permalinks::url($e) : '', 'title' => $e['title'], 'category' => $e['category'], 'description' => $e['description'],
        'startsAt' => $e['startsAt'], 'endsAt' => $e['endsAt'], 'venue' => $e['venue'], 'city' => $e['city'], 'imageUrl' => (string) self::g($e, 'imageUrl', ''),
        'sessionLabel' => (string) self::g($e, 'sessionLabel', ''), 'organizers' => array_values(array_filter($org)));
    }
    return array('venue' => self::public_venue($v), 'upcoming' => array_map(function ($e) use ($viewer) { return self::public_event($e, $viewer); }, $up), 'past' => $pout);
  }
  // ---------- popular cities (Admin → Cities; "Popular Cities" section on the home page; #/city/<slug>) ----------
  public static function cities() { $v = get_option('tj_cities', array()); return is_array($v) ? $v : array(); }
  private static function save_cities($list) { update_option('tj_cities', array_values($list), false); }
  /** Adds the bundled popular cities (assets/seed/cities) once; their photos go into the Media Library. */
  public static function seed_cities() {
    if (get_option('tj_cities_seeded') || get_transient('tj_seeding_cities')) return;
    $file = TJ_DIR . 'assets/seed/cities/cities.json';
    if (!file_exists($file)) return;
    set_transient('tj_seeding_cities', 1, 300);
    $seed = json_decode(file_get_contents($file), true);
    $list = self::cities(); $now = TJ_Store::now_iso();
    foreach (is_array($seed) ? $seed : array() as $c) {
      $dup = false; foreach ($list as $x) if (TJ_Directory::norm($x['name']) === TJ_Directory::norm($c['name'])) $dup = true;
      if ($dup) continue;
      $img = TJ_DIR . 'assets/seed/cities/' . basename($c['image']);
      $url = file_exists($img) ? self::save_upload('tj-city-' . basename($c['image']), file_get_contents($img), $c['name']) : '';
      $list[] = array('id' => TJ_Store::new_id('city'), 'slug' => $c['slug'], 'name' => $c['name'], 'region' => $c['region'], 'matches' => $c['matches'], 'description' => $c['description'],
        'imageUrl' => $url, 'photoCredit' => $c['photoCredit'], 'order' => (int) $c['order'], 'listed' => true, 'createdAt' => $now);
    }
    self::save_cities($list);
    update_option('tj_cities_seeded', 1, false);
    delete_transient('tj_seeding_cities');
  }
  private static function city_words($s) { return ' ' . trim(preg_replace('~[^a-z0-9]+~', ' ', TJ_Directory::norm($s))) . ' '; }
  /** An event is in a city when its city (or address) contains the city name or one of its other names. */
  public static function event_in_city($e, $c) {
    $hay = self::city_words(self::g($e, 'city', '') . ' ' . self::g($e, 'address', ''));
    $names = array_merge(array($c['name']), is_array(self::g($c, 'matches')) ? $c['matches'] : array());
    foreach ($names as $n) { $w = self::city_words($n); if (trim($w) !== '' && strpos($hay, $w) !== false) return true; }
    return false;
  }
  private static function city_counts($c) {
    $now = self::now_ms(); $n = 0; $up = 0;
    foreach (TJ_Store::events() as $e) { if ($e['status'] !== 'published' || !self::event_in_city($e, $c)) continue; $n++; if (TJ_Store::ts_ms($e['endsAt']) > $now) $up++; }
    return array('upcoming' => $up, 'events' => $n);
  }
  private static function public_city($c) {
    return array('id' => $c['id'], 'slug' => (string) self::g($c, 'slug', ''), 'name' => $c['name'], 'region' => (string) self::g($c, 'region', ''), 'description' => (string) self::g($c, 'description', ''),
      'imageUrl' => (string) self::g($c, 'imageUrl', ''), 'photoCredit' => (string) self::g($c, 'photoCredit', ''));
  }
  private static function city_sort(&$list) {
    usort($list, function ($a, $b) { $x = (int) self::g($a, 'order', 999) <=> (int) self::g($b, 'order', 999); return $x ? $x : strcasecmp($a['name'], $b['name']); });
  }
  private static function city_input($b) {
    $name = self::str(self::g($b, 'name'), 'City name', 80, true);
    $region = self::str(self::g($b, 'region'), 'Country / region', 80);
    $raw = self::g($b, 'matches');
    $raw = is_array($raw) ? $raw : explode(',', (string) $raw);
    $matches = array();
    foreach ($raw as $m) {
      $v = trim(preg_replace('~\s+~', ' ', sanitize_text_field((string) $m)));
      if ($v === '') continue;
      if (self::len($v) > 60) self::fail(400, 'Each other name must be 60 characters or less');
      $dup = false; foreach ($matches as $x) if (TJ_Directory::norm($x) === TJ_Directory::norm($v)) $dup = true;
      if (!$dup) $matches[] = $v;
    }
    if (count($matches) > 25) self::fail(400, 'Add up to 25 other names');
    $description = self::str(self::g($b, 'description'), 'Description', 1000);
    $imageUrl = self::clean_image_url(self::g($b, 'imageUrl'));
    $photoCredit = self::str(self::g($b, 'photoCredit'), 'Photo credit', 200);
    $o = self::g($b, 'order');
    $order = ($o === '' || $o === null) ? 999 : (is_numeric($o) && (int) $o == $o ? (int) $o : -1);
    if ($order < 0 || $order > 999) self::fail(400, 'Order must be a whole number from 0 to 999');
    $l = self::g($b, 'listed');
    $listed = $l === null ? true : !($l === false || $l === 'false' || $l === '' || $l === 0 || $l === '0');
    return array('name' => sanitize_text_field($name), 'region' => sanitize_text_field($region), 'matches' => $matches, 'description' => sanitize_textarea_field($description),
      'imageUrl' => $imageUrl, 'photoCredit' => sanitize_text_field($photoCredit), 'order' => $order, 'listed' => $listed);
  }
  private static function unique_city_slug($name, $id = '') {
    $base = class_exists('TJ_Permalinks') ? TJ_Permalinks::slugify($name) : sanitize_title($name);
    if ($base === '' || $base === 'event') $base = 'city';
    $s = $base; $n = 2;
    while (true) { $hit = false; foreach (self::cities() as $c) if (self::g($c, 'slug') === $s && $c['id'] !== $id) $hit = true; if (!$hit) return $s; $s = $base . '-' . $n++; }
  }
  public static function r_cities($c) {
    $list = array();
    foreach (self::cities() as $x) { if (isset($x['listed']) && $x['listed'] === false) continue; $list[] = $x; }
    self::city_sort($list);
    return array('cities' => array_map(function ($x) { return array_merge(self::public_city($x), self::city_counts($x)); }, $list));
  }
  public static function r_city_get($c) {
    $id = (string) $c['params']['id']; $city = null;
    foreach (self::cities() as $x) if (($x['id'] === $id || self::g($x, 'slug') === $id) && !(isset($x['listed']) && $x['listed'] === false)) $city = $x;
    if (!$city) self::fail(404, 'City not found');
    $viewer = self::current_user(); $now = self::now_ms();
    $up = array(); $past = array();
    foreach (TJ_Store::events() as $e) { if ($e['status'] !== 'published' || !self::event_in_city($e, $city)) continue; if (TJ_Store::ts_ms($e['endsAt']) > $now) $up[] = $e; else $past[] = $e; }
    usort($up, function ($a, $b) { return TJ_Store::ts_ms($a['startsAt']) <=> TJ_Store::ts_ms($b['startsAt']); });
    usort($past, function ($a, $b) { return TJ_Store::ts_ms($b['startsAt']) <=> TJ_Store::ts_ms($a['startsAt']); });
    $pout = array();
    foreach (array_slice($past, 0, 60) as $e) {
      $org = TJ_Directory::event_organizers($e);
      if (!$org) { $u = TJ_Store::user_by_id($e['organizerId']); if ($u) $org = array(!empty($u['organization']) ? $u['organization'] : $u['name']); }
      $pout[] = array('id' => $e['id'], 'url' => class_exists('TJ_Permalinks') ? TJ_Permalinks::url($e) : '', 'title' => $e['title'], 'category' => $e['category'], 'description' => $e['description'],
        'startsAt' => $e['startsAt'], 'endsAt' => $e['endsAt'], 'venue' => $e['venue'], 'city' => $e['city'], 'imageUrl' => (string) self::g($e, 'imageUrl', ''),
        'sessionLabel' => (string) self::g($e, 'sessionLabel', ''), 'organizers' => array_values(array_filter($org)));
    }
    return array('city' => self::public_city($city), 'upcoming' => array_map(function ($e) use ($viewer) { return self::public_event($e, $viewer); }, $up), 'past' => $pout);
  }
  public static function r_admin_cities($c) {
    self::require_admin();
    $list = self::cities(); self::city_sort($list);
    return array('cities' => array_map(function ($x) { return array_merge($x, self::city_counts($x)); }, $list));
  }
  public static function r_admin_city_create($c) {
    $admin = self::require_admin();
    $data = self::city_input(is_array($c['body']) ? $c['body'] : array());
    $all = self::cities();
    foreach ($all as $x) if (TJ_Directory::norm($x['name']) === TJ_Directory::norm($data['name'])) self::fail(409, 'This city is already in the list');
    $city = array_merge(array('id' => TJ_Store::new_id('city'), 'slug' => self::unique_city_slug($data['name'])), $data, array('createdById' => $admin['id'], 'createdAt' => TJ_Store::now_iso()));
    $all[] = $city; self::save_cities($all);
    do_action('litespeed_purge_all');
    return array('city' => array_merge($city, self::city_counts($city)));
  }
  public static function r_admin_city_update($c) {
    self::require_admin();
    $all = self::cities(); $i = -1;
    foreach ($all as $k => $x) if ($x['id'] === $c['params']['id']) $i = $k;
    if ($i < 0) self::fail(404, 'City not found');
    $data = self::city_input(array_merge($all[$i], is_array($c['body']) ? $c['body'] : array()));
    foreach ($all as $k => $x) if ($k !== $i && TJ_Directory::norm($x['name']) === TJ_Directory::norm($data['name'])) self::fail(409, 'Another city already has this name');
    if (TJ_Directory::norm($data['name']) !== TJ_Directory::norm($all[$i]['name'])) $all[$i]['slug'] = self::unique_city_slug($data['name'], $all[$i]['id']);
    $all[$i] = array_merge($all[$i], $data, array('updatedAt' => TJ_Store::now_iso()));
    self::save_cities($all);
    do_action('litespeed_purge_all');
    return array('city' => array_merge($all[$i], self::city_counts($all[$i])));
  }
  public static function r_admin_city_delete($c) {
    self::require_admin();
    $keep = array(); $found = false;
    foreach (self::cities() as $x) { if ($x['id'] === $c['params']['id']) { $found = true; continue; } $keep[] = $x; }
    if (!$found) self::fail(404, 'City not found');
    self::save_cities($keep);
    do_action('litespeed_purge_all');
    return array('ok' => true);
  }
  // ---------- page sections (Admin → Settings → Page sections) ----------
  private static $PAGE_SECTION_KEYS = array('home' => array('bar', 'hero', 'chips', 'map', 'calendar', 'sponsors', 'events', 'ticketgen', 'seating', 'slider', 'past', 'venues', 'cities', 'promo'), 'event' => array('weather', 'about', 'organizers', 'venue', 'slider', 'similar'));
  public static function clean_page_sections($kind, $list) {
    if (!is_array($list)) self::fail(400, 'Page sections must be a list');
    $out = array(); $seen = array();
    foreach (array_slice(array_values($list), 0, 20) as $s) {
      if (!is_array($s) || !isset($s['k']) || !in_array($s['k'], self::$PAGE_SECTION_KEYS[$kind], true) || isset($seen[$s['k']])) continue;
      $seen[$s['k']] = 1;
      $x = array('k' => $s['k'], 'on' => !(isset($s['on']) && $s['on'] === false));
      foreach (array('title' => 120, 'text' => 400, 'button' => 60) as $f => $max) {
        if (!isset($s[$f]) || !is_string($s[$f])) continue;
        $v = trim($f === 'text' ? sanitize_textarea_field($s[$f]) : sanitize_text_field($s[$f]));
        $x[$f] = function_exists('mb_substr') ? mb_substr($v, 0, $max) : substr($v, 0, $max);
      }
      $out[] = $x;
    }
    return $out;
  }
  /** Admin Panel → Hero carousel: images behind the big search box on the home page. */
  public static function r_admin_hero($c) {
    self::require_admin();
    $b = $c['body'];
    $s = self::settings();
    $k = $s['hero'];
    foreach (array('enabled', 'dots', 'pauseOnHover') as $f) if (self::has($b, $f)) $k[$f] = (bool) $b[$f];
    if (self::has($b, 'effect')) { if (!in_array($b['effect'], array('fade', 'slide', 'slideUp', 'kenburns', 'zoom', 'blur', 'none', 'random'), true)) self::fail(400, 'Pick an effect'); $k['effect'] = $b['effect']; }
    if (self::has($b, 'seconds')) { $v = $b['seconds']; if (!is_numeric($v) || $v < 2 || $v > 30) self::fail(400, 'Each image can show for 2 to 30 seconds'); $k['seconds'] = round($v * 2) / 2; }
    if (self::has($b, 'speed')) { $v = $b['speed']; if (!is_numeric($v) || $v < 0.3 || $v > 3) self::fail(400, 'The change speed can be 0.3 to 3 seconds'); $k['speed'] = round($v * 10) / 10; }
    if (self::has($b, 'order')) { if (!in_array($b['order'], array('inOrder', 'random'), true)) self::fail(400, 'Pick the order'); $k['order'] = $b['order']; }
    if (self::has($b, 'tint')) { if (!in_array($b['tint'], array('brand', 'dark', 'none'), true)) self::fail(400, 'Pick the colour over the images'); $k['tint'] = $b['tint']; }
    if (self::has($b, 'tintStrength')) { $v = $b['tintStrength']; if (!is_numeric($v) || $v < 0 || $v > 90) self::fail(400, 'The colour strength can be 0% to 90%'); $k['tintStrength'] = (int) round($v); }
    if (self::has($b, 'images')) {
      if (!is_array($b['images'])) self::fail(400, 'Images must be a list');
      if (count($b['images']) > 20) self::fail(400, 'The carousel can have up to 20 images');
      $list = array();
      foreach (array_values($b['images']) as $im) {
        $url = is_array($im) && isset($im['url']) && is_string($im['url']) ? trim($im['url']) : '';
        if ($url === '' || strlen($url) > 500 || !(preg_match('~^https?://[^\s"\'()<>\\\\]+$~i', $url) || preg_match('~^/[\w./-]+$~', $url))) self::fail(400, 'One of the images has a bad address. Please add it again.');
        $list[] = array('url' => esc_url_raw($url), 'pos' => isset($im['pos']) && in_array($im['pos'], array('top', 'bottom'), true) ? $im['pos'] : 'center');
      }
      $k['images'] = $list;
    }
    $s['hero'] = $k;
    TJ_Store::save_settings($s);
    do_action('litespeed_purge_all');
    return array('hero' => $k);
  }
  public static function r_admin_pages($c) {
    self::require_admin();
    $b = $c['body'];
    $s = self::settings();
    $p = $s['pages'];
    foreach (array('home', 'event') as $kind) if (self::has($b, $kind)) $p[$kind] = self::clean_page_sections($kind, $b[$kind]);
    $s['pages'] = $p;
    TJ_Store::save_settings($s);
    do_action('litespeed_purge_all');
    return array('settings' => self::settings_view());
  }
  /** v3.0.20: Admin → Events: turn the service fee on or off for one event. */
  public static function r_admin_event_fee($c) {
    self::require_admin();
    $ev = TJ_Store::get_event((string) $c['params']['id']);
    if (!$ev) self::fail(404, 'Event not found');
    if (self::g($c['body'], 'feeOff')) $ev['feeOff'] = true; else unset($ev['feeOff']);
    $ev['updatedAt'] = TJ_Store::now_iso();
    TJ_Store::save_event($ev);
    do_action('litespeed_purge_all');
    return array('id' => $ev['id'], 'feeOff' => !empty($ev['feeOff']), 'feePayer' => self::fee_payer($ev));
  }
  public static function r_admin_event_feature($c) {
    self::require_admin();
    $ev = TJ_Store::get_event((string) $c['params']['id']);
    if (!$ev) self::fail(404, 'Event not found');
    $ev['featured'] = (bool) self::g($c['body'], 'featured');
    TJ_Store::save_event($ev);
    $n = 0; foreach (TJ_Store::events() as $e) if (!empty($e['featured'])) $n++;
    do_action('litespeed_purge_all');
    return array('featured' => $ev['featured'], 'count' => $n);
  }

  // ---------- countdown clock look (one design for every countdown) ----------
  public static $CLOCK_STYLES = array('classic', 'midnight', 'flip', 'light', 'neon');
  public static function r_admin_clock($c) {
    self::require_admin();
    $b = $c['body'];
    $s = self::settings();
    $k = $s['clock'];
    if (self::has($b, 'style')) { if (!in_array($b['style'], self::$CLOCK_STYLES, true)) self::fail(400, 'Pick one of the clock styles'); $k['style'] = $b['style']; }
    if (self::has($b, 'seconds')) $k['seconds'] = (bool) $b['seconds'];
    // ticket clocks (ticket types, My Tickets) can have their own look
    if (self::has($b, 'ticketStyle')) { if (!in_array($b['ticketStyle'], self::$CLOCK_STYLES, true)) self::fail(400, 'Pick one of the clock styles for tickets'); $k['ticketStyle'] = $b['ticketStyle']; }
    if (self::has($b, 'ticketSeconds')) $k['ticketSeconds'] = (bool) $b['ticketSeconds'];
    $s['clock'] = $k;
    TJ_Store::save_settings($s);
    do_action('litespeed_purge_all'); // cached pages would otherwise keep the old clock look
    return array('settings' => self::settings_view());
  }

  // ---------- preloader ----------
  public static $PRE_ICONS = array('logo', 'ticket', 'vinyl', 'ring', 'music', 'star', 'bolt', 'heart', 'custom');
  public static $PRE_ANIMS = array('spin', 'pulse', 'rumble', 'flash', 'bounce', 'flip', 'still');
  public static $PRE_SPEEDS = array('slow', 'normal', 'fast');
  public static $PRE_BGS = array('page', 'dim', 'clear');
  public static function r_admin_preloader($c) {
    self::require_admin();
    $b = $c['body'];
    $s = self::settings();
    $p = $s['preloader'];
    if (self::has($b, 'enabled')) $p['enabled'] = (bool) $b['enabled'];
    if (self::has($b, 'icon')) { if (!in_array($b['icon'], self::$PRE_ICONS, true)) self::fail(400, 'Pick one of the preloader icons'); $p['icon'] = $b['icon']; }
    if (self::has($b, 'customUrl')) {
      $u = trim((string) $b['customUrl']);
      if ($u !== '') {
        $host = (string) wp_parse_url(home_url(), PHP_URL_HOST);
        $uh = (string) wp_parse_url($u, PHP_URL_HOST);
        $path = (string) wp_parse_url($u, PHP_URL_PATH);
        if (!preg_match('~^https?://~i', $u) || strcasecmp($uh, $host) !== 0 || !preg_match('~\.(png|jpe?g|webp|gif)$~i', $path)) self::fail(400, 'Upload your preloader icon with the Upload button');
        $u = esc_url_raw($u);
      }
      $p['customUrl'] = $u;
    }
    if (self::has($b, 'size')) {
      $n = self::numk($b, 'size');
      if (!self::finite($n) || floor($n) != $n || $n < 24 || $n > 160) self::fail(400, 'Icon size must be between 24 and 160 pixels');
      $p['size'] = (int) $n;
    }
    $rules = array('animation' => array(self::$PRE_ANIMS, 'Pick one of the animations'), 'speed' => array(self::$PRE_SPEEDS, 'Pick a speed'), 'background' => array(self::$PRE_BGS, 'Pick a background'));
    foreach ($rules as $k => $rule) if (self::has($b, $k)) { if (!in_array($b[$k], $rule[0], true)) self::fail(400, $rule[1]); $p[$k] = $b[$k]; }
    if ($p['icon'] === 'custom' && $p['customUrl'] === '') self::fail(400, 'Upload your own icon first, or pick one of the built-in icons');
    $s['preloader'] = $p;
    TJ_Store::save_settings($s);
    do_action('litespeed_purge_all'); // page caches would otherwise keep showing the old preloader
    return array('settings' => self::settings_view());
  }

  public static function r_admin_locate_all($c) {
    self::require_admin();
    $missing = array();
    foreach (TJ_Store::events() as $e) if (!TJ_Geo::valid_lat_lng(self::g($e, 'lat'), self::g($e, 'lng'))) $missing[] = $e;
    $located = 0;
    foreach ($missing as $e) {
      $x = self::ensure_geo($e);
      if ($x && TJ_Geo::valid_lat_lng(self::g($x, 'lat'), self::g($x, 'lng'))) $located++;
    }
    return array('checked' => count($missing), 'located' => $located);
  }

  public static function r_admin_notifications_put($c) {
    self::require_admin();
    $b = $c['body'];
    $s = self::settings();
    $n = $s['notifications'];
    $set = function ($k, $max = 300) use ($b, &$n) { if (array_key_exists($k, $b)) $n[$k] = TJ_Rest::str($b[$k], $k, $max); };
    $set('siteUrl'); $set('adminEmail', 500); $set('emailFrom'); $set('replyTo'); $set('twilioSid', 64); $set('twilioFrom', 32);
    if ($n['siteUrl'] && !preg_match('~^https?://[^\s]+$~', $n['siteUrl'])) self::fail(400, 'Website address must start with http:// or https://');
    $n['siteUrl'] = rtrim($n['siteUrl'] ? $n['siteUrl'] : home_url(), '/');
    if ($n['adminEmail']) {
      foreach (array_filter(preg_split('/[,;\s]+/', $n['adminEmail'])) as $e) if (!self::valid_email($e)) self::fail(400, 'Admin notification email is not valid');
    }
    if ($n['twilioFrom']) { $p = TJ_Notify::normalize_phone($n['twilioFrom']); if (!$p) self::fail(400, 'Twilio phone number is not valid'); $n['twilioFrom'] = $p; }
    foreach (self::$SECRET_KEYS as $k) {
      $v = self::g($b, $k);
      if (is_string($v) && $v !== '' && strpos($v, '••••') !== 0) $n[$k] = trim($v);
      if ($v === '') $n[$k] = '';
    }
    // v3.0.8: how emails are sent
    if (self::has($b, 'mailMethod')) { if (!in_array($b['mailMethod'], array('auto', 'resend', 'smtp', 'host'), true)) self::fail(400, 'Choose how emails are sent'); $n['mailMethod'] = $b['mailMethod']; }
    $set('smtpHost', 200); $set('smtpUser', 200);
    if (self::has($b, 'smtpPort')) { $p = (int) $b['smtpPort']; if ($p < 1 || $p > 65535) self::fail(400, 'SMTP port must be a number like 587 or 465'); $n['smtpPort'] = $p; }
    if (self::has($b, 'smtpSecure')) $n['smtpSecure'] = in_array($b['smtpSecure'], array('tls', 'ssl', 'none'), true) ? $b['smtpSecure'] : 'tls';
    if ($n['smtpHost'] !== '' && !preg_match('/^[a-z0-9.-]+$/i', $n['smtpHost'])) self::fail(400, 'SMTP server should look like mail.ticketjunkies.com');
    if ($n['mailMethod'] === 'smtp' && ($n['smtpHost'] === '' || $n['smtpUser'] === '')) self::fail(400, 'Enter the SMTP server and username (usually your full email address)');
    if ($n['mailMethod'] === 'resend' && empty($n['resendApiKey'])) self::fail(400, 'Paste your Resend API key, or choose another way to send');
    if (self::has($b, 'emailEnabled')) $n['emailEnabled'] = (bool) $b['emailEnabled'];
    if (self::has($b, 'smsEnabled')) $n['smsEnabled'] = (bool) $b['smsEnabled'];
    if (is_array(self::g($b, 'adminAlerts'))) foreach (array_keys($n['adminAlerts']) as $k) if (array_key_exists($k, $b['adminAlerts'])) $n['adminAlerts'][$k] = (bool) $b['adminAlerts'][$k];
    if (self::has($b, 'organizerWelcome')) $n['organizerWelcome'] = (bool) $b['organizerWelcome'];
    if (self::has($b, 'organizerWelcomeSubject')) $n['organizerWelcomeSubject'] = self::str($b['organizerWelcomeSubject'], 'Welcome email subject', 150);
    if (self::has($b, 'organizerWelcomeIntro')) $n['organizerWelcomeIntro'] = substr(trim(preg_replace('/\s+/u', ' ', preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', (string) $b['organizerWelcomeIntro']))), 0, 1000);
    $s['notifications'] = $n;
    TJ_Store::save_settings($s);
    return array('settings' => self::settings_view());
  }

  public static function r_admin_mail_check($c) { self::require_admin(); return TJ_Notify::deliverability(); }
  // v3.0.11: organizer welcome email: preview (with the subject / message typed in the form) and Send test
  private static function welcome_over($c) { $q = is_array($c['query'] ?? null) ? $c['query'] : array(); return array_key_exists('subject', $q) ? array('subject' => is_string($q['subject']) ? $q['subject'] : '', 'intro' => is_string($q['intro'] ?? null) ? $q['intro'] : '') : null; }
  public static function r_admin_welcome_preview($c) {
    $admin = self::require_admin();
    $w = TJ_Notify::org_welcome_parts(array('name' => $admin['name'] ? $admin['name'] : 'Kendra', 'organization' => 'Island Nights Promotions'), self::welcome_over($c));
    return array('subject' => $w['subject'], 'text' => $w['text'], 'html' => TJ_Notify::org_welcome_html($w), 'defaults' => array('subject' => TJ_Notify::ORG_WELCOME_SUBJECT, 'intro' => TJ_Notify::ORG_WELCOME_INTRO));
  }
  public static function r_admin_welcome_test($c) {
    $admin = self::require_admin();
    $to = strtolower(self::str(self::g($c['body'], 'to') ? $c['body']['to'] : $admin['email'], 'Email', 160));
    if (!self::valid_email($to)) self::fail(400, 'Enter a valid email address');
    TJ_Notify::send_org_welcome(array_merge($admin, array('role' => 'organizer', 'organization' => $admin['organization'] ? $admin['organization'] : 'Island Nights Promotions')), true, $to, self::welcome_over($c));
    return array('ok' => true, 'to' => $to);
  }
  public static function r_admin_notifications_test($c) {
    $admin = self::require_admin();
    $b = $c['body'];
    if (self::g($b, 'channel') === 'sms') {
      $to = TJ_Notify::normalize_phone(self::g($b, 'to') ? $b['to'] : $admin['phone']);
      if (!$to) self::fail(400, 'Enter a mobile number to send the test text to');
      return array('result' => TJ_Notify::test_sms($to));
    }
    $to = self::str(self::g($b, 'to') ? $b['to'] : $admin['email'], 'Email', 160);
    return array('result' => TJ_Notify::test_email($to));
  }

  public static function r_admin_notifications($c) {
    self::require_admin();
    $channel = (string) self::q($c, 'channel');
    $q = strtolower((string) self::q($c, 'q'));
    $trash = self::q($c, 'box') === 'trash';
    $out = array(); $tc = 0;
    foreach (TJ_Store::messages() as $m) {
      $isT = !empty($m['trashedAt']);
      if ($isT) $tc++;
      if ($isT !== $trash) continue;
      if (count($out) >= 200) continue;
      if ($channel !== '' && $m['channel'] !== $channel) continue;
      if ($q !== '' && strpos(strtolower(implode(' ', array(self::g($m, 'to', ''), self::g($m, 'subject', ''), self::g($m, 'tag', '')))), $q) === false) continue;
      unset($m['html']);
      $out[] = $m;
    }
    return array('notifications' => $out, 'trashCount' => $tc);
  }
  /** v3.0.9: trash / restore / delete forever, for one or many messages. Only trashed messages can be deleted forever. */
  public static function r_admin_notifications_bulk($c) {
    self::require_admin();
    $b = is_array($c['body']) ? $c['body'] : array();
    $action = (string) self::g($b, 'action', '');
    if (!in_array($action, array('trash', 'restore', 'delete'), true)) self::fail(400, 'Choose trash, restore or delete');
    $ids = array_slice(array_values(array_unique(array_filter((array) self::g($b, 'ids', array()), 'is_string'))), 0, 500);
    if (!$ids) self::fail(400, 'Select at least one message');
    $n = 0; $del = array(); $now = TJ_Store::now_iso();
    foreach ($ids as $id) {
      $m = TJ_Store::get_message($id);
      if (!$m) continue;
      $isT = !empty($m['trashedAt']);
      if ($action === 'delete') { if ($isT) $del[] = $id; continue; }
      if ($action === 'trash' && !$isT) { $m['trashedAt'] = $now; TJ_Store::update_message($m); $n++; }
      elseif ($action === 'restore' && $isT) { unset($m['trashedAt']); TJ_Store::update_message($m); $n++; }
    }
    if ($del) $n = TJ_Store::delete_messages($del);
    return array('ok' => true, 'count' => $n);
  }
  public static function r_admin_notifications_empty($c) {
    self::require_admin();
    $del = array();
    foreach (TJ_Store::messages() as $m) if (!empty($m['trashedAt'])) $del[] = $m['id'];
    return array('ok' => true, 'count' => $del ? TJ_Store::delete_messages($del) : 0);
  }
  public static function r_admin_notification($c) {
    self::require_admin();
    $m = TJ_Store::get_message($c['params']['id']);
    if (!$m) self::fail(404, 'Message not found');
    return array('notification' => $m);
  }

  // =====================================================================
  // sales reports
  // =====================================================================
  private static function local_day($ms) { return wp_date('Y-m-d', (int) floor($ms / 1000)); }
  public static function build_report($events, $query, $withCards) {
    $qg = function ($k) use ($query) { return isset($query[$k]) && is_string($query[$k]) ? $query[$k] : null; };
    $evIds = array();
    foreach ($events as $e) $evIds[$e['id']] = true;
    $eventId = $qg('eventId') ? $qg('eventId') : '';
    $status = $qg('status') ? $qg('status') : 'paid';          // paid | refunded | all
    $fromD = $qg('from') ? TJ_Store::ts_ms($qg('from') . 'T00:00:00') : null;
    $toD = $qg('to') ? TJ_Store::ts_ms($qg('to') . 'T23:59:59.999') : null;
    if ($fromD !== null && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $qg('from'))) $fromD = NAN;
    if ($toD !== null && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $qg('to'))) $toD = NAN;
    $orders = array();
    foreach (TJ_Store::orders() as $o) {
      if (!isset($evIds[$o['eventId']])) continue;
      if ($eventId !== '' && $o['eventId'] !== $eventId) continue;
      if (!($status === 'all' || ($status === 'refunded' ? $o['status'] === 'refunded' : $o['status'] !== 'refunded'))) continue;
      if (!empty($o['test'])) continue;
      $t = TJ_Store::ts_ms($o['createdAt']);
      if ($fromD !== null && !($t >= $fromD)) continue;
      if ($toD !== null && !($t <= $toD)) continue;
      $orders[] = $o;
    }
    self::sort_desc_created($orders);
    $evById = array();
    foreach (TJ_Store::events() as $e) $evById[$e['id']] = $e;
    $sum = function ($list, $f) { $s = 0; foreach ($list as $x) $s += $f($x); return TJ_Rest::n(TJ_Rest::round2($s)); };
    $paid = array_values(array_filter($orders, function ($o) { return $o['status'] !== 'refunded'; }));
    $refunded = array_values(array_filter($orders, function ($o) { return $o['status'] === 'refunded'; }));
    $cardKey = function ($o) { return !empty($o['cardFingerprint']) ? $o['cardFingerprint'] : (!empty($o['cardLast4']) ? 'legacy_' . $o['cardLast4'] : ''); };
    $sales = array_values(array_filter($paid, function ($o) { return empty($o['comp']); }));
    $comps = array_values(array_filter($paid, function ($o) { return !empty($o['comp']); }));
    $nt = function ($list) { $n = 0; foreach ($list as $o) $n += count($o['tickets']); return $n; };
    $nci = function ($list) { $n = 0; foreach ($list as $o) foreach ($o['tickets'] as $t) if (!empty($t['checkedIn'])) $n++; return $n; };
    $buyers = array(); foreach ($sales as $o) $buyers[strtolower($o['buyerEmail'])] = true;
    $cards = array(); foreach ($paid as $o) { $k = $cardKey($o); if ($k) $cards[$k] = true; }
    $salesTotal = 0; foreach ($sales as $o) $salesTotal += $o['total'];
    $summary = array(
      'orders' => count($sales), 'tickets' => $nt($sales),
      'compOrders' => count($comps), 'compTickets' => $nt($comps),
      'grossSales' => $sum($paid, function ($o) { return $o['subtotal']; }), 'fees' => $sum($paid, function ($o) { return $o['fees']; }),
      'orgFees' => $sum($paid, function ($o) { return (float) TJ_Rest::g($o, 'orgFees', 0); }), 'netSales' => $sum($paid, function ($o) { return $o['subtotal'] - (float) TJ_Rest::g($o, 'orgFees', 0); }), 'totalCollected' => $sum($paid, function ($o) { return $o['total']; }),
      'refundedOrders' => count($refunded), 'refundedAmount' => $sum($refunded, function ($o) { return $o['total']; }),
      'buyers' => count($buyers), 'cards' => count($cards),
      'avgOrder' => count($sales) ? self::n(self::round2(self::round2($salesTotal) / count($sales))) : 0,
      'checkedIn' => $nci($paid),
    );

    // per event
    $byEvent = array();
    foreach ($events as $e) {
      if ($eventId !== '' && $e['id'] !== $eventId) continue;
      $os = array_values(array_filter($orders, function ($o) use ($e) { return $o['eventId'] === $e['id']; }));
      $pAll = array_values(array_filter($os, function ($o) { return $o['status'] !== 'refunded'; }));
      $p = array_values(array_filter($pAll, function ($o) { return empty($o['comp']); }));
      $pc = array_values(array_filter($pAll, function ($o) { return !empty($o['comp']); }));
      $prom = TJ_Store::user_by_id($e['organizerId']);
      $cap = 0; $soldAll = 0;
      foreach ($e['tiers'] as $t) { $cap += $t['quantity']; $soldAll += $t['sold']; }
      $tiers = array();
      foreach ($e['tiers'] as $t) {
        $q = 0; $cq = 0; $rev = 0;
        foreach ($p as $o) foreach ($o['items'] as $i) if ($i['tierId'] === $t['id']) { $q += $i['qty']; $rev += $i['price'] * $i['qty']; }
        foreach ($pc as $o) foreach ($o['items'] as $i) if ($i['tierId'] === $t['id']) $cq += $i['qty'];
        $tiers[] = array('name' => $t['name'] . (self::g($t, 'visibility') === 'private' ? ' (private)' : '') . (self::tier_kind($t) === 'donation' ? ' (donation)' : ''), 'price' => $t['price'], 'quantity' => $t['quantity'], 'sold' => $q, 'comps' => $cq, 'revenue' => self::n(self::round2($rev)));
      }
      $r = array(
        'id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt'], 'venue' => $e['venue'], 'status' => $e['status'], 'organizer' => (!empty($e['organizerName']) ? $e['organizerName'] : ($prom ? ($prom['organization'] ? $prom['organization'] : $prom['name']) : '')),
        'capacity' => $cap, 'soldAllTime' => $soldAll,
        'orders' => count($p), 'tickets' => $nt($p),
        'gross' => $sum($p, function ($o) { return $o['subtotal']; }), 'fees' => $sum($p, function ($o) { return $o['fees']; }), 'orgFees' => $sum($p, function ($o) { return (float) TJ_Rest::g($o, 'orgFees', 0); }), 'total' => $sum($p, function ($o) { return $o['total']; }),
        'feePayer' => self::fee_payer($e), 'feeOff' => !empty($e['feeOff']),
        'comps' => $nt($pc),
        'refunds' => count($os) - count($pAll), 'checkedIn' => $nci($pAll),
        'tiers' => $tiers,
      );
      if ($eventId !== '' || $r['orders'] || $r['comps'] || $r['refunds'] || $r['soldAllTime'] || (isset($evById[$r['id']]) && $evById[$r['id']]['status'] === 'published')) $byEvent[] = $r;
    }

    // per day (sales date)
    $dayMap = array();
    foreach ($sales as $o) {
      $k = self::local_day(TJ_Store::ts_ms($o['createdAt']));
      if (!isset($dayMap[$k])) $dayMap[$k] = array('date' => $k, 'orders' => 0, 'tickets' => 0, 'total' => 0);
      $dayMap[$k]['orders']++;
      $dayMap[$k]['tickets'] += count($o['tickets']);
      $dayMap[$k]['total'] = self::n(self::round2($dayMap[$k]['total'] + $o['total']));
    }
    ksort($dayMap, SORT_STRING);
    $byDay = array_values($dayMap);

    // per card (admin only)
    $byCard = array();
    if ($withCards) {
      $m = array();
      foreach ($orders as $o) {
        $k = $cardKey($o);
        if (!$k) continue;
        if (!isset($m[$k])) $m[$k] = array('fingerprint' => $k, 'brand' => !empty($o['cardBrand']) ? $o['cardBrand'] : 'Card', 'last4' => self::g($o, 'cardLast4'), 'holders' => array(), 'emails' => array(), 'events' => array(), 'orders' => 0, 'tickets' => 0, 'total' => 0, 'refunds' => 0, 'first' => $o['createdAt'], 'last' => $o['createdAt']);
        $r = &$m[$k];
        if ($o['status'] === 'refunded') $r['refunds']++;
        else { $r['orders']++; $r['tickets'] += count($o['tickets']); $r['total'] = self::n(self::round2($r['total'] + $o['total'])); }
        if (!empty($o['cardHolder'])) $r['holders'][$o['cardHolder']] = true;
        $r['emails'][$o['buyerEmail']] = true;
        $r['events'][isset($evById[$o['eventId']]) ? $evById[$o['eventId']]['title'] : 'Deleted event'] = true;
        if (strcmp($o['createdAt'], $r['first']) < 0) $r['first'] = $o['createdAt'];
        if (strcmp($o['createdAt'], $r['last']) > 0) $r['last'] = $o['createdAt'];
        unset($r);
      }
      foreach ($m as $r) {
        $flags = array();
        if ($r['tickets'] >= 12) $flags[] = 'Many tickets';
        if (count($r['emails']) > 1) $flags[] = 'Used by several emails';
        if (count($r['holders']) > 1) $flags[] = 'Different names';
        if ($r['refunds']) $flags[] = 'Has refunds';
        $r['holders'] = array_map('strval', array_keys($r['holders']));
        $r['emails'] = array_map('strval', array_keys($r['emails']));
        $r['events'] = array_map('strval', array_keys($r['events']));
        $r['flags'] = $flags;
        $byCard[] = $r;
      }
      usort($byCard, function ($a, $b) { if ($b['tickets'] != $a['tickets']) return $b['tickets'] - $a['tickets']; return $b['total'] == $a['total'] ? 0 : ($b['total'] > $a['total'] ? 1 : -1); });
    }

    // transactions
    $transactions = array();
    foreach ($orders as $o) {
      $e = isset($evById[$o['eventId']]) ? $evById[$o['eventId']] : null;
      $ci = 0; foreach ($o['tickets'] as $t) if (!empty($t['checkedIn'])) $ci++;
      $row = array_merge(array(
        'id' => $o['id'], 'ref' => strtoupper(substr($o['id'], -8)), 'createdAt' => $o['createdAt'], 'status' => $o['status'], 'test' => !empty($o['test']), 'comp' => !empty($o['comp']), 'compNote' => (string) self::g($o, 'compNote', ''), 'issuedBy' => (string) self::g($o, 'issuedBy', ''),
        'eventId' => $o['eventId'], 'event' => $e ? $e['title'] : 'Deleted event', 'eventDate' => $e ? $e['startsAt'] : null,
        'buyerName' => $o['buyerName'],
      ), self::split_name($o), array(
        'buyerEmail' => $o['buyerEmail'], 'buyerPhone' => (string) self::g($o, 'buyerPhone', ''),
        'items' => array_map(function ($i) { return array('name' => $i['tierName'], 'qty' => $i['qty'], 'price' => $i['price']); }, $o['items']),
        'qty' => count($o['tickets']), 'codes' => array_map(function ($t) { return $t['code']; }, $o['tickets']), 'checkedIn' => $ci,
        'subtotal' => $o['subtotal'], 'fees' => $o['fees'], 'orgFees' => self::n((float) self::g($o, 'orgFees', 0)), 'total' => $o['total'], 'refundedAt' => self::g($o, 'refundedAt') ? $o['refundedAt'] : null,
      ));
      if ($withCards) $row = array_merge($row, array('cardBrand' => (string) self::g($o, 'cardBrand', ''), 'cardLast4' => (string) self::g($o, 'cardLast4', ''), 'cardHolder' => (string) self::g($o, 'cardHolder', ''), 'cardFingerprint' => $cardKey($o)));
      $transactions[] = $row;
    }

    $evList = array_map(function ($e) { return array('id' => $e['id'], 'title' => $e['title'], 'startsAt' => $e['startsAt']); }, $events);
    self::sort_starts($evList, true);
    return array(
      'generatedAt' => TJ_Store::now_iso(), 'filters' => array('eventId' => $eventId, 'status' => $status, 'from' => $qg('from') ? $qg('from') : '', 'to' => $qg('to') ? $qg('to') : ''),
      'events' => $evList, 'summary' => $summary, 'byEvent' => $byEvent, 'byDay' => $byDay, 'byCard' => $byCard, 'transactions' => $transactions, 'withCards' => (bool) $withCards,
    );
  }

  public static function r_admin_reports($c) {
    self::require_admin();
    return array('report' => self::build_report(TJ_Store::events(), $c['query'], true));
  }
  private static function my_events($user) {
    $out = array();
    foreach (TJ_Store::events() as $e) if ($e['organizerId'] === $user['id']) $out[] = $e;
    return $out;
  }
  /** Organizers see reports for their own events (buyer details, no card data) */
  public static function r_org_reports($c) {
    $user = self::require_organizer();
    return array('report' => self::build_report(self::my_events($user), $c['query'], false));
  }

  // ---------- report exports (PDF / Word / Excel / CSV) ----------
  private static function col($label, $width, $type = null) { $c = array('label' => $label, 'width' => $width); if ($type) $c['type'] = $type; return $c; }
  public static function report_model($r, $sections, $who) {
    $want = function ($k) use ($sections) { return in_array($k, $sections, true); };
    $single = $r['filters']['eventId'] ? (isset($r['byEvent'][0]) ? $r['byEvent'][0] : null) : null;
    $day = function ($s) { $ms = TJ_Store::ts_ms($s); return is_nan($ms) ? 'Invalid Date' : wp_date('M j, Y', (int) floor($ms / 1000)); };
    $f = $r['filters'];
    $period = ($f['from'] || $f['to']) ? ($f['from'] ? $day($f['from'] . 'T12:00') : 'Start') . ' – ' . ($f['to'] ? $day($f['to'] . 'T12:00') : 'Today') : 'All time';
    $statusTxt = $f['status'] === 'all' ? 'Paid + refunded orders' : ($f['status'] === 'refunded' ? 'Refunded orders' : 'Paid orders');
    $s = $r['summary'];
    $wc = $r['withCards'];
    $gen = TJ_Store::ts_ms($r['generatedAt']);
    $model = array(
      'title' => 'Sales Report — ' . ($single ? $single['title'] : 'All Events'),
      'subtitle' => $period . ' · ' . $statusTxt . ' · ' . $who . ' · generated ' . wp_date('M j, Y, g:i A', (int) floor($gen / 1000)),
      'meta' => array(), 'sections' => array(),
    );
    if ($want('summary')) {
      $meta = array(array('Tickets sold', $s['tickets']), array('Orders', $s['orders']), array('Ticket sales', $s['grossSales']), array($wc ? 'Platform fees' : 'Service fees (buyers)', $s['fees']),
        array('Total collected', $s['totalCollected']), array('Avg order', $s['avgOrder']), array('Unique buyers', $s['buyers']));
      if ($wc) $meta[] = array('Unique cards', $s['cards']);
      $meta = array_merge($meta, array(array('Complimentary tickets', $s['compTickets']), array('Refunded orders', $s['refundedOrders']), array('Refunded amount', $s['refundedAmount']), array('Tickets checked in', $s['checkedIn'])));
      $model['meta'] = $meta;
    }
    if ($want('days') && $r['byDay']) {
      $model['sections'][] = array('title' => 'Sales by Day', 'sheet' => 'By Day', 'columns' => array(self::col('Date', 16), self::col('Orders', 9, 'int'), self::col('Tickets', 9, 'int'), self::col('Collected', 12, 'money')),
        'rows' => array_map(function ($d) use ($day) { return array($day($d['date'] . 'T12:00'), $d['orders'], $d['tickets'], $d['total']); }, $r['byDay']), 'totals' => array('Total', $s['orders'], $s['tickets'], $s['totalCollected']));
    }
    if ($want('events')) {
      if ($single) {
        $model['sections'][] = array('title' => 'Ticket Types — ' . $single['title'], 'sheet' => 'Ticket Types', 'columns' => array(self::col('Ticket type', 24), self::col('Price', 10, 'money'), self::col('Sold', 8, 'int'), self::col('Comps', 8, 'int'), self::col('Capacity', 9, 'int'), self::col('Revenue', 12, 'money')),
          'rows' => array_map(function ($t) { return array($t['name'], $t['price'], $t['sold'], $t['comps'] ? $t['comps'] : 0, $t['quantity'], $t['revenue']); }, $single['tiers']),
          'totals' => array('Total', '', $single['tickets'], $single['comps'] ? $single['comps'] : 0, $single['capacity'], $single['gross']));
      } else {
        $cols = array(self::col('Event', 26), self::col('Event date', 15, 'date'));
        if ($wc) $cols[] = self::col('Organizer', 18);
        $cols = array_merge($cols, array(self::col('Orders', 8, 'int'), self::col('Tickets', 8, 'int'), self::col('Sold (all time)', 10, 'int'), self::col('Capacity', 9, 'int'), self::col('Ticket sales', 12, 'money'), self::col('Fees', 10, 'money'), self::col('Refunds', 8, 'int'), self::col('Checked in', 9, 'int')));
        $rows = array();
        foreach ($r['byEvent'] as $e) $rows[] = array_merge(array($e['title'], $e['startsAt']), $wc ? array($e['organizer']) : array(), array($e['orders'], $e['tickets'], $e['soldAllTime'], $e['capacity'], $e['gross'], $e['fees'], $e['refunds'], $e['checkedIn']));
        $model['sections'][] = array('title' => 'Sales by Event', 'sheet' => 'By Event', 'columns' => $cols, 'rows' => $rows,
          'totals' => array_merge(array('Total', ''), $wc ? array('') : array(), array($s['orders'], $s['tickets'], '', '', $s['grossSales'], $s['fees'], $s['refundedOrders'], $s['checkedIn'])));
      }
    }
    if ($want('cards') && $wc) {
      $model['sections'][] = array('title' => 'Tickets Purchased per Card', 'sheet' => 'Per Card', 'columns' => array(
        self::col('Card', 15), self::col('Name(s) on card', 16), self::col('Buyer email(s)', 22), self::col('Orders', 7, 'int'), self::col('Refunds', 8, 'int'),
        self::col('Tickets', 7, 'int'), self::col('Total spent', 11, 'money'), self::col('Events', 22), self::col('First purchase', 14, 'date'), self::col('Last purchase', 14, 'date'), self::col('Flags', 16)),
        'rows' => array_map(function ($c) { return array($c['brand'] . ' •••• ' . $c['last4'], implode(', ', $c['holders']), implode(', ', $c['emails']), $c['orders'], $c['refunds'], $c['tickets'], $c['total'], implode(', ', $c['events']), $c['first'], $c['last'], implode(', ', $c['flags'])); }, $r['byCard']));
    }
    if ($want('transactions')) {
      $cols = array(self::col('Sale date', 14, 'date'), self::col('Order #', 9));
      if (!$single) $cols[] = self::col('Event', 18);
      $cols = array_merge($cols, array(self::col('Buyer', 14), self::col('Email', 20), self::col('Phone', 12)));
      if ($wc) $cols = array_merge($cols, array(self::col('Card', 13), self::col('Name on card', 13)));
      $cols = array_merge($cols, array(self::col('Qty', 5, 'int'), self::col('Ticket types', 15), self::col('Ticket codes', 16), self::col('Subtotal', 9, 'money'), self::col('Fees', 8, 'money')));
      $anyOrg = false; foreach ($r['transactions'] as $t) if (!empty($t['orgFees'])) $anyOrg = true;
      if ($anyOrg) $cols[] = self::col('Fee paid by organizer', 10, 'money');
      $cols = array_merge($cols, array(self::col('Total', 9, 'money'), self::col('Status', 9)));
      $rows = array(); $tq = 0; $ts = 0; $tf = 0; $tt = 0; $to = 0;
      foreach ($r['transactions'] as $t) {
        $row = array($t['createdAt'], $t['ref']);
        if (!$single) $row[] = $t['event'];
        $row = array_merge($row, array($t['buyerName'], $t['buyerEmail'], $t['buyerPhone']));
        if ($wc) $row = array_merge($row, array($t['cardLast4'] ? ($t['cardBrand'] ? $t['cardBrand'] : 'Card') . ' •••• ' . $t['cardLast4'] : 'Free', $t['cardHolder']));
        $row = array_merge($row, array($t['qty'], implode(', ', array_map(function ($i) { return $i['qty'] . '× ' . $i['name']; }, $t['items'])), implode(', ', $t['codes']),
          $t['subtotal'], $t['fees']), $anyOrg ? array($t['orgFees']) : array(), array($t['total'], $t['status'] === 'refunded' ? 'Refunded' : ($t['comp'] ? 'Complimentary' : 'Paid')));
        $rows[] = $row;
        $to += (float) $t['orgFees'];
        $tq += $t['qty']; $ts += $t['subtotal']; $tf += $t['fees']; $tt += $t['total'];
      }
      $totals = array('Total', '');
      if (!$single) $totals[] = '';
      $totals = array_merge($totals, array('', '', ''));
      if ($wc) $totals = array_merge($totals, array('', ''));
      $totals = array_merge($totals, array($tq, '', '', self::n(self::round2($ts)), self::n(self::round2($tf))), $anyOrg ? array(self::n(self::round2($to))) : array(), array(self::n(self::round2($tt)), ''));
      $model['sections'][] = array('title' => 'Transactions', 'sheet' => 'Transactions', 'columns' => $cols, 'rows' => $rows, 'totals' => $totals);
    }
    if ($want('attendees')) {
      $rows = array();
      foreach ($r['transactions'] as $t) {
        $types = array();
        foreach ($t['items'] as $i) for ($k = 0; $k < $i['qty']; $k++) $types[] = $i;
        foreach ($t['codes'] as $k => $code) {
          $row = array($code);
          if (!$single) $row[] = $t['event'];
          $rows[] = array_merge($row, array(isset($types[$k]) ? $types[$k]['name'] : '', isset($types[$k]) ? $types[$k]['price'] : 0, $t['buyerFirstName'], $t['buyerLastName'], $t['buyerEmail'], $t['buyerPhone'], $t['ref'], $t['createdAt'],
            $t['status'] === 'refunded' ? 'Refunded (void)' : ($t['comp'] ? 'Valid (comp)' : 'Valid')));
        }
      }
      $cols = array(self::col('Ticket code', 12));
      if (!$single) $cols[] = self::col('Event', 20);
      $cols = array_merge($cols, array(self::col('Ticket type', 14), self::col('Price', 8, 'money'), self::col('First name', 11), self::col('Last name', 11),
        self::col('Email', 22), self::col('Phone', 13), self::col('Order #', 9), self::col('Purchased', 14, 'date'), self::col('Ticket status', 11)));
      $model['sections'][] = array('title' => 'Attendee List (one row per ticket)', 'sheet' => 'Attendees', 'columns' => $cols, 'rows' => $rows);
    }
    return $model;
  }

  private static function send_export($r, $query, $who) {
    $types = array(
      'pdf' => array('application/pdf', 'pdf'),
      'docx' => array('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'),
      'xlsx' => array('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'),
      'csv' => array('text/csv; charset=utf-8', 'csv'),
    );
    $fmt = isset($query['format']) && is_string($query['format']) ? $query['format'] : '';
    if (!isset($types[$fmt])) self::fail(400, 'Choose PDF, Word, Excel or CSV');
    $raw = isset($query['sections']) && is_string($query['sections']) && $query['sections'] !== '' ? $query['sections'] : implode(',', self::$export_sections);
    $picked = array_values(array_filter(explode(',', $raw), function ($x) { return in_array($x, TJ_Rest::export_sections(), true); }));
    if (!$picked) self::fail(400, 'Choose at least one section to export');
    if (!class_exists('TJ_Export')) self::fail(500, 'Exports are not available');
    $model = self::report_model($r, $picked, $who);
    $buf = call_user_func(array('TJ_Export', $fmt), $model);
    $single = $r['filters']['eventId'] ? (isset($r['byEvent'][0]) ? $r['byEvent'][0]['title'] : null) : 'all-events';
    $slug = substr(trim(preg_replace('/[^\w]+/', '-', (string) ($single ? $single : 'event')), '-'), 0, 50);
    $name = 'TicketJunkies-report-' . $slug . '-' . gmdate('Y-m-d') . '.' . $types[$fmt][1];
    self::send_binary($types[$fmt][0], $buf, $name);
  }
  public static function export_sections() { return self::$export_sections; }
  public static function r_admin_export($c) {
    self::require_admin();
    self::send_export(self::build_report(TJ_Store::events(), $c['query'], true), $c['query'], 'Administrator report');
  }
  public static function r_org_export($c) {
    $user = self::require_organizer();
    self::send_export(self::build_report(self::my_events($user), $c['query'], false), $c['query'], $user['organization'] ? $user['organization'] : $user['name']);
  }

  // =====================================================================
  // QR images
  // =====================================================================
  private static function qr_plain($status, $msg) {
    while (ob_get_level() > 0) @ob_end_clean();
    status_header($status);
    header('Content-Type: text/plain; charset=utf-8');
    echo esc_html($msg);
    exit;
  }
  public static function r_qr_code($c) {
    if (!class_exists('TJ_QR')) self::fail(500, 'QR codes are not available');
    $code = strtoupper($c['params']['code']);
    $png = strtolower($c['params']['ext']) === 'png';
    self::send_binary($png ? 'image/png' : 'image/svg+xml', $png ? TJ_QR::png($code, 10) : TJ_QR::svg($code), null, 'public, max-age=31536000, immutable');
  }
  /** QR code of an event's share link (for posters / flyers) */
  public static function r_qr_event_png($c) { self::r_qr_event($c, true); }
  public static function r_qr_event($c, $png = false) {
    $id = (string) self::q($c, 'id');
    $ev = preg_match('/^evt_[0-9a-f]+$/', $id) ? TJ_Store::get_event($id) : null;
    if (!$ev) self::qr_plain(404, 'Not found');
    if (!class_exists('TJ_QR')) self::fail(500, 'QR codes are not available');
    // v3.0.14: PNG too, ?dl=1 downloads; private events give their invite link only with the right k (or to the organizer / admin)
    $u = self::current_user();
    $own = $u && ((int) $u['id'] === (int) $ev['organizerId'] || $u['role'] === 'admin');
    $priv = $ev['status'] === 'private';
    $key = is_array($ev['rsvp'] ?? null) ? (string) ($ev['rsvp']['key'] ?? '') : '';
    $needKey = $priv && !empty($ev['rsvp']['on']) && $key !== ''; // the private invite link is secret
    $link = $needKey && !$own && !hash_equals($key, (string) self::q($c, 'k')) ? TJ_Notify::event_link($ev) : TJ_Notify::event_share_link($ev);
    $name = TJ_Notify::event_qr_name($ev) . ($png ? '.png' : '.svg');
    self::send_binary($png ? 'image/png' : 'image/svg+xml', $png ? TJ_QR::png($link, 12) : TJ_QR::svg($link), self::q($c, 'dl') ? $name : null, $priv ? 'private, no-store' : 'public, max-age=3600');
  }

  // =====================================================================
  // share pages (link previews for WhatsApp, Facebook, X, iMessage…)
  // =====================================================================
  public static function share_url($id) {
    if (class_exists('TJ_Permalinks') && TJ_Permalinks::enabled()) { $ev = TJ_Store::get_event($id); if ($ev && !empty($ev['slug'])) return TJ_Permalinks::url($ev); }
    return get_option('permalink_structure') ? home_url('/e/' . $id) : add_query_arg('tj_share', $id, home_url('/'));
  }
  private static function origin() {
    $p = wp_parse_url(home_url());
    return $p['scheme'] . '://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : '');
  }
  private static function asset_url($candidates) {
    if (!defined('TJ_DIR')) return '';
    foreach ($candidates as $p) if (file_exists(TJ_DIR . $p)) return TJ_URL . $p;
    return '';
  }
  public static function share_redirect() {
    $id = get_query_var('tj_share');
    if (!$id && isset($_GET['tj_share'])) $id = sanitize_text_field(wp_unslash($_GET['tj_share']));
    if (!$id) {
      // fallback when rewrite rules have not been flushed yet
      $path = wp_parse_url(isset($_SERVER['REQUEST_URI']) ? (string) $_SERVER['REQUEST_URI'] : '', PHP_URL_PATH);
      $home = rtrim((string) wp_parse_url(home_url('/'), PHP_URL_PATH), '/');
      if ($path && preg_match('~^' . preg_quote($home, '~') . '/e/(evt_[0-9a-f]+)/?$~', $path, $m)) $id = $m[1];
    }
    if (!$id || !preg_match('/^evt_[0-9a-f]+$/', $id)) return;
    self::share_page($id);
    exit;
  }
  public static function share_page($id) {
    $ev = TJ_Store::get_event($id);
    if ($ev && in_array($ev['status'], array('draft', 'private'), true)) $ev = null;
    $h = array('TJ_Notify', 'h');
    $origin = self::origin();
    $target = $ev ? (class_exists('TJ_Permalinks') ? TJ_Permalinks::url($ev) : (function_exists('tj_route_url') ? tj_route_url('#/event/' . $ev['id']) : home_url('/#/event/' . $ev['id']))) : home_url('/');
    $title = $ev ? $ev['title'] : 'TicketJunkies.com';
    $price = '';
    if ($ev) {
      $open = array();
      foreach ($ev['tiers'] as $t) if (self::is_public_tier($t) && $t['quantity'] > $t['sold']) $open[] = $t['price'];
      if (!$open) $price = 'Sold out';
      else { $min = min($open); $price = $min == 0 ? 'Free entry' : 'Tickets from $' . number_format($min, 2, '.', ''); }
    }
    if ($ev) {
      $descTxt = preg_replace('/\s+/u', ' ', (string) $ev['description']);
      $descTxt = function_exists('mb_substr') ? mb_substr($descTxt, 0, 140) : substr($descTxt, 0, 140);
      $desc = '📅 ' . TJ_Notify::when($ev['startsAt']) . ' · 📍 ' . implode(', ', array_filter(array($ev['venue'], $ev['city']), 'strlen')) . ($price ? ' · 🎟️ ' . $price : '') . ($ev['status'] === 'cancelled' ? ' · CANCELLED' : '') . '. ' . $descTxt;
    } else $desc = 'Discover events and buy tickets on TicketJunkies.com';
    $og_cat = array('Music' => 'music', 'Nightlife' => 'nightlife', 'Comedy' => 'comedy', 'Food & Drink' => 'food', 'Sports' => 'sports', 'Arts' => 'arts', 'Business' => 'business', 'Community' => 'community');
    $flyer = $ev ? (self::g($ev, 'imageShareUrl') ? $ev['imageShareUrl'] : self::g($ev, 'imageUrl', '')) : '';
    if ($flyer) $img = strpos($flyer, '/') === 0 ? $origin . $flyer : $flyer;
    else {
      $cat = $ev && isset($og_cat[$ev['category']]) ? $og_cat[$ev['category']] : 'default';
      $img = self::asset_url(array('assets/og/' . $cat . '.png', 'assets/img/og/' . $cat . '.png', 'assets/app/og/' . $cat . '.png', 'assets/og/default.png'));
      if (!$img) $img = TJ_Notify::logo_url();
    }
    $url = $ev ? self::share_url($ev['id']) : home_url('/e/');
    $logo = TJ_Notify::logo_url();
    $icon = function_exists('get_site_icon_url') && get_site_icon_url() ? get_site_icon_url() : self::asset_url(array('assets/favicon.png', 'assets/img/favicon.png', 'assets/app/favicon.png'));
    $e = function ($s) use ($h) { return call_user_func($h, $s); };
    $html = '<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>' . $e($title) . ' | TicketJunkies.com</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="' . $e($desc) . '">
<link rel="canonical" href="' . $e($url) . '">
<meta property="og:type" content="website"><meta property="og:site_name" content="TicketJunkies.com">
<meta property="og:title" content="' . $e($title) . '"><meta property="og:description" content="' . $e($desc) . '">
<meta property="og:url" content="' . $e($url) . '"><meta property="og:image" content="' . $e($img) . '"><meta property="og:image:alt" content="' . $e($title) . '">
' . ($ev && self::g($ev, 'imageUrl') ? '' : '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">') . '
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="' . $e($title) . '"><meta name="twitter:description" content="' . $e($desc) . '"><meta name="twitter:image" content="' . $e($img) . '">
' . ($icon ? '<link rel="icon" href="' . $e($icon) . '">' : '') . '
<meta http-equiv="refresh" content="0;url=' . $e($target) . '">
<script>location.replace(' . wp_json_encode($target) . ');</script>
</head><body style="font-family:system-ui,sans-serif;text-align:center;padding:60px 20px"><img src="' . $e($logo) . '" alt="TicketJunkies.com" style="max-width:320px"><p>Opening <a href="' . $e($target) . '">' . $e($title) . '</a>…</p></body></html>';
    if ($ev) { $ev['shareViews'] = (int) self::g($ev, 'shareViews', 0) + 1; TJ_Store::save_event($ev); }
    status_header($ev ? 200 : 404);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: public, max-age=300');
    echo $html; // all dynamic values escaped above
  }
}
