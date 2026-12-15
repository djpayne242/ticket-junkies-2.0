<?php
if (!defined('ABSPATH')) exit;

/**
 * WooCommerce payments for TicketJunkies.
 *
 * - Every ticket type is kept in sync as a hidden, virtual WooCommerce product (category "Event tickets").
 * - Paid purchases go through the store's WooCommerce checkout, so the store's own payment gateway charges the card.
 * - Tickets are issued only when WooCommerce confirms the payment (Processing / Completed). Declined, failed,
 *   pending or on-hold payments never get tickets.
 * - Refunding or cancelling the WooCommerce order cancels the tickets; refunding in the TicketJunkies admin
 *   refunds the payment through WooCommerce.
 */
final class TJ_Woo {
  const MAP = 'tj_woo_products';      // tierId => WooCommerce product id
  const CAT = 'event-tickets';
  private static $adding = false;

  public static function active() {
    return class_exists('WooCommerce') && function_exists('WC') && function_exists('wc_get_product') && apply_filters('tj_use_woocommerce', true);
  }

  public static function init() {
    add_action('tj_event_saved', array(__CLASS__, 'sync_event'), 20);
    add_action('tj_event_deleted', array(__CLASS__, 'event_deleted'));
    add_action('admin_init', array(__CLASS__, 'maybe_sync_all'));
    add_action('admin_notices', array(__CLASS__, 'admin_notice'));
    // WooCommerce needs its own checkout page (the card form). Create or repair it automatically.
    add_action('wp_loaded', array(__CLASS__, 'ensure_checkout_page'), 20);
    // WooCommerce → Tools → "Create default pages" must never take over the TicketJunkies "checkout" page
    add_filter('woocommerce_create_page_id', array(__CLASS__, 'avoid_tj_pages'), 10, 3);
    // Elementor can open the checkout page to edit it even when the cart is empty
    add_filter('woocommerce_checkout_redirect_empty_cart', array(__CLASS__, 'editor_no_redirect'));
    // cart
    add_filter('woocommerce_add_to_cart_validation', array(__CLASS__, 'block_direct_add'), 10, 2);
    add_action('woocommerce_before_calculate_totals', array(__CLASS__, 'cart_prices'), 20);
    add_action('woocommerce_cart_calculate_fees', array(__CLASS__, 'cart_fees'));
    add_filter('woocommerce_cart_item_quantity', array(__CLASS__, 'fixed_quantity'), 10, 3);
    add_filter('woocommerce_store_api_product_quantity_editable', array(__CLASS__, 'quantity_editable'), 10, 3);
    add_filter('woocommerce_get_item_data', array(__CLASS__, 'item_data'), 10, 2);
    add_action('woocommerce_check_cart_items', array(__CLASS__, 'check_cart'));
    // order
    add_action('woocommerce_checkout_create_order_line_item', array(__CLASS__, 'line_item_meta'), 10, 4);
    add_action('woocommerce_payment_complete', array(__CLASS__, 'fulfil'));
    add_action('woocommerce_order_status_processing', array(__CLASS__, 'fulfil'));
    add_action('woocommerce_order_status_completed', array(__CLASS__, 'fulfil'));
    add_action('woocommerce_order_status_refunded', array(__CLASS__, 'order_cancelled'));
    add_action('woocommerce_order_status_cancelled', array(__CLASS__, 'order_cancelled'));
    add_action('woocommerce_order_refunded', array(__CLASS__, 'order_partially_refunded'), 10, 2);
    add_action('woocommerce_thankyou', array(__CLASS__, 'thankyou'), 5);
    add_filter('woocommerce_thankyou_order_received_text', array(__CLASS__, 'received_text'), 20, 2);
    add_action('woocommerce_checkout_order_processed', array(__CLASS__, 'remember_order'), 20, 1);
    add_action('woocommerce_store_api_checkout_order_processed', array(__CLASS__, 'remember_order'), 20, 1);
    add_filter('woocommerce_payment_successful_result', array(__CLASS__, 'success_result'), 99, 2);
    add_action('template_redirect', array(__CLASS__, 'maybe_go_thanks'), 5);
    add_action('template_redirect', array(__CLASS__, 'guard_headers'), 99);
    add_action('woocommerce_before_thankyou', array(__CLASS__, 'guard_start'), 0);
    add_action('woocommerce_thankyou', array(__CLASS__, 'guard_end'), 4);
    add_filter('woocommerce_hidden_order_itemmeta', function ($keys) { $keys[] = '_tj'; $keys[] = '_tjx'; return $keys; });
  }

  /** Front-end info: which payment system is used and which gateways are switched on. */
  public static function meta() {
    if (!self::active()) return array('provider' => 'none');
    $names = array();
    if (WC()->payment_gateways()) foreach (WC()->payment_gateways()->get_available_payment_gateways() as $g) $names[] = wp_strip_all_tags($g->get_title());
    return array('provider' => 'woocommerce', 'gateways' => array_values(array_unique($names)));
  }

  // =====================================================================
  // Products: one hidden virtual product per ticket type
  // =====================================================================
  private static function category_id() {
    $t = get_term_by('slug', self::CAT, 'product_cat');
    if ($t) return (int) $t->term_id;
    $r = wp_insert_term('Event tickets', 'product_cat', array('slug' => self::CAT, 'description' => 'TicketJunkies ticket types (kept in sync automatically).'));
    return is_wp_error($r) ? 0 : (int) $r['term_id'];
  }

  public static function product_id($tierId) {
    $map = get_option(self::MAP, array());
    $pid = is_array($map) && isset($map[$tierId]) ? (int) $map[$tierId] : 0;
    return $pid && get_post($pid) ? $pid : 0;
  }

