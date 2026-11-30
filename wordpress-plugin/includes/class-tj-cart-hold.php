<?php
/**
 * 10-minute ticket hold on the WooCommerce Secure Checkout page.
 * The TicketJunkies cart starts a 10-minute timer when the first ticket is added. When the buyer continues to
 * the store checkout, the same deadline is kept: a countdown is shown there, and when it runs out the tickets
 * are removed from the store cart (also checked by the server when "Place order" is pressed).
 */
if (!defined('ABSPATH')) exit;

class TJ_Cart_Hold {
  const MS = 600000; // 10 minutes

  public static function init() {
    if (!class_exists('WooCommerce')) { add_action('woocommerce_loaded', array(__CLASS__, 'hooks')); return; }
    self::hooks();
  }
  public static function hooks() {
    static $done = false;
    if ($done) return;
    $done = true;
    add_action('template_redirect', array(__CLASS__, 'check_page'), 20);
    add_action('woocommerce_before_checkout_form', array(__CLASS__, 'box'), 1);
    add_action('woocommerce_after_checkout_validation', array(__CLASS__, 'validate'), 5, 2);
  }

  /** Called after the tickets are put in the store cart. $hold_ms = the TicketJunkies cart deadline (ms). */
  public static function start($hold_ms) {
    if (!function_exists('WC') || !WC()->session) return;
    $now = time();
    $until = $hold_ms ? (int) floor(((float) $hold_ms) / 1000) : 0;
    if ($until <= $now || $until > $now + self::MS / 1000) $until = $now + self::MS / 1000; // missing / odd value: a fresh 10 minutes
    WC()->session->set('tj_hold_until', $until);
  }
  private static function until() {
    return function_exists('WC') && WC()->session ? (int) WC()->session->get('tj_hold_until') : 0;
  }
  private static function ticket_keys() {
    $keys = array();
    if (!function_exists('WC') || !WC()->cart) return $keys;
    foreach (WC()->cart->get_cart() as $k => $item) if (isset($item['tj'])) $keys[] = $k;
    return $keys;
  }
  private static function expired() {
    $u = self::until();
    return $u && time() >= $u && self::ticket_keys();
  }
  /** Time ran out: take the tickets out of the store cart. */
  private static function release() {
    foreach (self::ticket_keys() as $k) WC()->cart->remove_cart_item($k);
    WC()->session->set('tj_hold_until', null);
  }
  private static function cart_url() { return function_exists('tj_route_url') ? tj_route_url('#/cart') : home_url('/'); }

  /** Any page opened after the time ran out → tickets removed from the store cart; the checkout goes back to the TicketJunkies cart. */
  public static function check_page() {
    if (!function_exists('is_checkout') || (function_exists('is_order_received_page') && is_order_received_page()) || (function_exists('is_wc_endpoint_url') && is_wc_endpoint_url('order-pay'))) return;
    if (!self::expired()) return;
    self::release();
    if (!is_checkout()) return;
    wp_safe_redirect(add_query_arg('tj_expired', '1', self::cart_url()));
    exit;
  }

  public static function box() {
    $u = self::until();
    if (!$u || !self::ticket_keys()) return;
    $left = max(0, $u - time());
    $cart = self::cart_url();
    ?>
<div class="tj-hold" id="tjHold" role="timer">
  <span class="tj-hold-ico" aria-hidden="true">⏳</span>
  <div><strong>Your tickets are held for <span id="tjHoldTime"><?php echo esc_html(floor($left / 60) . ':' . str_pad((string) ($left % 60), 2, '0', STR_PAD_LEFT)); ?></span></strong>
  <span class="tj-hold-sub">Complete your purchase before the timer runs out, or your tickets will be removed from your cart.</span></div>
</div>
<style>
.tj-hold{display:flex;gap:12px;align-items:center;margin:0 0 20px;padding:12px 16px;border-radius:14px;background:rgba(235,116,42,.10);border:1px solid rgba(235,116,42,.45);color:var(--tjt-ink,#1b1f2a)}
.tj-hold-ico{font-size:24px;line-height:1;flex:none}
.tj-hold strong{display:block;font-size:1.02rem}
.tj-hold #tjHoldTime{font-variant-numeric:tabular-nums;color:#eb742a;font-size:1.15em}
.tj-hold-sub{display:block;color:var(--tjt-muted,#6b7280);font-size:.88rem}
.tj-hold.low{background:rgba(220,53,69,.12);border-color:rgba(220,53,69,.55)}
.tj-hold.low #tjHoldTime{color:#dc3545}
</style>
<script data-tj-keep>
(function () {
  var end = Date.now() + <?php echo (int) $left; ?> * 1000, el = document.getElementById('tjHoldTime'), box = document.getElementById('tjHold');
  var t = setInterval(function () {
    var s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    el.textContent = Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
    box.classList.toggle('low', s <= 60);
    if (s <= 0) {
      clearInterval(t);
      try { localStorage.removeItem('tj_basket'); localStorage.removeItem('tj_cart_hold'); localStorage.setItem('tj_cart_expired', String(Date.now())); } catch (e) {}
      location.href = <?php echo wp_json_encode(add_query_arg('tj_expired', '1', $cart)); ?>; // the server removes the tickets from the store cart when that page opens
    }
  }, 1000);
})();
</script>
<?php
  }

  /** "Place order" after the time ran out is refused. */
  public static function validate($data, $errors) {
    if (!self::expired()) return;
    self::release();
    $errors->add('tj_hold', '<strong>Time\'s up.</strong> Your tickets were held for 10 minutes and have been removed from your cart. <a href="' . esc_url(self::cart_url()) . '">Pick your tickets again</a>.');
  }
}
