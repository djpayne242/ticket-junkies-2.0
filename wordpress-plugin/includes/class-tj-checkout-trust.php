<?php
/**
 * Secure Checkout (WooCommerce) extras:
 *  - coupon box always open, with a plain "Have a coupon?" title (no "Click here to enter your code" link)
 *  - "We accept all major credit cards" with Visa, Mastercard and American Express logos just above "Place order"
 *  - a "Your purchase is safe & secure" badge under the two checkout columns
 * Works with any theme (the TicketJunkies theme, Hello Elementor, …) and in day and night mode.
 */
if (!defined('ABSPATH')) exit;

class TJ_Checkout_Trust {
  public static function init() {
    if (!class_exists('WooCommerce')) { add_action('woocommerce_loaded', array(__CLASS__, 'hooks')); return; }
    self::hooks();
  }
  public static function hooks() {
    static $done = false;
    if ($done) return;
    $done = true;
    add_filter('woocommerce_checkout_coupon_message', array(__CLASS__, 'coupon_message'), 20);
    add_action('woocommerce_review_order_before_submit', array(__CLASS__, 'cards'), 5);
    add_action('woocommerce_after_checkout_form', array(__CLASS__, 'badge'), 5);
    add_action('wp_head', array(__CLASS__, 'styles'), 99);
  }
  private static function on_checkout() {
    return function_exists('is_checkout') && is_checkout() && !(function_exists('is_order_received_page') && is_order_received_page());
  }

  public static function coupon_message() { return esc_html__('Have a coupon?', 'ticketjunkies'); }

  /** Card logos (drawn as SVG so they stay sharp at any size). */
  public static function card_logos() {
    $visa = '<svg class="tj-card" viewBox="0 0 64 40" role="img" aria-label="Visa"><rect width="64" height="40" rx="6" fill="#fff"/><rect x=".5" y=".5" width="63" height="39" rx="5.5" fill="none" stroke="#d9dce3"/>'
      . '<text x="32" y="26.5" text-anchor="middle" font-family="Arial Black,Arial,Helvetica,sans-serif" font-size="17" font-weight="900" font-style="italic" letter-spacing=".5" fill="#1a1f71">VISA</text>'
      . '<rect x="10" y="31" width="44" height="2.4" rx="1.2" fill="#f7b600"/></svg>';
    $mc = '<svg class="tj-card" viewBox="0 0 64 40" role="img" aria-label="Mastercard"><rect width="64" height="40" rx="6" fill="#fff"/><rect x=".5" y=".5" width="63" height="39" rx="5.5" fill="none" stroke="#d9dce3"/>'
      . '<circle cx="26" cy="20" r="11" fill="#eb001b"/><circle cx="38" cy="20" r="11" fill="#f79e1b"/>'
      . '<path d="M32 10.78A11 11 0 0 1 32 29.22A11 11 0 0 1 32 10.78Z" fill="#ff5f00"/></svg>';
    $amex = '<svg class="tj-card" viewBox="0 0 64 40" role="img" aria-label="American Express"><rect width="64" height="40" rx="6" fill="#016fd0"/>'
      . '<rect x="5" y="7" width="54" height="26" rx="3" fill="none" stroke="#fff" stroke-width="1.4"/>'
      . '<text x="32" y="19" text-anchor="middle" font-family="Arial Black,Arial,Helvetica,sans-serif" font-size="7.6" font-weight="900" textLength="46" lengthAdjust="spacingAndGlyphs" fill="#fff">AMERICAN</text>'
      . '<text x="32" y="29" text-anchor="middle" font-family="Arial Black,Arial,Helvetica,sans-serif" font-size="7.6" font-weight="900" textLength="40" lengthAdjust="spacingAndGlyphs" fill="#fff">EXPRESS</text></svg>';
    return $visa . $mc . $amex;
  }

  /** Just above "Place order". */
  public static function cards() {
    echo '<div class="tj-cards" aria-label="' . esc_attr__('Accepted cards', 'ticketjunkies') . '">'
      . '<p class="tj-cards-title">' . esc_html__('We accept all major credit cards', 'ticketjunkies') . '</p>'
      . '<div class="tj-cards-row">' . self::card_logos() . '</div>'
      . '<p class="tj-cards-names">Visa · Mastercard · American Express</p>'
      . '</div>';
  }

