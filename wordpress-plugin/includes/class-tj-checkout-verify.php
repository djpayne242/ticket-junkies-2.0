<?php
/**
 * Secure Checkout: "Verify it's you" step.
 * Before the card section (and Place order) appears on the WooCommerce checkout, the customer asks for a
 * 6-digit code by email or text message, types it in, and only then sees the payment form.
 * The server also refuses the order if the billing email wasn't verified in this session.
 * Settings: WooCommerce → Settings → Advanced → "Checkout verification code".
 * Works with the classic checkout ([woocommerce_checkout] shortcode / Elementor checkout widget).
 */
if (!defined('ABSPATH')) exit;

class TJ_Checkout_Verify {
  const TTL = 600;          // a code works for 10 minutes
  const TRIES = 5;          // wrong guesses allowed per code
  const RESEND = 30;        // seconds between sends
  const PER_HOUR = 5;       // codes per visitor session per hour
  const IP_PER_HOUR = 15;   // codes per IP address per hour
  const VERIFIED_FOR = 7200; // a verified email stays verified for 2 hours (or until the order is placed)

  public static function init() {
    if (!class_exists('WooCommerce')) { add_action('woocommerce_loaded', array(__CLASS__, 'hooks')); return; }
    self::hooks();
  }
  public static function hooks() {
    static $done = false;
    if ($done) return;
    $done = true;
    add_filter('woocommerce_get_settings_advanced', array(__CLASS__, 'settings'), 20, 2);
    add_action('woocommerce_review_order_before_payment', array(__CLASS__, 'box'), 5);
    add_action('wc_ajax_tj_cv_send', array(__CLASS__, 'ajax_send'));
    add_action('wc_ajax_tj_cv_check', array(__CLASS__, 'ajax_check'));
    add_action('woocommerce_after_checkout_validation', array(__CLASS__, 'validate'), 10, 2);
    add_action('woocommerce_checkout_order_processed', array(__CLASS__, 'used'), 10, 0);
  }

  // ---------- settings ----------
  public static function enabled() { return get_option('tj_cv_enabled', 'yes') === 'yes'; }
  public static function channel() { $c = get_option('tj_cv_channel', 'choice'); return in_array($c, array('choice', 'email', 'sms'), true) ? $c : 'choice'; }
  public static function sms_ready() {
    if (!class_exists('TJ_Notify')) return false;
    $n = TJ_Notify::N();
    return !empty($n['smsEnabled']) && !empty($n['twilioSid']) && !empty($n['twilioToken']) && !empty($n['twilioFrom']);
  }
  public static function settings($settings, $section = '') {
    if ($section !== '') return $settings;
    $settings[] = array('title' => 'Checkout verification code (TicketJunkies)', 'type' => 'title', 'id' => 'tj_cv_title',
      'desc' => 'Before the card form appears on the Secure Checkout page, the customer gets a 6-digit code by email or text and types it in to prove it\'s them.'
        . (self::sms_ready() ? '' : ' <strong>Text messages are not connected</strong> (TicketJunkies Admin Panel → Settings → Text messages), so codes go by email for now.'));
    $settings[] = array('title' => 'Turn on', 'id' => 'tj_cv_enabled', 'type' => 'checkbox', 'default' => 'yes', 'desc' => 'Ask for a 6-digit code before payment');
    $settings[] = array('title' => 'Send the code by', 'id' => 'tj_cv_channel', 'type' => 'select', 'default' => 'choice', 'options' => array(
      'choice' => 'Customer chooses: email or text', 'email' => 'Email only', 'sms' => 'Text message (email if no mobile number)'));
    $settings[] = array('type' => 'sectionend', 'id' => 'tj_cv_title');
    return $settings;
  }

  // ---------- state (WooCommerce visitor session) ----------
  private static function sess() { return function_exists('WC') && WC()->session ? WC()->session : null; }
  private static function lc($e) { return strtolower(trim((string) $e)); }
  private static function verified_email() {
    $s = self::sess();
    $ok = $s ? $s->get('tj_cv_ok') : null;
    return is_array($ok) && !empty($ok['email']) && (int) $ok['until'] > time() ? $ok['email'] : '';
  }
  private static function needed() {
    return self::enabled() && function_exists('WC') && WC()->cart && WC()->cart->needs_payment();
  }