  public static function sync_event($ev) {
    if (!self::active() || !is_array($ev) || empty($ev['tiers'])) return;
    $map = get_option(self::MAP, array()); if (!is_array($map)) $map = array();
    $changed = false; $cat = null;
    foreach ($ev['tiers'] as $t) {
      $kind = TJ_Rest::tier_kind($t);
      $sellable = $ev['status'] === 'published' && empty($t['cancelled']) && empty($t['deleted']);
      $sig = md5(wp_json_encode(array(3, $ev['title'], $ev['startsAt'], $ev['venue'], $ev['status'], $t['name'], (float) $t['price'], $kind, $sellable, isset($t['visibility']) ? $t['visibility'] : '')));
      $pid = isset($map[$t['id']]) ? (int) $map[$t['id']] : 0;
      $p = $pid ? wc_get_product($pid) : null;
      if ($p && $p->get_meta('_tj_sig') === $sig && $p->get_status() !== 'trash') continue;
      if (!$p || $p->get_status() === 'trash') $p = new WC_Product_Simple();
      if ($cat === null) $cat = self::category_id();
      $p->set_name($ev['title'] . ' — ' . $t['name']);
      $p->set_regular_price((string) ($kind === 'free' ? 0 : (float) $t['price']));
      $p->set_virtual(true);
      $p->set_catalog_visibility('hidden');
      $p->set_tax_status('none');
      $p->set_manage_stock(false);
      $p->set_stock_status('instock');
      $p->set_reviews_allowed(false);
      $p->set_status($sellable ? 'publish' : 'private');
      $p->set_short_description('');
      $p->set_description('TicketJunkies ticket: ' . $ev['title'] . ' — ' . $t['name'] . '. ' . TJ_Notify::when($ev['startsAt']) . ($ev['venue'] ? ' at ' . $ev['venue'] : '') . '. Sold through the TicketJunkies event page; kept in sync automatically.');
      if ($cat) $p->set_category_ids(array($cat));
      $p->update_meta_data('_tj_event_id', $ev['id']);
      $p->update_meta_data('_tj_tier_id', $t['id']);
      $p->update_meta_data('_tj_sig', $sig);
      $map[$t['id']] = (int) $p->save();
      $changed = true;
    }
    // products sold with a ticket type (T-shirt, hat…): one hidden product each, so they show as their own lines at checkout
    foreach ($ev['tiers'] as $t) {
      foreach ((array) (isset($t['addons']) ? $t['addons'] : array()) as $a) {
        if (!is_array($a) || empty($a['id'])) continue;
        $sellable = $ev['status'] === 'published' && empty($t['cancelled']) && empty($t['deleted']);
        $sig = md5(wp_json_encode(array(1, $ev['title'], $ev['startsAt'], $ev['status'], $t['name'], $a['name'], (float) $a['price'], $sellable)));
        $pid = isset($map[$a['id']]) ? (int) $map[$a['id']] : 0;
        $p = $pid ? wc_get_product($pid) : null;
        if ($p && $p->get_meta('_tj_sig') === $sig && $p->get_status() !== 'trash') continue;
        if (!$p || $p->get_status() === 'trash') $p = new WC_Product_Simple();
        if ($cat === null) $cat = self::category_id();
        $p->set_name($a['name'] . ' — ' . $ev['title']);
        $p->set_regular_price((string) (float) $a['price']);
        $p->set_virtual(true);
        $p->set_catalog_visibility('hidden');
        $p->set_tax_status('none');
        $p->set_manage_stock(false);
        $p->set_stock_status('instock');
        $p->set_reviews_allowed(false);
        $p->set_status($sellable ? 'publish' : 'private');
        $p->set_description('TicketJunkies product sold with the "' . $t['name'] . '" ticket for ' . $ev['title'] . '. Sold through the TicketJunkies event page; kept in sync automatically.');
        if ($cat) $p->set_category_ids(array($cat));
        $p->update_meta_data('_tj_event_id', $ev['id']);
        $p->update_meta_data('_tj_addon_id', $a['id']);
        $p->update_meta_data('_tj_sig', $sig);
        $map[$a['id']] = (int) $p->save();
        $changed = true;
      }
    }
    if ($changed) update_option(self::MAP, $map, false);
  }

  public static function event_deleted($id) {
    if (!self::active()) return;
    $map = get_option(self::MAP, array()); if (!is_array($map)) return;
    foreach ($map as $tierId => $pid) {
      $p = wc_get_product($pid);
      if ($p && $p->get_meta('_tj_event_id') === $id) { $p->delete(false); unset($map[$tierId]); }
    }
    update_option(self::MAP, $map, false);
  }

  /** After installing/updating the plugin (or turning on WooCommerce), create/refresh the products for every event. */
  public static function maybe_sync_all($force = false) {
    if (!self::active()) return;
    $ver = TJ_VERSION . '|' . count(TJ_Store::events());
    if (!$force && get_option('tj_woo_synced') === $ver) return;
    foreach (TJ_Store::events() as $ev) self::sync_event($ev);
    update_option('tj_woo_synced', $ver, false);
  }

  // =====================================================================
  // WooCommerce checkout page (where buyers type their card details)
  // =====================================================================
  /** True when $id is a published page that WooCommerce can use as its checkout (not a TicketJunkies screen page). */
  public static function checkout_page_ok($id) {
    $id = (int) $id;
    if ($id <= 0 || get_post_type($id) !== 'page' || get_post_status($id) !== 'publish') return false;
    if (get_post_meta($id, '_tj_page', true)) return false;
    $tj = get_option('tj_pages', array());
    return !in_array($id, array_map('intval', is_array($tj) ? $tj : array()), true);
  }

  /** Content of the WooCommerce checkout page: the classic checkout form, which works with every payment gateway. */
  const CHECKOUT_SHORTCODE = '[woocommerce_checkout]';

  /**
   * Makes sure WooCommerce has its own checkout page. Runs on every request but only does work when the page
   * is missing, unpublished, or pointing at a TicketJunkies page.
   */
  public static function ensure_checkout_page() {
    if (!self::active() || !function_exists('wc_get_page_id')) return;
    if (!apply_filters('tj_manage_checkout_page', true)) return;
    $cur = (int) get_option('woocommerce_checkout_page_id');
    if (self::checkout_page_ok($cur)) return;
    // Reuse a published page that already holds the checkout form (shortcode or block), if there is one
    $id = 0;
    $found = get_posts(array('post_type' => 'page', 'post_status' => 'publish', 'numberposts' => 20, 'fields' => 'ids', 's' => 'woocommerce_checkout', 'suppress_filters' => true));
    foreach ($found as $pid) {
      $c = (string) get_post_field('post_content', $pid);
      if ((strpos($c, '[woocommerce_checkout') !== false || strpos($c, 'wp:woocommerce/checkout') !== false) && self::checkout_page_ok($pid)) { $id = (int) $pid; break; }
    }
    if (!$id) {
      $existing = get_page_by_path('secure-checkout', OBJECT, 'page');
      if ($existing && self::checkout_page_ok($existing->ID)) $id = (int) $existing->ID;
    }
    if (!$id) {
      $id = wp_insert_post(array(
        'post_title' => 'Secure Checkout', 'post_name' => 'secure-checkout', 'post_type' => 'page', 'post_status' => 'publish',
        'post_content' => '<!-- wp:shortcode -->' . self::CHECKOUT_SHORTCODE . '<!-- /wp:shortcode -->', 'comment_status' => 'closed',
      ));
      if (!$id || is_wp_error($id)) return;
      $id = (int) $id;
      self::elementor_checkout_layout($id);
    }
    update_option('woocommerce_checkout_page_id', $id);
    update_option('tj_checkout_page_fixed', time(), false);
  }