  /** Under the two checkout columns. */
  public static function badge() {
    $ssl = is_ssl();
    $shield = '<svg viewBox="0 0 48 56" aria-hidden="true"><path d="M24 2 4 9v15c0 13.3 8.5 25.5 20 30 11.5-4.5 20-16.7 20-30V9L24 2Z" fill="url(#tjShieldG)"/><defs><linearGradient id="tjShieldG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#84d65f"/><stop offset="1" stop-color="#3f8a22"/></linearGradient></defs>'
      . '<path d="m15 28 6.5 6.5L34 22" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    $lock = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="11" rx="2.5" fill="currentColor"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>';
    $card = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M2.5 9.5h19" stroke="currentColor" stroke-width="3"/></svg>';
    $ticket = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h15A1.5 1.5 0 0 1 21 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 16.5V14a2 2 0 0 0 0-4Z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M14 6.5v11" stroke="currentColor" stroke-width="2" stroke-dasharray="2 2"/></svg>';
    echo '<section class="tj-secure" aria-label="' . esc_attr__('Secure checkout', 'ticketjunkies') . '">'
      . '<div class="tj-secure-head"><span class="tj-secure-shield">' . $shield . '</span><div>'
      . '<h3>' . esc_html__('Your purchase is safe & secure', 'ticketjunkies') . '</h3>'
      . '<p>' . esc_html__('Shop with confidence. Every TicketJunkies order is protected from start to finish.', 'ticketjunkies') . '</p>'
      . '<div class="tj-secure-pills">'
      . '<span class="tj-pill">' . $lock . ($ssl ? esc_html__('SSL secured', 'ticketjunkies') : esc_html__('Secure checkout', 'ticketjunkies')) . '</span>'
      . '<span class="tj-pill">' . $shield . esc_html__('Safe checkout', 'ticketjunkies') . '</span>'
      . '<span class="tj-pill">' . $card . esc_html__('Trusted payments', 'ticketjunkies') . '</span>'
      . '</div></div></div>'
      . '<ul class="tj-secure-list">'
      . '<li><span class="tj-ico">' . $lock . '</span><div><strong>' . esc_html__('Encrypted connection', 'ticketjunkies') . '</strong><span>' . ($ssl ? esc_html__('Your details travel over a secure, encrypted (SSL) connection.', 'ticketjunkies') : esc_html__('Your details are sent securely to our payment provider.', 'ticketjunkies')) . '</span></div></li>'
      . '<li><span class="tj-ico">' . $card . '</span><div><strong>' . esc_html__('Secure card payments', 'ticketjunkies') . '</strong><span>' . esc_html__('Card payments are handled by our secure payment provider. TicketJunkies never stores your full card number.', 'ticketjunkies') . '</span></div></li>'
      . '<li><span class="tj-ico">' . $ticket . '</span><div><strong>' . esc_html__('Real tickets, delivered fast', 'ticketjunkies') . '</strong><span>' . esc_html__('Your QR tickets are emailed to you as soon as your payment is confirmed.', 'ticketjunkies') . '</span></div></li>'
      . '</ul>'
      . '<div class="tj-secure-cards">' . self::card_logos() . '</div>'
      . '</section>';
  }

