<?php
/**
 * Admin Panel → SSL & HTTPS.
 *
 * The SSL certificate itself comes from the web host (usually a free Let's Encrypt certificate, turned on in the
 * hosting control panel). This class makes the site use it properly and checks it:
 *  - Force HTTPS: every http:// address is sent to the https:// address (301). Only active when the WordPress Address is https.
 *  - HSTS: browsers remember to always use https (6 months or 1 year, optional subdomains / preload).
 *  - Insecure links: browsers upgrade http:// images, scripts and styles to https (Content-Security-Policy upgrade-insecure-requests),
 *    and this site's own http:// links in pages are rewritten to https://.
 *  - Secure log-in cookies, and safety headers (no sniffing, no framing by other sites, referrer and browser-feature limits).
 *  - "Check now": certificate (issuer, domains, expiry), http → https redirect, insecure items on the home page.
 *
 * Settings: option tj_ssl. Last check: option tj_ssl_check.
 */
if (!defined('ABSPATH')) exit;

class TJ_Ssl {
  const OPT = 'tj_ssl';
  const CHECK = 'tj_ssl_check';
  public static $DEFAULTS = array('forceHttps' => true, 'hsts' => '6m', 'hstsSub' => false, 'hstsPreload' => false, 'upgradeInsecure' => true, 'fixLinks' => true, 'secureCookies' => true, 'headers' => true);
  private static $cache = null;

  public static function get() {
    if (self::$cache !== null) return self::$cache;
    $s = get_option(self::OPT);
    $out = self::$DEFAULTS;
    if (is_array($s)) foreach (self::$DEFAULTS as $k => $v) if (array_key_exists($k, $s)) $out[$k] = $k === 'hsts' ? (in_array($s[$k], array('off', '6m', '1y'), true) ? $s[$k] : '6m') : (bool) $s[$k];
    return self::$cache = $out;
  }
  /** The site is set up for https (the Site Address visitors use starts with https://). */
  public static function site_https() { return stripos(home_url('/'), 'https://') === 0; }
  /** This visit came over https — directly, or through a proxy / CDN (Cloudflare, load balancer) that handles https in front of the site. */
  public static function is_https() {
    if (is_ssl()) return true;
    $xf = isset($_SERVER['HTTP_X_FORWARDED_PROTO']) ? strtolower(trim(explode(',', (string) $_SERVER['HTTP_X_FORWARDED_PROTO'])[0])) : '';
    if ($xf === 'https') return true;
    if (isset($_SERVER['HTTP_X_FORWARDED_SSL']) && strtolower((string) $_SERVER['HTTP_X_FORWARDED_SSL']) === 'on') return true;
    if (isset($_SERVER['HTTP_CF_VISITOR']) && strpos((string) $_SERVER['HTTP_CF_VISITOR'], 'https') !== false) return true;
    return false;
  }
  private static function cli() { return (defined('WP_CLI') && WP_CLI) || PHP_SAPI === 'cli'; }

  public static function init() {
    add_action('rest_api_init', array(__CLASS__, 'routes'));
    if (self::cli()) return;
    add_action('init', array(__CLASS__, 'force'), 0);
    add_action('send_headers', array(__CLASS__, 'headers'), 20);
    add_action('admin_init', array(__CLASS__, 'admin_headers'));
    add_action('login_init', array(__CLASS__, 'admin_headers'));
    add_action('template_redirect', array(__CLASS__, 'fix_links_start'), 1);
    add_filter('secure_logged_in_cookie', array(__CLASS__, 'secure_cookie'), 20);
    add_filter('secure_auth_cookie', array(__CLASS__, 'secure_cookie'), 20);
  }