  /** Build the new checkout page with Elementor (when installed) so it can be designed like the other pages. */
  private static function elementor_checkout_layout($id) {
    if (!did_action('elementor/loaded') && !defined('ELEMENTOR_VERSION')) return;
    $eid = function () { return substr(md5(uniqid('', true)), 0, 7); };
    $px = function ($t, $r, $b, $l) { return array('unit' => 'px', 'top' => (string) $t, 'right' => (string) $r, 'bottom' => (string) $b, 'left' => (string) $l, 'isLinked' => false); };
    $data = array(array(
      'id' => $eid(), 'elType' => 'container', 'isInner' => false, 'elements' => array(
        array('id' => $eid(), 'elType' => 'widget', 'widgetType' => 'heading', 'elements' => array(), 'settings' => (object) array('title' => '🔒 Secure checkout', 'header_size' => 'h1')),
        array('id' => $eid(), 'elType' => 'widget', 'widgetType' => 'shortcode', 'elements' => array(), 'settings' => (object) array('shortcode' => self::CHECKOUT_SHORTCODE)),
      ),
      'settings' => (object) array('content_width' => 'boxed', 'boxed_width' => array('unit' => 'px', 'size' => 1100, 'sizes' => array()), 'padding' => $px(24, 20, 60, 20)),
    ));
    update_post_meta($id, '_elementor_edit_mode', 'builder');
    update_post_meta($id, '_elementor_template_type', 'wp-page');
    update_post_meta($id, '_elementor_version', defined('ELEMENTOR_VERSION') ? ELEMENTOR_VERSION : '3.0.0');
    update_post_meta($id, '_elementor_data', wp_slash(wp_json_encode($data)));
    update_post_meta($id, '_wp_page_template', 'elementor_header_footer');
  }

  /** WooCommerce "create pages": a TicketJunkies page with the same address is not a WooCommerce page. */
  public static function avoid_tj_pages($found, $slug = '', $content = '') {
    if ($found && !self::checkout_page_ok($found) && get_post_meta((int) $found, '_tj_page', true)) return 0;
    return $found;
  }

  /** Don't bounce the checkout page to the cart while Elementor (or the block editor preview) is showing it. */
  public static function editor_no_redirect($redirect) {
    if (isset($_GET['elementor-preview']) || isset($_GET['preview']) || (class_exists('TJ_Frontend') && TJ_Frontend::is_editor())) return false;
    return $redirect;
  }

  public static function admin_notice() {
    if (!current_user_can('manage_options')) return;
    $screen = function_exists('get_current_screen') ? get_current_screen() : null;
    if (!$screen || !in_array($screen->id, array('plugins', 'dashboard', 'woocommerce_page_wc-settings', 'toplevel_page_ticketjunkies'), true)) return;
    if (!self::active()) {
      echo '<div class="notice notice-warning"><p><strong>TicketJunkies:</strong> paid tickets need WooCommerce. Install and activate WooCommerce and turn on a payment gateway, otherwise paid tickets cannot be sold (free tickets still work).</p></div>';
      return;
    }
    $m = self::meta();
    if (empty($m['gateways'])) echo '<div class="notice notice-warning"><p><strong>TicketJunkies:</strong> WooCommerce has no payment method switched on, so buyers cannot pay for tickets. Turn one on in <a href="' . esc_url(admin_url('admin.php?page=wc-settings&tab=checkout')) . '">WooCommerce → Settings → Payments</a>.</p></div>';
    $cid = (int) get_option('woocommerce_checkout_page_id');
    if (!self::checkout_page_ok($cid)) {
      echo '<div class="notice notice-error"><p><strong>TicketJunkies:</strong> WooCommerce has no checkout page, so buyers cannot enter their card details. Reload this page and TicketJunkies will create one ("Secure Checkout").</p></div>';
    } elseif ((int) get_option('tj_checkout_page_fixed') > time() - 7 * DAY_IN_SECONDS) {
      echo '<div class="notice notice-success is-dismissible"><p><strong>TicketJunkies:</strong> buyers now pay on the WooCommerce page <a href="' . esc_url(get_permalink($cid)) . '" target="_blank">' . esc_html(get_the_title($cid)) . '</a> (the card form). Edit its design with <a href="' . esc_url(admin_url('post.php?post=' . $cid . '&action=elementor')) . '">Elementor</a>. The TicketJunkies "Checkout" page is a different page: it shows the order summary before payment.</p></div>';
    }
  }

