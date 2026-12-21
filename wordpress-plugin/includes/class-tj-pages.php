<?php
/**
 * About Us, Contact Us, Terms & Conditions and Privacy Policy pages + the contact form.
 *
 * - [tj_contact]: contact form. Every message is saved in WordPress (TicketJunkies → Contact messages)
 *   and emailed to the TicketJunkies admin address, with Reply-To set to the sender. The sender gets a copy.
 * - The four pages are filled with TicketJunkies text once, when they are empty (your own text is never replaced).
 *   TicketJunkies → Start here has a button to put the text back later.
 * The text is normal WordPress content: edit it like any page.
 */
if (!defined('ABSPATH')) exit;

class TJ_Pages {
  const CPT = 'tj_contact';
  const UPDATED = 'November 29, 2026';
  const REFUND_UPDATED = 'December 1, 2026';
  /** Text of WooCommerce's sample "Refund and Returns Policy" page (safe to replace). */
  const WC_REFUND_SAMPLE = 'Our refund and returns policy lasts 30 days';

  public static function init() {
    add_shortcode('tj_contact', array(__CLASS__, 'shortcode'));
    add_action('init', array(__CLASS__, 'register_cpt'));
    add_action('rest_api_init', function () {
      register_rest_route('tj/v1', '/contact', array('methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => array(__CLASS__, 'r_contact')));
    });
    add_action('wp_head', array(__CLASS__, 'styles'), 30);
    add_action('admin_init', array(__CLASS__, 'fill_once'));
    add_action('admin_init', array(__CLASS__, 'faq_once'), 9);
    add_action('admin_init', array(__CLASS__, 'faq_seating_once'), 10);
    add_action('admin_init', array(__CLASS__, 'faq_ppv_once'), 11);
    add_action('admin_init', array(__CLASS__, 'faq_rsvp_once'), 12);
    add_action('admin_init', array(__CLASS__, 'faq_v306_once'), 13);
    add_action('admin_init', array(__CLASS__, 'faq_v308_once'), 14);
    add_action('admin_init', array(__CLASS__, 'faq_v310_once'), 15);
    add_action('admin_init', array(__CLASS__, 'faq_v311_once'), 16);
    add_action('admin_init', array(__CLASS__, 'faq_v312_once'), 17);
    add_action('admin_init', array(__CLASS__, 'faq_v313_once'), 18);
    add_action('admin_init', array(__CLASS__, 'faq_v314_once'), 19);
    add_action('admin_init', array(__CLASS__, 'faq_v315_once'), 20);
    add_action('admin_init', array(__CLASS__, 'faq_v316_once'), 21);
    add_action('admin_init', array(__CLASS__, 'faq_v317_once'), 22);
    add_action('admin_init', array(__CLASS__, 'faq_v320_once'), 23);
    add_action('admin_init', array(__CLASS__, 'faq_v323_once'), 24);
    add_action('admin_init', array(__CLASS__, 'faq_v324_once'), 25);
    add_action('admin_init', array(__CLASS__, 'faq_v325_once'), 26);
    add_action('admin_init', array(__CLASS__, 'faq_v326_once'), 27);
    add_action('admin_init', array(__CLASS__, 'faq_v327_once'), 28);
    add_action('admin_init', array(__CLASS__, 'faq_v331_once'), 29);
    add_action('admin_init', array(__CLASS__, 'faq_v332_once'), 30);
    add_action('admin_init', array(__CLASS__, 'faq_v334_once'), 31);
    add_action('admin_init', array(__CLASS__, 'faq_v335_once'), 32);
    add_action('admin_init', array(__CLASS__, 'faq_v336_once'), 33);
    add_action('admin_init', array(__CLASS__, 'faq_v337_once'), 34);
    add_action('admin_init', array(__CLASS__, 'faq_v338_once'), 35);
    add_action('admin_init', array(__CLASS__, 'faq_v339_once'), 36);
    add_action('admin_init', array(__CLASS__, 'faq_v341_once'), 37);
    add_action('admin_init', array(__CLASS__, 'faq_v343_once'), 38);
    add_action('admin_init', array(__CLASS__, 'faq_v344_once'), 39);
    add_action('admin_init', array(__CLASS__, 'faq_v346_once'), 40);
    add_action('admin_init', array(__CLASS__, 'faq_v347_once'), 41);
    add_action('admin_init', array(__CLASS__, 'faq_v348_once'), 42);
    add_action('admin_init', array(__CLASS__, 'faq_v349_once'), 43);
    add_filter('body_class', array(__CLASS__, 'body_class'));
    add_action('admin_post_tj_fill_pages', array(__CLASS__, 'fill_action'));
    add_filter('manage_' . self::CPT . '_posts_columns', array(__CLASS__, 'columns'));
    add_action('manage_' . self::CPT . '_posts_custom_column', array(__CLASS__, 'column'), 10, 2);
    add_action('add_meta_boxes_' . self::CPT, array(__CLASS__, 'meta_box'));
    add_filter('post_row_actions', array(__CLASS__, 'row_actions'), 10, 2);
    add_filter('display_post_states', function ($st, $p) { return $p->post_type === self::CPT ? array() : $st; }, 99, 2);
    add_action('admin_menu', array(__CLASS__, 'menu_badge'), 99);
  }

  // =====================================================================
  // Contact messages (saved in WordPress)
  // =====================================================================
  public static function register_cpt() {
    register_post_type(self::CPT, array(
      'labels' => array('name' => 'Contact messages', 'singular_name' => 'Contact message', 'menu_name' => 'Contact messages', 'all_items' => 'Contact messages',
        'edit_item' => 'Contact message', 'search_items' => 'Search messages', 'not_found' => 'No messages yet', 'not_found_in_trash' => 'No messages in the bin'),
      'public' => false, 'show_ui' => true, 'show_in_menu' => 'ticketjunkies', 'show_in_rest' => false, 'supports' => array('title'),
      'capability_type' => 'post', 'capabilities' => array('create_posts' => 'do_not_allow', 'edit_posts' => 'manage_options', 'edit_others_posts' => 'manage_options',
        'delete_posts' => 'manage_options', 'delete_others_posts' => 'manage_options', 'read_private_posts' => 'manage_options', 'publish_posts' => 'manage_options',
        'edit_post' => 'manage_options', 'delete_post' => 'manage_options', 'read_post' => 'manage_options'),
      'map_meta_cap' => false,
    ));
  }
  public static function columns($c) {
    return array('cb' => $c['cb'], 'title' => 'Subject', 'tj_from' => 'From', 'tj_topic' => 'Topic', 'tj_mail' => 'Emailed to you', 'date' => 'Received');
  }
  public static function column($col, $id) {
    if ($col === 'tj_from') {
      $e = get_post_meta($id, '_tj_email', true);
      echo esc_html(get_post_meta($id, '_tj_name', true)) . '<br><a href="mailto:' . esc_attr($e) . '">' . esc_html($e) . '</a>';
      $p = get_post_meta($id, '_tj_phone', true); if ($p) echo '<br>' . esc_html($p);
      if (get_post_meta($id, '_tj_unread', true)) echo ' <strong style="color:#d63638">● new</strong>';
    }
    if ($col === 'tj_topic') echo esc_html(get_post_meta($id, '_tj_topic', true));
    if ($col === 'tj_mail') { $s = get_post_meta($id, '_tj_mail', true); echo $s === 'sent' ? '<span class="dashicons dashicons-yes" style="color:#00a32a"></span> Yes' : '<span style="color:#d63638"><span class="dashicons dashicons-warning"></span> No, read it here</span>'; }
  }
  public static function row_actions($a, $post) {
    if ($post->post_type !== self::CPT) return $a;
    unset($a['inline hide-if-no-js']);
    $e = get_post_meta($post->ID, '_tj_email', true);
    $a = array('view' => '<a href="' . esc_url(get_edit_post_link($post->ID)) . '">Read</a>', 'reply' => '<a href="mailto:' . esc_attr($e) . '?subject=' . rawurlencode('Re: ' . $post->post_title) . '">Reply by email</a>') + $a;
    return $a;
  }
  public static function meta_box($post) {
    remove_meta_box('submitdiv', self::CPT, 'side');
    update_post_meta($post->ID, '_tj_unread', '');
    add_meta_box('tj_contact_msg', 'Message', function ($p) {
      $rows = array('Name' => get_post_meta($p->ID, '_tj_name', true), 'Email' => get_post_meta($p->ID, '_tj_email', true), 'Phone' => get_post_meta($p->ID, '_tj_phone', true),
        'Topic' => get_post_meta($p->ID, '_tj_topic', true), 'Order / ticket number' => get_post_meta($p->ID, '_tj_order', true), 'Received' => get_the_date('l, F j, Y g:i a', $p));
      echo '<table class="form-table" role="presentation">';
      foreach ($rows as $k => $v) if ($v !== '') echo '<tr><th>' . esc_html($k) . '</th><td>' . ($k === 'Email' ? '<a href="mailto:' . esc_attr($v) . '">' . esc_html($v) . '</a>' : esc_html($v)) . '</td></tr>';
      $ex = get_post_meta($p->ID, '_tj_extra', true);
      if (is_array($ex)) foreach ($ex as $x) if (is_array($x) && count($x) === 2) echo '<tr><th>' . esc_html($x[0]) . '</th><td>' . esc_html($x[1]) . '</td></tr>';
      echo '</table><div style="background:#f6f7f7;border:1px solid #dcdcde;border-radius:6px;padding:14px 16px;font-size:14px;line-height:1.6;white-space:pre-wrap">' . esc_html($p->post_content) . '</div>';
      $e = get_post_meta($p->ID, '_tj_email', true);
      echo '<p style="margin-top:14px"><a class="button button-primary" href="mailto:' . esc_attr($e) . '?subject=' . rawurlencode('Re: ' . $p->post_title) . '">Reply by email</a> ';
      echo '<a class="button" href="' . esc_url(admin_url('edit.php?post_type=' . self::CPT)) . '">← All messages</a> ';
      echo '<a class="button" style="color:#b32d2e" href="' . esc_url(get_delete_post_link($p->ID)) . '">Move to bin</a></p>';
    }, self::CPT, 'normal', 'high');
  }
  public static function menu_badge() {
    global $submenu;
    if (empty($submenu['ticketjunkies'])) return;
    $n = count(get_posts(array('post_type' => self::CPT, 'post_status' => 'private', 'posts_per_page' => 99, 'fields' => 'ids', 'meta_key' => '_tj_unread', 'meta_value' => '1')));
    if (!$n) return;
    foreach ($submenu['ticketjunkies'] as $i => $item) {
      if (strpos($item[2], 'post_type=' . self::CPT) !== false) $submenu['ticketjunkies'][$i][0] .= ' <span class="awaiting-mod">' . $n . '</span>';
    }
  }

  // =====================================================================
  // Contact form
  // =====================================================================
  public static function topics() {
    return array('General question', 'Buying tickets', 'My tickets or order', 'Refunds', 'Selling tickets (organizers)', 'Partnerships & sponsorship', 'Media & press', 'Website problem');
  }
  public static function shortcode($atts = array()) {
    $u = wp_get_current_user();
    $name = $u && $u->ID ? trim($u->first_name . ' ' . $u->last_name) : '';
    if ($u && $u->ID && $name === '') $name = $u->display_name;
    $email = $u && $u->ID ? $u->user_email : '';
    $id = 'tjc' . wp_rand(1000, 9999);
    $cfg = TJ_Forms::config('contactUs');
    $trig = array();
    foreach ($cfg['fields'] as $x) if ($x['k'] === 'topic' && empty($x['hidden'])) $trig = array_values(array_intersect(isset($x['options']) ? $x['options'] : array(), array('My tickets or order', 'Refunds')));
    ob_start(); ?>
<form class="tj-contact" id="<?php echo esc_attr($id); ?>" novalidate>
  <?php echo TJ_Forms::contact_fields_html(array('name' => $name, 'email' => $email)); ?>
  <label class="tj-contact-hp" aria-hidden="true">Leave this empty<input type="text" name="website" tabindex="-1" autocomplete="off" /></label>
  <button type="submit" class="tj-info-btn"><?php echo esc_html($cfg['button']); ?></button>
  <p class="tj-contact-note">We usually reply within one business day. By sending this message you agree to our <a href="<?php echo esc_url(self::url('privacy')); ?>">Privacy Policy</a>.</p>
  <div class="tj-contact-msg" role="status" aria-live="polite"></div>
</form>
<script>
(function () {
  var f = document.getElementById(<?php echo wp_json_encode($id); ?>); if (!f) return;
  var t0 = Date.now(), url = <?php echo wp_json_encode(esc_url_raw(rest_url('tj/v1/contact'))); ?>;
  var box = f.querySelector('.tj-contact-msg'), btn = f.querySelector('button[type=submit]'), ord = f.querySelector('.tj-contact-order');
  var trig = <?php echo wp_json_encode($trig); ?>;
  var sync = function () { if (!ord) return; ord.hidden = trig.length ? !(f.topic && trig.indexOf(f.topic.value) >= 0) : false; };
  if (f.topic) f.topic.addEventListener('change', sync); sync();
  var say = function (m, ok) { box.textContent = m; box.className = 'tj-contact-msg ' + (ok ? 'ok' : 'err'); };
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var req = f.querySelectorAll('[data-req]');
    for (var i = 0; i < req.length; i++) { var el = req[i]; if (el.closest('[hidden]')) continue; if (el.type === 'checkbox' ? !el.checked : !el.value.trim()) { say((el.type === 'checkbox' ? 'Please tick: ' : 'Please fill in: ') + el.getAttribute('data-req')); el.focus(); return; } }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.value.trim())) { say('Please enter a valid email address so we can reply.'); f.email.focus(); return; }
    if (f.message.value.trim().length < 10) { say('Please write a little more in your message.'); f.message.focus(); return; }
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Sending…'; say('', true);
    var v = function (n) { return f.elements[n] ? f.elements[n].value : ''; };
    var extra = {}; Array.prototype.forEach.call(f.querySelectorAll('[data-x]'), function (el) { extra[el.getAttribute('data-x')] = el.type === 'checkbox' ? el.checked : el.value; });
    var body = { name: v('name'), email: v('email'), phone: v('phone'), topic: v('topic'), order: !ord || ord.hidden ? '' : v('order'), message: v('message'), extra: extra, website: f.website.value, elapsed: Date.now() - t0, page: location.href };
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error((r.j && r.j.error) || 'Something went wrong. Please try again.');
        f.reset(); sync();
        f.innerHTML = '<div class="tj-contact-done"><div class="tj-contact-done-ico">✅</div><h3>Thanks, your message is on its way!</h3><p>We\u2019ve received it and will reply to <strong></strong> as soon as we can, usually within one business day.</p></div>';
        f.querySelector('strong').textContent = body.email;
      })
      .catch(function (err) { say(err.message || 'Something went wrong. Please try again.'); btn.disabled = false; btn.textContent = label; });
  });
})();
</script>
<?php
    return ob_get_clean();
  }

  private static function fail($code, $msg) { return new WP_REST_Response(array('error' => $msg), $code); }
  public static function r_contact($req) {
    $b = $req->get_json_params(); if (!is_array($b)) $b = array();
    $g = function ($k, $max) use ($b) { $v = isset($b[$k]) && is_scalar($b[$k]) ? trim(wp_strip_all_tags((string) $b[$k])) : ''; return function_exists('mb_substr') ? mb_substr($v, 0, $max) : substr($v, 0, $max); };
    // bots: filled the hidden field, or sent the form faster than a person can type → pretend it worked, keep nothing
    if ($g('website', 200) !== '' || (isset($b['elapsed']) && (int) $b['elapsed'] < 2500)) return new WP_REST_Response(array('ok' => true), 200);
    try { $F = TJ_Forms::check('contactUs', $b); } catch (TJ_Fail $e) { return self::fail($e->status, $e->getMessage()); }
    $cfg = $F['cfg']; $topics = array();
    foreach ($cfg['fields'] as $x) if ($x['k'] === 'topic') $topics = isset($x['options']) ? $x['options'] : array();
    $name = $F['shown']('name') ? $g('name', 80) : ''; $email = sanitize_email($g('email', 160)); $phone = $F['shown']('phone') ? $g('phone', 30) : ''; $order = $F['shown']('order') ? $g('order', 60) : '';
    $topic = $F['shown']('topic') ? $g('topic', 80) : '';
    if ($topic !== '' && !in_array($topic, $topics, true)) $topic = '';
    if ($topic === '' && $F['need']('topic')) return self::fail(400, 'Please choose: ' . $F['label']('topic'));
    if ($topic === '') $topic = 'General question';
    if ($phone === '' && $F['need']('phone')) return self::fail(400, 'Please fill in: ' . $F['label']('phone'));
    if ($order === '' && $F['need']('order') && in_array($topic, array('My tickets or order', 'Refunds'), true)) return self::fail(400, 'Please fill in: ' . $F['label']('order'));
    $msg = isset($b['message']) && is_string($b['message']) ? trim(sanitize_textarea_field($b['message'])) : '';
    $msg = function_exists('mb_substr') ? mb_substr($msg, 0, 5000) : substr($msg, 0, 5000);
    if ($name === '' && $F['need']('name')) return self::fail(400, 'Please enter your name.');
    $who = $name !== '' ? $name : $email;
    if (!$email || !is_email($email)) return self::fail(400, 'Please enter a valid email address so we can reply.');
    if (strlen($msg) < 10) return self::fail(400, 'Please write a little more in your message.');
    if (preg_match_all('~https?://~i', $msg) > 5) return self::fail(400, 'Please remove some of the links from your message.');
    // at most 5 messages an hour from one visitor
    $ip = isset($_SERVER['HTTP_X_FORWARDED_FOR']) ? trim(explode(',', (string) $_SERVER['HTTP_X_FORWARDED_FOR'])[0]) : (isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '');
    $key = 'tj_rl_contact_' . md5($ip);
    $hits = get_transient($key); $hits = is_array($hits) ? array_values(array_filter($hits, function ($t) { return time() - $t < HOUR_IN_SECONDS; })) : array();
    if (count($hits) >= 5) return self::fail(429, 'You\'ve sent several messages already. Please wait a little while and try again.');
    $hits[] = time(); set_transient($key, $hits, HOUR_IN_SECONDS);

    $title = $topic . ' — ' . $who;
    $id = wp_insert_post(array('post_type' => self::CPT, 'post_status' => 'private', 'post_title' => $title, 'post_content' => $msg), true);
    if (is_wp_error($id) || !$id) return self::fail(500, 'Sorry, your message could not be sent. Please try again in a minute.');
    foreach (array('_tj_name' => $name, '_tj_email' => $email, '_tj_phone' => $phone, '_tj_topic' => $topic, '_tj_order' => $order, '_tj_ip' => $ip, '_tj_unread' => '1',
      '_tj_from_page' => esc_url_raw($g('page', 300)), '_tj_extra' => $F['extras']) as $k => $v) update_post_meta($id, $k, $v);

    // email the team (Reply-To = the sender) and send the sender a copy
    $to = class_exists('TJ_Notify') ? TJ_Notify::admin_recipients() : array();
    if (!$to) $to = array(get_option('admin_email'));
    $n = class_exists('TJ_Notify') ? TJ_Notify::N() : array();
    $site = class_exists('TJ_Notify') ? TJ_Notify::site() : home_url();
    $h = function ($s) { return esc_html($s); };
    $rows = array(array('Name', $h($name)), array('Email', '<a href="mailto:' . esc_attr($email) . '">' . $h($email) . '</a>'));
    if ($phone !== '') $rows[] = array('Phone', $h($phone));
    $rows[] = array('Topic', $h($topic));
    if ($order !== '') $rows[] = array('Order / ticket', $h($order));
    foreach ($F['extras'] as $x) $rows[] = array($h($x[0]), $h($x[1]));
    $table = class_exists('TJ_Notify') ? TJ_Notify::detail_table($rows) : '';
    $quote = '<div style="margin-top:16px;padding:14px 16px;background:#f6f7fb;border-radius:10px;white-space:pre-wrap">' . $h($msg) . '</div>';
    $layout = function ($heading, $body, $cta = null) use ($site) {
      return class_exists('TJ_Notify') ? TJ_Notify::email_layout(array('siteUrl' => $site, 'heading' => $heading, 'bodyHtml' => $body, 'cta' => $cta)) : '<h2>' . esc_html($heading) . '</h2>' . $body;
    };
    $from = !empty($n['emailFrom']) ? array('From: ' . $n['emailFrom']) : array();
    $headers = array_merge(array('Content-Type: text/html; charset=UTF-8', 'Reply-To: ' . ($name !== '' ? str_replace(array("\r", "\n", '<', '>', ','), '', $name) . ' <' . $email . '>' : $email)), $from);
    $sent = wp_mail($to, '[Contact] ' . $topic . ' — ' . $who, $layout('New message from the Contact page', $table . $quote . '<p style="margin-top:14px">Just reply to this email to answer ' . $h($who) . '.</p>',
      array('label' => 'Open in WordPress', 'url' => admin_url('post.php?post=' . $id . '&action=edit'))), $headers);
    update_post_meta($id, '_tj_mail', $sent ? 'sent' : 'failed');
    $copy = array_merge(array('Content-Type: text/html; charset=UTF-8'), $from, !empty($n['replyTo']) ? array('Reply-To: ' . $n['replyTo']) : array());
    wp_mail($email, 'We got your message — TicketJunkies', $layout($name !== '' ? 'Thanks for getting in touch, ' . $h(strtok($name, ' ')) . '!' : 'Thanks for getting in touch!',
      '<p>We\'ve received your message and a member of the TicketJunkies team will get back to you, usually within one business day.</p><p style="color:#6b7280;margin-bottom:4px">Your message (' . $h($topic) . '):</p>' . $quote,
      array('label' => 'Browse events', 'url' => $site)), $copy);
    return new WP_REST_Response(array('ok' => true), 200);
  }

  // =====================================================================
  // Look of the pages (printed only on pages that use it; works with any theme)
  // =====================================================================
  public static function styles() {
    if (!is_singular()) return;
    $p = get_post();
    if (!$p || (strpos($p->post_content, 'tj-info-page') === false && !has_shortcode($p->post_content, 'tj_contact') && !has_shortcode($p->post_content, 'tj_blog') && !is_singular('post') && !get_post_meta($p->ID, '_tj_el_native', true))) return;
    $ban = self::banner_url(self::banner_key());
    if ($ban !== '') echo '<style id="tj-ban">.tj-has-ban{--tj-ban:url("' . esc_url($ban) . '")}</style>' . "\n";
    echo '<style id="tj-info-pages">
.tj-info-page{--ti-ink:var(--tjt-ink,#1b1f2a);--ti-muted:var(--tjt-muted,#5b6475);--ti-card:var(--tjt-card,#fff);--ti-line:var(--tjt-line,#e5e7eb);--ti-orange:var(--tjt-primary,#eb742a);--ti-blue:var(--tjt-secondary,#376eb8);
  max-width:1620px;margin:0 auto;padding:clamp(20px,4vw,40px) 10px 56px;color:var(--ti-ink);font-size:1.04rem;line-height:1.7;box-sizing:border-box}
.tjt-content .tjt-container:has(.tj-info-page)>.tjt-page-title{display:none}
.tjt-content .tjt-container:has(.tj-info-page){max-width:none;padding-left:0;padding-right:0}
.tjt-content .tj-info-page{padding-top:0}
.tj-info-page *{box-sizing:border-box}
.tj-info-page h2{font-size:clamp(1.35rem,2.4vw,1.7rem);line-height:1.25;margin:2.2em 0 .6em;color:var(--ti-ink)}
.tj-info-page h3{font-size:1.12rem;margin:1.6em 0 .4em;color:var(--ti-ink)}
.tj-info-page p,.tj-info-page ul,.tj-info-page ol{margin:0 0 1em}
.tj-info-page ul,.tj-info-page ol{padding-left:1.3em}
.tj-info-page li{margin:.3em 0}
.tj-info-page a:not(.tj-info-btn){color:var(--ti-blue);font-weight:600}
.tj-info-hero{border-radius:22px;padding:clamp(28px,5vw,56px);color:#fff;background:linear-gradient(120deg,#376eb8 0%,#7a6b8f 55%,#eb742a 100%);margin-bottom:28px}
.tj-info-hero h1{font-family:Anton,Impact,"Arial Narrow",sans-serif;font-weight:400;text-transform:uppercase;letter-spacing:.5px;font-size:clamp(2.2rem,6vw,3.6rem);line-height:1.02;margin:.15em 0 .3em;color:#fff}
.tj-info-hero p{font-size:clamp(1rem,1.6vw,1.15rem);max-width:none;margin:0;color:rgba(255,255,255,.95)}
.tj-info-hero.tj-hero-photo,.tj-has-ban .tj-info-hero,.tj-has-ban .tj-el-hero.e-con{background-image:linear-gradient(120deg,rgba(55,110,184,.86) 0%,rgba(96,94,140,.66) 50%,rgba(235,116,42,.84) 100%),var(--tj-ban)!important;background-size:cover!important;background-position:center 40%!important;background-repeat:no-repeat!important}
.tj-hero-photo h1,.tj-hero-photo p,.tj-has-ban .tj-info-hero h1,.tj-has-ban .tj-info-hero p,.tj-has-ban .tj-el-hero .elementor-heading-title,.tj-has-ban .tj-el-hero .elementor-widget-text-editor{text-shadow:0 2px 14px rgba(10,14,25,.35)}
.tj-faq-list{display:grid;gap:12px;margin:0 0 8px}
.tj-faq{--fc:#376eb8;background:var(--ti-card);border:1px solid var(--ti-line);border-left:6px solid var(--fc);border-radius:14px;overflow:hidden;transition:box-shadow .2s}
.tj-faq:nth-child(3n+1){--fc:#84d65f}.tj-faq:nth-child(3n+2){--fc:#376eb8}.tj-faq:nth-child(3n){--fc:#eb742a}
.tj-faq[open]{box-shadow:0 10px 26px rgba(10,14,25,.1)}
.tj-faq summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:12px;padding:16px 18px;font-weight:700;font-size:1.05rem;color:var(--ti-ink)}
.tj-faq summary::-webkit-details-marker{display:none}
.tj-faq summary::before{content:"?";flex:0 0 30px;height:30px;border-radius:50%;display:grid;place-items:center;background:var(--fc);color:#fff;font-weight:900;font-size:.95rem}
.tj-faq summary::after{content:"+";margin-left:auto;font-size:1.4rem;font-weight:400;line-height:1;color:var(--fc);transition:transform .2s}
.tj-faq[open] summary::after{transform:rotate(45deg)}
.tj-faq[open] summary{background:color-mix(in srgb,var(--fc) 12%,transparent)}
.tj-faq-a{padding:4px 20px 16px 60px;color:var(--ti-ink)}
.tj-faq-a p{margin:0}
.tj-faq-a a{color:var(--ti-blue);font-weight:600}
.tj-el-faq .elementor-toggle{display:grid;gap:12px}
.tj-el-faq .elementor-toggle-item{--fc:#376eb8;background:var(--ti-card,#fff);border:1px solid var(--ti-line,#e5e7eb);border-left:6px solid var(--fc);border-radius:14px;overflow:hidden;margin:0!important}
.tj-el-faq .elementor-toggle-item:nth-child(3n+1){--fc:#84d65f}.tj-el-faq .elementor-toggle-item:nth-child(3n+2){--fc:#376eb8}.tj-el-faq .elementor-toggle-item:nth-child(3n){--fc:#eb742a}
.tj-el-faq .elementor-tab-title{display:flex;align-items:center;gap:12px;padding:16px 18px!important;border:0!important;font-weight:700;font-size:1.05rem}
.tj-el-faq .elementor-tab-title::before{content:"?";flex:0 0 30px;height:30px;border-radius:50%;display:grid;place-items:center;background:var(--fc);color:#fff;font-weight:900;font-size:.95rem;order:-1}
.tj-el-faq .elementor-tab-title .elementor-toggle-title,.tj-el-faq .elementor-tab-title a{color:var(--ti-ink,#1b1f2a)!important}
.tj-el-faq .elementor-toggle-icon{order:2;margin-left:auto;color:var(--fc)!important;float:none!important}
.tj-el-faq .elementor-toggle-icon svg{fill:var(--fc)!important}
.tj-el-faq .elementor-tab-title.elementor-active{background:color-mix(in srgb,var(--fc) 12%,transparent)}
.tj-el-faq .elementor-tab-content{border:0!important;padding:4px 20px 16px 60px!important;color:var(--ti-ink,#1b1f2a)}
.tj-el-faq .elementor-tab-content p{margin:0}
.tj-el-faq .elementor-tab-content a{color:var(--ti-blue,#376eb8);font-weight:600}
@media (max-width:640px){.tj-faq-a,.tj-el-faq .elementor-tab-content{padding-left:20px!important}}
.tj-info-kicker{display:inline-block;font-size:.78rem;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;background:rgba(255,255,255,.18);padding:5px 12px;border-radius:999px}
.tj-info-updated{margin-top:14px!important;font-size:.9rem!important;opacity:.85}
.tj-info-cta{display:flex;flex-wrap:wrap;gap:12px;margin-top:22px}
.tj-info-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;background:var(--ti-orange,#eb742a);color:#fff!important;font-weight:700;text-decoration:none!important;border:0;border-radius:12px;padding:12px 22px;font-size:1rem;cursor:pointer;font-family:inherit;line-height:1.2}
.tj-info-btn:hover{filter:brightness(1.06)}
.tj-info-btn.ghost{background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.55)}
.tj-info-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin:18px 0 8px}
.tj-info-grid.c4{grid-template-columns:repeat(4,minmax(0,1fr))}
@media (max-width:900px){.tj-info-grid,.tj-info-grid.c4{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:560px){.tj-info-grid,.tj-info-grid.c4{grid-template-columns:1fr}}
.tj-info-card{background:var(--ti-card);border:1px solid var(--ti-line);border-radius:16px;padding:20px;box-shadow:0 6px 20px rgba(20,30,60,.06)}
.tj-info-card b{display:block;font-size:1.05rem;margin-bottom:4px}
.tj-info-card span{display:block;color:var(--ti-muted);font-size:.95rem;line-height:1.55}
.tj-info-card i{font-style:normal;font-size:1.6rem;display:block;margin-bottom:8px}
.tj-info-card a{display:inline-block;margin-top:8px}
.tj-info-toc{background:var(--ti-card);border:1px solid var(--ti-line);border-radius:16px;padding:18px 22px;margin:0 0 10px}
.tj-info-toc strong{display:block;margin-bottom:6px}
.tj-info-toc ol{columns:2;column-gap:28px;margin:0;font-size:.95rem}
.tj-info-toc a{font-weight:600}
.tj-info-page .tj-info-toc li{margin:0 0 .4em;break-inside:avoid}
.tj-info-band{background:var(--ti-card);border:1px solid var(--ti-line);border-left:5px solid #84d65f;border-radius:14px;padding:18px 22px;margin:24px 0}
.tj-info-band p:last-child{margin-bottom:0}
.tj-contact{background:var(--ti-card);border:1px solid var(--ti-line);border-radius:18px;padding:clamp(18px,3vw,30px);box-shadow:0 6px 24px rgba(20,30,60,.08);margin-top:10px;display:grid;gap:14px}
.tj-contact label{display:block;font-weight:700;font-size:.95rem;color:var(--ti-ink);margin:0}
.tj-contact label span{font-weight:500;color:var(--ti-muted)}
.tj-contact [hidden]{display:none!important}
.tj-contact input,.tj-contact select,.tj-contact textarea{width:100%;font:inherit;font-weight:400;font-size:1rem;color:var(--ti-ink);background:var(--tjt-bg,#fff);border:1px solid var(--ti-line);border-radius:10px;padding:11px 13px;margin:6px 0 0;box-shadow:none;min-height:46px;display:block;line-height:1.4}
.tj-contact input:focus,.tj-contact select:focus,.tj-contact textarea:focus{outline:2px solid var(--ti-blue);outline-offset:1px}
.tj-contact textarea{resize:vertical;min-height:140px}
.tj-contact-row{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.tj-contact-hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}
.tj-contact-sec{border-top:1px solid var(--ti-line);padding-top:12px}
.tj-contact-sec h3{margin:0}
.tj-contact-sec p{margin:2px 0 0;color:var(--ti-muted)}
.tj-contact-help{display:block;font-weight:500;font-size:.85rem;color:var(--ti-muted);margin-top:4px}
.tj-contact .tj-contact-check{display:flex;align-items:center;gap:8px;font-weight:600}
.tj-contact .tj-contact-check input{width:18px;height:18px;margin:0}
.tj-contact .tj-info-btn{justify-self:start;padding:13px 28px}
.tj-contact .tj-info-btn:disabled{opacity:.7;cursor:wait}
.tj-contact-note{font-size:.88rem;color:var(--ti-muted);margin:0}
.tj-contact-msg:empty{display:none}
.tj-contact-msg{padding:10px 14px;border-radius:10px;font-weight:600}
.tj-contact-msg.err{background:#fde8e8;color:#b42318}
.tj-contact-done{text-align:center;padding:26px 10px}
.tj-contact-done-ico{font-size:2.4rem}
.tj-contact-done h3{margin:.3em 0}
.tj-contact-done p{color:var(--ti-muted);margin:0}
:root[data-theme="dark"] .tj-info-page{--ti-ink:#e9ecf3;--ti-muted:#a3adbf;--ti-card:#161b26;--ti-line:#283042;--ti-blue:#7fb0f0}
:root[data-theme="dark"] .tj-contact input,:root[data-theme="dark"] .tj-contact select,:root[data-theme="dark"] .tj-contact textarea{background:#0d1017}
:root[data-theme="dark"] .tj-contact-msg.err{background:#3a1517;color:#ffb3b0}
.tj-blog-topics{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 22px}
.tj-blog-topics a{padding:8px 16px;border-radius:999px;border:1px solid var(--ti-line);background:var(--ti-card);color:var(--ti-ink)!important;font-weight:600;font-size:.92rem;text-decoration:none}
.tj-blog-topics a:hover{border-color:var(--ti-orange)}
.tj-blog-topics a.on{background:var(--ti-ink);border-color:var(--ti-ink);color:var(--ti-card)!important}
.tj-blog-card{position:relative;display:flex;flex-direction:column;background:var(--ti-card);border:1px solid var(--ti-line);border-radius:18px;overflow:hidden;box-shadow:0 6px 20px rgba(20,30,60,.06);transition:transform .15s,box-shadow .15s}
.tj-blog-card:hover{transform:translateY(-3px);box-shadow:0 14px 30px rgba(20,30,60,.12)}
.tj-blog-card p:empty,.tj-blog-card br{display:none}
.tj-blog-card p{margin:0}
.tj-blog-img{display:block;aspect-ratio:16/9;overflow:hidden;background:#eef1f6;flex:0 0 auto}
.tj-blog-img p{height:100%}
.tj-blog-img img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .4s}
.tj-blog-card:hover .tj-blog-img img{transform:scale(1.03)}
.tj-blog-art{display:flex!important;align-items:center;justify-content:center}
.tj-blog-emoji{font-size:clamp(3rem,7vw,4.6rem);filter:drop-shadow(0 6px 14px rgba(0,0,0,.25))}
.tj-blog-art.g0{background:linear-gradient(135deg,#376eb8,#7a6b8f 60%,#eb742a)}
.tj-blog-art.g1{background:linear-gradient(135deg,#eb742a,#f2a65a 55%,#84d65f)}
.tj-blog-art.g2{background:linear-gradient(135deg,#12161f,#376eb8 70%,#5aa0e0)}
.tj-blog-art.g3{background:linear-gradient(135deg,#84d65f,#3aa67a 55%,#376eb8)}
.tj-blog-body{display:flex;flex-direction:column;gap:10px;padding:20px 22px 22px;flex:1 1 auto;min-width:0;text-align:left}
.tj-blog-cat{font-size:.75rem;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:var(--ti-orange);min-height:1.1em;line-height:1.1}
.tj-info-page .tj-blog-card h3.tj-blog-title,.tj-blog-card h3.tj-blog-title{margin:0;font-size:1.18rem;line-height:1.3;color:var(--ti-ink);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;min-height:2.6em}
.tj-blog-title a{color:inherit!important;text-decoration:none!important;font-weight:700!important}
.tj-blog-title a::after{content:"";position:absolute;inset:0;z-index:1}
.tj-blog-card:hover .tj-blog-title a{color:var(--ti-blue)!important}
.tj-blog-ex{color:var(--ti-muted);font-size:.95rem;line-height:1.6;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden;min-height:6.4em}
.tj-blog-toc{border-top:1px dashed var(--ti-line);padding-top:10px}
.tj-blog-toc-h{font-size:.72rem;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:var(--ti-blue);margin-bottom:6px}
.tj-info-page .tj-blog-toc ul,.tj-blog-toc ul{list-style:none;margin:0;padding:0;display:grid;gap:4px}
.tj-info-page .tj-blog-toc li,.tj-blog-toc li{margin:0;padding-left:18px;position:relative;font-size:.9rem;line-height:1.4;color:var(--ti-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tj-blog-toc li::before{content:"✓";position:absolute;left:0;color:#84d65f;font-weight:800}
.tj-blog-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:auto;padding-top:12px;border-top:1px solid var(--ti-line)}
.tj-blog-meta{color:var(--ti-muted);font-size:.85rem}
.tj-blog-more{font-weight:700;color:var(--ti-blue);font-size:.92rem;white-space:nowrap}
.tj-blog-card.big{display:grid;grid-template-columns:minmax(0,52%) minmax(0,1fr);margin-bottom:22px}
.tj-blog-card.big .tj-blog-img{aspect-ratio:auto;height:100%;min-height:360px}
.tj-blog-card.big .tj-blog-body{padding:clamp(22px,3vw,40px);justify-content:center;gap:14px}
.tj-info-page .tj-blog-card.big h3.tj-blog-title,.tj-blog-card.big h3.tj-blog-title{font-size:clamp(1.45rem,2.6vw,2rem);min-height:0;-webkit-line-clamp:3}
.tj-blog-card.big .tj-blog-ex{min-height:0;-webkit-line-clamp:5;font-size:1rem}
.tj-blog-card.big .tj-blog-toc ul{grid-template-columns:1fr 1fr;column-gap:18px}
.tj-blog-card.big .tj-blog-foot{margin-top:4px}
.tj-blog-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:20px}
.tj-blog-grid>.tj-blog-card{grid-column:span 2}
.tj-blog-grid>.tj-blog-card:last-child:nth-child(3n+1){grid-column:3/5}
.tj-blog-grid>.tj-blog-card:nth-last-child(2):nth-child(3n+1){grid-column:2/4}
.tj-blog-grid>.tj-blog-card:last-child:nth-child(3n+2){grid-column:4/6}
.tj-blog-pages{display:flex;justify-content:center;align-items:center;gap:18px;margin-top:28px;font-weight:600}
.tj-blog-pages span{color:var(--ti-muted)}
.tj-post-cta{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;margin:36px 0 10px;padding:22px 24px;border-radius:18px;color:#fff;background:linear-gradient(120deg,#376eb8 0%,#7a6b8f 55%,#eb742a 100%)}
.tj-post-cta strong{display:block;font-size:1.2rem;color:#fff}
.tj-post-cta span{color:rgba(255,255,255,.92)}
.tj-post-cta-btns{display:flex;flex-wrap:wrap;gap:10px}
.tj-post-cta .tj-info-btn{background:#fff;color:#12161f!important}
.tj-post-cta .tj-info-btn.alt{background:rgba(255,255,255,.14);color:#fff!important;border:1px solid rgba(255,255,255,.6)}
.tj-post-back{margin:14px 0 0}
.tj-post-page .tj-info-hero{min-height:clamp(240px,30vw,380px);display:flex;flex-direction:column;justify-content:flex-end}
.tj-post-kickers{display:flex;flex-wrap:wrap;gap:8px}
.tj-post-kickers a.tj-info-kicker{color:#fff!important;text-decoration:none!important;font-weight:800}
.tj-post-kickers a.tj-info-kicker:hover{background:rgba(255,255,255,.3)}
.tj-post-hero h1{max-width:1100px}
.tj-post-hero p{max-width:900px!important}
.tj-post-facts{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.tj-post-facts span{background:rgba(10,14,25,.28);border:1px solid rgba(255,255,255,.28);color:#fff;border-radius:999px;padding:6px 14px;font-size:.9rem;font-weight:600}
.tj-post-layout{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:28px;align-items:start}
.tj-post-main{background:var(--ti-card);border:1px solid var(--ti-line);border-radius:18px;padding:clamp(22px,3.4vw,48px);box-shadow:0 6px 20px rgba(20,30,60,.06);font-size:1.08rem;min-width:0}
.tj-post-main>:first-child{margin-top:0}
.tj-post-main h2{scroll-margin-top:100px;padding-top:.2em}
.tj-post-main h2::before{content:"";display:block;width:44px;height:4px;border-radius:4px;background:linear-gradient(90deg,#84d65f,#376eb8,#eb742a);margin-bottom:12px}
.tj-post-main img{max-width:100%;height:auto;border-radius:12px}
.tj-post-tags{color:var(--ti-muted);font-size:.95rem;margin-top:24px}
.tj-post-side{display:grid;gap:18px;position:sticky;top:96px}
.tj-post-box{background:var(--ti-card);border:1px solid var(--ti-line);border-radius:16px;padding:18px 20px;box-shadow:0 6px 20px rgba(20,30,60,.05)}
.tj-info-page .tj-post-box h3{margin:0 0 12px;font-size:1rem;text-transform:uppercase;letter-spacing:.8px;color:var(--ti-orange)}
.tj-info-page .tj-post-toc{margin:0;padding:0;list-style:none;line-height:1.45}
.tj-info-page .tj-post-toc li{margin:0 0 .55em;padding-left:20px;position:relative}
.tj-info-page .tj-post-toc li::before{content:"→";position:absolute;left:0;color:var(--ti-blue);font-weight:800}
.tj-info-page .tj-post-toc a{color:var(--ti-ink)!important;font-weight:600;text-decoration:none}
.tj-info-page .tj-post-toc a:hover{color:var(--ti-blue)!important}
.tj-info-page a.tj-post-mini{display:grid;grid-template-columns:88px minmax(0,1fr);gap:12px;align-items:center;text-decoration:none!important;color:var(--ti-ink)!important;font-weight:600;line-height:1.3}
.tj-post-mini+.tj-post-mini{margin-top:14px}
.tj-post-mini img,.tj-post-mini-ph{width:88px;height:58px;object-fit:cover;border-radius:10px;display:block;background:linear-gradient(135deg,#376eb8,#eb742a)}
.tj-post-mini strong{display:block;font-size:.95rem}
.tj-post-mini small{display:block;color:var(--ti-muted);font-weight:400;margin-top:3px;font-size:.8rem}
.tj-post-mini:hover strong{color:var(--ti-blue)}
.tj-post-topics{display:flex;flex-wrap:wrap;gap:8px}
.tj-info-page .tj-post-topics a{padding:7px 14px;border-radius:999px;border:1px solid var(--ti-line);color:var(--ti-ink)!important;font-weight:600;font-size:.9rem;text-decoration:none}
.tj-info-page .tj-post-topics a:hover{border-color:var(--ti-orange)}
.tj-post-nav{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:28px}
.tj-info-page .tj-post-nav a{display:block;background:var(--ti-card);border:1px solid var(--ti-line);border-radius:16px;padding:18px 22px;text-decoration:none!important;color:var(--ti-ink)!important}
.tj-post-nav a:hover{border-color:var(--ti-orange)}
.tj-post-nav small{display:block;color:var(--ti-muted);font-weight:600;margin-bottom:4px}
.tj-post-nav .next{text-align:right}
@media (max-width:1000px){.tj-post-layout{grid-template-columns:1fr}.tj-post-side{position:static;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}}
@media (max-width:560px){.tj-post-nav{grid-template-columns:1fr}.tj-post-nav .next{text-align:left}}
.tj-post-back a{font-weight:700}
:root[data-theme="dark"] .tj-blog,:root[data-theme="dark"] .single-post{--ti-ink:#e9ecf3;--ti-muted:#a3adbf;--ti-card:#161b26;--ti-line:#283042;--ti-blue:#7fb0f0}
:root[data-theme="dark"] .tj-blog-img{background:#1d2330}
@media (max-width:900px){.tj-blog-card.big{grid-template-columns:1fr}.tj-blog-card.big .tj-blog-img{aspect-ratio:16/9;min-height:0}.tj-blog-card.big .tj-blog-toc ul{grid-template-columns:1fr}.tj-blog-grid{grid-template-columns:repeat(4,minmax(0,1fr))}.tj-blog-grid>.tj-blog-card,.tj-blog-grid>.tj-blog-card:nth-last-child(2):nth-child(3n+1),.tj-blog-grid>.tj-blog-card:last-child:nth-child(3n+2){grid-column:span 2}.tj-blog-grid>.tj-blog-card:last-child:nth-child(3n+1){grid-column:span 2}.tj-blog-grid>.tj-blog-card:last-child:nth-child(odd){grid-column:2/4}.tj-blog-card.big .tj-blog-link{flex-direction:column}.tj-blog-card.big .tj-blog-img{aspect-ratio:16/9;min-height:0}}
@media (max-width:560px){.tj-blog-grid{grid-template-columns:1fr}.tj-blog-grid>.tj-blog-card{grid-column:1/-1!important}.tj-blog-cat:empty{display:none}.tj-info-page .tj-blog-card h3.tj-blog-title,.tj-blog-card h3.tj-blog-title,.tj-blog-ex{min-height:0}}
.tj-blog-card.big .tj-blog-cat:empty{display:none}
@media (max-width:640px){.tj-contact-row{grid-template-columns:1fr}.tj-info-toc ol{columns:1}.tj-contact .tj-info-btn{justify-self:stretch}}
</style>' . "\n";
  }

  // =====================================================================
  // Page text
  // =====================================================================
  public static function url($what) {
    if ($what === 'home') return home_url('/');
    if (function_exists('tj_route_url')) {
      if ($what === 'sell') return tj_route_url('#/register?role=organizer');
      if ($what === 'signup') return tj_route_url('#/register');
      if ($what === 'tickets') return tj_route_url('#/tickets');
    }
    $p = self::find_page($what);
    return $p ? get_permalink($p) : home_url('/' . (array('about' => 'about', 'contact' => 'contact-us', 'terms' => 'terms-conditions', 'privacy' => 'privacy-policy', 'refund' => 'refund-policy', 'faq' => 'faq')[$what] ?? '') . '/');
  }
  private static function slugs() {
    return array(
      'about' => array('title' => 'About Us', 'slugs' => array('about', 'about-us', 'aboutus')),
      'contact' => array('title' => 'Contact Us', 'slugs' => array('contact-us', 'contact', 'contactus')),
      'terms' => array('title' => 'Terms & Conditions', 'slugs' => array('terms-conditions', 'terms-and-conditions', 'terms-of-service', 'terms-of-use', 'terms')),
      'privacy' => array('title' => 'Privacy Policy', 'slugs' => array('privacy-policy', 'privacy')),
      'refund' => array('title' => 'Refund Policy', 'slugs' => array('refund-policy', 'refunds-policy', 'refund', 'refunds', 'refund-and-returns-policy', 'refund-returns', 'refund_returns', 'return-policy', 'returns-policy')),
      'blog' => array('title' => 'Blogs', 'slugs' => array('blogs', 'blog')),
      'faq' => array('title' => 'FAQ', 'slugs' => array('faq', 'faqs', 'frequently-asked-questions', 'faq-page')),
    );
  }
  public static function find_page($what) {
    $s = self::slugs();
    if (!isset($s[$what])) return null;
    if ($what === 'privacy') { $id = (int) get_option('wp_page_for_privacy_policy'); $p = $id ? get_post($id) : null; if ($p && $p->post_type === 'page' && $p->post_status !== 'trash') return $p; }
    foreach ($s[$what]['slugs'] as $slug) { $p = get_page_by_path($slug, OBJECT, 'page'); if ($p && $p->post_status !== 'trash') return $p; }
    if ($what === 'refund') { $id = (int) get_option('woocommerce_refund_returns_page_id'); $p = $id ? get_post($id) : null; if ($p && $p->post_type === 'page' && $p->post_status !== 'trash') return $p; }
    return null;
  }
  /** Empty (or WordPress's sample privacy text) = safe to fill. Pages designed in Elementor are left alone. */
  public static function is_blank($p) {
    if (get_post_meta($p->ID, '_elementor_edit_mode', true) === 'builder') {
      $d = get_post_meta($p->ID, '_elementor_data', true);
      if (is_string($d) && strlen($d) > 10) return false;
    }
    $c = trim(wp_strip_all_tags(strip_shortcodes(preg_replace('/<!--.*?-->/s', '', $p->post_content))));
    if ($c === '') return true;
    return strpos($p->post_content, 'Suggested text:') !== false || strpos($p->post_content, 'wp-block-heading">Who we are') !== false || strpos($p->post_content, self::WC_REFUND_SAMPLE) !== false;
  }
  /** Fill the four pages. $force = also replace text that is already there. Returns what was done per page. */
  public static function fill($force = false, $only = null) {
    $out = array();
    foreach (self::slugs() as $what => $info) {
      if ($only !== null && !in_array($what, $only, true)) continue;
      $p = self::find_page($what);
      $html = self::content($what);
      if (!$p) {
        $id = wp_insert_post(array('post_type' => 'page', 'post_status' => 'publish', 'post_title' => $info['title'], 'post_name' => $info['slugs'][0], 'post_content' => $html));
        $out[$what] = $id && !is_wp_error($id) ? 'created' : 'failed';
        if ($what === 'privacy' && $id && !is_wp_error($id) && !get_option('wp_page_for_privacy_policy')) update_option('wp_page_for_privacy_policy', $id);
        continue;
      }
      if (!$force && !self::is_blank($p)) { $out[$what] = 'kept'; continue; }
      if ($force && get_post_meta($p->ID, '_elementor_edit_mode', true) === 'builder') delete_post_meta($p->ID, '_elementor_edit_mode');
      $upd = array('ID' => $p->ID, 'post_content' => $html, 'post_status' => $p->post_status === 'draft' ? 'publish' : $p->post_status);
      if ($what === 'refund' && strpos($p->post_content, self::WC_REFUND_SAMPLE) !== false) { $upd['post_title'] = $info['title']; if ($p->post_status === 'draft' && !get_page_by_path('refund-policy', OBJECT, 'page')) $upd['post_name'] = 'refund-policy'; }
      wp_update_post($upd);
      $out[$what] = 'filled';
    }
    if (class_exists('TJ_Frontend') && method_exists('TJ_Frontend', 'purge_cache')) TJ_Frontend::purge_cache();
    do_action('litespeed_purge_all');
    return $out;
  }
  /** Banner photo per page: body class tj-pg-<page> + tj-has-ban, and --tj-ban set to the page's photo. */
  public static function banner_key() {
    if (!is_page()) return '';
    $id = get_queried_object_id();
    foreach (array_keys(self::slugs()) as $w) { $p = self::find_page($w); if ($p && (int) $p->ID === (int) $id) return $w; }
    return '';
  }
  public static function body_class($c) {
    $k = self::banner_key();
    if ($k === '') return $c;
    $c[] = 'tj-pg-' . $k;
    if (self::banner_url($k) !== '') $c[] = 'tj-has-ban';
    return $c;
  }
  public static function banner_url($k) {
    if ($k === '' || !apply_filters('tj_banner_photo', true, $k) || !file_exists(TJ_DIR . 'assets/img/banners/' . $k . '.jpg')) return '';
    return TJ_URL . 'assets/img/banners/' . $k . '.jpg?v=' . TJ_VERSION;
  }
  /** FAQ page: questions grouped by the part of the site they are about (text in includes/faq.json). */
  private static function faq_content($u) {
    $groups = json_decode((string) file_get_contents(TJ_DIR . 'includes/faq.json'), true);
    if (!is_array($groups)) $groups = array();
    $links = array('{home}' => '<a href="' . $u['home'] . '">home page</a>', '{signup}' => '<a href="' . $u['signup'] . '">create one</a>', '{tickets}' => '<a href="' . $u['tickets'] . '">My Tickets</a>',
      '{refund}' => '<a href="' . $u['refund'] . '">Refund Policy</a>', '{contact}' => '<a href="' . $u['contact'] . '">Contact Us page</a>', '{sell}' => '<a href="' . $u['sell'] . '">Create a free organizer account</a>');
    $toc = array();
    foreach ($groups as $g) $toc[$g['id']] = esc_html($g['title']);
    $o = self::hero('Help', 'Frequently asked questions', 'Everything about buying, selling, printing and scanning tickets, RSVPs and pay-per-view on TicketJunkies, in one place. Tap a question to see the answer.')
      . self::toc($toc);
    foreach ($groups as $g) {
      $o .= self::h2(esc_html($g['title']), $g['id']);
      $list = '<div class="tj-faq-list">';
      foreach ($g['items'] as $it) $list .= '<details class="tj-faq"><summary>' . esc_html($it[0]) . '</summary><div class="tj-faq-a"><p>' . strtr($it[1], $links) . '</p></div></details>';
      $o .= self::html($list . '</div>');
    }
    $o .= self::html('<div class="tj-info-band"><p><strong>Still have a question?</strong> We\'re happy to help.</p><div class="tj-info-cta"><a class="tj-info-btn" href="' . $u['contact'] . '">Contact us</a></div></div>');
    return self::wrap($o);
  }
  /** Once: builds the FAQ page (an existing FAQ page is backed up first, in post meta _tj_faq_backup) and, on sites using the Elementor pages, rebuilds it in Elementor. */
  public static function faq_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_page_v1')) return;
    $p = self::find_page('faq');
    if (!$p) { $byt = get_posts(array('post_type' => 'page', 'post_status' => array('publish', 'draft', 'private'), 'title' => 'FAQ', 'numberposts' => 1)); $p = $byt ? $byt[0] : null; }
    $html = self::content('faq');
    if ($p) {
      if (!get_post_meta($p->ID, '_tj_faq_backup', true)) update_post_meta($p->ID, '_tj_faq_backup', wp_slash(wp_json_encode(array('content' => $p->post_content, 'title' => $p->post_title, 'mode' => get_post_meta($p->ID, '_elementor_edit_mode', true), 'data' => get_post_meta($p->ID, '_elementor_data', true), 'tpl' => get_post_meta($p->ID, '_wp_page_template', true)))));
      delete_post_meta($p->ID, '_elementor_edit_mode');
      delete_post_meta($p->ID, '_elementor_data');
      wp_update_post(array('ID' => $p->ID, 'post_content' => $html, 'post_status' => 'publish'));
      $id = $p->ID; $r = 'rebuilt';
    } else {
      $id = wp_insert_post(array('post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'FAQ', 'post_name' => 'faq', 'post_content' => $html));
      $r = $id && !is_wp_error($id) ? 'created' : 'failed';
    }
    if ($id && !is_wp_error($id) && get_option('tj_el_native_v1') && class_exists('TJ_ElNative') && method_exists('TJ_ElNative', 'convert_one')) { TJ_ElNative::convert_one(get_post($id)); $r .= ' (Elementor)'; }
    update_option('tj_faq_page_v1', $r, false);
    do_action('litespeed_purge_all');
  }
  /** Once (v2.0.101): adds the "Assigned seating & seat maps" questions to an FAQ page built by an earlier version, after "Creating an event"
   *  (Elementor or block page; nothing else on the page changes). The page before is kept in post meta _tj_faq_before_seating. */
  public static function faq_seating_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_seating_v1') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_seating_v1', self::faq_add_seating(), false);
  }
  /** Once (v3.0.3): adds the "Pay-per-view (watch online)" questions after the seating questions (before "Printed tickets").
   *  The page before is kept in post meta _tj_faq_before_ppv. */
  public static function faq_ppv_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_ppv_v1') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_ppv_v1', self::faq_add_section('faq-ppv', 'Pay-per-view (watch online)', array('faq-seating', 'faq-create'), 'faq-printed', '_tj_faq_before_ppv'), false);
  }
  /** Once (v3.0.4): adds the "RSVP" questions after "Creating an event". The page before is kept in post meta _tj_faq_before_rsvp. */
  public static function faq_rsvp_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_rsvp_v1') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_rsvp_v1', self::faq_add_section('faq-rsvp', 'RSVP (Yes / Maybe / No replies)', array('faq-create'), 'faq-seating', '_tj_faq_before_rsvp'), false);
  }
  /** Once (v3.0.6): brings answers up to date (Organizer Dashboard, Get PPV, Watch now, the stream starts by itself)
   *  and adds the new organizer questions. The page before is kept in post meta _tj_faq_before_306. */
  public static function faq_v306_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v306') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_v306', self::faq_sync_items(
      array("Can I change my event after it's published?", 'How do I share my RSVP link?', 'Where do I manage the seat maps for all events?', 'How do I watch?', 'How do I sell a pay-per-view as an organizer?'),
      array(array('How do I start selling tickets?', 'Where is my Organizer Dashboard?'), array('Where is my Organizer Dashboard?', 'How do I change my organizer name or logo?'), array('How do I get paid?', 'Where are my sales reports?')),
      '_tj_faq_before_306'), false);
  }
  /** Once (v3.0.8): organizer info answer mentions social media; new question about postponing, cancelling and deleting events.
   *  The page before is kept in post meta _tj_faq_before_308. */
  public static function faq_v308_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v308') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_v308', self::faq_sync_items(
      array('How do I change my organizer name or logo?'),
      array(array("Can I change my event after it's published?", 'Can I postpone, cancel or delete my event?'), array('How do I change my organizer name or logo?', 'How do I get into the Organizers carousel on the home page?')),
      '_tj_faq_before_308'), false);
  }
  /** Once (v3.0.10): RSVP answers for the organizer RSVP menu (manage RSVPs, change replies, notify guests, waitlist).
   *  The page before is kept in post meta _tj_faq_before_310. */
  public static function faq_v310_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v310') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_v310', self::faq_sync_items(
      array('Can I change my reply?', 'Why does it say RSVPs are closed?', 'How do I create an RSVP as a host?', 'How do I share my RSVP link?', 'Where do I see who replied?', 'How many RSVPs can I collect for free?'),
      array(array('Why does it say RSVPs are closed?', 'What is the RSVP waitlist?'), array('Where do I see who replied?', 'How do I manage my RSVPs and change a reply?'), array('How do I manage my RSVPs and change a reply?', 'How do I send an update to my RSVP guests?')),
      '_tj_faq_before_310'), false);
  }
  /** Once (v3.0.27): unpaid printed tickets are never added to a ticket purchase. Runs after v3.0.26. Page before: post meta _tj_faq_before_327. */
  /** Once (v3.0.36): staying logged in while active; the no-activity timer. Runs after v3.0.35. Page before: post meta _tj_faq_before_336. */
  /** Once (v3.0.49): the Attendees answer mentions Download, Print, Share and Edit. Runs after v3.0.48. Page before: post meta _tj_faq_before_349. */
  public static function faq_v349_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v349') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v348')) return;
    update_option('tj_faq_v349', self::faq_sync_items(array('How do I find an attendee and resend their tickets?'), array(), '_tj_faq_before_349'), false);
  }
  /** Once (v3.0.48): new question about Organizer Dashboard → 🎫 Attendees (search, resend tickets). Runs after v3.0.47. Page before: post meta _tj_faq_before_348. */
  public static function faq_v348_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v348') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v347')) return;
    update_option('tj_faq_v348', self::faq_sync_items(array(), array(array('How do I make a guest list for my event?', 'How do I find an attendee and resend their tickets?')), '_tj_faq_before_348'), false);
  }
  /** Once (v3.0.47): event-name links were removed, so the event link answer no longer mentions them. Runs after v3.0.46. Page before: post meta _tj_faq_before_347. */
  public static function faq_v347_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v347') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v346')) return;
    update_option('tj_faq_v347', self::faq_sync_items(array('Where do I find my event link and QR code?'), array(), '_tj_faq_before_347'), false);
  }
  /** Once (v3.0.46): the guest list answer mentions the new 📋 Guest List item in the Organizer Dashboard menu. Runs after v3.0.44 (v3.0.45 had no FAQ change). Page before: post meta _tj_faq_before_346. */
  public static function faq_v346_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v346') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v344')) return;
    update_option('tj_faq_v346', self::faq_sync_items(array('How do I make a guest list for my event?'), array(), '_tj_faq_before_346'), false);
  }
  /** Once (v3.0.44): new question about the organizer Guest List page. Runs after v3.0.43. Page before: post meta _tj_faq_before_344. */
  public static function faq_v344_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v344') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v343')) return;
    update_option('tj_faq_v344', self::faq_sync_items(array(), array(array('Can I check someone in by name?', 'How do I make a guest list for my event?')), '_tj_faq_before_344'), false);
  }
  /** Once (v3.0.43): the "What's Happening in Your Town" section was removed, so its question leaves the FAQ. Runs after v3.0.41. Page before: post meta _tj_faq_before_343. */
  public static function faq_v343_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v343') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v341')) return;
    update_option('tj_faq_v343', self::faq_sync_items(array(), array(), '_tj_faq_before_343', array('How do I find events in my town?')), false);
  }
  /** Once (v3.0.41): new question about the Ticket Scanner's sound, vibration, flashlight and camera buttons. Runs after v3.0.39 (v3.0.40 had no FAQ change). Page before: post meta _tj_faq_before_341. */
  public static function faq_v341_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v341') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v339')) return;
    update_option('tj_faq_v341', self::faq_sync_items(array(), array(array('How do I check guests in?', "Can I change the scanner's sound, vibration, flashlight or camera?")), '_tj_faq_before_341'), false);
  }
  /** Once (v3.0.39): "Your Town" shows flyers with Find out more buttons, no location buttons. Runs after v3.0.38. Page before: post meta _tj_faq_before_339. */
  public static function faq_v339_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v339') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v338')) return;
    update_option('tj_faq_v339', self::faq_sync_items(array('How do I find events in my town?'), array(), '_tj_faq_before_339'), false);
  }
  /** Once (v3.0.38): "Your Town" now shows event flyers. Runs after v3.0.37. Page before: post meta _tj_faq_before_338. */
  public static function faq_v338_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v338') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v337')) return;
    update_option('tj_faq_v338', self::faq_sync_items(array('How do I find events in my town?'), array(), '_tj_faq_before_338'), false);
  }
  /** Once (v3.0.37): new question about the "What's Happening in Your Town" home section. Runs after v3.0.36. Page before: post meta _tj_faq_before_337. */
  public static function faq_v337_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v337') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v336')) return;
    update_option('tj_faq_v337', self::faq_sync_items(array(), array(array('Can I search for events by price?', 'How do I find events in my town?')), '_tj_faq_before_337'), false);
  }
  public static function faq_v336_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v336') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v335')) return;
    update_option('tj_faq_v336', self::faq_sync_items(array('How long do I stay logged in?'), array(), '_tj_faq_before_336'), false);
  }
  /** Once (v3.0.35): event-page sponsors show details and open the sponsor page. Runs after v3.0.34. Page before: post meta _tj_faq_before_335. */
  public static function faq_v335_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v335') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v334')) return;
    update_option('tj_faq_v335', self::faq_sync_items(array('Can I show my sponsors on my event?', 'How do I contact one of the sponsors on the home page?'), array(), '_tj_faq_before_335'), false);
  }
  /** Once (v3.0.34): event sponsors show in the right-hand column under Add to calendar. Runs after v3.0.32. Page before: post meta _tj_faq_before_334. */
  public static function faq_v334_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v334') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v332')) return;
    update_option('tj_faq_v334', self::faq_sync_items(array('Can I show my sponsors on my event?'), array(), '_tj_faq_before_334'), false);
  }
  /** Once (v3.0.32): every organizer is in the carousel; pick saved sponsors; sponsor pages from the home page. Runs after v3.0.31. Page before: post meta _tj_faq_before_332. */
  public static function faq_v332_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v332') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v331')) return;
    update_option('tj_faq_v332', self::faq_sync_items(array('How do I get into the Organizers carousel on the home page?', 'Can I show my sponsors on my event?'), array(array('I have a coupon code. Where do I use it?', 'How do I contact one of the sponsors on the home page?')), '_tj_faq_before_332'), false);
  }
  /** Once (v3.0.31): organizers can add sponsors to an event (shown under the organizer). Runs after v3.0.27. Page before: post meta _tj_faq_before_331. */
  public static function faq_v331_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v331') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v327')) return;
    update_option('tj_faq_v331', self::faq_sync_items(array(), array(array('Can I sell products with tickets?', 'Can I show my sponsors on my event?')), '_tj_faq_before_331'), false);
  }
  public static function faq_v327_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v327') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v326')) return;
    update_option('tj_faq_v327', self::faq_sync_items(array(), array(array('How much do printed tickets cost?', 'I didn\'t finish paying for my printed tickets. Where did they go?')), '_tj_faq_before_327'), false);
  }
  /** Once (v3.0.26): checkout code (email or text, every visit) and the robot check after it. Runs after v3.0.25. Page before: post meta _tj_faq_before_326. */
  public static function faq_v326_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v326') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v325')) return;
    update_option('tj_faq_v326', self::faq_sync_items(array('Why was I sent a verification code at checkout?', 'What is the security check when I sign up or pay?'), array(), '_tj_faq_before_326'), false);
  }
  /** Once (v3.0.25): checkout robot check sits right under Place Order. Runs after v3.0.24. Page before: post meta _tj_faq_before_325. */
  public static function faq_v325_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v325') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v324')) return;
    update_option('tj_faq_v325', self::faq_sync_items(array('What is the security check when I sign up or pay?'), array(), '_tj_faq_before_325'), false);
  }
  /** Once (v3.0.24): ticket texts have one short link (Save QR code / Download ticket). Runs after v3.0.23. Page before: post meta _tj_faq_before_324. */
  public static function faq_v324_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v324') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v323')) return;
    update_option('tj_faq_v324', self::faq_sync_items(array('Where are my tickets?'), array(), '_tj_faq_before_324'), false);
  }
  /** Once (v3.0.23): tickets by text open without login (QR + PDF); send a ticket to someone. Runs after v3.0.20. Page before: post meta _tj_faq_before_323. */
  public static function faq_v323_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v323') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v320')) return;
    update_option('tj_faq_v323', self::faq_sync_items(array('Can I buy tickets for my friends?', 'Where are my tickets?'), array(array('Where are my tickets?', 'How do I send a ticket to someone after I buy?')), '_tj_faq_before_323'), false);
  }
  /** Once (v3.0.20): phones get a small search (filters behind ⚙️ Filters); who pays the service fee (buyer or organizer), admin fee off per event. Runs after v3.0.17. Page before: post meta _tj_faq_before_320. */
  public static function faq_v320_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v320') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v317')) return;
    update_option('tj_faq_v320', self::faq_sync_items(array('Can I search for events by price?', 'What is the service fee?', 'What does it cost to sell tickets?', 'How do I buy a watch code?'), array(array('What does it cost to sell tickets?', 'Can buyers pay one round price, fees included?')), '_tj_faq_before_320'), false);
  }
  /** Once (v3.0.17): search filters show by default + Event filter. Runs after v3.0.16 added the item. Page before: post meta _tj_faq_before_317. */
  public static function faq_v317_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v317') || !get_option('tj_faq_page_v1') || !get_option('tj_faq_v316')) return;
    update_option('tj_faq_v317', self::faq_sync_items(array('Can I search for events by price?'), array(), '_tj_faq_before_317'), false);
  }
  /** Once (v3.0.16): search by price, moving a deleted organizer's events. The page before is kept in post meta _tj_faq_before_316. */
  public static function faq_v316_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v316') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_v316', self::faq_sync_items(array('How do I delete an account?'), array(array('How do I buy tickets?', 'Can I search for events by price?')), '_tj_faq_before_316'), false);
  }
  /** Once (v3.0.15): minimize / expand Admin → Settings, stay logged in, deleted accounts kept for admins, security check, event-name links. The page before is kept in post meta _tj_faq_before_315. */
  public static function faq_v315_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v315') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_v315', self::faq_sync_items(array('How do I delete an account?', 'Where do I find my event link and QR code?'), array(array('Where is my Organizer Dashboard?', 'Can I make the admin Settings page shorter?'), array('I forgot my password.', 'How long do I stay logged in?'), array('How long do I stay logged in?', 'What is the security check when I sign up or pay?')), '_tj_faq_before_315'), false);
  }
  /** Once (v3.0.14): event link & QR, logo in QR codes, show password, deleting linked accounts. The page before is kept in post meta _tj_faq_before_314. */
  public static function faq_v314_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v314') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_v314', self::faq_sync_items(array('How do I start selling tickets?', 'I forgot my password.'),
      array(array('How do I start selling tickets?', 'Where do I find my event link and QR code?'), array('Can I share or copy my ticket?', 'Why is there a logo in the middle of the QR code?'), array('I forgot my password.', 'How do I delete an account?')), '_tj_faq_before_314'), false);
  }
  /** Once (v3.0.13): RSVP QR pass (email, text, door scan) + RSVP by time. The page before is kept in post meta _tj_faq_before_313. */
  public static function faq_v313_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v313') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_v313', self::faq_sync_items(array('How do I reply to an RSVP?', 'How do I create an RSVP as a host?', 'Can I check RSVP guests in at the door?', 'What is the RSVP waitlist?'), array(), '_tj_faq_before_313'), false);
  }
  /** Once (v3.0.12): dashboard layout styles + organizers editing their RSVP events. The page before is kept in post meta _tj_faq_before_312. */
  public static function faq_v312_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v312') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_v312', self::faq_sync_items(array('Where is my Organizer Dashboard?', 'How do I manage my RSVPs and change a reply?'), array(), '_tj_faq_before_312'), false);
  }
  /** Once (v3.0.11): flyer look on RSVP pages + what new organizers receive (welcome email).
   *  The page before is kept in post meta _tj_faq_before_311. */
  public static function faq_v311_once() {
    if (!current_user_can('manage_options') || get_option('tj_faq_v311') || !get_option('tj_faq_page_v1')) return;
    update_option('tj_faq_v311', self::faq_sync_items(
      array('How do I create an RSVP as a host?'),
      array(array('How do I create an RSVP as a host?', 'How does my flyer look on the RSVP page, and can I change it?'), array('How do I start selling tickets?', 'What do I get when I sign up as an organizer?')),
      '_tj_faq_before_311'), false);
  }
  /** Updates answers ($update: question titles) and adds questions ($add: [after title, new title]) on the existing FAQ page,
   *  using the text in faq.json. Works on Elementor and block pages; nothing else on the page changes. */
  public static function faq_sync_items($update, $add, $backup, $remove = array()) {
    $p = self::find_page('faq');
    if (!$p) return 'no FAQ page';
    $groups = json_decode((string) file_get_contents(TJ_DIR . 'includes/faq.json'), true);
    if (!is_array($groups)) return 'no faq.json';
    $u = array('home' => esc_url(self::url('home')), 'sell' => esc_url(self::url('sell')), 'signup' => esc_url(self::url('signup')), 'tickets' => esc_url(self::url('tickets')),
      'contact' => esc_url(self::url('contact')), 'refund' => esc_url(self::url('refund')));
    $links = array('{home}' => '<a href="' . $u['home'] . '">home page</a>', '{signup}' => '<a href="' . $u['signup'] . '">create one</a>', '{tickets}' => '<a href="' . $u['tickets'] . '">My Tickets</a>',
      '{refund}' => '<a href="' . $u['refund'] . '">Refund Policy</a>', '{contact}' => '<a href="' . $u['contact'] . '">Contact Us page</a>', '{sell}' => '<a href="' . $u['sell'] . '">Create a free organizer account</a>');
    $ans = array();
    foreach ($groups as $g) foreach ($g['items'] as $it) $ans[$it[0]] = '<p>' . strtr($it[1], $links) . '</p>';
    $same = function ($a, $b) { return trim(html_entity_decode(wp_strip_all_tags((string) $a), ENT_QUOTES)) === trim(html_entity_decode((string) $b, ENT_QUOTES)); };
    $done = 0;
    $raw = get_post_meta($p->ID, '_elementor_data', true);
    if (get_post_meta($p->ID, '_elementor_edit_mode', true) === 'builder' && is_string($raw) && $raw !== '') {
      $data = json_decode($raw, true);
      if (!is_array($data)) return 'unreadable';
      $walk = function (array $els) use (&$walk, $update, $add, $remove, $ans, $same, &$done) {
        foreach ($els as &$e) {
          if (($e['widgetType'] ?? '') === 'toggle' && !empty($e['settings']['tabs']) && is_array($e['settings']['tabs'])) {
            $tabs = $e['settings']['tabs'];
            if ($remove) { $keep = array(); foreach ($tabs as $t) { $drop = false; foreach ($remove as $q) if ($same($t['tab_title'] ?? '', $q)) $drop = true; if ($drop) $done++; else $keep[] = $t; } $tabs = $keep; }
            foreach ($tabs as &$t) foreach ($update as $q) if (isset($ans[$q]) && $same($t['tab_title'] ?? '', $q)) { $t['tab_content'] = $ans[$q]; $done++; }
            unset($t);
            foreach ($add as $pair) {
              list($after, $q) = $pair;
              if (!isset($ans[$q])) continue;
              $have = false; foreach ($tabs as $t) if ($same($t['tab_title'] ?? '', $q)) $have = true;
              if ($have) continue;
              foreach ($tabs as $i => $t) if ($same($t['tab_title'] ?? '', $after)) { array_splice($tabs, $i + 1, 0, array(array('_id' => substr(md5($q . microtime()), 0, 7), 'tab_title' => $q, 'tab_content' => $ans[$q]))); $done++; break; }
            }
            $e['settings']['tabs'] = $tabs;
          }
          if (!empty($e['elements']) && is_array($e['elements'])) $e['elements'] = $walk($e['elements']);
        }
        unset($e);
        return $els;
      };
      $data = $walk($data);
      if (!$done) return 'nothing to change';
      if (!get_post_meta($p->ID, $backup, true)) update_post_meta($p->ID, $backup, wp_slash($raw));
      update_post_meta($p->ID, '_elementor_data', wp_slash(wp_json_encode($data)));
      delete_post_meta($p->ID, '_elementor_css'); delete_post_meta($p->ID, '_elementor_element_cache');
      if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->files_manager)) \Elementor\Plugin::$instance->files_manager->clear_cache();
      do_action('litespeed_purge_all');
      return 'updated ' . $done . ' (Elementor)';
    }
    $c = (string) $p->post_content; $orig = $c;
    $one = function ($q) use ($ans) { return '<details class="tj-faq"><summary>' . esc_html($q) . '</summary><div class="tj-faq-a">' . $ans[$q] . '</div></details>'; };
    $re = function ($q) { return '~<details class="tj-faq"><summary>' . preg_quote(esc_html($q), '~') . '</summary><div class="tj-faq-a">.*?</div></details>~s'; };
    foreach ($remove as $q) { $n = 0; $c = preg_replace($re($q), '', $c, 1, $n); $done += $n; }
    foreach ($update as $q) if (isset($ans[$q])) { $n = 0; $c = preg_replace_callback($re($q), function () use ($one, $q) { return $one($q); }, $c, 1, $n); $done += $n; }
    foreach ($add as $pair) {
      list($after, $q) = $pair;
      if (!isset($ans[$q]) || preg_match($re($q), $c)) continue;
      $n = 0; $c = preg_replace_callback($re($after), function ($m) use ($one, $q) { return $m[0] . $one($q); }, $c, 1, $n); $done += $n;
    }
    if (!$done || $c === $orig) return 'nothing to change';
    if (!get_post_meta($p->ID, $backup, true)) update_post_meta($p->ID, $backup, wp_slash(wp_json_encode(array('content' => $orig))));
    wp_update_post(array('ID' => $p->ID, 'post_content' => wp_slash($c)));
    do_action('litespeed_purge_all');
    return 'updated ' . $done;
  }
  public static function faq_add_seating() {
    return self::faq_add_section('faq-seating', 'Assigned seating &amp; seat maps', array('faq-create'), 'faq-printed', '_tj_faq_before_seating');
  }
  /** Adds one question group from faq.json to an existing FAQ page (Elementor or block page), after the first of $after that is
   *  on the page (else before $before, else before the last section), and adds it to the contents list. Nothing else changes. */
  public static function faq_add_section($id, $title, $after, $before, $backup) {
    $p = self::find_page('faq');
    if (!$p) return 'no FAQ page';
    $full = self::content('faq');
    if (!preg_match('~<!-- wp:heading \{"anchor":"' . preg_quote($id, '~') . '"\}.*?(?=<!-- wp:heading|<!-- wp:html -->\s*<div class="tj-info-band")~s', $full, $m)) return 'no questions for ' . $id;
    $chunk = $m[0];
    $li = '<li><a href="#' . $id . '">' . $title . '</a></li>';
    $add_toc = function ($html) use ($li, $id, $after) {
      if (strpos($html, '#' . $id . '"') !== false) return $html;
      $n = 0; $out = $html;
      foreach ($after as $a) { $out = preg_replace('~(<a href="#' . preg_quote($a, '~') . '">[^<]*</a></li>)~', '$1' . $li, $html, 1, $n); if ($n) break; }
      if (!$n) $out = preg_replace('~</ol>~', $li . '</ol>', $html, 1, $n);
      return $out;
    };
    $raw = get_post_meta($p->ID, '_elementor_data', true);
    if (get_post_meta($p->ID, '_elementor_edit_mode', true) === 'builder' && is_string($raw) && $raw !== '') {
      if (strpos($raw, '"' . $id . '"') !== false) return 'already there';
      $data = json_decode($raw, true);
      if (!is_array($data) || !class_exists('TJ_ElNative')) return 'unreadable';
      $built = TJ_ElNative::from_blocks($chunk, 'FAQ');
      if (empty($built[0][0])) return 'no questions for ' . $id;
      $sec = $built[0][0];
      $sec['settings']['css_classes'] = 'tj-el-page tj-el-sec';
      $at = null;
      foreach ($after as $a) { foreach ($data as $i => $top) if (strpos(wp_json_encode($top), '"' . $a . '"') !== false) $at = $i + 1; if ($at !== null) break; }
      if ($at === null) foreach ($data as $i => $top) if (strpos(wp_json_encode($top), '"' . $before . '"') !== false) { $at = $i; break; }
      if ($at === null) $at = max(0, count($data) - 1);
      array_splice($data, $at, 0, array($sec));
      $fix = function (array $els) use (&$fix, $add_toc) {
        foreach ($els as &$e) {
          if (($e['widgetType'] ?? '') === 'text-editor' && strpos((string) ($e['settings']['_css_classes'] ?? ''), 'tj-el-toc-list') !== false) $e['settings']['editor'] = $add_toc((string) ($e['settings']['editor'] ?? ''));
          if (!empty($e['elements']) && is_array($e['elements'])) $e['elements'] = $fix($e['elements']);
        }
        unset($e);
        return $els;
      };
      $data = $fix($data);
      if (!get_post_meta($p->ID, $backup, true)) update_post_meta($p->ID, $backup, wp_slash($raw));
      update_post_meta($p->ID, '_elementor_data', wp_slash(wp_json_encode($data)));
      delete_post_meta($p->ID, '_elementor_css'); delete_post_meta($p->ID, '_elementor_element_cache');
      if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->files_manager)) \Elementor\Plugin::$instance->files_manager->clear_cache();
      do_action('litespeed_purge_all');
      return 'added (Elementor)';
    }
    $c = (string) $p->post_content;
    if (strpos($c, '"' . $id . '"') !== false) return 'already there';
    $pos = false;
    foreach ($after as $a) { // just before the heading that follows the $after section
      $s = strpos($c, '<!-- wp:heading {"anchor":"' . $a . '"}');
      if ($s === false) continue;
      $nx = strpos($c, '<!-- wp:heading', $s + 10);
      $band = strpos($c, '<div class="tj-info-band"', $s);
      if ($band !== false) $band = strrpos(substr($c, 0, $band), '<!-- wp:html -->');
      $pos = $nx !== false && ($band === false || $nx < $band) ? $nx : $band;
      if ($pos !== false) break;
    }
    if ($pos === false) $pos = strpos($c, '<!-- wp:heading {"anchor":"' . $before . '"}');
    if ($pos === false) { $pos = strpos($c, '<div class="tj-info-band"'); if ($pos !== false) $pos = strrpos(substr($c, 0, $pos), '<!-- wp:html -->'); }
    if ($pos === false) return 'place not found';
    $new = $add_toc(substr($c, 0, $pos)) . $chunk . substr($c, $pos);
    if (!get_post_meta($p->ID, $backup, true)) update_post_meta($p->ID, $backup, wp_slash(wp_json_encode(array('content' => $c))));
    wp_update_post(array('ID' => $p->ID, 'post_content' => wp_slash($new)));
    do_action('litespeed_purge_all');
    return 'added';
  }
  public static function fill_once() {
    if (!current_user_can('manage_options')) return;
    if (!get_option('tj_refund_page_v1')) update_option('tj_refund_page_v1', self::fill(false, array('refund')), false);
    if (get_option('tj_info_pages_v1')) return;
    update_option('tj_info_pages_v1', self::fill(false), false);
  }
  public static function fill_action() {
    if (!current_user_can('manage_options') || !check_admin_referer('tj_fill_pages')) wp_die('Not allowed');
    $r = !empty($_POST['tj_only']) && $_POST['tj_only'] === 'refund' ? self::fill(true, array('refund')) : self::fill(true);
    wp_safe_redirect(add_query_arg(array('page' => 'ticketjunkies', 'tj_pages' => rawurlencode(wp_json_encode($r))), admin_url('admin.php')));
    exit;
  }
  /** Box on TicketJunkies → Start here. */
  public static function admin_box() {
    echo '<h2 style="margin-top:28px">About, Contact, Terms, Privacy, Refund Policy, Blog and FAQ pages</h2>';
    if (isset($_GET['tj_pages'])) echo '<div class="notice notice-success inline"><p>Done. The TicketJunkies text is on your pages.</p></div>';
    echo '<p>These pages are filled with TicketJunkies text automatically when they are empty. Edit them like any page (Pages → All Pages). Messages sent from the contact form are saved under <a href="' . esc_url(admin_url('edit.php?post_type=' . self::CPT)) . '">TicketJunkies → Contact messages</a> and emailed to you.</p><ul style="list-style:disc;padding-left:20px">';
    foreach (array('about', 'contact', 'terms', 'privacy', 'refund', 'blog', 'faq') as $w) { $p = self::find_page($w); if ($p) echo '<li><a href="' . esc_url(get_permalink($p)) . '" target="_blank">' . esc_html(get_the_title($p)) . '</a> · <a href="' . esc_url(get_edit_post_link($p->ID)) . '">Edit</a></li>'; }
    echo '</ul><form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
    wp_nonce_field('tj_fill_pages');
    echo '<input type="hidden" name="action" value="tj_fill_pages" /><button class="button" onclick="return confirm(\'Put the TicketJunkies text back on the About Us, Contact Us, Terms & Conditions, Privacy Policy, Refund Policy, Blogs and FAQ pages? Any changes you made to those pages will be replaced.\')">Put the TicketJunkies text back on these pages</button></form>';
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '" style="margin-top:8px">';
    wp_nonce_field('tj_fill_pages');
    echo '<input type="hidden" name="action" value="tj_fill_pages" /><input type="hidden" name="tj_only" value="refund" /><button class="button" onclick="return confirm(\'Put the TicketJunkies refund policy on your Refund Policy page? Any text already on that page will be replaced.\')">Put the TicketJunkies text on the Refund Policy page only</button></form>';
  }

  // ---------- block helpers (the text is normal, editable WordPress blocks) ----------
  private static function h2($t, $id = '') { return '<!-- wp:heading' . ($id ? ' {"anchor":"' . $id . '"}' : '') . ' --><h2 class="wp-block-heading"' . ($id ? ' id="' . $id . '"' : '') . '>' . $t . "</h2><!-- /wp:heading -->\n"; }
  private static function h3($t) { return '<!-- wp:heading {"level":3} --><h3 class="wp-block-heading">' . $t . "</h3><!-- /wp:heading -->\n"; }
  private static function p($t) { return '<!-- wp:paragraph --><p>' . $t . "</p><!-- /wp:paragraph -->\n"; }
  private static function ul($items) {
    $o = '<!-- wp:list --><ul class="wp-block-list">';
    foreach ($items as $i) $o .= '<!-- wp:list-item --><li>' . $i . '</li><!-- /wp:list-item -->';
    return $o . "</ul><!-- /wp:list -->\n";
  }
  private static function html($h) { return "<!-- wp:html -->\n" . $h . "\n<!-- /wp:html -->\n"; }
  private static function wrap($inner) {
    return '<!-- wp:group {"className":"tj-info-page","layout":{"type":"default"}} --><div class="wp-block-group tj-info-page">' . "\n" . $inner . "</div><!-- /wp:group -->\n";
  }
  private static function hero($kicker, $title, $lead, $extra = '') {
    return self::html('<div class="tj-info-hero"><span class="tj-info-kicker">' . $kicker . '</span><h1>' . $title . '</h1><p>' . $lead . '</p>' . $extra . '</div>');
  }
  private static function cards($cards) {
    $o = '<div class="tj-info-grid' . (count($cards) === 4 ? ' c4' : '') . '">';
    foreach ($cards as $c) $o .= '<div class="tj-info-card"><i>' . $c[0] . '</i><b>' . $c[1] . '</b><span>' . $c[2] . '</span>' . (isset($c[3]) ? $c[3] : '') . '</div>';
    return self::html($o . '</div>');
  }
  private static function toc($items) {
    $o = '<nav class="tj-info-toc" aria-label="On this page"><strong>On this page</strong><ol>';
    foreach ($items as $id => $t) $o .= '<li><a href="#' . $id . '">' . $t . '</a></li>';
    return self::html($o . '</ol></nav>');
  }

  public static function content($what) {
    $u = array('home' => esc_url(self::url('home')), 'sell' => esc_url(self::url('sell')), 'signup' => esc_url(self::url('signup')), 'tickets' => esc_url(self::url('tickets')),
      'contact' => esc_url(self::url('contact')), 'terms' => esc_url(self::url('terms')), 'privacy' => esc_url(self::url('privacy')), 'refund' => esc_url(self::url('refund')));
    $a = function ($k, $t) use ($u) { return '<a href="' . $u[$k] . '">' . $t . '</a>'; };
    if ($what === 'faq') return self::faq_content($u);
    $date = self::UPDATED;
    if ($what === 'about') return self::wrap(
      self::hero('About TicketJunkies', 'Get your ticket fix.',
        'TicketJunkies is The Bahamas\' home for live events: the parties, concerts, comedy nights, food festivals and Junkanoo rushes worth leaving the house for. Find what\'s on, grab your tickets in a minute and walk straight in with the QR code on your phone.',
        '<div class="tj-info-cta"><a class="tj-info-btn" href="' . $u['home'] . '">Browse events</a><a class="tj-info-btn ghost" href="' . $u['sell'] . '">Start selling: it\'s free</a></div>')
      . self::h2('Our story')
      . self::p('TicketJunkies started with a simple idea: buying a ticket to a great night out should be as easy as sending a text, and selling tickets should be just as easy for the people who make those nights happen. No more cash-only gates, lost paper tickets or chasing payments over WhatsApp.')
      . self::p('So we built one place where fans discover events and buy safely, and where promoters, DJs, venues, churches, schools and festival teams can sell tickets, check guests in at the door and see their sales live, all from their phone.')
      . self::h2('For fans')
      . self::cards(array(
        array('🔎', 'Find what\'s on', 'Search by category, date, venue or organizer, see events near you on the map, and check the weather before you go.'),
        array('🛒', 'One cart, many events', 'Add tickets for several events and pay once through our secure checkout. Visa, Mastercard and American Express are accepted.'),
        array('📱', 'Tickets on your phone', 'Every guest gets their own QR ticket by email and text, and all your tickets are saved in My Dashboard. Download them as a PDF any time.'),
        array('🎉', 'Bring your crew', 'Share an event with friends on WhatsApp, Facebook, X, Telegram, text or email in one tap.'),
      ))
      . self::h2('For organizers')
      . self::cards(array(
        array('🎟️', 'Free to start', 'Create your event page with photos, a map and your ticket types (paid, free or pay-what-you-want donation tickets), sale dates and per-person limits.'),
        array('📷', 'Door Scanner', 'Turn any phone into a ticket scanner. Check guests in fast, catch copied tickets and see who has arrived in real time.'),
        array('📈', 'Live sales reports', 'Track tickets sold, revenue, attendees and check-ins, and download your guest list whenever you need it.'),
        array('✉️', 'Email your guests', 'Send updates, reminders and invitations to the people who bought tickets to your events.'),
        array('🏷️', 'Coupon codes', 'Make one discount code or a whole batch for your event and share them in seconds.'),
        array('🔒', 'Secure payments', 'Buyers pay through our secure checkout, and tickets are only issued once payment is confirmed.'),
      ))
      . self::h2('Our promise')
      . self::ul(array(
        '<strong>Clear pricing.</strong> Any service fee is shown before you pay. No surprises at checkout.',
        '<strong>Real tickets.</strong> Every ticket has its own code that is checked at the door, so your ticket is yours.',
        '<strong>Your information stays yours.</strong> We never sell your personal information. See our ' . $a('privacy', 'Privacy Policy') . '.',
        '<strong>Real people, ready to help.</strong> Questions about an event or your tickets? ' . $a('contact', 'Contact us') . ' and we\'ll get back to you.',
      ))
      . self::html('<div class="tj-info-band"><p><strong>Throwing an event?</strong> Create your free organizer account and have your event on sale today.</p><div class="tj-info-cta" style="margin-top:10px"><a class="tj-info-btn" href="' . $u['sell'] . '">Start selling: it\'s free</a></div></div>')
    );

    if ($what === 'blog') return self::wrap("<!-- wp:shortcode -->\n[tj_blog]\n<!-- /wp:shortcode -->\n");

    if ($what === 'contact') return self::wrap(
      self::hero('We\'re here to help', 'Contact us',
        'Questions about an event, your tickets or selling with TicketJunkies? Send us a message and our team will get back to you, usually within one business day.')
      . self::cards(array(
        array('🎟️', 'Where are my tickets?', 'Your tickets are emailed and texted to you, and every ticket is saved in My Dashboard.', '<a href="' . $u['tickets'] . '">Open My Dashboard →</a>'),
        array('📣', 'Selling tickets?', 'Create a free organizer account and put your event on sale in minutes.', '<a href="' . $u['sell'] . '">Start selling →</a>'),
        array('↩️', 'Refunds', 'Ask at least 48 hours before the event starts. See what we need from you in our Refund Policy.', '<a href="' . $u['refund'] . '">Refund Policy →</a>'),
        array('❓', 'About a specific event?', 'Times, line-ups, age limits and dress codes are set by the organizer. Check the event page first.', '<a href="' . $u['home'] . '">Browse events →</a>'),
      ))
      . self::h2('Send us a message')
      . "<!-- wp:shortcode -->\n[tj_contact]\n<!-- /wp:shortcode -->\n"
    );

    if ($what === 'terms') {
      $toc = array('t-about' => 'About these Terms', 't-who' => 'Who can use TicketJunkies', 't-role' => 'Our role', 't-buy' => 'Buying tickets', 't-use' => 'Using your tickets',
        'refunds' => 'Refunds, cancellations & changes', 't-coupons' => 'Coupon codes', 't-org' => 'Organizers', 't-conduct' => 'Acceptable use', 't-content' => 'Content & intellectual property',
        't-third' => 'Third-party services', 't-liability' => 'Disclaimers & limitation of liability', 't-indemnity' => 'Indemnity', 't-end' => 'Suspension & closing accounts',
        't-changes' => 'Changes to these Terms', 't-law' => 'Governing law', 't-contact' => 'Contact us');
      return self::wrap(
        self::hero('Legal', 'Terms &amp; Conditions', 'The rules for buying, selling and using tickets on TicketJunkies. Please read them carefully: by using TicketJunkies you agree to them.', '<p class="tj-info-updated">Last updated: ' . $date . '</p>')
        . self::toc($toc)
        . self::h2('1. About these Terms', 't-about')
        . self::p('These Terms &amp; Conditions ("Terms") apply to the TicketJunkies website at ticketjunkies.com, the TicketJunkies app and the Door Scanner (together, "TicketJunkies", "we", "us" or "our"). They apply to everyone who uses TicketJunkies: people who browse events and buy tickets ("Buyers" or "you") and people who create events and sell tickets ("Organizers").')
        . self::p('Our ' . $a('privacy', 'Privacy Policy') . ' explains how we handle personal information and forms part of these Terms. If you do not agree to these Terms, please do not use TicketJunkies.')
        . self::h2('2. Who can use TicketJunkies', 't-who')
        . self::ul(array(
          'You must be at least 18 years old to create an account or buy tickets, or have the permission and supervision of a parent or guardian who accepts these Terms for you. Some events have their own age limits.',
          'The information you give us (your name, email address and mobile number, and the names of your guests) must be true and up to date, so we can deliver your tickets and contact you about your events.',
          'You are responsible for keeping your password safe and for everything done through your account. Tell us straight away if you think someone else has used it.',
          'Each account is for one person or organization. You may not create accounts using someone else\'s details or by automated means.',
        ))
        . self::h2('3. Our role', 't-role')
        . self::p('TicketJunkies is a ticketing platform. Unless an event page clearly says otherwise, events are created, run and managed by independent Organizers, not by TicketJunkies. The Organizer is responsible for the event itself, including the venue, line-up, timing, safety, age limits, entry rules and the information on the event page. We sell tickets on the Organizer\'s behalf and provide the tools to check tickets at the door.')
        . self::h2('4. Buying tickets', 't-buy')
        . self::ul(array(
          '<strong>Prices and fees.</strong> Ticket prices are set by the Organizer. A ticket service fee may be added to each paid ticket. All prices and fees are shown in your cart and at checkout before you pay. Free tickets have no service fee.',
          '<strong>Payment.</strong> Paid tickets are paid for through our secure checkout, which is run by our payment providers. Your order is only complete, and your tickets are only issued, once payment is confirmed. If a payment is declined, no tickets are issued.',
          '<strong>Your tickets.</strong> Each guest receives their own ticket with a unique QR code by email, and by text message where available. All tickets are also saved in ' . $a('tickets', 'My Dashboard') . ', where you can view and download them.',
          '<strong>Guest details.</strong> We ask for the name of each guest so the right person gets in. Organizers may ask guests to show ID that matches the name on the ticket.',
          '<strong>Limits.</strong> Organizers may limit how many tickets one person can buy. We may cancel orders that go over these limits or that we reasonably believe are fraudulent, made with bots, or bought for unauthorized resale.',
          '<strong>Availability.</strong> Tickets are sold on a first-come, first-served basis. A ticket is not reserved until your order is complete.',
          '<strong>Pricing errors.</strong> If a ticket is clearly listed at the wrong price, we may cancel the order and refund what you paid.',
        ))
        . self::h2('5. Using your tickets', 't-use')
        . self::ul(array(
          'Each ticket code can be scanned for entry <strong>once</strong>. Keep your ticket private: if a copy of your ticket is scanned first, the original will not be accepted, and we cannot be responsible for that.',
          'Tickets are for personal use. Selling tickets for more than their face value, or on websites or social media pages not approved by the Organizer, is not allowed. Such tickets may be cancelled without a refund.',
          'The Organizer and venue may refuse entry or remove anyone who breaks the event\'s rules or the law, or who behaves in an unsafe way. This includes age, ID, dress-code and security rules. In those cases no refund is due.',
          'Events can include loud music, lights, crowds and other risks. You attend at your own risk and must follow the instructions of the Organizer, venue staff and security.',
        ))
        . self::h2('6. Refunds, cancellations &amp; changes', 'refunds')
        . self::ul(array(
          '<strong>All sales are final</strong> unless the event page or the Organizer\'s refund policy says otherwise, or the event is cancelled.',
          '<strong>Cancelled events.</strong> If an event is cancelled and not rescheduled, you will get a refund of the ticket price and the ticket service fee to your original payment method.',
          '<strong>Postponed or rescheduled events.</strong> Your tickets stay valid for the new date. If you can\'t attend the new date, ' . $a('contact', 'contact us') . ' within 14 days of the announcement and we will pass your request to the Organizer. Refunds for rescheduled events are at the Organizer\'s discretion, unless the law requires otherwise.',
          '<strong>Changes.</strong> Organizers may change line-ups, performers, start times or other details. Such changes do not entitle you to a refund unless the event is substantially different from what was advertised.',
          '<strong>How refunds are paid.</strong> Approved refunds go back to the card or payment method used for the order. It can take 5 to 10 business days for your bank to show the refund. Once an order is refunded, its tickets are cancelled and can no longer be used.',
          '<strong>Chargebacks.</strong> Please contact us before disputing a payment with your bank. Tickets on orders that are disputed or charged back are cancelled.',
        ))
        . self::h2('7. Coupon codes', 't-coupons')
        . self::p('Organizers and TicketJunkies may offer coupon codes. A coupon only works for the event(s) it was made for, can only be used as many times as allowed and before its expiry date, has no cash value, and can\'t be combined with other coupons unless we say so. Coupons may be withdrawn at any time, and we may cancel orders that misuse coupons. Discounts apply to the ticket price; the service fee is not discounted.')
        . self::h2('8. Organizers', 't-org')
        . self::p('If you create events or sell tickets on TicketJunkies, you also agree that:')
        . self::ul(array(
          'Your event information is accurate and complete, and you will update it promptly if anything changes. You hold every licence, permit and permission needed for your event (including venue, music, liquor and capacity limits) and will run it safely and lawfully.',
          'You will honour every valid ticket sold through TicketJunkies, and you are responsible for your event and for any claims arising from it.',
          'You will set out any refund policy clearly on your event page. If you cancel an event, buyers are refunded as described in section 6, and you are responsible for the cost of those refunds.',
          'TicketJunkies collects payment from buyers on your behalf. Ticket revenue is paid out to you, minus refunds, chargebacks and any fees agreed with you, on the schedule we agree with you. We may hold payouts if we reasonably suspect fraud, if there are many disputes, or until the event has taken place.',
          'You are responsible for any taxes, levies and charges on your ticket sales and your event.',
          'You may only use the details of your guests (such as names, emails and phone numbers) to run your event and to send them messages about your events, following the law and our ' . $a('privacy', 'Privacy Policy') . '. You must not sell or share guest details, or send messages to people who have unsubscribed.',
          'We may review, edit for clarity, refuse, unpublish or remove any event, and suspend Organizer accounts, if an event breaks these Terms or the law, or puts buyers at risk.',
        ))
        . self::h2('9. Acceptable use', 't-conduct')
        . self::p('You must not use TicketJunkies to break the law; post false, offensive, hateful or infringing content; impersonate anyone; buy tickets with stolen payment details; use bots, scripts or other automated tools to buy tickets or copy content; try to get around ticket limits; interfere with the security or operation of the site; or try to access accounts or data that are not yours.')
        . self::h2('10. Content &amp; intellectual property', 't-content')
        . self::p('The TicketJunkies name, logo, website, app and software belong to TicketJunkies or our licensors. You may not copy, change or reuse them without our written permission.')
        . self::p('Organizers keep ownership of the content they upload (such as event descriptions, photos and logos), but give TicketJunkies a free, worldwide licence to show, copy and share that content to promote and sell tickets to their events, including on social media. Organizers confirm they have the right to use that content.')
        . self::h2('11. Third-party services', 't-third')
        . self::p('TicketJunkies uses trusted third parties for things like payments, email and text messages, maps, weather and security checks. Their services are covered by their own terms. Links to other websites are provided for convenience; we are not responsible for their content.')
        . self::h2('12. Disclaimers &amp; limitation of liability', 't-liability')
        . self::ul(array(
          'We work hard to keep TicketJunkies running smoothly, but we provide it "as is" and cannot promise it will always be available, uninterrupted or error-free.',
          'Because events are run by Organizers, we are not responsible for the event itself, the venue, the performance, or the acts or omissions of Organizers, venues, performers or other guests.',
          'To the fullest extent the law allows, TicketJunkies will not be liable for any indirect, incidental or consequential loss (such as travel or accommodation costs, or loss of enjoyment), and our total liability for any claim relating to an order is limited to the amount you paid us for that order.',
          'Nothing in these Terms limits any rights you have under consumer law that cannot be excluded.',
        ))
        . self::h2('13. Indemnity', 't-indemnity')
        . self::p('You agree to compensate TicketJunkies for any claims, losses and reasonable costs (including legal fees) that arise from your breach of these Terms or your misuse of TicketJunkies. For Organizers, this also covers claims relating to your events.')
        . self::h2('14. Suspension &amp; closing accounts', 't-end')
        . self::p('You can stop using TicketJunkies at any time and ask us to close your account. We may suspend or close accounts, cancel orders or remove events if these Terms are broken, if we suspect fraud, or if the law requires it. Tickets for events that have not happened yet stay valid when an account is closed, unless they were cancelled for the reasons above.')
        . self::h2('15. Changes to these Terms', 't-changes')
        . self::p('We may update these Terms from time to time. When we do, we will change the "Last updated" date at the top of this page, and for important changes we will let account holders know. The Terms in force at the time of your purchase apply to that purchase.')
        . self::h2('16. Governing law', 't-law')
        . self::p('These Terms are governed by the laws of the Commonwealth of The Bahamas. Any dispute will be handled by the courts of The Bahamas, unless the law of the country where you live gives you the right to bring a claim there. We always prefer to sort out any problem with you directly first, so please ' . $a('contact', 'contact us') . '.')
        . self::h2('17. Contact us', 't-contact')
        . self::p('Questions about these Terms? Send us a message through our ' . $a('contact', 'Contact Us page') . ' and we\'ll be happy to help.')
      );
    }

    if ($what === 'refund') {
      $toc = array('r-request' => 'Asking for a refund', 'r-after' => 'No refunds after the event', 'r-cancel' => 'Cancelled events', 'r-moved' => 'Postponed or rescheduled events',
        'r-weather' => 'Bad weather', 'r-how' => 'How to request a refund', 'r-paid' => 'How refunds are paid', 'r-disputes' => 'Chargebacks', 'r-contact' => 'Questions');
      return self::wrap(
        self::hero('Legal', 'Refund Policy', 'When you can get a refund for tickets bought on TicketJunkies, what we need from you, and how the money gets back to you.', '<p class="tj-info-updated">Last updated: ' . self::REFUND_UPDATED . '</p>')
        . self::html('<div class="tj-info-band"><p><strong>The short version:</strong> ask for a refund at least <strong>48 hours before the event starts</strong>. Once an event has started or passed, tickets can\'t be refunded, even if you didn\'t attend. If an event is cancelled, including because of bad weather, you get your money back automatically.</p></div>')
        . self::toc($toc)
        . self::h2('1. Asking for a refund', 'r-request')
        . self::ul(array(
          'You can ask for a refund up to <strong>48 hours before the start time</strong> shown on your ticket and the event page.',
          'Every request is reviewed with the event\'s Organizer. A refund is not guaranteed. If the event page shows its own refund rules, those rules apply.',
          'A refund covers the whole order. All tickets on the order are cancelled when it is refunded.',
          'Requests made less than 48 hours before the event starts may be declined, except in the cases described under Bad weather below.',
        ))
        . self::h2('2. No refunds after the event', 'r-after')
        . self::p('Once an event has started or has passed, <strong>no refunds are given</strong>. This includes if you did not attend, arrived late, couldn\'t get to the venue or forgot your tickets.')
        . self::p('Refunds are also not given when:')
        . self::ul(array(
          'You were refused entry or removed for breaking the event\'s rules or the law, including age, ID, dress-code and security rules.',
          'Your ticket was shared or copied and someone else scanned it first.',
          'The line-up, performers, start time or other details changed, unless the event is substantially different from what was advertised.',
          'The tickets were bought from someone other than TicketJunkies, such as a reseller.',
          'The tickets were free or complimentary.',
        ))
        . self::h2('3. Cancelled events', 'r-cancel')
        . self::p('If the Organizer cancels an event and it is not rescheduled, you don\'t need to ask. We refund <strong>the full amount you paid, including the service fee</strong>, to your original payment method, and let you know by email and text message.')
        . self::h2('4. Postponed or rescheduled events', 'r-moved')
        . self::p('If an event moves to a new date, your tickets stay valid for the new date. You don\'t need to do anything.')
        . self::p('If you can\'t make the new date, ask for a refund within <strong>14 days</strong> of the announcement, and at least 48 hours before the new start time. Refunds for rescheduled events are decided with the Organizer.')
        . self::h2('5. Bad weather', 'r-weather')
        . self::ul(array(
          '<strong>Rain or shine.</strong> Most events go ahead in rain, wind or heat. If the event goes ahead, the weather on the day is not a reason for a refund.',
          '<strong>Cancelled because of weather.</strong> If the event is cancelled because of bad weather, such as a tropical storm or hurricane, you get a full refund as described under Cancelled events.',
          '<strong>Postponed because of weather.</strong> Your tickets move to the new date, as described under Postponed or rescheduled events.',
          '<strong>Storm warnings.</strong> If the Government of The Bahamas issues a tropical storm or hurricane warning, or a curfew, for the island where the event takes place and the event still goes ahead, you may ask for a refund at any time before the event starts, even within the last 48 hours.',
          'Safety decisions are made by the Organizer and the venue. Check the event page and your email for updates, and we\'ll let you know as soon as anything changes.',
        ))
        . self::h2('6. How to request a refund', 'r-how')
        . self::p('Send us a message through our ' . $a('contact', 'Contact Us page') . ' and choose <strong>Refunds</strong> as the topic. Please use the email address you bought the tickets with, and include:')
        . self::ul(array(
          '<strong>Your order number.</strong> It is in your ticket confirmation email and next to each order in ' . $a('tickets', 'My Dashboard') . '.',
          '<strong>Your full name and the email address</strong> used for the order.',
          '<strong>The event name and date.</strong>',
          '<strong>How many tickets</strong> are on the order.',
          '<strong>The reason</strong> for your request.',
        ))
        . self::p('We reply within <strong>2 business days</strong>. Please don\'t use or share your tickets while we review your request.')
        . self::h2('7. How refunds are paid', 'r-paid')
        . self::ul(array(
          'Approved refunds go back to the card or payment method used for the order. We can\'t refund in cash or to a different card.',
          'You get back what you paid for the order. If you used a coupon code, the refund is the discounted amount you actually paid.',
          'It can take <strong>5 to 10 business days</strong> for your bank to show the refund.',
          'We confirm every refund by email and text message. Once an order is refunded, its tickets are cancelled and can no longer be used.',
        ))
        . self::h2('8. Chargebacks', 'r-disputes')
        . self::p('Please contact us before disputing a payment with your bank. We can usually sort things out faster. Tickets on orders that are disputed or charged back are cancelled.')
        . self::h2('9. Questions', 'r-contact')
        . self::p('Questions about a refund? Send us a message through our ' . $a('contact', 'Contact Us page') . '. This policy is part of our ' . $a('terms', 'Terms &amp; Conditions') . '.')
      );
    }

    if ($what === 'privacy') {
      $toc = array('p-who' => 'Who we are', 'p-collect' => 'Information we collect', 'p-use' => 'How we use it', 'p-share' => 'Who we share it with', 'p-cookies' => 'Cookies & local storage',
        'p-keep' => 'How long we keep it', 'p-secure' => 'How we protect it', 'p-rights' => 'Your choices & rights', 'p-kids' => 'Children', 'p-transfer' => 'International transfers',
        'p-changes' => 'Changes to this policy', 'p-contact' => 'Contact us');
      return self::wrap(
        self::hero('Legal', 'Privacy Policy', 'Your privacy matters to us. This policy explains what information TicketJunkies collects, why we collect it, who we share it with and the choices you have.', '<p class="tj-info-updated">Last updated: ' . $date . '</p>')
        . self::html('<div class="tj-info-band"><p><strong>The short version:</strong> we collect what we need to sell you tickets, deliver them and keep your account safe. We share your booking details with the organizer of the event you buy for. We never sell your personal information, and you can unsubscribe from event emails at any time.</p></div>')
        . self::toc($toc)
        . self::h2('1. Who we are', 'p-who')
        . self::p('TicketJunkies ("we", "us", "our") runs the ticketing website at ticketjunkies.com, the TicketJunkies app and the Door Scanner, based in Nassau, The Bahamas. This policy applies to all of them. It should be read together with our ' . $a('terms', 'Terms &amp; Conditions') . '.')
        . self::h2('2. Information we collect', 'p-collect')
        . self::h3('Information you give us')
        . self::ul(array(
          '<strong>Account details:</strong> your name, email address, mobile number and password (stored only in a scrambled, encrypted form we can\'t read). Organizers also give us their organization name and contact details.',
          '<strong>Ticket orders:</strong> the events and tickets you buy, the name and email of each guest, and the mobile number used to text tickets.',
          '<strong>Payments:</strong> card payments are handled by our payment providers through our secure checkout. TicketJunkies never sees or stores your full card number or security code; we only receive limited details such as the card type, the last four digits and whether the payment went through.',
          '<strong>Events:</strong> for Organizers, the event details, photos and ticket settings you upload.',
          '<strong>Messages:</strong> what you send us through the Contact Us page or by email.',
        ))
        . self::h3('Information collected automatically')
        . self::ul(array(
          '<strong>Check-ins:</strong> when a ticket is scanned at the door, we record that it was used and when.',
          '<strong>Location:</strong> we show events near the area you choose. If you tap "Use my exact location", your device\'s location is used to show nearby events; we don\'t keep a history of where you have been.',
          '<strong>Device and usage information:</strong> your IP address, browser type, device type, the pages you visit and the time of your visit. We use these to keep the site secure, block abuse and fix problems.',
        ))
        . self::h2('3. How we use your information', 'p-use')
        . self::ul(array(
          'To create and manage your account and let you log in securely.',
          'To process your orders, take payments and deliver your tickets by email, text message and in My Dashboard.',
          'To let Organizers check tickets at the door and manage their guest lists.',
          'To send you important messages about your orders and events, such as receipts, reminders, changes, cancellations and refunds.',
          'To send you news about events. The Organizers of events you bought tickets for, and TicketJunkies, may email you about their upcoming events and similar events you may like. Every one of these emails has an unsubscribe link.',
          'To answer your questions and give you support.',
          'To prevent fraud, abuse and ticket touting, and to keep TicketJunkies secure.',
          'To understand how TicketJunkies is used so we can improve it.',
          'To meet our legal, tax and accounting obligations.',
        ))
        . self::h2('4. Who we share your information with', 'p-share')
        . self::p('We <strong>never sell</strong> your personal information. We only share it in these situations:')
        . self::ul(array(
          '<strong>The Organizer of your event.</strong> When you buy tickets, the Organizer receives the booking details they need to run the event: your name, email address and mobile number, your guests\' names, the tickets bought and check-in status. Organizers use this information under their own responsibility and must follow the law and our Terms.',
          '<strong>Service providers who help us run TicketJunkies</strong>, only for that purpose: payment processing (through our secure WooCommerce checkout and its payment gateway), website hosting, email delivery, text messages (Twilio), security checks against bots (Google reCAPTCHA), maps (OpenStreetMap), weather forecasts (Open-Meteo, which only receives the venue\'s location) and web fonts (Google Fonts).',
          '<strong>When the law requires it</strong>, or to protect the rights, property or safety of TicketJunkies, our users or the public, for example to prevent fraud.',
          '<strong>If our business changes hands</strong>, for example in a merger or sale, your information may be transferred to the new owner under this same policy.',
        ))
        . self::h2('5. Cookies &amp; local storage', 'p-cookies')
        . self::p('We use a small number of cookies and similar browser storage to make TicketJunkies work:')
        . self::ul(array(
          '<strong>Essential:</strong> keeping you logged in, keeping your checkout secure, and protecting forms from abuse.',
          '<strong>Your preferences:</strong> your ticket cart, the area you browse events in and your day/night display setting are stored in your own browser.',
          '<strong>Third parties:</strong> services such as Google reCAPTCHA may set their own cookies when you use a protected form.',
        ))
        . self::p('You can block or delete cookies in your browser settings, but parts of TicketJunkies, such as logging in and checkout, may then stop working.')
        . self::h2('6. How long we keep your information', 'p-keep')
        . self::ul(array(
          'Account information: for as long as your account is open. If you close your account, we delete or anonymize your details, except what we must keep for the reasons below.',
          'Orders, tickets and payment records: for up to 7 years, to meet accounting and tax rules and to handle refunds and disputes.',
          'Messages to our support team: for up to 2 years.',
          'Security and technical logs: for a short time, usually no more than 12 months.',
        ))
        . self::h2('7. How we protect your information', 'p-secure')
        . self::p('TicketJunkies uses encrypted HTTPS connections, scrambled (hashed) passwords, limited staff access and automatic protection against repeated login attempts and bots. Card details are handled by our payment providers and never touch our servers. No system is 100% secure, so please use a strong password that you don\'t use anywhere else, and ' . $a('contact', 'tell us') . ' straight away if you think your account has been misused.')
        . self::h2('8. Your choices &amp; rights', 'p-rights')
        . self::ul(array(
          '<strong>See and update your details:</strong> you can view and change your profile and see all your orders and tickets in ' . $a('tickets', 'My Dashboard') . '.',
          '<strong>Unsubscribe:</strong> click "unsubscribe" in any event news email to stop receiving them. You will still get messages about tickets you have bought.',
          '<strong>Access, correction and deletion:</strong> you can ask for a copy of the personal information we hold about you, ask us to correct it, or ask us to delete it.',
          '<strong>Objection:</strong> you can object to us using your information in certain ways.',
        ))
        . self::p('To make a request, ' . $a('contact', 'contact us') . '. We may need to confirm your identity first, and we will reply within 30 days. These rights are protected by the Data Protection (Privacy of Personal Information) Act of The Bahamas. If you live elsewhere, such as the European Union, the United Kingdom or California, you may have additional rights under your local law, and we will honour them.')
        . self::h2('9. Children', 'p-kids')
        . self::p('TicketJunkies is not intended for children under 13, and we do not knowingly collect their personal information. Anyone under 18 must have permission from a parent or guardian to buy tickets. If you believe a child has given us personal information, please ' . $a('contact', 'contact us') . ' and we will delete it.')
        . self::h2('10. International transfers', 'p-transfer')
        . self::p('Some of our service providers store or process information outside The Bahamas, for example in the United States. When they do, we take steps to make sure your information stays protected as described in this policy.')
        . self::h2('11. Changes to this policy', 'p-changes')
        . self::p('We may update this policy from time to time. We will change the "Last updated" date at the top of this page, and if the changes are important we will let account holders know.')
        . self::h2('12. Contact us', 'p-contact')
        . self::p('Questions about your privacy, or want to make a request? Send us a message through our ' . $a('contact', 'Contact Us page') . ' (choose "General question") and our team will reply.')
      );
    }
    return '';
  }
}