  // ------------------------------------------------------------------ on every request
  /** http:// → https:// (permanent). Never when the WordPress Address is still http, so turning it on can't lock you out. */
  public static function force() {
    $s = self::get();
    if (empty($s['forceHttps']) || self::is_https() || !self::site_https()) return;
    if (!isset($_SERVER['HTTP_HOST']) || !isset($_SERVER['REQUEST_URI'])) return;
    $host = preg_replace('~[^A-Za-z0-9.:\-\[\]]~', '', (string) $_SERVER['HTTP_HOST']);
    $home = wp_parse_url(home_url('/'), PHP_URL_HOST);
    // only this site's own domain (www and non-www); anything else goes to the WordPress Address
    if (strcasecmp(preg_replace('~^www\.|:\d+$~i', '', $host), preg_replace('~^www\.~i', '', (string) $home)) !== 0) $host = $home;
    $method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper($_SERVER['REQUEST_METHOD']) : 'GET';
    wp_redirect('https://' . preg_replace('~:80$~', '', $host) . $_SERVER['REQUEST_URI'], in_array($method, array('GET', 'HEAD'), true) ? 301 : 308, 'TicketJunkies');
    exit;
  }
  private static function hsts_value() {
    $s = self::get();
    if ($s['hsts'] === 'off') return '';
    $v = 'max-age=' . ($s['hsts'] === '1y' ? 31536000 : 15552000);
    if ($s['hstsSub']) $v .= '; includeSubDomains';
    if ($s['hstsSub'] && $s['hstsPreload'] && $s['hsts'] === '1y') $v .= '; preload';
    return $v;
  }
  private static function send_common() {
    if (headers_sent()) return;
    $s = self::get();
    if (self::is_https()) {
      $h = self::hsts_value();
      if ($h !== '') header('Strict-Transport-Security: ' . $h);
      if ($s['upgradeInsecure']) header('Content-Security-Policy: upgrade-insecure-requests', false);
    }
    if ($s['headers']) {
      header('X-Content-Type-Options: nosniff');
      header('Referrer-Policy: strict-origin-when-cross-origin');
      header('X-Frame-Options: SAMEORIGIN');
      // camera = QR ticket scanner, geolocation = weather & maps, usb / bluetooth = POS receipt printer; all only for this site
      header('Permissions-Policy: camera=(self), geolocation=(self), microphone=(), usb=(self), bluetooth=(self)');
    }
  }
  public static function headers() { self::send_common(); }
  public static function admin_headers() { self::send_common(); }
  public static function secure_cookie($secure) { $s = self::get(); return $s['secureCookies'] && is_ssl() ? true : $secure; }

  /** This site's own http:// links in pages → https:// (images, links, scripts). Pages only; never feeds, files or the dashboard. */
  public static function fix_links_start() {
    $s = self::get();
    if (empty($s['fixLinks']) || !self::is_https() || is_admin() || is_feed() || wp_doing_ajax() || (defined('REST_REQUEST') && REST_REQUEST)) return;
    $hosts = array_unique(array_filter(array((string) wp_parse_url(home_url('/'), PHP_URL_HOST), (string) wp_parse_url(site_url('/'), PHP_URL_HOST))));
    if (!$hosts) return;
    ob_start(function ($html) use ($hosts) {
      if (!is_string($html) || $html === '' || stripos($html, 'http://') === false) return $html;
      foreach ($hosts as $h) {
        $bare = preg_replace('~^www\.~i', '', $h);
        $html = preg_replace('~http(://|:\\\\/\\\\/|%3A%2F%2F)(?=(?:www\.)?' . preg_quote($bare, '~') . '(?![A-Za-z0-9.\-]))~i', 'https$1', $html);
      }
      return $html;
    });
  }