  // =====================================================================
  // Cart
  // =====================================================================
  /** Put the validated ticket groups in the WooCommerce cart and return the checkout URL. */
  public static function fill_cart($user, $groups) {
    if (function_exists('wc_load_cart') && (!WC()->cart || !WC()->session)) wc_load_cart();
    if (!WC()->cart) throw new Exception('the store cart is unavailable');
    if (WC()->session && method_exists(WC()->session, 'set_customer_session_cookie')) WC()->session->set_customer_session_cookie(true);
    // v3.0.27: the store checkout is for THIS ticket purchase only. Anything left in the cart from before (an unpaid
    // printed-tickets request, old tickets, any other product) is taken out, so it is never added to the ticket total.
    // A printed-tickets request stays "awaiting payment" on the Printed Tickets page and can be paid from there.
    foreach (WC()->cart->get_cart() as $key => $item) WC()->cart->remove_cart_item($key);
    self::$adding = true;
    try {
      foreach ($groups as $g) {
        $ev = $g['ev']; $body = $g['body'];
        self::sync_event($ev);
        $att = is_array(self::g($body, 'attendees')) ? array_values($body['attendees']) : array();
        $slot = 0;
        foreach ((array) self::g($body, 'items') as $it) {
          $qty = (int) self::g($it, 'qty', 0);
          if ($qty < 1) continue;
          $tier = null;
          foreach ($ev['tiers'] as $t) if ($t['id'] === self::g($it, 'tierId')) $tier = $t;
          if (!$tier) continue;
          $kind = TJ_Rest::tier_kind($tier);
          $unit = $kind === 'free' ? 0 : ($kind === 'donation' ? round((float) self::g($it, 'amount', $tier['price']), 2) : (float) $tier['price']);
          $pid = self::product_id($tier['id']);
          if (!$pid) throw new Exception('ticket "' . $tier['name'] . '" is not set up in the store');
          $data = array('tj' => array(
            'eventId' => $ev['id'], 'tierId' => $tier['id'], 'unit' => $unit, 'donation' => $kind === 'donation',
            'holders' => array_slice($att, $slot, $qty), 'userId' => (int) $user['id'],
            'buyerFirstName' => (string) self::g($body, 'buyerFirstName', ''), 'buyerLastName' => (string) self::g($body, 'buyerLastName', ''),
            'buyerEmail' => (string) self::g($body, 'buyerEmail', ''), 'buyerPhone' => (string) self::g($body, 'buyerPhone', ''),
          ));
          $slot += $qty;
          $key = WC()->cart->add_to_cart($pid, $qty, 0, array(), $data);
          if (!$key) throw new Exception('ticket "' . $tier['name'] . '" could not be added to the cart');
        }
        foreach ((array) self::g($body, 'extras') as $x) {
          $xq = (int) self::g($x, 'qty', 0);
          if ($xq < 1) continue;
          $tier = null; $ad = null;
          foreach ($ev['tiers'] as $t) if ($t['id'] === self::g($x, 'tierId')) $tier = $t;
          if ($tier) foreach ((array) (isset($tier['addons']) ? $tier['addons'] : array()) as $a) if (is_array($a) && $a['id'] === self::g($x, 'addonId')) $ad = $a;
          if (!$ad) continue;
          $pid = self::product_id($ad['id']);
          if (!$pid) throw new Exception('product "' . $ad['name'] . '" is not set up in the store');
          $choice = is_scalar(self::g($x, 'choice')) ? trim((string) $x['choice']) : '';
          $data = array('tjx' => array(
            'eventId' => $ev['id'], 'tierId' => $tier['id'], 'tierName' => $tier['name'], 'addonId' => $ad['id'], 'name' => $ad['name'],
            'choiceLabel' => isset($ad['choiceLabel']) ? (string) $ad['choiceLabel'] : '', 'choice' => $choice, 'unit' => (float) $ad['price'], 'userId' => (int) $user['id'],
          ));
          $key = WC()->cart->add_to_cart($pid, $xq, 0, array(), $data);
          if (!$key) throw new Exception('product "' . $ad['name'] . '" could not be added to the cart');
        }
      }
    } finally {
      self::$adding = false;
    }
    if (method_exists(WC()->cart, 'calculate_totals')) WC()->cart->calculate_totals();
    if (WC()->cart && method_exists(WC()->cart, 'set_session')) WC()->cart->set_session();
    if (WC()->cart && method_exists(WC()->cart, 'maybe_set_cart_cookies')) WC()->cart->maybe_set_cart_cookies();
    if (WC()->session && method_exists(WC()->session, 'save_data')) WC()->session->save_data();
    // Prefill the store checkout with the buyer's details
    if (WC()->customer) {
      $b = $groups[0]['body'];
      if (!WC()->customer->get_billing_first_name()) WC()->customer->set_billing_first_name((string) self::g($b, 'buyerFirstName', ''));
      if (!WC()->customer->get_billing_last_name()) WC()->customer->set_billing_last_name((string) self::g($b, 'buyerLastName', ''));
      if (!WC()->customer->get_billing_email()) WC()->customer->set_billing_email((string) self::g($b, 'buyerEmail', ''));
      if (!WC()->customer->get_billing_phone()) WC()->customer->set_billing_phone((string) self::g($b, 'buyerPhone', ''));
      WC()->customer->save();
    }
    self::ensure_checkout_page();
    return wc_get_checkout_url();
  }

  /** Ticket products can only be bought through the TicketJunkies checkout (it collects the ticket details). */
  public static function block_direct_add($ok, $product_id) {
    if (self::$adding) return $ok;
    if (get_post_meta($product_id, '_tj_tier_id', true) || get_post_meta($product_id, '_tj_addon_id', true)) {
      wc_add_notice('Please buy event tickets from the event page.', 'error');
      return false;
    }
    return $ok;
  }

  public static function cart_prices($cart) {
    if (!is_object($cart) || !method_exists($cart, 'get_cart')) return;
    foreach ($cart->get_cart() as $item) {
      if (isset($item['tj']) && isset($item['data']) && is_object($item['data'])) $item['data']->set_price((float) $item['tj']['unit']);
      if (isset($item['tjx']) && isset($item['data']) && is_object($item['data'])) $item['data']->set_price((float) $item['tjx']['unit']);
    }
  }

  /** TicketJunkies service fee (same as shown on the event page). */
  public static function cart_fees($cart) {
    if (!is_object($cart) || !method_exists($cart, 'get_cart')) return;
    $fees = 0;
    $evs = array(); // v3.0.20: each event's fee setting (off / organizer pays = no fee for the buyer)
    foreach ($cart->get_cart() as $item) {
      if (!isset($item['tj'])) continue;
      $eid = (string) (isset($item['tj']['eventId']) ? $item['tj']['eventId'] : '');
      if (!array_key_exists($eid, $evs)) $evs[$eid] = $eid !== '' ? TJ_Store::get_event($eid) : null;
      $fees += TJ_Rest::buyer_fee($evs[$eid], (float) $item['tj']['unit']) * (int) $item['quantity'];
    }
    if ($fees > 0) $cart->add_fee('Ticket service fee', round($fees, 2), false);
  }

  public static function fixed_quantity($html, $key, $item) {
    return isset($item['tj']) || isset($item['tjx']) ? sprintf('%d <input type="hidden" name="cart[%s][qty]" value="%d" />', (int) $item['quantity'], esc_attr($key), (int) $item['quantity']) : $html;
  }
  public static function quantity_editable($editable, $product = null, $item = null) {
    return is_array($item) && (isset($item['tj']) || isset($item['tjx'])) ? false : $editable;
  }

  public static function item_data($data, $item) {
    // product sold with a ticket: its choice (e.g. Size: M) and which ticket it goes with
    if (isset($item['tjx'])) {
      $x = $item['tjx'];
      if ($x['choice'] !== '') $data[] = array('key' => $x['choiceLabel'] !== '' ? $x['choiceLabel'] : 'Option', 'value' => $x['choice']);
      $ev = TJ_Store::get_event($item['tjx']['eventId']);
      $data[] = array('key' => 'With ticket', 'value' => ($ev ? $ev['title'] . ' — ' : '') . $item['tjx']['tierName']);
      return $data;
    }
    if (!isset($item['tj'])) return $data;
    $ev = TJ_Store::get_event($item['tj']['eventId']);
    if ($ev) $data[] = array('key' => 'When', 'value' => TJ_Notify::when($ev['startsAt']));
    if ($ev && $ev['venue']) $data[] = array('key' => 'Where', 'value' => $ev['venue']);
    if (!empty($item['tj']['donation'])) $data[] = array('key' => 'Donation', 'value' => TJ_Notify::money($item['tj']['unit']) . ' each');
    return $data;
  }

