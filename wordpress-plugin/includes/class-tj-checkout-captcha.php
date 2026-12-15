<?php
/**
 * Google reCAPTCHA ("I'm not a robot") on the WooCommerce secure checkout page.
 * Uses the keys and the "protect checkout" switch from TicketJunkies → Settings → Robot check.
 * Classic checkout ([woocommerce_checkout]): the box sits under the billing details (outside the order
 * summary that WooCommerce reloads). Block checkout: the box is placed just above "Place order" and its
 * answer travels with the order as Store API extension data (namespace tj-captcha).
 * Either way the order is refused on the server until the box is ticked.
 */
if (!defined('ABSPATH')) exit;

class TJ_Checkout_Captcha {
  public static function init() {
    if (!class_exists('WooCommerce')) { add_action('woocommerce_loaded', array(__CLASS__, 'hooks')); return; }
    self::hooks();
  }
  public static function hooks() {
    static $done = false;
    if ($done) return;
    $done = true;
    add_action('woocommerce_checkout_after_customer_details', array(__CLASS__, 'box'), 30);
    add_action('woocommerce_after_checkout_validation', array(__CLASS__, 'validate'), 20, 2);
    // block checkout
    add_filter('render_block_woocommerce/checkout', array(__CLASS__, 'block_box'), 20);
    add_action('woocommerce_blocks_loaded', array(__CLASS__, 'store_api'));
    if (did_action('woocommerce_blocks_loaded')) self::store_api();
    add_action('woocommerce_store_api_checkout_update_order_from_request', array(__CLASS__, 'validate_block'), 5, 2);
  }
  public static function store_api() {
    static $done = false;
    if ($done || !function_exists('woocommerce_store_api_register_endpoint_data') || !class_exists('Automattic\WooCommerce\StoreApi\Schemas\V1\CheckoutSchema')) return;
    $done = true;
    woocommerce_store_api_register_endpoint_data(array(
      'endpoint' => \Automattic\WooCommerce\StoreApi\Schemas\V1\CheckoutSchema::IDENTIFIER,
      'namespace' => 'tj-captcha',
      'schema_callback' => function () { return array('token' => array('description' => 'reCAPTCHA answer', 'type' => array('string', 'null'), 'context' => array('view', 'edit'))); },
      'schema_type' => ARRAY_A,
    ));
  }
  public static function validate_block($order, $request) {
    if (self::site_key() === '') return;
    $ext = (array) $request->get_param('extensions');
    $token = isset($ext['tj-captcha']['token']) && is_string($ext['tj-captcha']['token']) ? $ext['tj-captcha']['token'] : '';
    $msg = TJ_REST::captcha_check($token);
    if ($msg === '') return;
    if (class_exists('Automattic\WooCommerce\StoreApi\Exceptions\RouteException')) throw new \Automattic\WooCommerce\StoreApi\Exceptions\RouteException('tj_captcha', $msg, 400);
    throw new \Exception($msg);
  }
  /** Block checkout: our box goes after the checkout block in the page, then moves itself right under "Place Order", in the same box. */
  public static function block_box($html) {
    $key = self::site_key();
    if ($key === '' || is_admin()) return $html;
    ob_start(); ?>
<div class="tj-wcap tj-wcap-block" id="tjWcap"><h3 class="tj-wcap-h">🛡️ Security check</h3><p class="tj-wcap-p">Tick “I’m not a robot” below, then press <strong>Place Order</strong>.</p><div id="tjWcapBox" class="tj-wcap-box"></div><p class="tj-wcap-f">Protected by Google reCAPTCHA · <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Privacy</a> · <a href="https://policies.google.com/terms" target="_blank" rel="noopener">Terms</a></p></div>
<style>.tj-wcap{margin:18px 0;padding:14px 18px 12px;border:1px solid var(--line,rgba(127,127,127,.28));border-top:4px solid var(--orange,#eb742a);border-radius:var(--radius,14px);background:linear-gradient(160deg,rgba(235,116,42,.09),rgba(132,214,95,.05) 60%,transparent),var(--card,transparent);box-shadow:var(--shadow,none);transition:border-color .2s,box-shadow .2s}.tj-wcap-h{margin:0 0 4px;font-size:1.05rem}.tj-wcap-p{margin:0 0 12px;font-size:.92rem;opacity:.85}.tj-wcap-box{min-height:78px}.tj-wcap-box iframe{width:304px!important;height:78px!important;max-width:none!important}.tj-wcap-f{margin:8px 0 0;font-size:.72rem;opacity:.7}.tj-wcap-f a{color:inherit;text-decoration:underline}.tj-wcap.tj-wcap-ok{border-color:var(--green,#84d65f);box-shadow:0 0 0 3px rgba(132,214,95,.18)}.tj-wcap.tj-wcap-err{border-color:#d63638;box-shadow:0 0 0 2px rgba(214,54,56,.15)}.tj-wcap-host,.wc-block-checkout__actions:has(+ #tjWcap),#payment:has(+ #tjWcap){margin-bottom:0!important;padding:16px 18px 6px!important;border:1px solid var(--line,rgba(127,127,127,.28));border-top:4px solid var(--orange,#eb742a);border-bottom:0!important;border-radius:var(--radius,14px) var(--radius,14px) 0 0!important;background:linear-gradient(160deg,rgba(235,116,42,.09),rgba(132,214,95,.05) 60%,transparent),var(--card,transparent)}.tj-wcap.tj-wcap-joined{margin-top:0!important;padding-top:10px;border-top:0;border-radius:0 0 var(--radius,14px) var(--radius,14px);background:linear-gradient(160deg,rgba(132,214,95,.04),transparent 60%),var(--card,transparent);box-shadow:none}.tj-wcap-joined .tj-wcap-h{display:none}.tj-wcap-joined .tj-wcap-p{margin:0 0 10px}.tj-wcap-host:has(+ .tj-wcap-ok),.wc-block-checkout__actions:has(+ #tjWcap.tj-wcap-ok),#payment:has(+ #tjWcap.tj-wcap-ok){border-color:var(--green,#84d65f)}.tj-wcap-host:has(+ .tj-wcap-err),.wc-block-checkout__actions:has(+ #tjWcap.tj-wcap-err),#payment:has(+ #tjWcap.tj-wcap-err){border-color:#d63638}</style>
<script>
(function () {
  var key = <?php echo wp_json_encode($key); ?>, id = null, box = document.getElementById('tjWcap');
  var setTok = function (t) { try { var d = window.wp && wp.data && wp.data.dispatch('wc/store/checkout'); if (!d) return; (d.setExtensionData || d.__internalSetExtensionData).call(d, 'tj-captcha', { token: t || '' }); } catch (e) {} };
  // v3.0.25: right under the Place Order button, in the same box (WooCommerce may redraw the checkout, so keep it there)
  var place = function () {
    var act = document.querySelector('.wc-block-checkout__actions');
    if (!act || !act.parentNode) return false;
    if (box.previousElementSibling !== act) act.parentNode.insertBefore(box, act.nextSibling);
    act.classList.add('tj-wcap-host'); box.classList.add('tj-wcap-joined');
    return true;
  };
  if (window.MutationObserver) new MutationObserver(function () { var act = document.querySelector('.wc-block-checkout__actions'); if (act && (box.previousElementSibling !== act || !act.classList.contains('tj-wcap-host'))) place(); }).observe(document.body, { childList: true, subtree: true });
  var render = function () {
    if (id !== null || !window.grecaptcha || !grecaptcha.render) return;
    id = grecaptcha.render('tjWcapBox', { sitekey: key, theme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
      callback: function (t) { box.classList.remove('tj-wcap-err'); box.classList.add('tj-wcap-ok'); setTok(t); }, 'expired-callback': function () { box.classList.remove('tj-wcap-ok'); setTok(''); } });
  };
  var fit = function () { var b = document.getElementById('tjWcapBox'); if (!b || !b.clientWidth) return; var k = Math.min(1, b.clientWidth / 304); b.style.transformOrigin = '0 0'; b.style.transform = k < 1 ? 'scale(' + k.toFixed(3) + ')' : ''; b.style.height = b.style.minHeight = k < 1 ? Math.ceil(78 * k) + 'px' : ''; };
  if (window.ResizeObserver) { var ro = new ResizeObserver(fit); var w8 = setInterval(function () { var b = document.getElementById('tjWcapBox'); if (b) { ro.observe(b); clearInterval(w8); } }, 300); }
  window.addEventListener('resize', fit);
  var fitN = 0, fitT = setInterval(function () { fit(); if (++fitN > 40) clearInterval(fitT); }, 500);
  if (window.jQuery) jQuery(document.body).on('updated_checkout', fit);
  document.addEventListener('click', function () { setTimeout(fit, 400); }, true);
  var tries = 0, t = setInterval(function () { if (place() || ++tries > 60) { clearInterval(t); window.tjWcapReady = render; var s = document.createElement('script'); s.src = 'https://www.google.com/recaptcha/api.js?onload=tjWcapReady&render=explicit'; s.async = true; document.head.appendChild(s); } }, 250);
  // after a refused order the answer is used up: ask for a fresh tick
  var wasBusy = false;
  var watch = function () {
    if (!window.wp || !wp.data || !wp.data.subscribe) return setTimeout(watch, 500);
    wp.data.subscribe(function () {
      var sel = wp.data.select('wc/store/checkout'); if (!sel) return;
      var busy = sel.isProcessing() || sel.isBeforeProcessing();
      if (wasBusy && !busy && !sel.isComplete() && id !== null) { grecaptcha.reset(id); box.classList.remove('tj-wcap-ok'); setTok(''); if (sel.hasError()) box.classList.add('tj-wcap-err'); }
      wasBusy = busy;
    });
  };
  watch();
})();
</script>
<?php
    return $html . ob_get_clean();
  }
  /** Site key when the robot check protects checkout, else ''. */
  public static function site_key() {
    if (!class_exists('TJ_REST') || !method_exists('TJ_REST', 'captcha_public')) return '';
    $c = TJ_REST::captcha_public();
    return !empty($c['checkout']) && !empty($c['siteKey']) ? (string) $c['siteKey'] : '';
  }
  public static function box() {
    $key = self::site_key();
    if ($key === '') return;
    echo '<div class="tj-wcap" id="tjWcap"><h3 class="tj-wcap-h">🛡️ Security check</h3><p class="tj-wcap-p">Tick “I’m not a robot” below, then press <strong>Place Order</strong>.</p><div id="tjWcapBox" class="tj-wcap-box"></div><p class="tj-wcap-f">Protected by Google reCAPTCHA · <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Privacy</a> · <a href="https://policies.google.com/terms" target="_blank" rel="noopener">Terms</a></p></div>';
    echo '<style>.tj-wcap{margin:22px 0 6px;padding:14px 18px 12px;border:1px solid var(--line,rgba(127,127,127,.28));border-top:4px solid var(--orange,#eb742a);border-radius:var(--radius,14px);background:linear-gradient(160deg,rgba(235,116,42,.09),rgba(132,214,95,.05) 60%,transparent),var(--card,transparent);box-shadow:var(--shadow,none);transition:border-color .2s,box-shadow .2s}.tj-wcap-h{margin:0 0 4px;font-size:1.05rem}.tj-wcap-p{margin:0 0 12px;font-size:.92rem;opacity:.85}.tj-wcap-box{min-height:78px}.tj-wcap-box iframe{width:304px!important;height:78px!important;max-width:none!important}.tj-wcap-f{margin:8px 0 0;font-size:.72rem;opacity:.7}.tj-wcap-f a{color:inherit;text-decoration:underline}.tj-wcap.tj-wcap-ok{border-color:var(--green,#84d65f);box-shadow:0 0 0 3px rgba(132,214,95,.18)}.tj-wcap.tj-wcap-err{border-color:#d63638;box-shadow:0 0 0 2px rgba(214,54,56,.15)}.tj-wcap-host,.wc-block-checkout__actions:has(+ #tjWcap),#payment:has(+ #tjWcap){margin-bottom:0!important;padding:16px 18px 6px!important;border:1px solid var(--line,rgba(127,127,127,.28));border-top:4px solid var(--orange,#eb742a);border-bottom:0!important;border-radius:var(--radius,14px) var(--radius,14px) 0 0!important;background:linear-gradient(160deg,rgba(235,116,42,.09),rgba(132,214,95,.05) 60%,transparent),var(--card,transparent)}.tj-wcap.tj-wcap-joined{margin-top:0!important;padding-top:10px;border-top:0;border-radius:0 0 var(--radius,14px) var(--radius,14px);background:linear-gradient(160deg,rgba(132,214,95,.04),transparent 60%),var(--card,transparent);box-shadow:none}.tj-wcap-joined .tj-wcap-h{display:none}.tj-wcap-joined .tj-wcap-p{margin:0 0 10px}.tj-wcap-host:has(+ .tj-wcap-ok),.wc-block-checkout__actions:has(+ #tjWcap.tj-wcap-ok),#payment:has(+ #tjWcap.tj-wcap-ok){border-color:var(--green,#84d65f)}.tj-wcap-host:has(+ .tj-wcap-err),.wc-block-checkout__actions:has(+ #tjWcap.tj-wcap-err),#payment:has(+ #tjWcap.tj-wcap-err){border-color:#d63638}</style>';
    ?>
<script>
(function () {
  var key = <?php echo wp_json_encode($key); ?>, id = null;
  var dark = function () { return document.documentElement.getAttribute('data-theme') === 'dark'; };
  window.tjWcapReady = function () {
    var el = document.getElementById('tjWcapBox');
    if (!el || id !== null || !window.grecaptcha) return;
    id = grecaptcha.render(el, { sitekey: key, theme: dark() ? 'dark' : 'light', callback: function () { var b = document.getElementById('tjWcap'); if (b) { b.classList.remove('tj-wcap-err'); b.classList.add('tj-wcap-ok'); } }, 'expired-callback': function () { var b = document.getElementById('tjWcap'); if (b) b.classList.remove('tj-wcap-ok'); } });
  };
  var fit = function () { var b = document.getElementById('tjWcapBox'); if (!b || !b.clientWidth) return; var k = Math.min(1, b.clientWidth / 304); b.style.transformOrigin = '0 0'; b.style.transform = k < 1 ? 'scale(' + k.toFixed(3) + ')' : ''; b.style.height = b.style.minHeight = k < 1 ? Math.ceil(78 * k) + 'px' : ''; };
  if (window.ResizeObserver) { var ro = new ResizeObserver(fit); var w8 = setInterval(function () { var b = document.getElementById('tjWcapBox'); if (b) { ro.observe(b); clearInterval(w8); } }, 300); }
  window.addEventListener('resize', fit);
  var fitN = 0, fitT = setInterval(function () { fit(); if (++fitN > 40) clearInterval(fitT); }, 500);
  if (window.jQuery) jQuery(document.body).on('updated_checkout', fit);
  document.addEventListener('click', function () { setTimeout(fit, 400); }, true);
  // v3.0.25: right under the Place order button, in the same box
  var place = function () { var b = document.getElementById('tjWcap'), p = document.getElementById('payment'); if (!b || !p || !p.parentNode) return; if (b.previousElementSibling !== p) p.parentNode.insertBefore(b, p.nextSibling); p.classList.add('tj-wcap-host'); b.classList.add('tj-wcap-joined'); };
  place();
  if (window.jQuery) jQuery(document.body).on('updated_checkout', place);
  var s = document.createElement('script');
  s.src = 'https://www.google.com/recaptcha/api.js?onload=tjWcapReady&render=explicit';
  s.async = true; s.defer = true;
  document.head.appendChild(s);
  // A refused order leaves the used answer behind: ask for a fresh tick.
  if (window.jQuery) jQuery(document.body).on('checkout_error', function () {
    if (id !== null && window.grecaptcha) { grecaptcha.reset(id); var b2 = document.getElementById('tjWcap'); if (b2) b2.classList.remove('tj-wcap-ok'); }
    var b = document.getElementById('tjWcap'); if (b) b.classList.add('tj-wcap-err');
  });
})();
</script>
<?php
  }
  public static function validate($data, $errors) {
    if (self::site_key() === '') return;
    $token = isset($_POST['g-recaptcha-response']) ? (string) wp_unslash($_POST['g-recaptcha-response']) : '';
    $msg = TJ_REST::captcha_check($token);
    if ($msg !== '') $errors->add('tj_captcha', $msg);
  }
}
