<?php
/**
 * Admin Panel → SEO.
 *
 * - Search titles and descriptions: home page, event pages (templates with {event}, {date}, {venue}… or per event), title separator, site name.
 * - Event pages tell Google the date, venue and ticket prices (schema.org Event), so they can show as events in search.
 * - The home page tells Google the site name and logo (schema.org WebSite + Organization).
 * - Events sitemap at /tj-sitemap.xml (listed in robots.txt; also added to Yoast / Rank Math sitemaps when those are used).
 * - Private screens (cart, checkout, account, organizer, admin, log in, sign up, tickets, scanner) are kept out of Google.
 * - Google Search Console and Bing Webmaster verification codes, default share image, and the "Discourage search engines" switch.
 * - SEO check: missing flyer, short description, long title, missing address…
 *
 * Works next to Yoast / Rank Math / All in One SEO / SEOPress: they keep handling normal WordPress pages and posts,
 * TicketJunkies handles the event pages. Settings: option tj_seo.
 */
if (!defined('ABSPATH')) exit;

class TJ_Seo {
  const OPT = 'tj_seo';
  const SITEMAP = 'tj-sitemap.xml';
  public static $PRIVATE = array('checkout', 'tickets', 'organizer', 'admin', 'login', 'register', 'ticket', 'scanner');
  public static $SEPS = array('|', '-', '–', '—', '·', '•', '»', '/');
  private static $cache = null;

  public static function defaults() {
    return array(
      'siteName' => '', 'sep' => '|', 'homeTitle' => '', 'homeDesc' => '', 'shareImage' => '',
      'eventTitle' => '{event} {sep} {site}',
      'eventDesc' => '📅 {date} · 📍 {venue}, {city} · 🎟️ {price}. {description}',
      'hidePrivate' => true, 'pastEvents' => true, 'sitemap' => true, 'schemaEvents' => true, 'schemaSite' => true,
      'google' => '', 'bing' => '', 'events' => array(),
    );
  }
  public static function get() {
    if (self::$cache !== null) return self::$cache;
    $s = get_option(self::OPT);
    $out = self::defaults();
    if (is_array($s)) foreach ($out as $k => $v) if (array_key_exists($k, $s)) $out[$k] = is_bool($v) ? (bool) $s[$k] : (is_array($v) ? (is_array($s[$k]) ? $s[$k] : array()) : (string) $s[$k]);
    if (!in_array($out['sep'], self::$SEPS, true)) $out['sep'] = '|';
    if (trim($out['eventTitle']) === '') $out['eventTitle'] = self::defaults()['eventTitle'];
    if (trim($out['eventDesc']) === '') $out['eventDesc'] = self::defaults()['eventDesc'];
    return self::$cache = $out;
  }
  public static function site_name() { $s = self::get(); return trim($s['siteName']) !== '' ? trim($s['siteName']) : (get_bloginfo('name') ?: 'TicketJunkies.com'); }
  private static function seo_plugin() {
    if (defined('WPSEO_VERSION')) return 'Yoast SEO';
    if (defined('RANK_MATH_VERSION')) return 'Rank Math';
    if (defined('AIOSEO_VERSION')) return 'All in One SEO';
    if (defined('SEOPRESS_VERSION')) return 'SEOPress';
    return '';
  }
  private static function cut($s, $n) { $s = trim(preg_replace('/\s+/u', ' ', wp_strip_all_tags((string) $s))); return function_exists('mb_substr') ? (mb_strlen($s) > $n ? rtrim(mb_substr($s, 0, $n - 1)) . '…' : $s) : (strlen($s) > $n ? rtrim(substr($s, 0, $n - 1)) . '…' : $s); }
  private static function len($s) { return function_exists('mb_strlen') ? mb_strlen($s) : strlen($s); }
  /** Accepts the code itself or the whole <meta …content="…"> tag. */
  public static function code($v) {
    $v = trim((string) $v);
    if (preg_match('~content\s*=\s*["\']([^"\']+)~i', $v, $m)) $v = $m[1];
    return preg_replace('~[^A-Za-z0-9_\-=.:]~', '', $v);
  }