  // ------------------------------------------------------------------ "Check now"
  private static function host() { return strtolower((string) wp_parse_url(home_url('/'), PHP_URL_HOST)); }
  /** Reads the certificate the server sends for $host. */
  public static function cert_info($host) {
    $out = array('host' => $host, 'found' => false, 'trusted' => false);
    if (!function_exists('stream_socket_client') || !function_exists('openssl_x509_parse')) { $out['error'] = 'This server cannot read certificates (the PHP OpenSSL extension is off).'; return $out; }
    $ctx = stream_context_create(array('ssl' => array('capture_peer_cert' => true, 'verify_peer' => false, 'verify_peer_name' => false, 'SNI_enabled' => true, 'peer_name' => $host)));
    $err = 0; $msg = '';
    $c = @stream_socket_client('ssl://' . $host . ':443', $err, $msg, 8, STREAM_CLIENT_CONNECT, $ctx);
    if (!$c) { $out['error'] = 'No secure connection on port 443' . ($msg ? ' (' . $msg . ')' : '') . '. Turn on SSL in your hosting control panel.'; return $out; }
    $p = stream_context_get_params($c);
    fclose($c);
    $raw = isset($p['options']['ssl']['peer_certificate']) ? $p['options']['ssl']['peer_certificate'] : null;
    $x = $raw ? openssl_x509_parse($raw) : null;
    if (!$x) { $out['error'] = 'The certificate could not be read.'; return $out; }
    $names = array();
    if (!empty($x['extensions']['subjectAltName'])) foreach (explode(',', $x['extensions']['subjectAltName']) as $n) { $n = trim($n); if (stripos($n, 'DNS:') === 0) $names[] = strtolower(substr($n, 4)); }
    if (!$names && !empty($x['subject']['CN'])) $names[] = strtolower($x['subject']['CN']);
    $covers = function ($h) use ($names) { foreach ($names as $n) { if ($n === $h) return true; if (strpos($n, '*.') === 0 && substr_count($h, '.') === substr_count($n, '.') && substr($h, strpos($h, '.')) === substr($n, 1)) return true; } return false; };
    $bare = preg_replace('~^www\.~', '', $host);
    $issuer = isset($x['issuer']['O']) ? $x['issuer']['O'] : (isset($x['issuer']['CN']) ? $x['issuer']['CN'] : '');
    $to = (int) $x['validTo_time_t'];
    $out = array_merge($out, array(
      'found' => true, 'issuer' => (string) $issuer, 'names' => array_slice($names, 0, 20),
      'validFrom' => gmdate('c', (int) $x['validFrom_time_t']), 'validTo' => gmdate('c', $to), 'daysLeft' => (int) floor(($to - time()) / 86400),
      'coversHost' => $covers($host), 'coversBare' => $covers($bare), 'coversWww' => $covers('www.' . $bare),
    ));
    // Trusted by browsers? (a real certificate, complete chain, right domain, not expired)
    $ctx2 = stream_context_create(array('ssl' => array('verify_peer' => true, 'verify_peer_name' => true, 'SNI_enabled' => true, 'peer_name' => $host)));
    $c2 = @stream_socket_client('ssl://' . $host . ':443', $err, $msg, 8, STREAM_CLIENT_CONNECT, $ctx2);
    if ($c2) { $out['trusted'] = true; fclose($c2); }
    return $out;
  }
  public static function check($host = '') {
    $host = $host !== '' ? $host : self::host();
    $r = array('at' => time(), 'host' => $host, 'siteHttps' => self::site_https(), 'homeUrl' => home_url('/'), 'siteUrl' => site_url('/'));
    $r['cert'] = self::cert_info($host);
    // http → https redirect
    $resp = wp_remote_get('http://' . $host . '/', array('redirection' => 0, 'timeout' => 10, 'sslverify' => false, 'headers' => array('Cache-Control' => 'no-cache'), 'user-agent' => 'Mozilla/5.0 TicketJunkies SSL check'));
    if (is_wp_error($resp)) $r['redirect'] = array('ok' => false, 'error' => $resp->get_error_message());
    else {
      $code = (int) wp_remote_retrieve_response_code($resp);
      $loc = (string) wp_remote_retrieve_header($resp, 'location');
      $r['redirect'] = array('ok' => in_array($code, array(301, 302, 307, 308), true) && stripos($loc, 'https://') === 0, 'code' => $code, 'location' => $loc, 'permanent' => in_array($code, array(301, 308), true));
    }
    // insecure items on the home page
    $resp = wp_remote_get('https://' . $host . '/', array('timeout' => 15, 'sslverify' => false, 'user-agent' => 'Mozilla/5.0 TicketJunkies SSL check'));
    if (is_wp_error($resp)) $r['mixed'] = array('checked' => false, 'error' => $resp->get_error_message());
    else {
      $html = (string) wp_remote_retrieve_body($resp);
      $hsts = (string) wp_remote_retrieve_header($resp, 'strict-transport-security');
      preg_match_all('~<(img|script|iframe|source|video|audio|link)\b[^>]*?\b(?:src|href|srcset|poster)\s*=\s*["\'](http://[^"\'\s>]+)~i', $html, $m, PREG_SET_ORDER);
      $items = array();
      foreach ($m as $x) {
        if (strtolower($x[1]) === 'link' && !preg_match('~rel\s*=\s*["\']?(?:stylesheet|preload|icon|manifest|apple-touch-icon)~i', $x[0])) continue;
        $items[$x[2]] = strtolower($x[1]);
      }
      $list = array(); foreach ($items as $u => $t) $list[] = array('type' => $t, 'url' => $u);
      $r['mixed'] = array('checked' => true, 'code' => (int) wp_remote_retrieve_response_code($resp), 'count' => count($list), 'items' => array_slice($list, 0, 15), 'upgraded' => stripos((string) wp_remote_retrieve_header($resp, 'content-security-policy'), 'upgrade-insecure-requests') !== false);
      $r['hstsHeader'] = $hsts;
    }
    update_option(self::CHECK, $r, false);
    return $r;
  }

