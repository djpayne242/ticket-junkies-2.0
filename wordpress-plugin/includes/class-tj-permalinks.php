<?php
/**
 * Pretty event addresses: https://site.com/event/dj-payne-birthday-celebration/
 *  - every event gets a "slug" made from its title (unique; "-2", "-3" … for repeats). It is fixed once the event
 *    is published, so shared links keep working even if the title is edited later.
 *  - /event/<slug>/ opens the Event page showing that event; the address bar shows that link.
 *  - link previews (Facebook, WhatsApp, X, iMessage) get the event's title, date, flyer.
 *  - old links (/event/#/event/evt_…, /e/evt_…) keep working.
 */
if (!defined('ABSPATH')) exit;

class TJ_Permalinks {
  const QV = 'tj_event_slug';
  private static $ev = false; // event of the current /event/<slug>/ request (null = not found)

  public static function init() {
    add_filter('query_vars', function ($v) { $v[] = self::QV; return $v; });
    add_action('init', array(__CLASS__, 'rewrite'), 20);
    add_action('init', array(__CLASS__, 'backfill'), 30);
    add_filter('redirect_canonical', function ($r) { return get_query_var(self::QV) ? false : $r; });
    add_action('template_redirect', array(__CLASS__, 'request'), 1);
    add_action('init', array(__CLASS__, 'sub_gate'), 1); // v3.0.15: <event-name>.ticketjunkies.com
  }

  // ---------- v3.0.15: event-name links https://afro-nights-party.ticketjunkies.com/ ----------
  // Admin → Settings → 🔗 Event links (option tj_event_links). Needs a wildcard DNS record + certificate for *.domain
  // pointing at this WordPress; off until the admin switches it on. Opening the link sends the visitor to /event/<slug>/.
  public static function links() {
    $o = get_option('tj_event_links', array());
    return array('subdomains' => !empty($o['subdomains']), 'domain' => isset($o['domain']) ? (string) $o['domain'] : '');
  }
  public static function site_host() { return strtolower((string) wp_parse_url(home_url(), PHP_URL_HOST)); }
  public static function base_domain() {
    $d = self::links()['domain'];
    if ($d === '') $d = self::site_host();
    return strtolower(preg_replace('~^www\.~i', '', $d));
  }
  public static function sub_label($slug) { return rtrim(substr(strtolower((string) $slug), 0, 63), '-'); }
  public static function sub_url($ev) {
    if (!$ev || empty($ev['slug']) || !self::links()['subdomains'] || in_array($ev['status'], array('draft', 'private'), true) || self::base_domain() === '') return '';
    $p = wp_parse_url(home_url());
    return $p['scheme'] . '://' . self::sub_label($ev['slug']) . '.' . self::base_domain() . (isset($p['port']) ? ':' . $p['port'] : '') . '/';
  }
  public static function sub_gate() {
    $host = strtolower(trim(explode(':', (string) (isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : ''))[0]));
    $dom = self::base_domain();
    if ($dom === '' || substr($host, -strlen('.' . $dom)) !== '.' . $dom) return;
    $label = substr($host, 0, -strlen('.' . $dom));
    if ($label === '' || strpos($label, '.') !== false || $label === 'www') return;
    nocache_headers();
    if (isset($_GET['tj_sub_ping'])) { status_header(200); header('Content-Type: text/plain'); echo 'tj-sub-ok'; exit; }
    $to = home_url('/');
    foreach (TJ_Store::events() as $e) if (!empty($e['slug']) && self::sub_label($e['slug']) === $label && !in_array($e['status'], array('draft', 'private'), true)) { $to = self::url($e); break; }
    wp_redirect($to, 302, 'TicketJunkies');
    exit;
  }