  private static function is_ticket_product($item) {
    $pid = is_array($item) && isset($item['product_id']) ? (int) $item['product_id'] : 0;
    return $pid && (get_post_meta($pid, '_tj_tier_id', true) || get_post_meta($pid, '_tj_addon_id', true));
  }

  /** Before payment: make sure every ticket is still available (sold out, sales ended, limits…). */
  public static function check_cart() {
    if (!WC()->cart) return;
    // A ticket product without ticket details (added from the shop) would be paid for but never issued: remove it.
    foreach (WC()->cart->get_cart() as $key => $item) {
      if (isset($item['tjx'])) {
        $has = false;
        foreach (WC()->cart->get_cart() as $other) if (isset($other['tj']) && $other['tj']['eventId'] === $item['tjx']['eventId'] && $other['tj']['tierId'] === $item['tjx']['tierId']) $has = true;
        if (!$has) { WC()->cart->remove_cart_item($key); wc_add_notice('"' . $item['tjx']['name'] . '" was removed because its ticket is no longer in your cart.', 'error'); }
        continue;
      }
      if (!isset($item['tj']) && self::is_ticket_product($item)) {
        WC()->cart->remove_cart_item($key);
        wc_add_notice('Event tickets must be chosen on the event page, so one item was removed from your cart.', 'error');
      }
    }
    foreach (self::groups_from(WC()->cart->get_cart(), function ($i) { return (int) $i['quantity']; }) as $eventId => $g) {
      $user = TJ_Store::user_by_id($g['userId']);
      $ev = TJ_Store::get_event($eventId);
      if (!$user || !$ev) { wc_add_notice('Some tickets in your cart are no longer available. Please remove them and pick your tickets again on the event page.', 'error'); continue; }
      try { TJ_Rest::woo_check($user, $eventId, $g['body']); }
      catch (TJ_Fail $e) { wc_add_notice($ev['title'] . ': ' . $e->getMessage(), 'error'); }
    }
  }

  /** Group TicketJunkies lines (cart items or order items) by event into checkout bodies. */
  private static function groups_from($items, $qtyOf) {
    $out = array(); $xs = array();
    foreach ($items as $item) {
      $tjx = is_array($item) ? (isset($item['tjx']) ? $item['tjx'] : null) : $item->get_meta('_tjx');
      if (is_array($tjx) && !empty($tjx['eventId'])) { $xs[] = array($item, $tjx); continue; }
      $tj = is_array($item) ? (isset($item['tj']) ? $item['tj'] : null) : $item->get_meta('_tj');
      if (!is_array($tj) || empty($tj['eventId'])) continue;
      $q = (int) $qtyOf($item);
      if ($q < 1) continue;
      $id = $tj['eventId'];
      if (!isset($out[$id])) $out[$id] = array('userId' => (int) $tj['userId'], 'body' => array(
        'buyerFirstName' => $tj['buyerFirstName'], 'buyerLastName' => $tj['buyerLastName'], 'buyerEmail' => $tj['buyerEmail'], 'buyerPhone' => $tj['buyerPhone'],
        'items' => array(), 'attendees' => array()));
      $line = array('tierId' => $tj['tierId'], 'qty' => $q);
      if (!empty($tj['donation'])) $line['amount'] = (float) $tj['unit'];
      $out[$id]['body']['items'][] = $line;
      // coupon discount on this ticket line (WooCommerce order lines only)
      if (is_object($item) && method_exists($item, 'get_subtotal')) {
        $d = round((float) $item->get_subtotal() - (float) $item->get_total(), 2);
        if ($d > 0) $out[$id]['discount'] = round((isset($out[$id]['discount']) ? $out[$id]['discount'] : 0) + $d, 2);
      }
      $h = is_array($tj['holders']) ? array_values($tj['holders']) : array();
      for ($k = 0; $k < $q; $k++) $out[$id]['body']['attendees'][] = isset($h[$k]) && is_array($h[$k]) ? $h[$k] : array();
    }
    foreach ($xs as $pair) {
      list($item, $x) = $pair;
      $id = $x['eventId'];
      $q = (int) $qtyOf($item);
      if ($q < 1 || !isset($out[$id])) continue;
      $out[$id]['body']['extras'][] = array('tierId' => $x['tierId'], 'addonId' => $x['addonId'], 'choice' => $x['choice'], 'qty' => $q, 'name' => $x['name'], 'price' => (float) $x['unit'], 'choiceLabel' => $x['choiceLabel']);
      if (is_object($item) && method_exists($item, 'get_subtotal')) {
        $d = round((float) $item->get_subtotal() - (float) $item->get_total(), 2);
        if ($d > 0) $out[$id]['discount'] = round((isset($out[$id]['discount']) ? $out[$id]['discount'] : 0) + $d, 2);
      }
    }
    return $out;
  }

  // =====================================================================
  // Order
  // =====================================================================
  public static function line_item_meta($item, $key, $values, $order) {
    if (isset($values['tjx'])) {
      $x = $values['tjx'];
      $item->add_meta_data('_tjx', $x, true);
      if ($x['choice'] !== '') $item->add_meta_data($x['choiceLabel'] !== '' ? $x['choiceLabel'] : 'Option', $x['choice'], true);
      $item->add_meta_data('With ticket', $x['tierName'], true);
      return;
    }
    if (!isset($values['tj'])) return;
    $item->add_meta_data('_tj', $values['tj'], true);
    $ev = TJ_Store::get_event($values['tj']['eventId']);
    if ($ev) {
      $item->add_meta_data('Event date', TJ_Notify::when($ev['startsAt']), true);
      if ($ev['venue']) $item->add_meta_data('Venue', $ev['venue'], true);
    }
  }

  private static function has_tickets($order) {
    foreach ($order->get_items() as $it) if (is_array($it->get_meta('_tj'))) return true;
    return false;
  }