  public static function init() {
    add_action('rest_api_init', array(__CLASS__, 'routes'));
    add_action('init', array(__CLASS__, 'sitemap_request'), 1);
    add_action('wp_head', array(__CLASS__, 'head'), 2);
    add_filter('wp_robots', array(__CLASS__, 'robots_meta'), 20);
    add_filter('robots_txt', array(__CLASS__, 'robots_txt'), 20, 2);
    add_filter('document_title_separator', array(__CLASS__, 'separator'), 20);
    add_filter('document_title_parts', array(__CLASS__, 'title_parts'), 20);
    add_filter('pre_get_document_title', array(__CLASS__, 'home_title'), 50);
    // other SEO plugins' sitemaps also list the events sitemap
    add_filter('wpseo_sitemap_index', array(__CLASS__, 'yoast_index'));
    add_filter('rank_math/sitemap/index', array(__CLASS__, 'yoast_index'));
    add_filter('wp_sitemaps_add_provider', function ($p) { return $p; });
  }

  // ------------------------------------------------------------------ titles & descriptions
  private static function price($ev) {
    $open = array();
    foreach ($ev['tiers'] as $t) if ((isset($t['visibility']) ? $t['visibility'] : '') !== 'private' && empty($t['cancelled']) && empty($t['deleted']) && $t['quantity'] > $t['sold']) $open[] = (float) $t['price'];
    if (!$open) return 'Sold out';
    $min = min($open);
    return $min == 0 ? 'Free entry' : 'Tickets from $' . number_format($min, 2, '.', '');
  }
  /** Fills {event} {site} {sep} {date} {venue} {city} {price} {category} {organizer} {description}. */
  private static function fill($tpl, $ev, $descLen = 140) {
    $s = self::get();
    $org = !empty($ev['organizerName']) ? $ev['organizerName'] : '';
    $map = array(
      '{event}' => $ev['title'], '{site}' => self::site_name(), '{sep}' => $s['sep'],
      '{date}' => class_exists('TJ_Notify') ? TJ_Notify::when($ev['startsAt']) : $ev['startsAt'],
      '{venue}' => (string) $ev['venue'], '{city}' => (string) $ev['city'], '{price}' => self::price($ev) . ($ev['status'] === 'cancelled' ? ' · CANCELLED' : ''),
      '{category}' => (string) (isset($ev['category']) ? $ev['category'] : ''), '{organizer}' => (string) $org,
      '{description}' => self::cut($ev['description'], $descLen),
    );
    $out = strtr($tpl, $map);
    // tidy up empty parts ("📍 , Nassau", double spaces, trailing separators)
    $out = preg_replace(array('~\s+,~u', '~,\s*(·|\.|$)~u', '~\s{2,}~u'), array(',', ' $1', ' '), $out);
    $out = trim(preg_replace('~^[\s' . preg_quote(implode('', self::$SEPS), '~') . ']+|[\s' . preg_quote(implode('', self::$SEPS), '~') . ']+$~u', '', $out));
    return $out;
  }
  private static function override($ev, $k) { $s = self::get(); return isset($s['events'][$ev['id']][$k]) ? $s['events'][$ev['id']][$k] : ''; }
  public static function event_title($ev) { $o = trim((string) self::override($ev, 'title')); return $o !== '' ? $o : self::fill(self::get()['eventTitle'], $ev); }
  public static function event_desc($ev) { $o = trim((string) self::override($ev, 'desc')); return $o !== '' ? $o : self::cut(self::fill(self::get()['eventDesc'], $ev), 158); }
  public static function event_noindex($ev) {
    if (!empty(self::override($ev, 'noindex'))) return true;
    if (in_array($ev['status'], array('draft', 'private'), true)) return true;
    if (!self::get()['pastEvents'] && TJ_Store::ts_ms($ev['endsAt']) < time() * 1000) return true;
    return false;
  }
  public static function event_image($ev) {
    $img = !empty($ev['imageShareUrl']) ? $ev['imageShareUrl'] : (!empty($ev['imageUrl']) ? $ev['imageUrl'] : '');
    if ($img === '') $img = self::get()['shareImage'];
    if ($img && strpos($img, '/') === 0) $img = untrailingslashit(home_url()) . $img;
    return $img;
  }
  /** schema.org Event (Google "event" search results) */
  public static function event_jsonld($ev, $url, $img) {
    if (!self::get()['schemaEvents'] || self::event_noindex($ev)) return '';
    $country = 'BS';
    $place = function ($v) use ($country) {
      $a = array('@type' => 'PostalAddress', 'addressCountry' => $country);
      if (!empty($v['address'])) $a['streetAddress'] = $v['address'];
      if (!empty($v['city'])) $a['addressLocality'] = $v['city'];
      return array('@type' => 'Place', 'name' => (string) $v['name'], 'address' => $a);
    };
    $venues = array(array('name' => $ev['venue'], 'address' => $ev['address'], 'city' => $ev['city']));
    foreach ((array) (isset($ev['extraVenues']) ? $ev['extraVenues'] : array()) as $x) if (is_array($x) && !empty($x['name'])) $venues[] = $x;
    $orgs = !empty($ev['organizers']) && is_array($ev['organizers']) ? $ev['organizers'] : array(isset($ev['organizerName']) ? $ev['organizerName'] : '');
    $offers = array();
    foreach ($ev['tiers'] as $t) {
      if ((isset($t['visibility']) ? $t['visibility'] : '') === 'private' || !empty($t['cancelled']) || !empty($t['deleted'])) continue;
      $o = array('@type' => 'Offer', 'name' => $t['name'], 'price' => number_format((float) $t['price'], 2, '.', ''), 'priceCurrency' => 'USD', 'url' => $url,
        'availability' => $t['quantity'] > $t['sold'] ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut');
      if (!empty($t['salesStart'])) $o['validFrom'] = $t['salesStart'];
      $offers[] = $o;
    }
    $d = array(
      '@context' => 'https://schema.org', '@type' => 'Event', 'name' => $ev['title'], 'description' => self::cut($ev['description'], 500),
      'startDate' => $ev['startsAt'], 'endDate' => $ev['endsAt'],
      'eventStatus' => $ev['status'] === 'cancelled' ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled',
      'eventAttendanceMode' => 'https://schema.org/OfflineEventAttendanceMode',
      'location' => count($venues) > 1 ? array_map($place, $venues) : $place($venues[0]),
      'url' => $url,
    );
    if ($img) $d['image'] = array($img);
    $o2 = array(); foreach (array_filter($orgs, 'strlen') as $n) $o2[] = array('@type' => 'Organization', 'name' => $n);
    if ($o2) $d['organizer'] = count($o2) > 1 ? $o2 : $o2[0];
    if ($offers) $d['offers'] = $offers;
    return '<script type="application/ld+json">' . wp_json_encode($d, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG) . "</script>\n";
  }

  // ------------------------------------------------------------------ <head>, robots, titles
  public static function separator($sep) { return self::get()['sep']; }
  public static function title_parts($parts) {
    if (isset($parts['site'])) $parts['site'] = self::site_name();
    if (isset($parts['title']) && is_front_page() && !isset($parts['site'])) $parts['site'] = self::site_name();
    return $parts;
  }
  public static function home_title($t) {
    if (!is_front_page() || self::seo_plugin()) return $t;
    $h = trim(self::get()['homeTitle']);
    return $h !== '' ? $h : $t;
  }
  public static function home_desc() { $d = trim(self::get()['homeDesc']); return $d !== '' ? $d : (string) get_bloginfo('description'); }
  public static function share_image() { $i = trim(self::get()['shareImage']); return $i !== '' ? $i : TJ_URL . 'assets/img/og/default.png'; }
  private static function private_page() {
    if (!is_page()) return false;
    $pages = get_option('tj_pages', array());
    $id = (int) get_queried_object_id();
    foreach (self::$PRIVATE as $k) if (!empty($pages[$k]) && (int) $pages[$k] === $id) return true;
    return false;
  }
  public static function robots_meta($r) {
    if (self::get()['hidePrivate'] && self::private_page()) { $r['noindex'] = true; $r['nofollow'] = true; unset($r['max-image-preview']); }
    if (class_exists('TJ_Permalinks') && get_query_var(TJ_Permalinks::QV)) { $ev = TJ_Permalinks::current(); if ($ev && self::event_noindex($ev)) { $r['noindex'] = true; unset($r['max-image-preview']); } }
    return $r;
  }
  public static function head() {
    $s = self::get();
    if (($g = self::code($s['google'])) !== '') echo '<meta name="google-site-verification" content="' . esc_attr($g) . "\" />\n";
    if (($b = self::code($s['bing'])) !== '') echo '<meta name="msvalidate.01" content="' . esc_attr($b) . "\" />\n";
    if (!is_front_page() || self::seo_plugin()) return;
    $d = self::home_desc();
    if ($d !== '') echo '<meta name="description" content="' . esc_attr(self::cut($d, 300)) . "\" />\n";
    if ($s['schemaSite']) {
      $home = home_url('/');
      $logo = class_exists('TJ_Frontend') ? TJ_Frontend::logo() : '';
      $graph = array(array('@type' => 'WebSite', '@id' => $home . '#website', 'name' => self::site_name(), 'url' => $home));
      $orgN = array('@type' => 'Organization', '@id' => $home . '#org', 'name' => self::site_name(), 'url' => $home);
      if ($logo) $orgN['logo'] = $logo;
      $same = array();
      foreach (array('facebook', 'instagram', 'x', 'tiktok') as $k) { $u = function_exists('tjt_social_url') ? tjt_social_url($k, get_theme_mod('tjt_social_' . $k, '')) : ''; if ($u) $same[] = $u; }
      if ($same) $orgN['sameAs'] = $same;
      $graph[] = $orgN;
      echo '<script type="application/ld+json">' . wp_json_encode(array('@context' => 'https://schema.org', '@graph' => $graph), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG) . "</script>\n";
    }
  }
  /** Social preview values for a normal page (used by TJ_Frontend when no SEO plugin is active). */
  public static function page_preview() {
    if (is_front_page()) {
      $t = trim(self::get()['homeTitle']);
      return array('title' => $t !== '' ? $t : wp_strip_all_tags(get_the_title()) . ' ' . self::get()['sep'] . ' ' . self::site_name(), 'desc' => self::home_desc() ?: 'Discover events and buy tickets.', 'image' => has_post_thumbnail() ? get_the_post_thumbnail_url(null, 'large') : self::share_image());
    }
    return array('title' => wp_strip_all_tags(get_the_title()) . ' ' . self::get()['sep'] . ' ' . self::site_name(), 'desc' => get_bloginfo('description') ?: 'Discover events and buy tickets.', 'image' => has_post_thumbnail() ? get_the_post_thumbnail_url(null, 'large') : self::share_image());
  }
  public static function robots_txt($out, $public) {
    if (!$public || !self::get()['sitemap']) return $out;
    return rtrim((string) $out) . "\nSitemap: " . home_url('/' . self::SITEMAP) . "\n";
  }
  public static function yoast_index($xml) {
    if (!self::get()['sitemap']) return $xml;
    return $xml . '<sitemap><loc>' . esc_url(home_url('/' . self::SITEMAP)) . '</loc><lastmod>' . gmdate('c') . "</lastmod></sitemap>\n";
  }

  // ------------------------------------------------------------------ /tj-sitemap.xml
  public static function sitemap_urls() {
    $s = self::get();
    $now = time() * 1000;
    $out = array(array('loc' => home_url('/'), 'changefreq' => 'daily', 'priority' => '1.0'));
    foreach (TJ_Store::events() as $ev) {
      if ($ev['status'] !== 'published' && $ev['status'] !== 'cancelled') continue;
      if (self::event_noindex($ev)) continue;
      $past = TJ_Store::ts_ms($ev['endsAt']) < $now;
      $u = class_exists('TJ_Permalinks') ? TJ_Permalinks::url($ev) : home_url('/');
      if (strpos($u, '#') !== false) continue; // only real addresses can be listed
      $out[] = array('loc' => $u, 'lastmod' => !empty($ev['updatedAt']) ? gmdate('c', (int) (TJ_Store::ts_ms($ev['updatedAt']) / 1000)) : '', 'changefreq' => $past ? 'monthly' : 'daily', 'priority' => $past ? '0.3' : '0.8');
    }
    return $out;
  }
  public static function sitemap_request() {
    if (!isset($_SERVER['REQUEST_URI'])) return;
    $path = (string) wp_parse_url((string) $_SERVER['REQUEST_URI'], PHP_URL_PATH);
    $base = rtrim((string) wp_parse_url(home_url('/'), PHP_URL_PATH), '/');
    if ($path !== $base . '/' . self::SITEMAP) return;
    if (!self::get()['sitemap'] || !get_option('blog_public')) { status_header(404); header('Content-Type: text/plain; charset=utf-8'); echo 'Not found'; exit; }
    status_header(200);
    header('Content-Type: application/xml; charset=utf-8');
    header('X-Robots-Tag: noindex, follow');
    header('Cache-Control: public, max-age=3600');
    echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
    foreach (self::sitemap_urls() as $u) {
      echo '  <url><loc>' . esc_xml($u['loc']) . '</loc>' . (!empty($u['lastmod']) ? '<lastmod>' . esc_xml($u['lastmod']) . '</lastmod>' : '') . '<changefreq>' . $u['changefreq'] . '</changefreq><priority>' . $u['priority'] . "</priority></url>\n";
    }
    echo "</urlset>\n";
    exit;
  }

  // ------------------------------------------------------------------ Admin Panel → SEO
  public static function routes() {
    foreach (array(array('GET', 'r_get'), array('PUT', 'r_put')) as $rt) {
      list($method, $fn) = $rt;
      register_rest_route('tj/v1', '/admin/seo', array('methods' => $method, 'permission_callback' => '__return_true', 'callback' => function ($req) use ($fn) {
        try {
          $u = TJ_Rest::current_user();
          if (!$u) TJ_Rest::fail(401, 'Please log in first');
          if ($u['role'] !== 'admin') TJ_Rest::fail(403, 'Admins only');
          $body = $req->get_method() === 'PUT' ? $req->get_json_params() : array();
          $res = new WP_REST_Response(call_user_func(array('TJ_Seo', $fn), is_array($body) ? $body : array()), 200);
        }
        catch (TJ_Fail $e) { $res = new WP_REST_Response(array('error' => $e->getMessage()), $e->status); }
        catch (Throwable $e) { error_log('[tj seo] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine()); $res = new WP_REST_Response(array('error' => 'Something went wrong'), 500); }
        $res->header('Cache-Control', 'no-store');
        return $res;
      }));
    }
  }
  /** What could hold an event back in Google */
  private static function issues($ev, $title, $desc) {
    $i = array();
    if (empty($ev['imageUrl'])) $i[] = 'No flyer image (Google and social media show a picture)';
    if (self::len(trim((string) $ev['description'])) < 80) $i[] = 'Short description (write 2–3 sentences about the event)';
    if (trim((string) $ev['address']) === '') $i[] = 'No street address for the venue';
    if (self::len($title) > 60) $i[] = 'Search title is long (' . self::len($title) . ' characters; Google shows about 60)';
    if (self::len($desc) > 160) $i[] = 'Search description is long (' . self::len($desc) . ' characters; Google shows about 155)';
    return $i;
  }
  public static function r_get($b) {
    $s = self::get();
    $now = time() * 1000;
    $events = array();
    foreach (TJ_Store::events() as $ev) {
      if (in_array($ev['status'], array('draft', 'private'), true)) continue;
      $end = TJ_Store::ts_ms($ev['endsAt']);
      if ($end < $now - 60 * 86400000) continue; // upcoming + the last 60 days
      $title = self::event_title($ev); $desc = self::event_desc($ev);
      $events[] = array('id' => $ev['id'], 'name' => $ev['title'], 'startsAt' => $ev['startsAt'], 'ended' => $end < $now, 'status' => $ev['status'],
        'url' => class_exists('TJ_Permalinks') ? TJ_Permalinks::url($ev) : '', 'image' => self::event_image($ev),
        'title' => $title, 'desc' => $desc, 'autoTitle' => self::fill($s['eventTitle'], $ev), 'autoDesc' => self::cut(self::fill($s['eventDesc'], $ev), 158),
        'override' => isset($s['events'][$ev['id']]) ? $s['events'][$ev['id']] : null, 'noindex' => self::event_noindex($ev), 'issues' => self::issues($ev, $title, $desc));
    }
    usort($events, function ($a, $b) { if ($a['ended'] !== $b['ended']) return $a['ended'] ? 1 : -1; return strcmp($a['ended'] ? $b['startsAt'] : $a['startsAt'], $a['ended'] ? $a['startsAt'] : $b['startsAt']); });
    $front = (int) get_option('page_on_front');
    return array('settings' => $s, 'events' => $events, 'status' => array(
      'platform' => 'wordpress', 'blogPublic' => (bool) get_option('blog_public'), 'https' => stripos(home_url('/'), 'https://') === 0,
      'seoPlugin' => self::seo_plugin(), 'homeUrl' => home_url('/'), 'siteNameDefault' => get_bloginfo('name'), 'tagline' => get_bloginfo('description'),
      'homeTitleDefault' => ($front ? get_the_title($front) . ' ' : '') . ($front ? $s['sep'] . ' ' : '') . self::site_name(),
      'sitemapUrl' => home_url('/' . self::SITEMAP), 'sitemapCount' => count(self::sitemap_urls()), 'prettyLinks' => class_exists('TJ_Permalinks') && TJ_Permalinks::enabled(),
      'logo' => class_exists('TJ_Frontend') ? TJ_Frontend::logo() : '', 'defaultImage' => TJ_URL . 'assets/img/og/default.png', 'seps' => self::$SEPS,
    ));
  }
  public static function r_put($b) {
    $in = isset($b['settings']) && is_array($b['settings']) ? $b['settings'] : array();
    $cur = self::get();
    $d = self::defaults();
    $txt = function ($v, $max) { return function_exists('mb_substr') ? mb_substr(trim(wp_strip_all_tags((string) $v)), 0, $max) : substr(trim(wp_strip_all_tags((string) $v)), 0, $max); };
    foreach (array('siteName' => 80, 'homeTitle' => 120, 'homeDesc' => 320, 'eventTitle' => 200, 'eventDesc' => 400) as $k => $max) if (array_key_exists($k, $in)) $cur[$k] = $txt($in[$k], $max);
    if (array_key_exists('sep', $in)) $cur['sep'] = in_array($in['sep'], self::$SEPS, true) ? $in['sep'] : '|';
    if (array_key_exists('shareImage', $in)) { $u = trim((string) $in['shareImage']); $cur['shareImage'] = $u === '' ? '' : (preg_match('~^(https?://|/)~i', $u) ? esc_url_raw($u) : ''); if ($u !== '' && $cur['shareImage'] === '') TJ_Rest::fail(400, 'The share image must be a web address (https://…)'); }
    foreach (array('google', 'bing') as $k) if (array_key_exists($k, $in)) $cur[$k] = substr(self::code($in[$k]), 0, 120);
    foreach (array('hidePrivate', 'pastEvents', 'sitemap', 'schemaEvents', 'schemaSite') as $k) if (array_key_exists($k, $in)) $cur[$k] = (bool) $in[$k];
    if (isset($b['event']) && is_array($b['event']) && !empty($b['event']['id'])) {
      $id = (string) $b['event']['id'];
      if (!TJ_Store::get_event($id)) TJ_Rest::fail(404, 'Event not found');
      $o = array('title' => $txt(isset($b['event']['title']) ? $b['event']['title'] : '', 120), 'desc' => $txt(isset($b['event']['desc']) ? $b['event']['desc'] : '', 320), 'noindex' => !empty($b['event']['noindex']));
      if ($o['title'] === '' && $o['desc'] === '' && !$o['noindex']) unset($cur['events'][$id]); else $cur['events'][$id] = $o;
    }
    // forget overrides of deleted events
    foreach (array_keys($cur['events']) as $id) if (!TJ_Store::get_event($id)) unset($cur['events'][$id]);
    if (array_key_exists('blogPublic', $b)) update_option('blog_public', !empty($b['blogPublic']) ? '1' : '0');
    update_option(self::OPT, $cur, true);
    self::$cache = null;
    if (class_exists('TJ_Rest')) TJ_Rest::bump_cache();
    do_action('litespeed_purge_all');
    return self::r_get(array());
  }
}