  // ---------- slugs ----------
  public static function slugify($title) {
    $s = function_exists('remove_accents') ? remove_accents((string) $title) : (string) $title;
    $s = strtolower(preg_replace('~[\'’]~u', '', $s));
    $s = trim(preg_replace('~[^a-z0-9]+~', '-', $s), '-');
    if (strlen($s) > 70) $s = rtrim(substr($s, 0, 70), '-');
    return $s !== '' ? $s : 'event';
  }
  /** Called by TJ_Store::save_event(): give the event its slug (kept once published). */
  public static function with_slug($ev) {
    if (!empty($ev['slug']) && $ev['status'] !== 'draft') return $ev;
    $base = self::slugify(isset($ev['title']) ? $ev['title'] : '');
    if (!empty($ev['slug']) && preg_match('~^' . preg_quote($base, '~') . '(-\d+)?$~', $ev['slug'])) return $ev; // still fits the title
    $taken = array();
    foreach (TJ_Store::events() as $o) if ($o['id'] !== $ev['id'] && !empty($o['slug'])) $taken[$o['slug']] = true;
    $slug = $base; $n = 2;
    while (isset($taken[$slug]) || preg_match('~^evt_~', $slug)) $slug = $base . '-' . $n++;
    $ev['slug'] = $slug;
    return $ev;
  }
  /** Existing events get their slug once (oldest first, so the first event keeps the plain name). */
  public static function backfill() {
    if (get_option('tj_slugs_v1') === 'done' || !class_exists('TJ_Store')) return;
    $evs = TJ_Store::events();
    usort($evs, function ($a, $b) { return strcmp((string) (isset($a['createdAt']) ? $a['createdAt'] : ''), (string) (isset($b['createdAt']) ? $b['createdAt'] : '')); });
    foreach ($evs as $e) if (empty($e['slug'])) TJ_Store::save_event($e);
    update_option('tj_slugs_v1', 'done', false);
  }
  public static function find($slug) {
    $slug = strtolower((string) $slug);
    if ($slug === '') return null;
    foreach (TJ_Store::events() as $e) if (!empty($e['slug']) && $e['slug'] === $slug) return $e;
    return null;
  }

  // ---------- addresses ----------
  private static function event_page_id() {
    $p = get_option('tj_pages', array());
    $id = !empty($p['event']) ? (int) $p['event'] : 0;
    return $id && get_post_status($id) === 'publish' ? $id : 0;
  }
  public static function enabled() { return (bool) get_option('permalink_structure') && self::event_page_id(); }
  /** https://site/event/<slug>/ (or the old hash address when pretty links can't be used). */
  public static function url($ev) {
    if ($ev && !empty($ev['slug']) && self::enabled()) return trailingslashit(get_permalink(self::event_page_id())) . $ev['slug'] . '/';
    return function_exists('tj_route_url') ? tj_route_url('#/event/' . ($ev ? $ev['id'] : '')) : home_url('/');
  }
  public static function rewrite() {
    $pid = self::event_page_id();
    if (!$pid || !get_option('permalink_structure')) return;
    $uri = get_page_uri($pid);
    if (!$uri) return;
    $key = '^' . preg_quote($uri, '~') . '/([a-z0-9][a-z0-9-]*)/?$';
    add_rewrite_rule($key, 'index.php?page_id=' . $pid . '&' . self::QV . '=$matches[1]', 'top');
    $rules = get_option('rewrite_rules');
    if (is_array($rules) && !isset($rules[$key])) flush_rewrite_rules(false);
  }