  /** Payment confirmed by the gateway → issue the tickets (exactly once per WooCommerce order). */
  public static function fulfil($order_id) {
    if (!self::active()) return;
    $order = wc_get_order($order_id);
    if (!$order || !self::has_tickets($order)) return;
    if (!$order->is_paid() && !in_array($order->get_status(), array('processing', 'completed'), true)) return;
    $lock = TJ_Store::lock('woo_' . $order->get_id());
    try {
      $order = wc_get_order($order_id);
      if ($order->get_meta('_tj_issued')) return;
      $done = array(); $codes = array();
      $pay = array('cardBrand' => wp_strip_all_tags((string) $order->get_payment_method_title()), 'cardLast4' => '',
        'cardHolder' => trim($order->get_billing_first_name() . ' ' . $order->get_billing_last_name()), 'cardFingerprint' => '',
        'wcOrderId' => (int) $order->get_id(), 'paymentMethod' => (string) $order->get_payment_method(), 'transactionId' => (string) $order->get_transaction_id());
      $groups = self::groups_from($order->get_items(), function ($i) { return (int) $i->get_quantity(); });
      foreach ($groups as $eventId => $g) {
        $user = TJ_Store::user_by_id($g['userId'] ? $g['userId'] : $order->get_customer_id());
        if (!$user) { $order->add_order_note('TicketJunkies: could not issue tickets for event ' . $eventId . ' (buyer account not found). Please issue them manually.'); continue; }
        try {
          $gpay = $pay;
          if (!empty($g['discount'])) { $gpay['discount'] = (float) $g['discount']; $gpay['coupon'] = strtoupper(implode(', ', $order->get_coupon_codes())); }
          $r = TJ_Rest::woo_issue($user, $eventId, $g['body'], $gpay, 'wc' . $order->get_id());
          $done[] = $r;
          foreach ($r['order']['tickets'] as $t) $codes[] = $t['code'];
        } catch (TJ_Fail $e) {
          $order->add_order_note('TicketJunkies: tickets for event ' . $eventId . ' could not be issued: ' . $e->getMessage());
        }
      }
      $ids = array_map(function ($d) { return $d['order']['id']; }, $done);
      $order->update_meta_data('_tj_issued', $ids ? 'yes' : 'failed');
      $order->update_meta_data('_tj_orders', $ids);
      if ($ids) $order->add_order_note('TicketJunkies tickets issued (' . count($codes) . '): ' . implode(', ', $codes));
      $order->save();
    } finally {
      TJ_Store::unlock($lock);
    }
    foreach ($done as $d) TJ_Notify::order_placed($d['order'], $d['ev']);
  }

  /** WooCommerce order refunded or cancelled → cancel its tickets. */
  public static function order_cancelled($order_id) {
    $order = wc_get_order($order_id);
    if (!$order) return;
    foreach ((array) $order->get_meta('_tj_orders') as $tid) {
      $o = TJ_Store::get_order($tid);
      if ($o && $o['status'] !== 'refunded') TJ_Rest::mark_refunded($o);
    }
  }
  /** A partial refund made inside WooCommerce: note it (tickets stay valid unless the whole order is refunded). */
  public static function order_partially_refunded($order_id, $refund_id) {
    $order = wc_get_order($order_id);
    if ($order && $order->get_meta('_tj_orders') && $order->get_status() !== 'refunded') $order->add_order_note('TicketJunkies: partial refund recorded. Tickets stay valid; refund individual ticket orders from the TicketJunkies Admin Panel → Orders to cancel them.');
  }

  /** Refund one TicketJunkies order's payment through the WooCommerce gateway. Returns an error message or ''. */
  public static function refund_payment($o) {
    $order = wc_get_order((int) $o['wcOrderId']);
    if (!$order) return 'The WooCommerce order for this purchase was not found.';
    $left = (float) $order->get_total() - (float) $order->get_total_refunded();
    $amount = round(min((float) $o['total'], $left), 2);
    if ($amount <= 0) return '';
    $gw = WC()->payment_gateways() ? WC()->payment_gateways()->payment_gateways() : array();
    $m = $order->get_payment_method();
    $auto = isset($gw[$m]) && $gw[$m]->supports('refunds');
    $r = wc_create_refund(array('order_id' => $order->get_id(), 'amount' => $amount, 'reason' => 'TicketJunkies refund: order ' . $o['id'], 'refund_payment' => $auto));
    if (is_wp_error($r)) return 'The payment refund failed: ' . $r->get_error_message();
    if (!$auto) $order->add_order_note('TicketJunkies: ' . TJ_Notify::money($amount) . ' marked as refunded. Your payment method (' . $order->get_payment_method_title() . ') does not refund automatically — send the money back to the buyer yourself.');
    return '';
  }

  // ---------- Always land on the thank-you page after paying ----------
  // Some payment plugins (e.g. PlugNPay) send the buyer back to their own receipt, the home page or the account
  // instead of WooCommerce's "order received" page. We remember the ticket order placed in this visit, and the
  // next time the buyer opens any page on the site after it is paid, they are taken to the thank-you page (once).

  /** Checkout placed a ticket order → remember it for this buyer's visit. */
  public static function remember_order($order) {
    $order = is_numeric($order) ? wc_get_order($order) : $order;
    if (!$order || !is_a($order, 'WC_Order') || !self::has_tickets($order)) return;
    if (function_exists('WC') && WC()->session) WC()->session->set('tj_thanks_pending', array('id' => $order->get_id(), 'at' => time()));
  }
  /** Send the buyer to the payment step's real destination: the thank-you page for ticket orders. */
  public static function success_result($result, $order_id) {
    $order = wc_get_order($order_id);
    if (!$order || !self::has_tickets($order) || empty($result['redirect'])) return $result;
    // Only replace on-site "done" pages (home, account, a plain checkout URL). An external payment page or the
    // order-pay page is where the card is entered, so it is left alone.
    $to = wp_parse_url($result['redirect']);
    $home = wp_parse_url(home_url('/'));
    $same = empty($to['host']) || (isset($home['host']) && strtolower($to['host']) === strtolower($home['host']));
    if ($same && $order->is_paid() && strpos($result['redirect'], 'order-received') === false && strpos($result['redirect'], 'order-pay') === false) {
      $result['redirect'] = $order->get_checkout_order_received_url();
    }
    return $result;
  }
  /** Any front-end page: a remembered ticket order that is now paid → show its thank-you page (once). */
  public static function maybe_go_thanks() {
    if (is_admin() || wp_doing_ajax() || wp_doing_cron() || (defined('REST_REQUEST') && REST_REQUEST) || !empty($_GET['wc-ajax'])) return;
    if (!isset($_SERVER['REQUEST_METHOD']) || strtoupper($_SERVER['REQUEST_METHOD']) !== 'GET' || headers_sent()) return;
    if (!function_exists('WC') || !WC()->session) return;
    $p = WC()->session->get('tj_thanks_pending');
    if (!is_array($p) || empty($p['id'])) return;
    if (function_exists('is_order_received_page') && is_order_received_page()) return; // thankyou() clears it
    if (function_exists('is_wc_endpoint_url') && is_wc_endpoint_url('order-pay')) return;
    $order = wc_get_order((int) $p['id']);
    $age = time() - (int) $p['at'];
    if (!$order || $age > 2 * HOUR_IN_SECONDS || $order->has_status(array('failed', 'cancelled', 'refunded'))) { WC()->session->set('tj_thanks_pending', null); return; }
    // still waiting for the payment: only if the buyer is coming straight back from the payment company's page
    $ref = isset($_SERVER['HTTP_REFERER']) ? strtolower((string) wp_parse_url(wp_unslash($_SERVER['HTTP_REFERER']), PHP_URL_HOST)) : '';
    $from_pay = $ref && strpos($ref, 'plugnpay') !== false;
    if (!$order->is_paid() && !$from_pay) return;
    WC()->session->set('tj_thanks_pending', null);
    wp_safe_redirect($order->get_checkout_order_received_url());
    exit;
  }