  // ------------------------------------------------------------------ Admin Panel → SSL & HTTPS
  public static function routes() {
    foreach (array(array('GET', '/admin/ssl', 'r_get'), array('PUT', '/admin/ssl', 'r_put'), array('POST', '/admin/ssl/check', 'r_check')) as $rt) {
      list($method, $path, $fn) = $rt;
      register_rest_route('tj/v1', $path, array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        try {
          $u = TJ_Rest::current_user();
          if (!$u) TJ_Rest::fail(401, 'Please log in first');
          if ($u['role'] !== 'admin') TJ_Rest::fail(403, 'Admins only');
          $body = $req->get_method() !== 'GET' ? $req->get_json_params() : array();
          $res = new WP_REST_Response(call_user_func(array('TJ_Ssl', $fn), is_array($body) ? $body : array()), 200);
        }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj ssl] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    }
  }
  private static function status() {
    return array('platform' => 'wordpress', 'https' => self::is_https(), 'siteHttps' => self::site_https(), 'homeUrl' => home_url('/'), 'siteUrl' => site_url('/'), 'host' => self::host(),
      'hstsHeader' => self::hsts_value(), 'forceAdmin' => defined('FORCE_SSL_ADMIN') && FORCE_SSL_ADMIN);
  }
  public static function r_get($b) {
    $c = get_option(self::CHECK);
    return array('settings' => self::get(), 'status' => self::status(), 'check' => is_array($c) ? $c : null);
  }
  public static function r_put($b) {
    $in = isset($b['settings']) && is_array($b['settings']) ? $b['settings'] : array();
    $cur = self::get();
    foreach (self::$DEFAULTS as $k => $v) if (array_key_exists($k, $in)) $cur[$k] = $k === 'hsts' ? (in_array($in[$k], array('off', '6m', '1y'), true) ? $in[$k] : '6m') : (bool) $in[$k];
    if ($cur['forceHttps'] && !self::site_https()) TJ_Rest::fail(400, 'Force HTTPS can only be turned on once your Site Address starts with https:// (Settings → General). Turn on SSL with your host first.');
    update_option(self::OPT, $cur, true);
    self::$cache = null;
    if (class_exists('TJ_Rest')) TJ_Rest::bump_cache();
    do_action('litespeed_purge_all');
    return self::r_get(array());
  }
  public static function r_check($b) {
    $host = isset($b['host']) && is_string($b['host']) ? strtolower(trim($b['host'])) : '';
    if ($host !== '' && !preg_match('~^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$~', $host)) TJ_Rest::fail(400, 'Enter a domain like ticketjunkies.com');
    $out = self::r_get(array());
    $out['check'] = self::check($host);
    return $out;
  }
}
