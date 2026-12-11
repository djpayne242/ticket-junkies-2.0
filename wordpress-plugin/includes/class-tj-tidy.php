<?php
/**
 * v3.0.16: keeps every page in the TicketJunkies look, also the ones WordPress / WooCommerce make on their own.
 *  - WooCommerce product pages (/product/…): ticket and add-on products open their event page; printed tickets open
 *    Organizer → Printed tickets. The shop and product category pages open the events on the home page.
 *  - Empty cart "Return to shop" → "Browse events" (home page).
 *  - Leftover copies of the Ticket Cart page (ticket-cart-2, -3 …) open the real Ticket Cart.
 *  - A Thank-you page with no content shows a TicketJunkies thank-you card.
 *  - wp-login.php (log in / lost password) in the TicketJunkies colours and logo.
 * Nothing is deleted: your pages and products stay as they are.
 */
if (!defined('ABSPATH')) exit;

class TJ_Tidy {
  public static function init() {
    add_action('template_redirect', array(__CLASS__, 'redirects'), 2);
    add_filter('woocommerce_return_to_shop_redirect', function () { return home_url('/'); });
    add_filter('woocommerce_return_to_shop_text', function () { return 'Browse events'; });
    // block cart (Cart block's empty state): same button, same text
    add_filter('render_block', function ($html, $block) {
      if (empty($block['blockName']) || strpos($block['blockName'], 'woocommerce/') !== 0 || strpos($html, 'Return to shop') === false) return $html;
      $shop = function_exists('wc_get_page_permalink') ? wc_get_page_permalink('shop') : '';
      if ($shop) $html = str_replace(array('href="' . esc_url($shop) . '"', "href='" . esc_url($shop) . "'"), 'href="' . esc_url(home_url('/')) . '"', $html);
      return str_replace('>Return to shop<', '>Browse events<', $html);
    }, 10, 2);
    add_filter('the_content', array(__CLASS__, 'thank_you'), 99999);
    add_action('login_enqueue_scripts', array(__CLASS__, 'login_css'));
    add_filter('login_headerurl', function () { return home_url('/'); });
    add_filter('login_headertext', function () { return get_bloginfo('name') ?: 'TicketJunkies'; });
  }

  private static function page_url($key) {
    $p = get_option('tj_pages', array());
    return !empty($p[$key]) && get_post_status((int) $p[$key]) === 'publish' ? get_permalink((int) $p[$key]) : '';
  }
  private static function go($url, $code = 302) {
    if (!$url || headers_sent()) return;
    wp_safe_redirect($url, $code, 'TicketJunkies');
    exit;
  }

  public static function redirects() {
    if (is_admin() || wp_doing_ajax() || (defined('REST_REQUEST') && REST_REQUEST) || is_preview()) return;
    if (!isset($_SERVER['REQUEST_METHOD']) || strtoupper((string) $_SERVER['REQUEST_METHOD']) !== 'GET') return;
    if (current_user_can('edit_products') && isset($_GET['tj_raw'])) return; // admins can still look at the raw page with ?tj_raw=1
    if (function_exists('is_product') && is_product()) {
      $pid = (int) get_queried_object_id();
      if (get_post_meta($pid, '_tj_print', true)) { $o = self::page_url('organizer'); self::go($o ? $o . '#/print' : home_url('/')); }
      $eid = (string) get_post_meta($pid, '_tj_event_id', true);
      $ev = $eid !== '' && class_exists('TJ_Store') ? TJ_Store::get_event($eid) : null;
      if ($ev && !in_array($ev['status'], array('draft'), true) && class_exists('TJ_Permalinks')) self::go(TJ_Permalinks::url($ev), 301);
      self::go(home_url('/'));
    }
    if ((function_exists('is_shop') && is_shop()) || (function_exists('is_product_taxonomy') && is_product_taxonomy())) self::go(home_url('/'));
    if (is_page()) {
      $p = get_queried_object();
      $cart = get_option('tj_pages', array());
      $cid = !empty($cart['checkout']) ? (int) $cart['checkout'] : 0;
      if ($p && $cid && (int) $p->ID !== $cid && preg_match('~^ticket-cart-\d+$~', (string) $p->post_name)) self::go(get_permalink($cid), 301);
    }
  }

  /** A Thank-you page that shows nothing gets a TicketJunkies thank-you card. */
  public static function thank_you($c) {
    if (!is_page() || !in_the_loop() || !is_main_query()) return $c;
    $p = get_queried_object();
    if (!$p || !preg_match('~^(thank-you|thankyou|thanks)(-\d+)?$~', (string) $p->post_name)) return $c;
    if (trim(wp_strip_all_tags((string) $c)) !== '') return $c;
    $mine = self::page_url('tickets');
    return $c . '<div class="tj-root tj-thanks-page"><div class="form-page"><div class="form-card" style="text-align:center">'
      . '<div style="font-size:3rem;line-height:1">🎉</div><h1 class="display" style="font-size:2rem;margin:10px 0 6px">Thank you!</h1>'
      . '<p class="muted">Your order is complete. Your tickets are in your email and in <strong>My Dashboard</strong>, ready to show at the door.</p>'
      . '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:16px">'
      . ($mine ? '<a class="btn btn-primary" href="' . esc_url($mine . '#/tickets') . '">🎟️ My Dashboard</a>' : '')
      . '<a class="btn btn-ghost" href="' . esc_url(home_url('/')) . '">Browse events</a></div></div></div></div>';
  }

  /** wp-login.php in the TicketJunkies look (dark page, logo, orange buttons). */
  public static function login_css() {
    $logo = method_exists('TJ_Frontend', 'logo') ? TJ_Frontend::logo() : '';
    $css = 'body.login{background:#0d1017;color:#e8ecf3;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}'
      . '.login h1 a{' . ($logo ? 'background-image:url(' . esc_url($logo) . ');' : '') . 'background-size:contain;background-position:center;width:280px;height:64px;margin-bottom:18px}'
      . '.login form{background:#161b26;border:1px solid #2a3243;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.35);padding:26px 24px}'
      . '.login label{color:#cfd6e3;font-weight:600}'
      . '.login form .input,.login input[type=text],.login input[type=password],.login input[type=email]{background:#0f131c;border:1px solid #2a3243;color:#e8ecf3;border-radius:10px;box-shadow:none}'
      . '.login form .input:focus,.login input:focus{border-color:#eb742a;box-shadow:0 0 0 3px rgba(235,116,42,.25)}'
      . '.wp-core-ui .button-primary{background:#eb742a;border-color:#eb742a;border-radius:10px;font-weight:700;text-shadow:none;box-shadow:none}'
      . '.wp-core-ui .button-primary:hover,.wp-core-ui .button-primary:focus{background:#d9661f;border-color:#d9661f}'
      . '.login .button.wp-hide-pw .dashicons{color:#eb742a}'
      . '.login #nav a,.login #backtoblog a,.login .privacy-policy-link{color:#9fb4d6}.login #nav a:hover,.login #backtoblog a:hover{color:#eb742a}'
      . '.login .message,.login .notice,.login .success,.login #login_error{background:#161b26;color:#e8ecf3;border-left-color:#eb742a;border-radius:10px}'
      . '.login .language-switcher{display:none}';
    echo '<style id="tj-login-look">' . $css . '</style>'; // phpcs:ignore -- static CSS
  }
}