  public static function styles() {
    if (!self::on_checkout()) return;
    $ink = 'var(--tjt-ink, #1b1f2a)'; $muted = 'var(--tjt-muted, #6b7280)'; $card = 'var(--tjt-card, #fff)'; $line = 'var(--tjt-line, #e5e7eb)'; $r = 'var(--tjt-radius, 14px)';
    $css = "
/* coupon: always open, plain title */
.woocommerce-checkout .woocommerce-form-coupon-toggle .woocommerce-info{background:none!important;border:0!important;box-shadow:none!important;padding:0!important;margin:0 0 10px!important;font-size:1.3rem;font-weight:800;line-height:1.25;color:$ink}
.woocommerce-checkout .woocommerce-form-coupon-toggle .woocommerce-info::before{display:none!important}
.woocommerce-checkout form.checkout_coupon{display:flex!important;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 26px!important;padding:16px!important;border:1px solid $line!important;border-radius:$r!important;background:$card;box-shadow:var(--tjt-shadow,none)}
.woocommerce-checkout form.checkout_coupon>p:not(.form-row){flex:1 0 100%;margin:0}
.woocommerce-checkout form.checkout_coupon .form-row{float:none!important;width:auto!important;margin:0!important;padding:0!important}
.woocommerce-checkout form.checkout_coupon .form-row-first{flex:1 1 220px}
.woocommerce-checkout form.checkout_coupon .form-row-last{flex:0 0 auto}
.woocommerce-checkout form.checkout_coupon .form-row-last .button{min-height:46px;white-space:nowrap}
.woocommerce-checkout form.checkout_coupon .clear{display:none}
/* accepted cards above Place order */
.woocommerce-checkout .tj-cards{margin:2px 0 16px;padding:14px 12px 10px;border:1px solid $line;border-radius:12px;background:$card;text-align:center}
.woocommerce-checkout .tj-cards-title{margin:0 0 10px!important;font-weight:800;font-size:.98rem;color:$ink}
.woocommerce-checkout .tj-cards-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;max-width:300px;margin:0 auto}
.woocommerce-checkout .tj-cards-row .tj-card{display:block;width:100%;height:auto;aspect-ratio:64/40;border-radius:6px;box-shadow:0 1px 3px rgba(0,0,0,.18)}
.woocommerce-checkout .tj-cards-names{margin:8px 0 0!important;font-size:.8rem;color:$muted}
/* safe & secure badge under the two columns */
.woocommerce-checkout .tj-secure{clear:both;margin:28px 0 8px;padding:clamp(18px,3vw,28px);border:1px solid $line;border-radius:$r;background:linear-gradient(135deg,rgba(132,214,95,.12),rgba(55,110,184,.08) 60%,rgba(235,116,42,.08));color:$ink;box-shadow:var(--tjt-shadow,none)}
.woocommerce-checkout .tj-secure-head{display:flex;align-items:center;gap:16px;justify-content:center;text-align:left}
.woocommerce-checkout .tj-secure-shield svg{width:56px;height:64px;display:block;filter:drop-shadow(0 4px 10px rgba(63,138,34,.35))}
.woocommerce-checkout .tj-secure h3{margin:0 0 4px;font-size:1.35rem;font-weight:800;color:$ink}
.woocommerce-checkout .tj-secure-head p{margin:0 0 10px;color:$muted}
.woocommerce-checkout .tj-secure-pills{display:flex;flex-wrap:wrap;gap:8px}
.woocommerce-checkout .tj-pill{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;background:#3f8a22;color:#fff;font-size:.78rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase}
.woocommerce-checkout .tj-pill svg{width:15px;height:15px;flex:none}
.woocommerce-checkout .tj-pill:nth-child(2){background:#376eb8}
.woocommerce-checkout .tj-pill:nth-child(3){background:#eb742a}
.woocommerce-checkout .tj-secure-list{list-style:none;margin:20px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}
.woocommerce-checkout .tj-secure-list li{display:flex;gap:12px;align-items:flex-start;margin:0;padding:14px;border-radius:12px;background:$card;border:1px solid $line}
.woocommerce-checkout .tj-secure-list .tj-ico{flex:none;width:38px;height:38px;border-radius:10px;display:grid;place-items:center;background:rgba(132,214,95,.18);color:#3f8a22}
.woocommerce-checkout .tj-secure-list .tj-ico svg{width:20px;height:20px}
.woocommerce-checkout .tj-secure-list strong{display:block;margin-bottom:2px}
.woocommerce-checkout .tj-secure-list span{font-size:.9rem;color:$muted;line-height:1.45}
.woocommerce-checkout .tj-secure-cards{display:flex;justify-content:center;gap:10px;margin-top:18px}
.woocommerce-checkout .tj-secure-cards .tj-card{width:58px;height:auto;aspect-ratio:64/40;border-radius:6px;box-shadow:0 1px 3px rgba(0,0,0,.18)}
:root[data-theme=dark] .woocommerce-checkout .tj-secure-list .tj-ico{color:#9be37a}
@media (min-width:960px){.woocommerce-checkout form.checkout+.tj-secure,.woocommerce-checkout .tj-secure{grid-column:1/-1}}
@media (max-width:600px){.woocommerce-checkout .tj-secure-head{flex-direction:column;text-align:center}.woocommerce-checkout .tj-secure-pills{justify-content:center}}
";
    echo '<style id="tj-checkout-trust">' . preg_replace('/\s*\n\s*/', '', $css) . "</style>\n";
  }
}