  // ---------- the /event/<slug>/ request ----------
  public static function current() {
    if (self::$ev === false) { $s = get_query_var(self::QV); self::$ev = $s ? self::find($s) : null; }
    return self::$ev;
  }
  public static function request() {
    if (!get_query_var(self::QV)) return;
    $ev = self::current();
    if (!$ev) { status_header(404); return; }
    if (in_array($ev['status'], array('draft', 'private'), true)) return; // drafts and private events: the app shows them to their organizer only, no preview tags
    add_filter('pre_get_document_title', function () use ($ev) { return class_exists('TJ_Seo') ? TJ_Seo::event_title($ev) : $ev['title'] . ' | ' . get_bloginfo('name'); }, 99);
    add_filter('jetpack_enable_open_graph', '__return_false');
    add_filter('wpseo_opengraph_url', function () use ($ev) { return self::url($ev); });
    remove_action('wp_head', 'rel_canonical');
    add_action('wp_head', function () use ($ev) { echo self::head_tags($ev); }, 1); // phpcs:ignore -- escaped inside
  }
  private static function head_tags($ev) {
    $h = function ($s) { return esc_attr((string) $s); };
    $url = self::url($ev);
    $price = '';
    $open = array();
    foreach ($ev['tiers'] as $t) if ((isset($t['visibility']) ? $t['visibility'] : '') !== 'private' && empty($t['cancelled']) && empty($t['deleted']) && $t['quantity'] > $t['sold']) $open[] = (float) $t['price'];
    if ($open) { $min = min($open); $price = $min == 0 ? 'Free entry' : 'Tickets from $' . number_format($min, 2, '.', ''); } else $price = 'Sold out';
    $txt = preg_replace('/\s+/u', ' ', (string) $ev['description']);
    $txt = function_exists('mb_substr') ? mb_substr($txt, 0, 140) : substr($txt, 0, 140);
    $desc = '📅 ' . TJ_Notify::when($ev['startsAt']) . ' · 📍 ' . implode(', ', array_filter(array($ev['venue'], $ev['city']), 'strlen')) . ' · 🎟️ ' . $price . ($ev['status'] === 'cancelled' ? ' · CANCELLED' : '') . '. ' . $txt;
    $img = !empty($ev['imageShareUrl']) ? $ev['imageShareUrl'] : (!empty($ev['imageUrl']) ? $ev['imageUrl'] : '');
    if ($img && strpos($img, '/') === 0) $img = untrailingslashit(home_url()) . $img;
    $site = get_bloginfo('name') ?: 'TicketJunkies.com';
    $ogTitle = $ev['title'];
    // Admin Panel → SEO: search title/description templates, per-event text, default share image and Google event data
    $ld = '';
    if (class_exists('TJ_Seo')) {
      $desc = TJ_Seo::event_desc($ev);
      $site = TJ_Seo::site_name();
      $img = TJ_Seo::event_image($ev);
      $o = TJ_Seo::get()['events'][$ev['id']]['title'] ?? '';
      if (trim((string) $o) !== '') $ogTitle = $o;
      $ld = TJ_Seo::event_jsonld($ev, $url, $img);
    }
    return "\n<link rel=\"canonical\" href=\"" . esc_url($url) . "\">\n"
      . '<meta name="description" content="' . $h($desc) . "\">\n"
      . '<meta property="og:type" content="website"><meta property="og:site_name" content="' . $h($site) . '">'
      . '<meta property="og:title" content="' . $h($ogTitle) . '"><meta property="og:description" content="' . $h($desc) . '">'
      . '<meta property="og:url" content="' . esc_url($url) . '">' . ($img ? '<meta property="og:image" content="' . esc_url($img) . '"><meta property="og:image:alt" content="' . $h($ev['title']) . '">' : '') . "\n"
      . '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="' . $h($ogTitle) . '"><meta name="twitter:description" content="' . $h($desc) . '">' . ($img ? '<meta name="twitter:image" content="' . esc_url($img) . '">' : '') . "\n"
      . '<meta property="event:start_time" content="' . $h($ev['startsAt']) . '"><meta property="event:end_time" content="' . $h($ev['endsAt']) . "\">\n" . $ld;
  }
  /** For TJ_CONFIG: which event this page shows, and the pretty-link base. */
  public static function config() {
    $c = array();
    $ev = get_query_var(self::QV) ? self::current() : null;
    if ($ev) {
      $c['eventRoute'] = array('path' => (string) wp_parse_url(self::url($ev), PHP_URL_PATH), 'hash' => '#/event/' . $ev['id']);
    }
    return $c;
  }
}