  // ---------- Keep the buyer on the thank-you page ----------
  // The payment plugin's own "receipt" code runs on this same page and can send the browser elsewhere right away
  // (the buyer only sees our thank-you box when pressing Back). For ticket orders, its code still runs (so it can
  // confirm the payment), but any redirect it prints (script, meta refresh, auto-submitting form, Refresh header)
  // is removed. Our own countdown (data-tj-keep) is kept.
  private static $guarding = false;
  private static function received_ticket_order() {
    if (!function_exists('is_order_received_page') || !is_order_received_page()) return null;
    global $wp;
    $id = isset($wp->query_vars['order-received']) ? absint($wp->query_vars['order-received']) : 0;
    $order = $id ? wc_get_order($id) : null;
    return $order && self::has_tickets($order) ? $order : null;
  }
  public static function guard_headers() {
    if (!self::received_ticket_order()) return;
    if (!headers_sent()) header_remove('Refresh');
    add_action('wp_head', array(__CLASS__, 'guard_head_script'), 0);
    add_action('wp_print_footer_scripts', array(__CLASS__, 'guard_footer'), 0);
    add_action('wp_footer', function () { if (!headers_sent()) header_remove('Refresh'); }, 0);
  }
  /** Stops off-site auto-submitting forms and removes meta refresh tags added to the page. */
  public static function guard_head_script() {
    echo "<script data-tj-keep>(function(){var H=location.host;var off=function(f){try{return new URL(f.action||location.href,location.href).host!==H}catch(e){return true}};"
      . "var s=HTMLFormElement.prototype.submit;HTMLFormElement.prototype.submit=function(){if(off(this)&&!window.__tjAllowNav)return;return s.apply(this,arguments)};"
      . "var rm=function(){document.querySelectorAll('meta[http-equiv=refresh i]').forEach(function(m){m.remove()})};rm();document.addEventListener('DOMContentLoaded',rm);"
      . "})();</script>\n";
  }
  /** Scripts from the payment plugin queued for this page are not printed. */
  public static function guard_footer() {
    global $wp_scripts;
    if (!$wp_scripts) return;
    foreach ((array) $wp_scripts->queue as $h) {
      $src = isset($wp_scripts->registered[$h]) ? (string) $wp_scripts->registered[$h]->src : '';
      if (stripos($h, 'plugnpay') !== false || stripos($src, 'plugnpay') !== false) wp_dequeue_script($h);
    }
  }
  public static function guard_start($order_id) {
    $order = wc_get_order($order_id);
    if (!$order || !self::has_tickets($order) || self::$guarding) return;
    self::$guarding = true;
    ob_start();
  }
  public static function guard_end($order_id) {
    if (!self::$guarding) return;
    self::$guarding = false;
    echo self::strip_redirects((string) ob_get_clean()); // phpcs:ignore -- WooCommerce/payment plugin output with redirects removed
  }
  public static function strip_redirects($html) {
    $html = preg_replace('~<meta[^>]+http-equiv=["\']?refresh[^>]*>~i', '', $html);
    $html = preg_replace_callback('~<script\b([^>]*)>(.*?)</script>~is', function ($m) {
      if (stripos($m[1], 'data-tj-keep') !== false) return $m[0];
      if (preg_match('~plugnpay~i', $m[1])) return '';
      return preg_match('~location|\.submit\s*\(|window\.open|top\.|parent\.|navigate~i', $m[2]) ? '' : $m[0];
    }, $html);
    // forms that post off-site by themselves (onload / autosubmit) are made inert
    $html = preg_replace('~(<body[^>]*)\sonload=("[^"]*"|\'[^\']*\')~i', '$1', $html);
    return $html;
  }