  // ---------- the box on the checkout page ----------
  public static function box() {
    if (wp_doing_ajax() || !self::needed()) return;
    if (function_exists('is_wc_endpoint_url') && (is_wc_endpoint_url('order-pay') || is_wc_endpoint_url('order-received'))) return;
    // v3.0.26: every new visit to the Secure Checkout page starts with the email / text message choice
    // (a code from an earlier visit no longer skips it). Page refreshes by WooCommerce itself are AJAX and keep the answer.
    $sess = self::sess();
    if ($sess) $sess->set('tj_cv_ok', null);
    $sms = self::sms_ready();
    $ch = self::channel();
    $choice = $sms && $ch === 'choice';
    $cfg = array(
      'send' => WC_AJAX::get_endpoint('tj_cv_send'), 'check' => WC_AJAX::get_endpoint('tj_cv_check'),
      'verified' => self::verified_email(), 'channel' => $sms ? $ch : 'email', 'wait' => self::RESEND,
    );
    ?>
<div id="tj-cv" class="tj-cv" aria-live="polite">
  <div class="tj-cv-head"><span class="tj-cv-ico" aria-hidden="true">🔐</span><div><h3>Verify it's you</h3>
    <p class="tj-cv-sub">For your security, we'll send you a 6-digit code before you enter your card.</p></div></div>
  <div class="tj-cv-step tj-cv-s1">
    <?php if ($choice) : ?>
    <div class="tj-cv-via" role="radiogroup" aria-label="Send my code by">
      <label><input type="radio" name="tj_cv_via" value="email" checked> ✉️ Email</label>
      <label><input type="radio" name="tj_cv_via" value="sms"> 💬 Text message</label>
    </div>
    <?php endif; ?>
    <p class="tj-cv-to"></p>
    <button type="button" class="button alt tj-cv-send">Continue to payment →</button>
  </div>
  <div class="tj-cv-step tj-cv-s2" hidden>
    <p class="tj-cv-sent"></p>
    <label class="tj-cv-label" for="tj-cv-code">Enter your 6-digit code</label>
    <div class="tj-cv-row">
      <input id="tj-cv-code" class="tj-cv-code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" placeholder="••••••">
      <button type="button" class="button alt tj-cv-check">Verify</button>
    </div>
    <p class="tj-cv-links"><button type="button" class="tj-cv-link tj-cv-resend">Send a new code</button> · <button type="button" class="tj-cv-link tj-cv-back">Change email or phone</button></p>
  </div>
  <div class="tj-cv-step tj-cv-s3" hidden><p class="tj-cv-done">✅ <strong>Verified.</strong> Enter your card details below to finish.</p></div>
  <p class="tj-cv-msg" role="alert"></p>
</div>
<script>
(function () {
  var C = <?php echo wp_json_encode($cfg); ?>;
  var box = document.getElementById('tj-cv'); if (!box) return;
  var $ = function (s) { return box.querySelector(s); };
  var body = document.body; body.classList.add('tj-cv-on');
  var email = function () { var f = document.getElementById('billing_email'); return f ? f.value.trim() : ''; };
  var phone = function () { var f = document.getElementById('billing_phone'); return f ? f.value.trim() : ''; };
  var via = function () { var r = box.querySelector('input[name=tj_cv_via]:checked'); return r ? r.value : (C.channel === 'sms' && phone() ? 'sms' : 'email'); };
  var msg = function (t, ok) { var m = $('.tj-cv-msg'); m.textContent = t || ''; m.className = 'tj-cv-msg' + (ok ? ' ok' : ''); };
  var step = function (n) { [1, 2, 3].forEach(function (i) { $('.tj-cv-s' + i).hidden = i !== n; }); $('.tj-cv-sub').hidden = n === 3; };
  var to = function () { var v = via(); $('.tj-cv-to').textContent = v === 'sms' ? (phone() ? 'We\'ll text the code to ' + phone() + '.' : 'Enter your phone number above first.') : (email() ? 'We\'ll email the code to ' + email() + '.' : 'Enter your email address above first.'); };
  var verified = function () { body.classList.add('tj-cv-ok'); step(3); msg(''); };
  var timer = 0, left = 0;
  var cool = function (s) {
    var b = $('.tj-cv-resend'); left = s; clearInterval(timer);
    var tick = function () { if (left <= 0) { clearInterval(timer); b.disabled = false; b.textContent = 'Send a new code'; return; } b.disabled = true; b.textContent = 'Send a new code (' + left + 's)'; left--; };
    tick(); timer = setInterval(tick, 1000);
  };
  var post = function (url, data) {
    var fd = new FormData(); Object.keys(data).forEach(function (k) { fd.append(k, data[k]); });
    return fetch(url, { method: 'POST', body: fd, credentials: 'same-origin' }).then(function (r) { return r.json().catch(function () { return { ok: false, error: 'Something went wrong. Please try again.' }; }); });
  };
  var busy = function (b, on, label) { b.disabled = on; if (label) b.textContent = label; };
  var send = function (btn) {
    msg('');
    var v = via(), e = email(), p = phone();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { msg('Please enter your email address above first.'); var f = document.getElementById('billing_email'); if (f) f.focus(); return; }
    if (v === 'sms' && !p) { msg('Please enter your mobile number above, or choose email.'); return; }
    var old = btn.textContent; busy(btn, true, 'Sending…');
    post(C.send, { email: e, phone: p, via: v }).then(function (r) {
      busy(btn, false, old);
      if (!r.ok) { msg(r.error || 'We could not send a code. Please try again.'); if (r.wait) cool(r.wait); return; }
      $('.tj-cv-sent').textContent = 'We sent a 6-digit code to ' + r.to + '. It works for 10 minutes.' + (r.via === 'email' ? ' Check your spam folder if you don\'t see it.' : '');
      step(2); cool(C.wait); var c = $('.tj-cv-code'); c.value = ''; c.focus();
    }, function () { busy(btn, false, old); msg('No connection. Please try again.'); });
  };
  var check = function () {
    var c = $('.tj-cv-code').value.replace(/\D/g, '');
    if (c.length !== 6) { msg('Please enter all 6 digits.'); return; }
    var b = $('.tj-cv-check'); busy(b, true, 'Checking…');
    post(C.check, { code: c, email: email() }).then(function (r) {
      busy(b, false, 'Verify');
      if (!r.ok) { msg(r.error || 'That code is not right.'); if (r.again) step(1); return; }
      C.verified = email().toLowerCase(); verified();
    }, function () { busy(b, false, 'Verify'); msg('No connection. Please try again.'); });
  };
  $('.tj-cv-send').addEventListener('click', function () { send(this); });
  $('.tj-cv-resend').addEventListener('click', function () { send(this); });
  $('.tj-cv-back').addEventListener('click', function () { step(1); msg(''); to(); });
  $('.tj-cv-check').addEventListener('click', check);
  $('.tj-cv-code').addEventListener('input', function () { this.value = this.value.replace(/\D/g, '').slice(0, 6); if (this.value.length === 6) check(); });
  $('.tj-cv-code').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); check(); } });
  box.addEventListener('change', function (e) { if (e.target.name === 'tj_cv_via') to(); });
  document.addEventListener('input', function (e) {
    if (!e.target || (e.target.id !== 'billing_email' && e.target.id !== 'billing_phone')) return;
    if (e.target.id === 'billing_email' && body.classList.contains('tj-cv-ok') && email().toLowerCase() !== C.verified) { body.classList.remove('tj-cv-ok'); step(1); msg('Your email changed, so please verify again.'); }
    if (!$('.tj-cv-s1').hidden) to();
  });
  if (C.verified && C.verified === email().toLowerCase()) verified(); else { step(1); to(); }
})();
</script>
<?php
  }

  // ---------- AJAX ----------
  private static function out($a) { wp_send_json($a); }
  private static function mask_email($e) {
    list($u, $d) = array_pad(explode('@', $e, 2), 2, '');
    return substr($u, 0, min(2, strlen($u))) . str_repeat('•', max(1, min(6, strlen($u) - 2))) . '@' . $d;
  }
  private static function ip() { return isset($_SERVER['REMOTE_ADDR']) ? sanitize_text_field(wp_unslash($_SERVER['REMOTE_ADDR'])) : ''; }

  public static function ajax_send() {
    $s = self::sess();
    if (!self::enabled() || !$s) self::out(array('ok' => false, 'error' => 'Verification is not available right now. Please refresh the page.'));
    if (!$s->has_session()) $s->set_customer_session_cookie(true);
    $email = sanitize_email(wp_unslash(isset($_POST['email']) ? $_POST['email'] : ''));
    if (!is_email($email)) self::out(array('ok' => false, 'error' => 'Please enter a valid email address above.'));
    $via = (isset($_POST['via']) && $_POST['via'] === 'sms' && self::sms_ready() && self::channel() !== 'email') ? 'sms' : 'email';
    $phone = '';
    if ($via === 'sms') {
      $phone = TJ_Notify::normalize_phone(sanitize_text_field(wp_unslash(isset($_POST['phone']) ? $_POST['phone'] : '')));
      if (!$phone) {
        if (self::channel() === 'sms') $via = 'email';
        else self::out(array('ok' => false, 'error' => 'Please enter a mobile number with the area code (for example 242 555 1234), or choose email.'));
      }
    }
    $now = time();
    $st = $s->get('tj_cv');
    $st = is_array($st) ? $st : array();
    $sends = array_values(array_filter(isset($st['sends']) ? (array) $st['sends'] : array(), function ($t) use ($now) { return $t > $now - 3600; }));
    if ($sends && end($sends) > $now - self::RESEND) { $w = self::RESEND - ($now - end($sends)); self::out(array('ok' => false, 'error' => 'Please wait ' . $w . ' seconds before asking for a new code.', 'wait' => $w)); }
    if (count($sends) >= self::PER_HOUR) self::out(array('ok' => false, 'error' => 'Too many codes were requested. Please try again in an hour, or contact us for help.'));
    $ipk = 'tj_cv_ip_' . md5(self::ip());
    $ipn = (int) get_transient($ipk);
    if ($ipn >= self::IP_PER_HOUR) self::out(array('ok' => false, 'error' => 'Too many codes were requested. Please try again in an hour, or contact us for help.'));

    $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
    $sent = $via === 'sms' ? self::send_sms($phone, $code) : self::send_email($email, $code);
    if (!$sent) self::out(array('ok' => false, 'error' => $via === 'sms' ? 'We could not text that number. Please check it, or choose email.' : 'We could not send the email right now. Please try again in a minute, or contact us for help.'));

    $sends[] = $now;
    set_transient($ipk, $ipn + 1, HOUR_IN_SECONDS);
    $s->set('tj_cv', array('email' => self::lc($email), 'hash' => wp_hash($code . '|' . self::lc($email)), 'exp' => $now + self::TTL, 'tries' => 0, 'sends' => $sends));
    self::out(array('ok' => true, 'via' => $via, 'to' => $via === 'sms' ? '•••• ' . substr($phone, -4) : self::mask_email($email)));
  }

  public static function ajax_check() {
    $s = self::sess();
    $st = $s ? $s->get('tj_cv') : null;
    $email = self::lc(sanitize_email(wp_unslash(isset($_POST['email']) ? $_POST['email'] : '')));
    $code = preg_replace('/\D/', '', (string) wp_unslash(isset($_POST['code']) ? $_POST['code'] : ''));
    if (!is_array($st) || empty($st['hash'])) self::out(array('ok' => false, 'again' => true, 'error' => 'Please ask for a code first.'));
    if ((int) $st['exp'] < time()) { unset($st['hash']); $s->set('tj_cv', $st); self::out(array('ok' => false, 'again' => true, 'error' => 'That code has expired. Please ask for a new one.')); }
    if ($email !== $st['email']) self::out(array('ok' => false, 'again' => true, 'error' => 'Your email changed. Please ask for a new code.'));
    if (!hash_equals($st['hash'], wp_hash($code . '|' . $email))) {
      $st['tries'] = (int) $st['tries'] + 1;
      if ($st['tries'] >= self::TRIES) { unset($st['hash']); $s->set('tj_cv', $st); self::out(array('ok' => false, 'again' => true, 'error' => 'Too many wrong tries. Please ask for a new code.')); }
      $s->set('tj_cv', $st);
      $left = self::TRIES - $st['tries'];
      self::out(array('ok' => false, 'error' => 'That code is not right. ' . $left . ' ' . ($left === 1 ? 'try' : 'tries') . ' left.'));
    }
    unset($st['hash']);
    $s->set('tj_cv', $st);
    $s->set('tj_cv_ok', array('email' => $email, 'until' => time() + self::VERIFIED_FOR));
    self::out(array('ok' => true));
  }

  // ---------- sending ----------
  private static function send_email($to, $code) {
    $site = get_bloginfo('name') ?: 'TicketJunkies';
    $codeHtml = '<div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#1b1f2a;background:#f3f5f9;border-radius:12px;padding:16px 10px;text-align:center;margin:6px 0 18px;font-family:Menlo,Consolas,monospace">' . esc_html($code) . '</div>';
    $body = '<p style="margin:0 0 12px">Here is your code to continue to payment on the Secure Checkout page:</p>' . $codeHtml
      . '<p style="margin:0 0 10px">It works for <strong>10 minutes</strong>. Never share this code with anyone; ' . esc_html($site) . ' will never ask you for it.</p>'
      . '<p style="margin:0;color:#6b7280">If you didn\'t try to buy tickets just now, you can ignore this email.</p>';
    $html = class_exists('TJ_Notify') ? TJ_Notify::email_layout(array('siteUrl' => TJ_Notify::site(), 'heading' => 'Your checkout code', 'preheader' => 'Your code is ' . $code, 'bodyHtml' => $body)) : $body;
    $headers = array('Content-Type: text/html; charset=UTF-8');
    $from = '';
    if (class_exists('TJ_Notify')) { $n = TJ_Notify::N(); if (!empty($n['emailFrom'])) { $headers[] = 'From: ' . $n['emailFrom']; $from = $n['emailFrom']; } }
    if (!$from) $from = get_option('admin_email');
    $fromAddr = preg_match('/[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}/i', (string) $from, $mm) ? $mm[0] : '';
    $text = "Your " . $site . " checkout code is: " . $code . "\n\nEnter it on the Secure Checkout page to continue to payment. It works for 10 minutes.\nNever share this code. If you didn't try to buy tickets, ignore this email.";
    // Bounce address = the From address (not the hosting server's own name), so SPF passes for your domain and the
    // email is far less likely to land in spam. Plus a plain-text copy for mail apps that prefer it.
    $init = function ($pm) use ($fromAddr, $text) { if ($fromAddr) $pm->Sender = $fromAddr; $pm->AltBody = $text; };
    add_action('phpmailer_init', $init, 99);
    try { $ok = (bool) wp_mail($to, $code . ' is your ' . $site . ' checkout code', $html, $headers); }
    finally { remove_action('phpmailer_init', $init, 99); }
    return $ok;
  }
  /** Straight to Twilio (not the message log, so codes are never stored). */
  private static function send_sms($to, $code) {
    $n = TJ_Notify::N();
    $res = wp_remote_post('https://api.twilio.com/2010-04-01/Accounts/' . rawurlencode($n['twilioSid']) . '/Messages.json', array(
      'timeout' => 15,
      'headers' => array('Authorization' => 'Basic ' . base64_encode($n['twilioSid'] . ':' . $n['twilioToken'])),
      'body' => array('To' => $to, 'From' => $n['twilioFrom'], 'Body' => $code . ' is your TicketJunkies checkout code. It works for 10 minutes. Never share it.'),
    ));
    if (is_wp_error($res)) return false;
    $c = (int) wp_remote_retrieve_response_code($res);
    return $c >= 200 && $c < 300;
  }

  // ---------- server-side check when the order is placed ----------
  public static function validate($data, $errors) {
    if (!self::needed()) return;
    $email = self::lc(isset($data['billing_email']) ? $data['billing_email'] : '');
    if (!$email || self::verified_email() !== $email) {
      $errors->add('tj_verify', '<strong>Please verify it\'s you first.</strong> Use the "Verify it\'s you" box to get your 6-digit code before paying.');
    }
  }
  /** One verification per purchase. */
  public static function used() {
    $s = self::sess();
    if ($s) { $s->set('tj_cv_ok', null); $s->set('tj_cv', null); }
  }

  /** Styles (classic checkout only). */
  public static function styles() {
    if (!self::enabled() || !function_exists('is_checkout') || !is_checkout() || (function_exists('is_order_received_page') && is_order_received_page())) return;
    $ink = 'var(--tjt-ink, #1b1f2a)'; $muted = 'var(--tjt-muted, #6b7280)'; $card = 'var(--tjt-card, #fff)'; $line = 'var(--tjt-line, #e5e7eb)'; $r = 'var(--tjt-radius, 14px)';
    echo "<style id='tj-cv-css'>
body.tj-cv-on:not(.tj-cv-ok) .woocommerce-checkout #payment,body.tj-cv-on:not(.tj-cv-ok) .woocommerce-checkout #tjWcap{display:none!important}
.woocommerce-checkout .tj-cv{margin:18px 0;padding:18px;border:1px solid $line;border-radius:$r;background:$card;color:$ink;box-shadow:0 6px 18px rgba(20,30,60,.06)}
.woocommerce-checkout .tj-cv-head{display:flex;gap:12px;align-items:flex-start;margin-bottom:12px}
.woocommerce-checkout .tj-cv-ico{flex:none;width:42px;height:42px;border-radius:12px;display:grid;place-items:center;font-size:22px;background:linear-gradient(135deg,rgba(55,110,184,.16),rgba(235,116,42,.16))}
.woocommerce-checkout .tj-cv h3{margin:0 0 2px!important;font-size:1.15rem;font-weight:800;color:$ink}
.woocommerce-checkout .tj-cv p{margin:0 0 10px}
.woocommerce-checkout .tj-cv-sub,.woocommerce-checkout .tj-cv-to,.woocommerce-checkout .tj-cv-sent{color:$muted;font-size:.93rem}
.woocommerce-checkout .tj-cv-via{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}
.woocommerce-checkout .tj-cv-via label{display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border:1px solid $line;border-radius:999px;cursor:pointer;font-weight:600;margin:0}
.woocommerce-checkout .tj-cv-via label:has(input:checked){border-color:#376eb8;background:rgba(55,110,184,.1)}
.woocommerce-checkout .tj-cv .button.alt{width:100%;min-height:50px;font-weight:800;font-size:1.02rem}
.woocommerce-checkout .tj-cv-label{display:block;font-weight:700;margin:0 0 6px}
.woocommerce-checkout .tj-cv-row{display:flex;gap:10px}
.woocommerce-checkout .tj-cv-row .button.alt{width:auto;flex:none;padding:0 22px}
.woocommerce-checkout input.tj-cv-code{flex:1;min-width:0;min-height:50px;font-size:1.6rem!important;letter-spacing:.5em;text-align:center;font-weight:800;font-family:Menlo,Consolas,monospace;border:1px solid $line;border-radius:10px;padding:6px 10px;background:$card;color:$ink}
.woocommerce-checkout .tj-cv-links{margin:10px 0 0!important;font-size:.88rem;color:$muted}
.woocommerce-checkout .tj-cv-link{background:none!important;border:0!important;padding:0!important;color:#376eb8!important;text-decoration:underline;cursor:pointer;font:inherit;min-height:0!important;box-shadow:none!important}
.woocommerce-checkout .tj-cv-link:disabled{color:$muted!important;text-decoration:none;cursor:default}
.woocommerce-checkout .tj-cv-msg{margin:10px 0 0!important;color:#c0392b;font-weight:600;font-size:.93rem}
.woocommerce-checkout .tj-cv-msg:empty{display:none}
.woocommerce-checkout .tj-cv-done{margin:0!important;padding:10px 12px;border-radius:10px;background:rgba(132,214,95,.16)}
:root[data-theme=dark] .woocommerce-checkout .tj-cv-link{color:#8fb6ff!important}
:root[data-theme=dark] .woocommerce-checkout .tj-cv-msg{color:#ff8a7a}
</style>";
  }
}
add_action('wp_head', array('TJ_Checkout_Verify', 'styles'), 99);
