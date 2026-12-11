<?php
/**
 * Plugin Name: TicketJunkies – Event Ticketing for Elementor
 * Description: Complete event ticketing (events, ticket types, checkout, QR tickets, organizer & attendee dashboards, reports, admin panel) with drag-and-drop Elementor widgets.
 * Version: 3.0.17
 * Author: Dj Payne Events
 * Requires at least: 6.0
 * Requires PHP: 7.4
 * Text Domain: ticketjunkies
 * Plugin URI: https://github.com/djpayne242/ticket-junkies-2.0
 * Update URI: https://github.com/djpayne242/ticket-junkies-2.0
 */
if (!defined('ABSPATH')) exit;

define('TJ_VERSION', '3.0.17');
define('TJ_FILE', __FILE__);
define('TJ_DIR', plugin_dir_path(__FILE__));
define('TJ_URL', plugin_dir_url(__FILE__));

foreach (['class-tj-protect', 'class-tj-qr', 'class-tj-export', 'class-tj-store', 'class-tj-permalinks', 'class-tj-notify', 'class-tj-geo', 'class-tj-directory', 'class-tj-seating', 'class-tj-rest', 'class-tj-import', 'class-tj-frontend', 'class-tj-elementor', 'class-tj-admin', 'class-tj-updater', 'class-tj-woo', 'class-tj-campaigns', 'class-tj-checkout-trust', 'class-tj-checkout-verify', 'class-tj-checkout-captcha', 'class-tj-cart-hold', 'class-tj-coupons', 'class-tj-forms', 'class-tj-pages', 'class-tj-blog', 'class-tj-payouts', 'class-tj-ssl', 'class-tj-seo', 'class-tj-cookies', 'class-tj-print', 'class-tj-rsvp', 'class-tj-ppv', 'class-tj-pos', 'class-tj-headfoot', 'class-tj-elnative', 'class-tj-tidy'] as $f) {
  $p = TJ_DIR . 'includes/' . $f . '.php';
  if (file_exists($p)) require_once $p;
}

if (class_exists('TJ_Store')) TJ_Store::load_categories();
if (class_exists('TJ_Protect')) TJ_Protect::init();
if (class_exists('TJ_Ssl')) TJ_Ssl::init();
if (class_exists('TJ_Seo')) TJ_Seo::init();
if (class_exists('TJ_Cookies')) TJ_Cookies::init();

register_activation_hook(__FILE__, function () {
  if (class_exists('TJ_Store')) TJ_Store::install();
  if (class_exists('TJ_Frontend')) TJ_Frontend::install();
  flush_rewrite_rules();
});
register_deactivation_hook(__FILE__, function () { wp_clear_scheduled_hook('tj_campaign_tick'); flush_rewrite_rules(); });

// TicketJunkies runs on Bahamas time: set the WordPress time zone to Nassau once (Settings → General can still change it)
function tj_set_bahamas_time() {
  if (get_option('tj_tz_nassau') === '1') return;
  if (get_option('timezone_string') !== 'America/Nassau') { update_option('timezone_string', 'America/Nassau'); update_option('gmt_offset', ''); }
  update_option('tj_tz_nassau', '1');
}
add_action('plugins_loaded', function () {
  tj_set_bahamas_time();
  if (class_exists('TJ_Store')) TJ_Store::maybe_upgrade();
  if (class_exists('TJ_Rest')) TJ_Rest::init();
  if (class_exists('TJ_Permalinks')) TJ_Permalinks::init();
  if (class_exists('TJ_Import')) TJ_Import::init();
  if (class_exists('TJ_Frontend')) TJ_Frontend::init();
  if (class_exists('TJ_Elementor')) TJ_Elementor::init();
  if (class_exists('TJ_Admin')) TJ_Admin::init();
  if (class_exists('TJ_Updater')) TJ_Updater::init();
  if (class_exists('TJ_Woo')) TJ_Woo::init();
  if (class_exists('TJ_Campaigns')) TJ_Campaigns::init();
  if (class_exists('TJ_Checkout_Trust')) TJ_Checkout_Trust::init();
  if (class_exists('TJ_Checkout_Verify')) TJ_Checkout_Verify::init();
  if (class_exists('TJ_Checkout_Captcha')) TJ_Checkout_Captcha::init();
  if (class_exists('TJ_Cart_Hold')) TJ_Cart_Hold::init();
  if (class_exists('TJ_Coupons')) TJ_Coupons::init();
  if (class_exists('TJ_Payouts')) TJ_Payouts::init();
  if (class_exists('TJ_Forms')) TJ_Forms::init();
  if (class_exists('TJ_Pages')) TJ_Pages::init();
  if (class_exists('TJ_Blog')) TJ_Blog::init();
  if (class_exists('TJ_Print')) TJ_Print::init();
  if (class_exists('TJ_Rsvp')) TJ_Rsvp::init();
  if (class_exists('TJ_Notify')) add_action('set_user_role', array('TJ_Notify', 'role_changed'), 10, 3); // v3.0.11: organizer welcome from the WP Users screen
  if (class_exists('TJ_Ppv')) TJ_Ppv::init();
  if (class_exists('TJ_Pos')) TJ_Pos::init();
  if (class_exists('TJ_HeadFoot')) TJ_HeadFoot::init();
  if (class_exists('TJ_ElNative')) TJ_ElNative::init();
  if (class_exists('TJ_Tidy')) TJ_Tidy::init(); // v3.0.16: WooCommerce / WordPress pages in the TicketJunkies look
  if (class_exists('TJ_Store')) add_action('init', ['TJ_Store', 'restore_bundled_events'], 20);
  if (class_exists('TJ_Store')) add_action('init', ['TJ_Store', 'apply_bundled_flyers'], 21);
  if (class_exists('TJ_Rest')) add_action('init', ['TJ_Rest', 'seed_cities'], 22);
  if (class_exists('TJ_Rest')) add_action('init', ['TJ_Rest', 'seed_venue_photos'], 23);
});