  public static function thankyou($order_id) {
    $order = wc_get_order($order_id);
    if (!$order || !self::has_tickets($order)) return;
    if (function_exists('WC') && WC()->session) { $p = WC()->session->get('tj_thanks_pending'); if (is_array($p) && (int) $p['id'] === (int) $order->get_id()) WC()->session->set('tj_thanks_pending', null); }
    $account = function_exists('tj_route_url') ? tj_route_url('#/tickets') : home_url('/');
    $ok = $order->get_meta('_tj_issued') === 'yes';
    $failed = $order->get_meta('_tj_issued') === 'failed' || $order->has_status(array('failed', 'cancelled'));
    $name = trim($order->get_billing_first_name());
    $downloads = array();
    if ($ok) {
      foreach ((array) $order->get_meta('_tj_orders') as $tid) {
        $o = TJ_Store::get_order($tid);
        if (!$o || empty($o['tickets'])) continue;
        $ev = TJ_Store::get_event($o['eventId']);
        $n = count($o['tickets']);
        $downloads[] = array('url' => TJ_Notify::order_pdf_link($o), 'title' => $ev ? $ev['title'] : 'Your event', 'count' => $n);
      }
    }
    // paid: empty the TicketJunkies cart in this browser (it is kept until payment succeeds, so a declined card can try again)
    if (!$failed) echo '<script data-tj-keep>try{localStorage.removeItem("tj_basket");localStorage.removeItem("tj_cart_hold");sessionStorage.removeItem("tj_cart")}catch(e){}</script>';
    $secs = 60;
    ?>
<section class="tj-thanks" id="tjThanks">
  <div class="tj-thanks-hero">
    <div class="tj-thanks-badge" aria-hidden="true"><?php echo $failed ? '⚠️' : '🎉'; ?></div>
    <?php if ($failed) : ?>
      <h2>Your payment didn't go through</h2>
      <p>No tickets were issued. Please try again from your cart, or contact us if you need help.</p>
    <?php else : ?>
      <h2>Thank you<?php echo $name ? ', ' . esc_html($name) : ''; ?>!</h2>
      <p class="tj-thanks-lead">Your purchase was successful. <?php echo $ok ? 'Your tickets are ready, and we\'ve also sent them to your email.' : 'We\'re confirming your payment. Your tickets will be emailed to you and saved in your account as soon as it\'s confirmed.'; ?></p>
    <?php endif; ?>
  </div>

  <?php if (!$failed) : ?>
  <div class="tj-thanks-safe" role="note">
    <div class="tj-thanks-safe-ico" aria-hidden="true">🔒</div>
    <div>
      <h3>Keep your tickets safe</h3>
      <ul>
        <li><strong>Don't share your tickets with anyone</strong>, and don't post photos or screenshots of them online.</li>
        <li>Each QR code can only be scanned <strong>once</strong>. If someone else uses it first, you may not get in.</li>
        <li>Only show your ticket at the door when you arrive.</li>
      </ul>
    </div>
  </div>
  <?php endif; ?>

  <?php if ($downloads) : ?>
  <div class="tj-thanks-dl">
    <h3>Download your tickets</h3>
    <?php foreach ($downloads as $d) : ?>
      <a class="button tj-thanks-btn" href="<?php echo esc_url($d['url']); ?>" download>⬇️ Download tickets (PDF) · <?php echo esc_html($d['title']); ?> · <?php echo (int) $d['count']; ?> ticket<?php echo $d['count'] === 1 ? '' : 's'; ?></a>
    <?php endforeach; ?>
  </div>
  <?php endif; ?>

  <div class="tj-thanks-go">
    <p class="tj-thanks-count">Returning to your account in <strong id="tjThanksSecs"><?php echo (int) $secs; ?></strong> seconds…</p>
    <div class="tj-thanks-bar" aria-hidden="true"><span id="tjThanksBar"></span></div>
    <div class="tj-thanks-actions">
      <a class="button alt" href="<?php echo esc_url($account); ?>">🎟️ Go to my account now</a>
      <button type="button" class="tj-thanks-stay" id="tjThanksStay">Stay on this page</button>
    </div>
  </div>
</section>
<style>
.tj-thanks{margin:0 0 28px;padding:clamp(18px,3vw,30px);border-radius:var(--tjt-radius,16px);border:1px solid var(--tjt-line,#e5e7eb);background:var(--tjt-card,#fff);color:var(--tjt-ink,#1b1f2a);box-shadow:0 10px 30px rgba(20,30,60,.08)}
.tj-thanks h2{margin:0 0 6px!important;font-size:clamp(1.6rem,3.4vw,2.2rem);font-weight:800;color:inherit}
.tj-thanks h3{margin:0 0 8px!important;font-size:1.12rem;font-weight:800;color:inherit}
.tj-thanks p{margin:0}
.tj-thanks-hero{text-align:center;margin-bottom:20px}
.tj-thanks-badge{font-size:52px;line-height:1;margin-bottom:10px}
.tj-thanks-lead{color:var(--tjt-muted,#6b7280);font-size:1.05rem;max-width:620px;margin:0 auto!important}
.tj-thanks-safe{display:flex;gap:14px;align-items:flex-start;padding:16px 18px;border-radius:14px;background:rgba(235,116,42,.10);border:1px solid rgba(235,116,42,.45);margin-bottom:18px}
.tj-thanks-safe-ico{flex:none;font-size:26px;line-height:1.1}
.tj-thanks-safe ul{margin:0;padding-left:18px}
.tj-thanks-safe li{margin:3px 0}
.tj-thanks-dl{margin-bottom:18px;text-align:center}
.tj-thanks .tj-thanks-btn{display:block;width:100%;margin:8px 0 0;padding:14px 16px;border-radius:12px;font-weight:800;text-align:center;background:#3f8a22!important;color:#fff!important;border:0!important;white-space:normal;line-height:1.35;text-decoration:none}
.tj-thanks .tj-thanks-btn:hover{filter:brightness(1.08)}
.tj-thanks-go{text-align:center;padding-top:16px;border-top:1px solid var(--tjt-line,#e5e7eb)}
.tj-thanks-count{color:var(--tjt-muted,#6b7280)}
.tj-thanks-count strong{color:var(--tjt-ink,#1b1f2a);font-size:1.1em}
.tj-thanks-bar{height:6px;border-radius:99px;background:var(--tjt-line,#e5e7eb);overflow:hidden;margin:10px auto 14px;max-width:420px}
.tj-thanks-bar span{display:block;height:100%;width:100%;background:linear-gradient(90deg,#eb742a,#376eb8);transition:width 1s linear}
.tj-thanks-actions{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;align-items:center}
.tj-thanks-actions .button.alt{padding:12px 22px;border-radius:12px;font-weight:800}
.tj-thanks-stay{background:none!important;border:0!important;padding:6px!important;color:#376eb8!important;text-decoration:underline;cursor:pointer;font:inherit;box-shadow:none!important;min-height:0!important}
.tj-thanks.tj-stayed .tj-thanks-count,.tj-thanks.tj-stayed .tj-thanks-bar,.tj-thanks.tj-stayed .tj-thanks-stay{display:none}
:root[data-theme=dark] .tj-thanks-stay{color:#8fb6ff!important}
.woocommerce-order .woocommerce-thankyou-order-received:empty{display:none}
</style>
<script data-tj-keep>
(function () {
  var box = document.getElementById('tjThanks'); if (!box) return;
  var rx = document.querySelector('.woocommerce-thankyou-order-received'); if (rx && !rx.textContent.trim()) rx.style.display = 'none';
  var total = <?php echo (int) $secs; ?>, left = total, url = <?php echo wp_json_encode($account); ?>;
  var s = document.getElementById('tjThanksSecs'), bar = document.getElementById('tjThanksBar');
  var t = setInterval(function () {
    left--; s.textContent = Math.max(left, 0); bar.style.width = (Math.max(left, 0) / total * 100) + '%';
    if (left <= 0) { clearInterval(t); window.__tjAllowNav = 1; location.href = url; }
  }, 1000);
  document.getElementById('tjThanksStay').addEventListener('click', function () { clearInterval(t); box.classList.add('tj-stayed'); });
})();
</script>
<?php
  }
  /** Ticket orders: our own thank-you box replaces WooCommerce's "Thank you. Your order has been received." line. */
  public static function received_text($text, $order) {
    return $order && is_a($order, 'WC_Order') && self::has_tickets($order) ? '' : $text;
  }

  private static function g($a, $k, $d = null) { return is_array($a) && array_key_exists($k, $a) ? $a[$k] : $d; }
}
